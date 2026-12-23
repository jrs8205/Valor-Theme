const test = require("node:test");
const assert = require("node:assert/strict");
const { schemas, sources } = require("./theme-sources.cjs");
const { section: productSection } = require("./product-fixture.cjs");
const { read, schemaOf } = require("./footer-fixture.cjs");
const { themeSettings, defaults, products, sampleImage, markup, model, render, sectionPages } = require("./section-render.cjs");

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

// Sample identity includes the owner. For instance, the Contact us preset row
// is merchant content, while the contact form's heading names a fixed function.
const functions = {
  "article.share.share_label": ["Share", "blog.share", ".valor-article__share-label"],
  "collapsible-content.collapsible_row.heading": ["Collapsible row", "general.collapsible_row", ".valor-collapsible-row__heading", "translated"],
  "collection-list.title": ["Collections", "collections.title", ".valor-collection-heading__title"],
  "contact-form.heading": ["Contact us", "defaults.contact_us", ".valor-contact-form__heading"],
  "countdown-timer.button_label": ["Shop now", "sections.collection_list.shop_now", ".valor-countdown .valor-section-button"],
  "featured-collection.title": ["Featured products", "defaults.featured_products", ".valor-collection-heading__title"],
  "featured-product.share.share_label": ["Share", "product.share", ".valor-mp__share-btn > span:last-child", "translated"],
  "featured-product.collapsible_tab.heading": ["Collapsible row", "general.collapsible_row", ".valor-mp__collapsible-heading", "general.heading"],
  "featured-product.popup.text": ["Size guide", "product.size_guide", ".valor-mp__popup-trigger,.valor-mp__popup-dialog-heading", "translated"],
  "footer.newsletter_heading": ["Subscribe to our emails", "defaults.subscribe", ".valor-footer__block-heading"],
  "footer.link_list.heading": ["Quick links", "defaults.quick_links", ".valor-footer__heading-text,.valor-footer__heading-button span:not([aria-hidden])"],
  "footer.social.heading": ["Follow us", "defaults.follow_us", ".valor-footer__heading-text,.valor-footer__heading-button span:not([aria-hidden])"],
  "header.mega_menu.promo_link_label": ["Shop now", "sections.collection_list.shop_now", ".valor-header-promo__link-label"],
  "main-product.complementary.heading": ["Pairs well with", "defaults.pairs_well", ".valor-mp__complementary-heading"],
  "main-product.share.share_label": ["Share", "product.share", ".valor-mp__share-btn > span:last-child", "translated"],
  "main-product.collapsible_tab.heading": ["Collapsible row", "general.collapsible_row", ".valor-mp__collapsible-heading", "general.heading"],
  "main-product.popup.text": ["Size guide", "product.size_guide", ".valor-mp__popup-trigger,.valor-mp__popup-dialog-heading", "translated"],
  "main-product.product_safety.heading": ["Product safety", "product.safety.heading", ".valor-mp__collapsible-heading", "translated"],
  "newsletter.heading.heading": ["Subscribe to our emails", "defaults.subscribe", ".valor-copy-heading"],
  "recently-viewed-products.title": ["Recently viewed", "defaults.recently_viewed", ".valor-collection-heading__title"],
  "related-products.title": ["You may also like", "defaults.related_products", ".valor-collection-heading__title"],
  "video.buttons.button_label_1": ["Shop now", "sections.collection_list.shop_now", ".valor-video__buttons a"],
};

