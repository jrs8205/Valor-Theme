const { test } = require("node:test");
const assert = require("node:assert/strict");
const { Liquid } = require("liquidjs");
const { registerStorefrontFilters } = require("./storefront-filters.cjs");
const { sections, themeBlocks, settings, model, markup, render, sectionPages } = require("./section-render.cjs");

const open = sectionPages(4000);
const sample = 'Tops & Tee\'s "Blue" <small>';
const encoded = "Tops &amp; Tee&#39;s &quot;Blue&quot; &lt;small&gt;";

test("the store escapes the finished translation except for HTML keys and their values", () => {
  const liquid = new Liquid();
  registerStorefrontFilters(liquid);
  const output = (expr) =>
    liquid.parseAndRenderSync("{{ " + expr + " }}", {
      name: sample,
      translations: { more: "Voir l'article & plus", more_html: "<b>{{ title }}</b> & plus" },
    });
  assert.equal(output("'header.view_all' | t: title: name"), "View all " + encoded);
  assert.equal(output("'more' | t"), "Voir l&#39;article &amp; plus");
  assert.equal(output("'more_html' | t: title: name"), "<b>" + sample + "</b> & plus");
  assert.equal(output("name | escape"), encoded);
  assert.equal(output("name | escape_once"), encoded);
  assert.equal(output("'header.view_all' | t: title: name | escape_once"), "View all " + encoded);
  assert.equal(output("'&quot; &amp; &#39; &copy; &#x27;' | escape_once"), "&quot; &amp; &#39; &copy; &#x27;");
});

test("the cart tax note can start with a blank key and translate the remaining sentence", () => {
  const html = render("snippets/cart-tax-note.liquid", { cart: {} });
  assert.equal(html.replace(/<[^>]+>/g, "").trim(), "Taxes, discounts and shipping calculated at checkout.");
});

test("menu titles, merchant wording and translated quantity labels reach text and attributes intact", async (t) => {
  const page = await open(t);
  const menu = (view_all_text) =>
    render("snippets/menu-view-all.liquid", { link: { title: sample }, options: { view_all_text } });
  const quantity = render("snippets/quantity-input.liquid", {
    translations: {
      "cart.quantity_decrease": "− " + sample,
      "cart.quantity_label": sample,
      "cart.quantity_increase": "+ " + sample,
    },
  });
  await page.setContent(menu("") + menu("See [title] & [title]") + quantity);
  assert.deepEqual(await page.locator(".valor-action-label__text").allTextContents(), [
    "View all " + sample, "See " + sample + " & " + sample,
  ]);
  const labels = await page.locator("quantity-input [aria-label]").evaluateAll((els) =>
    els.map((el) => el.getAttribute("aria-label")),
  );
  assert.deepEqual(labels, ["− " + sample, sample, "+ " + sample]);
  assert.equal(await page.locator("small").count(), 0);
});

// Keep the real placeholders and plural forms. Mark each translation so
// a missing branch is distinguishable from a correctly escaped label.
function markedTranslations() {
  const result = {};
  function visit(value, key) {
    if (typeof value === "string") {
      result[key] = value + " [" + key + "] " + (key.endsWith("_html") ? encoded : sample);
    } else {
      for (const [part, child] of Object.entries(value)) visit(child, key ? key + "." + part : part);
      if (value.one && value.other) result[key] = { one: result[key + ".one"], other: result[key + ".other"] };
    }
  }
  visit(require("../locales/en.default.json"), "");
  return result;
}

