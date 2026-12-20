const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

// Every text a shopper sees or hears comes from locales/en.default.json (the
// `t` filter) or from a setting, so a store can translate it with Shopify's
// Translate & Adapt app or edit it under "Edit default theme content". This
// scan reads the Liquid markup of sections, snippets, blocks and layouts and
// lists text written straight into it: text between tags, and the
// aria-label, placeholder, alt and title attributes.
const root = path.resolve(__dirname, "..");

// Names that stay the same in every language, and notes that only the theme
// editor shows (request.design_mode), which are for the merchant like the
// settings themselves.
const ALLOWED = new Set([
  "Facebook",
  "Twitter",
  "Pinterest",
  "Instagram",
  "TikTok",
  "YouTube",
  "LinkedIn",
  "Threads",
  "Snapchat",
  "WhatsApp",
  "Set an end date to start the countdown.",
  "Recently viewed products appear here after a visitor opens at least one other product.",
]);

// Removed before scanning, in this order: comments first (their prose may
// mention tags), then code and markup that is not shopper-facing text.
const STRIP = [
  /{%-?\s*comment\s*-?%}[\s\S]*?{%-?\s*endcomment\s*-?%}/g,
  /{%-?\s*doc\s*-?%}[\s\S]*?{%-?\s*enddoc\s*-?%}/g,
  /{%-?\s*schema\s*-?%}[\s\S]*?{%-?\s*endschema\s*-?%}/g,
  /{%-?\s*stylesheet\s*-?%}[\s\S]*?{%-?\s*endstylesheet\s*-?%}/g,
  /{%-?\s*javascript\s*-?%}[\s\S]*?{%-?\s*endjavascript\s*-?%}/g,
  /{%-?\s*style\s*-?%}[\s\S]*?{%-?\s*endstyle\s*-?%}/g,
  /<script\b[\s\S]*?<\/script>/g,
  /<style\b[\s\S]*?<\/style>/g,
  /<svg\b[\s\S]*?<\/svg>/g,
  /<!--[\s\S]*?-->/g,
  /{%[\s\S]*?%}/g,
  /{{[\s\S]*?}}/g,
  // Character references (&rarr;, &copy;, &ndash;) are symbols, not words.
  /&[a-zA-Z]+;|&#\d+;/g,
];

function hardcodedStrings() {
  const found = [];
  for (const dir of ["sections", "snippets", "blocks", "layout", "templates"]) {
    const full = path.join(root, dir);
    if (!fs.existsSync(full)) continue;
    for (const name of fs.readdirSync(full).filter((f) => f.endsWith(".liquid"))) {
      let text = fs.readFileSync(path.join(full, name), "utf8");
      // Keep line numbers: replace each stripped part with its newlines.
      for (const pattern of STRIP) text = text.replace(pattern, (m) => m.replace(/[^\n]/g, ""));
      const file = `${dir}/${name}`;
      for (const m of text.matchAll(/>([^<>]*[A-Za-z]{3,}[^<>]*)</g)) {
        const value = m[1].replace(/\s+/g, " ").trim();
        if (!ALLOWED.has(value)) found.push(`${file}: text "${value}"`);
      }
      for (const m of text.matchAll(/\b(aria-label|placeholder|alt|title)="([^"]*[A-Za-z]{3,}[^"]*)"/g)) {
        const value = m[2].replace(/\s+/g, " ").trim();
        if (!ALLOWED.has(value)) found.push(`${file}: ${m[1]} "${value}"`);
      }
    }
  }
  return found;
}

test("shopper-facing text comes from the locale file or settings, so stores can translate it", () => {
  assert.deepEqual(hardcodedStrings(), []);
});

