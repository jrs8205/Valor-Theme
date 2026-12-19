const { test, before, after } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const playwright = require("playwright");

// VALOR_BROWSER=webkit|firefox runs the same tests on another engine.
const engine = playwright[process.env.VALOR_BROWSER || "chromium"];
const root = path.resolve(__dirname, "..");
const read = (...parts) => fs.readFileSync(path.join(root, ...parts), "utf8");
const withoutComments = (source) => source.replace(/{%-?\s*comment\s*-?%}[\s\S]*?{%-?\s*endcomment\s*-?%}/g, "");

let browser;
before(async () => {
  browser = await engine.launch({ headless: true });
});
after(async () => {
  await Promise.race([browser?.close(), new Promise((resolve) => setTimeout(resolve, 5000).unref())]);
});

// The Featured product section's product form wraps every block, as it did
// up to 2.3.0: a field that an app block or a Custom Liquid block puts there
// (a line item property, for one) is sent with the product, with or without
// JavaScript. A block can also put out a form of its own, which HTML does not
// allow inside another form: then the section takes the product page's
// structure, with the product form around the buy buttons only.

// --- The section's Liquid ---------------------------------------------------------

const sectionMarkup = () =>
  withoutComments(read("sections", "featured-product.liquid").replace(/{%\s*schema\s*%}[\s\S]*?{%\s*endschema\s*%}/, "")).replace(
    /{%\s*stylesheet\s*%}[\s\S]*?{%\s*endstylesheet\s*%}/,
    "",
  );
const blockSnippet = () => withoutComments(read("snippets", "product-block.liquid"));

