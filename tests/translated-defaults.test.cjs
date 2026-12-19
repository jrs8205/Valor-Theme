const test = require("node:test");
const assert = require("node:assert/strict");
const { readdirSync } = require("node:fs");
const path = require("node:path");
const { read, schemaOf } = require("./footer-fixture.cjs");
const { themeSettings, defaults, products, sampleImage, markup, render, sectionPages } = require("./section-render.cjs");

const open = sectionPages(5000, false);
const json = (file) => JSON.parse(read(file).replace(/^\/\*[\s\S]*?\*\//, ""));
const cartSchema = schemaOf("sections/main-cart.liquid");
const list = schemaOf("sections/collections.liquid");
const product = schemaOf("sections/main-product.liquid");
const blockFields = (owner, type) => owner.blocks.find((b) => b.type === type).settings;
const field = (fields, id) => fields.find((s) => s.id === id);
const cartDefaults = {
  "main-cart.empty_recommendations_heading": "You may also like",
  "main-cart.shipping_note.note": "<p>Shipping and taxes calculated at checkout</p>",
  "main-cart.trust_badges.heading": "Secure checkout",
};

test("the renderer supplies the store's unsaved and cleared field values by type", () => {
  const fields = ["text", "textarea", "richtext", "html", "inline_richtext", "liquid", "url"].map((type) => ({ id: type, type }));
  const cleared = Object.fromEntries(fields.map((f) => [f.id, ""]));
  assert.deepEqual(defaults(fields), { ...cleared, inline_richtext: null, liquid: null, url: null });
  assert.deepEqual(defaults(fields, cleared), { ...cleared, liquid: null, url: null });
});

test("the shipped store saves every text default except the three translated cart texts and payment brands", () => {
  const missing = {};
  function visit(name, schema, values) {
    for (const f of schema.settings || []) {
      if (!["text", "textarea", "inline_richtext", "richtext", "html", "liquid"].includes(f.type) || !f.default) continue;
      if (!Object.hasOwn(values.settings || {}, f.id)) missing[name + "." + f.id] = f.default;
    }
    for (const block of Object.values(values.blocks || {})) {
      const local = schema.blocks?.find((b) => b.type === block.type);
      visit(name + "." + block.type, local || schemaOf("blocks/" + block.type + ".liquid"), block);
    }
  }
  function checkSections(data) {
    for (const s of Object.values(data.sections || {})) visit(s.type, schemaOf("sections/" + s.type + ".liquid"), s);
  }
  const { current } = json("config/settings_data.json");
  visit("theme", { settings: themeSettings }, { settings: current });
  checkSections(current);
  for (const dir of ["templates", "sections"]) {
    for (const file of readdirSync(path.join(__dirname, "..", dir), { recursive: true })) {
      if (file.endsWith(".json")) checkSections(json(path.join(dir, file)));
    }
  }
  assert.deepEqual(missing, { ...cartDefaults, "main-cart.trust_badges.content": "<p>Visa · Mastercard · PayPal · Apple Pay</p>" });
});

test("empty fields that use a translation tell the merchant so and have no schema text", () => {
  const featured = schemaOf("sections/featured-product.liquid");
  for (const f of [
    ...["legal_guarantee_label", "sale_badge_text", "soldout_badge_text", "suggestion_action_text"].map((id) => field(themeSettings, id)),
    ...["copy", "shop_link", "print"].map((key) => field(themeSettings, "gift_card_" + key + "_text")),
    field(cartSchema.settings, "heading"), field(list.settings, "title"),
    ...["collection", "search"].flatMap((name) => {
      const { settings } = schemaOf("sections/" + name + ".liquid");
      return ["filter_button_text", "filter_clear_text"].map((id) => field(settings, id));
    }),
    field(schemaOf("sections/collection.liquid").settings, "empty_button_text"),
    field(schemaOf("sections/search.liquid").settings, "empty_link_text"),
    field(schemaOf("sections/blog.liquid").settings, "read_more_text"),
    field(schemaOf("sections/article.liquid").settings, "post_text"),
    ...["facebook", "twitter", "pinterest"].map((key) =>
      field(blockFields(schemaOf("sections/article.liquid"), "share"), key + "_text")),
    ...["collection", "collections", "search", "blog", "article"].flatMap((name) => {
      const { settings } = schemaOf("sections/" + name + ".liquid");
      return ["pagination_previous_text", "pagination_next_text"].map((id) => field(settings, id));
    }),
    ...[product, featured].map((s) => field(blockFields(s, "description"), "collapsible_heading")),
  ]) {
    assert.ok(!("default" in f), f.id);
    assert.equal(f.info, "t:labels.translated_text_info", f.id);
  }
});

const translations = {
  "general.legal_guarantee.default_label": "Garantía & l'achat",
  "product.sale": "Oferta & l'été",
  "product.sold_out": "Agotado & l'été",
  "cart.heading": "Carrito & l'achat",
  "cart.title": "Cesta & l'achat",
  "collections.title": "Colecciones & l'été",
  "cart.recommendations_heading": "También & l'été",
  "cart.shipping_note_html": "<p>Envíos &amp; tasas</p>",
  "cart.secure_checkout": "Compra & l'été",
  "product.description": "Descripción & l'été",
  "product.safety.heading": "Seguridad & l'été",
  "general.heading": "Título & l'été",
  "general.collapsible_row": "Fila & l'été",
  "sections.collection_list.placeholder": "Colección & l'été",
  "accessibility.logo": "Marca & l'été",
};

const own = "L'offre & le prix";
const cartTemplate = json("templates/cart.json").sections.main;
function cartPage(empty, locale, saved = {}) {
  const section = {
    id: "Cart",
    settings: defaults(cartSchema.settings, { ...cartTemplate.settings, show_empty_recommendations: true, ...saved }),
    blocks: cartTemplate.block_order.map((id) => {
      const { type, settings } = cartTemplate.blocks[id];
      return { id, type, settings: defaults(blockFields(cartSchema, type), { ...settings, ...saved[type] }) };
    }),
  };
  return markup("main-cart", section, {
    translations: locale,
    cart: { item_count: empty ? 0 : 1, items: [], cart_level_discount_applications: [], discount_codes: [] },
  });
}

test("cart defaults translate in both states, rich text stays rich and clearing an optional field removes it", async (t) => {
  const page = await open(t);
  const optional = [
    ".valor-collection-heading__title", ".valor-cart__block--shipping-note", ".valor-cart__trust-badges-heading",
  ];
  for (const state of ["english", "unsaved", "default", "own", "cleared"]) {
    const locale = state === "english" ? {} : translations;
    const saved = {};
    if (state === "default") {
      const [recs, note, heading] = Object.values(cartDefaults);
      Object.assign(saved, { empty_recommendations_heading: recs, shipping_note: { note }, trust_badges: { heading } });
    }
    if (state === "own" || state === "cleared") {
      const value = state === "own" ? own : "";
      saved.heading = value;
      saved.empty_recommendations_heading = value && "<em>" + value + "</em>";
      saved.shipping_note = { note: value && "<p><strong>" + value + "</strong></p>" };
      saved.trust_badges = { heading: value };
    }
    await page.setContent(cartPage(true, locale, saved) + cartPage(false, locale, saved));
    const text = async (sel) => (await page.locator(sel).allTextContents()).map((s) => s.trim());
    const title = state === "own" ? own : state === "english" ? "Shopping cart" : translations["cart.heading"];
    assert.deepEqual(await text(".valor-cart__heading"), [title, title], state);
    const expected = {
      english: ["You may also like", "Shipping and taxes calculated at checkout", "Secure checkout"],
      own: [own, own, own],
    }[state] || [translations["cart.recommendations_heading"], "Envíos & tasas", translations["cart.secure_checkout"]];
    for (const [i, sel] of optional.entries()) {
      assert.deepEqual(await text(sel), state === "cleared" ? [] : [expected[i]], state + " " + sel);
    }
    if (state === "own") assert.equal(await page.locator(optional[0] + " em," + optional[1] + " strong").count(), 2);
    assert.deepEqual(await text(".valor-cart__trust-badges-content"), ["Visa · Mastercard · PayPal · Apple Pay"]);
  }
});

test("the shipped and cleared cart headings both use the page translation", async (t) => {
  const page = await open(t);
  await page.setContent(cartPage(true, {}) + cartPage(true, {}, { heading: "" }));
  const headings = await page.locator(".valor-cart__heading").allTextContents();
  assert.deepEqual(headings.map((s) => s.trim()), ["Shopping cart", "Shopping cart"]);
});

test("the notice, both badges and the collection list follow the language unless the merchant supplies text", async (t) => {
  const page = await open(t);
  for (const state of ["english", "unsaved", "own", "cleared"]) {
    const locale = state === "english" ? {} : translations;
    const value = state === "own" ? own : "";
    const settings = { ...defaults(themeSettings), legal_guarantee_notice: "file", show_sale_percentage: false };
    const section = { settings: defaults(list.settings) };
    if (["own", "cleared"].includes(state)) {
      Object.assign(settings, { legal_guarantee_label: value, sale_badge_text: value, soldout_badge_text: value });
      section.settings.title = value && "<em>" + value + "</em>";
    }
    const cards = [true, false].map((available) => render("snippets/product-card.liquid", {
      settings, translations: locale, product: { ...products[0], available },
    }));
    await page.setContent(cards.join("") + render("snippets/legal-guarantee-notice.liquid", { settings, translations: locale }) +
      markup("collections", section, { translations: locale, collections: [] }));
    const actual = await page.locator(".valor-card__badge,.valor-legal-guarantee-trigger,.valor-collections-page__header > h1").allTextContents();
    assert.deepEqual(actual.map((s) => s.trim()), state === "english" ?
      ["Sale", "Sold out", "Your legal guarantee rights", "Collections"] :
      ["product.sale", "product.sold_out", "general.legal_guarantee.default_label", "collections.title"].map((key) => value || locale[key]), state);
    if (value) assert.equal(await page.locator(".valor-collections-page__header > h1 em").count(), 1);
  }
});

test("row titles, a missing collection and a logo without alt text have translated fallbacks", async (t) => {
  const page = await open(t);
  for (const value of ["", own]) {
    const title = { heading: value, content: "Text", warnings: "Warning" };
    const description = { ...defaults(blockFields(product, "description")), display_style: "collapsible" };
    if (value) description.collapsible_heading = value;
    const row = (name, settings) => render("snippets/product-" + name + ".liquid", {
      translations, product: { description: "Copy" }, block: { settings },
    });
    const section = (name, settings) => markup(name, { settings: {}, blocks: [{ settings }] }, { translations });
    await page.setContent(
      row("description", description) + row("collapsible-tab", title) + row("safety", title) +
      section("collapsible-content", title) + section("collection-list", { collection: { title: value } }) +
      section("logo-list", { image: { ...sampleImage(0), alt: value } }),
    );
    const actual = await page.locator(".valor-mp__collapsible-heading,.valor-collapsible-row__heading,.valor-collection-list-card__title").allTextContents();
    assert.deepEqual(actual.map((s) => s.trim()), [
      "product.description", "general.heading", "product.safety.heading", "general.collapsible_row", "sections.collection_list.placeholder",
    ].map((key) => value || translations[key]));
    assert.equal(await page.locator(".valor-logo-list__image").getAttribute("alt"), value || translations["accessibility.logo"]);
  }
});

test("collection counts do not append an English word to the translation", async (t) => {
  const page = await open(t);
  const collections = [0, 1, 2].map((all_products_count) => ({ all_products_count }));
  for (const language of ["es", "en"]) {
    const translations = language === "es" ?
      { "collections.product_count_singular": "1 producto", "collections.product_count": "{{ count }} productos" } : {};
    await page.setContent(markup("collections", { settings: {} }, { translations, collections }));
    const counts = await page.locator(".valor-collection-card__count").allTextContents();
    assert.deepEqual(counts.map((s) => s.trim()), language === "es" ?
      ["0 productos", "1 producto", "2 productos"] : ["0 products", "1 product", "2 products"]);
  }
});