const merchantContent = {
  "blocks/text.text": ["Text"],
  "announcement-bar.announcement.text": ["Welcome to our store"],
  "collapsible-content.heading": ["Collapsible content"],
  "collapsible-content.collapsible_row.heading": ["Shipping and delivery", "Returns and exchanges", "Materials and care", "Contact us"],
  "countdown-timer.badge": ["Limited time"],
  "countdown-timer.title": ["Promotion ends soon"],
  "countdown-timer.text": ["<p>Add a short promo message for the campaign.</p>"],
  "countdown-timer.end_time": ["23:59"],
  "countdown-timer.timezone_offset": ["+00:00"],
  "countdown-timer.expired_message": ["This promotion has ended."],
  "featured-product.text.text": ["Text block"],
  "featured-product.custom_text.text": ["<p>Free shipping on orders over €50.</p>"],
  "footer-bar.text.text": ["© [year] [shop_name]"],
  "footer.text.heading": ["Heading", "About us"],
  "footer.text.subtext": ["<p>Share contact information, store details, and brand content with your customers.</p>"],
  "icon-columns.column.title": ["Column title", "Free shipping", "Secure payment", "Easy returns", "Friendly support"],
  "icon-columns.column.text": ["<p>Pair this column with an icon to highlight a feature.</p>", "<p>On orders over €50.</p>", "<p>Encrypted checkout.</p>", "<p>30-day return policy.</p>", "<p>We're here to help.</p>"],
  "image-banner.heading.heading": ["Image banner", "Browse our latest products"],
  "image-banner.subheading.subheading": ["<p>Tell your brand's story through images.</p>", "<p>Discover the new collection.</p>"],
  "image-with-text.heading.heading": ["Image with text"],
  "image-with-text.caption.caption": ["Add a tagline"],
  "image-with-text.text.text": ["<p>Pair text with an image to focus on your chosen product, collection, or blog post.</p>"],
  "logo-list.heading": ["As featured in"],
  "lookbook.heading": ["Lookbook"],
  "main-cart.trust_badges.content": ["<p>Visa · Mastercard · PayPal · Apple Pay</p>"],
  "main-product.text.text": ["Text block"],
  "marquee.separator": ["—"],
  "marquee.item.text": ["Free shipping on orders over €50", "Free shipping over €50", "Secure checkout", "30-day returns", "Worldwide delivery", "Premium quality"],
  "newsletter.paragraph.text": ["<p>Be the first to know about new collections and exclusive offers.</p>"],
  "promo-grid.heading": ["Shop by story"],
  "promo-grid.promo.heading": ["Promotion"],
  "rich-text.heading.heading": ["Talk about your brand"],
  "rich-text.caption.caption": ["Add a tagline"],
  "rich-text.text.text": ["<p>Share information about your brand with your customers. Describe a product, make announcements, or welcome customers to your store.</p>"],
  "shop-the-look.heading": ["Shop the look"],
  "shop-the-look.text": ["<p>Connect lifestyle imagery with the products featured in it.</p>"],
  "slideshow.slide.heading": ["Slideshow"],
  "slideshow.slide.text": ["<p>Highlight a campaign, collection, or brand story.</p>"],
  "testimonials.heading": ["What our customers say"],
  "testimonials.testimonial.quote": ["<p>Add a customer review here. Share what people love about your product or service.</p>"],
  "testimonials.testimonial.author": ["Customer name"],
  "testimonials.testimonial.role": ["Verified buyer"],
  "video.heading": ["Video"],
  "video.heading.heading": ["Video hero"],
  "video.subheading.subheading": ["<p>Tell your brand's story through video.</p>"],
  "image-banner.buttons.button_label_1": ["Shop all"],
  "collection-list.title": ["Shop by category"],
  "main-product.collapsible_tab.heading": ["Shipping & Returns"],
};

function textSettings(owner) {
  return (owner.settings || []).filter((item) =>
    ["text", "textarea", "inline_richtext", "richtext", "html", "liquid"].includes(item.type));
}

test("classify all schema defaults, default blocks, presets, theme settings and shipped templates", () => {
  const seen = new Set();
  const functionsSeen = new Set();
  const unclassified = [];
  function record(name, value) {
    if (!value) return;
    if (value === cartDefaults[name] || value === functions[name]?.[0]) functionsSeen.add(name);
    else if (merchantContent[name]?.includes(value)) seen.add(name + ":" + value);
    else unclassified.push([name, value]);
  }
  function visit(name, schema, instance) {
    for (const f of textSettings(schema)) {
      const key = name + "." + f.id;
      if (!instance && functions[key]?.[3] === "translated") {
        assert.ok(!("default" in f), key);
        assert.equal(f.info, "t:labels.translated_text_info", key);
        functionsSeen.add(key);
      }
      record(key, instance ? instance.settings?.[f.id] : f.default);
    }
    if (!instance) {
      for (const block of schema.blocks || []) visit(name + "." + block.type, block);
      if (schema.default) visit(name, schema, schema.default);
      for (const preset of schema.presets || []) visit(name, schema, preset);
      return;
    }
    for (const block of Object.values(instance.blocks || {})) {
      const local = schema.blocks?.find((b) => b.type === block.type && b.settings);
      const type = "blocks/" + block.type;
      visit(local ? name + "." + block.type : type, local || schemas[type] || {}, block);
    }
  }
  for (const [name, schema] of Object.entries(schemas)) visit(name, schema);
  visit("theme", { settings: themeSettings });
  const { current } = json("config/settings_data.json");
  visit("theme", { settings: themeSettings }, { settings: current });
  const shipped = [current];
  for (const file of Object.keys(sources)) {
    if (/^(sections|templates)\/.*\.json$/.test(file)) shipped.push(json(file));
  }
  for (const store of shipped) {
    for (const section of Object.values(store.sections || {})) visit(section.type, schemas[section.type], section);
  }
  assert.deepEqual(unclassified, []);
  assert.deepEqual(seen, new Set(Object.entries(merchantContent).flatMap(([name, values]) => values.map((v) => name + ":" + v))));
  assert.deepEqual(functionsSeen, new Set([...Object.keys(functions), ...Object.keys(cartDefaults)]));
});

