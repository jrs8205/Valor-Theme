const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { files, config } = require("./editor-english.cjs");
const groups = require("./count-forms.cjs");

// Advance the two lists before adding the next language.
const storefront = ["fi"];
const editor = ["fi"];
const unchanged = {
  fi: {
    "shop.404.title": ["404", "Status code"],
    "shop.accessibility.logo": ["Logo", "Same word in Finnish"],
    "shop.blog.facebook": ["Facebook", "Network name"],
    "shop.blog.twitter": ["Twitter", "Network name"],
    "shop.blog.pinterest": ["Pinterest", "Network name"],
    "shop.product.safety.sku": ["SKU", "Stock identifier"],
    "shop.product.sku": ["SKU", "Stock identifier"],
    "editor.general.logo": ["Logo", "Same word in Finnish"],
    "editor.labels.logo": ["Logo", "Same word in Finnish"],
    "editor.labels.sku": ["SKU", "Stock identifier"],
    "editor.options.lines.one": ["1", "Numeric choice"],
    "editor.options.lines.two": ["2", "Numeric choice"],
    "editor.options.lines.three": ["3", "Numeric choice"],
    "editor.options.lines.four": ["4", "Numeric choice"],
    "editor.sections.main_product.media": ["Media", "Same word in Finnish"],
    "editor.sections.footer_bar.row_three": ["3", "Numeric choice"],
    "editor.sections.footer_bar.row_one": ["1", "Numeric choice"],
    "editor.sections.footer_bar.row_two": ["2", "Numeric choice"],
    "editor.sections.video.name": ["Video", "Same word in Finnish"],
    "editor.settings_schema.social.instagram": ["Instagram", "Network name"],
    "editor.settings_schema.social.facebook": ["Facebook", "Network name"],
    "editor.settings_schema.social.x": ["X (Twitter)", "Network name"],
    "editor.settings_schema.social.tiktok": ["TikTok", "Network name"],
    "editor.settings_schema.social.pinterest": ["Pinterest", "Network name"],
    "editor.settings_schema.social.youtube": ["YouTube", "Network name"],
    "editor.settings_schema.social.linkedin": ["LinkedIn", "Network name"],
    "editor.settings_schema.social.threads": ["Threads", "Network name"],
    "editor.settings_schema.social.snapchat": ["Snapchat", "Network name"],
    "editor.settings_schema.social.whatsapp": ["WhatsApp", "Network name"],
  },
};

const dir = path.join(__dirname, "../locales");
const exactOne = new Set("bg cs da de el es fi hu it nb nl pl pt-PT ro sk sv tr".split(" "));
const names = new Set();
function collectNames(node) {
  if (!node || typeof node !== "object") return;
  if (node.name?.startsWith("t:")) names.add(node.name.slice(2));
  Object.values(node).forEach(collectNames);
}
for (const [file, tree] of Object.entries(files)) if (file !== config) collectNames(tree);

test("only the expected storefront and editor files ship, with matching live languages", () => {
  const planned = "fi sv da nb de nl fr es it pt-BR pt-PT pl cs sk sl ru lt hr ro bg el hu tr id vi th ja ko zh-CN zh-TW".split(" ");
  const withEditor = "fi sv da nb de nl fr es it pt-BR pt-PT pl cs tr th ja ko zh-CN zh-TW".split(" ");
  assert.deepEqual(storefront, planned.slice(0, storefront.length));
  assert.deepEqual(editor, withEditor.filter((code) => storefront.includes(code)));
  assert.deepEqual(Object.keys(unchanged), storefront);
  const expected = ["en.default.json", "en.default.schema.json",
    ...storefront.map((code) => code + ".json"), ...editor.map((code) => code + ".schema.json")];
  assert.deepEqual(fs.readdirSync(dir).sort(), expected.sort());
  const writer = fs.readFileSync(path.join(__dirname, "../snippets/count-forms.liquid"), "utf8");
  const shipped = writer.match(/assign shipped = '([^']+)'/)[1].split(",");
  assert.deepEqual(shipped.sort(), ["en", ...storefront.map((code) => code.toLowerCase())].sort());
});

