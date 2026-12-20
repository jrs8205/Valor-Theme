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

test("every editor text in these trees has a key except the reserved name, version and literal input examples", () => {
  const literals = {};
  function visit(value, path, key) {
    if (value && typeof value === "object") {
      for (const [id, child] of Object.entries(value)) visit(child, path + "." + id, id);
    } else if (editorFields.has(key) && typeof value === "string" && !value.startsWith("t:")) {
      literals[path] = value;
    }
  }
  for (const [file, tree] of Object.entries(files)) visit(tree, file);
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