function sampleMarkup(path, value, translations) {
  const parts = path.split(".");
  const id = parts.pop();
  const [name, type] = parts;
  const schema = schemas[name];
  const saved = value === undefined ? {} : { [id]: value };
  if (name === "main-product" || name === "featured-product") {
    return productSection(name, { types: [type], fields: { [type]: saved }, extra: { translations } });
  }
  const section = { id: name, settings: defaults(schema.settings, type ? {} : saved), blocks: [] };
  if (type) {
    const preset = name === "video" ? schema.presets[1].blocks.find((block) => block.type === type).settings : {};
    const settings = defaults(blockFields(schema, type), { ...preset, ...saved });
    if (name === "header") {
      const header = model("header");
      Object.assign(header.blocks[0].settings, { show_promo_link: true }, saved);
      return markup(name, header, { translations });
    }
    if (type === "link_list") settings.menu = { title: "Menu", links: [{ title: "Shop", url: "/" }] };
    if (type === "buttons") Object.assign(settings, { show_button_1: true, button_link_1: "#shop" });
    section.blocks.push({ id: type, type, settings });
  }
  if (name === "footer") Object.assign(section.settings, { mobile_columns: "all", newsletter_enable: !type });
  if (name === "countdown-timer") Object.assign(section.settings, { show_button: true, button_link: "#shop" });
  return markup(name, section, { translations, article: { title: "Post", url: "/post" },
    recommendations: { performed: true, products_count: 1, products: products.slice(0, 1) } });
}

test("every fixed function resolves fresh and saved samples, custom text, store translations and clears", async (t) => {
  const page = await open(t);
  const errors = [];
  for (const [path, [sample, key, selector, clear]] of Object.entries(functions)) {
    const translated = "Traduit " + key + ' & "ici" <b>';
    const dictionary = { [key]: translated, "general.heading": "Titre" };
    const custom = sample + " & O'Brien";
    const store = "Kaupan käännös";
    const blank = clear === "translated" ? translated : clear ? dictionary[clear] : "";
    for (const [state, value, expected] of [
      ["english", undefined, sample], ["fresh", undefined, translated], ["saved", sample, translated], ["own", custom, custom],
      ["localized", store, store], ["clear", "", blank], ["spaces around", " " + sample + " ", sample],
    ]) {
      const html = sampleMarkup(path, value, state === "english" ? {} : dictionary);
      const texts = await page.evaluate(({ html, selector }) => {
        const doc = new DOMParser().parseFromString(html, "text/html");
        return [...doc.querySelectorAll(selector)].map((el) => el.textContent.trim());
      }, { html, selector });
      if ((Boolean(expected) !== (texts.length > 0)) || texts.some((text) => text !== expected) || html.includes("Translation missing"))
        errors.push({ path, state, texts, expected });
    }
  }
  assert.deepEqual(errors, []);
});

test("a promotion with a hidden link label gives the image a name escaped once", async (t) => {
  const page = await open(t);
  const translated = 'L\'été & "soleil" <ici>';
  const custom = "Tom's & <b>";
  for (const [label, alt, expected] of [["Shop now", "", translated], [custom, "", custom],
    ["Shop now", custom, custom], ["", "", "#promo"]]) {
    const header = model("header");
    Object.assign(header.blocks[0].settings, { promo_image: { ...sampleImage(1), alt }, promo_link_label: label,
      show_promo_link: false, promo_heading: "", promo_badge: "", promo_text: "" });
    await page.setContent(markup("header", header, { translations: { "sections.collection_list.shop_now": translated } }));
    const images = page.locator("a.valor-header-promo__feature .valor-header-promo__image");
    assert.ok(await images.count());
    for (const image of await images.all()) assert.equal(await image.getAttribute("alt"), expected);
    assert.equal(await page.locator(".valor-header-promo__feature .valor-header-promo__link-label").count(), 0);
  }
});

test("image_tag receives plain names for logos, covers, cart items and the two guarantee pictures", async (t) => {
  const page = await open(t);
  const title = 'Tom\'s "shop" & <b>';
  const image = { ...sampleImage(0), alt: "" };
  const names = { "general.legal_guarantee.default_label": title, "general.legal_guarantee.garan_label_title": title };
  const video = { show_play_button: true, video_url: "https://youtu.be/abcd", cover_image: image, video_alt: title };
  const output = [
    markup("password", { settings: { logo: image } }, { shop: { name: title } }),
    markup("video", { settings: video, blocks: [] }),
    render("snippets/cart-line-item.liquid", { item: { image, title, product: { title } } }),
    render("snippets/legal-guarantee-notice.liquid", { mode: "dialog", settings: { legal_guarantee_notice: image }, translations: names }),
    productSection("main-product", { types: ["legal_guarantee"], fields: { legal_guarantee: { garan_label: image } },
      extra: { translations: names } }),
  ];
  const actual = await page.evaluate((html) => {
    const parser = new DOMParser();
    return html.map((source) => parser.parseFromString(source, "text/html")
      .querySelector(".valor-password__logo, .valor-video__cover-img, .valor-cart-item__image, .valor-legal-popover__image")?.alt);
  }, output);
  assert.deepEqual(actual, output.map(() => title));
});

