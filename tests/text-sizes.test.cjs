const { test } = require("node:test");
const assert = require("node:assert/strict");
const { engine, read, schemaOf, stylesheetOf, pixel } = require("./footer-fixture.cjs");
const { roles: productRoles, optionRoles, rowRoles, key: sizeId } = require("./product-sizes.cjs");
const { hosts: cardHosts, sizes: cardSizes } = require("./card-fixture.cjs");
const {
  sectionPages,
  defaults,
  schemaLabel,
  schemas,
  themeSettings,
  groups,
  model,
  ordinaryHeader,
  markup,
  screen,
  sections,
  themeBlocks,
} = require("./section-render.cjs");

const newPage = sectionPages(4000, false);
async function open(t, width, html, style) {
  const page = await newPage(t);
  await screen(page, width, html, style);
  return page;
}

// Inventory of visible roles, independent of the schema. Each row gives the
// desktop default, selector(s) and optional different phone default.
const picker = (root, closed) => ({
  selector: [closed, root + " .valor-localization__select"],
  selector_list: [14, root + " :is(.valor-localization__link, .valor-localization__filter-input)"],
});
const inventory = {
  "related-products": { heading: [32, ".valor-collection-heading__title", 25] },
  "recently-viewed-products": { heading: [32, ".valor-collection-heading__title", 25] },
  "main-product.complementary": {
    heading: [15, ".valor-mp__complementary-heading"],
    card_title: [15, ".valor-card-horizontal__title"],
    card_price: [14, ".valor-card-horizontal__price-current"],
    card_compare_price: [13, ".valor-card-horizontal__price-compare"],
    card_unit_price: [12, ".valor-card-horizontal__unit-price"],
  },
  "countdown-timer": {
    badge: [12, ".valor-countdown__badge"],
    heading: [32, ".valor-copy-heading", 25],
    text: [16, ".valor-countdown__text p"],
    button: [15, ".valor-button"],
    number: [26, ".valor-countdown__number"],
    unit: [12, ".valor-countdown__label"],
    expired_message: [16, "[data-countdown-expired]"],
  },
  "shop-the-look": {
    eyebrow: [12, ".valor-intro__eyebrow"],
    heading: [32, ".valor-intro__heading", 25],
    subheading: [16, ".valor-intro__subheading p"],
    text: [16, ".valor-intro__text p"],
    popover_title: [16, ".valor-stl__popover-title"],
    popover_price: [14, ".valor-stl__popover-price"],
    view_product: [14, ".valor-stl__popover-link"],
    list_title: [16, ".valor-stl__mobile-product-title"],
    list_price: [14, ".valor-stl__mobile-product-price"],
  },
  lookbook: {
    eyebrow: [12, ".valor-intro__eyebrow"],
    heading: [32, ".valor-intro__heading", 25],
    text: [16, ".valor-intro__text p"],
    card_title: [15, ".valor-lookbook__card-title"],
    card_variant: [13, ".valor-lookbook__card-variant"],
    card_price: [15, ".valor-lookbook__price-current"],
    card_compare_price: [14, ".valor-lookbook__price-compare s"],
    card_compare_label: [12, ".valor-lookbook__compare-label"],
    card_unit_price: [12, ".valor-lookbook__unit-price [data-unit-price]"],
    card_status: [13, ".valor-lookbook__card-status"],
    card_error: [13, ".valor-lookbook__card-error"],
  },
  video: { heading: [32, ".valor-video__heading", 25] },
  "video.heading": { heading: [60, ".valor-video__content-heading", 32] },
  "video.subheading": { subheading: [18, ".valor-video__content-subheading p", 16] },
  "video.buttons": {
    button_1: [15, ".valor-video__buttons a[href='#shop']"],
    button_2: [15, ".valor-video__buttons a[href='#story']"],
  },
  "image-banner.heading": { heading: [60, ".valor-hero__heading", 32] },
  "image-banner.subheading": { subheading: [18, ".valor-hero__subheading p", 16] },
  "image-banner.buttons": {
    button_1: [15, ".valor-hero__buttons a[href='#shop']"],
    button_2: [15, ".valor-hero__buttons a[href='#story']"],
  },
  "slideshow.slide": {
    eyebrow: [12, "[data-slide-index='0'] .valor-slideshow__eyebrow"],
    heading: [60, "[data-slide-index='0'] .valor-slideshow__heading", 32],
    text: [16, "[data-slide-index='0'] .valor-slideshow__text p"],
    button_1: [15, "[data-slide-index='0'] a[href='#shop']"],
    button_2: [15, "[data-slide-index='0'] a[href='#story']"],
  },
  "promo-grid": { heading: [32, ".valor-promo-grid__heading", 25], text: [16, ".valor-promo-grid__text p"] },
  "promo-grid.promo": {
    eyebrow: [12, "article:first-child .valor-promo-card__eyebrow"],
    heading: [38, "article:first-child .valor-promo-card__heading", 24],
    text: [16, "article:first-child .valor-promo-card__text p"],
    button: [15, "article:first-child .valor-promo-card__button"],
  },
  "icon-columns": {
    heading: [32, ".valor-icon-columns .valor-intro__heading", 25],
    column_heading: [16, ".valor-icon-column__title"],
    column_text: [15, ".valor-icon-column__text p"],
    link: [14, ".valor-icon-column__link"],
  },
  testimonials: {
    heading: [32, ".valor-testimonials .valor-intro__heading", 25],
    caption: [13, ".valor-testimonials .valor-intro__caption"],
    quote: [15, ".valor-testimonial__quote p"],
    author: [14, ".valor-testimonial__author"],
    role: [13, ".valor-testimonial__role"],
  },
  "logo-list": {
    heading: [24, ".valor-logo-list .valor-intro__heading", 18],
    caption: [13, ".valor-logo-list .valor-intro__caption"],
  },
  marquee: {
    text: [15, ".valor-marquee__item > :is(span:not(.valor-marquee__icon),.valor-marquee__link)"],
    separator: [15, ".valor-marquee__sep"],
  },
  "collapsible-content": {
    heading: [32, ".valor-collapsible .valor-intro__heading", 25],
    caption: [13, ".valor-collapsible .valor-intro__caption"],
    row_heading: [16, ".valor-collapsible-row__heading"],
    row_content: [16, ".valor-collapsible-row__content p"],
  },
  "rich-text.heading": { heading: [32, ".valor-rich-text .valor-copy-heading", 25] },
  "rich-text.caption": { caption: [14, ".valor-rich-text .valor-copy-caption"] },
  "rich-text.text": { text: [16, ".valor-rich-text .valor-sized-copy p"] },
  "rich-text.buttons": {
    button_1: [15, ".valor-rich-text__buttons a[href='#shop']"],
    button_2: [15, ".valor-rich-text__buttons a[href='#story']"],
  },
  "image-with-text.heading": { heading: [32, ".valor-iwt .valor-copy-heading", 25] },
  "image-with-text.caption": { caption: [14, ".valor-iwt .valor-copy-caption"] },
  "image-with-text.text": { text: [16, ".valor-iwt .valor-sized-copy p"] },
  "image-with-text.button": { button: [15, ".valor-iwt__button-wrap a"] },
  "newsletter.heading": { heading: [32, ".valor-newsletter .valor-copy-heading", 25] },
  "newsletter.paragraph": { text: [16, ".valor-newsletter .valor-sized-copy p"] },
  "newsletter.email_form": { field: [15, ".valor-newsletter__input"], button: [14, ".valor-newsletter__button"] },
  "custom-liquid": { text: [16, ".valor-custom-liquid__inner p"] },
  "blocks/text": { text: [32, ".valor-text"] },
  "blocks/group": {},
  "collection-list": {
    heading: [32, ".valor-collection-heading__title", 25],
    view_all: [15, ".valor-collection-heading__action > span:first-child"],
    card_title: [24, ".valor-collection-list-card__title", 18],
    shop_now: [14, ".valor-collection-list-card__cta > span:first-child"],
  },
  "featured-collection": {
    heading: [32, ".valor-collection-heading__title", 25],
    view_all: [15, ".valor-collection-heading__action > span:first-child"],
  },
  "announcement-bar": { text: [14, ".valor-announcement-bar__text"] },
  header: {
    logo: [28, ".valor-header__logo-text", 24],
    menu_link: [16, ".valor-header__menu-link"],
    dropdown_link: [16, ".valor-header__submenu > li:not(.valor-header__submenu-view-all) > a"],
    dropdown_third: [15, ".valor-header__submenu-sublist a"],
    mega_heading: [16, ".valor-header__mega-heading"],
    mega_link: [15, ".valor-header__mega-sublist a"],
    view_all: [16, ".valor-header__mega-view-all, .valor-header__submenu-view-all a"],
    ...picker(".valor-header", 14),
    drawer_title: [20, ".valor-mobile-drawer__logo-text"],
    drawer_first: [18, ".valor-mobile-drawer__nav > a, .valor-mobile-drawer__summary"],
    drawer_second: [16, ".valor-mobile-drawer__sublist > a[href='#child']"],
    drawer_third: [15, ".valor-mobile-drawer__third a"],
    drawer_view_all: [16, ".valor-mobile-drawer__sublist > a:not([href='#child'])"],
    drawer_account: [18, ".valor-mobile-drawer__account"],
    drawer_selector: [16, ".valor-mobile-drawer .valor-localization__select"],
    drawer_selector_list: [
      14,
      ".valor-mobile-drawer :is(.valor-localization__link, .valor-localization__filter-input)",
    ],
  },
  "header.mega_menu": {
    promo_badge: [12, ".valor-header-promo__badge"],
    promo_heading: [18, ".valor-header-promo__heading"],
    promo_text: [14, ".valor-header-promo__text p"],
    promo_link: [14, ".valor-header-promo__link-label"],
    product_label: [12, "[href='#shoe'] .valor-header-promo__resource-kicker"],
    product_title: [16, "[href='#shoe'] .valor-header-promo__resource-title"],
    product_price: [16, ".valor-header-promo__resource-price"],
    collection_label: [12, "[href='#collection'] .valor-header-promo__resource-kicker"],
    collection_title: [16, "[href='#collection'] .valor-header-promo__resource-title"],
  },
  footer: {
    heading: [
      15,
      ".valor-footer__blocks :is(.valor-footer__heading-button,.valor-footer__heading-text,.valor-footer__block-heading)",
    ],
    menu_link: [15, ".valor-footer__menu-link"],
    text: [15, ".valor-footer__text p"],
    newsletter_heading: [15, ".valor-footer__newsletter-side > h3"],
    newsletter_field: [15, ".valor-footer__newsletter-input"],
    newsletter_button: [15, ".valor-footer__newsletter-button"],
    social_heading: [15, ".valor-footer__social-group h3"],
    copyright: [13, ".valor-footer__copyright-text"],
    policy: [13, ".valor-footer__policies a"],
    legal_link: [13, ".valor-footer__legal-guarantee"],
    ...picker(".valor-footer", 14),
  },
  "footer.brand_information": {
    brand_headline: [16, ".valor-footer__brand-heading"],
    brand_description: [15, ".valor-footer__brand-description p"],
  },
  "footer-bar": {},
  "footer-bar.text": { text: [13, ".valor-footer-bar__item--text:first-child p"] },
  "footer-bar.menu": { menu_link: [13, ".valor-footer-bar__menu a"] },
  "footer-bar.policies": { policy: [13, ".valor-footer-bar__links--policies a"] },
  "footer-bar.legal_guarantee": { legal_link: [13, ".valor-footer-bar__legal"] },
  "footer-bar.logo": { logo: [18, ".valor-footer-bar__logo--text", 16] },
  "footer-bar.country": picker(".valor-footer-bar__item--country", 13),
  "footer-bar.language": picker(".valor-footer-bar__item--language", 13),
  separator: {},
  buttons: { back_to_top: [null, ".valor-back-to-top__label", 13] },
};
// Below 990 these controls leave the header. Drawer roles have their own
// values, including the 750–989 band where desktop typography applies.
const desktopOnly = new Set([
  "menu_link",
  "dropdown_link",
  "dropdown_third",
  "mega_heading",
  "mega_link",
  "view_all",
  "selector",
  "selector_list",
]);
// Only the phone center position displays the Back to top text.
const popoverRoles = new Set(["popover_title", "popover_price", "view_product"]);
const { filterRoles } = require("./filter-fixture.cjs");
const mobileOnly = new Set(["buttons.back_to_top", "collection.filter_button", "search.filter_button"]);
const stickyAmounts = new Set(["sticky_price", "sticky_compare_price"]);
inventory["main-product"] = {
  sticky_title: [16, ".valor-mp__sticky-atc-title"],
  sticky_variant: [14, "[data-sticky-variant-title]"],
  sticky_price: [16, ".valor-mp__sticky-atc-price-current"],
  sticky_compare_price: [16, ".valor-mp__sticky-atc-price-compare"],
  sticky_button: [15, "[data-sticky-add-button]"],
};
const owners = { buttons: themeSettings };
for (const name of ["contact-form", "password"]) {
  owners[name] = schemaOf("sections/" + name + ".liquid").settings;
  inventory[name] = { heading: [44, ".valor-page-heading", 33], field: [16, ".valor-form__control"], button: [15, ".valor-button"] };
}
Object.assign(inventory.password, {
  shop_name: [32, ".valor-password__shop-name", 25],
  text: [16, ".valor-password__message"],
  footer: [14, ".valor-password__admin-link"],
});
for (const name of ["page", "404"]) {
  owners[name] = schemaOf("sections/" + name + ".liquid").settings;
  inventory[name] = { heading: [44, "h1", 33], text: [16, ".valor-page__content"] };
}
inventory["404"].button = [15, ".valor-button"];
for (const name of ["main-cart", "cart-drawer"]) {
  owners[name] = schemaOf("sections/" + name + ".liquid").settings;
  inventory[name] = require("./cart-rows.cjs").rowRoles(name);
}
for (const [owner, roles] of Object.entries(require("./cart-fixture.cjs").summary)) {
  if (!owners[owner]) {
    const [name, type] = owner.split(".");
    owners[owner] = schemaOf("sections/" + name + ".liquid").blocks.find((block) => block.type === type).settings;
  }
  Object.assign(inventory[owner] ||= {}, roles);
}
const cartFields = { discount_field: [14], apply: [14], active_code: [14] };
for (const block of schemaOf("sections/main-cart.liquid").blocks) {
  if (!["discount_code", "cart_note"].includes(block.type)) continue;
  const owner = "main-cart." + block.type;
  owners[owner] = block.settings;
  inventory[owner] = block.type === "discount_code" ? cartFields : { note: [14] };
}
Object.assign(inventory["cart-drawer"], cartFields, { discount_field: [15], note: [15] });
for (const name of ["collection", "search", "collections", "blog", "article"]) {
  owners[name] = schemaOf("sections/" + name + ".liquid").settings;
  inventory[name] = { pagination: [["collections", "blog", "article"].includes(name) ? 16 : 14, ".valor-pagination"] };
}
Object.assign(inventory.blog, {
  heading: [44, "h1", 33],
  card_title: [24, ".valor-blog-card__title", 18],
  card_meta: [13, ".valor-blog-card__meta"],
  card_excerpt: [16, ".valor-blog-card__excerpt"],
  read_more: [14, ".valor-blog-card__cta"],
  empty_text: [16, ".valor-blog__empty"],
});
Object.assign(inventory.article, {
  comments_heading: [32, "#comments h2", 25],
  comment_meta: [14, ".valor-article__comment-meta"],
  comment_text: [16, ".valor-article__comment-body"],
  form_heading: [24, "form h3", 18],
  field: [16, "form input"],
  button: [15, "form button"],
});
for (const block of schemaOf("sections/article.liquid").blocks) {
  const roles = {
    title: { heading: [44, "h1", 33], meta: [14, ".valor-article__meta"] },
    content: { text: [16, ".valor-page__content.valor-prose"] },
    share: { share: [14, ".valor-article__share"] },
    custom_liquid: { text: [16, ".valor-page__inner.valor-page__content"] },
  }[block.type];
  if (!roles) continue;
  owners["article." + block.type] = block.settings;
  inventory["article." + block.type] = roles;
}
for (const name of ["collection", "search"]) Object.assign(inventory[name], filterRoles);
Object.assign(inventory.search, {
  heading: [44, ".valor-search__title", 33],
  search_field: [16, "#SearchInput"],
  status: [15, ".valor-search__status"],
  empty_link: [15, ".valor-search__status--filtered a"],
  list_heading: [32, ".valor-search__list-heading", 25],
  resource_badge: [11, ".valor-search__resource-badge"],
  resource_title: [15, ".valor-search__resource-title"],
  resource_excerpt: [13, ".valor-search__resource-excerpt"],
});
Object.assign(inventory.collection, {
  heading: [44, ".valor-collection__header > h1", 33],
  text: [15, ".valor-collection__description"],
  empty_text: [18, ".valor-collection__empty p"],
  empty_button: [15, ".valor-collection__empty a"],
});
Object.assign(inventory.collections, {
  heading: [44, ".valor-collections-page__header > h1", 33],
  text: [16, ".valor-collections-page__header .rte"],
  card_title: [24, ".valor-collection-card__title", 18],
  card_count: [14, ".valor-collection-card__count"],
  empty_text: [16, ".valor-collections-page__empty"],
});
for (const [name, section] of Object.entries(schemas)) {
  owners[name] = section.settings;
  for (const block of section.blocks || []) {
    if (!block.type.startsWith("@")) owners[name + "." + block.type] = block.settings || [];
  }
}
const productSections = ["main-product", "featured-product"];
for (const name of productSections) {
  const featured = name === "featured-product";
  const schema = schemaOf("sections/" + name + ".liquid");
  owners[name] = schema.settings;
  inventory[name] = {
    ...inventory[name],
    gallery_counter: [12, "[data-gallery-counter]"],
    view_in_space: [16, "[data-shopify-xr]"],
  };
  inventory[name + ".pickup_availability"] = {
    pickup_heading: [15, ".valor-pickup__preview-title"],
    pickup_text: [13, ".valor-pickup__preview-time"],
    pickup_button: [13, "[data-pickup-open]"],
    sheet_heading: [18, "[data-pickup-title]"],
    sheet_variant: [14, ".valor-pickup-drawer__variant"],
    sheet_location: [16, ".valor-pickup-drawer__location"],
    sheet_stock: [14, ".valor-pickup-drawer__stock"],
    sheet_address: [14, ".valor-pickup-drawer__address"],
  };
  inventory[name + ".buy_buttons"] = {
    add_to_cart: [15, "[data-add-button]"],
    sold_out: [15, "[data-add-button][data-sold-out]"],
    recipient: [15, "valor-recipient-form"],
  };
  const blocks = schema.blocks;
  for (const block of blocks) owners[name + "." + block.type] = block.settings || [];
  for (const [type, role, selector, desktop, other = desktop, mobile] of [...productRoles, ...optionRoles, ...rowRoles]) {
    if (featured && ["disclosures", "product_safety", "legal_guarantee"].includes(type)) continue;
    if (!featured && role === "view_more") continue;
    if (!featured && type === "custom_text") continue;
    const block = !featured && type === "quantity" ? "quantity_selector" : type;
    const owner = inventory[name + "." + block] ||= {};
    owner[role] = [featured ? other : desktop, selector, mobile];
  }
}

