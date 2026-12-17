const { toValue } = require("liquidjs");
const locale = require("../locales/en.default.json");

// A dynamic key such as the cart tax note can still hold Liquid's blank value.
const asText = (value) => String(toValue(value) ?? "");
const entities = { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" };
const encode = (c) => entities[c];
const escape = (value) => asText(value).replace(/[&<>"']/g, encode);
const escapeOnce = (value) =>
  asText(value).replace(/&(?!(?:[a-zA-Z]+|#\d+|#x[\da-fA-F]+);)|[<>"']/g, encode);

// The store escapes the whole translation after interpolation. HTML keys
// keep both their markup and the values supplied by the caller.
function translate(input, values = {}, translations = {}) {
  const key = asText(input);
  let text = translations[key] ?? key.split(".").reduce((n, k) => n?.[k], locale) ?? key;
  if (typeof text === "object") text = Number(values.count) === 1 ? text.one : text.other;
  const result = text.replace(/\{\{\s*(\w+)\s*\}\}/g, (match, id) => asText(values[id] ?? match));
  return key.endsWith("_html") ? result : escape(result);
}

function registerStorefrontFilters(liquid) {
  liquid.registerFilter("escape", escape);
  liquid.registerFilter("escape_once", escapeOnce);
  liquid.registerFilter("t", function (key, ...args) {
    return translate(key, Object.fromEntries(args.filter(Array.isArray)), this.context.get(["translations"]));
  });
}

module.exports = { registerStorefrontFilters, translate, escapeOnce };
