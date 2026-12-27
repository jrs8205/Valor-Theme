const { test } = require("node:test");
const assert = require("node:assert/strict");
const { files, config } = require("./editor-english.cjs");
const { editorFields, english, schemaLabel } = require("./schema-english.cjs");
const { schemas, owners } = require("./theme-sources.cjs");
const baseline = require("./editor-english.json");

test("the same picker, checkbox or width choice shares one key, distinct from other uses of the words", () => {
  const fields = [...owners()].flatMap(([, settings]) => settings);
  const labels = (type, text) => fields.filter((f) => f.type === type && schemaLabel(f.label) === text).map((f) => f.label);
  const choices = (text) => fields.flatMap((f) =>
    (f.options || []).filter((o) => schemaLabel(o.label) === text).map((o) => o.label));
  const same = (values, key, count) => assert.deepEqual(values, Array(count).fill("t:" + key), key);
  same(labels("product", "Product"), "labels.product", 4);
  same(labels("image_picker", "Mobile image"), "labels.mobile_image", 4);
  same(labels("checkbox", "Full width"), "labels.full_width", 10);
  same(labels("page", "Page"), "labels.page", 4);
  same(choices("Page"), "options.line_length.page", 11);
  assert.equal(schemas.page.name, "t:general.page");
  same(labels("richtext", "Content"), "sections.main_cart.trust_badges_content", 1);
  same(choices("Square"), "options.swatch_shape.square", 3);
  same(choices("Square (1:1)"), "options.ratio.square", 15);
  same(labels("range", "Products to show"), "labels.products_to_show", 4);
  same(labels("text", "Button text"), "labels.signup_button_text", 2);
  same(labels("text", "Collapsible heading"), "labels.collapsible_heading", 2);
});

test("the keyed schemas and section groups resolve to the complete recorded English trees", () => {
  assert.deepEqual(Object.keys(files).sort(), Object.keys(baseline).sort());
  for (const [file, tree] of Object.entries(files)) assert.deepEqual(english(tree), baseline[file], file);
});

function* fields(tree, path) {
  for (const [key, value] of Object.entries(tree)) {
    const location = path + "." + key;
    if (value && typeof value === "object") yield* fields(value, location);
    else if (editorFields.has(key) && typeof value === "string") {
      const kind = path.includes(".options.") ? "choice" :
        key === "info" || (key === "content" && tree.type === "paragraph") ? "help" : "text";
      yield { location, key, kind, value, type: tree.type };
    }
  }
}

const entries = Object.entries(files).flatMap(([file, tree]) =>
  [...fields(tree, file)].map((field) => ({ ...field, file })));

test("every editor text has a key except the reserved name, version and literal input examples", () => {
  const literals = {};
  for (const { location, value } of entries) {
    if (!value.startsWith("t:")) literals[location] = value;
  }
  assert.deepEqual(literals, {
    // Shopify's metadata discriminator and the release identifier.
    [config + ".0.name"]: "theme_info",
    [config + ".1.settings.0.content"]: "Valor 3.1.0",
    // The swatch parser's input syntax and the ten example addresses.
    [config + ".9.settings.54.placeholder"]: "Navy/White: #1f2a44, #ffffff",
    [config + ".13.settings.1.info"]: "https://instagram.com/yourstore",
    [config + ".13.settings.2.info"]: "https://facebook.com/yourstore",
    [config + ".13.settings.3.info"]: "https://x.com/yourstore",
    [config + ".13.settings.4.info"]: "https://tiktok.com/@yourstore",
    [config + ".13.settings.5.info"]: "https://pinterest.com/yourstore",
    [config + ".13.settings.6.info"]: "https://youtube.com/@yourstore",
    [config + ".13.settings.7.info"]: "https://linkedin.com/company/yourstore",
    [config + ".13.settings.8.info"]: "https://threads.net/@yourstore",
    [config + ".13.settings.9.info"]: "https://snapchat.com/add/yourstore",
    [config + ".13.settings.10.info"]: "https://wa.me/yournumber",
  });
});