function ranges(owner) {
  const result = [];
  for (const [role, [desktop, target, mobile = desktop]] of Object.entries(inventory[owner] || {})) {
    const id = sizeId(role);
    if (!mobileOnly.has(owner + "." + role)) result.push({ id, value: desktop, target, role });
    if (!(owner === "header" && desktopOnly.has(role)) && !popoverRoles.has(role) && !stickyAmounts.has(role))
      result.push({ id: id + "_mobile", value: mobile, target, role });
  }
  return result;
}
test("each finished owner has precisely the sized roles and partners, including all seven card groups", () => {
  const cards = Object.entries(cardSizes).flatMap(([role, value]) =>
    ["_px", "_px_mobile"].map((suffix) => ({ id: "card_" + role + suffix, value })),
  );
  const all = { ...owners };
  for (const name of cardHosts) {
    if (!all[name]) all[name] = schemaOf("sections/" + name + ".liquid").settings;
  }
  let total = 0;
  for (const [owner, settings] of Object.entries(all)) {
    const ids = settings.filter((s) => s.id).map((s) => s.id);
    assert.equal(new Set(ids).size, ids.length, owner);
    const expected = ranges(owner);
    if (settings === themeSettings || cardHosts.includes(owner)) expected.push(...cards);
    if (settings === themeSettings) {
      for (const suffix of ["_px", "_px_mobile"])
        expected.push({ id: "policy_heading" + suffix, value: 32 }, { id: "policy_text" + suffix, value: 16 });
      const gift = { shop_name: 14, balance: 44, status: 13, expires: 14, instructions: 14, code: 20,
        copy: 14, shop_link: 14, print: 14 };
      for (const [role, value] of Object.entries(gift)) {
        const id = "gift_card_" + role + "_px";
        expected.push({ id, value }, { id: id + "_mobile", value: ({ balance: 33, code: 16 })[role] ?? value });
      }
      const suggestions = { heading: 11, text: 15, product: 15, price: 14, compare: 13, empty: 15, action: 15 };
      for (const [role, value] of Object.entries(suggestions))
        for (const suffix of ["_px", "_px_mobile"]) expected.push({ id: "suggestion_" + role + suffix, value });
      expected.push({ id: "lightbox_counter_px", value: 13 }, { id: "lightbox_counter_px_mobile", value: 13 });
    }
    total += expected.length;
    // The two round button diameters are geometry, covered with the button's border.
    const textIds = ids.filter((id) => /(_px|^price_font_size)(_mobile)?$/.test(id) && !/^back_to_top_button_px(_mobile)?$/.test(id));
    assert.deepEqual(textIds.sort(), expected.map((s) => s.id).sort(), owner);
    for (const { id, value } of expected) {
      const s = settings.find((setting) => setting.id === id);
      assert.deepEqual(
        [s.type, s.min, s.max, s.step, s.unit, s.default],
        ["range", 8, 108, 1, "px", value],
        owner + "." + id,
      );
    }
  }
  for (const owner of Object.keys(inventory)) assert.ok(all[owner], owner);
  assert.equal(total, 914);
});