// Defaults for layout choices, identifiers and CSS tokens are not copy.
// Quantity is the input id. Editor-only hints may keep a literal title.
test("a customer-facing fallback cannot be an English literal, even after a translation", () => {
  const tokens = new Set([
    "adapt", "always", "center", "centered", "circle", "collection", "copy-caption", "copy-heading", "counter",
    "cover", "default", "desktop", "grid", "landscape", "large", "layout", "lazy", "left", "list", "ltr", "medium",
    "narrow", "overlay-button-first", "overlay-button-second", "pills", "product-payment-terms", "product_page",
    "quantity", "secondary", "single", "square", "text", "valor-copy-caption", "valor-copy-heading", "valor-mp",
    "valor-price-compare-label", "valor-product-unit-price",
  ]);
  const found = [];
  for (const dir of ["sections", "snippets", "blocks", "layout", "templates"]) {
    for (const name of fs.readdirSync(path.join(root, dir)).filter((f) => f.endsWith(".liquid"))) {
      const file = dir + "/" + name;
      const source = fs.readFileSync(path.join(root, file), "utf8").replace(STRIP[0], "").replace(STRIP[1], "");
      for (const m of source.matchAll(/\|\s*default:\s*(['"])(.*?)\1/g)) {
        const value = m[2];
        if (!/[a-z]/i.test(value) || /^#[\da-f]+$/i.test(value) || tokens.has(value)) continue;
        if (name === "quantity-input.liquid" && value === "Quantity") continue;
        if (name === "product-popup.liquid" && value === "Pop-up") continue;
        found.push(file + ": " + value);
      }
    }
  }
  assert.deepEqual(found, []);
});

test("the scan finds text written straight into markup", () => {
  // The scan itself: text and attributes are caught, Liquid output is not.
  const sample = `<span class="a">Days</span><div aria-label="{{ n }} out of 5 stars"></div><p>{{ 'x' | t }}</p><a>&rarr;</a>`;
  let text = sample;
  for (const pattern of STRIP) text = text.replace(pattern, "");
  const texts = [...text.matchAll(/>([^<>]*[A-Za-z]{3,}[^<>]*)</g)].map((m) => m[1].trim());
  const attrs = [...text.matchAll(/\b(aria-label|placeholder|alt|title)="([^"]*[A-Za-z]{3,}[^"]*)"/g)].map((m) =>
    m[2].trim(),
  );
  assert.deepEqual(texts, ["Days"]);
  assert.deepEqual(attrs, ["out of 5 stars"]);
});

const locale = JSON.parse(fs.readFileSync(path.join(root, "locales", "en.default.json"), "utf8"));
const lookup = (key) => key.split(".").reduce((node, part) => node && node[part], locale);

test("every translation key the Liquid uses exists in the locale file", () => {
  const missing = [];
  for (const dir of ["sections", "snippets", "blocks", "layout"]) {
    const full = path.join(root, dir);
    if (!fs.existsSync(full)) continue;
    for (const name of fs.readdirSync(full).filter((f) => f.endsWith(".liquid"))) {
      const text = fs.readFileSync(path.join(full, name), "utf8");
      for (const m of text.matchAll(/'([a-z0-9_]+(?:\.[a-z0-9_]+)+)'\s*\|\s*t\b/g)) {
        if (lookup(m[1]) === undefined) missing.push(`${dir}/${name}: ${m[1]}`);
      }
    }
  }
  assert.deepEqual(missing, []);
});

test("filter labels keep their store language keys and each action resolves its fallback once", () => {
  const sources = ["facets-bar", "facets"].map((n) => fs.readFileSync(path.join(root, "snippets", n + ".liquid"), "utf8")).join("\n");
  for (const key of ["filter_and_sort", "clear_all", "filter_by", "title", "from", "to", "sort_by"]) {
    const id = (key === "sort_by" ? "collection." : "collection.filters.") + key;
    assert.ok(lookup(id), id);
    assert.equal(sources.split("'" + id + "' | t").length, 2, id);
  }
});

test("suggestions use the store's group, status, action and spoken price keys", () => {
  const section = fs.readFileSync(path.join(root, "sections", "predictive-search.liquid"), "utf8");
  for (const key of ["suggestions", "products", "collections", "pages_and_articles", "no_results_html",
    "results_with_count", "from_price_html", "view_all_for_html"]) {
    assert.ok(lookup("general.search." + key), key);
    assert.equal(section.split("'general.search." + key + "' | t").length, 2, key);
  }
  assert.ok(section.includes("'product.sale_price' | t"));
  assert.ok(section.includes("render 'price-compare-label', visually_hidden: true"));
});

function messageLiterals(code) {
  const plain = code.replace(/\/\*[\s\S]*?\*\/|^\s*\/\/.*$/gm, "");
  const values = [];
  const literal = /(?:\.(?:textContent|innerText|placeholder|ariaLabel)\s*=|(?:showMessage|announce|alert)\(|\.setAttribute\(\s*["'`][\w-]+["'`]\s*,|\|\||\?\??|:)\s*(["'`])((?:(?!\1)[^\n\\]|\\.)+)\1/g;
  for (const match of plain.matchAll(literal)) {
    if (match[0].startsWith(":") && !/\?[^;{}]*$/.test(plain.slice(Math.max(0, match.index - 200), match.index))) continue;
    const value = match[2];
    if (/[a-z]\s+(?:\d+\s*)?(?:[a-z]|\$\{)/i.test(value) || /^[A-Z][a-z]+$/.test(value)) values.push(value);
  }
  return values;
}

test("message checks catch literal alternatives in both branches and attribute writes", () => {
  for (const line of [
    'label.textContent = ok ? value : "Try again";',
    "const hint = ok ? 'Sold out' : other;",
    "button.innerText = value ?? `Add ${name}`;",
    'node.setAttribute("aria-label", "Try again");',
    "node.setAttribute('placeholder', `Search`);",
    "const hint = value ?? `Don't miss this`;",
  ]) assert.equal(messageLiterals(line).length, 1, line);
});

test("external and inline scripts use translated shopper messages, including fallbacks", () => {
  const { sources } = require("./theme-sources.cjs");
  const issues = [];
  for (const [file, text] of Object.entries(sources)) {
    const code = file.endsWith(".js") ? text : [...text.matchAll(/<script\b[^>]*>([\s\S]*?)<\/script>|{% javascript %}([\s\S]*?){% endjavascript %}/g)]
      .map((m) => m[1] || m[2] || "").join("\n");
    for (const value of messageLiterals(code)) {
      // Standard event errors are API diagnostics. ValorPickup is an id prefix.
      if (file === "assets/storefront-events.js" && /^(?:Cart request failed|The cart could not be updated|Request failed)/.test(value)) continue;
      if (value !== "ValorPickup") issues.push([file, value]);
    }
  }
  assert.deepEqual(issues, []);
});