test("a choice or help key belongs only to its own kind of field", () => {
  const kinds = new Map();
  for (const { location, value, kind } of entries) {
    if (!value.startsWith("t:")) continue;
    if (kinds.has(value)) assert.equal(kind, kinds.get(value), value + " at " + location);
    if (kind === "choice") assert.doesNotMatch(value, /^t:(labels|general)\./, location);
    if (kind === "help") assert.match(value, /_info$/, location);
    kinds.set(value, kind);
  }
});

test("a picker label has its own key apart from section and block names", () => {
  const names = new Set(entries.filter((e) => e.key === "name").map((e) => e.value));
  const pickers = new Set(["article", "blog", "collection", "image_picker", "link_list", "page", "product", "video"]);
  for (const { key, type, value, location } of entries) {
    if (key === "label" && pickers.has(type)) assert.ok(!names.has(value), location + " " + value);
  }
});

test("names fit 25 characters and only the three named presets differ from their owners", () => {
  for (const { location, key, value } of entries) {
    if (key === "name" && value.startsWith("t:") && !location.startsWith(config))
      assert.ok([...schemaLabel(value)].length <= 25, location + " " + value);
  }
  const different = {};
  for (const [owner, schema] of Object.entries(schemas)) {
    for (const [index, preset] of (schema.presets || []).entries()) {
      if (preset.name !== schema.name) different[owner + "." + index] = preset.name;
    }
  }
  assert.deepEqual(different, {
    "video.1": "t:sections.video.hero",
    "blocks/group.0": "t:blocks.group.column",
    "blocks/group.1": "t:blocks.group.row",
  });
});

const dictionary = require("../locales/en.default.schema.json");

test("section and theme block text is flat under its owner", () => {
  for (const kind of ["sections", "blocks"]) {
    for (const [owner, leaves] of Object.entries(dictionary[kind])) {
      assert.equal(typeof leaves, "object", owner);
      for (const [name, text] of Object.entries(leaves)) assert.equal(typeof text, "string", kind + "." + owner + "." + name);
    }
  }
});

test("a key used only in one theme block belongs to that block", () => {
  const readers = new Map();
  for (const { file, value } of entries) {
    if (!value.startsWith("t:")) continue;
    if (!readers.has(value)) readers.set(value, new Set());
    readers.get(value).add(file);
  }
  for (const [key, files] of readers) {
    if (files.size !== 1) continue;
    const block = [...files][0].match(/^blocks\/([^.]+)\.liquid$/);
    if (block) assert.ok(key.startsWith("t:blocks." + block[1].replaceAll("-", "_") + "."), key);
  }
});

function* leaves(node, path = "") {
  for (const [name, child] of Object.entries(node)) {
    const key = path ? path + "." + name : name;
    if (typeof child === "string") yield [key, child];
    else yield* leaves(child, key);
  }
}

test("editor paths use a greater-than sign between steps", () => {
  for (const [key, text] of leaves(dictionary)) assert.doesNotMatch(text, /→/, key);
});

