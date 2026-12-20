const { test } = require("node:test");
const assert = require("node:assert/strict");
const { files, config } = require("./editor-english.cjs");
const { editorFields, english, schemaLabel } = require("./schema-english.cjs");
const { schemas, owners } = require("./theme-sources.cjs");
const baseline = require("./editor-english.json");

test("the same picker, checkbox or width choice shares one key, distinct from other uses of the words", () => {
  const fields = [...owners()].flatMap(([, settings]) => settings);
  const labels = (type, text) => fields.filter((f) => f.type === type && schemaLabel(f.label) === text).map((f) => f.label);
  const choices = (text, match = () => true) => fields.filter(match).flatMap((f) =>
    (f.options || []).filter((o) => schemaLabel(o.label) === text).map((o) => o.label));
  const swatch = (f) => f.id?.endsWith("swatch_shape");
  const same = (values, key, count) => assert.deepEqual(values, Array(count).fill("t:" + key), key);
  same(labels("product", "Product"), "labels.product", 3);
  same(labels("image_picker", "Mobile image"), "labels.mobile_image", 3);
  same(labels("checkbox", "Full width"), "labels.full_width", 8);
  same(labels("page", "Page"), "labels.page", 4);
  same(choices("Page"), "options.line_length.page", 11);
  assert.equal(schemas.page.name, "t:general.page");
  same(labels("richtext", "Content"), "sections.main_cart.trust_badges_content", 1);
  same(choices("Square", swatch), "options.swatch_shape.square", 3);
  same(choices("Square", (f) => !swatch(f)), "options.ratio.square_plain", 4);
  same(labels("range", "Number of products"), "labels.number_of_products", 2);
  same(labels("range", "Products to show"), "labels.products_to_show", 2);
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
    [config + ".1.settings.0.content"]: "Valor 3.0.0",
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

test("names fit 25 characters and only the four named presets differ from their owners", () => {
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
    "main-cart.0": "t:sections.main_cart.preset",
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

test("repeated English belongs only to the listed distinct uses", () => {
  const byText = new Map();
  function visit(node, path) {
    for (const [name, child] of Object.entries(node)) {
      const key = path ? path + "." + name : name;
      if (typeof child !== "string") visit(child, key);
      else {
        if (!byText.has(child)) byText.set(child, []);
        byText.get(child).push(key);
      }
    }
  }
  visit(dictionary, "");
  const duplicates = {};
  for (const [text, keys] of byText) if (keys.length > 1) duplicates[text] = keys.sort();
  assert.deepEqual(duplicates, {
    // Footer row number, mobile column count and title line limit.
    "1": ["options.columns.one", "options.lines.one", "sections.footer_bar.row_one"],
    // Footer row number, mobile column count and title line limit.
    "2": ["options.columns.two", "options.lines.two", "sections.footer_bar.row_two"],
    // Footer row number and title line limit.
    "3": ["options.lines.three", "sections.footer_bar.row_three"],
    // Button text color and actual newsletter button wording.
    "Button text": ["labels.button_text", "sections.footer.newsletter_button_text"],
    // Reading column and Shop the look picture width.
    "Narrow": ["options.content_width.narrow", "sections.shop_the_look.image_width_narrow"],
    // Reading width, image height, icon size, media column, card gap and video width.
    "Medium": [
      "options.content_width.medium",
      "options.height.medium",
      "options.icon_size.medium",
      "sections.main_product.media_width_medium",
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
    // Image height, icon size, media column, card gap and video width.
    "Small": [
      "options.height.small",
      "options.icon_size.small",
      "sections.main_product.media_width_small",
      "sections.promo_grid.gap_small",
      "sections.video.width_small",
    ],
    // Image height, icon size, media column, card gap, promo card span and video width.
    "Large": [
      "options.height.large",
      "options.icon_size.large",
      "sections.main_product.media_width_large",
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
    // Image ratio and swatch shape.
    "Square": ["options.ratio.square_plain", "options.swatch_shape.square"],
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
    // Theme settings group and the cart page preset.
    "Cart": ["general.cart", "sections.main_cart.preset"],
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

test("positions, widths, quantity styles and image sizes use their own choices", () => {
  const sizes = {
    "404.container_width": "options.content_width.",
    "article.featured_image.image_height": "options.height.",
    "collection.banner_height": "options.height.",
    "footer-bar.social.size": "options.icon_size.",
    "footer.social_icon_size": "options.icon_size.",
    "image-banner.image_height": "options.height.",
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
        if (["Left", "Center", "Right"].includes(word)) {
          const group = id.endsWith("position") ? "position" : "alignment";
          assert.equal(label, "t:options." + group + "." + word.toLowerCase(), id);
        }
        if (word === "Full width") {
          const group = id.endsWith("quantity_style") ? "quantity" : id === "image_size_mobile" ? "mobile_image_size" : "page_width";
          assert.equal(label, "t:options." + group + ".full", id);
        }
        if (["Small", "Medium", "Large"].includes(word)) {
          assert.ok(Object.hasOwn(sizes, field), "Unclassified size choices at " + field);
          assert.equal(label, "t:" + sizes[field] + value, field);
          seen.add(field);
        }
      }
    }
  }
  assert.deepEqual(seen, new Set(Object.keys(sizes)));
});
