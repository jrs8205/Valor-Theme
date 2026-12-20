const fs = require("node:fs");
const path = require("node:path");
const { sources, schemas, groups } = require("./theme-sources.cjs");
const { english } = require("./schema-english.cjs");

const config = "config/settings_schema.json";
const files = {};
const sections = new Set();
for (const type of ["header", "footer"]) {
  const file = "sections/" + type + "-group.json";
  const group = JSON.parse(sources[file].replace(/^\/\*[\s\S]*?\*\//, ""));
  files[file] = group;
  const matches = (rule) => rule?.groups?.some((g) => g === "*" || g === group.type);
  for (const section of Object.values(group.sections)) sections.add(section.type);
  for (const [name, schema] of Object.entries(schemas)) {
    if (name.startsWith("blocks/")) continue;
    const allowed = schema.enabled_on ? matches(schema.enabled_on) : !matches(schema.disabled_on);
    if (allowed && schema.presets?.length) sections.add(name);
  }
}

for (const file of [...sections].map((name) => "sections/" + name + ".liquid").sort())
  files[file] = schemas[path.basename(file, ".liquid")];
files[config] = groups;
for (const name of [
  "blocks/group", "blocks/text", "custom-liquid", "main-product", "related-products", "recently-viewed-products",
  "search", "collections", "lookbook-variant", "pickup-availability", "predictive-search",
]) {
  const file = name.startsWith("blocks/") ? name : "sections/" + name;
  files[file + ".liquid"] = schemas[name];
}

// Keep short settings on one line so a change can be reviewed in the fixture diff.
function format(value, indent = "") {
  const compact = JSON.stringify(value);
  if (compact.length < 440 || typeof value !== "object") return compact;
  const array = Array.isArray(value);
  const next = indent + "  ";
  const rows = Object.entries(value).map(([key, child]) =>
    next + (array ? "" : JSON.stringify(key) + ": ") + format(child, next));
  return (array ? "[" : "{") + "\n" + rows.join(",\n") + "\n" + indent + (array ? "]" : "}");
}

if (require.main === module) {
  fs.writeFileSync(path.join(__dirname, "editor-english.json"), format(english(files)) + "\n");
}

module.exports = { config, files };