test("repeated English belongs only to the listed distinct uses", () => {
  const byText = new Map();
  for (const [key, text] of leaves(dictionary)) {
    if (!byText.has(text)) byText.set(text, []);
    byText.get(text).push(key);
  }
  const duplicates = {};
  for (const [text, keys] of byText) if (keys.length > 1) duplicates[text] = keys.sort();
  assert.deepEqual(duplicates, {
    // Footer row number and title line limit.
    "1": ["options.lines.one", "sections.footer_bar.row_one"],
    // Footer row number and title line limit.
    "2": ["options.lines.two", "sections.footer_bar.row_two"],
    // Footer row number and title line limit.
    "3": ["options.lines.three", "sections.footer_bar.row_three"],
    // Button text color and actual newsletter button wording.
    "Button text": ["labels.button_text", "labels.signup_button_text"],
    // Reading column and Shop the look picture width.
    "Narrow": ["options.content_width.narrow", "sections.shop_the_look.image_width_narrow"],
    // Reading width, image height, icon size, card gap and video width.
    "Medium": [
      "options.content_width.medium",
      "options.height.medium",
      "options.icon_size.medium",
      "sections.promo_grid.gap_medium",
      "sections.video.width_medium",
    ],
    // Reading width, promo card span, image column and overall page width.
    "Wide": [
      "options.content_width.wide",
      "options.page_width.wide",
      "sections.promo_grid.card_size_wide",
      "sections.shop_the_look.image_width_wide",
    ],
    // Alignment within a box and placement of the box.
    "Left": ["options.alignment.left", "options.position.left"],
    // Alignment within a box and placement of the box.
    "Center": ["options.alignment.center", "options.position.center"],
    // Alignment within a box and placement of the box.
    "Right": ["options.alignment.right", "options.position.right"],
    // Button wording, country selector prefix and official guarantee artwork.
    "Label": ["labels.button_label", "sections.footer_bar.country_label", "sections.main_product.garan_label"],
    // Image height, icon size, card gap and video width.
    "Small": [
      "options.height.small",
      "options.icon_size.small",
      "sections.promo_grid.gap_small",
      "sections.video.width_small",
    ],
    // Image height, icon size, card gap, promo card span and video width.
    "Large": [
      "options.height.large",
      "options.icon_size.large",
      "sections.promo_grid.card_size_large",
      "sections.promo_grid.gap_large",
      "sections.video.width_large",
    ],
    // Article body, line length option and trust badge copy.
    "Content": ["options.line_length.content", "sections.article.content", "sections.main_cart.trust_badges_content"],
    // Line length option, page picker and Page section.
    "Page": ["general.page", "labels.page", "options.line_length.page"],
    // Heading content and the heading font choice.
    "Heading": ["blocks.text.heading", "labels.heading"],
    // Block name and a display mode.
    "Collapsible row": ["labels.collapsible_row", "options.display.collapsible_row"],
    // Omit an icon or disable sticky header behavior.
    "None": ["options.header.none", "options.icon.none"],
    // Filled button, continuous line and filled arrow.
    "Solid": ["options.arrow_style.solid", "options.button_style.solid", "sections.separator.solid"],
    // Width choice and label of the global width control.
    "Page width": ["labels.page_width", "options.page_width.page"],
    // Section checkbox, page width option, mobile image size and quantity style.
    "Full width": ["labels.full_width", "options.mobile_image_size.full", "options.page_width.full", "options.quantity.full"],
    // Arrow style and swatch shape.
    "Circle": ["options.arrow_style.circle", "options.swatch_shape.circle"],
    // Body font choice and typography heading.
    "Body": ["options.text_style.normal", "settings_schema.typography.body"],
    // Logo size option and a numeric width label.
    "Custom width": ["labels.custom_width", "sections.footer_bar.logo_custom_width"],
    // Image copy placement and a hotspot coordinate.
    "Vertical position": ["labels.vertical_position", "sections.shop_the_look.vertical_position"],
    // Promo card span and page width.
    "Standard": ["options.page_width.standard", "sections.promo_grid.card_size_standard"],
    // Choice of heading or body style and the font family picker.
    "Font": ["blocks.text.font", "settings_schema.typography.font"],
    // Collection section or block name and collection picker.
    "Collection": ["general.collection", "labels.collection"],
    // Icon columns block and the vertical Group preset.
    "Column": ["blocks.group.column", "general.column"],
    // Section name and the Header collection picker.
    "Featured collection": ["labels.featured_collection", "sections.featured_collection.name"],
    // Section name and the Header product picker.
    "Featured product": ["labels.featured_product", "sections.featured_product.name"],
    // Site footer and Password footer settings.
    "Footer": ["general.footer", "sections.password.footer"],
    // Site header and the caption above a page heading.
    "Header": ["general.header", "labels.page_header"],
    // Image block and image picker.
    "Image": ["general.image", "labels.image"],
    // Logo block and image picker.
    "Logo": ["general.logo", "labels.logo"],
    // Navigation block and menu picker.
    "Menu": ["general.menu", "labels.menu"],
    // Section name and the caption for the sign between Marquee items.
    "Separator": ["labels.separator", "sections.marquee.separator_heading"],
    // Text content and the scheme's text color.
    "Text": ["labels.text", "settings_schema.colors.text"],
  });
});

