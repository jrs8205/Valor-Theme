const test = require("node:test");
const assert = require("node:assert/strict");
const { schemas, sources } = require("./theme-sources.cjs");
const { section: productSection } = require("./product-fixture.cjs");
const { read, schemaOf } = require("./footer-fixture.cjs");
const fi = require("../locales/fi.schema.json");
const { schemaLabel, themeSettings, defaults, products, sampleImage, markup, model, render, sectionPages } = require("./section-render.cjs");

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

// Saved examples must survive even if they equal the former English sample.
const functions = {
  "article.share.share_label": ["Share", ".valor-article__share-label"],
  "collapsible-content.collapsible_row.heading": ["Collapsible row", ".valor-collapsible-row__heading", "general.collapsible_row"],
  "collection-list.title": ["Collections", ".valor-collection-heading__title"],
  "contact-form.heading": ["Contact us", ".valor-contact-form__heading"],
  "countdown-timer.button_label": ["Shop now", ".valor-countdown .valor-section-button"],
  "featured-collection.title": ["Featured products", ".valor-collection-heading__title"],
  "featured-product.share.share_label": ["Share", ".valor-mp__share-btn > span:last-child", "product.share"],
  "featured-product.collapsible_tab.heading": ["Collapsible row", ".valor-mp__collapsible-heading", "general.heading"],
  "featured-product.popup.text": ["Size guide", ".valor-mp__popup-trigger,.valor-mp__popup-dialog-heading", "product.size_guide"],
  "footer.newsletter_heading": ["Subscribe to our emails", ".valor-footer__block-heading"],
  "footer.link_list.heading": ["Quick links", ".valor-footer__heading-text,.valor-footer__heading-button span:not([aria-hidden])"],
  "footer.social.heading": ["Follow us", ".valor-footer__heading-text,.valor-footer__heading-button span:not([aria-hidden])"],
  "header.mega_menu.promo_link_label": ["Shop now", ".valor-header-promo__link-label"],
  "main-product.complementary.heading": ["Pairs well with", ".valor-mp__complementary-heading"],
  "main-product.share.share_label": ["Share", ".valor-mp__share-btn > span:last-child", "product.share"],
  "main-product.collapsible_tab.heading": ["Collapsible row", ".valor-mp__collapsible-heading", "general.heading"],
  "main-product.popup.text": ["Size guide", ".valor-mp__popup-trigger,.valor-mp__popup-dialog-heading", "product.size_guide"],
  "main-product.product_safety.heading": ["Product safety", ".valor-mp__collapsible-heading", "product.safety.heading"],
  "newsletter.heading.heading": ["Subscribe to our emails", ".valor-copy-heading"],
  "recently-viewed-products.title": ["Recently viewed", ".valor-collection-heading__title"],
  "related-products.title": ["You may also like", ".valor-collection-heading__title"],
  "video.buttons.button_label_1": ["Shop now", ".valor-video__buttons a"],
};