function pages() {
  const translations = markedTranslations();
  const extra = { translations, settings: { ...settings, show_color_swatches: true, legal_guarantee_label: "" } };
  const html = {};
  for (const name of [...sections, ...themeBlocks, "buttons"]) {
    const s = model(name);
    if (name === "buttons") s.settings = { ...extra.settings, enable_back_to_top: true };
    if (name === "header") {
      s.settings.show_drawer_account = true;
      s.settings.menu = structuredClone(s.settings.menu);
      for (const link of s.settings.menu.links.slice(1)) link.title = "Tops & Tee's";
      html.account = markup(name, s, { ...extra, customer: { id: 1 } });
    }
    if (name === "footer") s.settings.newsletter_enable = true;
    if (name === "collection-list") s.settings.show_shop_now = true;
    if (name === "featured-collection") s.settings.show_view_all = true;
    if (name === "testimonials") s.settings.show_stars = true;
    if (name === "promo-grid") Object.assign(s.blocks[0].settings, { heading: "", show_button: false, video: { src: "promo.mp4" } });
    if (name === "media-grid") s.blocks.push({ id: "film", type: "tile", settings: {
      image: s.blocks[0].settings.image, video: { src: "film.mp4" },
    } });
    if (name === "video-slider") s.blocks.push({ ...s.blocks[0], id: "second" });
    if (name === "shop-the-look") {
      s.settings.show_view_product = true;
      Object.assign(s.blocks[0].settings, { label: "", product: null });
    }
    html[name] = markup(name, s, extra);
  }
  html.lightbox = render("snippets/lightbox.liquid", extra);
  const product = model("lookbook").blocks[0].settings.product;
  html.collection = markup("collection", { id: "empty", settings: { empty_button_text: "" } }, {
    ...extra, collection: { products: [], filters: [{ active_values: [{ label: "Blue" }] }], url: "/winter" },
  });
  html.collections = [[], [0, 1, 2]].map((counts) => render("sections/collections.liquid", {
    section: { settings: {} }, collections: counts.map((all_products_count) => ({ title: sample, url: "/coats", all_products_count })),
  })).join("");
  html.variant = render("sections/lookbook-variant.liquid", { product_variant: { ...product.variants[0], product } });
  html.search = render("sections/predictive-search.liquid", {
    predictive_search: {
      performed: true,
      terms: "Coat",
      resources: { products: [], collections: [], queries: [], pages: [], articles: [] },
    },
  });
  html.blog = render("sections/blog.liquid", {
    section: { settings: {} },
    blog: { title: "News", articles: [{ title: "Coat", url: "/coat" }], articles_count: 1 },
  });
  html.cart = render("sections/main-cart.liquid", {
    section: {
      settings: {
        heading: "",
        show_empty_recommendations: true,
        empty_recommendations_collection: "all",
        empty_recommendations_show_view_all: true,
      },
    },
    cart: { item_count: 0, items: [], cart_level_discount_applications: [], discount_codes: [] },
  });
  html.item = render("snippets/cart-line-item.liquid", {
    item: { product, variant: product.variants[0], quantity: 1, properties: [] },
    line_index: 1,
  });
  html.quantity = render("snippets/quantity-input.liquid");
  html.details = render("snippets/product-description.liquid", {
    product: { ...product, description: "Wool" },
    block: { settings: { show_view_more_link: true } },
  });
  html.country = render("snippets/locale-picker.liquid", { kind: "country", position: "Test" });
  html.notice = render("snippets/legal-guarantee-notice.liquid", { mode: "dialog" });
  html.guarantee = render("snippets/product-legal-guarantee.liquid", {
    block: { settings: { show_notice: true, garan_label: product.featured_media } },
  });
  return html;
}

