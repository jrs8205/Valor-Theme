const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { read, schemaOf } = require("./footer-fixture.cjs");
const { groups, schemaLabel, sectionPages } = require("./section-render.cjs");
const { hosts, host, sizes, controls, rich, goods, html } = require("./card-fixture.cjs");

const open = sectionPages(5000, false);
const note = "Text sizes, alignment and button texts are set in Theme settings > Products > Product cards. " +
  "To use other text sizes in this section only, turn on own text sizes.";
const ids = Object.keys(controls(8, 8));
const themeFields = groups.find((g) => schemaLabel(g.name) === "Products").settings;

test("the theme and exactly the six standard card hosts share one size contract", () => {
  const sources = fs.readdirSync(path.join(__dirname, "../sections")).filter((f) => f.endsWith(".liquid"));
  const names = (predicate) => sources.filter(predicate).map((f) => f.replace(".liquid", "")).sort();
  const expected = [...hosts].sort();
  const card = /render\s+'product-card'/;
  const grid = read("snippets/search-grid.liquid");
  assert.deepEqual(names((f) => {
    const source = read("sections", f);
    return card.test(source) || (/render\s+'search-grid'/.test(source) && card.test(grid));
  }), expected);
  assert.deepEqual(names((f) => schemaOf("sections/" + f).settings?.some((s) => schemaLabel(s.content) === note)), expected);
  const title = themeFields.findIndex((s) => schemaLabel(s.content) === "Product cards");
  assert.match(schemaLabel(themeFields[title + 1].content), /throughout the store.*section can use its own text sizes/);
  const start = themeFields.findIndex((s) => schemaLabel(s.content) === "Product card text sizes");
  const lines = themeFields.slice(title + 1, start).find((s) => s.id === "card_title_lines");
  assert.deepEqual([lines.type, lines.default], ["select", "2"]);
  assert.deepEqual(lines.options.map((o) => o.value), ["1", "2", "3", "4", "full"]);
  const global = themeFields.slice(start + 1, start + 19);
  assert.deepEqual(global.map((s) => s.id), ids);
  assert.equal(schemaLabel(themeFields[start + 19].content), "Product gallery");
  for (const [i, field] of global.entries()) {
    assert.deepEqual([field.type, field.min, field.max, field.step, field.unit, field.default],
      ["range", 8, 108, 1, "px", Object.values(sizes)[Math.floor(i / 2)]]);
    assert.match(field.label, /^t:labels\./);
    assert.ok(schemaLabel(field.label).endsWith(i % 2 ? "(mobile)" : "(desktop)"));
    if (i < 2) {
      assert.match(schemaLabel(field.info), /image width/);
      assert.match(field.visible_if, /settings.show_sale_badge or settings.show_soldout_badge/);
    } else if (field.id.includes("rating")) assert.match(field.visible_if, /settings.show_product_card_rating/);
    else if (field.id.includes("subtitle")) assert.match(field.visible_if, /settings.show_product_card_subtitle/);
    else if (field.id.includes("button")) assert.match(field.visible_if, /settings.show_quick_add/);
    else assert.equal(field.visible_if, undefined);
  }
  for (const name of hosts) {
    const fields = schemaOf("sections/" + name + ".liquid").settings;
    const at = fields.findIndex((s) => schemaLabel(s.content) === note);
    assert.equal(fields.filter((s) => schemaLabel(s.content) === note).length, 1);
    const caption = name === "main-cart" ? "Empty cart recommendations — product cards" : "Product cards";
    assert.equal(schemaLabel(fields[at - 1].content), caption, name);
    assert.equal(fields[at].type, "paragraph");
    const toggle = fields[at + 1];
    assert.deepEqual([toggle.id, toggle.type, toggle.default, schemaLabel(toggle.label)],
      ["use_own_text_sizes", "checkbox", false, "Use own text sizes"]);
    const local = fields.slice(at + 2, at + 20);
    assert.deepEqual(local.map(({ visible_if, ...s }) => s), global.map(({ visible_if, ...s }) => s));
    for (const [i, field] of local.entries()) {
      const condition = /^card_vendor_px(_mobile)?$/.test(field.id)
        ? "section.settings." + (name === "main-cart" ? "empty_recommendations_show_vendor" : "show_vendor")
        : global[i].visible_if?.slice(3, -3);
      assert.equal(field.visible_if, "{{ section.settings.use_own_text_sizes" + (condition ? " and " + condition : "") + " }}");
    }
    const keys = fields.filter((s) => s.id).map((s) => s.id);
    assert.equal(new Set(keys).size, keys.length, name);
    assert.ok(!keys.includes("card_title_lines"), name);
    assert.ok(!keys.some((k) => /^card_.*(alignment|_text)/.test(k)));
    assert.equal(read("sections/" + name + ".liquid").match(/render 'product-card-sizes'/g)?.length, 1);
  }
  for (const [id, value] of [["card_alignment", "left"], ["card_alignment_mobile", "center"]]) {
    const field = themeFields.find((s) => s.id === id);
    assert.equal(field.default, value);
    assert.deepEqual(field.options.map((o) => o.value), ["left", "center", "right"]);
  }
  for (const key of ["add_to_cart", "choose_options", "sold_out"]) {
    const field = themeFields.find((s) => s.id === "card_" + key + "_text");
    assert.equal(field.type, "text");
    assert.equal(field.default, undefined);
    assert.match(schemaLabel(field.info), /Leave empty/);
    assert.match(field.visible_if, /settings.show_quick_add/);
  }
});