test("the Featured product section looks through its blocks for a form of their own", () => {
  const markup = sectionMarkup();
  const lookup = markup.slice(0, markup.search(/{%-?\s*form 'product'/));
  assert.match(lookup, /assign block_has_form = false/);
  assert.match(lookup, /for block in section\.blocks/);
  assert.match(lookup, /when 'custom_liquid'\s+capture block_output\s+echo block\.settings\.custom_liquid\s+endcapture/);
  assert.match(lookup, /when '@app'\s+capture block_output\s+render block\s+endcapture/);
  assert.match(lookup, /assign lower_output = block_output \| downcase/);
  assert.match(lookup, /render 'block-has-form', html: lower_output\s+endcapture\s+if has_form == 'true'\s+assign block_has_form = true/);
});

test("with no form in a block the product form wraps every block; with one it holds the buy buttons only", () => {
  const markup = sectionMarkup();
  const info = markup.slice(markup.indexOf("<product-info"), markup.indexOf("</product-info>"));
  const own = info.slice(info.search(/{%-?\s*if block_has_form\s*-?%}/), info.search(/{%-?\s*else\s*-?%}\s*{%-?\s*form 'product'/));
  const wrapped = info.slice(info.search(/{%-?\s*else\s*-?%}\s*{%-?\s*form 'product'/));
  assert.ok(own.length > 0 && wrapped.length > 0, "both structures are written");

  // The form around everything, as before.
  assert.match(
    wrapped,
    /{%-?\s*form 'product', product, id: product_form_id, class: 'valor-fp__form valor-fp__blocks', novalidate: 'novalidate'\s*-?%}/,
  );
  assert.match(wrapped, /<input type="hidden" name="id" value="{{ current_variant\.id }}" data-variant-id-input="{{ section\.id }}">/);
  assert.match(wrapped, /for block in section\.blocks/);
  assert.match(wrapped, /{%-?\s*render block\s*-?%}/, "app blocks");
  assert.match(wrapped, /render 'product-block',[\s\S]*?form: form/, "the blocks are given the form");
  assert.match(wrapped, /data-cart-error[\s\S]*?{%-?\s*endform\s*-?%}/, "the error message is inside the form");
  assert.equal((wrapped.match(/{%-?\s*form 'product'/g) || []).length, 1);

  // The product page's structure.
  assert.match(own, /<div class="valor-fp__blocks">/, "the blocks stand in a plain element");
  assert.match(own, /{%-?\s*render block\s*-?%}/, "app blocks");
  const buy = own.slice(own.search(/block\.type == 'buy_buttons'/), own.search(/{%-?\s*endform\s*-?%}/));
  assert.match(buy, /{%-?\s*form 'product', product, id: product_form_id, class: 'valor-fp__form', novalidate: 'novalidate'\s*-?%}/);
  assert.match(buy, /<input type="hidden" name="id" value="{{ current_variant\.id }}" data-variant-id-input="{{ section\.id }}">/);
  assert.match(buy, /render 'product-block',[\s\S]*?form: form/, "the buy buttons are given their form");
  assert.match(buy, /data-cart-error/, "the error message is inside it");
  assert.equal((own.match(/{%-?\s*form 'product'/g) || []).length, 1, "no other block is inside a form");
  const others = own.slice(own.search(/{%-?\s*endform\s*-?%}/));
  assert.match(others, /render 'product-block'/);
  assert.doesNotMatch(others.slice(0, others.search(/{%-?\s*endfor\s*-?%}/)), /form: form/, "the other blocks are given none");
});

test("the block snippet renders each block for either structure", () => {
  const snippet = blockSnippet();
  const cases = [...snippet.matchAll(/when ('.*?') -%}/g)].flatMap((m) => m[1].split(", "));
  const schema = JSON.parse(read("sections", "featured-product.liquid").match(/{%\s*schema\s*%}([\s\S]*?){%\s*endschema\s*%}/)[1]);
  for (const block of schema.blocks) {
    if (block.type === "@app") continue;
    assert.ok(cases.includes(`'${block.type}'`), `every block of the schema is rendered: ${block.type}`);
  }
  // Payment terms need a product form around them: the section's, or one of their own.
  const terms = snippet.slice(snippet.indexOf("when 'payment_terms'"), snippet.indexOf("when 'description'"));
  assert.match(terms, /render 'product-payment-terms',[\s\S]*?form: form,\s+form_id: payment_terms_form_id/);
  const payment = read("snippets", "product-payment-terms.liquid");
  assert.match(payment, /if form -%}[\s\S]*?form \| payment_terms[\s\S]*?form 'product'/);
  // Outside the form the picker and the quantity name it.
  assert.match(snippet, /render 'product-options'/);
  const picker = read("snippets", "product-options.liquid");
  assert.match(picker, /form_id: picker_form_id/);
  assert.match(picker, /unless form\s+assign picker_form_id = product_form_id/);
  const quantity = snippet.slice(snippet.indexOf("when 'quantity'"), snippet.indexOf("when 'buy_buttons'"));
  assert.match(quantity, /form_id: product_form_id/);
  const buy = snippet.slice(snippet.indexOf("when 'buy_buttons'"), snippet.indexOf("when 'pickup_availability'"));
  assert.match(buy, /render 'product-submit',.*form: form/);
  const submit = read("snippets", "product-submit.liquid");
  assert.match(submit, /{{ form \| payment_button }}/);
  assert.match(submit, /name="add"/);
});

test("the variant picker's choices name the product form when they are given one", () => {
  const picker = read("snippets", "product-variant-picker.liquid");
  const radio = picker.slice(picker.indexOf('type="radio"'), picker.indexOf("data-option-position", picker.indexOf('type="radio"')));
  assert.match(radio, /{%-?\s*if form_id != blank\s*-?%}\s*form="{{ form_id }}"\s*{%-?\s*endif\s*-?%}/);
  assert.match(picker, /form_id\s+{String} optional/, "and the snippet says so");
});

// --- How it lays out and behaves ---------------------------------------------------

const css = read("assets", "product-info.css") +
  ((read("sections", "featured-product.liquid").match(/{%\s*stylesheet\s*%}([\s\S]*?){%\s*endstylesheet\s*%}/) || [])[1] || "");

// The section's content as sections/featured-product.liquid prints it.
// ownForm: a Custom Liquid block puts out a form of its own.
const buyButtons = `<div><button type="submit" name="add" class="valor-button valor-button--primary valor-mp__add" data-add-button="s1"><span data-add-button-text>Add to cart</span></button></div>`;
const errorBox = `<div class="valor-mp__add-error" data-cart-error role="alert" hidden></div>`;
const idInput = `<input type="hidden" name="id" value="11" data-variant-id-input="s1">`;
function content({ ownForm = false, custom = "", buy = true, id = "s1" } = {}) {
  const customBlock = `<div class="valor-mp__custom-liquid valor-fp__custom-liquid" id="Custom">${custom}${ownForm ? '<form action="/contact" method="post" id="Own"><input name="contact[email]" id="Owned"><button id="OwnSubmit">Join</button></form>' : ""}</div>`;
  const appBlock = `<div id="shopify-block-app1" class="shopify-block shopify-app-block"><input name="properties[From the app]" id="AppField" value="app"></div>`;
  const radios = (formAttr) =>
    ["S", "M"]
      .map(
        (value, i) =>
          `<input type="radio" class="valor-mp__option-input valor-fp__option-input" name="options[Size]" id="${id}-opt-${value}" value="${value}"${formAttr} data-option-position="1" data-option-name="Size" data-section-id="${id}"${i === 0 ? " checked" : ""}>`,
      )
      .join("");
  const title = `<h2 class="valor-mp__title" id="Title">Tee</h2>`;
  const price = `<p id="Price">€10.00</p>`;
  const description = `<div id="Description">A tee.</div>`;
  const quantity = `<input type="number" name="quantity" value="1" form="fp-form-${id}" id="Quantity">`;
  const formTag = (classes) =>
    `<form method="post" action="/cart/add" id="fp-form-${id}" accept-charset="UTF-8" class="${classes}" enctype="multipart/form-data" novalidate="novalidate">`;
  const inner = ownForm
    ? `<div class="valor-fp__blocks">${title}${price}${radios(` form="fp-form-${id}"`)}${quantity}${customBlock}${appBlock}${
        buy ? `${formTag("valor-fp__form")}${idInput}${buyButtons}${errorBox}</form>` : `<form id="fp-form-${id}" hidden><button type="submit" disabled></button></form>`
      }${description}</div>`
    : `${formTag("valor-fp__form valor-fp__blocks")}${idInput}${title}${price}${radios("")}${quantity}${customBlock}${appBlock}${buy ? buyButtons : ""}${description}${errorBox}</form>`;
  return `<div class="valor-fp"><div class="valor-fp__inner">
    <product-info class="valor-fp__content" data-prefix="valor-fp" data-section-id="${id}" data-product-id="1" data-product-url="/products/tee">
      <script type="application/json" data-section-variants>[{"id": 11, "available": true, "options": ["S"]}, {"id": 12, "available": true, "options": ["M"]}]</script>
      ${inner}
    </product-info></div></div>`;
}

async function open(t, body) {
  const page = await browser.newPage({ viewport: { width: 1000, height: 900 } });
  const errors = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await page.route("http://valor.test/**", async (route) => {
    const url = new URL(route.request().url());
    if (url.pathname.startsWith("/assets/")) {
      return route.fulfill({ contentType: "text/javascript", body: read(url.pathname) });
    }
    if (url.searchParams.has("section_id")) return route.fulfill({ contentType: "text/html", body: "<div></div>" });
    return route.fulfill({
      contentType: "text/html; charset=utf-8",
      body: `<!doctype html><html><head><meta charset="utf-8"><style>body, h2, p { margin: 0; } [hidden] { display: none !important; } ${css}</style></head><body>
        ${body}
        <script>window.sent = []; document.addEventListener("submit", (event) => {
          event.preventDefault();
          window.sent.push([event.target.getAttribute("id"), Object.fromEntries(new FormData(event.target, event.submitter).entries())]);
        });</script>
        <script src="/assets/product-info.js"></script>
      </body></html>`,
    });
  });
  t.after(async () => {
    await page.close();
    assert.deepEqual(errors, [], "no unhandled browser errors");
  });
  await page.goto("http://valor.test/");
  await page.evaluate(() => customElements.whenDefined("product-info"));
  // product-info starts on the frame after it is connected.
  await page.evaluate(() => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))));
  return page;
}

