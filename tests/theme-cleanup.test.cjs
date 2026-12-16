const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { read, schemaOf } = require("./footer-fixture.cjs");
const { sections, themeBlocks, schemas } = require("./section-render.cjs");

const files = [...sections.map((s) => "sections/" + s + ".liquid"), ...themeBlocks.map((s) => s + ".liquid")];
const sources = {};
for (const dir of ["blocks", "sections", "layout", "assets", "config", "snippets", "templates"]) {
  for (const name of fs.readdirSync(path.join(__dirname, "..", dir), { recursive: true })) {
    if (/\.(liquid|css|js|json)$/.test(name)) sources[dir + "/" + name.replaceAll("\\", "/")] = read(dir, name);
  }
}
const theme = Object.values(sources).join("\n");
const templates = Object.keys(sources)
  .filter((f) => f.endsWith(".liquid"))
  .map(template)
  .join("\n");
function stylesheet(file, keepComments = false) {
  const source = sources[file];
  const css = file.endsWith(".css")
    ? source
    : [...source.matchAll(/^\s*{%-?\s*(stylesheet|style)\s*-?%}([\s\S]*?){%-?\s*end\1\s*-?%}/gm)]
        .map(([, , body]) => body.replace(/{{[\s\S]*?}}/g, "VALUE").replace(/{%[\s\S]*?%}/g, ""))
        .join("\n");
  return keepComments ? css : css.replace(/\/\*[\s\S]*?\*\//g, "");
}
const styles = Object.fromEntries(
  Object.keys(sources)
    .filter((f) => /\.(liquid|css)$/.test(f))
    .map((f) => [f, stylesheet(f)]),
);

const scoped = [
  "assets/critical.css",
  "assets/lookbook.css",
  "snippets/lookbook-card.liquid",
  ...files,
  ...Object.keys(styles).filter((f) =>
    /^snippets\/(section-|action-label|collection-heading|header-menu|back-to-top|locale-picker|menu-view-all)|^assets\/(footer-bar|back-to-top)\.css/.test(
      f,
    ),
  ),
];

test("continuations line up with the first word of a style comment", () => {
  const misplaced = [];
  for (const file of scoped) {
    for (const [, indent, body] of stylesheet(file, true).matchAll(/^([ \t]*)\/\* ([\s\S]*?)\*\//gm)) {
      for (const line of body.split("\n").slice(1)) {
        if (line.trim() && line !== indent + "   " + line.trimStart()) misplaced.push(file + ": " + line);
      }
    }
  }
  assert.deepEqual(misplaced, []);
});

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

test("width rules do not repeat a base declaration on the same selector", () => {
  const repeats = [];
  for (const file of scoped) {
    const base = new Set(),
      responsive = [];
    for (const { selector, conditions, body } of rules(styles[file])) {
      if (conditions.length && !(conditions.length === 1 && /^@media .*width/.test(conditions[0]))) continue;
      for (const decl of body.split(";")) {
        if (!decl.includes(":")) continue;
        const key = selector + " " + decl.trim().replace(/\s+/g, " ");
        if (conditions.length) responsive.push(key);
        else base.add(key);
      }
    }
    for (const key of responsive) if (base.has(key)) repeats.push(file + " " + key);
  }
  assert.deepEqual(repeats, []);
});

test("one style rule per selector list and condition", () => {
  const repeats = [];
  for (const [file, css] of Object.entries(styles)) {
    const seen = new Set();
    for (const { selector, conditions } of rules(css)) {
      const key = [...conditions, selector].join(" ");
      if (seen.has(key)) repeats.push(file + " " + key);
      seen.add(key);
    }
  }
  // The gallery is outside the finished sections. Its thumb size and badge positioning share this selector.
  assert.deepEqual(repeats, ["assets/product-media-gallery.css .valor-product-media__thumb"]);
});

test("visible_if stays off resource pickers in all section, block and theme settings", () => {
  const invalid = [];
  function check(owner, { settings = [], blocks = [] }) {
    for (const field of settings) {
      if ("visible_if" in field && /^(product|collection|page|blog|article|metaobject)(_list)?$/.test(field.type))
        invalid.push(owner + "." + field.id);
    }
    for (const block of blocks) check(owner + "." + block.type, block);
  }
  for (const group of JSON.parse(sources["config/settings_schema.json"])) check(group.name, group);
  for (const file of Object.keys(sources)) {
    if (/^(sections|blocks)\/.*\.liquid$/.test(file)) check(file, schemaOf(file));
  }
  assert.deepEqual(invalid, []);
});

test("schema labels have a consumer", () => {
  const used = new Set([...theme.matchAll(/"t:([\w.-]+)"/g)].map((m) => m[1]));
  const unused = [],
    missing = new Set(used);
  function visit(o, prefix = "") {
    for (const [k, v] of Object.entries(o)) {
      const key = prefix + k;
      if (typeof v === "object") visit(v, key + ".");
      else if (!missing.delete(key)) unused.push(key);
    }
  }
  visit(JSON.parse(read("locales/en.default.schema.json")));
  assert.deepEqual({ unused, missing: [...missing] }, { unused: [], missing: [] });
});

function template(file) {
  return (sources[file] || "")
    .split("{% schema %}")[0]
    .replace(
      /{% stylesheet %}[\s\S]*?{% endstylesheet %}|{%-? (?:comment|doc) -?%}[\s\S]*?{%-? end(?:comment|doc) -?%}/g,
      "",
    );
}
function withSnippets(file, seen = new Set()) {
  if (seen.has(file)) return "";
  seen.add(file);
  const source = template(file);
  return (
    source +
    "\n" +
    [...source.matchAll(/\brender\s+'([\w-]+)'/g)]
      .map(([, name]) => withSnippets("snippets/" + name + ".liquid", seen))
      .join("\n")
  );
}
test("settings are read by their section or one of its snippets", () => {
  const unused = [];
  const config = JSON.parse(sources["config/settings_schema.json"]);
  for (const { settings = [] } of config)
    for (const { id } of settings) {
      if (id && !new RegExp("\\bsettings\\." + id + "\\b").test(templates) && !templates.includes("'" + id + "'"))
        unused.push("theme." + id);
    }
  for (const [name, schema] of Object.entries(schemas)) {
    const liquid = withSnippets((name.startsWith("blocks/") ? "" : "sections/") + name + ".liquid");
    for (const owner of [schema, ...(schema.blocks || [])]) {
      for (const { id } of owner.settings || []) {
        if (id && !new RegExp("[.\\[\"']" + id + "\\b").test(liquid)) unused.push(name + "." + id);
      }
    }
  }
  assert.deepEqual(unused, []);
});

test("section classes connect markup and styles or scripts", () => {
  const scripts = Object.keys(sources)
    .filter((f) => f.endsWith(".js"))
    .map((f) => sources[f])
    .join("\n");
  const css = Object.values(styles).join("\n");
  const unused = new Set();
  // Shopify supplies the outer section. Template expressions, script selectors
  // and snippet arguments can supply classes outside a literal class attribute.
  const declared = new Set(templates.match(/[\w-]+/g));
  declared.add("shopify-section");
  // Layout choices supply the entire class. Sized actions compose it from the slot name.
  for (const [, name] of JSON.stringify(schemas).matchAll(/"value":"(valor-[\w-]+)"/g)) declared.add(name);
  for (const [, name] of templates.matchAll(/(?:first_size|second_size|size_name)(?::| \| default:) '([\w-]+)'/g))
    declared.add("valor-" + name);
  const dynamic = [...templates.matchAll(/\b(valor-[\w-]+){{/g)].map((m) => m[1]).filter((x) => x !== "valor-");
  const used = new Set([...(css + scripts + templates).matchAll(/\.([a-zA-Z_][\w-]*)/g)].map((m) => m[1]));
  for (const [, name] of scripts.matchAll(/["']([\w-]+)["']/g)) used.add(name);
  for (const file of scoped) {
    for (const [, name] of styles[file].matchAll(/\.([a-zA-Z_][\w-]*)/g)) {
      if (
        file === "assets/critical.css" &&
        !/^valor-(align-|stack-|self-|list$|scaled-link|media-(heading|subheading))/.test(name)
      )
        continue;
      if (!declared.has(name) && !dynamic.some((prefix) => name.startsWith(prefix)) && !scripts.includes(name))
        unused.add("selector " + name);
    }
    if (!file.endsWith(".liquid")) continue;
    for (const [, double, single] of template(file).matchAll(/\bclass=(?:"([^"]+)"|'([^']+)')/g)) {
      for (const name of (double || single).replace(/{[{%][\s\S]*?[%}]}/g, " ").split(/\s+/)) {
        if (/^[a-zA-Z_][\w-]*$/.test(name) && !name.endsWith("-") && !used.has(name)) unused.add("class " + name);
      }
    }
  }
  assert.deepEqual([...unused], []);
});
