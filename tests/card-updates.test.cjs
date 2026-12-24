const { test } = require("node:test");
const assert = require("node:assert/strict");
const { read } = require("./footer-fixture.cjs");
const { sectionPages } = require("./section-render.cjs");
const { host, rich, goods, html, controls } = require("./card-fixture.cjs");

const open = sectionPages(4000);
const label = 'Choose "A" & B\'s <size>';
async function storefront(t, body, theme, response) {
  const page = await open(t);
  await page.route("**/*", (route) => {
    const url = new URL(route.request().url());
    if (url.pathname === "/start" && !url.search)
      return route.fulfill({ contentType: "text/html", body: html(body, theme) });
    if (url.pathname === "/cart.js") return route.fulfill({ json: { item_count: 0, items: [], discount_codes: [] } });
    return route.fulfill(response(url));
  });
  await page.goto("https://valor.test/start");
  await script(page, "product-card");
  return page;
}
const script = (page, name) => page.addScriptTag({ content: read("assets", name + ".js") });
const first = (page, role) => page.locator(".valor-card__" + role).first();
const size = (page, role) => first(page, role).evaluate((el) => parseFloat(getComputedStyle(el).fontSize));

for (const own of [false, true]) {
  const theme = { ...rich, card_title_lines: "3", ...controls(12, 14), card_choose_options_text: label };
  const local = { ...controls(22, 24), use_own_text_sizes: own };
  const base = own ? 22 : 12;
  const mode = own ? "section" : "theme";
  async function check(page) {
    await first(page, "title").waitFor();
    assert.equal(await first(page, "title").locator(".valor-clamp").evaluate((el) => getComputedStyle(el).webkitLineClamp), "3");
    for (const width of [390, 1280]) {
      await page.setViewportSize({ width, height: 900 });
      const start = width < 750 ? base + 2 : base;
      assert.equal(await size(page, "title"), start + 2);
      assert.equal(await size(page, "price-current"), start + 5);
      assert.equal(await size(page, "quick-add-button"), start + 8);
    }
    assert.equal(await first(page, "quick-add-button").textContent(), label);
  }

  for (const name of ["recently-viewed-products", "related-products"]) {
    test(name + " loads the swatch wrapper and keeps " + mode + " sizes through price changes", async (t) => {
      const items = goods(1);
      const product = items[0];
      product.variants.push({ ...product.variants[2], price: 5200 });
      Object.assign(product.variants[1], { price: 4200, compare_at_price: 0 });
      const options = { ...local, heading_px: 37, heading_px_mobile: 21 };
      const response = host(name, { items, theme, local: options });
      const body = host(name, { theme, local: options, extra: {
        product: { id: 99, handle: "other", url: "/other" }, recommendations: { performed: false },
      } });
      const page = await storefront(t, body, theme, () => ({ contentType: "text/html", body: response }));
      await page.evaluate(() => localStorage.setItem("valor_recently_viewed_products", '["coat-0"]'));
      await script(page, name === "related-products" ? "product-recommendations" : name);
      await first(page, "title").waitFor();
      assert.equal(await page.locator("valor-product-card > .valor-card").count(), 1);
      for (const width of [390, 1280]) {
        await page.setViewportSize({ width, height: 900 });
        const px = await page.locator("h2").evaluate((el) => getComputedStyle(el).fontSize);
        assert.equal(px, width < 750 ? "21px" : "37px");
      }
      const chips = page.locator("[data-swatch-swap]");
      await check(page);
      for (const [i, price, unit] of [[1, "EUR 42", false], [2, "From EUR 29", false], [0, "EUR 29", true]]) {
        await chips.nth(i).click();
        assert.equal(await first(page, "price-current").innerText().then((s) => s.endsWith(price)), true, price);
        assert.equal(await first(page, "unit-price").isVisible(), unit);
        assert.equal(await first(page, "quick-add-button").getAttribute("href"), await chips.nth(i).getAttribute("href"));
        await check(page);
      }
      assert.equal(await size(page, "price-compare"), base + 6);
      assert.equal(await size(page, "unit-price"), base + 7);
    });
  }

  for (const name of ["collection", "search"]) {
    test(name + " keeps " + mode + " sizes after a filter, sort and pagination", async (t) => {
      const body = host(name, { local, theme });
      const page = await storefront(t, body, theme, (url) => {
        const items = goods(2);
        items[0].title = url.searchParams.has("page") ? "Next" : url.searchParams.has("sort_by") ? "Sorted" : "Filtered";
        return { contentType: "text/html", body: host(name, { items, local, theme }) };
      });
      await script(page, "collection");
      await check(page);
      for (const [query, title] of [["filter.v.availability=1", "Filtered"], ["sort_by=price-ascending", "Sorted"], ["page=2", "Next"]]) {
        await page.locator("valor-collection").evaluate((el, q) => el._fetchAndReplace("?" + q, false), query);
        await page.getByRole("link", { name: title, exact: true }).waitFor();
        await check(page);
      }
      await page.locator(".valor-collection__grid").evaluate((el) => el.dataset.gridViewDesktop = "compact");
      await check(page);
    });
  }

  test("both empty search branches and a newly empty cart use " + mode + " sizes", async (t) => {
    const page = await storefront(t, '<valor-cart-page data-section-id="cart"><div data-cart-items>Item</div></valor-cart-page>',
      theme, () => ({ json: {} }));
    await script(page, "cart-surface");
    await script(page, "cart-page");
    const fresh = host("main-cart", { local, theme });
    await page.locator("valor-cart-page").evaluate((el, body) => el.renderSection(body), fresh);
    await check(page);
    for (const performed of [true, false]) {
      const search = host("search", { local, theme, extra: { search: { performed, results_count: 0, results: [], filters: [] } } });
      await page.setContent(html(search, theme));
      await check(page);
    }
  });
}