const roles = ["badge", "vendor", "title", "subtitle", "rating", "price-current", "price-compare", "unit-price", "quick-add-button"];
test("theme and section sizes stay independent across all hosts, style orders and breakpoints", async (t) => {
  const page = await open(t);
  const items = goods(2);
  for (const reverse of [false, true]) {
    const theme = { ...rich, ...controls(12, 14), card_title_lines: "4", card_alignment: "center", card_alignment_mobile: "right" };
    for (const own of [false, true, false]) {
      const local = {
        ...controls(20, 22), use_own_text_sizes: own, show_vendor: true, empty_recommendations_show_vendor: true,
        columns_mobile: "1", columns_desktop: 2, empty_recommendations_columns_desktop: 2, empty_recommendations_columns_mobile: "1",
      };
      const body = hosts.map((name) => host(name, { items, local, theme })).join("");
      await page.setContent(html(body, theme, reverse));
      await page.evaluate(() => {
        const root = document.querySelector("[data-recently-viewed-section]");
        root.hidden = root.querySelector("[data-recently-viewed-content]").hidden = false;
        root.querySelector("[data-recently-viewed-grid]").append(root.querySelector("template").content.cloneNode(true));
      });
      assert.equal(await page.locator('[style*="--valor-card-title-size:"]').count(), own ? hosts.length : 0);
      for (const width of [749, 750, 1440]) {
        await page.setViewportSize({ width, height: 900 });
        const base = (own ? 20 : 12) + (width < 750 ? 2 : 0);
        const align = width < 750 ? "end" : "center";
        const results = await page.locator(".shopify-section").evaluateAll((sections, roles) => sections.map((section) => {
          const card = section.querySelector(".valor-card");
          const css = (role) => getComputedStyle(card.querySelector(".valor-card__" + role));
          return [
            ...roles.map((r) => parseFloat(css(r).fontSize)),
            getComputedStyle(card.querySelector(".valor-card-title")).webkitLineClamp,
            css("title").textAlign, css("price").justifyContent, css("rating").justifyContent, css("swatches").justifyContent,
            css("quick-add-button").textAlign, parseFloat(getComputedStyle(card.querySelector(".valor-price-compare-label")).fontSize),
          ];
        }), roles);
        for (const [i, result] of results.entries())
          assert.deepEqual(result, [...roles.map((_, j) => base + j), "4", align, align, align, align, "center", (base + 6) * 0.875],
            [hosts[i], width, reverse, own].join(" "));
      }
    }
  }
});

