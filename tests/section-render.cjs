// Render theme Liquid locally. Only the platform tags, filters and store data
// below stand in for hosted output. Do not copy component markup or sizes here.
const { before, after } = require("node:test");
const assert = require("node:assert/strict");
const path = require("node:path");
const fs = require("node:fs");
const { schemaLabel } = require("./schema-english.cjs");
const { Liquid, Drop, Tag, evalToken } = require("liquidjs");
const { registerStorefrontFilters, escape, escapeOnce } = require("./storefront-filters.cjs");
const { engine, read, stylesheetOf, schemaOf } = require("./footer-fixture.cjs");

const sections = [
  "announcement-bar",
  "header",
  "footer",
  "footer-bar",
  "separator",
  "collection-list",
  "featured-collection",
  "rich-text",
  "image-with-text",
  "newsletter",
  "custom-liquid",
  "icon-columns",
  "testimonials",
  "logo-list",
  "marquee",
  "collapsible-content",
  "image-banner",
  "slideshow",
  "promo-grid",
  "media-grid",
  "video-slider",
  "video",
  "countdown-timer",
  "shop-the-look",
  "lookbook",
];
const themeBlocks = ["blocks/text", "blocks/group"];
const schemas = Object.fromEntries(sections.map((name) => [name, schemaOf("sections/" + name + ".liquid")]));
for (const name of themeBlocks) schemas[name] = schemaOf(name + ".liquid");
const groups = JSON.parse(read("config/settings_schema.json"));
const themeSettings = groups.flatMap((group) => group.settings || []);
// Empty values measured in the store. A cleared field overrides its schema default.
function defaults(settings = [], saved = {}, { editor, preset = {} } = {}) {
  const values = {};
  for (const { id, type, default: initial } of settings) {
    if (!id) continue;
    // Only the schema and preset can supply translation keys. Saved text is literal.
    const value = Object.hasOwn(saved, id) ? saved[id] : schemaLabel(preset[id] ?? initial, editor);
    if (type === "liquid" || type === "url") values[id] = value || null;
    else values[id] = value ?? (type === "inline_richtext" ? null : "");
  }
  return values;
}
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