const owners = (page, ids) =>
  page.evaluate(
    (ids) =>
      ids.map((id) => {
        const control = document.getElementById(id);
        // A product form has a field named "id", which form.id would give instead.
        return control ? (control.form ? control.form.getAttribute("id") : null) : "absent";
      }),
    ids,
  );

test("both structures lay the blocks out the same: one under the other with the same room between them", async (t) => {
  const measure = async (options) => {
    const page = await open(t, content(options));
    return page.evaluate(() => {
      const box = (el) => el.getBoundingClientRect();
      const blocks = document.querySelector(".valor-fp__blocks");
      const child = (el) => {
        while (el.parentElement !== blocks) el = el.parentElement;
        return el;
      };
      const gap = (above, below) => Math.round(box(child(below)).top - box(child(above)).bottom);
      const title = document.getElementById("Title");
      const price = document.getElementById("Price");
      const app = document.getElementById("shopify-block-app1");
      const add = document.querySelector("[data-add-button]");
      const description = document.getElementById("Description");
      return {
        gaps: [gap(title, price), gap(app, add), gap(add, description)],
        edges: [title, price, app, add, description].map((el) => [Math.round(box(el).left), Math.round(box(el).width)]),
        top: Math.round(box(title).top),
      };
    });
  };
  const wrapped = await measure({});
  const own = await measure({ ownForm: true });
  assert.deepEqual(wrapped.gaps, [24, 24, 24], "the form around every block: 1.5rem between two blocks");
  assert.deepEqual(own.gaps, [24, 24, 24], "the product page's structure: the same");
  assert.deepEqual(own.edges, wrapped.edges, "each block as wide, from the same edge");
  assert.equal(own.top, wrapped.top);
});
test("a block's own form is a form of its own, and the product form holds the buy buttons", async (t) => {
  const page = await open(t, content({ ownForm: true }));
  assert.deepEqual(await owners(page, ["Owned", "OwnSubmit", "Quantity", "s1-opt-S"]), ["Own", "Own", "fp-form-s1", "fp-form-s1"]);
  assert.equal(await page.evaluate(() => !!document.getElementById("fp-form-s1").querySelector("#Own")), false, "not inside the product form");
  assert.equal(await page.evaluate(() => document.querySelector("[data-add-button]").form.getAttribute("id")), "fp-form-s1");
});

