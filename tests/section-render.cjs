// Render theme Liquid locally. Only the platform tags, filters and store data
// below stand in for hosted output. Do not copy component markup or sizes here.
const path = require("node:path");
const fs = require("node:fs");
const { Liquid } = require("liquidjs");
const { read, stylesheetOf, schemaOf } = require("./footer-fixture.cjs");

const sections = ["announcement-bar", "header", "footer", "footer-bar", "separator"];
const schemas = Object.fromEntries(sections.map((name) => [name, schemaOf("sections/" + name + ".liquid")]));
const groups = JSON.parse(read("config/settings_schema.json"));
const themeSettings = groups.flatMap((group) => group.settings || []);
const defaults = (settings) => Object.fromEntries(settings.filter((s) => s.id).map((s) => [s.id, s.default ?? ""]));
const locales = JSON.parse(read("locales/en.default.json"));
const countries = Array.from({ length: 10 }, (_, i) => ({
  name: "Country " + i,
  iso_code: "C" + i,
  currency: { iso_code: i ? "USD" : "EUR", symbol: i ? "$" : "€" },
  "popular?": i < 2,
}));
const languages = [
  { endonym_name: "English", iso_code: "en" },
  { endonym_name: "Suomi", iso_code: "fi" },
];
const link = (title, url, links = []) => ({ title, url, links });
const children = [link("Child", "#child", [link("Grandchild", "#grandchild")])];
const menu = {
  title: "Menu",
  links: [link("Home", "#home"), link("Boots", "#boots", children), link("Shoes", "#shoes", children)],
};

function source(s) {
  return (
    s
      .replace(/{% schema %}[\s\S]*?{% endschema %}/g, "")
      .replace(/{% stylesheet %}[\s\S]*?{% endstylesheet %}/g, "")
      .replace(/{%-?\s*form [^%]+%}/g, (tag) =>
        tag.includes("localization")
          ? '<form id="{{ form_id }}" class="valor-localization__form">'
          : '<form class="valor-footer__newsletter-form">',
      )
      .replace(/{%-?\s*endform\s*-?%}/g, "</form>")
      .replace(/{%-?\s*(end)?style\s*-?%}/g, (_, end) => (end ? "</style>" : "<style>"))
      // Local blank drops compare unequal to blank when assigned to a variable.
      .replaceAll("assign mega_menu_block = blank", "assign mega_menu_block = ''")
      .replace(/<script\b[^>]*>[\s\S]*?<\/script>/g, "")
  );
}
const root = path.resolve(__dirname, "../snippets");
const globals = {
  shop: {
    name: "Store",
    enabled_payment_types: ["visa"],
    customer_accounts_enabled: true,
    policies: [{ title: "Policy", url: "#policy" }],
    features: {},
  },
  routes: { root_url: "#root", account_url: "#account", cart_url: "#cart" },
  localization: {
    available_countries: countries,
    available_languages: languages,
    country: countries[0],
    language: languages[0],
  },
  cart: { item_count: 1 },
  request: { page_type: "index", locale: { iso_code: "en" } },
  form: { "posted_successfully?": true },
};
const settings = {
  ...defaults(themeSettings),
  type_header_font: { family: "Arial", fallback_families: "sans-serif", style: "normal", weight: 600 },
  type_body_font: { family: "Arial", fallback_families: "sans-serif", style: "normal", weight: 400 },
  color_schemes: [],
  brand_headline: "Brand",
  brand_description: "<p>Description</p>",
  legal_guarantee_show_in_footer: true,
  legal_guarantee_notice: "file",
  social_instagram_url: "#social",
  back_to_top_position_mobile: "center",
};
const liquid = new Liquid({
  root,
  extname: ".liquid",
  globals,
  cache: true,
  fs: {
    existsSync: fs.existsSync,
    readFileSync: (f) => source(fs.readFileSync(f, "utf8")),
    resolve: (r, n, ext) => path.resolve(r, n + ext),
    dirname: path.dirname,
    sep: path.sep,
  },
});
for (const name of ["stylesheet_tag", "font_face", "font_modify"]) liquid.registerFilter(name, () => "");
liquid.registerFilter("inline_asset_content", (name) => read("assets", name));
liquid.registerFilter("link_to", (x) => '<a href="#">' + x + "</a>");
liquid.registerFilter("payment_type_svg_tag", () => '<svg width="38" height="24" aria-hidden="true"></svg>');
liquid.registerFilter("money", () => "EUR 5");
liquid.registerFilter("t", (key, ...args) => {
  const text = globals.translations[key] ?? key.split(".").reduce((n, k) => n?.[k], locales) ?? key;
  return String(text).replace(/\{\{\s*title\s*\}\}/g, () => Object.fromEntries(args.filter(Array.isArray)).title);
});
const templates = new Map();
function render(file, ctx = {}) {
  if (!templates.has(file)) templates.set(file, liquid.parse(source(read(file))));
  return liquid.renderSync(templates.get(file), { ...globals, ...ctx });
}