test("three collections and their empty examples respond independently to a theme edit", async (t) => {
  const page = await open(t);
  for (const n of [10, 30]) {
    const theme = controls(n, n + 2);
    const body = [18, 24, 0, 18, 24, 0].map((px, i) => host("featured-collection", {
      theme, id: "s" + i, items: i < 3 ? goods(2) : [],
      local: { ...controls(px || 90, (px || 90) + 1), use_own_text_sizes: !!px },
    })).join("");
    await page.setContent(html(body, theme));
    for (const width of [390, 750]) {
      await page.setViewportSize({ width, height: 900 });
      const result = await page.locator(".shopify-section").evaluateAll((sections) => sections.map((s) =>
        ["title", "price-current"].map((r) => parseFloat(getComputedStyle(s.querySelector(".valor-card__" + r)).fontSize))));
      const expected = width < 750 ? [19, 25, n + 2] : [18, 24, n];
      assert.deepEqual(result, [...expected, ...expected].map((v) => [v + 2, v + 5]));
    }
  }
});

test("translated and custom actions keep their exact names and purchase paths", async (t) => {
  const page = await open(t);
  const items = goods(5);
  for (const item of items.slice(0, 4)) item.has_only_default_variant = true;
  items[2].requires_selling_plan = true;
  items[3].variants[0].quantity_rule = { min: 2 };
  for (const custom of [true, false]) {
    const theme = { ...rich, card_button_px: 26, card_alignment: "right", soldout_badge_text: "Gone" };
    const texts = ["Add", "Sold out", "Choose"].map((name) => name + (custom ? " shop" : " store") + ' & Tee\'s "<b>"');
    const translations = {};
    for (const [i, key] of ["add_to_cart", "sold_out", "choose_options"].entries()) {
      translations["product." + key] = texts[i];
      theme["card_" + key + "_text"] = custom ? texts[i] : "";
      if (custom) translations["product." + key] = "Other";
    }
    await page.setContent(html(host("featured-collection", { items, theme, extra: { translations } }), theme));
    const actions = page.locator(".valor-card__quick-add-button");
    assert.deepEqual((await actions.allTextContents()).map((s) => s.trim()), [...texts, texts[2], texts[2]]);
    assert.equal(await actions.locator("b").count(), 0);
    assert.equal(await page.locator(".valor-card__quick-add form button[type=submit]").count(), 1);
    assert.equal(await actions.nth(1).isDisabled(), true);
    assert.equal(await page.locator("a.valor-card__quick-add-button").count(), 3);
    assert.equal(await page.locator(".valor-card__badge--soldout").textContent(), "Gone");
    const error = page.locator(".valor-card [data-cart-error]");
    await error.evaluate((el) => { el.hidden = false; el.textContent = "Unavailable"; });
    assert.deepEqual(await error.evaluate((el) => [getComputedStyle(el).fontSize, getComputedStyle(el).textAlign]), ["24px", "end"]);
  }
});

test("sibling colors, hidden labels and mixed discounts keep their link and price rules", async (t) => {
  const page = await open(t);
  const items = goods(3);
  items[0].options_with_values[0].values[1].product_url = "/products/sibling";
  Object.assign(items[2], { price_varies: false, compare_at_price_varies: true });
  const theme = { ...rich, compare_at_price_label: "", card_alignment: "right", card_alignment_mobile: "left" };
  await page.setContent(html(host("featured-collection", { items, theme }), theme));
  const card = page.locator(".valor-card").first();
  const sibling = card.locator(".valor-card__swatch").nth(1);
  assert.equal(await sibling.getAttribute("href"), "/products/sibling");
  assert.equal(await sibling.getAttribute("data-price"), null);
  assert.equal(await card.locator(".valor-card__price-compare .visually-hidden").textContent(), "Regular price");
  assert.equal(await page.locator(".valor-card__price-compare").count(), 1);
  await page.evaluate(() => { document.documentElement.dir = "rtl"; });
  for (const width of [390, 1280]) {
    await page.setViewportSize({ width, height: 900 });
    const offset = await card.evaluate((card) => {
      const outer = card.getBoundingClientRect();
      const prices = [...card.querySelector(".valor-card__price").children].map((el) => el.getBoundingClientRect());
      return innerWidth < 750 ? outer.right - Math.max(...prices.map((p) => p.right)) :
        Math.min(...prices.map((p) => p.left)) - outer.left;
    });
    assert.ok(Math.abs(offset) < 1, String(offset));
  }
});