test("a named field in a block that has no form of its own goes with the product, as when the form wrapped every block", async (t) => {
  const page = await open(
    t,
    content({ ownForm: true, custom: '<input name="properties[Engraving]" id="Loose" value="For you"><input id="Nameless">' }),
  );
  assert.deepEqual(await owners(page, ["Loose", "AppField", "Nameless", "Owned"]), ["fp-form-s1", "fp-form-s1", null, "Own"]);
  // A field that a block's script adds later is taken in when the product is added.
  await page.evaluate(() => {
    const late = document.createElement("input");
    late.name = "properties[Gift wrap]";
    late.id = "Late";
    late.value = "Yes";
    document.getElementById("Custom").appendChild(late);
  });
  await page.click("[data-add-button]");
  const sent = await page.evaluate(() => window.sent);
  assert.equal(sent.length, 1);
  assert.equal(sent[0][0], "fp-form-s1");
  assert.deepEqual(
    [sent[0][1]["properties[Engraving]"], sent[0][1]["properties[From the app]"], sent[0][1]["properties[Gift wrap]"], sent[0][1].id],
    ["For you", "app", "Yes", "11"],
  );
  assert.equal(sent[0][1]["contact[email]"], undefined, "the block's own form keeps its field");
});

test("with the form around every block, a block's field is the product form's with no attribute added", async (t) => {
  const page = await open(t, content({ custom: '<input name="properties[Engraving]" id="Loose" value="For you">' }));
  assert.deepEqual(
    await page.evaluate(() =>
      ["Loose", "AppField"].map((id) => {
        const control = document.getElementById(id);
        return [control.form && control.form.getAttribute("id"), control.hasAttribute("form")];
      }),
    ),
    [
      ["fp-form-s1", false],
      ["fp-form-s1", false],
    ],
  );
});

