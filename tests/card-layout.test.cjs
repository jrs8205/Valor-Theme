const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const os = require("node:os");
const { sectionPages } = require("./section-render.cjs");
const { hosts, host, goods, rich, html, sizes } = require("./card-fixture.cjs");

const open = sectionPages(6000, false);
const columns = [2, 3, 4, 5];
const widths = [390, 750, 800, 990, 1280, 1440];

// Fill each slot from the template. Fetch and insertion are tested separately.
function showRecentCards() {
  for (const root of document.querySelectorAll("[data-recently-viewed-section]")) {
    root.hidden = root.querySelector("[data-recently-viewed-content]").hidden = false;
    const template = root.querySelector("template");
    for (let i = 0; i < 6; i++) root.querySelector("[data-recently-viewed-grid]").append(template.content.cloneNode(true));
  }
}

test("all card hosts and examples keep their default type, pictures and swipe geometry", async (t) => {
  const page = await open(t);
  const rows = {};
  const failures = [];
  for (const details of [false, true]) {
    const theme = details ? rich : { compare_at_price_label: "" };
    const items = goods(6, details);
    const cases = [];
    for (const n of columns) {
      for (const name of [...hosts, "examples"]) {
        const isExample = name === "examples";
        const id = name + "-" + n;
        const local = {
          columns_desktop: n, columns_mobile: "2", show_vendor: details, swipe_on_mobile: false, products_to_show: 6,
          empty_recommendations_columns_desktop: n, empty_recommendations_columns_mobile: "2",
          empty_recommendations_show_vendor: details, empty_recommendations_swipe_on_mobile: false,
          empty_recommendations_products_to_show: 6,
        };
        const section = isExample ? "featured-collection" : name;
        cases.push(host(section, { id, theme, local, items: isExample ? [] : items }));
        if (hosts.indexOf(section) < 3 || section === "main-cart") {
          local.swipe_on_mobile = local.empty_recommendations_swipe_on_mobile = true;
          cases.push(host(section, { id: id + "-swipe", theme, local, items: isExample ? [] : items }));
        }
      }
    }
    await page.setContent(html(cases.join(""), theme));
    await page.evaluate(showRecentCards);
    for (const width of widths) {
      await page.setViewportSize({ width, height: 900 });
      const result = await page.evaluate(() => {
        const metrics = {};
        const issues = [];
        for (const section of document.querySelectorAll(".shopify-section")) {
          const key = section.id.slice("shopify-section-".length);
          const swipe = key.endsWith("-swipe");
          if (swipe && innerWidth >= 750) continue;
          const cards = section.querySelectorAll(".valor-card");
          if (cards.length !== 6) issues.push(key + " cards " + cards.length);
          for (const [i, card] of cards.entries()) {
            const box = card.getBoundingClientRect();
            const style = getComputedStyle(card);
            const grid = card.closest(".valor-collection__grid,.valor-featured-collection__grid");
            const row = metrics[key + "-" + i] = {
              card: [box.left, box.top - grid.getBoundingClientRect().top, box.width, box.height, style.scrollSnapAlign],
            };
            if (swipe && style.scrollSnapAlign !== "start") issues.push(key + " snap");
            if (!swipe && (box.left < -1 || box.right > innerWidth + 1)) issues.push(key + " outside");
            for (const role of ["media", "badge", "title", "subtitle", "vendor", "rating", "price", "price-compare",
              "unit-price", "swatches", "quick-add-button"]) {
              const el = card.querySelector(".valor-card__" + role);
              if (!el || el.hidden) continue;
              const r = el.getBoundingClientRect();
              const css = getComputedStyle(el);
              row[role] = [r.left - box.left, r.top - box.top, r.width, r.height, css.fontSize, css.textAlign, css.justifyContent];
            }
            if (!row.rating && !row.subtitle && Math.abs(row.price[1] - row.title[1] - row.title[3] - 6) > 0.1)
              issues.push(key + " title gap");
            if (row.title[4] !== "15px" || row.price[4] !== "15px") issues.push(key + " type");
            if (key.startsWith("examples") && card.querySelector("a,button,form,valor-view-event")) issues.push(key + " live example");
          }
        }
        return { metrics, issues };
      });
      rows[width + (details ? "-full" : "-plain")] = result.metrics;
      failures.push(...result.issues.map((s) => width + " " + s));
    }
  }
  // Optional measurements for a before/after review in the same engine.
  if (process.env.VALOR_CARD_SNAPSHOT) {
    const name = "valor-cards-" + process.env.VALOR_BROWSER + "-" + path.basename(process.env.VALOR_CARD_SNAPSHOT) + ".json";
    fs.writeFileSync(path.join(os.tmpdir(), name), JSON.stringify(rows));
  }
  assert.deepEqual(failures.slice(0, 10), []);
});

