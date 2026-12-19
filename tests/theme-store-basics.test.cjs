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
    const section = markupOf(read("sections", file));
    assert.equal(section.match(/render 'collection-card'/g)?.length, 1);
    assert.doesNotMatch(section, /collection\.featured_image|placeholder_svg_tag|<img\b/);
    const card = read("snippets", "collection-card.liquid");
    const markup = section + card;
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
  ["article.liquid", "valor-page valor-page--narrow"],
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
      [["liquid", "custom_liquid"], ["range", "text_px"], ["range", "text_px_mobile"], ["select", "text_alignment"]],
    );
    assert.ok(block.settings[0].label, "the setting has a label");
    const markup = markupOf(source);
    assert.match(markup, /when 'custom_liquid'/, "the block type is rendered");
    assert.match(markup, /{{ block\.settings\.custom_liquid }}/, "its Liquid is output");
    // The wrapper's own tag, up to the output it wraps (the cart's block
    // also captures its output once before the wrapper, for a fingerprint).
    const rendered = markup.slice(markup.lastIndexOf("when 'custom_liquid'")).split(/{%-?\s*(?:when|endcase)\b/)[0];
    assert.ok(rendered.includes(wrapper), `the Custom Liquid wrapper has ${wrapper}`);
    const wrapperTag = rendered.slice(rendered.indexOf(wrapper));
    assert.match(
      wrapperTag.slice(0, wrapperTag.indexOf(file === "main-cart.liquid" ? "{{ custom_liquid_output }}" : "{{ block.settings.custom_liquid }}")),
      /block\.shopify_attributes/,
      "the wrapper is selectable in the editor",
    );
  });
}

// --- Review round 7 -------------------------------------------------------------

// The cart form wraps the lines and the summary, as it did up to 2.3.0: what a
// block puts in the summary (a cart attribute's field, a button) is the cart
// form's with no script. Only when a block puts out a form of its own does
// the cart form end before the summary: HTML allows no form inside a form.
// The section is written once, with the form's two tags in either place.
function cartForms() {
  const source = fs.readFileSync(path.join(root, "sections", "main-cart.liquid"), "utf8");
  const markup = source.replace(/{%\s*schema\s*%}[\s\S]*?{%\s*endschema\s*%}/, "").replace(/{%-?\s*comment\s*-?%}[\s\S]*?{%-?\s*endcomment\s*-?%}/g, "");
  const at = (pattern, from = 0) => {
    const found = markup.slice(from).search(pattern);
    return found === -1 ? -1 : from + found;
  };
  return { markup, at };
}

test("the cart section looks through its blocks for a form of their own before it opens the cart form", () => {
  const { markup, at } = cartForms();
  const lookup = markup.slice(0, at(/<form\s/));
  assert.match(lookup, /assign summary_has_form = false/);
  assert.match(lookup, /for block in section\.blocks/);
  assert.match(lookup, /when 'custom_liquid'\s+capture block_output\s+echo block\.settings\.custom_liquid\s+endcapture/, "a Custom Liquid block's output");
  assert.match(lookup, /when '@app'\s+capture block_output\s+render block\s+endcapture/, "an app block's output");
  assert.match(lookup, /assign lower_output = block_output \| downcase/, "whatever the case of the tag");
  assert.match(lookup, /render 'block-has-form', html: lower_output\s+endcapture\s+if has_form == 'true'\s+assign summary_has_form = true/);
});

