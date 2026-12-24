const { test } = require("node:test");
const assert = require("node:assert/strict");
const { markup, model, schemas, screen, sectionPages } = require("./section-render.cjs");

const open = sectionPages(4500, false);
const promo = "promo-grid";
const sizes = ["standard", "tall", "wide", "large"];

function grid(options = {}, cards = sizes) {
  const section = model(promo);
  Object.assign(section.settings, { heading: "", text: "", columns_mobile: "2", image_ratio: "square" }, options);
  const defaults = section.blocks[0].settings;
  section.blocks = cards.map((card_size, i) => ({
    type: "promo",
    id: "card" + i,
    settings: { ...defaults, card_size, heading: "Hi", eyebrow: "", text: "", link: "", button_label: "" },
  }));
  return section;
}

async function measure(page, width, section, dir = "ltr", style = "") {
  await screen(page, width, markup(promo, section, { request: { design_mode: !section.blocks.length } }), style);
  return page.evaluate((dir) => {
    const root = document.documentElement;
    root.dir = dir;
    const cards = [...document.querySelectorAll(".valor-promo-card")].map((card) => {
      const { x, y, width, height } = card.getBoundingClientRect();
      const bounds = [x, y, width, height];
      const outside = [];
      const lines = {};
      function inside(r, label) {
        if (r.left < x - 0.1 || r.right > x + width + 0.1 || r.top < y - 0.1 || r.bottom > y + height + 0.1)
          outside.push([label, r.x, r.y, r.width, r.height]);
      }
      for (const e of card.querySelectorAll("h3,p,.valor-button,.valor-promo-card__text"))
        inside(e.getBoundingClientRect(), e.tagName);
      // An element can be inside the picture while its last word is clipped.
      const walker = document.createTreeWalker(card.querySelector(".valor-promo-card__content"), NodeFilter.SHOW_TEXT);
      const range = document.createRange();
      for (let node; (node = walker.nextNode()); ) {
        if (!node.data.trim()) continue;
        range.selectNodeContents(node);
        const boxes = [...range.getClientRects()];
        lines[node.parentElement.tagName] = boxes.length;
        for (const r of boxes) inside(r, node.data.slice(0, 12));
      }
      const fonts = [...card.querySelectorAll("h3,p,.valor-button")].map((e) => parseFloat(getComputedStyle(e).fontSize));
      return { bounds, lines, fonts, outside };
    });
    return { cards, pageWidth: root.clientWidth, scroll: root.scrollWidth };
  }, dir);
}

function check(result) {
  assert.equal(result.scroll, result.pageWidth);
  for (const card of result.cards) assert.deepEqual(card.outside, [], JSON.stringify(card));
  return result.cards.map(({ bounds }) => bounds);
}

test("mobile columns follow desktop columns and reuse the editor choices with a one-column default", () => {
  const fields = schemas[promo].settings;
  assert.deepEqual(fields[fields.findIndex((f) => f.id === "columns_desktop") + 1], {
    type: "select",
    id: "columns_mobile",
    label: "t:labels.columns_on_mobile",
    options: [
      { value: "1", label: "t:options.columns.one_column" },
      { value: "2", label: "t:options.columns.two_columns" },
    ],
    default: "1",
  });
});

test("saved and missing one-column layouts match the release, mobile choice stops at 750", async (t) => {
  const page = await open(t);
  const s = grid({ image_ratio: "landscape" });
  delete s.settings.columns_mobile;
  // 3.0.0, landscape with its 18rem minimum and medium spacing.
  const released = [56, 364, 672, 980].map((y) => [32, y, 326, 288]);
  assert.deepEqual(check(await measure(page, 390, s)), released);
  s.settings.columns_mobile = "1";
  assert.deepEqual(check(await measure(page, 390, s)), released);
  for (const width of [750, 1280]) {
    s.settings.columns_mobile = "1";
    const original = check(await measure(page, width, s));
    s.settings.columns_mobile = "2";
    assert.deepEqual(check(await measure(page, width, s)), original);
  }
});

