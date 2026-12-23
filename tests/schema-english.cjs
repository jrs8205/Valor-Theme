const assert = require("node:assert/strict");
const locale = require("../locales/en.default.schema.json");

const editorFields = new Set(["name", "label", "info", "content", "placeholder", "category", "group"]);

function schemaLabel(value, dictionary = locale) {
  if (typeof value !== "string" || !value.startsWith("t:")) return value;
  const text = value.slice(2).split(".").reduce((o, key) => o?.[key], dictionary);
  assert.equal(typeof text, "string", value);
  return text;
}

function english(tree) {
  return JSON.parse(JSON.stringify(tree), (_, value) => typeof value === "string" ? schemaLabel(value) : value);
}

module.exports = { editorFields, schemaLabel, english };
