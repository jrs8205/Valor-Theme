const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const os = require("node:os");
const { read, schemaOf } = require("./footer-fixture.cjs");
const { defaults, markup, sectionPages, settings } = require("./section-render.cjs");
const { host, html, goods, controls } = require("./card-fixture.cjs");

const open = sectionPages(5000, false);
const sections = ["related-products", "recently-viewed-products"];
const layouts = ["list", "two-up-swipe"];
const main = schemaOf("sections/main-product.liquid");
const fields = main.blocks.find((block) => block.type === "complementary").settings;
const group = ".valor-mp__complementary";
const card = ".valor-card-horizontal";
const heading = ".valor-collection-heading__title";
const roles = ["heading", "card_title", "card_price", "card_compare_price", "card_unit_price"];
const selectors = [group + "-heading", ...["title", "price-current", "price-compare", "unit-price"].map((r) => card + "__" + r)];
const longTitle = "Merino wool coat with detachable lining and a long wool scarf";

function items(count = 4) {
  const products = goods(count);
  products[0].featured_media.preview_image.presentation = { focal_point: "25% 80%" };
  if (count > 1) products[1].title = longTitle;
  if (count > 2) Object.assign(products[2], { price_varies: true, compare_at_price: 0 });
  if (count > 3) products[3].title = "ExtraLongUnbrokenProductNameWithNoSpaces";
  return products;
}

function complementary({ id = "main", products = items(), local = {}, theme = {}, extra = {}, media = "large" } = {}) {
  const block = { type: "complementary", id: "pairs", settings: { ...defaults(fields), ...local }, shopify_attributes: 'data-test-block="pairs"' };
  const section = { id, settings: { ...defaults(main.settings), media_width: media }, blocks: [block] };
  const product = goods(1)[0];
  product.media = [product.featured_media];
  return markup("main-product", section, {
    product, settings: { ...settings, ...theme },
    routes: { product_recommendations_url: "/recommendations", root_url: "/" },
    recommendations: { performed: true, products_count: products.length, products },
    ...extra,
  });
}

function showRecent() {
  const root = document.querySelector("[data-recently-viewed-section]");
  root.hidden = root.querySelector("[data-recently-viewed-content]").hidden = false;
  root.querySelector("[data-recently-viewed-grid]").append(root.querySelector("template").content.cloneNode(true));
}

