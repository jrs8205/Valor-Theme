const { read, schemaOf, stylesheetOf } = require("./footer-fixture.cjs");
const { blockAttribute } = require("./editor-fixture.cjs");
const { defaults, markup, screen, sampleImage, settings } = require("./section-render.cjs");

const names = ["main-cart", "cart-drawer"];
const owners = names.map((name) => schemaOf("sections/" + name + ".liquid"));
const fields = (type) => owners[0].blocks.find((block) => block.type === type).settings;
const css = [stylesheetOf("sections/cart-drawer.liquid"), stylesheetOf("snippets/cart-items.liquid"),
  stylesheetOf("snippets/cart-discount.liquid"), stylesheetOf("snippets/cart-note.liquid"), stylesheetOf("snippets/cart-summary-sizes.liquid"),
  stylesheetOf("snippets/cart-empty.liquid"), stylesheetOf("snippets/cart-login.liquid"), read("assets/cart-page.css")].join("\n");
const words = "L'été & \"bleu\" <ici>";
const longCode = "ABC123".repeat(5);
const codeOf = (title, type = "discount_code") => ({ title, type, total_allocated_amount: 400 });
const sides = ["valor-cart-page", "valor-cart-drawer"];

function cart({ order = [], line = [], codes = [], note = "", long = false } = {}) {
  const title = long ? "Valor Premium Heavyweight Organic Cotton Hoodie" : "Linen shirt";
  const variant = long ? "Dark ocean blue and silver / Extra large with a longer hem" : "Blue";
  const price = long ? 123456789012 : 2000;
  return {
    note, item_count: 1, total_price: price, items_subtotal_price: price + 400,
    cart_level_discount_applications: order, discount_codes: codes,
    items: [{
      key: "42:key", quantity: 1, url: "/shirt", image: sampleImage(1), variant_id: 42, properties: [],
      product: { title, vendor: long ? title + " Company" : "Maker", has_only_default_variant: false },
      variant: { id: 42, title: variant, quantity_rule: { min: 1, increment: 1 } },
      options_with_values: [{ name: "Color", value: variant }],
      original_line_price: price, final_line_price: price,
      line_level_discount_allocations: line.map((discount_application) => ({ discount_application, amount: 400 })),
    }],
  };
}

function sections(data, { page = {}, drawer = {}, discount = {}, note = {}, translations = {}, split = false,
  extra = {}, blockSettings = {}, enable = true, blocks = ["discount_code", "cart_note"] } = {}) {
  return names.map((name, i) => markup(name, {
    id: name, settings: defaults(owners[i].settings, i ? drawer : page),
    blocks: i ? [] : [
      ...blocks.map((type) => ({
        id: type, type,
        shopify_attributes: extra.request?.design_mode ? blockAttribute(name, { id: type, type }) : "",
        settings: defaults(fields(type), blockSettings[type] || (type === "cart_note" ? note : discount)),
      })),
      ...(split ? [{ id: "custom", type: "custom_liquid", settings: { custom_liquid: '<form id="other"></form>' } }] : []),
    ],
  }, { cart: i && !data.item_count ? {} : data, translations, ...extra, settings: { ...settings, ...extra.settings, enable_discount_input: enable, enable_cart_note: enable } }));
}

async function display(page, width, parts, openNotes = true) {
  await screen(page, width, parts.join(""), css);
  await page.evaluate((expand) => {
    const drawer = document.querySelector("valor-cart-drawer");
    if (drawer) {
      drawer.hidden = false;
      drawer.setAttribute("data-open", "");
    }
    if (expand) document.querySelectorAll("details").forEach((el) => { el.open = true; });
  }, openNotes);
}

const common = {
  heading: [32, ".valor-cart__heading", 25],
  empty_text: [20, ".valor-cart-empty__text"],
  empty_button: [15, ".valor-cart-empty .valor-button"],
  login_heading: [16, ".valor-cart-login__heading"],
  login_text: [16, ".valor-cart-login__text"],
  summary_discount: [14, ".valor-cart__discount-title"],
  total: [18, ".valor-cart__totals-row--total .valor-cart__totals-value"],
  subtotal: [15, ".valor-cart__totals-label"],
  tax_note: [12, ".valor-cart__taxes-note"],
  checkout: [16, "[name=checkout]"],
};
const summary = {
  "main-cart": {
    ...common,
    continue_link: [14, ".valor-cart__continue-shopping"],
    empty_recommendations_heading: [32, ".valor-collection-heading__title", 25],
    empty_recommendations_view_all: [15, ".valor-collection-heading__action"],
  },
  "main-cart.shipping_note": { text: [13, ".valor-cart__block--shipping-note"] },
  "main-cart.trust_badges": {
    heading: [13, ".valor-cart__trust-badges-heading"],
    text: [13, ".valor-cart__trust-badges-content"],
  },
  "main-cart.custom_liquid": { text: [16, ".valor-cart__block--custom-liquid"] },
  "cart-drawer": {
    ...common,
    heading: [18, "#ValorCartDrawerTitle"],
    empty_text: [18, ".valor-cart-empty__text"],
    login_text: [15, ".valor-cart-login__text"],
    subtotal: [16, ".valor-cart__totals-label"],
    subtotal_value: [18, ".valor-cart__totals-value"],
    tax_note: [13, ".valor-cart-drawer__taxes"],
    view_cart: [15, ".valor-cart-drawer__ctas a"],
    checkout: [15, "[name=checkout]"],
    footer_login: [14, ".valor-cart-drawer__login-inline"],
  },
};

module.exports = { summary, names, owners, fields, words, longCode, codeOf, sides, cart, sections, display, css };
