const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { files, config } = require("./editor-english.cjs");
const groups = require("./count-forms.cjs");

// Advance the two lists before adding the next language.
const storefront = ["fi", "sv", "da", "nb", "de", "nl"];
const editor = ["fi", "sv", "da", "nb", "de", "nl"];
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
  sv: {
    "shop.404.title": ["404", "Status code"],
    "shop.blog.facebook": ["Facebook", "Network name"],
    "shop.blog.twitter": ["Twitter", "Network name"],
    "shop.blog.pinterest": ["Pinterest", "Network name"],
    "shop.product.safety.sku": ["SKU", "Stock identifier"],
    "shop.product.sku": ["SKU", "Stock identifier"],
    "shop.product.variant": ["Variant", "Same wording in Swedish"],
    "editor.general.layout": ["Layout", "Same wording in Swedish"],
    "editor.general.policy": ["Policy", "Same wording in Swedish"],
    "editor.labels.text": ["Text", "Same wording in Swedish"],
    "editor.labels.sku": ["SKU", "Stock identifier"],
    "editor.labels.variant": ["Variant", "Same wording in Swedish"],
    "editor.labels.payment_terms": ["Shop Pay Installments", "Payment service name"],
    "editor.options.page_width.standard": ["Standard", "Same wording in Swedish"],
    "editor.options.icon.information": ["Information", "Same wording in Swedish"],
    "editor.options.icon.info": ["Info", "Same wording in Swedish"],
    "editor.options.picker.minimal": ["Minimal text", "Same wording in Swedish"],
    "editor.options.lines.one": ["1", "Numeric choice"],
    "editor.options.lines.two": ["2", "Numeric choice"],
    "editor.options.lines.three": ["3", "Numeric choice"],
    "editor.options.lines.four": ["4", "Numeric choice"],
    "editor.sections.main_product.media": ["Media", "Same wording in Swedish"],
    "editor.sections.promo_grid.card_size_standard": ["Standard", "Same wording in Swedish"],
    "editor.sections.footer_bar.row_three": ["3", "Numeric choice"],
    "editor.sections.footer_bar.row_one": ["1", "Numeric choice"],
    "editor.sections.footer_bar.row_two": ["2", "Numeric choice"],
    "editor.sections.collection.banner": ["Banner", "Same wording in Swedish"],
    "editor.sections.video.name": ["Video", "Same wording in Swedish"],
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
    "editor.settings_schema.colors.text": ["Text", "Same wording in Swedish"],
  },
  da: {
    "shop.404.title": ["404", "Status code"],
    "shop.accessibility.logo": ["Logo", "Same wording in Danish"],
    "shop.blog.facebook": ["Facebook", "Network name"],
    "shop.blog.twitter": ["Twitter", "Network name"],
    "shop.blog.pinterest": ["Pinterest", "Network name"],
    "shop.cart.subtotal": ["Subtotal", "Same wording in Danish"],
    "shop.product.safety.brand": ["Brand", "Same wording in Danish"],
    "shop.product.safety.sku": ["SKU", "Stock identifier"],
    "shop.product.sku": ["SKU", "Stock identifier"],
    "shop.product.variant": ["Variant", "Same wording in Danish"],
    "shop.sections.lookbook.label": ["Lookbook", "Same wording in Danish"],
    "shop.templates.contact.form.send": ["Send", "Same wording in Danish"],
    "editor.general.layout": ["Layout", "Same wording in Danish"],
    "editor.general.menu": ["Menu", "Same wording in Danish"],
    "editor.general.logo": ["Logo", "Same wording in Danish"],
    "editor.labels.menu": ["Menu", "Same wording in Danish"],
    "editor.labels.link": ["Link", "Same wording in Danish"],
    "editor.labels.logo": ["Logo", "Same wording in Danish"],
    "editor.labels.sku": ["SKU", "Stock identifier"],
    "editor.labels.variant": ["Variant", "Same wording in Danish"],
    "editor.labels.payment_terms": ["Shop Pay Installments", "Payment service name"],
    "editor.options.page_width.standard": ["Standard", "Same wording in Danish"],
    "editor.options.icon.chat": ["Chat", "Same wording in Danish"],
    "editor.options.icon.information": ["Information", "Same wording in Danish"],
    "editor.options.icon.info": ["Info", "Same wording in Danish"],
    "editor.options.lines.one": ["1", "Numeric choice"],
    "editor.options.lines.two": ["2", "Numeric choice"],
    "editor.options.lines.three": ["3", "Numeric choice"],
    "editor.options.lines.four": ["4", "Numeric choice"],
    "editor.sections.promo_grid.card_size_standard": ["Standard", "Same wording in Danish"],
    "editor.sections.lookbook.name": ["Lookbook", "Same wording in Danish"],
    "editor.sections.lookbook.look": ["Look", "Same wording in Danish"],
    "editor.sections.footer_bar.row_three": ["3", "Numeric choice"],
    "editor.sections.footer_bar.row_one": ["1", "Numeric choice"],
    "editor.sections.footer_bar.row_two": ["2", "Numeric choice"],
    "editor.sections.collection.banner": ["Banner", "Same wording in Danish"],
    "editor.sections.video.name": ["Video", "Same wording in Danish"],
    "editor.sections.blog.name": ["Blog", "Same wording in Danish"],
    "editor.settings_schema.brand.name": ["Brand", "Same wording in Danish"],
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
  nb: {
    "shop.404.title": ["404", "Status code"],
    "shop.accessibility.logo": ["Logo", "Same wording in Norwegian Bokmål"],
    "shop.blog.facebook": ["Facebook", "Network name"],
    "shop.blog.twitter": ["Twitter", "Network name"],
    "shop.blog.pinterest": ["Pinterest", "Network name"],
    "shop.product.safety.sku": ["SKU", "Stock identifier"],
    "shop.product.sku": ["SKU", "Stock identifier"],
    "shop.product.variant": ["Variant", "Same wording in Norwegian Bokmål"],
    "shop.templates.contact.form.send": ["Send", "Same wording in Norwegian Bokmål"],
    "editor.general.logo": ["Logo", "Same wording in Norwegian Bokmål"],
    "editor.labels.logo": ["Logo", "Same wording in Norwegian Bokmål"],
    "editor.labels.sku": ["SKU", "Stock identifier"],
    "editor.labels.variant": ["Variant", "Same wording in Norwegian Bokmål"],
    "editor.labels.payment_terms": ["Shop Pay Installments", "Payment service name"],
    "editor.options.page_width.standard": ["Standard", "Same wording in Norwegian Bokmål"],
    "editor.options.icon.info": ["Info", "Same wording in Norwegian Bokmål"],
    "editor.options.lines.one": ["1", "Numeric choice"],
    "editor.options.lines.two": ["2", "Numeric choice"],
    "editor.options.lines.three": ["3", "Numeric choice"],
    "editor.options.lines.four": ["4", "Numeric choice"],
    "editor.sections.promo_grid.card_size_standard": ["Standard", "Same wording in Norwegian Bokmål"],
    "editor.sections.footer_bar.row_three": ["3", "Numeric choice"],
    "editor.sections.footer_bar.row_one": ["1", "Numeric choice"],
    "editor.sections.footer_bar.row_two": ["2", "Numeric choice"],
    "editor.sections.collection.banner": ["Banner", "Same wording in Norwegian Bokmål"],
    "editor.sections.video.name": ["Video", "Same wording in Norwegian Bokmål"],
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
  de: {
    "shop.404.title": ["404", "Status code"],
    "shop.accessibility.logo": ["Logo", "Same wording in German"],
    "shop.blog.facebook": ["Facebook", "Network name"],
    "shop.blog.twitter": ["Twitter", "Network name"],
    "shop.blog.pinterest": ["Pinterest", "Network name"],
    "shop.blog.comment_name": ["Name", "Same wording in German"],
    "shop.collection.filters.filter_by": ["Filter:", "Same wording in German"],
    "shop.product.safety.sku": ["SKU", "Stock identifier"],
    "shop.product.safety.barcode": ["Barcode", "Same wording in German"],
    "shop.product.sku": ["SKU", "Stock identifier"],
    "shop.sections.lookbook.label": ["Lookbook", "Same wording in German"],
    "shop.templates.contact.form.name": ["Name", "Same wording in German"],
    "editor.general.layout": ["Layout", "Same wording in German"],
    "editor.general.logo": ["Logo", "Same wording in German"],
    "editor.labels.text": ["Text", "Same wording in German"],
    "editor.labels.link": ["Link", "Same wording in German"],
    "editor.labels.logo": ["Logo", "Same wording in German"],
    "editor.labels.position": ["Position", "Same wording in German"],
    "editor.labels.sku": ["SKU", "Stock identifier"],
    "editor.labels.popup": ["Pop-up", "Same wording in German"],
    "editor.labels.payment_terms": ["Shop Pay Installments", "Payment service name"],
    "editor.options.page_width.standard": ["Standard", "Same wording in German"],
    "editor.options.icon.chat": ["Chat", "Same wording in German"],
    "editor.options.icon.information": ["Information", "Same wording in German"],
    "editor.options.icon.info": ["Info", "Same wording in German"],
    "editor.options.lines.one": ["1", "Numeric choice"],
    "editor.options.lines.two": ["2", "Numeric choice"],
    "editor.options.lines.three": ["3", "Numeric choice"],
    "editor.options.lines.four": ["4", "Numeric choice"],
    "editor.sections.promo_grid.card_size_standard": ["Standard", "Same wording in German"],
    "editor.sections.lookbook.name": ["Lookbook", "Same wording in German"],
    "editor.sections.lookbook.look": ["Look", "Same wording in German"],
    "editor.sections.footer_bar.row_three": ["3", "Numeric choice"],
    "editor.sections.footer_bar.row_one": ["1", "Numeric choice"],
    "editor.sections.footer_bar.row_two": ["2", "Numeric choice"],
    "editor.sections.collection.banner": ["Banner", "Same wording in German"],
    "editor.sections.countdown_timer.countdown": ["Countdown", "Same wording in German"],
    "editor.sections.newsletter.name": ["Newsletter", "Same wording in German"],
    "editor.sections.video.name": ["Video", "Same wording in German"],
    "editor.sections.blog.name": ["Blog", "Same wording in German"],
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
    "editor.settings_schema.colors.text": ["Text", "Same wording in German"],
  },
  nl: {
    "shop.404.title": ["404", "Status code"],
    "shop.accessibility.logo": ["Logo", "Same wording in Dutch"],
    "shop.blog.facebook": ["Facebook", "Network name"],
    "shop.blog.twitter": ["Twitter", "Network name"],
    "shop.blog.pinterest": ["Pinterest", "Network name"],
    "shop.collection.product_count.one": ["{{ count }} product", "Same wording in Dutch"],
    "shop.collections.product_count.one": ["{{ count }} product", "Same wording in Dutch"],
    "shop.header.account": ["Account", "Same wording in Dutch"],
    "shop.product.safety.sku": ["SKU", "Stock identifier"],
    "shop.product.safety.barcode": ["Barcode", "Same wording in Dutch"],
    "shop.product.sku": ["SKU", "Stock identifier"],
    "shop.product.variant": ["Variant", "Same wording in Dutch"],
    "shop.sections.lookbook.label": ["Lookbook", "Same wording in Dutch"],
    "editor.general.menu": ["Menu", "Same wording in Dutch"],
    "editor.general.logo": ["Logo", "Same wording in Dutch"],
    "editor.labels.account": ["Account", "Same wording in Dutch"],
    "editor.labels.menu": ["Menu", "Same wording in Dutch"],
    "editor.labels.link": ["Link", "Same wording in Dutch"],
    "editor.labels.logo": ["Logo", "Same wording in Dutch"],
    "editor.labels.badge": ["Badge", "Same wording in Dutch"],
    "editor.labels.sku": ["SKU", "Stock identifier"],
    "editor.labels.popup": ["Pop-up", "Same wording in Dutch"],
    "editor.labels.variant": ["Variant", "Same wording in Dutch"],
    "editor.labels.product": ["Product", "Same wording in Dutch"],
    "editor.labels.payment_terms": ["Shop Pay Installments", "Payment service name"],
    "editor.options.page_width.compact": ["Compact", "Same wording in Dutch"],
    "editor.options.icon.chat": ["Chat", "Same wording in Dutch"],
    "editor.options.icon.info": ["Info", "Same wording in Dutch"],
    "editor.options.lines.one": ["1", "Numeric choice"],
    "editor.options.lines.two": ["2", "Numeric choice"],
    "editor.options.lines.three": ["3", "Numeric choice"],
    "editor.options.lines.four": ["4", "Numeric choice"],
    "editor.sections.main_product.garan_label": ["Label", "Same wording in Dutch"],
    "editor.sections.main_product.media": ["Media", "Same wording in Dutch"],
    "editor.sections.lookbook.name": ["Lookbook", "Same wording in Dutch"],
    "editor.sections.lookbook.look": ["Look", "Same wording in Dutch"],
    "editor.sections.footer_bar.row_three": ["3", "Numeric choice"],
    "editor.sections.footer_bar.row_one": ["1", "Numeric choice"],
    "editor.sections.footer_bar.row_two": ["2", "Numeric choice"],
    "editor.sections.footer_bar.country_label": ["Label", "Same wording in Dutch"],
    "editor.sections.collection.banner": ["Banner", "Same wording in Dutch"],
    "editor.sections.marquee.item": ["Item", "Same wording in Dutch"],
    "editor.sections.video.name": ["Video", "Same wording in Dutch"],
    "editor.sections.blog.name": ["Blog", "Same wording in Dutch"],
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
    { meaning: /\bvendor\b/i, use: /myyjä/i, avoid: /toimittaja/i },
    { meaning: /Online Store >/, use: /Verkkokauppa >/ },
  ],
  sv: [
    { meaning: /(?<!sort )\boptions?\b/i, use: /alternativ/i },
    { meaning: /\bpolic(?:y|ies)\b/i, use: /policy/i },
    { meaning: /Shopify admin|in Shopify under/i, use: /Shopify-admin/i },
    { meaning: /EU responsible person/i, use: /ansvarig person i EU/i },
    { meaning: /\bvendor\b/i, use: /säljare/i },
    { meaning: /Online Store >/, use: /Webbshop >/ },
  ],
  da: [
    { meaning: /(?<!sort )\boptions?\b/i, use: /valgmulighed/i },
    { meaning: /\bpolic(?:y|ies)\b/i, use: /politik/i },
    { meaning: /Shopify admin|in Shopify under/i, use: /Shopify-administratoren/i },
    { meaning: /EU responsible person/i, use: /ansvarlig person i EU/i },
    { meaning: /\bvendor\b/i, use: /forhandler/i },
    { meaning: /Online Store >/, use: /Webshop >/ },
  ],
  nb: [
    { meaning: /(?<!sort )\boptions?\b/i, use: /alternativ/i },
    { meaning: /\bpolic(?:y|ies)\b/i, use: /retningslinje/i },
    { meaning: /Shopify admin|in Shopify under/i, use: /Shopify-administratoren/i },
    { meaning: /EU responsible person/i, use: /ansvarlig person i EU/i },
    { meaning: /\bvendor\b/i, use: /selger/i },
    { meaning: /Online Store >/, use: /Nettbutikk >/ },
  ],
  de: [
    { meaning: /(?<!sort )\boptions?\b/i, use: /option/i },
    { meaning: /\bpolic(?:y|ies)\b/i, use: /richtlinie/i },
    { meaning: /Shopify admin|in Shopify under/i, use: /Shopify-Adminbereich/i },
    { meaning: /EU responsible person/i, use: /verantwortliche[nr]? Person in der EU/i },
    { meaning: /\bvendor\b/i, use: /anbieter/i },
    { meaning: /Online Store >/, use: /Onlineshop >/ },
  ],
  nl: [
    { meaning: /(?<!sort )\boptions?\b/i, use: /optie/i },
    { meaning: /\bpolic(?:y|ies)\b/i, use: /beleid/i },
    { meaning: /Shopify admin|in Shopify under/i, use: /Shopify-beheercentrum/i },
    { meaning: /EU responsible person/i, use: /verantwoordelijke persoon in de EU/i },
    { meaning: /\bvendor\b/i, use: /verkoper/i },
    { meaning: /Online Store >/, use: /Webshop >/ },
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