test("two equal mobile tracks keep both outer edges, all three spacings and ordinary text sizes", async (t) => {
  const page = await open(t);
  for (const width of [320, 390, 749])
    for (const full_width of [false, true])
      for (const [gap, space] of Object.entries({ small: 12, medium: 20, large: 32 })) {
        const s = grid({ gap, full_width, columns_mobile: "1" });
        Object.assign(s.blocks[0].settings, model(promo).blocks[0].settings);
        Object.assign(s.blocks[1].settings, { heading: "Light green wool coat", heading_px_mobile: 20 });
        const [[left, , row]] = check(await measure(page, width, s));
        s.settings.columns_mobile = "2";
        const result = await measure(page, width, s);
        const [[x, y, w], [next, top, second]] = check(result);
        const why = JSON.stringify({ width, full_width, gap, x, y, w, next, top, second });
        assert.equal(top, y, why);
        assert.equal(x, left, why);
        assert.ok(Math.abs(w - (row - space) / 2) < 0.1, why);
        assert.ok(Math.abs(second - w) < 0.1, why);
        assert.ok(Math.abs(next - x - w - space) < 0.1, why);
        assert.ok(Math.abs(next + second - left - row) < 0.1, why);
        if (width < 749) assert.ok(result.cards[1].lines.H3 > 1, why);
        assert.deepEqual(result.cards[1].fonts, [20]);
      }
});

test("mobile sizes follow the ratio and source order in both writing directions", async (t) => {
  const page = await open(t);
  for (const dir of ["ltr", "rtl"])
    for (const [image_ratio, factor] of Object.entries({ portrait: 5 / 4, square: 1, landscape: 10 / 16 })) {
      const s = grid({ image_ratio }, ["standard", "tall", "standard", "wide", "large"]);
      const cards = check(await measure(page, 390, s, dir));
      const [a, b, lone, wide, large] = cards;
      assert.equal(a[1], b[1]);
      assert.equal(a[2], b[2]);
      assert.equal(a[0] > b[0], dir === "rtl");
      assert.equal(lone[0], a[0]);
      assert.equal(lone[2], a[2]);
      assert.ok(lone[1] > a[1] && wide[1] > lone[1] && large[1] > wide[1]);
      for (const [x, , w] of [wide, large]) {
        assert.equal(x, Math.min(a[0], b[0]));
        assert.equal(w, 2 * a[2] + 20);
      }
      for (const [, , w, h] of cards) assert.ok(Math.abs(h - w * factor) <= 1, JSON.stringify(cards));
    }
});

test("long copy grows independently, long words and editor examples stay inside their cells", async (t) => {
  const page = await open(t);
  for (const dir of ["ltr", "rtl"]) {
    const s = grid({}, ["standard", "standard", "standard"]);
    s.blocks[0].settings.text = "<p>" + "Warm layers for cold days. ".repeat(10) + "</p>";
    s.blocks[2].settings.heading = "Winter".repeat(12);
    const result = await measure(page, 390, s, dir);
    const [long, short, word] = check(result);
    assert.ok(long[3] > long[2] && result.cards[0].lines.P > 1);
    assert.equal(short[3], short[2]);
    assert.ok(result.cards[2].lines.H3 > 1 && word[2] === short[2]);
    const [a, b, c] = check(await measure(page, 390, grid({}, []), dir));
    assert.equal(a[1], b[1]);
    assert.equal(a[0] > b[0], dir === "rtl");
    assert.equal(c[0], a[0]);
    assert.ok(c[1] > a[1]);
    assert.equal(c[2], short[2]);
    assert.equal(a[2], a[3]);
  }
});

