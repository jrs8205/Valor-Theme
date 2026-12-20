const fs = require("node:fs");
const path = require("node:path");
const { read, schemaOf } = require("./footer-fixture.cjs");
const { schemaLabel } = require("./schema-english.cjs");

const sources = {};
for (const dir of ["blocks", "sections", "layout", "assets", "config", "snippets", "templates"]) {
  for (const name of fs.readdirSync(path.join(__dirname, "..", dir), { recursive: true })) {
    if (/\.(liquid|css|js|json)$/.test(name)) sources[dir + "/" + name.replaceAll("\\", "/")] = read(dir, name);
  }
}
const theme = Object.values(sources).join("\n");
const schemas = {};
for (const file of Object.keys(sources)) {
  if (/^(sections|blocks)\/.*\.liquid$/.test(file))
    schemas[file.replace(/^sections\//, "").replace(/\.liquid$/, "")] = schemaOf(file);
}
const groups = JSON.parse(sources["config/settings_schema.json"]);
function* owners() {
  for (const group of groups) if (group.settings) yield ["theme." + schemaLabel(group.name), group.settings, {}];
  for (const [name, schema] of Object.entries(schemas)) {
    const section = name.startsWith("blocks/") ? {} : { section: schema.settings };
    yield [name, schema.settings || [], name.startsWith("blocks/") ? { block: schema.settings } : section];
    for (const item of schema.blocks || []) {
      if (item.settings) yield [name + "." + item.type, item.settings, { ...section, block: item.settings }];
    }
  }
}

function stylesheet(file, keepComments = false) {
  const source = sources[file].replace(/{%-?\s*(comment|doc)\s*-?%}[\s\S]*?{%-?\s*end\1\s*-?%}/g, "")
    .replace(/<style\b[^>]*>([\s\S]*?)<\/style>/gi, "\n{% style %}$1{% endstyle %}");
  const css = file.endsWith(".css")
    ? source
    : [...source.matchAll(/{%-?\s*(stylesheet|style)\s*-?%}([\s\S]*?){%-?\s*end\1\s*-?%}/gm)]
        .map(([, , body]) => body.replace(/{{[\s\S]*?}}/g, "VALUE").replace(/{%[\s\S]*?%}/g, ""))
        .join("\n");
  return keepComments ? css : css.replace(/\/\*[\s\S]*?\*\//g, "");
}
const styles = Object.fromEntries(
  Object.keys(sources)
    .filter((f) => /\.(liquid|css)$/.test(f))
    .map((f) => [f, stylesheet(f)]),
);

// Read flat rules at any depth inside at-rules. Keep selector lists together.
function* rules(css) {
  const stack = [];
  for (const [, part, brace] of css.matchAll(/([^{}]*)([{}])/g)) {
    if (brace === "{") {
      stack.push(
        part
          .trim()
          .replace(/\s+/g, " ")
          .replace(/\s*,\s*/g, ","),
      );
      continue;
    }
    const selector = stack.pop();
    if (selector && !selector.startsWith("@")) yield { selector, conditions: stack.slice(), body: part };
  }
}

module.exports = { sources, theme, schemas, groups, owners, styles, stylesheet, rules };