function swatchCard(name, source) {
  const product = goods(1)[0];
  const option = product.options_with_values[0];
  option.name = name;
  for (const [i, value] of option.values.entries()) {
    if (source !== "native") delete value.swatch;
    else if (i === 1) value.swatch = { image: { src: "/rust.png" } };
    if (source === "pictures") product.variants[i].featured_media = { preview_image: { src: "/picture-" + i } };
  }
  return product;
}

const swatchTheme = { show_color_swatches: true };
const custom = { ...swatchTheme, swatch_custom_colors: "Slate: #111111\nRust: #222222\nMoss: #333333" };
const card = (product, theme = swatchTheme) => host("featured-collection", { items: [product], theme });

for (const name of ["Цвет", "颜色", "Kolor", "Frame color", "Rahmenfarbe", "Runkoväri", "Ramfärg"]) {
  test("a card shows " + name + " from custom colors, native swatches and variant pictures", async (t) => {
    const page = await open(t);
    await page.setContent(card(swatchCard(name, "custom"), custom) + card(swatchCard(name, "native")) +
      card(swatchCard(name, "pictures")));
    const rows = await page.locator(".valor-card__swatches").evaluateAll((groups) => groups.map((group) => [
      group.getAttribute("aria-label"),
      ...[...group.querySelectorAll("[data-swatch-swap]")].map((link) =>
        (link.style.getPropertyValue("--valor-card-swatch-color") || link.style.getPropertyValue("--valor-card-swatch-image"))
          .trim().replace(/['"]/g, "")),
    ]));
    assert.deepEqual(rows, [
      [name, "#111111", "#222222", "#333333"],
      [name, "rgb(64 73 80)", "url(/rust.png)", "rgb(96 113 88)"],
      [name, "url(/picture-0)", "url(/picture-1)", "url(/picture-2)"],
    ]);
  });
}

test("any complete swatch set qualifies, but only a color name permits pictures", () => {
  for (const name of ["Finish", "Corte", "Decoração", "Colorway", "Discoloration"]) {
    const product = swatchCard(name, "native");
    assert.equal(card(product).match(/data-swatch-swap/g)?.length, 3, name);
    assert.doesNotMatch(card(product, { show_color_swatches: false }), /data-swatch-swap/);
    delete product.options_with_values[0].values[1].swatch;
    product.variants[1].featured_media = product.featured_media;
    assert.doesNotMatch(card(product), /valor-product-card|data-swatch-swap/);
    const mixed = card(product, { ...swatchTheme, swatch_custom_colors: "Rust: #cc4400" });
    assert.equal(mixed.match(/data-swatch-swap/g)?.length, 3);
    assert.match(mixed, /--valor-card-swatch-color: #cc4400/);
    assert.doesNotMatch(card(swatchCard(name, "pictures")), /data-swatch-swap/);
    assert.doesNotMatch(card(swatchCard(name, "none")), /data-swatch-swap/);
  }
});

test("cards prefer a complete named color, otherwise the first complete option in product order", () => {
  const product = swatchCard("Finish", "native");
  const second = swatchCard("Pattern", "native").options_with_values[0];
  product.options_with_values.push(second);
  product.variants.forEach((v, i) => v.options.push(second.values[i]));
  const chosen = () => card(product).match(/class="valor-card__swatches [^"]+"\s+aria-label="([^"]+)"/)?.[1];
  assert.equal(chosen(), "Finish");
  second.name = "Frame COLOUR";
  assert.equal(chosen(), second.name);
  const override = card(product, { ...swatchTheme, swatch_custom_colors: "Rust: #ccc, #eee" });
  assert.match(override, /--valor-card-swatch-image: linear-gradient\(135deg, #ccc 50%, #eee 50%\)/);
  assert.doesNotMatch(override, /rust\.png/);
  delete second.values[0].swatch;
  assert.equal(chosen(), "Finish");
  product.options_with_values.reverse();
  product.variants.forEach((v) => v.options.reverse());
  assert.equal(chosen(), "Finish");
});

test("a later picture can fill a swatch without changing the first variant link or its image swap", () => {
  const product = swatchCard("Color", "pictures");
  const first = product.variants[0];
  product.variants.unshift({ ...first, id: 501, featured_media: null });
  const result = card(product);
  assert.equal(result.match(/data-swatch-swap/g)?.length, 3);
  const link = result.match(/<a\s+href="[^"]+\?variant=501"[^>]+>/)?.[0];
  assert.match(link, /--valor-card-swatch-image: url\('\/picture-0'\)/);
  assert.doesNotMatch(link, /data-media-src=/);
});

test("a recently viewed card with no swatches still inserts its article", async (t) => {
  const body = host("recently-viewed-products");
  const page = await storefront(t, body, {}, () => ({ contentType: "text/html", body }));
  await page.evaluate(() => localStorage.setItem("valor_recently_viewed_products", '["other"]'));
  await script(page, "recently-viewed-products");
  await page.locator("[data-recently-viewed-grid] > article.valor-card").waitFor();
});

test("a rejected quick add keeps the merchant label and shows the proportional error", async (t) => {
  const theme = { ...rich, card_add_to_cart_text: label, card_button_px: 26 };
  const items = goods(1);
  items[0].has_only_default_variant = true;
  const page = await storefront(t, host("featured-collection", { items, theme }), theme,
    () => ({ status: 422, json: { description: "Unavailable" } }));
  await script(page, "cart-drawer");
  const action = first(page, "quick-add-button");
  await action.click();
  const error = first(page, "quick-add-error");
  await error.waitFor();
  assert.equal(await error.textContent(), "Unavailable");
  assert.equal(await size(page, "quick-add-error"), 24);
  assert.equal(await action.textContent(), label);
  assert.equal(await action.getAttribute("aria-busy"), null);
});