test("two sections with a form of their own in a block: choosing a size in one leaves the other's choice alone", async (t) => {
  const page = await open(t, content({ ownForm: true, id: "s1" }) + content({ ownForm: true, id: "s2" }).replaceAll('id="Own', 'id="Second'));
  await page.evaluate(() => {
    document.getElementById("s2-opt-M").click();
  });
  assert.deepEqual(
    await page.evaluate(() => ["s1-opt-S", "s1-opt-M", "s2-opt-S", "s2-opt-M"].map((id) => document.getElementById(id).checked)),
    [true, false, false, true],
  );
});

test("a section without buy buttons groups the picker but has no add-to-cart control", async (t) => {
  const page = await open(t, content({ ownForm: true, buy: false, custom: '<input name="properties[Engraving]" id="Loose">' }));
  assert.equal(await page.locator("[data-add-button]").count(), 0);
  assert.deepEqual(await owners(page, ["s1-opt-S"]), ["fp-form-s1"]);
  assert.deepEqual(await owners(page, ["Loose", "Owned"]), [null, "Own"]);
});

test("the product page's blocks are left as they are: a field outside its buy buttons form is given to no form", async (t) => {
  const page = await open(
    t,
    `<div class="valor-mp"><product-info data-section-id="s1" data-product-id="1" data-product-url="/products/tee">
      <script type="application/json" data-section-variants>[{"id": 11, "available": true, "options": ["S"]}]</script>
      <div class="valor-mp__custom-liquid"><input name="properties[Engraving]" id="Loose"></div>
      <div class="valor-mp__buy"><form method="post" action="/cart/add" id="product-form-s1" class="valor-mp__form">
        <input type="hidden" name="id" value="11" data-variant-id-input>
        <button type="submit" name="add" data-add-button><span data-add-button-text>Add to cart</span></button></form></div>
    </product-info></div>`,
  );
  assert.deepEqual(await owners(page, ["Loose"]), [null]);
});

const { Liquid } = require("liquidjs");
const liquid = new Liquid({ root: path.join(root, "snippets"), extname: ".liquid" });
require("./storefront-filters.cjs").registerStorefrontFilters(liquid);
// Neither block contributes HTML to the form.
for (const name of ["doc", "stylesheet"]) {
  liquid.registerTag(name, {
    parse(_tag, tokens) {
      while (tokens.length) {
        if (tokens.shift().name === "end" + name) return;
      }
      throw new Error("Unclosed Liquid " + name + " block");
    },
    render() { return ""; },
  });
}