// The setting owner matters. The same field can have different preset values.
const sampleKeys = {
  "announcement-bar.announcement.text": "sections.announcement_bar.welcome",
  "article.share.share_label": "labels.share",
  "blocks/text.text": "labels.text",
  "collapsible-content.heading": "sections.collapsible_content.name",
  "collection-list.title": "sections.collection_list.by_category",
  "contact-form.heading": "labels.sample_contact_us",
  "countdown-timer.badge": "sections.countdown_timer.limited_time",
  "countdown-timer.button_label": "labels.shop_now",
  "countdown-timer.expired_message": "sections.countdown_timer.ended",
  "countdown-timer.text": "sections.countdown_timer.campaign_html",
  "countdown-timer.title": "sections.countdown_timer.promotion_ends",
  "featured-collection.title": "sections.featured_collection.products",
  "featured-product.collapsible_tab.heading": "labels.collapsible_row",
  "featured-product.custom_text.text": "sections.featured_product.free_shipping_html",
  "featured-product.text.text": "labels.sample_text_block",
  "footer.link_list.heading": "sections.footer.quick_links",
  "footer.newsletter_heading": "labels.sample_subscribe",
  "footer.social.heading": "sections.footer.follow_us",
  "footer.text.heading": "sections.footer.about_us",
  "footer.text.subtext": "sections.footer.contact_html",
  "header.mega_menu.promo_link_label": "labels.shop_now",
  "icon-columns.column.text": "sections.icon_columns.feature_html",
  "icon-columns.column.title": "sections.icon_columns.column_title",
  "image-banner.buttons.button_label_1": "sections.image_banner.shop_all",
  "image-banner.heading.heading": "sections.image_banner.latest",
  "image-banner.subheading.subheading": "sections.image_banner.collection_html",
  "image-with-text.caption.caption": "labels.sample_tagline",
  "image-with-text.heading.heading": "sections.image_with_text.name",
  "image-with-text.text.text": "sections.image_with_text.pair_html",
  "logo-list.heading": "sections.logo_list.featured_in",
  "lookbook.heading": "sections.lookbook.name",
  "main-cart.empty_recommendations_heading": "labels.sample_recommendations",
  "main-cart.shipping_note.note": "sections.main_cart.shipping_html",
  "main-cart.trust_badges.heading": "labels.sample_secure_checkout",
  "main-product.collapsible_tab.heading": "labels.collapsible_row",
  "main-product.complementary.heading": "sections.main_product.pairs_well",
  "main-product.text.text": "labels.sample_text_block",
  "marquee.item.text": "sections.marquee.free_shipping",
  "newsletter.heading.heading": "labels.sample_subscribe",
  "newsletter.paragraph.text": "sections.newsletter.offers_html",
  "preset.collapsible-content.collapsible_row.heading": [
    "sections.collapsible_content.shipping",
    "sections.collapsible_content.returns",
    "sections.collapsible_content.care",
    "labels.sample_contact_us",
  ],
  "preset.icon-columns.column.text": [
    "sections.icon_columns.threshold_html",
    "sections.icon_columns.encryption_html",
    "sections.icon_columns.policy_html",
    "sections.icon_columns.help_html",
  ],
  "preset.icon-columns.column.title": [
    "sections.icon_columns.free_shipping",
    "sections.icon_columns.secure_payment",
    "sections.icon_columns.easy_returns",
    "sections.icon_columns.friendly_support",
  ],
  "preset.marquee.item.text": [
    "sections.marquee.shipping_offer",
    "labels.sample_secure_checkout",
    "sections.marquee.returns",
    "sections.marquee.delivery",
    "sections.marquee.quality",
  ],
  "preset.video.buttons.button_label_1": [
    "labels.shop_now",
  ],
  "promo-grid.heading": "sections.promo_grid.by_story",
  "promo-grid.promo.heading": "labels.promotion",
  "recently-viewed-products.title": "sections.recently_viewed_products.recently_viewed",
  "related-products.title": "labels.sample_recommendations",
  "rich-text.caption.caption": "labels.sample_tagline",
  "rich-text.heading.heading": "sections.rich_text.brand",
  "rich-text.text.text": "sections.rich_text.introduction_html",
  "shop-the-look.heading": "sections.shop_the_look.name",
  "shop-the-look.text": "sections.shop_the_look.lifestyle_html",
  "slideshow.slide.heading": "labels.slideshow",
  "slideshow.slide.text": "sections.slideshow.campaign_html",
  "testimonials.heading": "sections.testimonials.customers",
  "testimonials.testimonial.author": "sections.testimonials.customer",
  "testimonials.testimonial.quote": "sections.testimonials.review_html",
  "testimonials.testimonial.role": "sections.testimonials.buyer",
  "video.heading": "sections.video.name",
  "video.heading.heading": "sections.video.hero",
  "video.subheading.subheading": "sections.video.story_html",
};

const dataDefaults = {
  "countdown-timer.end_time": "23:59",
  "countdown-timer.timezone_offset": "+00:00",
  "footer-bar.text.text": "© [year] [shop_name]",
  "main-cart.trust_badges.content": "<p>Visa · Mastercard · PayPal · Apple Pay</p>",
  "marquee.separator": "—",
};

