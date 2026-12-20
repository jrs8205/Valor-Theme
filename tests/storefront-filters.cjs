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
function translate(input, values = {}, translations = {}, language = "en") {
  const key = asText(input);
  if (!key) return "";
  const dot = key.lastIndexOf(".");
  const english = key.split(".").reduce((n, k) => n?.[k], locale);
  let custom = translations[key] ?? translations[key.slice(0, dot)]?.[key.slice(dot + 1)];
  if (custom == null && typeof english !== "string") {
    const children = {};
    for (const form of ["zero", "one", "two", "few", "many", "other"]) {
      const child = translations[key + "." + form];
      if (child != null) children[form] = child;
    }
    if (Object.keys(children).length) custom = children;
  }
  let text = custom ?? english;
  if (text == null) return "Translation missing: " + language + "." + key;
  if (typeof text === "object") {
    if (!Object.hasOwn(values, "count")) {
      return escape("{" + Object.entries(text).map(([k, v]) => JSON.stringify(k) + "=>" + JSON.stringify(v)).join(", ") + "}");
    }
    const n = Number(values.count);
    const rules = new Intl.PluralRules(custom === undefined ? "en" : language);
    const category = n === 0 && Object.hasOwn(text, "zero") ? "zero" : rules.select(Number.isFinite(n) ? n : 0);
    text = text[category] ?? text.other;
  }
  const result = text.replace(/\{\{\s*(\w+)\s*\}\}/g, (match, id) => asText(values[id] ?? match));
  return key.endsWith("_html") ? result : escape(result);
}

function registerStorefrontFilters(liquid) {
  liquid.registerFilter("escape", escape);
  liquid.registerFilter("escape_once", escapeOnce);
  liquid.registerFilter("t", function (key, ...args) {
    return translate(key, Object.fromEntries(args.filter(Array.isArray)), this.context.get(["translations"]),
      this.context.get(["request", "locale", "iso_code"]) || "en");
  });
}

module.exports = { registerStorefrontFilters, translate, escape, escapeOnce };