test("default headings, narrow product column and both layouts from one to four recommendations", async (t) => {
  const page = await open(t);
  const rows = {};
  const failures = [];
  for (const label of ["Regular price", ""]) {
    const theme = { compare_at_price_label: label };
    const body = sections.map((name) => host(name, { theme, items: items() }));
    for (const layout of layouts) {
      for (let count = 1; count <= 4; count++) {
        const local = { mobile_layout: layout, product_list_limit: 4 };
        body.push(complementary({ id: layout + count, theme, local, products: items(count) }));
      }
    }
    await page.setContent(html(body.join(""), theme));
    await page.evaluate(showRecent);
    await page.evaluate(async () => {
      for (const img of document.images) img.loading = "eager";
      await Promise.all([...document.images].map((img) => img.decode()));
    });
    for (const width of [390, 750, 800, 990, 1280, 1440]) {
      await page.setViewportSize({ width, height: 900 });
      const { boxes, issues } = await page.evaluate(({ card, group, label }) => {
        const boxes = {};
        const issues = [];
        const rect = (el) => el.getBoundingClientRect();
        for (const section of document.querySelectorAll(".shopify-section")) {
          const id = section.id.slice("shopify-section-".length);
          const root = section.querySelector(group) || section;
          function measure(key, node) {
            if (!node || !node.getClientRects().length) return;
            const r = rect(node);
            boxes[id + "/" + key] = [r.left, r.top - rect(root).top, r.width, r.height, parseFloat(getComputedStyle(node).fontSize)];
          }
          measure("heading", section.querySelector("h2"));
          if (root === section) {
            measure("first", section.querySelector(".valor-card"));
            continue;
          }
          const swipe = innerWidth < 750 && id.startsWith("two-up-swipe");
          const list = root.querySelector(group + "-list");
          const cards = [...list.querySelectorAll(card)];
          measure("group", root);
          measure("list", list);
          if (cards.length !== Number(id.at(-1))) issues.push(id + " count");
          if (innerWidth === 800 && rect(root).width > 240) issues.push(id + " wide info");
          if ((list.scrollWidth > list.clientWidth + 1) !== (swipe && cards.length > 2)) issues.push(id + " scroll");
          for (const [i, node] of cards.entries()) {
            measure(i, node);
            for (const role of ["media", "info", "title", "price", "price-current", "price-compare", "unit-price"])
              measure(i + "-" + role, node.querySelector(card + "__" + role));
            measure(i + "-image", node.querySelector("img"));
            measure(i + "-label", node.querySelector(".valor-price-compare-label"));
            if (node.tagName !== "A" || !node.getAttribute("href") || node.querySelector("button,a,form")) issues.push(id + " link");
            if (swipe && (getComputedStyle(node).scrollSnapAlign !== "start" ||
              Math.abs(2 * rect(node).width + 12 - rect(list).width) > 1)) issues.push(id + " two-up");
            if (!swipe) {
              const media = rect(node.querySelector(card + "__media"));
              if (media.width !== 80) issues.push(id + " media");
              if (media.right > rect(node.querySelector(card + "__info")).left) issues.push(id + " stacked at default size");
            }
          }
          if (!root.querySelector(card + "__price-compare " + (label ? ".valor-price-compare-label" : ".visually-hidden")))
            issues.push(id + " compare");
        }
        if (document.documentElement.scrollWidth > innerWidth) issues.push("page overflow " + document.documentElement.scrollWidth);
        return { boxes, issues };
      }, { card, group, label });
      rows[width + (label ? "-visible" : "-hidden")] = boxes;
      failures.push(...issues.map((s) => width + " " + s));
    }
  }
  if (process.env.VALOR_RECOMMENDATIONS_SNAPSHOT) {
    const name = "valor-recommendations-" + process.env.VALOR_BROWSER + "-" + path.basename(process.env.VALOR_RECOMMENDATIONS_SNAPSHOT) + ".json";
    fs.writeFileSync(path.join(os.tmpdir(), name), JSON.stringify(rows));
  }
  assert.deepEqual(failures.slice(0, 10), []);
  for (const [key, boxes] of Object.entries(rows)) {
    const mobile = parseInt(key) < 750;
    for (const name of sections) assert.equal(boxes[name + "/heading"][4], mobile ? 25 : 32, name + " " + key);
    for (const layout of layouts) {
      const px = (role) => boxes[layout + "4/" + role][4];
      assert.deepEqual(["heading", "0-title", "0-price-current", "0-price-compare", "0-unit-price"].map(px), [15, 15, 14, 13, 12]);
      if (key.endsWith("visible")) assert.equal(px("0-label"), 11.375);
    }
  }
});

test("portrait photos fill the square in List and Two-up swipe and keep their focal point", async (t) => {
  const page = await open(t);
  await page.setContent(html(layouts.map((mobile_layout) =>
    complementary({ id: mobile_layout, local: { mobile_layout }, products: items(1) })).join("")));
  for (const width of [390, 800]) {
    await page.setViewportSize({ width, height: 900 });
    const boxes = await page.locator(card + " img").evaluateAll((images) => images.map((img) => {
      const r = img.getBoundingClientRect();
      return [r.width, r.height, getComputedStyle(img).objectFit, getComputedStyle(img).objectPosition];
    }));
    const side = await page.locator(card + "__media").evaluateAll((nodes) => nodes.map((el) => el.getBoundingClientRect().width));
    assert.deepEqual(boxes, side.map((w) => [w, w, "cover", "25% 80%"]));
  }
});