test("maximum mobile sizes at the largest margin need one track without clipping or shrinking", async (t) => {
  const page = await open(t);
  const s = grid({ gap: "large" }, ["standard", "standard", "wide"]);
  Object.assign(s.blocks[1].settings, {
    eyebrow: "WOW",
    heading: "Winter",
    text: "<p>Warm</p>",
    button_label: "Shop",
    link: "#shop",
    eyebrow_px_mobile: 108,
    heading_px_mobile: 108,
    text_px_mobile: 108,
    button_px_mobile: 108,
  });
  for (const dir of ["ltr", "rtl"]) {
    const result = await measure(page, 320, s, dir, ":root{--page-margin:60px}");
    const [a, b, wide] = check(result);
    assert.equal(a[2], 168);
    assert.equal(b[2], a[2]);
    assert.equal(wide[2], a[2]);
    assert.ok(a[1] < b[1] && b[1] < wide[1]);
    assert.deepEqual(result.cards[1].fonts, [108, 108, 108, 108]);
  }
});

test("only visible mobile text in single cells can require a wider track", async (t) => {
  const page = await open(t);
  const s = grid({ gap: "large" }, ["standard", "tall", "large"]);
  const card = s.blocks[1].settings;
  Object.assign(card, { heading_px: 108, eyebrow_px_mobile: 108, text_px_mobile: 108, button_px_mobile: 108 });
  s.blocks[2].settings.heading_px_mobile = 108;
  for (const [extra, expected] of [
    [{}, 112],
    [{ button_label: "Shop", link: "#shop", show_button: false }, 112],
    [{ eyebrow: "WOW" }, 256],
    [{ text: "<p>Wide</p>" }, 256],
    [{ button_label: "Shop", link: "#shop" }, 256],
  ]) {
    const saved = { ...card };
    Object.assign(card, extra);
    const [a, b, large] = check(await measure(page, 320, s));
    assert.equal(a[2], expected, JSON.stringify(extra));
    assert.equal(b[2], a[2]);
    assert.equal(large[2], 256);
    Object.assign(card, saved);
  }
  card.heading_px_mobile = 108;
  const [a, b] = check(await measure(page, 320, s));
  assert.equal(a[2], 256);
  assert.equal(b[2], 256);
});

test("rich headings and list markers leave room for a wide letter even in the last remaining track", async (t) => {
  const page = await open(t);
  for (const dir of ["ltr", "rtl"]) {
    for (const [width, margin] of [[320, 16], [390, 16], [320, 60]]) {
      const s = grid({ gap: "large" }, ["standard", "tall", "large"]);
      Object.assign(s.blocks[0].settings, {
        text: "<h1>WWW</h1><h2>Winter</h2><ol><li>WWW</li></ol>",
        text_px_mobile: 108,
      });
      const style = ":root{--page-margin:" + margin + "px}";
      const result = await measure(page, width, s, dir, style);
      const [a, b, full] = check(result);
      assert.equal(a[2], full[2]);
      assert.equal(b[2], full[2]);
      assert.ok(result.cards[0].lines.H1 && result.cards[0].lines.LI);
      s.blocks[0].settings.text = "<h2>WWW</h2>";
      check(await measure(page, width, s, dir, style));
    }
  }
});

test("phone heading limits follow the actual room in the row", async (t) => {
  const page = await open(t);
  const s = grid({}, ["standard", "standard"]);
  const sections = [];
  for (let size = 8; size <= 108; size++) {
    s.id = "size-" + size;
    Object.assign(s.blocks[1].settings, { heading_px_mobile: size, heading: "WWW" });
    sections.push(markup(promo, s));
  }
  for (const width of [320, 390]) {
    await screen(page, width, sections.join(""));
    const rows = await page.locator(".valor-promo-grid__items").evaluateAll((grids) =>
      grids.map((grid) => {
        const [a, b] = grid.children;
        return [parseFloat(getComputedStyle(b.querySelector("h3")).fontSize), a.offsetTop === b.offsetTop];
      }),
    );
    assert.equal(rows.length, 101);
    rows.forEach((row, i) => assert.deepEqual(row, [8 + i, width === 390 || 8 + i <= 86]));
  }
});