test("sample defaults and presets belong to the editor dictionary and shipped instances inherit them", () => {
  const keys = {};
  const data = {};
  const blanks = [];
  const saved = [];
  function visit(name, schema, source, instance) {
    for (const f of schema.settings || []) {
      if (!["text", "textarea", "inline_richtext", "richtext", "html", "liquid", "url", "video_url"].includes(f.type)) continue;
      const path = name + "." + f.id;
      const value = instance ? instance.settings?.[f.id] : f.default;
      if (value === undefined) continue;
      if (["url", "video_url"].includes(f.type) && !value.startsWith("t:")) continue;
      if (value === "") {
        if (sampleKeys[path] || sampleKeys["preset." + path] || functions[path]) blanks.push(source + ":" + path);
        continue;
      }
      if (source !== "schema" && source !== "preset") {
        saved.push([source, path, value]);
      } else if (source === "schema" && Object.hasOwn(dataDefaults, path)) {
        data[path] = value;
      } else {
        assert.match(value, /^t:[\w.]+$/, path);
        assert.ok(schemaLabel(value).trim(), value);
        if (source === "preset") (keys["preset." + path] ??= []).push(value.slice(2));
        else keys[path] = value.slice(2);
      }
    }
    if (!instance) {
      for (const block of schema.blocks || []) visit(name + "." + block.type, block, "schema");
      if (schema.default) visit(name, schema, "section default", schema.default);
      for (const preset of schema.presets || []) visit(name, schema, "preset", preset);
      return;
    }
    for (const block of Object.values(instance.blocks || {})) {
      const local = schema.blocks?.find((b) => b.type === block.type && b.settings);
      const type = "blocks/" + block.type;
      visit(local ? name + "." + block.type : type, local || schemas[type] || {}, source, block);
    }
  }
  for (const [name, schema] of Object.entries(schemas)) visit(name, schema, "schema");
  const theme = { settings: themeSettings };
  visit("theme", theme, "schema");
  const { current, presets } = json("config/settings_data.json");
  function checkSections(file, tree) {
    for (const section of Object.values(tree.sections || {})) visit(section.type, schemas[section.type], file, section);
  }
  for (const settings of [current, ...Object.values(presets || {})]) {
    visit("theme", theme, "settings data", { settings });
    checkSections("settings data", settings);
  }
  for (const file of Object.keys(sources)) {
    if (/^(sections|templates)\/.*\.json$/.test(file)) checkSections(file, json(file));
  }
  assert.deepEqual(saved, []);
  assert.deepEqual(blanks.sort(), ["preset:video.heading", "templates/page.contact.json:contact-form.heading"]);
  assert.deepEqual(keys, sampleKeys);
  assert.deepEqual(data, dataDefaults);
});

// Resolve the schema first. Neither a template nor a group is a preset.
function instance(name, source, editor, preset = false) {
  const schema = schemas[name];
  const values = (fields, saved) => preset
    ? defaults(fields, {}, { editor, preset: saved })
    : defaults(fields, saved, { editor });
  return {
    id: name, settings: values(schema.settings, source.settings),
    blocks: Object.values(source.blocks || {}).map(({ type, settings }, id) => ({
      type, id: "b" + id, settings: values(blockFields(schema, type), settings),
    })),
  };
}

test("a fresh home page, footer and product use the editor defaults in English and Finnish", async (t) => {
  const page = await open(t);
  for (const editor of [undefined, fi]) {
    const words = [
      "sections.image_banner.latest", "sections.image_banner.collection_html", "sections.image_banner.shop_all",
      "sections.collection_list.by_category", "sections.featured_collection.products", "sections.footer.about_us",
      "labels.collapsible_row",
    ].map((key) => schemaLabel("t:" + key, editor).replace(/^<p>|<\/p>$/g, ""));
    const sections = [...Object.values(json("templates/index.json").sections), json("sections/footer-group.json").sections.footer];
    const html = sections.map((s) => markup(s.type, instance(s.type, s, editor))).join("");
    await page.setContent(html + productSection("main-product", { initial: true, editor, extra: { request: { design_mode: true } } }));
    const text = await page.locator("body").textContent();
    for (const word of words) assert.ok(text.includes(word), word);
    assert.equal((await page.locator('a[href="shopify://collections/all"]').first().textContent()).trim(), words[2]);
    assert.doesNotMatch(text, /t:(?:labels|sections)\.|Translation missing/);
  }
});

test("preset blocks resolve whole paragraphs and actions, including a deliberate empty override", () => {
  for (const editor of [undefined, fi]) {
    const columns = instance("icon-columns", schemas["icon-columns"].presets[0], editor, true);
    for (const [i, block] of columns.blocks.entries()) {
      for (const field of ["title", "text"]) {
        const key = sampleKeys["preset.icon-columns.column." + field][i];
        assert.equal(block.settings[field], schemaLabel("t:" + key, editor));
      }
      assert.match(block.settings.text, /^<p>.+<\/p>$/);
    }
    const video = instance("video", schemas.video.presets[1], editor, true);
    assert.equal(video.settings.heading, "");
    assert.equal(video.blocks[2].settings.button_label_1, schemaLabel("t:labels.shop_now", editor));
    assert.equal(video.blocks[2].settings.button_link_1, "shopify://collections/all");
  }
});