test("select choices share a namespace except for defaults and the listed shared options", () => {
  const mixed = {};
  for (const [owner, settings] of owners()) {
    for (const { id, options = [] } of settings) {
      const namespaces = new Set();
      for (const { label } of options) {
        if (label === "t:options.theme_default" || label === "t:options.default") continue;
        namespaces.add(label.slice(2, label.lastIndexOf(".")));
      }
      if (namespaces.size > 1) mixed[owner + "." + id] = [...namespaces].sort();
    }
  }
  assert.deepEqual(mixed, {
    // The automatic height follows the same picture ratio as Adapt to image elsewhere.
    "article.featured_image.image_height": ["options.height", "options.ratio"],
    "slideshow.height_mobile": ["options.height", "options.ratio"],
    // Reading or video widths alongside the shared page widths.
    "custom-liquid.container_width": ["options.content_width", "options.page_width"],
    "video.width": ["options.page_width", "sections.video"],
    // The Text block owns Heading and shares Body with product text.
    "blocks/text.text_style": ["blocks.text", "options.text_style"],
  });
});

test("every direction and Full width choice belongs to the group for its owner and field", () => {
  const fields = {
    alignment: [
      "404.body_alignment", "404.heading_alignment", "announcement-bar.text_alignment",
      "article.comment_text_alignment", "article.comments_heading_alignment", "article.content.text_alignment",
      "article.custom_liquid.text_alignment", "article.form_alignment", "article.form_heading_alignment",
      "article.share.share_alignment", "article.title.heading_alignment", "article.title.meta_alignment",
      "blocks/group.alignment", "blog.card_text_alignment", "blog.card_title_alignment",
      "blog.empty_text_alignment", "blog.heading_alignment", "cart-drawer.checkout_alignment",
      "cart-drawer.discount_field_alignment", "cart-drawer.discount_text_alignment",
      "cart-drawer.empty_alignment", "cart-drawer.footer_login_alignment", "cart-drawer.heading_alignment",
      "cart-drawer.item_heading_alignment", "cart-drawer.item_price_alignment",
      "cart-drawer.item_text_alignment", "cart-drawer.login_heading_alignment",
      "cart-drawer.login_text_alignment", "cart-drawer.note_field_alignment", "cart-drawer.note_label_alignment",
      "cart-drawer.tax_note_alignment", "cart-drawer.totals_alignment", "cart-drawer.view_cart_alignment",
      "collapsible-content.caption_alignment", "collapsible-content.heading_alignment",
      "collapsible-content.row_content_alignment", "collapsible-content.row_heading_alignment",
      "collection-list.card_text_alignment", "collection-list.card_title_alignment",
      "collection-list.heading_alignment", "collection-list.view_all_alignment", "collection.body_alignment",
      "collection.empty_alignment", "collection.heading_alignment", "collections.card_text_alignment",
      "collections.card_title_alignment", "collections.empty_alignment", "collections.heading_alignment",
      "collections.text_alignment", "contact-form.form_alignment", "contact-form.heading_alignment",
      "countdown-timer.alignment", "countdown-timer.heading_alignment", "custom-liquid.text_alignment",
      "featured-collection.heading_alignment", "featured-collection.view_all_alignment",
      "featured-product.info_alignment", "featured-product.pickup_availability.sheet_heading_alignment",
      "featured-product.pickup_availability.sheet_location_alignment",
      "featured-product.pickup_availability.sheet_text_alignment", "featured-product.popup.content_alignment",
      "featured-product.popup.heading_alignment", "footer-bar.phone_alignment",
      "footer.bottom_alignment", "footer.content_alignment", "footer.heading_alignment",
      "footer.image.alignment", "footer.newsletter_alignment", "footer.newsletter_heading_alignment",
      "footer.social_alignment", "footer.social_heading_alignment", "header.mega_menu.promo_alignment",
      "icon-columns.column_alignment", "icon-columns.column_heading_alignment", "icon-columns.heading_alignment",
      "image-banner.desktop_content_alignment", "image-banner.heading.desktop_heading_alignment",
      "image-banner.heading.mobile_heading_alignment", "image-banner.mobile_content_alignment",
      "image-with-text.desktop_content_alignment", "image-with-text.heading.desktop_heading_alignment",
      "image-with-text.heading.mobile_heading_alignment", "image-with-text.mobile_content_alignment",
      "logo-list.caption_alignment", "logo-list.heading_alignment", "lookbook.card_text_alignment",
      "lookbook.card_title_alignment", "lookbook.content_alignment", "lookbook.heading_alignment",
      "main-cart.cart_note.note_field_alignment", "main-cart.cart_note.note_label_alignment",
      "main-cart.checkout_alignment", "main-cart.continue_link_alignment",
      "main-cart.custom_liquid.text_alignment", "main-cart.discount_code.discount_field_alignment",
      "main-cart.discount_code.discount_text_alignment", "main-cart.empty_alignment",
      "main-cart.empty_recommendations_heading_alignment", "main-cart.empty_recommendations_view_all_alignment",
      "main-cart.heading_alignment", "main-cart.item_heading_alignment", "main-cart.item_price_alignment",
      "main-cart.item_text_alignment", "main-cart.login_heading_alignment", "main-cart.login_text_alignment",
      "main-cart.shipping_note.text_alignment", "main-cart.summary_text_alignment",
      "main-cart.tax_note_alignment", "main-cart.totals_alignment", "main-cart.trust_badges.heading_alignment",
      "main-cart.trust_badges.text_alignment", "main-product.info_alignment",
      "main-product.pickup_availability.sheet_heading_alignment",
      "main-product.pickup_availability.sheet_location_alignment",
      "main-product.pickup_availability.sheet_text_alignment", "main-product.popup.content_alignment",
      "main-product.popup.heading_alignment", "media-grid.heading_alignment", "newsletter.content_alignment",
      "newsletter.heading.heading_alignment", "page.body_alignment", "page.heading_alignment",
      "password.brand_alignment", "password.footer_alignment", "password.form_alignment",
      "password.heading_alignment", "password.text_alignment", "promo-grid.heading_alignment",
      "promo-grid.promo.content_alignment", "promo-grid.promo.heading_alignment", "promo-grid.text_alignment",
      "recently-viewed-products.heading_alignment", "related-products.heading_alignment",
      "rich-text.content_alignment", "rich-text.heading.heading_alignment", "search.empty_alignment",
      "search.heading_alignment", "search.list_heading_alignment", "search.resource_text_alignment",
      "search.resource_title_alignment", "search.status_alignment", "separator.alignment",
      "shop-the-look.content_alignment", "shop-the-look.heading_alignment",
      "shop-the-look.product_text_alignment", "shop-the-look.product_title_alignment",
      "slideshow.slide.content_alignment", "slideshow.slide.heading_alignment",
      "slideshow.slide.mobile_content_alignment", "slideshow.slide.mobile_heading_alignment",
      "testimonials.content_alignment", "testimonials.heading_alignment",
      "theme.EU legal guarantee.legal_body_alignment", "theme.EU legal guarantee.legal_title_alignment",
      "theme.Gift card.gift_card_heading_alignment", "theme.Gift card.gift_card_text_alignment",
      "theme.Policy.policy_heading_alignment", "theme.Policy.policy_text_alignment",
      "theme.Products.card_alignment", "theme.Products.card_alignment_mobile",
      "theme.Search.suggestion_action_alignment", "theme.Search.suggestion_empty_alignment",
      "theme.Search.suggestion_heading_alignment", "theme.Search.suggestion_text_alignment",
      "video-slider.heading_alignment", "video.desktop_content_alignment", "video.heading.desktop_heading_alignment",
      "video.heading.mobile_heading_alignment", "video.heading_alignment", "video.mobile_content_alignment",
    ],
    page_width: [
      "custom-liquid.container_width", "footer-bar.width", "theme.Layout.max_page_width", "video.width",
    ],
    position: [
      "featured-product.media_position", "footer-bar.country.position", "footer-bar.language.position",
      "footer-bar.legal_guarantee.position", "footer-bar.logo.position", "footer-bar.menu.position",
      "footer-bar.payment.position", "footer-bar.policies.position", "footer-bar.social.position",
      "footer-bar.text.position", "header.logo_position", "main-product.media_position",
      "rich-text.desktop_content_position",
    ],
    mobile_image_size: [
      "featured-product.image_size_mobile", "main-product.image_size_mobile",
    ],
    quantity: [
      "main-product.quantity_selector.quantity_style", "theme.Products.product_quantity_style",
    ],
  };
  const expected = new Map();
  for (const [group, paths] of Object.entries(fields)) {
    for (const path of paths) {
      assert.ok(!expected.has(path), path);
      expected.set(path, group);
    }
  }
  const seen = new Set();
  for (const [owner, settings] of owners()) {
    for (const { id, options = [] } of settings) {
      for (const { label } of options) {
        const word = schemaLabel(label);
        if (!["Left", "Center", "Right", "Full width"].includes(word)) continue;
        const path = owner + "." + id;
        assert.ok(expected.has(path), "Unclassified choice at " + path);
        const leaf = word === "Full width" ? "full" : word.toLowerCase();
        assert.equal(label, "t:options." + expected.get(path) + "." + leaf, path);
        seen.add(path);
      }
    }
  }
  assert.deepEqual(seen, new Set(expected.keys()));
});