test("embedded style order preserves the grid, compact results and merchant swipe widths", async (t) => {
  const page = await open(t);
  const items = goods(6);
  const cases = hosts.filter((name) => name !== "recently-viewed-products").map((name) =>
    host(name, { items, theme: rich, local: { show_vendor: true } }));
  for (const width of [50, 70, 90]) {
    const local = { swipe_on_mobile: true, mobile_card_width: width };
    cases.push(host("featured-collection", { id: "swipe" + width, items, theme: rich, local }));
  }
  const first = {};
  for (const reverse of [false, true]) {
    await page.setContent(html(cases.join(""), rich, reverse));
    for (const width of [390, 750, 1280]) {
      await page.setViewportSize({ width, height: 900 });
      const result = await page.evaluate(() => {
        const rect = (el) => el.getBoundingClientRect();
        const grid = document.querySelector(".valor-search__grid");
        grid.dataset.gridViewDesktop = "default";
        const gap = getComputedStyle(grid).rowGap;
        grid.dataset.gridViewDesktop = "compact";
        const compact = getComputedStyle(grid).rowGap;
        const swipe = [...document.querySelectorAll('[id^="shopify-section-swipe"]')].map((section) => {
          const strip = section.querySelector(".valor-featured-collection__grid");
          const css = getComputedStyle(strip);
          const available = strip.clientWidth - parseFloat(css.paddingLeft) - parseFloat(css.paddingRight);
          const [a, b] = strip.querySelectorAll(".valor-card");
          return [Math.round(rect(a).width * 100 / available), getComputedStyle(a).scrollSnapAlign,
            Math.round(rect(b).left - rect(a).right - parseFloat(css.columnGap))];
        });
        const layout = [...document.querySelectorAll(".valor-card,.valor-card > div,.valor-card__quick-add-button")].map((el) => {
          const { left, top, width, height } = rect(el);
          const grid = el.closest(".valor-collection__grid,.valor-featured-collection__grid");
          return [grid.closest(".shopify-section").id, left, top - rect(grid).top, width, height];
        });
        return { gap, compact, swipe, layout };
      });
      assert.equal(result.gap, "32px");
      assert.equal(result.compact, width < 750 ? "32px" : "16px");
      if (width < 750) assert.deepEqual(result.swipe, [50, 70, 90].map((w) => [w, "start", 0]));
      if (reverse) assert.deepEqual(result.layout, first[width], String(width));
      else first[width] = result.layout;
    }
  }
});

test("long titles and missing metadata align prices in grids and swipe strips", async (t) => {
  const page = await open(t);
  const items = goods(6);
  items[0].title = "Merino wool coat with detachable lining";
  delete items[1].metafields;
  delete items[1].vendor;
  const wide = items[1].featured_media;
  wide.height = 300;
  wide.src = "data:image/svg+xml;base64," +
    Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="600" height="300"></svg>').toString("base64");
  const theme = { ...rich, card_title_px: 108, card_title_px_mobile: 108 };
  const sections = columns.map((n) => host("featured-collection", {
    id: "n" + n, items, theme, local: { image_ratio: "adapt", columns_desktop: n, swipe_on_mobile: n === 5, show_vendor: true },
  }));
  const mixed = [...items];
  mixed.splice(2, 0, { object_type: "page", title: "About", url: "/about" });
  sections.push(host("search", { items: mixed, theme }), host("collection", { items, theme }));
  await page.setContent(html(sections.join(""), theme));
  for (const width of [1440, 390, 800]) {
    await page.setViewportSize({ width, height: 900 });
    const problems = await page.evaluate(() => {
      const bad = [];
      for (const grid of document.querySelectorAll(".valor-featured-collection__grid,.valor-collection__grid")) {
        const rows = new Map();
        for (const card of grid.querySelectorAll(".valor-card")) {
          const top = card.getBoundingClientRect().top;
          const y = card.querySelector(".valor-card__price").getBoundingClientRect().top;
          if (!rows.has(top)) rows.set(top, y);
          if (Math.abs(rows.get(top) - y) > 1 || card.scrollWidth > card.clientWidth + 1)
            bad.push([grid.closest(".shopify-section").id, rows.get(top), y, card.scrollWidth, card.clientWidth]);
        }
      }
      return bad;
    });
    assert.deepEqual(problems, [], String(width) + " " + JSON.stringify(problems));
  }
});