test("empty product examples use their own labels only in the editor", async (t) => {
  const page = await open(t);
  for (const [path, [sample, key]] of Object.entries(functions)) {
    const [name, type, id] = path.split(".");
    if (!["popup", "product_safety", "collapsible_tab"].includes(type)) continue;
    const translated = "Détails & l'été <b>";
    const translations = { [key]: translated, "general.heading": "Titre" };
    const custom = 'Mon "titre" & <i>';
    for (const [value, expected] of [[undefined, translated], [sample, translated], [custom, custom],
      ["", translated]]) {
      const fields = { [type]: { content: "", show_identifiers: false, ...(value === undefined ? {} : { [id]: value }) } };
      const example = (design_mode) => productSection(name, { types: [type], fields, extra: { request: { design_mode }, translations } });
      const selector = ".valor-mp__" + (type === "popup" ? "popup" : "collapsible") + "-empty-heading";
      await page.setContent(example(true));
      assert.deepEqual(await page.locator(selector).allTextContents(), [expected], path);
      assert.ok(!example(false).includes(selector.slice(1)), path);
    }
  }
});

test("cleared product tabs keep the page's own title even when it matches the row sample", () => {
  const html = productSection("main-product", { types: ["collapsible_tab"],
    fields: { collapsible_tab: { heading: "", page: { title: "Collapsible row" } } },
    extra: { translations: { "general.collapsible_row": "Ligne" } } });
  assert.match(html, /valor-mp__collapsible-heading">\s*Collapsible row\s*<\/span>/);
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
  const localized = "Kaupan käännös";
  for (const state of ["english", "unsaved", "default", "own", "localized", "cleared"]) {
    const locale = state === "english" ? {} : translations;
    const saved = {};
    if (state === "default") {
      const [recs, note, heading] = Object.values(cartDefaults);
      Object.assign(saved, { empty_recommendations_heading: recs, shipping_note: { note }, trust_badges: { heading } });
    }
    const value = { own, localized, cleared: "" }[state];
    if (value !== undefined) {
      saved.heading = value;
      saved.empty_recommendations_heading = value && "<em>" + value + "</em>";
      saved.shipping_note = { note: value && "<p><strong>" + value + "</strong></p>" };
      saved.trust_badges = { heading: value };
    }
    await page.setContent(cartPage(true, locale, saved) + cartPage(false, locale, saved));
    const text = async (sel) => (await page.locator(sel).allTextContents()).map((s) => s.trim());
    const title = value || (state === "english" ? "Shopping cart" : translations["cart.heading"]);
    assert.deepEqual(await text(".valor-cart__heading"), [title, title], state);
    const expected = {
      english: ["You may also like", "Shipping and taxes calculated at checkout", "Secure checkout"],
      own: [own, own, own],
      localized: [localized, localized, localized],
    }[state] || [translations["cart.recommendations_heading"], "Envíos & tasas", translations["cart.secure_checkout"]];
    for (const [i, sel] of optional.entries()) {
      assert.deepEqual(await text(sel), state === "cleared" ? [] : [expected[i]], state + " " + sel);
    }
    if (value) assert.equal(await page.locator(optional[0] + " em," + optional[1] + " strong").count(), 2);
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
    const price = productSection("main-product", { types: ["price"], extra: { settings, translations: locale } });
    const cards = [true, false].map((available) => render("snippets/product-card.liquid", {
      settings, translations: locale, product: { ...products[0], available },
    }));
    await page.setContent(cards.join("") + price + render("snippets/legal-guarantee-notice.liquid", { settings, translations: locale }) +
      markup("collections", section, { translations: locale, collections: [] }));
    const actual = await page.locator(".valor-card__badge,.valor-legal-guarantee-trigger,.valor-collections-page__header > h1").allTextContents();
    assert.equal((await page.locator(".valor-mp__price-badge").textContent()).trim(), actual[0].trim(), state);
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
      { "collections.product_count": { one: "{{ count }} producto", other: "{{ count }} productos" } } : {};
    await page.setContent(markup("collections", { settings: {} }, { translations, collections }));
    const counts = await page.locator(".valor-collection-card__count").allTextContents();
    assert.deepEqual(counts.map((s) => s.trim()), language === "es" ?
      ["0 productos", "1 producto", "2 productos"] : ["0 products", "1 product", "2 products"]);
  }
});
