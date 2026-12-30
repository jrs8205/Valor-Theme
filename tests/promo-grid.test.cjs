const { test } = require("node:test");
const assert = require("node:assert/strict");
const { markup, model, schemas, screen, sectionPages, renderString, settings } = require("./section-render.cjs");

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

test("two equal mobile tracks keep both outer edges, independent pixel gaps and ordinary text sizes", async (t) => {
  const page = await open(t);
  for (const width of [320, 390, 749])
    for (const full_width of [false, true])
      for (const space of [0, 4, 20, 40]) {
        const s = grid({ column_gap_mobile: space, full_width, columns_mobile: "1" });
        Object.assign(s.blocks[0].settings, model(promo).blocks[0].settings);
        Object.assign(s.blocks[1].settings, { heading: "Light green wool coat", heading_px_mobile: 20 });
        const [[left, , row]] = check(await measure(page, width, s));
        s.settings.columns_mobile = "2";
        const result = await measure(page, width, s);
        const [[x, y, w], [next, top, second]] = check(result);
        const why = JSON.stringify({ width, full_width, space, x, y, w, next, top, second });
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
  const s = grid({ column_gap_mobile: 32 }, ["standard", "standard", "wide"]);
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
  const s = grid({ column_gap_mobile: 32 }, ["standard", "tall", "large"]);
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
      const s = grid({ column_gap_mobile: 32 }, ["standard", "tall", "large"]);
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

const cards = (n) => Array(n).fill("standard");
const near = (a, b, why = "") => assert.ok(Math.abs(a - b) < 0.1, why + " " + a + " vs " + b);
const items = ".valor-promo-grid__items";

test("the two gap ranges replace the old select and the layout choices have local help", () => {
  const section = schemas[promo];
  const fields = Object.fromEntries(section.settings.map((f) => [f.id, f]));
  assert.equal(fields.gap, undefined);
  for (const suffix of ["", "_mobile"]) {
    const id = "column_gap" + suffix;
    assert.deepEqual(fields[id], { type: "range", id, label: "t:labels.gap_between_cards" + suffix,
      min: 0, max: 40, step: 1, unit: "px", default: 20 });
  }
  for (const [id, value] of Object.entries({ row_alignment: "left", show_full_rows_only: false, show_pause_button: true })) {
    const field = fields[id];
    assert.equal(field.type, id === "row_alignment" ? "select" : "checkbox");
    assert.equal(field.default, value);
    assert.match(field.info, /^t:sections\.promo_grid\./);
  }
  assert.deepEqual(fields.row_alignment.options, fields.heading_alignment.options);
  const block = section.blocks[0].settings;
  assert.deepEqual(block[block.findIndex((f) => f.id === "image") + 1],
    { type: "video", id: "video", label: "t:sections.video.video" });
});

test("horizontal and vertical gaps stay in pixels with independent desktop and phone choices", async (t) => {
  const page = await open(t);
  for (const root of [16, 13.6]) for (const width of [390, 1440]) for (const space of [0, 4, 20, 40]) {
    const s = grid({ columns_desktop: 2, column_gap: width === 1440 ? space : 7,
      column_gap_mobile: width === 390 ? space : 8, image_ratio: "portrait" }, cards(4));
    const [a, b, c] = check(await measure(page, width, s, "ltr", "html{font-size:" + root + "px}"));
    near(b[0] - a[0] - a[2], space);
    near(c[1] - a[1] - a[3], space);
  }
});

function releasedSection() {
  const base = process.env.VALOR_PROMO_BASE;
  if (!base) return null;
  assert.match(base, /^[0-9a-f]{7,40}$/);
  return require("node:child_process").execFileSync("git", ["show", base + ":sections/promo-grid.liquid"],
    { cwd: require("node:path").resolve(__dirname, ".."), encoding: "utf8" });
}

test("3.1.0 at 320–1920: only the four-column portrait band borrowing the 20px gap gets narrower", async (t) => {
  const page = await open(t);
  const { read, stylesheetOf } = require("./footer-fixture.cjs");
  const file = "sections/promo-grid.liquid";
  // Compare the full released template and styles when history is available.
  // Source archives keep the original Medium gap and portrait minimum as the control.
  const base = releasedSection();
  const source = base || read(file);
  const css = stylesheetOf(file);
  const old = source.match(/{% stylesheet %}([\s\S]*?){% endstylesheet %}/)[1] +
    (base ? "" : ".valor-promo-grid__items{--promo-gap:1.25rem}@media(min-width:990px){.valor-promo-card--ratio-portrait{min-width:14.4rem}}");
  const sections = ["portrait", "square", "landscape"].map((image_ratio) =>
    grid({ image_ratio, columns_desktop: 4 }, cards(5)));
  const current = sections.map((s) => markup(promo, s)).join("");
  const before = sections.map((s) => {
    const section = { ...s, settings: { ...s.settings, gap: "medium" } };
    return '<div class="shopify-section">' + renderString(source, { section, settings }) + "</div>";
  }).join("");
  await screen(page, 1440, current);
  const result = await page.evaluate(async ({ before, old, css }) => {
    const doc = document.head.innerHTML;
    const current = document.body.innerHTML;
    if (!doc.includes(css)) throw Error("Missing section stylesheet");
    const make = async (head, body) => {
      const frame = document.createElement("iframe");
      frame.style.cssText = "position:absolute;width:320px;border:0;height:30000px;left:0;top:0";
      const loaded = new Promise((resolve) => frame.onload = resolve);
      frame.srcdoc = "<!doctype html><head>" + head + "</head><body>" + body + "</body>";
      document.body.append(frame);
      await loaded;
      return frame;
    };
    const control = await make(doc.replace(css, () => old), before);
    const actual = await make(doc, current);
    const grids = (frame) => [...frame.contentDocument.querySelectorAll(".valor-promo-grid__items")];
    const a = grids(control), b = grids(actual);
    const band = [];
    if (a.length !== 3 || b.length !== 3) return { count: [a.length, b.length] };
    for (let w = 320; w <= 1920; w++) {
      control.style.width = actual.style.width = w + "px";
      for (let i = 0; i < a.length; i++) {
        const rects = (g) => [...g.children].map((c) => c.getBoundingClientRect());
        const x = rects(a[i]), y = rects(b[i]);
        const borrowed = !i && w >= 990 && x[1].left - x[0].right < 20;
        if (borrowed) {
          band.push(w);
          const track = x[1].left - x[0].left - 20;
          if (y.some((r, k) => Math.abs(r.width - track) > 0.1 || r.left !== x[k].left ||
              (k && k < 4 && r.left - y[k - 1].right !== 20))) return { w, track, x, y };
        } else if (x.some((r, k) => r.left !== y[k].left || r.top - x[0].top !== y[k].top - y[0].top ||
            r.width !== y[k].width || r.height !== y[k].height)) return { w, i, x, y };
      }
    }
    return [band[0], band.at(-1), band.length];
  }, { before, old, css });
  // 0.92W - 40 contains four 212.4px tracks at 1033px and four 230.4px tracks at 1111px.
  assert.deepEqual(result, [1033, 1110, 78]);
});

test("all ratios stay inside the grid at the portrait threshold with every column count", async (t) => {
  const page = await open(t);
  const cases = [];
  for (const full_width of [false, true]) for (const column_gap of [0, 20, 40])
    for (const columns_desktop of [2, 3, 4]) for (const image_ratio of ["portrait", "square", "landscape"]) {
      const s = grid({ full_width, column_gap, columns_desktop, image_ratio }, cards(5));
      s.id = "bounds-" + cases.length;
      cases.push(s);
    }
  await screen(page, 990, cases.map((s) => markup(promo, s)).join(""));
  for (const width of [990, 1050, 1440]) {
    await page.setViewportSize({ width, height: 900 });
    const failures = await page.locator(items).evaluateAll((grids) => grids.flatMap((grid) => {
      const { left, right } = grid.getBoundingClientRect();
      const style = getComputedStyle(grid);
      const inset = parseFloat(style.paddingLeft);
      const track = parseFloat(style.gridTemplateColumns);
      return [...grid.children].flatMap((card) => {
        const r = card.getBoundingClientRect();
        return r.left >= left + inset - 0.1 && r.right <= right - inset + 0.1 && Math.abs(r.width - track) < 0.1
          ? [] : [[grid.closest(".shopify-section").id, r.x, r.right, track]];
      });
    }));
    assert.deepEqual(failures, [], String(width) + JSON.stringify(failures.slice(0, 2)));
  }
});

test("full width keeps the header inset and reaches both edges with true 4:5 pictures", async (t) => {
  const page = await open(t);
  const s = grid({ full_width: true, image_ratio: "portrait", heading: "Heading", text: "<p>Body</p>",
    column_gap: 4, column_gap_mobile: 4, columns_desktop: 4 }, cards(4));
  for (const b of s.blocks) Object.assign(b.settings, { heading_px: 17, heading_px_mobile: 14 });
  for (const width of [320, 390, 768, 1430, 1440, 1910, 1920]) {
    const row = check(await measure(page, width, s));
    const n = width < 750 ? 2 : width === 768 ? 3 : 4;
    near(row[0][0], 0);
    near(row[n - 1][0] + row[n - 1][2], width);
    for (const [,, w, h] of row) {
      near(w, (width + 4) / n - 4);
      near(h, w * 1.25);
    }
    for (const selector of [".valor-promo-grid__heading", ".valor-promo-grid__text"])
      assert.ok((await page.locator(selector).boundingBox()).x >= 16);
  }
});

test("a single phone card takes both columns, even with no link or media", async (t) => {
  const page = await open(t);
  for (const full_width of [false, true]) {
    const s = grid({ full_width }, cards(1));
    const [a] = check(await measure(page, 390, s));
    near(a[2], full_width ? 390 : 326);
    assert.equal(await page.locator("article svg").count(), 1);
    assert.equal(await page.locator("article a").count(), 0);
  }
  const empty = grid({}, []);
  assert.doesNotMatch(markup(promo, empty), /valor-promo-grid__items|<article/);
  assert.match(markup(promo, { ...empty, settings: { ...empty.settings, heading: "Title" } }), /<h2/);
});

test("only one short desktop row moves, in reading order, by actual tracks and card spans", async (t) => {
  const page = await open(t);
  for (const dir of ["ltr", "rtl"]) for (const [width, types, movable, heading_px] of [
    [1440, cards(3), true], [1440, cards(4), false], [1440, cards(5), false],
    [768, cards(2), true, 17], [768, cards(3), false, 17], [768, cards(4), false, 17],
    [1440, ["wide", "standard"], true], [1440, ["tall", "large"], true],
    [1440, ["large", "wide"], false], [768, ["wide", "standard"], false, 38],
    [390, cards(3), false],
  ]) {
    const s = grid({ columns_desktop: 4, full_width: width === 768, column_gap: 4 }, types);
    if (heading_px) for (const b of s.blocks) b.settings.heading_px = heading_px;
    const start = check(await measure(page, width, s, dir));
    const left = Math.min(...start.map((c) => c[0]));
    const right = Math.max(...start.map((c) => c[0] + c[2]));
    const space = dir === "rtl" ? left - (width - right) : width - right - left;
    if (movable) assert.ok(space > 0);
    if (types.length === 3 && movable) {
      const row = check(await measure(page, width, grid(s.settings, cards(4)), dir));
      assert.deepEqual(start, row.slice(0, 3));
    }
    for (const align of ["center", "right"]) {
      s.settings.row_alignment = align;
      const after = check(await measure(page, width, s, dir));
      if (!movable) assert.deepEqual(after, start);
      for (const [i, card] of after.entries()) {
        const shift = (dir === "rtl" ? -1 : 1) * (align === "center" ? 0.5 : 1);
        near(card[0], start[i][0] + (movable ? shift * space : 0), [width, types, align, dir]);
        assert.deepEqual(card.slice(1), start[i].slice(1));
      }
    }
  }
});

test("complete rows follow configured columns even when fewer fit, with a short first row retained", async (t) => {
  const page = await open(t);
  for (const [n, columns_desktop, desktop, phone] of [[5, 4, 4, 4], [8, 4, 8, 8],
    [7, 3, 6, 6], [3, 4, 3, 2], [1, 4, 1, 1]]) {
    const s = grid({ show_full_rows_only: true, columns_desktop }, cards(n));
    await screen(page, 1440, markup(promo, s));
    for (const [width, count] of [[1440, desktop], [768, desktop], [390, phone]]) {
      await page.setViewportSize({ width, height: 900 });
      assert.equal(await page.locator("article:visible").count(), count, [width, n].join());
    }
  }
  for (const size of sizes) {
    const s = grid({ show_full_rows_only: size !== "standard", columns_desktop: 4 }, [...cards(4), size]);
    for (const width of [1440, 390]) {
      await screen(page, width, markup(promo, s));
      assert.equal(await page.locator("article:visible").count(), 5);
    }
  }
});

test("hidden editor cards remain editable but their huge headings and lists cannot reduce visible columns", async (t) => {
  const page = await open(t);
  const s = grid({ columns_desktop: 4, show_full_rows_only: true, image_ratio: "portrait" }, cards(5));
  for (const b of s.blocks) b.settings.heading_px = 17;
  const last = s.blocks.at(-1);
  last.shopify_attributes = 'data-shopify-editor-block="last"';
  Object.assign(last.settings, { heading_px: 108, heading_px_mobile: 108, text_px_mobile: 108,
    text: "<h1>WW</h1><ol><li>WWW</li></ol>" });
  for (const width of [320, 768, 1050]) {
    const expected = check(await measure(page, width, { ...s, blocks: s.blocks.slice(0, 4) }));
    await screen(page, width, markup(promo, s, { request: { design_mode: true } }));
    const hidden = page.locator("[data-shopify-editor-block]");
    assert.equal(await hidden.count(), 1);
    assert.ok(await hidden.isHidden());
    const actual = await page.locator("article:visible").evaluateAll((nodes) => nodes.map((node) => {
      const { x, y, width, height } = node.getBoundingClientRect();
      return [x, y, width, height];
    }));
    assert.deepEqual(actual, expected);
  }
});

test("edge-to-edge two-column phones contain large rich headings and list markers", async (t) => {
  const page = await open(t);
  const s = grid({ full_width: true, column_gap_mobile: 40 }, cards(2));
  Object.assign(s.blocks[0].settings, { text: "<h1>WWW</h1><ol><li>WWW</li></ol>", text_px_mobile: 108 });
  for (const dir of ["ltr", "rtl"]) for (const width of [320, 390]) {
    const [a] = check(await measure(page, width, s, dir));
    assert.equal(a[2], width);
    const marker = await page.locator("li").evaluate((li) => {
      const style = getComputedStyle(li);
      const box = li.getBoundingClientRect();
      return (style.direction === "rtl" ? innerWidth - box.right : box.left) / parseFloat(style.fontSize);
    });
    assert.ok(marker >= 1);
  }
});

function picturedGrid(options, size = "standard", count = 2) {
  const section = grid({ full_width: true, columns_desktop: 2, ...options }, Array(count).fill(size));
  Object.assign(section, { location: "template", index: 1 });
  for (const [i, block] of section.blocks.entries()) {
    block.settings.image = { src: "https://promo.test/" + i, width: 3600, height: 3600 };
    block.settings.heading_px = 17;
  }
  return section;
}

test("the grid style is trimmed, picture addresses escape query strings and only lazy cards use auto", () => {
  const s = picturedGrid({ row_alignment: "center", columns_desktop: 4 });
  s.blocks[0].settings.heading_px = 38;
  const html = markup(promo, s, { imageUrl: (image, { width }) => image.src + "?a=1&w=" + width });
  const style = html.match(/class="valor-promo-grid__items[^"]*"\s+style="([^"]+)"/)[1];
  assert.equal(style, style.trim());
  assert.doesNotMatch(style, /[\r\n]|\s{2}/);
  assert.match(style, /--promo-shift: 0\.5;/);
  assert.match(style, /--promo-tablet-wide: 1 \/ -1;/);
  assert.match(html, /src="https:\/\/promo\.test\/0\?a=1&amp;w=900"/);
  assert.doesNotMatch(html, /\?a=1&w=/);
  const sizes = [...html.matchAll(/ sizes="([^"]+)"/g)].map((m) => m[1]);
  assert.equal(sizes.length, 2);
  assert.ok(!sizes[0].startsWith("auto"));
  assert.equal(sizes[1], "auto, " + sizes[0]);
});

// Remove auto before parsing so the lazy card must use the same fallback as the eager one.
// Distinct URLs keep a cached larger candidate from masking the next choice.
async function imageChoices(t, ratio, theme = settings) {
  const page = await open(t, { deviceScaleFactor: ratio });
  let id = 0;
  const requests = new Set();
  await page.route("https://promo.test/**", (route) => {
    requests.add(route.request().url());
    const width = new URL(route.request().url()).searchParams.get("w");
    return route.fulfill({ contentType: "image/svg+xml",
      body: '<svg xmlns="http://www.w3.org/2000/svg" width="' + width + '" height="' + width + '"/>' });
  });
  return async (width, section, source) => {
    id++;
    const imageUrl = (image, options) => image.src + "/" + id + "?w=" + options.width;
    let html = markup(promo, section, { imageUrl, settings: theme });
    if (source) html = '<div class="shopify-section">' + renderString(source, { section, settings }) + "</div>";
    const style = theme === settings ? "" : ":root{--page-margin:" + theme.min_page_margin_mobile + "px}";
    await screen(page, width, html.replaceAll('sizes="auto, ', 'sizes="'), style);
    const images = page.locator("article img");
    const result = [];
    for (const image of await images.all()) {
      await image.scrollIntoViewIfNeeded();
      const card = await image.evaluate(async (img) => {
        await img.decode();
        return { url: img.currentSrc, width: img.closest("article").getBoundingClientRect().width,
          loading: img.loading, offered: img.srcset.split(",").map((c) => parseInt(c.split(" ").at(-1))) };
      });
      assert.ok(requests.has(card.url), card.url);
      result.push({ ...card, chosen: Number(new URL(card.url).searchParams.get("w")) });
    }
    assert.deepEqual(result.map((r) => r.loading), section.blocks.map((_, i) => i ? "lazy" : "eager"));
    return result;
  };
}

for (const ratio of [1, 2]) {
  test("eager and lazy full-width pictures follow columns, spans and reduced tracks at " + ratio + "x", async (t) => {
    const choices = await imageChoices(t, ratio);
    const errors = [];
    for (const [width, columns_desktop, size, gap] of [
      [1920, 2, "standard"], [1920, 4, "wide"], [1440, 2, "tall"], [1920, 2, "large"],
      [1440, 3, "wide"], [768, 4, "standard"], [990, 4, "large", 40], [1920, 4, "standard", 0],
    ]) {
      const section = picturedGrid({ columns_desktop, column_gap: gap ?? 20 }, size);
      for (const card of await choices(width, section)) {
        const needed = Math.min(3000, card.width * ratio);
        assert.equal(card.offered.at(-1), 3000);
        if (width === 1920 && ((size === "standard" && columns_desktop === 2) || size === "wide")) {
          assert.equal(card.width, 950);
          assert.equal(card.chosen, 1000 * ratio);
        }
        if (card.chosen !== card.offered.find((w) => w >= needed))
          errors.push([width, columns_desktop, size, card.loading, needed, card.chosen]);
      }
    }
    assert.deepEqual(errors, []);
  });

  test("a two-column phone takes the smallest covering picture at " + ratio + "x", async (t) => {
    const choices = await imageChoices(t, ratio);
    for (const [options, size, count] of [[{}, "standard", 2], [{ columns_mobile: "1" }, "standard", 2],
      [{}, "wide", 2], [{}, "standard", 1]]) {
      const s = picturedGrid({ column_gap_mobile: 4, ...options }, size, count);
      for (const card of await choices(390, s)) {
        assert.equal(card.chosen, card.offered.find((w) => w >= card.width * ratio), card.loading);
        if (card.width === 193) assert.equal(card.chosen, ratio === 1 ? 240 : 400);
      }
    }
  });

  test("page-width half rows at 1440 and 1920 retain the release requests at " + ratio + "x", async (t) => {
    const choices = await imageChoices(t, ratio);
    const source = releasedSection();
    for (const width of [1440, 1920]) for (const [columns_desktop, size] of [[2, "standard"], [4, "wide"]]) {
      const s = picturedGrid({ full_width: false, gap: "medium", columns_desktop }, size);
      const actual = await choices(width, s);
      const old = source ? await choices(width, s, source) : null;
      assert.deepEqual(actual.map((card) => card.chosen), [650 * ratio, 650 * ratio]);
      if (old) assert.deepEqual(actual.map((card) => card.chosen), old.map((card) => card.chosen));
    }
  });
}

test("a single-track preview and a wide picture use their own lists as headings change the track count", async (t) => {
  const choices = await imageChoices(t, 1);
  const s = picturedGrid({ columns_desktop: 4, image_ratio: "portrait" });
  const first = s.blocks[0].settings;
  first.video = { preview_image: first.image };
  first.image = null;
  s.blocks[1].settings.card_size = "wide";
  for (const [width, heading, text, expected] of [
    [1920, 17, "", [650, 1000]],
    [1030, 17, "<h2>Title</h2>", [400, 900]],
    [768, 38, "", [400, 900]],
    [390, 17, "", [240, 400]],
  ]) {
    Object.assign(first, { heading_px: heading, text });
    const actual = await choices(width, s);
    assert.deepEqual(actual.map((card) => card.chosen), expected, width + "px");
  }
});

test("a page cap reduces small cards and a full-row fallback stays within the released download", async (t) => {
  const choices = await imageChoices(t, 1);
  for (const [columns_desktop, size, expected] of [[4, "standard", 400], [2, "wide", 650]]) {
    const s = picturedGrid({ full_width: false, columns_desktop }, size);
    const actual = await choices(1920, s);
    assert.deepEqual(actual.map((card) => card.chosen), [expected, expected]);
  }
});

test("the phone fallback follows the smaller inset needed by a large rich heading", async (t) => {
  const choices = await imageChoices(t, 2.25, { ...settings, min_page_margin_mobile: 60 });
  const s = picturedGrid({ full_width: false });
  Object.assign(s.blocks[0].settings, { text: "<h1>W</h1>", text_px_mobile: 108 });
  for (const card of await choices(320, s)) {
    assert.equal(card.width, 195);
    assert.equal(card.chosen, 650);
  }
});