test("pictures keep their ratio, stars keep their fill and cards contain the largest text", async (t) => {
  const page = await open(t);
  const items = goods(5);
  items[0].vendor = "Averylongvendor";
  items[0].metafields.descriptors.subtitle.value = "Averylongsubtitle";
  const bad = [];
  for (const px of [8, 40, 60, 108]) {
    const theme = { ...rich, show_sale_percentage: true, card_choose_options_text: "Options" };
    for (const role of Object.keys(sizes)) {
      theme["card_" + role + "_px"] = theme["card_" + role + "_px_mobile"] = px;
    }
    const body = ["portrait", "square", "landscape", "adapt"].map((image_ratio) =>
      host("collection", { id: image_ratio, items, theme, local: { image_ratio, show_vendor: true, columns_desktop: 5 } }));
    await page.setContent(html(body.join(""), theme));
    for (const width of [320, 390, 750, 990, 1440]) {
      await page.setViewportSize({ width, height: 900 });
      const issues = await page.evaluate((px) => {
        const failures = [];
        const rect = (el) => el.getBoundingClientRect();
        for (const card of document.querySelectorAll(".valor-card")) {
          const media = card.querySelector(".valor-card__media");
          const m = rect(media);
          const ratio = card.closest(".shopify-section").id.split("-").pop();
          const expected = { portrait: 0.8, square: 1, landscape: 4 / 3, adapt: 0.8 }[ratio];
          if (Math.abs(m.height - m.width / expected) > 1) failures.push(["ratio", ratio, m.width, m.height]);
          const badge = card.querySelector(".valor-card__badge");
          if (badge) {
            const b = rect(badge);
            const css = getComputedStyle(badge);
            if (css.overflow !== "hidden" || Math.abs(parseFloat(css.fontSize) - Math.min(px, m.width / 5)) > 0.1 ||
              b.left < m.left || b.right > m.right + 1 || b.bottom > m.bottom + 1 ||
              badge.scrollHeight > badge.clientHeight + 1 || badge.scrollWidth > badge.clientWidth + 1)
              failures.push(["badge", ratio, m.width, b.width, b.height, badge.scrollHeight, badge.textContent.trim()]);
          }
          const stars = card.querySelector(".valor-card__rating-stars");
          if (Math.abs(rect(stars.lastElementChild).width - rect(stars).width * 0.9) > 1 ||
            stars.scrollWidth > stars.clientWidth + 1 || rect(stars).width > m.width + 1)
            failures.push(["stars", m.width, rect(stars).width, stars.scrollWidth]);
          if (card.scrollWidth > card.clientWidth + 1 || rect(card).right > innerWidth + 1)
            failures.push(["overflow", card.scrollWidth, card.clientWidth,
              [...card.querySelectorAll("*")].filter((el) => el.clientWidth && el.scrollWidth > el.clientWidth + 1)
                .map((el) => [el.className, el.scrollWidth, el.clientWidth])]);
        }
        return failures;
      }, px);
      if (issues.length) bad.push([width, px, ...issues.slice(0, 3)]);
    }
  }
  assert.deepEqual(bad.slice(0, 5), []);
});

