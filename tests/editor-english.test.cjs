const { test } = require("node:test");
const assert = require("node:assert/strict");
const { sources, schemas, groups } = require("./theme-sources.cjs");
const { editorFields, english } = require("./schema-english.cjs");
const baseline = require("./editor-english-ac67b1d.json");

const config = "config/settings_schema.json";
const files = { [config]: groups };
for (const type of ["header", "footer"]) {
  const file = "sections/" + type + "-group.json";
  const group = JSON.parse(sources[file].replace(/^\/\*[\s\S]*?\*\//, ""));
  files[file] = group;
  const matches = (rule) => rule?.groups?.some((g) => g === "*" || g === group.type);
  const installed = new Set(Object.values(group.sections).map((s) => s.type));
  for (const [name, schema] of Object.entries(schemas)) {
    if (name.startsWith("blocks/")) continue;
    const allowed = schema.enabled_on ? matches(schema.enabled_on) : !matches(schema.disabled_on);
    if (installed.has(name) || (allowed && schema.presets?.length)) files["sections/" + name + ".liquid"] = schema;
  }
}

test("Theme settings, the two groups and their installed or addable sections resolve to the complete ac67b1d trees", () => {
  assert.deepEqual(Object.keys(files).sort(), Object.keys(baseline).sort());
  for (const [file, tree] of Object.entries(files)) assert.deepEqual(english(tree), baseline[file], file);
});

test("every editor text in these trees has a key except the reserved name, version and literal input examples", () => {
  const literals = {};
  function visit(value, path, key) {
    if (value && typeof value === "object") {
      for (const [id, child] of Object.entries(value)) visit(child, path + "." + id, id);
    } else if (editorFields.has(key) && typeof value === "string" && !value.startsWith("t:")) {
      literals[path] = value;
    }
  }
  for (const [file, tree] of Object.entries(files)) visit(tree, file);
  assert.deepEqual(literals, {
    // Shopify's metadata discriminator and the release identifier.
    [config + ".0.name"]: "theme_info",
    [config + ".1.settings.0.content"]: "Valor 3.0.0",
    // The swatch parser's input syntax and the ten example addresses.
    [config + ".9.settings.54.placeholder"]: "Navy/White: #1f2a44, #ffffff",
    [config + ".13.settings.1.info"]: "https://instagram.com/yourstore",
    [config + ".13.settings.2.info"]: "https://facebook.com/yourstore",
    [config + ".13.settings.3.info"]: "https://x.com/yourstore",
    [config + ".13.settings.4.info"]: "https://tiktok.com/@yourstore",
    [config + ".13.settings.5.info"]: "https://pinterest.com/yourstore",
    [config + ".13.settings.6.info"]: "https://youtube.com/@yourstore",
    [config + ".13.settings.7.info"]: "https://linkedin.com/company/yourstore",
    [config + ".13.settings.8.info"]: "https://threads.net/@yourstore",
    [config + ".13.settings.9.info"]: "https://snapchat.com/add/yourstore",
    [config + ".13.settings.10.info"]: "https://wa.me/yournumber",
  });
});
