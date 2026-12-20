const fs = require("node:fs");
const path = require("node:path");
const { sources, schemas, groups } = require("./theme-sources.cjs");
const { english } = require("./schema-english.cjs");

const config = "config/settings_schema.json";
const files = { [config]: groups };
for (const [file, source] of Object.entries(sources)) {
  if (/^sections\/[^/]+\.json$/.test(file)) files[file] = JSON.parse(source.replace(/^\/\*[\s\S]*?\*\//, ""));
}
for (const [name, schema] of Object.entries(schemas)) {
  const file = name.startsWith("blocks/") ? name : "sections/" + name;
  files[file + ".liquid"] = schema;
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
  // Preserve the order of recorded files and append new owners.
  const pathToFixture = path.join(__dirname, "editor-english.json");
  const order = fs.existsSync(pathToFixture) ? Object.keys(JSON.parse(fs.readFileSync(pathToFixture, "utf8"))) : [];
  const ordered = Object.fromEntries(order.filter((file) => file in files).map((file) => [file, files[file]]));
  fs.writeFileSync(pathToFixture, format(english({ ...ordered, ...files })) + "\n");
}

module.exports = { config, files };