test("a rating moves below its stars before splitting words and keeps the chosen alignment", async (t) => {
  const page = await open(t);
  const items = goods(4);
  const failures = [];
  for (const align of ["left", "center", "right"]) {
    const theme = {
      ...rich, card_rating_px: 24, card_rating_px_mobile: 24, card_alignment: align, card_alignment_mobile: align,
    };
    const body = [4, 2].map((n) => host("featured-collection", {
      id: "cols" + n, items, theme, local: { columns_desktop: n, columns_mobile: "2", swipe_on_mobile: false },
    }));
    await page.setContent(html(body.join(""), theme));
    for (const width of [390, 1280]) {
      await page.setViewportSize({ width, height: 900 });
      const issues = await page.evaluate((align) => {
        const bad = [];
        const anchor = (r) => align === "left" ? r.left : align === "right" ? r.right : (r.left + r.right) / 2;
        for (const section of document.querySelectorAll(".shopify-section")) {
          const row = section.querySelector(".valor-card__rating");
          const stars = row.querySelector(".valor-card__rating-stars").getBoundingClientRect();
          const label = row.querySelector(".valor-card__rating-text");
          const text = label.getBoundingClientRect();
          if (innerWidth === 1280 && section.id.endsWith("cols2")) {
            if (text.left < stars.right || text.top >= stars.bottom) bad.push("wide rating split");
            continue;
          }
          if (text.top < stars.bottom) bad.push("beside stars");
          for (const box of [stars, text]) {
            if (Math.abs(anchor(box) - anchor(row.getBoundingClientRect())) > 1) bad.push("misaligned");
          }
          const range = document.createRange();
          for (const word of label.textContent.matchAll(/\S+/g)) {
            range.setStart(label.firstChild, word.index);
            range.setEnd(label.firstChild, word.index + word[0].length);
            if (range.getClientRects().length !== 1) bad.push("split " + word[0]);
          }
        }
        return bad;
      }, align);
      if (issues.length) failures.push([width, align, ...new Set(issues)]);
    }
  }
  assert.deepEqual(failures, []);
});

test("only Left in edge-to-edge mobile rows adds the page margin to the first card and snap points", async (t) => {
  const page = await open(t);
  const rows = ["featured-collection", "main-cart", "related-products", "recently-viewed-products"];
  const failures = [];
  for (const align of ["left", "center", "right"]) {
    for (const [width, margin] of [[390, 16], [600, 28]]) {
      await page.setViewportSize({ width, height: 900 });
      const theme = { ...rich, card_alignment_mobile: align, min_page_margin_mobile: margin };
      const body = rows.flatMap((name) => [true, false].map((swipe) => host(name, {
        theme, id: name + (swipe ? "-swipe" : "-grid"),
        local: { swipe_on_mobile: swipe, empty_recommendations_swipe_on_mobile: swipe },
      }))).join("");
      for (const dir of ["ltr", "rtl"]) {
        await page.setContent(html(body, theme).replace("<html>", '<html dir="' + dir + '">'));
        await page.evaluate(showRecentCards);
        const result = await page.locator(".valor-featured-collection__grid").evaluateAll((grids) =>
          grids.map((grid) => {
            const [first, next] = grid.querySelectorAll(".valor-card");
            const start = (el) => {
              const rect = el.getBoundingClientRect();
              return document.dir === "rtl" ? innerWidth - rect.right : rect.left;
            };
            const initial = start(first);
            const id = grid.closest(".shopify-section").id;
            if (!id.endsWith("-swipe")) return [id, initial];
            next.scrollIntoView({ block: "nearest", inline: "start", behavior: "instant" });
            return [id, initial, start(next)];
          }));
        assert.equal(result.length, rows.length * 2);
        const gutter = Math.max(16, width * 0.04);
        for (const [id, first, next] of result) {
          if (id.endsWith("-grid")) {
            const expected = margin + (/featured-collection|main-cart/.test(id) ? gutter : 0);
            if (Math.abs(first - expected) > 1) failures.push([id, width, dir, align, expected, first]);
            continue;
          }
          const expected = align === "left" ? margin : 0;
          const snap = align === "left" ? margin : dir === "rtl" ? gutter : 0;
          if (Math.abs(first - expected) > 1 || Math.abs(next - snap) > 1)
            failures.push([id, width, dir, align, expected, first, snap, next]);
        }
      }
    }
  }
  assert.deepEqual(failures.slice(0, 10), []);
});
