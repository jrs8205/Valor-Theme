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
  same(choices("Square", (f) => !swatch(f)), "labels.square", 4);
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
      yield { location, key, kind, value };
    }
  }
}

const entries = Object.entries(files).flatMap(([file, tree]) => [...fields(tree, file)]);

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
    kinds.set(value, kind);
  }
});

test("names fit 25 characters and presets with the section name use its key", () => {
  for (const { location, key, value } of entries) {
    if (key === "name" && value.startsWith("t:") && !location.startsWith(config))
      assert.ok([...schemaLabel(value)].length <= 25, location + " " + value);
  }
  for (const schema of Object.values(schemas)) {
    for (const preset of schema.presets || []) {
      if (schemaLabel(preset.name) === schemaLabel(schema.name)) assert.equal(preset.name, schema.name);
    }
  }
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
    "1": ["labels.columns_1", "options.lines.one", "sections.footer_bar.row_one"],
    // Footer row number, mobile column count and title line limit.
    "2": ["labels.columns_2", "options.lines.two", "sections.footer_bar.row_two"],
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
    // Action wording and the official guarantee label artwork.
    "Label": ["labels.button_label", "sections.main_product.garan_label"],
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
    "Content": ["general.content", "sections.article.content", "sections.main_cart.trust_badges_content"],
    // Line length option, page picker and Page section.
    "Page": ["general.page", "labels.page", "options.line_length.page"],
    // Heading content and the heading font choice.
    "Heading": ["labels.heading", "options.text_style.title"],
    // Block name and a display mode.
    "Collapsible row": ["labels.collapsible_row", "options.display.collapsible_row"],
    // Omit an icon or disable sticky header behavior.
    "None": ["labels.none", "options.icon.none"],
    // Filled button, continuous line and filled arrow.
    "Solid": ["labels.solid", "options.arrow_style.solid", "sections.separator.solid"],
    // Image ratio and swatch shape.
    "Square": ["labels.square", "options.swatch_shape.square"],
    // Width choice and label of the global width control.
    "Page width": ["labels.page_width", "options.page_width.page"],
    // Section checkbox, page width option, mobile image size and quantity style.
    "Full width": ["labels.full_width", "options.mobile_image_size.full", "options.page_width.full", "options.quantity.full"],
    // Arrow style and swatch shape.
    "Circle": ["labels.circle", "options.swatch_shape.circle"],
    // Body font choice and typography heading.
    "Body": ["options.text_style.normal", "settings_schema.typography.body"],
    // Pickup sheet variant line and Lookbook card variant text.
    "Variant size (desktop)": ["labels.sheet_variant_px", "labels.variant_px"],
    // Pickup sheet variant line and Lookbook card variant text.
    "Variant size (mobile)": ["labels.sheet_variant_px_mobile", "labels.variant_px_mobile"],
    // Logo size option and a numeric width label.
    "Custom width": ["labels.custom_width", "sections.footer_bar.logo_custom_width"],
    // Image copy placement and a hotspot coordinate.
    "Vertical position": ["labels.vertical_position", "sections.shop_the_look.vertical_position"],
    // Lookbook column count and Shop the look arrangement.
    "Desktop layout": ["sections.lookbook.desktop_layout", "sections.shop_the_look.desktop_layout"],
    // Promo card span and page width.
    "Standard": ["options.page_width.narrow", "sections.promo_grid.card_size_standard"],
    // Choice of heading or body style and the font family picker.
    "Font": ["blocks.text.font", "settings_schema.typography.font"],
  });
});

test("positions, widths, quantity styles and image sizes use their own choices", () => {
  const sizes = {
    size: "options.icon_size.",
    social_icon_size: "options.icon_size.",
    gap: "sections.promo_grid.gap_",
    card_size: "sections.promo_grid.card_size_",
    width: "sections.video.width_",
    container_width: "options.content_width.",
    media_width: "sections.main_product.media_width_",
  };
  for (const [, settings] of owners()) {
    for (const { id, options = [] } of settings) {
      for (const { label, value } of options) {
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
          assert.equal(label, "t:" + (sizes[id] || "options.height.") + value, id);
        }
      }
    }
  }
});

test("Collection and Search offer the product card's 4:5 portrait crop", () => {
  for (const name of ["collection", "search"]) {
    const ratio = schemas[name].settings.find((s) => s.id === "image_ratio");
    assert.equal(ratio.options.find((o) => o.value === "portrait").label, "t:options.ratio.portrait_4_5");
  }
});