function sampleMarkup(path, value, translations, editor) {
  const parts = path.split(".");
  const id = parts.pop();
  const [name, type] = parts;
  const schema = schemas[name];
  const saved = value === undefined ? {} : { [id]: value };
  if (name === "main-product" || name === "featured-product") {
    return productSection(name, { types: [type], editor, fields: { [type]: saved }, extra: { translations } });
  }
  const section = { id: name, settings: defaults(schema.settings, type ? {} : saved, { editor }), blocks: [] };
  if (type) {
    const preset = name === "video" ? schema.presets[1].blocks.find((block) => block.type === type).settings : {};
    const settings = defaults(blockFields(schema, type), saved, { editor, preset });
    if (name === "header") {
      const header = model("header");
      Object.assign(header.blocks[0].settings, { show_promo_link: true, promo_link_label: settings.promo_link_label });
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

test("unsaved fields use the editor language, saved samples stay literal and clears keep their meaning", async (t) => {
  const page = await open(t);
  const errors = [];
  for (const [path, [sample, selector, clear]] of Object.entries(functions)) {
    const dictionary = { "general.heading": "Titre" };
    if (clear && clear !== "general.heading") dictionary[clear] = 'Traduit & "ici" <b>';
    const key = sampleKeys[path] || (path === "video.buttons.button_label_1" && sampleKeys["preset." + path][0]);
    const blank = dictionary[clear] || "";
    const custom = sample + " & O'Brien";
    for (const [state, value, expected] of [
      ["english", undefined, key ? schemaLabel("t:" + key) : sample],
      ["fresh", undefined, key ? schemaLabel("t:" + key, fi) : blank],
      ["saved", sample, sample], ["own", custom, custom], ["localized", "Kaupan käännös", "Kaupan käännös"],
      ["saved key", "t:labels.text", "t:labels.text"], ["clear", "", blank], ["spaces around", " " + sample + " ", sample],
    ]) {
      const html = state === "english" ? sampleMarkup(path, value, {}) : sampleMarkup(path, value, dictionary, fi);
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
  const editor = { ...fi, labels: { ...fi.labels, shop_now: translated } };
  for (const [label, alt, expected] of [[undefined, "", translated], ["Shop now", "", "Shop now"], [custom, "", custom],
    ["Shop now", custom, custom], ["", "", "#promo"]]) {
    const header = model("header");
    const saved = label === undefined ? {} : { promo_link_label: label };
    const { promo_link_label } = defaults(blockFields(schemas.header, "mega_menu"), saved, { editor });
    Object.assign(header.blocks[0].settings, { promo_image: { ...sampleImage(1), alt }, promo_link_label,
      show_promo_link: false, promo_heading: "", promo_badge: "", promo_text: "" });
    await page.setContent(markup("header", header));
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
  for (const [path, [sample, , fallback]] of Object.entries(functions)) {
    const [name, type, id] = path.split(".");
    if (!["popup", "product_safety", "collapsible_tab"].includes(type)) continue;
    const translated = "Détails & l'été <b>";
    const tab = type === "collapsible_tab";
    const translations = { [tab ? "general.collapsible_row" : fallback]: translated, "general.heading": "Titre" };
    const custom = 'Mon "titre" & <i>';
    for (const [value, expected] of [[undefined, tab ? fi.labels.collapsible_row : translated], [sample, sample], [custom, custom],
      ["", translated]]) {
      const fields = { [type]: { content: "", show_identifiers: false, ...(value === undefined ? {} : { [id]: value }) } };
      const example = (design_mode) => productSection(name, { types: [type], fields, editor: fi, extra: { request: { design_mode }, translations } });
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
    ...[product, featured].flatMap((s) => [
      field(blockFields(s, "description"), "collapsible_heading"),
      field(blockFields(s, "popup"), "text"), field(blockFields(s, "share"), "share_label"),
    ]),
    field(blockFields(product, "product_safety"), "heading"),
    field(blockFields(schemas["collapsible-content"], "collapsible_row"), "heading"),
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
  const editor = locale === translations ? fi : undefined;
  const section = {
    id: "Cart",
    settings: defaults(cartSchema.settings, { ...cartTemplate.settings, show_empty_recommendations: true, ...saved }, { editor }),
    blocks: cartTemplate.block_order.map((id) => {
      const { type, settings } = cartTemplate.blocks[id];
      return { id, type, settings: defaults(blockFields(cartSchema, type), { ...settings, ...saved[type] }, { editor }) };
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
      unsaved: [fi.labels.sample_recommendations, fi.sections.main_cart.shipping_html.slice(3, -4), fi.labels.sample_secure_checkout],
      own: [own, own, own],
      localized: [localized, localized, localized],
    }[state] || ["You may also like", "Shipping and taxes calculated at checkout", "Secure checkout"];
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