const slots = (text) => (text.match(/{{[^{}]*}}|[{}]|\[[a-z_]+\](?!\()/g) || []).sort();
const links = (text) => (text.match(/(?<=\]\()[^)]+(?=\))/g) || []).sort();
const markup = (text) => text.match(/<[^>]*>|{{[^{}]*}}/g) || [];

const terms = {
  fi: [
    // Product options can be implicit in help. When named they are “vaihtoehto”.
    { meaning: /(?<!sort )\boptions?\b/i, avoid: /valint[ao]|valinna(?!i)|valinno/i },
    { meaning: /\bpolic(?:y|ies)\b/i, use: /käytä(?:ntö|nnö)/i },
    { meaning: /Shopify admin|in Shopify under/i, use: /Shopifyn hallintapaneeli/ },
    { meaning: /EU responsible person/i, use: /EU-vastuuhenkilö/ },
  ],
};

function checkFile(code, suffix, matches, conflicts) {
  const filename = code + suffix;
  const bytes = fs.readFileSync(path.join(dir, filename));
  const dictionary = JSON.parse(bytes.toString("utf8"));
  assert.ok(bytes.equals(Buffer.from(JSON.stringify(dictionary, null, 2) + "\n")), filename + " file form");
  const row = Object.keys(groups).find((key) => key.split(" ").includes(code));
  const forms = groups[row].split(" ");
  const schema = suffix === ".schema.json";
  let pluralCount = 0;

  function compare(source, target, key, form) {
    const where = filename + " " + key;
    if (typeof source !== "string") {
      const plural = !schema && "one" in source && "other" in source;
      if (plural) pluralCount++;
      const keys = plural ? forms : Object.keys(source);
      assert.ok(target && typeof target === "object" && !Array.isArray(target), where);
      assert.deepEqual(Object.keys(target), keys, where);
      for (const child of keys) {
        compare(source[child] ?? source.other, target[child], key ? key + "." + child : child, plural && child);
      }
      return;
    }
    assert.ok(typeof target === "string" && target.trim(), where);
    for (const { meaning, use, avoid } of terms[code] || []) {
      if (!meaning.test(source)) continue;
      if ((use && !use.test(target)) || avoid?.test(target)) conflicts.push(where + " (" + meaning + ") — " + target);
    }
    const required = slots(source);
    if (form === "one" && exactOne.has(code) && !target.includes("{{ count }}")) {
      required.splice(required.indexOf("{{ count }}"), 1);
    }
    assert.deepEqual(slots(target), required, where);
    if (key.endsWith("_html")) assert.deepEqual(markup(target), markup(source), where);
    if (schema) {
      assert.deepEqual(links(target), links(source), where);
      if (source.includes("<svg>")) assert.ok(target.includes("<svg>…</svg>"), where);
      if (names.has(key)) assert.ok([...target].length <= 25, where + " " + target);
    }
    if (source === target) matches[(schema ? "editor." : "shop.") + key] = source;
  }
  compare(require("../locales/en.default" + suffix), dictionary, "");
  assert.equal(pluralCount, schema ? 0 : 8, filename);
}

for (const code of storefront) {
  test(code + " follows English order, placeholders, markup, names, terms and the language's forms", () => {
    const matches = {};
    const conflicts = [];
    checkFile(code, ".json", matches, conflicts);
    if (editor.includes(code)) checkFile(code, ".schema.json", matches, conflicts);
    assert.deepEqual(conflicts, []);
    const allowed = {};
    for (const [key, [value, reason]] of Object.entries(unchanged[code])) {
      assert.ok(reason.trim(), key);
      allowed[key] = value;
    }
    assert.deepEqual(matches, allowed);
  });
}