// Keep layout comparisons offline, with a different image on each card.
function sampleImage(i) {
  const background = ["#6e7465", "#9e7052", "#495d69", "#826667"][i % 4];
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="600" height="750">
    <rect width="600" height="750" fill="${background}"/>
    <path d="M75 210L230 120Q300 220 370 120L525 210L460 340L410 310V590H190V310L140 340Z" fill="#ffffff50"/>
  </svg>`;
  return {
    src: "data:image/svg+xml;base64," + Buffer.from(svg).toString("base64"),
    width: 600,
    height: 750,
    aspect_ratio: 0.8,
    alt: "",
  };
}
const products = [
  "Merino wool coat",
  "Cotton scarf",
  "Everyday crew socks",
  "Leather gloves",
  "Rib knit sweater",
  "Canvas tote",
  "Wool beanie",
  "Classic winter boots",
].map((title, i) => {
  const values = ["64 73 80", "169 111 75", "96 113 88"].map((rgb, j) => ({
    name: ["Slate", "Rust", "Moss"][j],
    swatch: { color: { rgb } },
  }));
  const prices = { price: 2900 + i * 1000, compare_at_price: i % 2 ? 0 : 9900 };
  const variants = values.map((value, j) => ({
    id: i * 10 + j,
    option1: value.name,
    options: [value],
    available: true,
    ...prices,
  }));
  const image = sampleImage(i);
  return {
    title,
    url: "/products/" + i,
    vendor: "North Coast",
    available: true,
    ...prices,
    featured_media: { ...image, preview_image: image },
    variants,
    selected_or_first_available_variant: variants[0],
    options_with_values: [{ name: "Color", values }],
  };
});
const collections = { all: { url: "/collections/all", products } };
function collectionBlocks(count) {
  return ["New arrivals", "Everyday essentials", "Cold weather accessories", "Knitwear", "Last chance"]
    .slice(0, count)
    .map((title, i) => ({
      type: "collection",
      id: "c" + i,
      settings: { collection: { title, url: "/collections/" + i, featured_image: sampleImage(i) } },
    }));
}

// Supply the current slice of results and its navigation independently.
function pagination(current_page, titles, { pages = 12, items = pages, page_param = "page", url = (n) => "/?" + page_param + "=" + n } = {}) {
  const link = (n, title) => ({ title, url: url(n), is_link: true });
  return {
    pages, items, page_param, current_page,
    previous: current_page > 1 ? link(current_page - 1, "&laquo; Previous") : null,
    next: current_page < pages ? link(current_page + 1, "Next &raquo;") : null,
    parts: titles.map((title) => title === current_page || title === "&hellip;"
      ? { title, is_link: false, url: null } : link(title, title)),
  };
}

// The section loop sees a page immediately. The first property read of the
// pagination drop looks up the written list again, in the reader's scope.
class PaginateTag extends Tag {
  constructor(token, tokens, liquid, parser) {
    super(token, tokens, liquid);
    this.list = this.tokenizer.readValue();
    assert.equal(this.tokenizer.readIdentifier().content, "by");
    this.size = this.tokenizer.readValue();
    this.body = [];
    const stream = parser.parseStream(tokens)
      .on("template", (template) => this.body.push(template))
      .on("tag:endpaginate", () => stream.stop())
      .on("end", () => { throw new Error("Unclosed paginate tag"); });
    stream.start();
  }

  *render(ctx, emitter) {
    const keys = [];
    for (const part of this.list.props) keys.push(yield evalToken(part, ctx));
    const [root] = keys;
    const source = this.list.getText();
    const list = ctx.getSync(keys) ?? [];
    const size = Number(yield evalToken(this.size, ctx));
    const fixture = ctx.getSync(["paginate"]);
    const current = fixture?.current_page ?? ctx.getSync(["current_page"]) ?? 1;
    const path = ctx.getSync(["request", "path"]) || "/";
    const offset = (current - 1) * size;
    // Explicit navigation fixtures already supply the current slice.
    const slice = fixture ? list : list.slice(offset, offset + size);
    let branch = slice;
    for (let i = keys.length - 1; i > 0; i--) {
      branch = { ...ctx.getSync(keys.slice(0, i)), [keys[i]]: branch };
    }
    const page = new Drop();
    let navigation;
    page.liquidMethodMissing = (key, reader) => {
      if (!navigation) {
        if (reader.getSync([root]) == null) throw new Error("Array '" + source + "' is not paginateable.");
        const visible = this.liquid.evalValueSync(source, reader);
        if (!visible) {
          // A local handle missing from collections[handle] resolves to no links.
          navigation = pagination(1, [], { pages: 1, items: 0 });
        } else if (fixture) {
          navigation = fixture;
        } else {
          const items = visible === slice ? list.length : visible.length;
          const pages = Math.max(1, Math.ceil(items / size));
          navigation = pagination(current, Array.from({ length: pages }, (_, i) => i + 1), {
            pages, items, url: (n) => path + "?page=" + n,
          });
        }
      }
      return navigation[key];
    };
    const globals = ctx.globals;
    if (["collection", "collections", "blog", "article", "search", "section"].includes(root)) {
      ctx.globals = { ...globals, [root]: branch };
    }
    ctx.push({ [root]: branch, paginate: page });
    try {
      yield this.liquid.renderer.renderTemplates(this.body, ctx, emitter);
    } finally {
      ctx.pop();
      ctx.globals = globals;
    }
  }
}

function source(s) {
  return (
    s
      .replace(/{%-?\s*doc\s*-?%}[\s\S]*?{%-?\s*enddoc\s*-?%}/g, "")
      // In the store a whitespace-only token keeps its first character before
      // a left trim, unless the preceding output or tag trims to the right.
      .replace(/(?<!-)(}}|%})(\s+)({[{%])-/g, (_, end, space, start) =>
        end + (space.startsWith("\r\n") ? "\n" : space[0]) + start)
      // LiquidJS treats a backslash in swatch-custom-background as an escape.
      .replaceAll("remove: '\\'", "remove: '\\\\'")
      .replace(/{% schema %}[\s\S]*?{% endschema %}/g, "")
      // Only strip a stylesheet tag on its own line. Comments can quote it.
      .replace(/^[ \t]*{% stylesheet %}[\s\S]*?{% endstylesheet %}/gm, "")
      .replace(/{%-?\s*form 'product'[^%]+%}/g, (tag) =>
        "{% assign form = product_form %}" +
        '<form action="/cart/add" method="post" id="{{ ' + tag.match(/id: (\w+)/)[1] +
        ' }}" class="' + tag.match(/class: '([^']+)'/)[1] + '">')
      .replace(/{%-?\s*form [^%]+%}/g, (tag) => {
        if (tag.includes("localization")) return '<form id="{{ form_id }}" class="valor-localization__form">';
        if (tag.includes("'contact'") && tag.includes("id: form_id"))
          return '<form method="post" id="{{ form_id }}" action="{{ routes.root_url }}/contact#{{ form_id }}" class="' +
            tag.match(/class: '([^']+)'/)[1] + '"><input type="hidden" name="form_type" value="contact"><input type="hidden" name="utf8" value="✓">';
        if (tag.includes("'storefront_password'"))
          return '<form method="post" id="login_form" action="{{ routes.root_url }}/password">';
        const cls = tag.match(/class: '([^']+)'/)?.[1];
        return cls ? '<form class="' + cls + '">' : "<form>";
      })
      .replace(/{%-?\s*content_for 'blocks'\s*-?%}/g, "{{ children }}")
      .replace(/{%-?\s*endform\s*-?%}/g, "</form>")
      .replace(/{%-?\s*(end)?style\s*-?%}/g, (_, end) => (end ? "</style>" : "<style>"))
      .replace(/<script\b(?!>\s*if \(window\.ResizeObserver && !customElements\.get\('valor-video-copy'\)| type="application\/json" data-(?:section-variants|media-models))[^>]*>[\s\S]*?<\/script>/g, "")
  );
}
const root = path.resolve(__dirname, "../snippets");
const store = {
  translations: {},
  shop: {
    name: "Store",
    enabled_payment_types: ["visa"],
    customer_accounts_enabled: true,
    policies: [{ title: "Policy", url: "#policy" }],
    features: {},
  },
  routes: { root_url: "#root", account_url: "#account", cart_url: "#cart", collections_url: "/collections" },
  localization: {
    available_countries: countries,
    available_languages: languages,
    country: countries[0],
    language: languages[0],
  },
  cart: { item_count: 1 },
  request: { page_type: "index", locale: { iso_code: "en" } },
};
const globals = { ...store };
const settings = {
  ...defaults(themeSettings),
  type_header_font: { family: "Arial", fallback_families: "sans-serif", style: "normal", weight: 600 },
  type_body_font: { family: "Arial", fallback_families: "sans-serif", style: "normal", weight: 400 },
  color_schemes: [],
  compare_at_price_label: "Regular price",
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
liquid.registerTag("paginate", PaginateTag);
for (const name of ["stylesheet_tag", "font_face", "font_modify"]) liquid.registerFilter(name, () => "");
liquid.registerFilter("inline_asset_content", (name) => read("assets", name));
liquid.registerFilter("link_to", (x) => '<a href="#">' + x + "</a>");
liquid.registerFilter("payment_type_svg_tag", () => '<svg width="38" height="24" aria-hidden="true"></svg>');
liquid.registerFilter("item_count_for_variant", (cart, id) =>
  cart.items.reduce((total, item) => total + (item.variant_id === id ? item.quantity : 0), 0));
const amount = (price) => (price / 100).toFixed(2);
liquid.registerFilter("money_without_currency", amount);
liquid.registerFilter("money", function (price) {
  const format = this.context.get(["shop", "money_format"]);
  if (format) return format.replace("{{amount}}", amount(price));
  return this.context.get(["cart", "currency", "symbol"]) === "$" ? "$" + amount(price) : "EUR " + price / 100;
});
// Expose the context passed by the card, without modelling the platform event payload.
liquid.registerFilter("standard_event_data", (_, action, ...args) => JSON.stringify({ action, ...Object.fromEntries(args) }));
liquid.registerFilter("payment_terms", () => "<span>Four payments</span>");
liquid.registerFilter("payment_button", () => '<div class="shopify-payment-button"><button type="button" class="shopify-payment-button__button">Buy now</button></div>');
liquid.registerFilter("url_for_vendor", (vendor) => "/vendors?q=" + encodeURIComponent(vendor));
liquid.registerFilter(
  "unit_price_with_measurement",
  (price, unit) => "EUR " + price / 100 + " / " + unit.reference_unit,
);
liquid.registerFilter("image_url", (image, ...args) =>
  globals.imageUrl ? globals.imageUrl(image, Object.fromEntries(args)) : image?.src ?? image);
liquid.registerFilter("image_tag", (src, ...args) => {
  const { class: cls, alt, style } = Object.fromEntries(args);
  return `<img class="${cls}" src="${src}" alt="${escape(alt)}"${style ? ' style="' + style + '"' : ""}>`;
});
liquid.registerFilter("default_errors", (errors) =>
  '<div class="errors"><ul>' + errors.map((key) => "<li>" + escapeOnce(errors.messages[key]) + "</li>").join("") + "</ul></div>");
liquid.registerFilter("video_tag", (video, ...args) => {
  const options = Object.fromEntries(args);
  const flags = ["muted", "autoplay", "controls", "playsinline", "loop"].filter((key) => options[key]);
  if (video.sources) {
    const preview = video.preview_image.src;
    const sources = video.sources.map((v) => `<source src="${v.url}" type="${v.mime_type}">`).join("");
    return `<video ${flags.join(" ")} preload="${options.preload}" poster="${preview}">${sources}<img src="${preview}"></video>`;
  }
  return `<video class="${options.class}" ${flags.join(" ")}${video.src ? ' src="' + video.src + '"' : ""}></video>`;
});
// The platform supplies a viewBox but no intrinsic width or height.
liquid.registerFilter("placeholder_svg_tag", (_, cls) =>
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1052 400"${cls ? ' class="' + cls + '"' : ""}></svg>`);
registerStorefrontFilters(liquid);
function renderString(text, ctx = {}) {
  return liquid.parseAndRenderSync(source(text), { ...globals, ...ctx });
}
const templates = new Map();
function render(file, ctx = {}) {
  if (!templates.has(file)) templates.set(file, liquid.parse(source(read(file))));
  return liquid.renderSync(templates.get(file), { ...globals, ...ctx });
}