test("with no form in a block the cart form wraps the lines and the summary; with one it ends before the summary", () => {
  const { markup, at } = cartForms();
  assert.equal((markup.match(/<form\s/g) || []).length, 2, "the form's opening tag, in either place");
  assert.equal((markup.match(/<\/form>/g) || []).length, 2, "and its closing tag");
  for (const tag of markup.match(/<form\s[^>]*>/g) || []) {
    assert.match(tag, /\bid="cart"/);
    assert.match(tag, /data-cart-form/);
    assert.match(tag, /action="{{ routes\.cart_url }}"/);
    assert.match(tag, /method="post"/);
    assert.match(tag, /novalidate/);
  }
  const around = at(/{%-?\s*unless summary_has_form\s*-?%}\s*<form\s/);
  const layout = at(/<div class="valor-cart__layout">/);
  const linesOnly = at(/{%-?\s*if summary_has_form\s*-?%}\s*<form\s/);
  const lines = at(/render 'cart-items', surface: 'page'/);
  const linesEnd = at(/{%-?\s*if summary_has_form\s*-?%}\s*<\/form>/);
  const summary = at(/<aside/);
  const summaryEnd = at(/<\/aside>/);
  const aroundEnd = at(/{%-?\s*unless summary_has_form\s*-?%}\s*<\/form>/);
  const order = [around, layout, linesOnly, lines, linesEnd, summary, summaryEnd, aroundEnd];
  assert.ok(
    order.every((place) => place !== -1),
    `every part is there: ${order}`,
  );
  assert.deepEqual(
    order,
    [...order].sort((a, b) => a - b),
    "in this order",
  );
  // Without the form around it, the lines' column is a plain element.
  assert.match(
    markup.slice(linesOnly, lines),
    /{%-?\s*else\s*-?%}\s*<div class="valor-cart__items-column" data-cart-items-wrapper>/,
  );
  assert.match(markup.slice(lines, summary), /{%-?\s*else\s*-?%}\s*<\/div>\s*{%-?\s*endif\s*-?%}/);
  const inSummary = markup.slice(summary, summaryEnd);
  assert.match(inSummary, /when 'custom_liquid'/, "the blocks are in the summary");
  assert.match(inSummary, /name="checkout"[\s\S]{0,160}?form="cart"/, "Check out names the form, wherever the form ends");
  assert.match(inSummary, /when 'cart_note'[\s\S]{0,80}?render 'cart-note'/);
  const note = read("snippets", "cart-note.liquid");
  assert.match(note, /assign form_id = 'cart'/);
  assert.equal((note.match(/name="note"\s+form="{{ form_id }}"/g) || []).length, 1, "one textarea for both note states");
});

test("the cart's app block carries its id: it stays in place through a cart update", () => {
  const { markup } = cartForms();
  const block = markup.slice(markup.indexOf("valor-cart__blocks"), markup.indexOf("when 'discount_code'"));
  assert.match(block, /when '@app'/);
  assert.match(block, /class="valor-cart__block valor-cart__block--app"\s+data-cart-block="{{ block\.id }}"/);
  assert.doesNotMatch(block, /data-cart-block-version/, "no fingerprint: its markup is the app's to update");
  assert.match(block, /{%-?\s*render block\s*-?%}/);
});

test("the cart's Custom Liquid block carries its id and a fingerprint of its output", () => {
  const source = fs.readFileSync(path.join(root, "sections", "main-cart.liquid"), "utf8");
  const block = source.slice(source.indexOf("when 'custom_liquid'"), source.indexOf("{%- endcase -%}"));
  assert.match(
    block,
    /{%-?\s*capture custom_liquid_output\s*-?%}\s*{{ block\.settings\.custom_liquid }}\s*{%-?\s*endcapture\s*-?%}/,
  );
  assert.match(block, /data-cart-block="{{ block\.id }}"/);
  assert.match(block, /data-cart-block-version="{{ custom_liquid_output \| md5 }}"/);
  assert.match(block, /{{ custom_liquid_output }}/, "the fingerprinted output is rendered");
});

test("the search-for option marks the searched term, inside whatever the translation says around it", () => {
  const source = fs.readFileSync(path.join(root, "sections", "predictive-search.liquid"), "utf8");
  assert.match(source, /assign safe_term = predictive_search\.terms \| escape/);
  assert.match(
    source,
    /<span data-suggestion-term>{{ safe_term }}<\/span>/,
    "the term has an element of its own, escaped",
  );
  assert.match(
    source,
    /'general\.search\.view_all_for_html' \| t: terms: '\[\[terms\]\]' \| replace: '\[\[terms\]\]', \w+/,
    "put where the translation has its terms",
  );
});