test("size choices use the keys for the object being sized", () => {
  const sizes = {
    "404.container_width": "options.content_width.",
    "article.featured_image.image_height": "options.height.",
    "collection.banner_height": "options.height.",
    "collapsible-content.image_ratio": "options.ratio.",
    "featured-product.media_width": "options.image_width.",
    "footer-bar.social.size": "options.icon_size.",
    "footer.social_icon_size": "options.icon_size.",
    "image-banner.image_height": "options.height.",
    "image-with-text.desktop_image_width": "options.image_width.",
    "image-with-text.height": "options.ratio.",
    "main-product.media_width": "sections.main_product.media_width_",
    "page.container_width": "options.content_width.",
    "promo-grid.gap": "sections.promo_grid.gap_",
    "promo-grid.promo.card_size": "sections.promo_grid.card_size_",
    "slideshow.height_desktop": "options.height.",
    "slideshow.height_mobile": "options.height.",
    "video.width": "sections.video.width_",
  };
  const seen = new Set();
  for (const [owner, settings] of owners()) {
    for (const { id, options = [] } of settings) {
      for (const { label, value } of options) {
        const field = owner + "." + id;
        const word = schemaLabel(label);
        if (/^(Small|Medium|Large)( \(\d+(%|[/:]\d+)\))?$/.test(word)) {
          assert.ok(Object.hasOwn(sizes, field), "Unclassified size choices at " + field);
          const ratio = word.match(/\((\d+):(\d+)\)/);
          const suffix = ratio ? "_" + ratio[1] + "_" + ratio[2] : "";
          assert.equal(label, "t:" + sizes[field] + value + suffix, field);
          seen.add(field);
        }
      }
    }
  }
  assert.deepEqual(seen, new Set(Object.keys(sizes)));
});