test("all rendered sections and snippets decode each text and attribute exactly once", async (t) => {
  const page = await open(t);
  const result = await page.evaluate(({ pages, sample }) => {
    const failures = new Set();
    const seen = new Set();
    for (const [name, html] of Object.entries(pages)) {
      function check(value, field) {
        const keys = [...value.matchAll(/\[([\w.]+)\] Tops/g)].map((m) => m[1]);
        for (const key of keys) seen.add(name + " " + key);
        if (/&(?:amp|lt|gt|quot|#34|#39);/.test(value) || (keys.length && !value.includes(sample)))
          failures.add([name, field, ...keys].join(" "));
      }
      function inspect(node) {
        if (node.nodeType === Node.TEXT_NODE) return check(node.data, "text");
        if (node.matches?.("script, style")) return;
        for (const attr of node.attributes || []) {
          // A swatch stores an HTML fragment. Read its final text as the card does.
          if (attr.name === "data-price" && node.hasAttribute("data-swatch-swap")) {
            seen.add(name + " swatch price");
            parse(attr.value);
          } else check(attr.value, attr.name);
        }
        const root = node.localName === "template" ? node.content : node;
        for (const child of root.childNodes) inspect(child);
      }
      function parse(source) {
        const box = document.createElement("template");
        box.innerHTML = source;
        inspect(box.content);
      }
      parse(html);
    }
    return { failures: [...failures], seen: [...seen] };
  }, { pages: pages(), sample });
  assert.deepEqual(result.failures, []);
  for (const key of [
    "header header.view_all", "header header.log_in", "account header.account",
    "header header.featured_product", "header header.featured_collection",
    "footer newsletter.button_label", "newsletter newsletter.label", "newsletter newsletter.button_label",
    "collection-list sections.collection_list.view_all", "collection-list sections.collection_list.shop_now",
    "featured-collection sections.featured_collection.view_all", "featured-collection swatch price",
    "blog blog.read_more", "details product.view_full_details",
    "collection collection.no_products", "collection collection.filters.clear_all",
    "collections collections.title", "collections collections.empty",
    "collections collections.product_count.one", "collections collections.product_count.other",
    "cart cart.heading", "cart sections.featured_collection.view_all", "item cart.quantity_label",
    "quantity cart.quantity_decrease", "quantity cart.quantity_increase", "quantity cart.quantity_label",
    "country general.search.results_with_count.one", "country general.search.results_with_count.other",
    "buttons accessibility.back_to_top", "buttons accessibility.back_to_top_short",
    "promo-grid sections.promo_grid.card_link", "promo-grid video.play", "promo-grid video.pause", "testimonials product.rating",
    "media-grid accessibility.open_image", "media-grid accessibility.open_video",
    "video-slider accessibility.show_video", "video-slider accessibility.previous_item",
    "video-slider accessibility.next_item", "video-slider video.play", "video-slider video.pause",
    "lightbox accessibility.media_viewer", "lightbox accessibility.previous_item", "lightbox accessibility.next_item",
    "shop-the-look sections.shop_the_look.hotspot", "shop-the-look sections.shop_the_look.placeholder_product",
    "shop-the-look sections.shop_the_look.view_product", "notice general.legal_guarantee.default_label",
    "guarantee general.legal_guarantee.garan_label_title", "guarantee general.legal_guarantee.default_label",
    ...["days", "hours", "minutes", "seconds"].map((unit) => "countdown-timer sections.countdown_timer.units." + unit),
  ]) assert.ok(result.seen.includes(key), key);
});

const { section, queries, active, documentHtml } = require("./filter-fixture.cjs");
for (const name of ["collection", "search"]) {
  test(name + " opener, dialog and both clear links use one translation or merchant value, even after turning features off and on", async (t) => {
    const p = await open(t);
    await p.setViewportSize({ width: 390, height: 800 });
    const translations = { "collection.filters.filter_and_sort": "L'été & tri", "collection.filters.clear_all": "L'été & tout" };
    for (const text of [undefined, "", "   ", "Tom & Jo's <more>"]) {
      const local = text === undefined ? {} : { filter_button_text: text, filter_clear_text: text };
      const expected = text?.trim();
      const label = expected || "L'été & tri";
      for (const on of [true, false, true]) {
        await p.setContent(documentHtml(section(name, queries(name, active), {
          local: { ...local, enable_filtering: on, enable_sorting: on }, translations,
        })));
        const button = p.locator("[data-facets-open]");
        assert.equal(await button.count(), +on);
        if (!on) continue;
        assert.equal(await button.locator("span").first().textContent(), label);
        assert.equal(await p.getByRole("button", { name: label + " 2", exact: true }).count(), 1);
        assert.equal(await p.locator("[role=dialog]").getAttribute("aria-label"), label);
        assert.deepEqual(await p.locator(".valor-facets__clear").allTextContents(), Array(2).fill(expected || "L'été & tout"));
      }
    }
  });
}

test("suggestion text is literal in the empty line, summary, query name and action", async (t) => {
  const p = await open(t);
  const term = sample + " &amp;";
  const link = "/en-fi/search?q=tee&type=page&x=\"quoted\"";
  for (const value of [undefined, "", "   ", sample, sample + " [terms]"]) {
    const html = (queries) => markup("predictive-search", { id: "predictive-search" }, {
      settings: { ...settings, suggestion_action_text: value },
      translations: { "general.search.view_all_for_html": "Voir {{ terms }} &amp; l'été", "general.search.suggestions": sample },
      predictive_search: { performed: true, terms: term, resources: { products: [], collections: [], queries, pages: [], articles: [] } },
    });
    await p.setContent(html([]));
    const message = 'No results found for "' + term + '".';
    for (const selector of [".valor-psearch__empty", "[data-suggestion-summary]"])
      assert.equal((await p.locator(selector).textContent()).trim(), message);
    const expected = value?.trim() ? value.replace("[terms]", term) : "Voir " + term + " & l'été";
    assert.equal(await p.getByRole("option", { name: expected, exact: true }).count(), 1);
    assert.equal(await p.locator("small").count(), 0);
    await p.setContent(html([{ text: term, styled_text: "<mark>Tops</mark><span>" + term.slice(4) + "</span>", url: link }]));
    const query = p.locator(".valor-psearch__query");
    assert.equal(await query.textContent(), term);
    assert.equal(await p.getByRole("option", { name: term, exact: true }).count(), 1);
    assert.equal(await query.locator("mark").textContent(), "Tops");
    assert.equal(await query.locator("span").count(), 1);
    assert.equal(await p.locator("small").count(), 0);
    assert.equal(await p.locator("a").getAttribute("href"), link);
    assert.equal(await p.getByRole("group", { name: sample, exact: true }).count(), 1);
  }
});