test("headings share the collection controls and the complementary block owns its text and divider", () => {
  const product = JSON.parse(read("templates/product.json").replace(/^\s*\/\*[\s\S]*?\*\//, ""));
  const featured = schemaOf("sections/featured-collection.liquid").settings;
  for (const name of sections) {
    const file = "sections/" + name + ".liquid";
    const schema = schemaOf(file);
    const saved = Object.values(product.sections).find((s) => s.type === name).settings;
    assert.doesNotMatch(read(file) + JSON.stringify(saved), /heading_size/, name);
    assert.equal(saved.heading_alignment, "left");
    assert.equal(read(file).match(/render 'collection-heading', options: section\.settings, original: '[^']+', key: 'defaults\.\w+'\s*-?%}/g)?.length, 1);
    const i = schema.settings.findIndex((s) => s.id === "title");
    const start = featured.findIndex((s) => s.id === "heading_px");
    assert.deepEqual(schema.settings.slice(i + 1, i + 3), featured.slice(start, start + 2));
    assert.deepEqual(schema.settings[i + 3], { ...featured[start + 2], visible_if: "{{ section.settings.title != blank }}" });
  }
  const pairs = roles.flatMap((name) => [name + "_px", name + "_px_mobile"]);
  assert.deepEqual(fields.filter((s) => /_px(_mobile)?$/.test(s.id)).map((s) => s.id), pairs);
  for (const key of pairs) {
    const field = fields.find((s) => s.id === key);
    assert.match(field.label, /^t:labels\./);
    assert.equal(field.visible_if, key.startsWith("heading") ? "{{ block.settings.heading != blank }}" : undefined);
  }
  const width = fields.find((s) => s.id === "top_line_width");
  assert.deepEqual([width.min, width.max, width.step, width.unit, width.default], [0, 10, 1, "px", 1]);
  const color = fields.find((s) => s.id === "top_line_color");
  assert.equal(color.default, undefined);
  assert.equal(color.visible_if, "{{ block.settings.top_line_width > 0 }}");
  assert.match(read("snippets/complementary-products.liquid"), /render 'divider-line'/);
});

test("saved heading alignments, rich copy, empty headings and embedded style order", async (t) => {
  const page = await open(t);
  for (const reverse of [false, true]) {
    for (const align of ["left", "center", "right"]) {
      const local = { heading_size: "large", heading_px: 38, heading_px_mobile: 19, heading_alignment: align, title: "Boots &amp; <em>Tee's</em>" };
      const body = sections.map((name) => host(name, { local }));
      await page.setContent(html(body.join(""), {}, reverse));
      await page.evaluate(showRecent);
      assert.equal(await page.locator(".valor-collection-heading a").count(), 0);
      assert.equal(await page.locator(heading + " em").count(), 2);
      for (const dir of ["ltr", "rtl"]) {
        await page.evaluate((dir) => { document.documentElement.dir = dir; }, dir);
        for (const width of [390, 749, 750, 1280]) {
          await page.setViewportSize({ width, height: 900 });
          const values = await page.locator(heading).evaluateAll((nodes) => nodes.map((node) => {
            const box = node.getBoundingClientRect();
            const parent = node.parentElement.getBoundingClientRect();
            const start = document.dir === "rtl" ? parent.right - box.right : box.left - parent.left;
            return [node.tagName, node.textContent, getComputedStyle(node).fontSize, Math.round(2 * start / (parent.width - box.width))];
          }));
          const expected = ["H2", "Boots & Tee's", width < 750 ? "19px" : "38px", ["left", "center", "right"].indexOf(align)];
          assert.deepEqual(values, [expected, expected]);
        }
      }
    }
  }
  const local = { title: "", heading: "" };
  await page.setContent(html(sections.map((name) => host(name, { local })).join("") + complementary({ local })));
  await page.evaluate(showRecent);
  assert.equal(await page.locator(".valor-collection-heading,h2").count(), 0);
  assert.equal(await page.locator(card).count(), 3);
});

const sizes = (desktop, mobile) => Object.fromEntries(roles.flatMap((role, i) => [
  [role + "_px", desktop + i], [role + "_px_mobile", mobile + i],
]));

test("each block keeps all five sizes through layout and breakpoint changes, independent of standard cards", async (t) => {
  const page = await open(t);
  const theme = controls(34, 44);
  const local = { ...sizes(22, 12), heading: 'Pairs & Tee\'s "<b>"' };
  const bodies = layouts.map((mobile_layout) => complementary({ id: mobile_layout, theme, local: { ...local, mobile_layout } }));
  bodies.push(complementary({ id: "other", theme, local: sizes(17, 27) }), host("related-products", { theme }));
  await page.setContent(html(bodies.join(""), theme));
  for (const width of [390, 749, 750, 800, 1280]) {
    await page.setViewportSize({ width, height: 900 });
    const base = width < 750 ? 12 : 22;
    const values = await page.locator(group).evaluateAll((nodes, selectors) => nodes.map((node) =>
      selectors.map((s) => [...new Set([...node.querySelectorAll(s)].map((el) => parseFloat(getComputedStyle(el).fontSize)))])),
      [...selectors, ".valor-price-compare-label"]);
    for (const [i, actual] of values.entries()) {
      const n = i < 2 ? base : width < 750 ? 27 : 17;
      assert.deepEqual(actual, [[n], [n + 1], [n + 2], [n + 3], [n + 4], [(n + 3) * 0.875]]);
    }
    const title = await page.locator(".valor-card__title").first().evaluate((el) => getComputedStyle(el).fontSize);
    assert.equal(title, width < 750 ? "46px" : "36px");
  }
  await page.evaluate(() => { document.documentElement.style.fontSize = "20px"; });
  for (const width of [390, 1280]) {
    await page.setViewportSize({ width, height: 900 });
    const px = await page.locator(group).first().evaluate((el, selectors) =>
      selectors.map((s) => parseFloat(getComputedStyle(el.querySelector(s)).fontSize)), selectors);
    assert.deepEqual(px, roles.map((_, i) => ((width < 750 ? 12 : 22) + i) * 1.25));
  }
  assert.equal(await page.locator(group + "-heading").first().textContent(), local.heading);
  assert.equal(await page.locator(group + "-heading b").count(), 0);
  assert.equal(await page.locator(group + "[data-test-block=pairs]").count(), 3);
  assert.match(await page.locator(card + "__price-current").nth(2).textContent(), /From EUR 49/);
});

test("the top divider uses its own color or scheme and removing it keeps the content padding", async (t) => {
  const page = await open(t);
  const body = [0, 1, 10].map((n) => complementary({
    id: "line" + n, local: { top_line_width: n, top_line_color: n === 1 ? "" : "#123456" },
  }));
  await page.setContent(html(body.join("")));
  for (const width of [390, 800]) {
    await page.setViewportSize({ width, height: 900 });
    const values = await page.locator(group).evaluateAll((nodes) => nodes.map((el) => {
      el.style.setProperty("--valor-border-strong", "#993344");
      const css = getComputedStyle(el);
      return [css.borderTopWidth, css.borderTopColor, css.paddingTop, css.marginTop, getComputedStyle(el.querySelector("a")).borderTopWidth];
    }));
    assert.deepEqual(values, [0, 1, 10].map((n) => [n + "px", n === 1 ? "rgb(153, 51, 68)" : "rgb(18, 52, 86)", "20px", "20px", "1px"]));
  }
});

test("a 24 px product title moves every List picture above the text only in narrow columns", async (t) => {
  const page = await open(t);
  const local = { card_title_px: 24, card_title_px_mobile: 24, product_list_limit: 4 };
  await page.setContent(html(complementary({ local })));
  for (const [width, above] of [[320, true], [390, false], [750, true], [800, true], [990, false]]) {
    await page.setViewportSize({ width, height: 900 });
    const positions = await page.locator(card).evaluateAll((links, card) => links.map((link) => {
      const media = link.querySelector(card + "__media").getBoundingClientRect();
      const info = link.querySelector(card + "__info").getBoundingClientRect();
      return media.bottom <= info.top;
    }), card);
    assert.deepEqual(positions, Array(4).fill(above), "List at " + width);
  }
});

test("long text wraps inside the card and a very narrow List puts the picture above it", async (t) => {
  const page = await open(t);
  const theme = { compare_at_price_label: "Regular price before this sale" };
  const issues = [];
  for (const n of [8, 20, 40, 108]) {
    const local = Object.fromEntries(roles.flatMap((r) => [[r + "_px", n], [r + "_px_mobile", n]]));
    local.heading = "PairsWellWithThisLongTitle";
    local.product_list_limit = 4;
    const body = layouts.map((mobile_layout) => complementary({ id: mobile_layout, theme, local: { ...local, mobile_layout } }));
    for (const name of sections) body.push(host(name, { items: goods(1), local: { ...local, title: local.heading } }));
    await page.setContent(html(body.join(""), theme, n === 40));
    await page.evaluate(showRecent);
    for (const dir of ["ltr", "rtl"]) {
      await page.evaluate((dir) => { document.documentElement.dir = dir; }, dir);
      for (const width of [320, 390, 750, 800, 990, 1280]) {
        await page.setViewportSize({ width, height: 900 });
        const problems = await page.evaluate(({ card, group, heading, n }) => {
          const problems = [];
          if (document.documentElement.scrollWidth > innerWidth) problems.push("page overflow");
          for (const el of document.querySelectorAll([heading, group + "-heading", card, card + "__info", card + "__price"].join(","))) {
            if (el.scrollWidth > el.clientWidth + 1) problems.push([el.className, el.scrollWidth, el.clientWidth]);
          }
          for (const link of document.querySelectorAll(card)) {
            const box = (role) => link.querySelector(card + "__" + role).getBoundingClientRect();
            const stack = n >= 40 || (n === 20 && (innerWidth === 750 || innerWidth === 800)) ||
              (innerWidth < 750 && link.closest(group + "--mobile-two-up-swipe"));
            if ((box("media").bottom <= box("info").top) !== !!stack) problems.push("picture");
            if (box("title").bottom > box("price").top || box("price").bottom > box("unit-price").top) problems.push("overlap");
            if (n === 40 && link.querySelector("s") && box("price-compare").top < box("price-current").bottom)
              problems.push("compare beside current");
            if (n !== 20) continue;
            // Every price word fits on a line of its own even in the narrowest swipe card.
            const walker = document.createTreeWalker(link.querySelector(card + "__info"), NodeFilter.SHOW_TEXT);
            const range = document.createRange();
            for (let text; (text = walker.nextNode());) {
              if (text.parentElement.closest(".visually-hidden," + card + "__title")) continue;
              for (const word of text.data.matchAll(/\S+/g)) {
                range.setStart(text, word.index);
                range.setEnd(text, word.index + word[0].length);
                if (range.getClientRects().length !== 1) problems.push("split " + word[0]);
              }
            }
          }
          return problems;
        }, { card, group, heading, n });
        if (problems.length) issues.push([n, dir, width, ...problems.slice(0, 3)]);
      }
    }
  }
  assert.deepEqual(issues.slice(0, 5), []);
});

test("injected complementary products take the persistent block's sizes and line", async (t) => {
  const page = await open(t);
  const local = { ...sizes(18, 28), top_line_width: 4 };
  const initial = html(complementary({ products: [], local }));
  const response = complementary({ products: items(2) });
  await page.route("**/*", (route) => route.fulfill({
    contentType: "text/html", body: route.request().url().includes("intent=complementary") ? response : initial,
  }));
  await page.goto("https://valor.test/start");
  assert.equal(await page.locator(group).isVisible(), false);
  await page.addScriptTag({ content: read("assets/product-recommendations.js") });
  await page.locator(card).nth(1).waitFor();
  for (const width of [390, 1280]) {
    await page.setViewportSize({ width, height: 900 });
    const px = await page.locator(group).evaluate((el, selectors) => [
      parseFloat(getComputedStyle(el).borderTopWidth),
      ...selectors.map((s) => parseFloat(getComputedStyle(el.querySelector(s)).fontSize)),
    ], selectors);
    assert.deepEqual(px, [4, ...roles.map((_, i) => (width < 750 ? 28 : 18) + i)]);
  }
});

test("empty lists stay hidden outside the editor and their setup hints keep their own type", async (t) => {
  const page = await open(t);
  const hint = "Set up Tee's & <Coats>";
  const translations = {
    "sections.related_products.editor_info": hint,
    "sections.recently_viewed_products.editor_info": "Recently: " + hint,
    "sections.main_product.complementary_empty_editor": hint,
  };
  for (const design_mode of [false, true]) {
    const extra = { request: { design_mode }, translations };
    const local = sizes(52, 48);
    const body = sections.map((name) => host(name, { items: [], local, extra }));
    body.push(complementary({ products: [], local, extra }));
    await page.setContent(html(body.join("")));
    const hosts = page.locator(".valor-related-products," + group);
    assert.deepEqual(await hosts.evaluateAll((nodes) => nodes.map((el) => !!el.getClientRects().length)), Array(3).fill(design_mode));
    const hints = page.locator(".valor-related-products__editor-info p,[data-recently-viewed-empty] p," + group + "-editor p");
    for (const width of [390, 1280]) {
      await page.setViewportSize({ width, height: 900 });
      const px = await hints.evaluateAll((nodes) => nodes.map((el) => parseFloat(getComputedStyle(el).fontSize)));
      assert.deepEqual(px, design_mode ? [15, 15, 13] : []);
    }
    if (design_mode)
      assert.deepEqual((await hints.allTextContents()).map((text) => text.trim()), [hint, "Recently: " + hint, hint]);
  }
});