function lookProduct(i) {
  const product = structuredClone(products[i]);
  const variant = product.variants[0];
  Object.assign(variant, {
    id: 100 + i,
    options: ["Slate", "Medium"],
    url: product.url + "?variant=" + (100 + i),
    unit_price: 450,
    unit_price_measurement: { reference_unit: "kg" },
    quantity_rule: { min: 1, increment: 1, max: null },
  });
  Object.assign(product, { id: 10 + i, variants: [variant], has_only_default_variant: false });
  if (i === 1) {
    product.available = variant.available = false;
    delete product.featured_media;
  }
  return product;
}

function model(name) {
  const actions = { button_label_2: "Read our story", button_link_2: "#story" };
  const slide = { eyebrow: "New", button_label: "Shop the collection", button_link: "#shop", ...actions };
  const promo = { eyebrow: "Selected", text: "<p>New for winter.</p>", link: "#shop", button_label: "Shop now" };
  const blockSets = {
    "media-grid": [["tile", { image: sampleImage(0) }]],
    "video-slider": [["video", { video: { preview_image: sampleImage(1) }, product: products[1] }]],
    "shop-the-look": [0, 1, 2].map((i) => [
      "hotspot",
      { product: lookProduct(i), x_position: [55, 5, 92][i], y_position: [32, 95, 20][i] },
    ]),
    lookbook: products.map((_, i) => [
      "look",
      { product: lookProduct(i), image: sampleImage(i), variant: i === 2 ? "999" : String(100 + i) },
    ]),
    "image-banner": [
      ["heading"],
      ["subheading"],
      ["buttons", { button_label_1: "Shop the collection", button_link_1: "#shop", ...actions }],
    ],
    slideshow: [
      ["slide", slide],
      ["slide", slide],
    ],
    "promo-grid": [
      ["promo", promo],
      ["promo", promo],
      ["promo", promo],
    ],
    "rich-text": [
      ["heading"],
      ["caption"],
      ["text"],
      [
        "buttons",
        {
          button_label: "Shop the collection",
          button_link: "#shop",
          button_label_2: "Read our story",
          button_link_2: "#story",
        },
      ],
    ],
    "image-with-text": [
      ["caption"],
      ["heading"],
      ["text"],
      ["button", { button_label: "Shop the collection", button_link: "#shop" }],
    ],
    newsletter: [["heading"], ["paragraph"], ["email_form"]],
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
  if (["icon-columns", "testimonials", "logo-list", "marquee", "collapsible-content"].includes(name)) {
    const blocks = schema.presets[0].blocks.map(({ type, settings }, i) => ({
      type,
      id: "b" + i,
      settings: defaults(schema.blocks[0].settings, {}, { preset: settings }),
    }));
    const section = { id: name, settings: defaults(schema.settings), blocks };
    if ("caption" in section.settings) section.settings.caption = "Discover more";
    if (name === "icon-columns") {
      section.settings.title = "Why shop with us";
      for (const b of blocks) Object.assign(b.settings, { link_label: "Delivery details", link: "#" + b.id });
    }
    if (name === "logo-list")
      blocks.forEach((b, i) =>
        Object.assign(b.settings, {
          image: { ...sampleImage(i), alt: "Brand " + i },
          link: "#" + b.id,
        }),
      );
    if (name === "marquee") blocks[0].settings.link = "#delivery";
    if (name === "collapsible-content") {
      for (const b of blocks) b.settings.row_content = "<p>Delivery in two days.</p>";
      blocks[0].settings.icon = "truck";
      Object.assign(blocks[1].settings, { row_content: "", page: { content: "<p>Returns within thirty days.</p>" } });
    }
    return section;
  }
  if (themeBlocks.includes(name)) return { type: name, settings: defaults(schema.settings), blocks: [] };
  if (name === "custom-liquid")
    return { id: name, settings: { ...defaults(schema.settings), custom_liquid: "<p>Plain copy</p>" }, blocks: [] };
  if (name === "collection-list") {
    return { id: name, settings: { ...defaults(schema.settings), show_view_all: true }, blocks: collectionBlocks(3) };
  }
  if (name === "featured-collection") {
    return { id: name, settings: { ...defaults(schema.settings), collection: "all" }, blocks: [] };
  }
  if (name === "countdown-timer")
    return {
      id: name,
      settings: { ...defaults(schema.settings), button_link: "#shop", end_date: "2030-07-01" },
      blocks: [],
    };
  const intro = { eyebrow: "Winter edit", text: "<p>Warm layers for cold mornings.</p>" };
  const options =
    name === "shop-the-look"
      ? { ...intro, image: sampleImage(0), subheading: "<p>New arrivals</p>" }
      : name === "lookbook"
        ? intro
        : name === "promo-grid"
          ? { text: "<p>Our latest collections.</p>" }
          : name === "media-grid" || name === "video-slider"
            ? { heading: "Our collection" }
            : name === "header"
              ? { menu, show_menu_view_all: true }
              : name === "footer"
                ? { social_heading: "Social" }
                : {};
  return {
    id: name,
    settings: { ...defaults(schema.settings), ...options },
    blocks: (blockSets[name === "video" ? "image-banner" : name] || []).map(([type, over], i) => ({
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

function renderBlock(block) {
  const children = block.blocks.map(renderBlock).join("");
  return render(block.type + ".liquid", { block, children });
}

function markup(name, section = model(name), extra = {}) {
  // Nested renders see the current fixture's globals. Do not pass an earlier
  // section's shop, routes or resources into the next fixture.
  for (const key of Object.keys(globals)) delete globals[key];
  Object.assign(
    globals,
    store,
    {
      settings,
      customer: null,
      paginate: null,
      current_page: 1,
      collections,
      form: { "posted_successfully?": true },
    },
    extra,
  );
  if (themeBlocks.includes(name)) return renderBlock(section);
  if (name === "buttons") {
    globals.settings = section.settings;
    return render("snippets/back-to-top.liquid");
  }
  return (
    '<div id="shopify-section-' +
    section.id +
    '" class="shopify-section ' +
    ((schemas[name] ?? schemaOf("sections/" + name + ".liquid")).class || "") +
    '">' +
    render("sections/" + name + ".liquid", { section }) +
    "</div>"
  );
}

const css = [
  read("assets/critical.css"),
  read("assets/back-to-top.css"),
  ...sections.map((name) => stylesheetOf("sections/" + name + ".liquid")),
  ...themeBlocks.map((name) => stylesheetOf(name + ".liquid")),
  stylesheetOf("snippets/locale-picker.liquid"),
  stylesheetOf("snippets/collection-heading.liquid"),
  stylesheetOf("snippets/collection-card.liquid"),
  stylesheetOf("snippets/action-label.liquid"),
  stylesheetOf("snippets/section-button.liquid"),
  stylesheetOf("snippets/section-buttons.liquid"),
  stylesheetOf("snippets/section-copy.liquid"),
  stylesheetOf("snippets/section-intro.liquid"),
  stylesheetOf("snippets/section-prose.liquid"),
  read("assets/footer-bar.css"),
  read("assets/product-card.css"),
  read("assets/featured-collection.css"),
  read("assets/lookbook.css"),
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
// Each file owns its browser. Tests get fresh pages and fail on page errors.
function sectionPages(timeout, scrollbars = true) {
  let browser;
  before(async () => {
    browser = await engine.launch(scrollbars ? { ignoreDefaultArgs: ["--hide-scrollbars"] } : {});
  });
  after(async () => {
    await Promise.race([browser?.close(), new Promise((resolve) => setTimeout(resolve, 5000).unref())]);
  });
  return async (t, options = {}) => {
    const page = await browser.newPage({ reducedMotion: "reduce", ...options });
    const errors = [];
    page.on("pageerror", (error) => errors.push(error.message));
    page.setDefaultTimeout(timeout);
    t.after(async () => {
      await page.close();
      assert.deepEqual(errors, []);
    });
    return page;
  };
}

function checkFields(name, fields, expected) {
  assert.ok(fields?.length, name);
  assert.equal(fields[0].type, "header", name);
  const headers = [];
  for (const [i, field] of fields.entries()) {
    if (field.type === "header") {
      const next = fields[i + 1];
      const first = /^t:labels\.(more_)?block_text_sizes_info$/.test(next?.content) ? fields[i + 2] : next;
      assert.ok(first?.id && first.visible_if === field.visible_if, name + " " + field.content);
      headers.push(schemaLabel(field.content));
    }
    for (const value of [field.content, field.label, field.info, ...(field.options || []).map((o) => o.label)]) {
      if (value) assert.ok(schemaLabel(value), value);
    }
  }
  if (expected) assert.deepEqual(headers, expected, name);
}

module.exports = {
  sectionPages,
  schemaLabel,
  checkFields,
  schemas,
  themeSettings,
  groups,
  model,
  ordinaryHeader,
  markup,
  screen,
  sections,
  css,
  settings,
  collectionBlocks,
  themeBlocks,
  sampleImage,
  products,
  defaults,
  pagination,
  PaginateTag,
  renderString,
  render,
};
