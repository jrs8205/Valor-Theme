const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

// Small platform requirements that can be read from the source: the gift
// card's QR code size, the collection image a collection list shows, and the
// Custom Liquid block in the sections that take app blocks.
const root = path.resolve(__dirname, "..");
const read = (...p) => fs.readFileSync(path.join(root, ...p), "utf8");
const schemaOf = (source) => JSON.parse(source.match(/{%\s*schema\s*%}([\s\S]*?){%\s*endschema\s*%}/)[1]);
const markupOf = (source) => source.replace(/{%\s*schema\s*%}[\s\S]*?{%\s*endschema\s*%}/, "");

test("the gift card QR code is at least 120 by 120 pixels and square", () => {
  const source = read("templates", "gift_card.liquid");
  const call = source.match(/new QRCode\(qrContainer,\s*{([\s\S]*?)}\);/);
  assert.ok(call, "the QR code is drawn with new QRCode(qrContainer, {...})");
  const width = Number(call[1].match(/width:\s*(\d+)/)[1]);
  const height = Number(call[1].match(/height:\s*(\d+)/)[1]);
  assert.ok(width >= 120, `width ${width} is at least 120`);
  assert.equal(height, width, "the code is square");
  // Nothing in the template's own CSS may shrink the drawn code below 120px.
  const rule = source.match(/\.valor-gift-card__qr\s*{([^}]*)}/)[1];
  assert.doesNotMatch(rule, /(?:^|[;\s])(?:max-)?(?:width|height)\s*:/, "the QR box has no fixed or capped size");
});

for (const file of ["collections.liquid", "collection-list.liquid"]) {
  test(`${file} shows collection.featured_image`, () => {
    const markup = markupOf(read("sections", file));
    assert.match(markup, /collection\.featured_image/, "reads collection.featured_image");
    // featured_image already falls back to the first product's image, so the
    // section must not carry a second, hand-made fallback.
    assert.doesNotMatch(markup, /collection\.products\.first/, "no own first-product fallback");
    assert.doesNotMatch(markup, /collection\.image\b/, "collection.image is not read directly");
    assert.match(markup, /placeholder_svg_tag/, "a collection with no image at all keeps the placeholder");
  });
}

for (const [file, wrapper] of [
  ["main-cart.liquid", "valor-cart__block--custom-liquid"],
  ["article.liquid", "valor-article__custom-liquid"],
]) {
  test(`${file} has a Custom Liquid block beside its app blocks`, () => {
    const source = read("sections", file);
    const schema = schemaOf(source);
    assert.ok(
      schema.blocks.some((block) => block.type === "@app"),
      "the section takes app blocks",
    );
    const block = schema.blocks.find((candidate) => candidate.type === "custom_liquid");
    assert.ok(block, "a custom_liquid block exists");
    assert.equal(block.name, "Custom Liquid");
    assert.deepEqual(
      block.settings.map((setting) => [setting.type, setting.id]),
      [["liquid", "custom_liquid"]],
    );
    assert.ok(block.settings[0].label, "the setting has a label");
    const markup = markupOf(source);
    assert.match(markup, /when 'custom_liquid'/, "the block type is rendered");
    assert.match(markup, /{{ block\.settings\.custom_liquid }}/, "its Liquid is output");
    assert.ok(markup.includes(wrapper), `it renders inside .${wrapper}`);
    const rendered = markup.slice(markup.indexOf("when 'custom_liquid'"));
    assert.match(
      rendered.slice(0, rendered.indexOf("{{ block.settings.custom_liquid }}")),
      /block\.shopify_attributes/,
      "the wrapper is selectable in the editor",
    );
  });
}