for (const [section, flag, name] of [
  ["featured-product", "block_has_form", "properties[Engraving]"],
  ["main-cart", "summary_has_form", "attributes[Gift]"],
]) {
  test(`block markup selects the right no-script form structure in ${section}`, async (t) => {
    const source = read("sections", section + ".liquid").replaceAll("\r\n", "\n");
    const start = source.lastIndexOf("{%- liquid", source.indexOf("assign " + flag + " = false"));
    const cart = section === "main-cart";
    const end = source.indexOf(cart ? "    {%- endif -%}\n  </div>\n</valor-cart-page>" : "</product-info>", start);
    assert.ok(start >= 0 && end > start);
    // Shopify supplies the product form tag. Keep its id and the section's
    // real branching, block snippets, cart form and placement of the fields.
    const markup = source.slice(start, end)
      .replace(/{%-?\s*form 'product'[^%]*%}/g, '<form id="{{ product_form_id }}">')
      .replace(/{%-?\s*endform\s*-?%}/g, "</form>");
    const page = await browser.newPage({ javaScriptEnabled: false });
    t.after(() => page.close());
    for (const [prefix, split] of [
      ["<form-field></form-field>", false],
      ["<!-- before <form> -->", false],
      [`<i title='a <form> here'>Hint</i><script>let tpl = "<form>";</script>`, false],
      ["<textarea>&lt;form&gt; <form></textarea>", false],
      ["<template><template></template><form></form></template>", false],
      ["<b title=\"a > b <form>\">Gift</b>", false],
      ["<b title = \n 'a > b <form>'>Gift</b>", false],
      ["<script>x</scriptish><form></form></script>", false],
      ["<img alt=valor's><form id='own'><input name='inside'></form>", true],
      ["<script>x</script/><form id='own'><input name='inside'></form>", true],
      ["<<form id='own'><input name='inside'></form>", true],
      ["<img alt=x='s><form id='own'><input name='inside'></form>", true],
      ["<span></span>".repeat(75) + "<form id='own'><input name='inside'></form>", true],
      ["<!-- no <form> here --> <FoRm\n id='own'><input name='inside'></FORM>", true],
    ]) {
      await t.test(prefix, async () => {
        const html = prefix + `<input name="${name}" value="gift">`;
        const blocks = [{ type: "custom_liquid", settings: { custom_liquid: html } }];
        if (!cart) blocks.push({ type: "buy_buttons", settings: {} });
        const formId = cart ? "cart" : "fp-form-test";
        const output = await liquid.parseAndRender(markup, { product_form_id: formId, section: { blocks }, cart: { items: [] } });
        await page.setContent(output);
        assert.deepEqual(await page.evaluate(([name, id]) => [
          new FormData(document.getElementById(id)).get(name),
          document.querySelector('[name="inside"]')?.form?.id || null,
        ], [name, formId]), split ? [null, "own"] : ["gift", null], prefix);
      });
    }
  });
}

test("a picker without buy buttons has a section owner beside the main product's unowned picker", async (t) => {
  // Render the split structure's actual outer markup. For this picker-only
  // section, substitute the picker block's two radio choices for its snippet.
  const source = sectionMarkup().replaceAll("\r\n", "\n");
  const start = source.indexOf('<div class="valor-fp__blocks">');
  const end = source.indexOf("{%- else -%}\n          {%- form", start);
  assert.ok(start >= 0 && end > start);
  const structure = source.slice(start, end)
    .replace(/{%-?\s*form 'product'[^%]*%}/g, '<form id="{{ product_form_id }}">')
    .replace(/{%-?\s*endform\s*-?%}/g, "</form>")
    .replace(/{%-?\s*render 'product-block',[\s\S]*?%}/g,
      `{% if block.type == 'variant_picker' %}<input form="{{ product_form_id }}" type="radio" name="options[Size]" value="M">{% endif %}`);
  const body = await liquid.parseAndRender(structure, {
    product_form_id: "fp-form-test", section: { blocks: [{ type: "variant_picker" }] },
  });
  const page = await open(t, '<input id="main" type="radio" name="options[Size]" value="S" checked>' + body);
  await page.locator('[value="M"]').check();
  assert.deepEqual(await page.evaluate(() => [
    document.querySelector("#main").checked, document.querySelector('[value="M"]').form?.id,
  ]), [true, "fp-form-test"]);
});

test("a field inserted after initialization submits with the featured product using Tab and Enter", async (t) => {
  const page = await open(t, content({ ownForm: true }));
  await page.evaluate(() => {
    document.querySelector("#Custom").insertAdjacentHTML("afterbegin",
      '<button id="before" type="button">Gift</button><input id="gift" name="properties[gift]" value="yes">');
    document.querySelector("#before").focus();
  });
  await page.keyboard.press("Tab");
  assert.equal(await page.evaluate(() => document.activeElement.id), "gift");
  assert.deepEqual(await owners(page, ["gift"]), ["fp-form-s1"]);
  await page.keyboard.press("Enter");
  assert.equal(await page.evaluate(() => window.sent[0]?.[1]["properties[gift]"]), "yes");
});