function model(name) {
  const blockSets = {
    "announcement-bar": [
      ["announcement", { text: "One", link: "#one" }],
      ["announcement", { text: "Two" }],
    ],
    header: [
      [
        "mega_menu",
        {
          menu_item_link: "#shoes",
          promo_heading: "Heading",
          promo_text: "<p>Text</p>",
          promo_link: "#promo",
          promo_badge: "New",
          promo_product: { title: "Shoe", url: "#shoe", price: 500 },
          promo_collection: { title: "Collection", url: "#collection" },
        },
      ],
    ],
    footer: [["link_list", { menu }], ["text"], ["brand_information"], ["social"]],
    "footer-bar": [
      ["text", { text: "Text" }],
      ["menu", { menu }],
      ["policies"],
      ["logo"],
      ["legal_guarantee"],
      ["country", { label: "Ship to" }],
      ["language"],
      ["text", { text: "Another" }],
    ],
  };
  if (name === "buttons") return { settings: { ...settings }, blocks: [] };
  const schema = schemas[name];
  const options =
    name === "header" ? { menu, show_menu_view_all: true } : name === "footer" ? { social_heading: "Social" } : {};
  return {
    id: name,
    settings: { ...defaults(schema.settings), ...options },
    blocks: (blockSets[name] || []).map(([type, over], i) => ({
      type,
      id: "b" + i,
      settings: { ...defaults(schema.blocks.find((b) => b.type === type).settings), ...over },
    })),
  };
}

// Ordinary top-level navigation for desktop layout checks. Keep the short,
// nested menu in model() for dropdown and mega menu tests.
function ordinaryHeader(count, logoPosition) {
  const header = model("header");
  const items = ["New arrivals", "Clothing", "Shoes", "Accessories", "Collections", "Best sellers", "About us", "Sale"];
  Object.assign(header.settings, {
    logo_position: logoPosition,
    enable_country_selector: true,
    enable_language_selector: true,
    menu: { title: "Menu", links: items.slice(0, count).map((title, i) => link(title, "#item-" + i)) },
  });
  return header;
}

function markup(name, section = model(name), extra = {}) {
  Object.assign(globals, { settings, translations: {}, customer: null }, extra);
  if (name === "buttons") {
    globals.settings = section.settings;
    return render("snippets/back-to-top.liquid");
  }
  return (
    '<div id="shopify-section-' +
    section.id +
    '" class="shopify-section ' +
    (schemas[name].class || "") +
    '">' +
    render("sections/" + name + ".liquid", { section }) +
    "</div>"
  );
}

const css = [
  read("assets/critical.css"),
  read("assets/back-to-top.css"),
  ...sections.map((name) => stylesheetOf("sections/" + name + ".liquid")),
  stylesheetOf("snippets/locale-picker.liquid"),
  read("assets/footer-bar.css"),
].join("\n");
async function screen(page, width, body = "", style = "") {
  Object.assign(globals, { settings, translations: {} });
  await page.setViewportSize({ width, height: 900 });
  await page.setContent(
    '<!doctype html><html class="valor-transparent-header-ready"><head><meta charset="utf-8">' +
      render("snippets/css-variables.liquid") +
      "<style>" +
      css +
      "\n" +
      style +
      "</style></head><body>" +
      body +
      "</body></html>",
  );
}
module.exports = { schemas, themeSettings, groups, model, ordinaryHeader, markup, screen, sections, css };
