const { test } = require("node:test");
const assert = require("node:assert/strict");
const { editorFields, schemaLabel } = require("./schema-english.cjs");
const fs = require("node:fs");
const path = require("node:path");

// Text style of everything a merchant reads in the theme editor: setting,
// section, block and preset names, labels, info texts and paragraphs. The
// rules are Shopify's for theme settings: American English, sentence case,
// declarative statements, no ampersands, Shopify's own terms.
const root = path.resolve(__dirname, "..");
const read = (...p) => fs.readFileSync(path.join(root, ...p), "utf8");
const parseJson = (text) => JSON.parse(text.replace(/^\s*\/\*[\s\S]*?\*\//, ""));

// Every merchant-facing string, as { where, kind, text }.
function collect() {
  const found = [];
  const walk = (node, where, key, parent) => {
    if (Array.isArray(node)) node.forEach((child) => walk(child, where, key));
    else if (node && typeof node === "object")
      Object.entries(node).forEach(([childKey, child]) => walk(child, where, childKey, node));
    else if (typeof node === "string" && editorFields.has(key)) {
      const kind = key === "content" && parent?.type === "header" ? "header" : key;
      found.push({ where, kind, text: schemaLabel(node) });
    }
  };
  for (const group of ["header-group.json", "footer-group.json"]) {
    walk(parseJson(read("sections", group)).name, group, "name");
  }
  walk(parseJson(read("config", "settings_schema.json")), "settings_schema", "");
  for (const folder of ["sections", "blocks"]) {
    for (const file of fs.readdirSync(path.join(root, folder)).filter((name) => name.endsWith(".liquid"))) {
      const match = read(folder, file).match(/{%-?\s*schema\s*-?%}([\s\S]*?){%-?\s*endschema\s*-?%}/);
      if (match) walk(JSON.parse(match[1]), `${folder}/${file}`, "");
    }
  }
  return found;
}

const strings = collect();
const offenders = (predicate) =>
  strings.filter(predicate).map(({ where, kind, text }) => `${where} [${kind}] ${JSON.stringify(text)}`);
const none = (list, message) => assert.deepEqual([...new Set(list)], [], message);
const isHeading = ({ kind }) => kind === "header" || kind === "name" || kind === "label" || kind === "category" || kind === "group";

test("the collector sees the theme's settings", () => {
  assert.ok(strings.length > 1500, `${strings.length} strings collected`);
});

test("no ampersands", () => {
  none(
    offenders(({ text }) => /&/.test(text)),
    "write 'and'",
  );
});

test("statements, not questions", () => {
  none(
    offenders(({ kind, text }) => kind !== "info" && /\?\s*$/.test(text)),
    "use a declarative statement",
  );
});

test("American English", () => {
  const british =
    /\b(colou?rs?(?<=colours?)|colou?red(?<=coloured)|centre[ds]?|grey|customis\w+|organis\w+|catalogue|cancelled|dialogue|harmonis\w+|behaviour|favourite|optimis\w+|minimis\w+|recognis\w+)\b/i;
  none(offenders(({ text }) => british.test(text)));
});

test("Shopify's terms", () => {
  none(
    offenders(({ text }) => /\bhomepage\b/i.test(text)),
    "'home page'",
  );
  none(
    offenders(({ text }) => /\bslider\b/i.test(text)),
    "'slideshow'",
  );
  none(
    offenders(({ text }) => /\bsub-heading\b/i.test(text)),
    "'subheading'",
  );
  none(
    offenders(({ text }) => /\bsign[- ]up\b/i.test(text)),
    "'signup'",
  );
  none(
    offenders(({ text }) => /\bbutton name\b|\bCTA\b|\b[XY] position\b|\bmain text\b/i.test(text)),
    "'button label', 'horizontal position', 'body text'",
  );
  none(
    offenders(({ text }) => /\bsocial (sharing|buttons)\b|\bsocial media buttons\b/i.test(text)),
    "'social media', 'social media icons'",
  );
});

test("'heading', not 'title', except for Shopify's own titles", () => {
  // A product, page, article, collection or menu item has a title in the
  // Shopify admin; a piece of section text is a heading.
  const ownTitle = /\b(product|page|article|collection|blog|menu item|shop)('s)? titles?\b/i;
  // The block that outputs the product's or the article's own title.
  const titleBlocks = ["sections/main-product.liquid", "sections/featured-product.liquid", "sections/article.liquid"];
  const isTitleBlock = (entry) => entry.kind === "name" && entry.text === "Title" && titleBlocks.includes(entry.where);
  none(
    offenders(
      (entry) =>
        isHeading(entry) && /\btitles?\b/i.test(entry.text) && !ownTitle.test(entry.text) && !isTitleBlock(entry),
    ),
    "use 'heading'",
  );
});

test("options are described, not lettered or numbered", () => {
  none(
    offenders(
      (entry) =>
        isHeading(entry) &&
        (/^[A-Z]\s[—–-]\s/.test(entry.text) ||
          /^(style|option|position|layout|image|section|variant) \d+$/i.test(entry.text)),
    ),
  );
});

test("file formats and sizes follow the technical format", () => {
  none(
    offenders(({ text }) => /(?<![.\w<\/])(PNG|JPE?G|GIF|WEBP|SVG)s?\b(?! code)/i.test(text)),
    "'.png', '.jpg', '.svg'",
  );
  none(
    offenders(({ text }) => /\d\s*[x×]\s*\d+\s+pixels?\b|\d+\s*[×]\s*\d+|\d+x\d+/i.test(text)),
    "'64 x 64px'",
  );
});

test("names, labels and heading captions are in sentence case", () => {
  const proper = new Set(
    (
      "Shopify Shop Pay Installments Apple Wallet Facebook Instagram TikTok Pinterest YouTube LinkedIn Threads " +
      "Snapchat WhatsApp Twitter Vimeo Google Europe European Liquid Valor Lookbook I"
    ).split(" "),
  );
  const titleCased = ({ text }) => {
    // What a label quotes ("View all") is another string's own casing.
    const words =
      text
        .replace(/"[^"]*"/g, " ")
        .replace(/Follow on Shop/g, " ")
        .match(/[A-Za-z][A-Za-z'’-]*/g) || [];
    return words.slice(1).some((word) => /^[A-Z][a-z]/.test(word) && !proper.has(word));
  };
  assert.deepEqual(
    offenders((entry) => isHeading(entry) && entry.text.length < 60 && titleCased(entry)),
    [
      'sections/main-cart.liquid [header] "Empty cart recommendations — Product cards"',
      'sections/main-cart.liquid [header] "Empty cart recommendations — Layout"',
      'sections/main-cart.liquid [header] "Empty cart recommendations — Spacing"',
    ],
    "only the first word and proper nouns are capitalized",
  );
});

test("'Enable' is kept for settings that change behaviour, 'Show' for visibility", () => {
  const enabled = [...new Set(strings.filter((e) => isHeading(e) && /^Enable\b/.test(e.text)).map((e) => e.text))];
  assert.deepEqual(enabled.sort(), [
    "Enable cart drawer",
    "Enable filtering",
    "Enable lightbox",
    "Enable predictive search",
    "Enable sorting",
    "Enable sticky add to cart",
    "Enable sticky content on desktop",
    "Enable swipe on mobile",
  ]);
});