test("no old scales, checkbox or size reads and release metadata moves together", () => {
  assert.equal(groups[0].theme_version, "3.0.0");
  assert.match(read("README.md"), /current release is `3\.0\.0`/);
  const lock = JSON.parse(read("package-lock.json"));
  for (const x of [lock, lock.packages[""], JSON.parse(read("package.json"))]) assert.equal(x.version, "3.0.0");
  const fs = require("node:fs"),
    path = require("node:path");
  for (const dir of ["sections", "snippets", "templates", "assets", "config", "layout"]) {
    for (const file of fs.readdirSync(path.join(__dirname, "..", dir), { recursive: true })) {
      if (!/\.(liquid|css|json|js)$/.test(file)) continue;
      assert.doesNotMatch(read(dir, file), /heading_scale|body_scale|--font-(?:body|heading)-scale/, file);
    }
  }
  const retired = /\b(?:heading_size|body_size|text_size|font_size)\b/;
  const finished = [...sections, "collection", "collections", "search", "page", "404", "contact-form", "password", "blog", "article"];
  for (const file of [...finished.map((name) => "sections/" + name), ...themeBlocks, ...productSections.map((name) => "sections/" + name), "snippets/product-block", "snippets/lookbook-card"]) {
    assert.doesNotMatch(read(file + ".liquid"), retired, file);
  }
  for (const file of fs.readdirSync(path.join(__dirname, "../templates"), { recursive: true })) {
    if (!file.endsWith(".json")) continue;
    const template = JSON.parse(read("templates", file).replace(/^\s*\/\*[\s\S]*?\*\//, ""));
    for (const entry of Object.values(template.sections || {})) {
      if (finished.includes(entry.type)) assert.doesNotMatch(JSON.stringify(entry), retired, file + " " + entry.type);
    }
  }
  for (const name of ["footer", "footer-bar", "announcement-bar"]) {
    assert.doesNotMatch(
      read("sections/" + name + ".liquid"),
      /(?:settings\.|"id":\s*")(?:show_separator|show_top_line|line_above|line_below|text_size)\b/,
    );
  }
  assert.match(read("assets/critical.css"), /html\s*{\s*font-size:\s*100%;/);
});

// Fixed exceptions: count bubble (part of cart icon), skip link (focus
// utility, inherits body), platform controls, notice artwork, visually
// hidden names. Shared critical.css is still in use by unfinished rounds.
// Currency and signup status scale with their form.
test("every font-size in finished components is bound or explicitly accounted for", () => {
  const files = [
    ...sections.map((n) => "sections/" + n + ".liquid"),
    ...themeBlocks.map((n) => n + ".liquid"),
    "snippets/locale-picker.liquid",
    "snippets/collection-heading.liquid",
    "snippets/collection-card.liquid",
    "sections/collections.liquid",
    "snippets/action-label.liquid",
    "snippets/section-button.liquid",
    "snippets/section-buttons.liquid",
    "snippets/section-copy.liquid",
    "snippets/section-intro.liquid",
    "snippets/section-prose.liquid",
    "snippets/header-menu-promo.liquid",
    "snippets/back-to-top.liquid",
    "snippets/pagination.liquid",
    "assets/back-to-top.css",
    "assets/footer-bar.css",
    "assets/featured-collection.css",
    "assets/collection.css",
    "assets/facets-bar.css",
    "assets/search.css",
    "assets/component-predictive-search.css",
    "assets/critical.css",
    "assets/lookbook.css",
    "snippets/lookbook-card.liquid",
    "assets/page-layout.css",
    "sections/page.liquid",
    "sections/404.liquid",
    "snippets/page-content.liquid",
    "assets/contact-form.css",
    "sections/contact-form.liquid",
    "sections/password.liquid",
    "sections/blog.liquid",
    "sections/article.liquid",
    "snippets/article-meta.liquid",
    "snippets/editorial-copy.liquid",
  ];
  const exceptions = [];
  for (const file of files) {
    const css = (file.endsWith(".css") ? read(file) : stylesheetOf(file)).replace(/\/\*[\s\S]*?\*\//g, "");
    for (const [, selector, body] of css.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
      if (file === "assets/critical.css" && !/\.valor-page-heading|\.shopify-policy|^\s*\.rte h[1-6]\s*$/.test(selector)) continue;
      for (const [, value] of body.matchAll(/font-size:\s*([^;}]+)/g)) {
        if (/var\(--valor-[\w-]+-size(?:-mobile)?,/.test(value)) continue;
        exceptions.push([file, selector.trim(), value.trim()]);
      }
    }
  }
  assert.deepEqual(
    exceptions.sort(),
    [
      ["assets/contact-form.css", ".valor-form__label,\n.valor-password__form-label", "0.875em"],
      ["assets/contact-form.css", ".valor-form__field-error", "0.8125em"],
      ["assets/contact-form.css", ".valor-form__message", "var(--message-size, 0.875em)"],
      ["assets/contact-form.css", ".valor-password__error", "0.875em"],
      ["assets/contact-form.css", ".valor-article__comment-moderation", "0.875em"],
      ["assets/collection.css", ".valor-collection__filter-count", "max(0.5rem, calc(12em / 14))"],
      ["assets/collection.css", ".valor-facets__price-label", "max(0.5rem, calc(12em / 14))"],
      ["assets/collection.css", ".valor-facets__price-input", "inherit"],
      ["assets/facets-bar.css", ".valor-facets__price-label", "max(0.5rem, calc(12em / 15))"],
      ["assets/facets-bar.css", ".valor-facets__price-currency", "max(0.5rem, calc(14em / 15))"],
      ["assets/lookbook.css", ".valor-lookbook__card-note", "0.8125rem"], // Editor only.
      ["sections/header.liquid", ".valor-cart-count", "0.6875rem"],
      ["sections/header.liquid", ".valor-search-modal__input", "1.125rem"],
      ["snippets/locale-picker.liquid", ".valor-localization__currency", "calc(13em / 14)"],
      ["sections/footer.liquid", ".valor-footer__newsletter-message", "max(0.5rem, calc(13em / 15))"],
      ["sections/newsletter.liquid", ".valor-newsletter__message", "max(0.5rem, calc(13em / 15))"],
      ...["clamp(1.75rem, 3.5vw, 2.25rem)", "clamp(1.5rem, 3vw, 1.875rem)", "clamp(1.25rem, 2.5vw, 1.5rem)",
        "1.125rem", "1rem", "0.9375rem"].map((size, i) => [
        "assets/critical.css", ".rte h" + (i + 1), "var(--prose-h" + (i + 1) + ", " + size + ")",
      ]),
      ["sections/image-with-text.liquid", ".valor-iwt__button-wrap .valor-button", "inherit"],
    ].sort(),
  );
});

test("cart type is bound to the row or follows its field and icons", () => {
  const critical = read("assets/critical.css");
  const summary = stylesheetOf("snippets/cart-summary-sizes.liquid");
  const list = stylesheetOf("snippets/cart-items.liquid");
  const styles = [
    list,
    critical.slice(critical.indexOf(".valor-disclosures--cart {"), critical.indexOf(".valor-action-arrow {")),
    summary.slice(summary.indexOf(".valor-cart-item__error,"), summary.indexOf(".valor-cart-discount__icon {")),
  ].join("\n");
  const fixed = [];
  for (const [, value] of styles.matchAll(/\bfont(?:-size)?:\s*([^;}]+)/g)) {
    if (value === "inherit" || /var\(--valor-cart-[\w-]+-size(?:-mobile)?,/.test(value)) continue;
    const role = value.match(/^var\((--row-[\w-]+)\)$/)?.[1];
    if (role && ["-mobile", ""].every((suffix) =>
      list.includes(role + ": var(--valor-cart-" + role.slice(6) + "-size" + suffix + ","))) continue;
    fixed.push(value);
  }
  assert.deepEqual(fixed, ["var(--row-sign, 1em)", "calc(16em / 14)"]);
});

test("product typography has only the documented ratios, editor hints and platform controls", () => {
  const critical = read("assets/critical.css");
  const files = {
    disclosures: critical.slice(critical.indexOf(".valor-disclosures {"), critical.indexOf(".valor-disclosures--cart {")),
    compare: critical.match(/\.valor-price-compare-label\s*\{[^}]*}/)[0],
    pickup: read("assets/pickup-availability.css"),
    ...Object.fromEntries(["product-info", "product-card", "product-media-gallery", "lightbox", "recipient-form"]
      .map((name) => [name, read("assets/" + name + ".css")])),
    ...Object.fromEntries([...productSections, "related-products", "recently-viewed-products"]
      .map((name) => [name, stylesheetOf("sections/" + name + ".liquid")])),
  };
  const fixed = [];
  for (const [file, source] of Object.entries(files)) {
    const css = source.replace(/\/\*[\s\S]*?\*\//g, "");
    for (const [, selector, body] of css.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
      for (const [, prop, value] of body.matchAll(/\b(font-size|font):\s*([^;}]+)/g)) {
        if (prop === "font" && value === "inherit") continue;
        if (/var\(--valor-[\w-]+-size(?:-mobile)?,/.test(value)) continue;
        fixed.push([file, selector.trim().replace(/\s+/g, " "), value.trim()]);
      }
    }
  }
  assert.deepEqual(fixed.sort(), [
    ["compare", ".valor-price-compare-label", "0.875em"],
    ["disclosures", ".valor-disclosures__panel", "0.875rem"],
    ["disclosures", ".valor-disclosures__text :is(p, ul, ol, li, h1, h2, h3, h4, h5, h6), " +
      ".valor-disclosures .rte.valor-disclosures__text :is(h1, h2, h3, h4, h5, h6)", "inherit"],
    ["product-info", ".valor-mp__quantity-btn", "1.2em"],
    ["product-info", ".valor-mp__quantity-input", "inherit"],
    ["product-info", ".valor-mp__add", "var(--product-add-size)"],
    ["product-info", ".valor-mp__add[data-sold-out]", "var(--product-sold-out-size)"],
    ["product-info", ".valor-mp__add-error", "max(0.5rem, calc(var(--product-add-size) * 14 / 15))"],
    ["product-info", ".valor-mp__rating-stars", "min(calc(16em / 13), 16cqi)"],
    ["main-product", ".valor-mp__sticky-atc-button", "var(--sticky-action-size)"],
    ["main-product", ".valor-mp__sticky-atc-error", "max(0.5rem, calc(var(--sticky-action-size) * 14 / 15))"],
    ["recipient-form", ".valor-recipient-form__hint", "max(0.5rem, 0.8em)"],
    ["recipient-form", ".valor-recipient-form__errors", "calc(16em / 15)"],
    ["recipient-form", ".valor-recipient-form__field-error", "max(0.5rem, calc(13em / 15))"],
    ["product-card", ".valor-card__rating-stars", "min(1em, 18cqi)"],
    ["product-card", ".valor-card__quick-add-button", "1em"],
    ["product-card", ".valor-card__quick-add-error", "max(0.5rem, calc(12em / 13))"],
    // Accelerated checkout owns the rendered controls.
    ["product-info", ":is(.valor-mp__form, .valor-fp__form) .shopify-payment-button__button", "0.9375rem !important"],
    ["product-info", ":is(.valor-mp__form, .valor-fp__form) .shopify-payment-button__more-options", "0.8125rem"],
    // Editor only.
    ["product-info", ".valor-mp__collapsible-empty-heading, .valor-mp__popup-empty-heading", "0.9375rem"],
    ["product-info", ".valor-mp__collapsible-empty-text, .valor-mp__popup-empty-text", "0.8125rem"],
    ["product-info", ".valor-mp__complementary-editor", "0.8125rem"],
    ["related-products", ".valor-related-products__editor-info p", "0.9375rem"],
    ["recently-viewed-products", ".valor-recently-viewed-products__editor-info p", "0.9375rem"],
  ].sort());
});

// Open the branches under test without changing typography. Use the actual
// Liquid a second time for each mutation, including the style bindings.
async function measure(page, html, target) {
  return page.evaluate(
    ({ html, target }) => {
      document.body.innerHTML = html;
      const all = (s) => [...document.querySelectorAll(s)];
      all("details").forEach((e) => (e.open = true));
      all("[data-countdown-expired],.valor-lookbook__card-error").forEach((e) => {
        e.hidden = false;
        if (!e.textContent) e.textContent = "No stock";
      });
      all("valor-marquee").forEach((e) => e.setAttribute("data-moving", ""));
      all("[data-locale-filter], .valor-back-to-top, #MobileDrawer").forEach((e) => (e.hidden = false));
      all(".valor-header__submenu, .valor-header__mega").forEach((e) => (e.style.display = "block"));
      all(".valor-footer__block--foldable,.valor-announcement-bar__item").forEach((e) =>
        e.classList.add("is-active", "valor-announcement-bar__item--active"),
      );
      all("#MobileDrawer").forEach((e) => e.setAttribute("data-open", ""));
      all(".valor-back-to-top").forEach((e) => e.classList.add("is-visible"));
      const visible = (e) => e.getClientRects().length && getComputedStyle(e).visibility === "visible";
      const size = (e) => parseFloat(getComputedStyle(e).fontSize);
      const targets = all(target).filter(visible);
      const unrelated = all("body *")
        .filter(
          (e) =>
            visible(e) &&
            !e.closest(target) &&
            (!e.closest(".visually-hidden,.valor-back-to-top__action,[aria-hidden=true]") ||
              e.closest(".valor-marquee__track,[data-slide],[data-countdown-values]")) &&
            !(target.includes("newsletter-input") && e.matches(".valor-footer__newsletter-message")) &&
            !(target.includes("newsletter__input") && e.matches(".valor-newsletter__message")) &&
            (e.matches("input") || [...e.childNodes].some((n) => n.nodeType === 3 && n.textContent.trim())),
        )
        .map((e) => [e.className.baseVal || e.className, e.textContent.trim().slice(0, 20), size(e)]);
      return { sizes: targets.map(size), unrelated };
    },
    { html, target },
  );
}
for (const name of ["collection", "collections", "page", "404"]) {
  test(name + ": copy ranges change only their own text, with matching fallbacks and a second section", async (t) => {
    const style = name === "collection" ? read("assets/collection.css") + read("assets/facets-bar.css") :
      (name === "collections" ? "" : read("assets/page-layout.css")) + stylesheetOf("sections/" + name + ".liquid");
    const page = await open(t, 1440, "", style);
    const collection = { title: "Winter", description: "<p>Warm layers</p>", products: [], products_count: 0,
      url: "/winter", filters: [{ type: "list", active_values: [{ label: "Blue" }], values: [] }] };
    const instance = (id, local, empty) => {
      const settings = { ...defaults(owners[name]), ...local };
      if (name === "page" || name === "404")
        return markup(name, { id, settings }, { page: { title: "Winter", content: collection.description } });
      if (name === "collections") settings.text = collection.description;
      return markup(name, { id, settings }, { collection, collections: empty ? [] : [{ ...collection, all_products_count: 3 }] });
    };
    const control = instance("other", { heading_px: 25, text_px_mobile: 22 });
    for (const { id, value, target, role } of ranges(name)) {
      if (role === "pagination" || role in filterRoles) continue; // Exercised with real page parts and filter forms.
      const render = (local) => instance("subject", local, role === "empty_text") + control;
      const base = render({});
      const selector = "#shopify-section-subject " + target;
      for (const width of [390, 1440]) {
        await page.setViewportSize({ width, height: 900 });
        const before = await measure(page, base, selector);
        const after = await measure(page, render({ [id]: 37 }), selector);
        const active = id.endsWith("_mobile") === (width < 750);
        if (active) {
          assert.deepEqual(before.sizes, [value], id);
          assert.deepEqual(await measure(page, render({ [id]: null }), selector), before, id + " fallback");
        }
        assert.deepEqual(after.sizes, active ? [37] : before.sizes, id);
        assert.deepEqual(after.unrelated, before.unrelated, id + " leaked");
      }
    }
  });
}

for (const name of [...sections, ...themeBlocks, "buttons"]) {
  const cases = Object.keys(inventory).filter((key) => key.split(".")[0] === name);
  if (!cases.some((k) => ranges(k).length)) continue;
  test(name + ": each range changes visible text at its own breakpoint and nothing unrelated", async (t) => {
    const page = await open(t, 1440);
    const widths =
      name === "shop-the-look" ? [1440, 990, 800, 390] : name === "header" ? [1440, 800, 390] : [1440, 390];
    for (const width of widths) {
      await page.setViewportSize({ width, height: 900 });
      const section = model(name);
      const withControl = [
        "rich-text",
        "image-with-text",
        "newsletter",
        "custom-liquid",
        "icon-columns",
        "testimonials",
        "logo-list",
        "marquee",
        "collapsible-content",
        "promo-grid",
        "image-banner",
        "slideshow",
        "video",
        "lookbook",
        "shop-the-look",
        "countdown-timer",
        ...themeBlocks,
      ].includes(name);
      const render = () => {
        const extra = name === "lookbook" ? { request: { design_mode: true } } : {};
        const html = markup(name, section, extra);
        if (!withControl) return html;
        const other = model(name);
        other.id = "control";
        return '<div id="subject">' + html + "</div>" + markup(name, other, extra);
      };
      const base = render();
      for (const owner of cases) {
        const type = owner.split(".")[1];
        const settings = type ? section.blocks.find((b) => b.type === type).settings : section.settings;
        for (const { id, value, target: selector, role } of ranges(owner)) {
          const target = withControl ? "#subject " + selector : selector;
          const mobile = id.endsWith("_mobile");
          if (name === "header" && owner === name) {
            if (desktopOnly.has(role) && width < 990) continue;
            if (role.startsWith("drawer_") && width >= 990) continue;
          }
          if (name === "shop-the-look" && (width < 990 ? popoverRoles.has(role) : role.startsWith("list_"))) continue;
          if (name === "buttons" && width >= 750) continue;
          const label = owner + "." + id + " at " + width;
          const before = await measure(page, base, target);
          assert.ok(before.sizes.length, label + " needs a visible target");
          settings[id] = 37;
          const after = await measure(page, render(), target);
          settings[id] = value;
          if (mobile === width < 750) {
            assert.ok(
              before.sizes.every((x) => x === value),
              label + " defaults " + before.sizes,
            );
            assert.deepEqual(
              after.sizes,
              before.sizes.map(() => 37),
              label,
            );
            if (withControl) {
              delete settings[id];
              assert.deepEqual(await measure(page, render(), target), before, label + " rem fallback");
              settings[id] = value;
            }
          } else assert.deepEqual(after.sizes, before.sizes, label + " crossed breakpoint");
          assert.deepEqual(after.unrelated, before.unrelated, label + " leaked");
        }
      }
    }
  });
}

test("line controls have consistent ranges, colors and the selected length defaults", () => {
  for (const [owner, lines] of Object.entries({
    "announcement-bar": { bottom: 0 },
    header: { dropdown_view_all: 1, drawer_header: 1, drawer_row: 1, selector: 1 },
    "header.mega_menu": { promo: 1 },
    footer: { top: "full", bottom: "page", fold: 1, selector: 1 },
    "footer-bar": { top: "page", bottom: "page", selector: 1 },
    "collapsible-content": { row: 1 },
  })) {
    const get = (id) => owners[owner].find((s) => s.id === id);
    for (const [key, d] of Object.entries(lines)) {
      const s = get(key + "_line_width");
      assert.ok(s, owner + "." + key);
      assert.deepEqual(
        [s.type, s.min, s.max, s.step, s.unit, s.default],
        ["range", 0, 10, 1, "px", key === "bottom" && owner === "footer-bar" ? 0 : typeof d === "number" ? d : 1],
      );
      assert.equal(get(key + "_line_color").type, "color");
      const length = get(key + "_line_length");
      if (typeof d === "string") {
        assert.deepEqual(
          length.options.map((o) => o.value),
          ["content", "page", "full"],
        );
        assert.equal(length.default, d);
      } else assert.equal(length, undefined);
    }
  }
  const header = model("header").settings;
  assert.equal(header.bottom_line_length, "full");
  assert.deepEqual(
    owners.header.find((s) => s.id === "bottom_line_length").options.map((o) => o.value),
    ["page", "full"],
  );
  assert.equal(owners.header.find((s) => s.id === "border_width").max, 10);
});

test("translated and custom labels, repeated parent title, opt-outs, drawer identity and decorative arrows", async (t) => {
  const h = model("header"),
    f = model("footer"),
    b = model("buttons");
  const extra = {
    translations: {
      "header.view_all": "Kaikki {{ title }}",
      "header.log_in": "Kirjaudu",
      "header.account": "Tili",
      "header.featured_product": "Tuote",
      "header.featured_collection": "Ryhmä",
      "newsletter.button_label": "Tilaa",
      "accessibility.back_to_top_short": "Ylös",
      "accessibility.back_to_top": "Takaisin alkuun",
    },
  };
  const page = await open(t, 390);
  const show = async () =>
    page.evaluate(
      (s) => {
        document.body.innerHTML = s;
      },
      markup("header", h, extra) + markup("footer", f, extra) + markup("buttons", b, extra),
    );
  const content = (sel) =>
    page
      .locator(sel)
      .first()
      .textContent()
      .then((x) => x.trim());
  await show();
  assert.equal(await content(".valor-header__mega-view-all"), "Kaikki Shoes");
  assert.equal(await content(".valor-mobile-drawer__account span:last-child"), "Kirjaudu");
  assert.equal(await content(".valor-header-promo__resource-kicker"), "Tuote");
  assert.equal(await content(".valor-footer__newsletter-button"), "Tilaa");
  assert.equal(await content(".valor-back-to-top__label"), "Ylös");
  assert.equal(await page.locator(".valor-action-arrow").count(), 0);
  h.settings.menu = structuredClone(h.settings.menu);
  h.settings.menu.links[1].title = 'A & "B"';
  Object.assign(h.settings, {
    view_all_text: "See [title] & [title]",
    show_view_all_arrow: true,
    account_text: "A & B",
  });
  Object.assign(h.blocks[0].settings, {
    show_promo_arrow: true,
    product_label_text: "Buy & save",
    show_collection_label: false,
  });
  extra.customer = { id: 1 };
  f.settings.newsletter_button_text = 'Join & "save"';
  b.settings.back_to_top_text = "Go up";
  await show();
  assert.match(await content(".valor-header__submenu-view-all a"), /^See A & "B" & A & "B"/);
  assert.equal(await content(".valor-mobile-drawer__account span:last-child"), "A & B");
  assert.equal(await content(".valor-mobile-drawer__logo-text"), "Store");
  assert.equal(await content(".valor-header-promo__resource-kicker"), "Buy & save");
  assert.equal(await page.locator("[href='#collection'] .valor-header-promo__resource-kicker").count(), 0);
  const drawings = page.locator('svg.valor-action-arrow[aria-hidden="true"]');
  assert.equal(await drawings.count(), 6);
  assert.ok(
    await drawings.evaluateAll((arrows) =>
      arrows.every((e) => getComputedStyle(e).height === getComputedStyle(e).fontSize),
    ),
  );
  assert.equal(await page.getByRole("button", { name: 'Join & "save"', exact: true }).count(), 1);
  await page.evaluate(() => {
    const e = document.querySelector(".valor-back-to-top");
    e.hidden = false;
    e.classList.add("is-visible");
  });
  assert.equal(await page.getByRole("button", { name: /Go up/ }).count(), 1);
  const pill = await page.locator(".valor-back-to-top").boundingBox();
  assert.ok(Math.abs(pill.x + pill.width / 2 - 195) < 1);
  await page.setViewportSize({ width: 750, height: 900 });
  assert.equal(await page.getByRole("button", { name: "Takaisin alkuun", exact: true }).count(), 1);
  Object.assign(h.settings, { show_drawer_account: false, show_menu_view_all: false });
  h.blocks[0].settings.promo_link_label = "";
  await show();
  assert.equal(
    await page
      .locator(
        ".valor-header-promo__link-label,.valor-mobile-drawer__account,.valor-action-arrow,.valor-header__mega-view-all",
      )
      .count(),
    0,
  );
});

test("real divider ink at padded content, page and screen edges, including translucent side paint", async (t) => {
  const page = await open(t, 1440);
  for (const name of ["footer", "footer-bar"]) {
    for (const [length, start] of [
      ["content", 188],
      ["page", 140],
      ["full", 0],
    ]) {
      const section = model(name);
      for (const side of ["top", "bottom"])
        Object.assign(section.settings, {
          [side + "_line_length"]: length,
          [side + "_line_width"]: 6,
          [side + "_line_color"]: "#ff0000",
        });
      await screen(page, 1440, markup(name, section), ".color-scheme-1{--color-background:rgba(0,0,0,.5)}");
      for (const side of ["top", "bottom"]) {
        const line = page.locator(".valor-" + name + "__" + side + "-line");
        const box = await line.boundingBox();
        assert.equal(box?.height, 6, name + " " + side);
        const y = Math.round(box.y + 2);
        assert.equal(await pixel(page, start + 1, y), "rgb(255, 0, 0)", name + " " + side + " " + length);
        assert.equal(await pixel(page, 1438 - start, y), "rgb(255, 0, 0)");
        if (start) assert.notEqual(await pixel(page, start - 1, y), "rgb(255, 0, 0)");
      }
      assert.equal(await pixel(page, 1, 13), await pixel(page, 147, 13));
    }
  }
});

test("positive bar line wins across three hidden bars, zero and margin do not merge", async (t) => {
  const first = model("footer-bar"),
    next = model("footer"),
    middle = model("footer-bar");
  middle.blocks.forEach((b) => (b.settings.visibility = "desktop"));
  first.settings.bottom_line_width = 10;
  next.settings.top_line_width = 6;
  const page = await open(t, 390);
  for (const [thickness, margin, expected] of [
    [10, 0, 0],
    [0, 0, 6],
    [3, 12, 6],
  ]) {
    next.settings.margin_top = margin;
    first.settings.bottom_line_width = thickness;
    await screen(
      page,
      390,
      markup("footer-bar", first) + markup("footer-bar", middle).repeat(3) + markup("footer", next),
    );
    const height = (selector) =>
      page
        .locator(selector)
        .first()
        .evaluate((e) => e.getBoundingClientRect().height);
    assert.equal(await height(".valor-footer-bar__bottom-line"), thickness);
    assert.equal(await height(".valor-footer__top-line"), expected);
  }
});

test("separator becomes a spacer even with double lines, announcement, drawer and picker accept zero", async (t) => {
  const sep = model("separator"),
    a = model("announcement-bar"),
    h = model("header");
  Object.assign(sep.settings, { line_style: "double", line_thickness: 0 });
  a.settings.bottom_line_width = 10;
  Object.assign(h.settings, {
    drawer_row_line_width: 0,
    selector_line_width: 0,
    drawer_header_line_width: 6,
    dropdown_view_all_line_width: 0,
  });
  h.blocks[0].settings.promo_line_width = 0;
  const page = await open(t, 390, markup("separator", sep) + markup("announcement-bar", a) + markup("header", h));
  assert.equal(await page.locator("[role=separator]").count(), 0);
  assert.equal((await page.locator(".valor-separator").boundingBox()).height, 48);
  for (const [selector, expected] of Object.entries({
    ".valor-announcement-bar": 10,
    ".valor-mobile-drawer__header": 6,
    ".valor-mobile-drawer__group": 0,
    ".valor-header__submenu-view-all": 0,
    ".valor-localization--drawer summary": 0,
    ".valor-localization__filter": 0,
    ".valor-localization__list--popular": 0,
  }))
    assert.equal(
      await page
        .locator(selector)
        .first()
        .evaluate((e) => parseFloat(getComputedStyle(e).borderBottomWidth)),
      expected,
      selector,
    );
  assert.equal(
    await page
      .locator(".valor-header-promo__resource")
      .first()
      .evaluate((e) => getComputedStyle(e).borderTopWidth),
    "0px",
  );
});

test("alignment reaches text, folding buttons, lists and utilities in both directions", async (t) => {
  const page = await open(t, 390);
  for (const dir of ["ltr", "rtl"])
    for (const [align, logical] of [
      ["left", "start"],
      ["center", "center"],
      ["right", "end"],
    ]) {
      const f = model("footer"),
        h = model("header"),
        a = model("announcement-bar"),
        bar = model("footer-bar");
      for (const key of [
        "heading",
        "content",
        "newsletter",
        "newsletter_heading",
        "social",
        "social_heading",
        "bottom",
      ])
        f.settings[key + "_alignment"] = align;
      f.settings.mobile_columns = "all";
      bar.settings.phone_alignment = align;
      a.settings.text_alignment = align;
      h.blocks[0].settings.promo_alignment = align;
      await page.evaluate(
        ({ dir, html }) => {
          document.documentElement.dir = dir;
          document.body.innerHTML = html;
        },
        {
          dir,
          html: markup("announcement-bar", a) + markup("header", h) + markup("footer", f) + markup("footer-bar", bar),
        },
      );
      for (const sel of [
        ".valor-announcement-bar__item",
        ".valor-header-promo__copy",
        ".valor-footer__heading-button",
        ".valor-footer__text",
        ".valor-footer__newsletter-side > h3",
        ".valor-footer__copyright",
        ".valor-footer-bar__text",
      ]) {
        assert.equal(
          await page
            .locator(sel)
            .first()
            .evaluate((e) => getComputedStyle(e).textAlign),
          logical,
          dir + " " + sel,
        );
      }
      const justify = await page
        .locator(".valor-footer-bar__links")
        .first()
        .evaluate((e) => getComputedStyle(e).justifyContent);
      assert.equal(justify.replace("flex-", ""), logical);
    }
});

test("8, 40 and 108 px wrap without horizontal clipping, including the phone pill and the desktop menu", async (t) => {
  const page = await open(t, 390);
  for (const width of [390, 1440])
    for (const size of [8, 40, 108]) {
      const body = [...sections, "buttons"]
        .map((name) => {
          const section = model(name);
          const set = (settings, owner) => {
            for (const { id } of ranges(owner)) settings[id] = size;
          };
          set(section.settings, name);
          for (const b of section.blocks) set(b.settings, name + "." + b.type);
          if (name === "footer") section.settings.newsletter_button_text = "SubscribeWithoutSpaces";
          if (name === "buttons") section.settings.back_to_top_text = "Go up";
          return markup(name, section);
        })
        .join("");
      await screen(page, width, body);
      assert.equal(
        await page.locator(".valor-header__logo-text").evaluate((e) => parseFloat(getComputedStyle(e).fontSize)),
        size,
      );
      const bad = await page.evaluate(() => {
        const all = (s) => [...document.querySelectorAll(s)];
        const pill = document.querySelector(".valor-back-to-top");
        pill.hidden = false;
        pill.classList.add("is-visible");
        const drawer = document.querySelector("#MobileDrawer");
        if (innerWidth < 990) {
          drawer.hidden = false;
          drawer.setAttribute("data-open", "");
        }
        all(".valor-mobile-drawer__group").forEach((e) => (e.open = true));
        all(".valor-footer__block--foldable").forEach((e) => e.classList.add("is-active"));
        const problems = [];
        for (const el of all(
          ".valor-header,.valor-header__menu,.valor-footer,.valor-footer-bar,.valor-announcement-bar,.valor-mobile-drawer__inner,.valor-back-to-top,.valor-footer__newsletter-button,.valor-footer__block,.valor-header__logo-text,.valor-footer-bar__item,.valor-localization__select",
        )) {
          if (!el.getClientRects().length || getComputedStyle(el).visibility === "hidden") continue;
          const r = el.getBoundingClientRect();
          if (r.left < -1 || r.right > innerWidth + 1 || el.scrollWidth > el.clientWidth + 1)
            problems.push([el.className, r.left, r.right, el.scrollWidth, el.clientWidth]);
        }
        return problems;
      });
      assert.deepEqual(bad, [], width + " / " + size + ": " + JSON.stringify(bad));
    }
});

test("breakpoints include 750 and 990 and desktop drawer retains the desktop size", async (t) => {
  const h = model("header");
  Object.assign(h.settings, { logo_px: 27, logo_px_mobile: 11, drawer_first_px: 25, drawer_first_px_mobile: 13 });
  const page = await open(t, 749, markup("header", h));
  for (const width of [749, 750, 989, 990]) {
    await page.setViewportSize({ width, height: 900 });
    const size = (sel) =>
      page
        .locator(sel)
        .first()
        .evaluate((e) => parseFloat(getComputedStyle(e).fontSize));
    assert.equal(await size(".valor-header__logo-text"), width < 750 ? 11 : 27);
    assert.equal(await page.locator(".valor-header__menu").isVisible(), width >= 990);
    if (width === 990) h.settings.show_desktop_menu_button = true;
    const sizes = await measure(page, markup("header", h), ".valor-mobile-drawer__summary");
    assert.equal(sizes.sizes[0], width < 750 ? 13 : 25);
  }
  assert.equal(await page.locator(".valor-header__menu-toggle").isVisible(), true);
});

test("normal and solid headers paint identical lengths, transparent banner keeps its own chosen rule", async (t) => {
  const page = await open(t, 1441);
  const a = model("announcement-bar"),
    h = model("header");
  Object.assign(a.settings, { bottom_line_width: 6, bottom_line_color: "#00ff00" });
  for (const length of ["page", "full"])
    for (const state of ["normal", "transparent", "solid"]) {
      Object.assign(h.settings, { border_color: "#ff0000", border_width: 10, bottom_line_length: length });
      const hero =
        state === "normal"
          ? ""
          : '<main id="MainContent"><div class="shopify-section"><div class="valor-transparent-header-trigger" data-transparent-header-behavior="always"></div></div></main>';
      const classes =
        state === "normal"
          ? ""
          : " valor-section-header--transparent-pinned" +
            (state === "solid" ? " valor-section-header--transparent-solid" : "");
      await screen(
        page,
        1441,
        markup("announcement-bar", a) +
          markup("header", h).replace("valor-section-header", "valor-section-header" + classes) +
          hero,
        "*::after,.valor-announcement-bar{transition:none!important}",
      );
      const root = page.locator(".valor-section-header");
      const result = await root.evaluate((e) => {
        const style = getComputedStyle(e, "::after");
        return [parseFloat(style.width), style.height, style.opacity, style.backgroundColor];
      });
      assert.deepEqual(
        result,
        [length === "page" ? 1160 : 1441, "10px", state === "transparent" ? "0" : "1", "rgb(255, 0, 0)"],
        state,
      );
      const color = await page
        .locator(".valor-announcement-bar")
        .evaluate((e) => getComputedStyle(e).borderBottomColor);
      assert.equal(color, state === "solid" ? "rgba(0, 0, 0, 0)" : "rgb(0, 255, 0)");
      if (state !== "transparent") {
        const box = await root.boundingBox();
        assert.equal(
          (await pixel(page, 1, Math.floor(box.y + box.height - 4))) === "rgb(255, 0, 0)",
          length === "full",
        );
      }
    }
});

test("right-aligned lists, social icons and the opened picker stay on screen", async (t) => {
  const page = await open(t, 990);
  for (const dir of ["ltr", "rtl"])
    for (const width of [390, 750, 990, 1440]) {
      const f = model("footer");
      Object.assign(f.settings, {
        bottom_alignment: "right",
        content_alignment: "right",
        social_alignment: "right",
        selector_list_px: 108,
        selector_list_px_mobile: 108,
      });
      await screen(page, width, markup("footer", f));
      const result = await page.evaluate((dir) => {
        document.documentElement.dir = dir;
        const e = document.querySelector(".valor-footer__localization details");
        e.open = true;
        e.scrollIntoView({ block: "end" });
        const panel = e.querySelector(".valor-localization__panel"),
          r = panel.getBoundingClientRect();
        const country = panel.querySelector(".valor-localization__link");
        const align = (sel) => getComputedStyle(document.querySelector(sel)).justifyContent.replace("flex-", "");
        return {
          within: r.left >= 0 && r.right <= innerWidth,
          wrap: country.scrollWidth <= country.clientWidth + 1,
          column: align(".valor-footer__social--column"),
          social: align(".valor-footer__social-group .valor-social-icons"),
          payment: align(".valor-footer__payment"),
          policies: align(".valor-footer__policies"),
        };
      }, dir);
      assert.deepEqual(
        result,
        { within: true, wrap: true, column: "end", social: "end", payment: "end", policies: "end" },
        dir + " " + width + " " + JSON.stringify(result),
      );
    }
});

test("the header leaves usable room for both menu panels with large text", async (t) => {
  const page = await open(t, 990);
  const h = model("header");
  const script = [...read("sections/header.liquid").matchAll(/<script>([\s\S]*?)<\/script>/g)]
    .map((m) => m[1])
    .find((src) => src.includes("function fitHeight"));
  for (const size of [40, 108]) {
    for (const { id } of ranges("header")) h.settings[id] = size;
    await screen(page, 990, markup("header", h));
    await page.evaluate(() => delete window.__valorMenuPanelRoom);
    await page.addScriptTag({ content: script });
    for (const sel of [".valor-header__submenu", ".valor-header__mega-inner"]) {
      const panel = page.locator(sel);
      await panel
        .locator("a")
        .first()
        .evaluate((e) => e.closest("li.valor-header__menu-item").querySelector("a").focus());
      const rect = await panel.boundingBox();
      assert.ok(rect.height >= 100 && rect.y + rect.height <= 901, sel + " " + size + " " + JSON.stringify(rect));
      await panel.locator("a").last().focus();
      const last = await panel.locator("a").last().boundingBox();
      assert.ok(last.y < 900 && last.y + last.height > 0, sel + " reaches final link " + JSON.stringify(last));
    }
  }
});

test("rich text headings and links, inline currency and newsletter feedback follow their own role", async (t) => {
  const h = model("header"),
    f = model("footer"),
    b = model("footer-bar");
  const rich = "<h2>Heading</h2><p><a href='#details'>Details</a></p>";
  h.blocks[0].settings.promo_text = "<h2>Heading</h2><p>Text</p>";
  h.blocks[0].settings.promo_text_px = 28;
  f.blocks[1].settings.subtext = rich;
  Object.assign(f.settings, { text_px: 29, newsletter_field_px: 30, selector_list_px: 42 });
  b.blocks[1].settings.menu_link_px = 8;
  const page = await open(t, 1440, markup("header", h) + markup("footer", f) + markup("footer-bar", b));
  const size = (sel) =>
    page
      .locator(sel)
      .first()
      .evaluate((e) => parseFloat(getComputedStyle(e).fontSize));
  for (const [sel, value] of [
    [".valor-header-promo__text h2", 28],
    [".valor-footer__text h2", 29],
    [".valor-footer__text a", 29],
    [".valor-footer__newsletter-message", 26],
    [".valor-footer .valor-localization__currency", 39],
    [".valor-footer-bar__menu li", 8],
  ])
    assert.equal(await size(sel), value, sel);
});

test("bar edge cases include the full bar, widest page, exact zero and cleared colors", async (t) => {
  const page = await open(t, 1441);
  for (const [width, pageWidth, length, start] of [
    ["full", "1200px", "content", 20],
    ["full", "1200px", "page", 140.5],
    ["page", "100%", "content", 68],
    ["page", "100%", "page", 20],
    ["page", "100%", "full", 0],
  ]) {
    const bar = model("footer-bar");
    Object.assign(bar.settings, {
      width,
      top_line_length: length,
      top_line_color: "rgba(0, 0, 0, 0)",
      bottom_line_width: 0,
    });
    await screen(
      page,
      1441,
      markup("footer-bar", bar),
      ":root {--page-width:" + pageWidth + "}.color-scheme-1{--valor-border-default:rgb(17, 47, 59)}",
    );
    const result = await page.locator(".valor-footer-bar__top-line").evaluate((e) => {
      const s = getComputedStyle(e, "::before");
      return [parseFloat(s.width), s.backgroundColor, e.offsetHeight, e.parentNode.lastElementChild.offsetHeight];
    });
    assert.deepEqual(result, [1441 - start * 2, "rgb(17, 47, 59)", 1, 0]);
  }
});

test("an isolated language selector at the right edge opens inward", async (t) => {
  const f = model("footer");
  Object.assign(f.settings, { bottom_alignment: "right", enable_country_selector: false, selector_list_px: 108 });
  const page = await open(t, 750, markup("footer", f));
  const picker = page.locator(".valor-footer .valor-localization");
  await picker.locator("summary").click();
  const box = await picker.locator(".valor-localization__panel").boundingBox();
  assert.ok(box.x >= 0 && box.x + box.width <= 750, JSON.stringify(box));
});

test("promo alignment moves the resource image with its copy, and a disabled selector cannot rearrange the row", async (t) => {
  const h = model("header");
  Object.assign(h.settings, { enable_country_selector: false, enable_language_selector: false, selector_px: 108 });
  const page = await open(t, 1440);
  const positions = [];
  for (const a of ["left", "center", "right"]) {
    h.blocks[0].settings.promo_alignment = a;
    await screen(page, 1440, markup("header", h));
    const result = await page.evaluate(() => {
      const mega = document.querySelector(".valor-header__mega");
      mega.style.display = "block";
      const item = mega.querySelector("[data-resource=product]");
      const image = document.createElement("span");
      image.className = "valor-header-promo__resource-image";
      item.prepend(image);
      return [
        image.getBoundingClientRect().x,
        document.querySelector("header").classList.contains("valor-header--large-type"),
      ];
    });
    positions.push(result[0]);
    assert.equal(result[1], false);
  }
  assert.ok(positions[0] < positions[1] && positions[1] < positions[2], positions.join(", "));
});

test("in a bottom-only footer with no padding, adjacent positive rules paint once", async (t) => {
  const f = model("footer"),
    b = model("footer-bar");
  f.blocks = [];
  Object.assign(f.settings, {
    show_social: false,
    newsletter_enable: false,
    enable_follow_on_shop: false,
    padding_top: 0,
    bottom_line_width: 7,
  });
  const page = await open(t, 1440);
  for (const [previous, top, total] of [
    [0, 0, 7],
    [0, 2, 2],
    [4, 2, 4],
    [4, 0, 4],
  ]) {
    b.settings.bottom_line_width = previous;
    f.settings.top_line_width = top;
    await screen(page, 1440, markup("footer-bar", b) + markup("footer", f));
    const actual = await page
      .locator(".valor-footer-bar__bottom-line,.valor-footer .valor-divider")
      .evaluateAll((els) => els.reduce((n, el) => n + el.offsetHeight, 0));
    assert.equal(actual, total, "bar " + previous + " footer top " + top);
  }
});

test("ordinary menus give way to a single row of header controls", async (t) => {
  const page = await open(t, 990);
  for (const position of ["left", "center"]) {
    for (const count of [6, 8]) {
      const header = ordinaryHeader(count, position);
      for (const [size, selector] of [
        [16, 14],
        [18, 14],
        [22, 14],
        [24, 14],
        [24, 24],
      ]) {
        header.settings.menu_link_px = size;
        header.settings.selector_px = selector;
        await screen(page, 990, markup("header", header));
        for (const width of [990, 1100, 1280, 1440]) {
          await page.setViewportSize({ width, height: 900 });
          const result = await page.locator(".valor-header").evaluate((h) => {
            const boxes = (selector) => [...h.querySelectorAll(selector)].map((e) => e.getBoundingClientRect());
            const controls = boxes(
              ".valor-header__localization summary, .valor-header__icons > :is(.valor-header__search-toggle, shopify-account, .valor-header__cart)",
            );
            const links = boxes(".valor-header__menu-link");
            const all = [...controls, ...links, ...boxes(".valor-header__logo-text")];
            const row = controls.map((r) => r.y + r.height / 2);
            const bounds = h.getBoundingClientRect();
            return {
              rows: new Set(links.map((r) => r.top)).size,
              controls: controls.length,
              links: links.length,
              oneRow: Math.max(...row) - Math.min(...row) < 1,
              inside: all.every((r) => r.width > 0 && r.left >= bounds.left - 1 && r.right <= bounds.right + 1),
              overlap: all.some((a, i) =>
                all
                  .slice(i + 1)
                  .some((b) => a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom),
              ),
            };
          });
          const message = [position, count, size, selector, width].join(" ");
          const { rows, ...layout } = result;
          assert.deepEqual(layout, { controls: 5, links: count, oneRow: true, inside: true, overlap: false }, message);
          if (width === 990 && count === 8) assert.ok(rows > 1, message);
        }
      }
    }
  }
});

test("logo, cart and menu alignment survive the two-row threshold in both directions", async (t) => {
  const page = await open(t, 990);
  for (const position of ["center", "left"]) {
    for (const sizes of [
      { menu_link_px: 16 },
      { menu_link_px: 24 },
      { menu_link_px: 25 },
      { menu_link_px: 40 },
      { logo_px: 41 },
      { selector_px: 25 },
    ]) {
      const h = ordinaryHeader(6, position);
      Object.assign(h.settings, sizes);
      const large = ![16, 24].includes(sizes.menu_link_px);
      for (const width of [990, 1440]) {
        await screen(page, width, markup("header", h));
        for (const dir of ["ltr", "rtl"]) {
          const result = await page.locator(".valor-header").evaluate(
            (header, { dir, position }) => {
              document.documentElement.dir = dir;
              const rect = (sel) => header.querySelector(sel).getBoundingClientRect();
              const logo = rect(".valor-header__logo-text");
              const cart = rect(".valor-header__cart");
              const icons = rect(".valor-header__icons");
              const row = header.getBoundingClientRect();
              const style = getComputedStyle(header);
              const start =
                dir === "ltr" ? row.left + parseFloat(style.paddingLeft) : row.right - parseFloat(style.paddingRight);
              const end = row.left + row.right - start;
              const offset = (left, right) =>
                position === "center"
                  ? (left + right - row.left - row.right) / 2
                  : (dir === "ltr" ? left : right) - start;
              const lines = new Map();
              for (const link of header.querySelectorAll(".valor-header__menu-link")) {
                const r = link.getBoundingClientRect();
                const line = lines.get(r.top) || r;
                lines.set(r.top, { left: Math.min(line.left, r.left), right: Math.max(line.right, r.right) });
              }
              return {
                logo: offset(logo.left, logo.right),
                cart: (dir === "ltr" ? cart.right : cart.left) - end,
                beside: Math.abs(cart.top + cart.height / 2 - logo.top - logo.height / 2) < 1,
                below: rect(".valor-header__menu").top >= Math.max(logo.bottom, icons.bottom),
                lines: [...lines.values()].map((line) => offset(line.left, line.right)),
              };
            },
            { dir, position },
          );
          const msg = JSON.stringify({ width, dir, position, sizes, result });
          assert.ok(Math.abs(result.logo) < 1 && result.beside, msg);
          assert.equal(result.below, large, msg);
          if (large) assert.ok(Math.abs(result.cart) < 1 && result.lines.every((x) => Math.abs(x) < 1), msg);
        }
      }
    }
  }
});

test("all nine footer image and content alignment pairs are independent", async (t) => {
  const page = await open(t, 1440);
  const choices = ["left", "center", "right"];
  const f = model("footer");
  for (const content of choices) {
    f.settings.content_alignment = content;
    for (const alignment of choices) {
      f.blocks = [
        {
          type: "image",
          id: "image",
          settings: {
            image: "data:image/svg+xml,%3Csvg%20xmlns='http://www.w3.org/2000/svg'%20width='100'%20height='60'/%3E",
            image_width: 100,
            alignment,
          },
        },
      ];
      await screen(page, 1440, markup("footer", f));
      for (const dir of ["ltr", "rtl"]) {
        const offset = await page.locator(".valor-footer__image").evaluate((box, dir) => {
          document.documentElement.dir = dir;
          const outer = box.getBoundingClientRect();
          const image = box.querySelector(".valor-footer__image-wrapper").getBoundingClientRect();
          if (!image.width || outer.width <= image.width) throw new Error("No alignment space");
          const gap = dir === "ltr" ? image.left - outer.left : outer.right - image.right;
          return gap / (outer.width - image.width);
        }, dir);
        assert.ok(
          Math.abs(offset - choices.indexOf(alignment) / 2) < 0.01,
          [dir, content, alignment, offset].join(" "),
        );
      }
    }
  }
});

test("bar items and footer menu rows keep their default heights and shrink at 8 px", async (t) => {
  const page = await open(t, 390);
  for (const width of [390, 1440]) {
    for (const small of [false, true]) {
      const bar = model("footer-bar");
      const footer = model("footer");
      if (small) {
        for (const { settings } of [...bar.blocks, footer]) {
          for (const id of Object.keys(settings)) if (/_px(_mobile)?$/.test(id)) settings[id] = 8;
        }
      }
      // Measure one line per item, including the menu.
      bar.blocks.find((b) => b.type === "menu").settings.menu = { links: [{ title: "Link", url: "#link" }] };
      await screen(page, width, markup("footer-bar", bar) + markup("footer", footer));
      const heights = await page.evaluate(() => {
        const height = (sel) => document.querySelector(sel).getBoundingClientRect().height;
        const names = ["text", "menu", "policies", "logo", "legal_guarantee", "country", "language"];
        return [...names.map((name) => height(".valor-footer-bar__item--" + name)), height(".valor-footer__menu li")];
      });
      const expected = small
        ? [12, 12, 12, width === 390 ? 10.25 : 9.6, 12, 17.6, 17.6, 12.8]
        : [19.5, 19.5, 19.5, width === 390 ? 20.5 : 21.6, 19.5, 23.6, 23.6, 24];
      assert.ok(
        heights.every((v, i) => Math.abs(v - expected[i]) < 0.1),
        JSON.stringify({ width, small, heights, expected }),
      );
    }
  }
});

test("end-aligned folding headings leave a scalable gap before the plus", async (t) => {
  const f = model("footer");
  const page = await open(t, 390);
  for (const size of [15, 40]) {
    Object.assign(f.settings, { heading_alignment: "right", heading_px_mobile: size });
    await screen(page, 390, markup("footer", f));
    const gap = await page
      .locator(".valor-footer__heading-button")
      .first()
      .evaluate((button) => {
        const [text, icon] = button.children;
        return icon.getBoundingClientRect().left - text.getBoundingClientRect().right;
      });
    assert.ok(gap >= size * 0.4 && gap <= size, "gap " + gap + " at " + size);
  }
});

test("a phone selector keeps its chevron beside the wrapped country", async (t) => {
  const bar = model("footer-bar");
  const f = model("footer");
  const h = model("header");
  Object.assign(bar.blocks.find((b) => b.type === "country").settings, {
    selector_px_mobile: 40,
    label: "",
    show_arrow: true,
  });
  f.settings.selector_px_mobile = h.settings.drawer_selector_px_mobile = 40;
  const page = await open(t, 390, markup("header", h) + markup("footer", f) + markup("footer-bar", bar));
  await page.locator("#MobileDrawer").evaluate((drawer) => {
    drawer.hidden = false;
    drawer.setAttribute("data-open", "");
  });
  for (const root of [".valor-footer-bar__item--country", ".valor-footer", ".valor-mobile-drawer"]) {
    const result = await page
      .locator(root + " .valor-localization__select")
      .first()
      .evaluate((summary) => {
        const arrow = summary.querySelector(".valor-localization__chevron");
        const icon = arrow.getBoundingClientRect();
        const text = arrow.previousElementSibling.getBoundingClientRect();
        return {
          beside: icon.left >= text.right && Math.abs(icon.y + icon.height / 2 - text.y - text.height / 2) < 1,
          wrapped: text.height > 49,
          fits: summary.scrollWidth <= summary.clientWidth + 1,
        };
      });
    assert.deepEqual(result, { beside: true, wrapped: true, fits: true }, root);
  }
});

test("signup button gains vertical breathing room above the default size", async (t) => {
  const page = await open(t, 1440);
  for (const size of [15, 40, 108]) {
    const f = model("footer");
    f.settings.newsletter_button_px = size;
    const html = markup("footer", f, { translations: { "newsletter.button_label": "Go" } });
    await screen(page, 1440, html);
    const data = await page.locator(".valor-footer__newsletter-button").evaluate((button) => {
      const style = getComputedStyle(button);
      return [parseFloat(style.paddingTop), parseFloat(style.paddingBottom), button.getBoundingClientRect().height];
    });
    const [above, below, height] = data;
    assert.equal(above, below);
    if (size === 15) assert.ok(Math.abs(height - 44) < 1 && above === 0, String(data));
    else assert.ok(above >= size * 0.2 && height >= size * 1.6, String(data));
  }
});

test("the filter stays in view while only the country list scrolls in short windows", async (t) => {
  const page = await open(t, 1440);
  for (const width of [1440, 390]) {
    const name = width === 390 ? "footer" : "header";
    await screen(page, width, markup(name));
    await page.setViewportSize({ width, height: 600 });
    const result = await page
      .locator(".valor-localization__panel--country")
      .first()
      .evaluate((panel) => {
        panel.parentElement.open = true;
        const filter = panel.querySelector("[data-locale-filter]");
        filter.hidden = false;
        const list = panel.querySelector(".valor-localization__list-wrapper");
        const start = filter.getBoundingClientRect().top;
        list.scrollTop = list.scrollHeight;
        panel.scrollTop = panel.scrollHeight;
        const last = [...list.querySelectorAll("li")].at(-1);
        const rect = panel.getBoundingClientRect();
        return {
          oneScroll: list.scrollTop > 0 && panel.scrollHeight <= panel.clientHeight + 1,
          visible: start === filter.getBoundingClientRect().top && start >= 0 && rect.bottom <= innerHeight,
          within: rect.height <= innerHeight * (innerWidth < 750 ? 0.7 : 0.65) + 1,
          reachable: last.getBoundingClientRect().bottom <= rect.bottom,
        };
      });
    assert.deepEqual(result, { oneScroll: true, visible: true, within: true, reachable: true }, String(width));
  }
});

test("placement, phone alignment and account controls have the right headings", () => {
  const before = (settings, id) => settings[settings.findIndex((s) => s.id === id) - 1];
  const bar = schemas["footer-bar"];
  assert.equal(before(bar.settings, "phone_alignment").id, "width");
  for (const block of bar.blocks) {
    const title = before(block.settings, "position");
    assert.equal(title.type, "header", block.type);
    assert.equal(schemaLabel(title.content), "Placement", block.type);
  }
  const logo = bar.blocks.find((block) => block.type === "logo");
  assert.equal(
    before(logo.settings, "logo_px").visible_if,
    "{{ block.settings.image == blank and settings.logo == blank }}",
  );
  const account = before(schemas.header.settings, "customer_account_menu");
  assert.equal(account.type, "header");
  assert.equal(schemaLabel(account.content), "Account");
});

test("forced colors use CanvasText for dividers and both solid header states", async (t) => {
  const page = await open(t, 1440);
  if (engine.name() === "chromium") await page.emulateMedia({ forcedColors: "active" });
  const h = model("header");
  const bar = model("footer-bar");
  Object.assign(h.settings, { border_width: 5, border_color: "#ff0000" });
  Object.assign(bar.settings, { top_line_width: 3, top_line_color: "#ff0000" });
  for (const state of ["ordinary", "pinned", "transparent"]) {
    const hero =
      '<main id="MainContent"><div class="shopify-section"><div class="valor-transparent-header-trigger"></div></div></main>';
    const classes =
      "valor-section-header valor-section-header--transparent-pinned" +
      (state === "pinned" ? " valor-section-header--transparent-solid" : "");
    const header = markup("header", h);
    const body = state === "ordinary" ? header : header.replace("valor-section-header", classes) + hero;
    await screen(page, 1440, body + markup("footer-bar", bar), "*::after { transition: none !important }");
    const result = await page.evaluate((chromium) => {
      // WebKit cannot emulate Windows contrast themes. Exercise the same CSS branch there.
      if (!chromium) {
        for (const style of document.querySelectorAll("style")) {
          style.textContent = style.textContent.replaceAll("(forced-colors: active)", "(min-width: 0px)");
        }
      }
      document.body.style.color = "CanvasText";
      const ink = getComputedStyle(document.body).color;
      const paint = (selector, pseudo) => {
        const rule = getComputedStyle(document.querySelector(selector), pseudo);
        return [rule.backgroundColor === ink, rule.height, rule.opacity];
      };
      return {
        active: !chromium || matchMedia("(forced-colors: active)").matches,
        header: paint(".valor-section-header", "::after"),
        divider: paint(".valor-divider", "::before"),
      };
    }, engine.name() === "chromium");
    assert.deepEqual(
      result,
      {
        active: true,
        header: [true, "5px", state === "transparent" ? "0" : "1"],
        divider: [true, "3px", "1"],
      },
      state,
    );
  }
});

test("large header pickers wrap as units before splitting words", async (t) => {
  const page = await open(t, 1440);
  for (const [width, size, column] of [
    [1440, 40, "75rem"],
    [1440, 25, "75rem"],
    [990, 40, "75rem"],
    [1440, 25, "100%"],
    [990, 108, "75rem"],
  ]) {
    const header = ordinaryHeader(6, "center");
    header.settings.selector_px = size;
    await screen(page, width, markup("header", header), ":root { --page-width: " + column + " }");
    const result = await page.locator(".valor-header__localization").evaluate((group) => {
      const [country, language] = group.querySelectorAll("summary");
      const naturalWidth = (summary) => {
        const probe = summary.cloneNode(true);
        probe.style.cssText = "position:absolute; width:max-content; max-width:none";
        summary.after(probe);
        const width = probe.getBoundingClientRect().width;
        probe.remove();
        return width;
      };
      const lines = (node) => {
        const range = document.createRange();
        range.selectNodeContents(node);
        return new Set([...range.getClientRects()].map((rect) => rect.top)).size;
      };
      const available = group.getBoundingClientRect().width;
      const gap = parseFloat(getComputedStyle(group).columnGap);
      const first = naturalWidth(country);
      const second = naturalWidth(language);
      const a = country.getBoundingClientRect();
      const b = language.getBoundingClientRect();
      const row = group.closest(".valor-header");
      const logo = row.querySelector(".valor-header__logo-text").getBoundingClientRect();
      const cart = row.querySelector(".valor-header__cart").getBoundingClientRect();
      const bounds = row.getBoundingClientRect();
      return {
        available,
        first,
        second,
        gap,
        stacked: b.top >= a.bottom,
        countryWidth: a.width,
        languageWidth: b.width,
        languageLines: lines(language.firstElementChild),
        fits: [country, language].every((el) => el.scrollWidth <= el.clientWidth + 1),
        logoOffset: (logo.left + logo.right - bounds.left - bounds.right) / 2,
        endGap: bounds.right - parseFloat(getComputedStyle(row).paddingRight) - cart.right,
        cartOffset: (cart.top + cart.bottom - logo.top - logo.bottom) / 2,
      };
    });
    const msg = JSON.stringify({ width, size, column, result });
    assert.ok(result.fits, msg);
    assert.equal(result.available >= result.second, size < 108, msg);
    assert.equal(result.languageLines === 1, result.available >= result.second, msg);
    assert.equal(result.stacked, result.first + result.second + result.gap > result.available, msg);
    assert.ok(Math.abs(result.languageWidth - Math.min(result.available, result.second)) < 1, msg);
    assert.ok(Math.abs(result.countryWidth - Math.min(result.available, result.first)) < 1, msg);
    assert.ok(Math.abs(result.logoOffset) < 1 && Math.abs(result.cartOffset) < 1 && Math.abs(result.endGap) < 1, msg);
  }
});

test("footer and drawer rows follow 8 px text and retain their default heights", async (t) => {
  const page = await open(t, 390);
  for (const width of [390, 800, 1440]) {
    for (const small of [false, true]) {
      const f = model("footer");
      const h = model("header");
      if (small) {
        f.settings.selector_px_mobile = f.settings.selector_px = 8;
        h.settings.drawer_selector_px_mobile = h.settings.drawer_selector_px = 8;
      }
      await screen(page, width, markup("header", h) + markup("footer", f));
      const heights = await page.evaluate(() => {
        const drawer = document.querySelector("#MobileDrawer");
        drawer.hidden = false;
        drawer.setAttribute("data-open", "");
        const height = (el) => el.getBoundingClientRect().height;
        return {
          footer: height(document.querySelector(".valor-footer__localization")),
          drawer: [...drawer.querySelectorAll(".valor-localization")].map(height),
        };
      });
      const msg = JSON.stringify({ width, small, heights });
      if (width < 990) {
        assert.equal(heights.drawer.length, 2, msg);
        for (const row of heights.drawer) assert.ok(Math.abs(row - (small ? 38.6 : 48.2)) < 0.1, msg);
      }
      const defaultHeight = engine.name() === "webkit" ? 24.9 : 24.8;
      assert.ok(Math.abs(heights.footer - (small ? 17.6 : defaultHeight)) < 0.05, msg);
    }
  }
});

test("header controls use the scheme until a first picture is known and follow the menu when pinned", async (t) => {
  const page = await newPage(t, { reducedMotion: "no-preference" });
  await screen(
    page,
    1440,
    '<script>document.documentElement.className="valor-page-index"</script>' + markup("header", model("header")),
  );
  await page.keyboard.press("Tab");
  const states = await page.evaluate(async () => {
    const paint = () => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
    const root = document.documentElement,
      bar = document.querySelector(".valor-section-header");
    const color = (e) => getComputedStyle(e).color;
    const items = [...bar.querySelectorAll(".valor-header__localization summary")];
    const sample = () => {
      const reference = color(bar.querySelector(".valor-header__menu-link"));
      return {
        reference,
        button: color(bar.querySelector(".valor-header__search-toggle")),
        icon: color(bar.querySelector(".valor-header__cart svg")),
        controls: items.map((e) => {
          e.focus();
          const c = getComputedStyle(e);
          e.parentNode.open = true;
          const list = e.nextElementSibling;
          const scheme = color(list);
          const link = color(list.querySelector(".valor-localization__link"));
          e.parentNode.open = false;
          return {
            closed: [e, ...e.querySelectorAll("span,svg")].every((x) => color(x) === reference),
            ring: c.outlineStyle === "solid" && c.outlineColor === reference,
            scheme,
            link,
          };
        }),
      };
    };
    const first = sample();
    document.body.insertAdjacentHTML(
      "beforeend",
      '<main id="MainContent"><div class="shopify-section"></div><div class="shopify-section"><div class="valor-transparent-header-trigger"></div></div></main>',
    );
    const plain = sample();
    document.querySelector("#MainContent").firstElementChild.remove();
    const picture = sample();
    bar.classList.add("valor-section-header--transparent-pinned");
    root.classList.add("valor-transparent-header-ready");
    const top = sample();
    bar.classList.add("valor-section-header--transparent-solid");
    void bar.offsetWidth;
    for (const a of document.getAnimations())
      if (a instanceof CSSTransition) {
        a.pause();
        a.currentTime = a.effect.getTiming().duration / 2;
      }
    await paint();
    const mid = sample();
    for (const a of document.getAnimations()) if (a instanceof CSSTransition) a.play();
    const deadline = performance.now() + 2000;
    while (
      color(bar.querySelector(".valor-header__menu-link")) !== first.controls[0].scheme &&
      performance.now() < deadline
    )
      await paint();
    return [first, plain, picture, top, mid, sample()];
  });
  const [first, plain, picture, top, mid, solid] = states;
  const scheme = first.controls[0].scheme;
  assert.notEqual(scheme, "rgb(255, 255, 255)");
  for (const state of [first, plain, solid]) assert.equal(state.reference, scheme);
  for (const state of [picture, top]) assert.equal(state.reference, "rgb(255, 255, 255)");
  assert.ok(![top.reference, solid.reference].includes(mid.reference), JSON.stringify(states));
  for (const state of states) {
    assert.equal(state.button, state.reference);
    assert.equal(state.icon, state.reference);
    assert.equal(state.controls.length, 2);
    for (const item of state.controls) {
      assert.ok(item.closed && item.ring, JSON.stringify(state));
      assert.equal(item.scheme, scheme);
      assert.equal(item.link, item.scheme);
    }
  }
});
