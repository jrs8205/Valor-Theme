const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const os = require("node:os");
const { owners, schemas, styles } = require("./theme-sources.cjs");
const { sectionPages, settings, schemaLabel, defaults, sampleImage, model, markup, screen } = require("./section-render.cjs");
const { section: productSection, sample } = require("./product-fixture.cjs");
const { hosts, host, goods, rich, html, sizes } = require("./card-fixture.cjs");
const { read, pixel } = require("./footer-fixture.cjs");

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

test("every ratio choice describes the drawn box or the base of an overlay", async (t) => {
  const page = await open(t);
  const fixed = {
    "blog.image_ratio": ".valor-blog-card__media",
    "collapsible-content.image_ratio": ".valor-collapsible__image",
    "collections.image_ratio": ".valor-collection-card__media",
    "featured-product.media_aspect_ratio": ".valor-product-media__main",
    "image-with-text.height": ".valor-iwt__media",
    "media-grid.image_ratio": ".valor-media-grid__tile",
    "main-product.media_aspect_ratio": ".valor-product-media__main",
    "video.mobile_aspect": ".valor-video__frame--mobile",
    "video-slider.media_aspect_ratio": ".valor-video-slider__slide",
  };
  for (const name of hosts) {
    const field = name === "main-cart" ? "empty_recommendations_image_ratio" : "image_ratio";
    fixed[name + "." + field] = ".valor-card__media";
  }
  const base = {
    "collection-list.image_ratio": ".valor-collection-list-card", // The overlaid title and link can grow the card.
    "promo-grid.image_ratio": ".valor-promo-card", // Copy, minimum height and grid spans can grow the tile.
  };
  const expected = new Set([...Object.keys(fixed), ...Object.keys(base)]);
  for (const [name, fields] of owners()) {
    for (const { id, options = [] } of fields) {
      for (const { value, label } of options) {
        const choice = schemaLabel(label);
        const ratio = choice.match(/(\d+):(\d+)/);
        if (!ratio) continue;
        const key = name + "." + id;
        const selector = fixed[key] || base[key];
        assert.ok(selector, "Unclassified ratio at " + key);
        expected.delete(key);
        const local = { [id]: value };
        if (hosts.includes(name)) {
          await page.setContent(html(host(name, { items: goods(1), local })));
          if (name === "recently-viewed-products") await page.evaluate(showRecentCards);
        } else if (id === "media_aspect_ratio" && name !== "video-slider") {
          const product = sample();
          Object.assign(product.featured_media, { media_type: "image", id: 501 });
          await page.setViewportSize({ width: 390, height: 900 });
          await page.setContent(html(productSection(name, { product, local, types: [] })));
        } else {
          const image = sampleImage(0);
          const resource = { title: "Winter", url: "/winter", image, featured_image: image };
          const extra = { blog: { articles_count: 1, articles: [resource] }, collections: [resource] };
          const own = name === "blog" || name === "collections";
          const section = own ? { id: name, settings: defaults(schemas[name].settings) } : model(name);
          Object.assign(section.settings, local);
          if (name === "collapsible-content" || name === "image-with-text") section.settings.image = image;
          if (name === "video") section.settings.mobile_video_url = { type: "youtube", id: "mobile" };
          await screen(page, name === "video" ? 390 : 1280, markup(name, section, extra),
            own ? styles["sections/" + name + ".liquid"] : "");
        }
        const box = page.locator(selector).first();
        let width, height;
        if (base[key]) {
          const aspect = await box.evaluate((el) => getComputedStyle(el, "::before").aspectRatio);
          [width, height = 1] = aspect.split("/").map(Number);
        } else {
          assert.ok(await box.isVisible(), key + " " + choice);
          ({ width, height } = await box.boundingBox());
        }
        assert.ok(width > 0 && height > 0 && Math.abs(width / height - ratio[1] / ratio[2]) < 0.001,
          key + " " + choice + " drew " + width + " × " + height);
      }
    }
  }
  assert.deepEqual([...expected], []);
});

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

function complementary(items, theme, alignment = "left") {
  return productSection("main-product", {
    types: ["complementary"], local: { info_alignment: alignment },
    extra: { settings: { ...settings, ...theme },
      recommendations: { performed: true, products_count: items.length, products: items } },
  });
}

test("product card title limits preserve the full link name, focus outline and price alignment", async (t) => {
  const page = await open(t);
  const items = goods(2, false);
  const title = "Red & blue winter coat with detachable lining ".repeat(9).trim();
  items[1].title = title;
  for (const limit of [undefined, "1", "2", "3", "4", "full"]) {
    const theme = limit ? { card_title_lines: limit } : {};
    const lines = Number(limit || 2);
    const horizontal = complementary([items[1]], theme);
    const grid = host("featured-collection", { items, theme, local: { columns_desktop: 2, columns_mobile: "2" } });
    await page.setContent(html(grid + horizontal, theme));
    const link = page.getByRole("link", { name: title + " (Sold out)", exact: true });
    assert.equal(await link.count(), 1);
    assert.equal(await page.locator(".valor-card-horizontal").and(page.getByRole("link", { name: /Red & blue winter coat/ })).count(), 1);
    await page.keyboard.press("Tab");
    await link.focus();
    assert.deepEqual(await link.evaluate((a) => [getComputedStyle(a).outlineWidth, getComputedStyle(a).overflow,
      a.querySelector(".visually-hidden").parentElement === a]), ["2px", "visible", true]);
    for (const width of [390, 749, 750, 1280]) {
      await page.setViewportSize({ width, height: 900 });
      const result = await page.evaluate((dir) => {
        document.documentElement.dir = dir;
        const count = (e) => Math.round(e.getBoundingClientRect().height / parseFloat(getComputedStyle(e).lineHeight));
        const prices = [...document.querySelectorAll(".valor-card__price")].map((e) => e.getBoundingClientRect().y);
        return { counts: [...document.querySelectorAll(".valor-card__title,.valor-card-horizontal__title")].map(count), prices };
      }, width === 749 || width === 1280 ? "rtl" : "ltr");
      assert.equal(result.counts[0], lines === 1 ? 1 : 2);
      assert.equal(result.counts.length, 3);
      for (const count of result.counts.slice(1))
        assert.ok(limit === "full" ? count > 4 : count === lines, JSON.stringify({ width, limit, result }));
      assert.equal(result.prices.length, 2);
      assert.equal(result.prices[0], result.prices[1]);
    }
  }
});

test("clamped card titles keep the whole ellipsis and fitting titles stay in place", async (t) => {
  const page = await open(t);
  const items = goods(2, false);
  items[1].title = "Valor Hoodie - Halo Stamp Limited Edition Heavyweight Organic Cotton ".repeat(6).trim();
  const problems = [];
  for (const alignment of ["left", "center", "right"]) for (const lines of [1, 2, 3, 4]) {
    const theme = { card_title_lines: String(lines), card_alignment: alignment, card_alignment_mobile: alignment };
    const grid = host("collection", { items, theme, local: { columns_desktop: 2, columns_mobile: "2" } });
    const horizontal = complementary(items, theme, alignment);
    await page.setContent(html(grid + horizontal, theme));
    for (const width of [390, 749, 750, 1280]) {
      await page.setViewportSize({ width, height: 900 });
      for (const dir of ["ltr", "rtl"]) {
        const results = await page.evaluate(async (dir) => {
          document.documentElement.dir = dir;
          await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
          return [...document.querySelectorAll(".valor-card-title")].map((el) => {
            const position = () => {
              const range = document.createRange();
              range.selectNodeContents(el);
              const box = range.getBoundingClientRect();
              return [box.x - el.getBoundingClientRect().x, box.width, el.getBoundingClientRect().height];
            };
            const { scrollWidth, clientWidth, clientHeight } = el;
            const style = getComputedStyle(el);
            const measured = { alignment: style.textAlign, rows: Math.round(clientHeight / parseFloat(style.lineHeight)),
              clipped: scrollWidth - clientWidth, position: position() };
            el.classList.remove("valor-clamp");
            measured.whole = position();
            el.classList.add("valor-clamp");
            return measured;
          });
        }, dir);
        assert.equal(results.length, 4);
        for (const [i, result] of results.entries()) {
          const fits = i % 2 === 0;
          const bad = fits ? result.position.some((value, j) => value !== result.whole[j]) :
            result.clipped !== 0 || result.rows !== lines || result.whole[2] <= result.position[2];
          if (bad || result.alignment !== ({ left: "start", center: "center", right: "end" })[alignment])
            problems.push({ expected: alignment, lines, width, dir, i, ...result });
        }
      }
    }
  }
  assert.equal(problems.length, 0, JSON.stringify(problems.slice(0, 4)));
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

const swipeHosts = ["featured-collection", "main-cart", "related-products", "recently-viewed-products"];

test("only Left in edge-to-edge mobile rows adds the page margin to the first card and snap points", async (t) => {
  const page = await open(t);
  const failures = [];
  for (const align of ["left", "center", "right"]) {
    for (const [width, margin] of [[390, 0], [390, 16], [600, 28]]) {
      await page.setViewportSize({ width, height: 900 });
      const theme = { ...rich, card_alignment_mobile: align, min_page_margin_mobile: margin };
      const body = swipeHosts.flatMap((name) => [true, false].map((swipe) => host(name, {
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
            const swatch = start(first.querySelector(".valor-card__swatch.is-active"));
            const id = grid.closest(".shopify-section").id;
            if (!id.endsWith("-swipe")) return [id, initial, swatch];
            next.scrollIntoView({ block: "nearest", inline: "start", behavior: "instant" });
            return [id, initial, swatch, start(next)];
          }));
        assert.equal(result.length, swipeHosts.length * 2);
        const gutter = Math.max(16, width * 0.04);
        for (const [id, first, swatch, next] of result) {
          if (align === "left" && swatch !== first) failures.push([id, dir, "swatch", first, swatch]);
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

test("swipe rows keep the released layout and show the whole swatch ring and keyboard outline", async (t) => {
  const page = await open(t, { viewport: { width: 390, height: 900 } });
  const file = "assets/featured-collection.css";
  const current = read(file);
  // With history, compare the complete released stylesheet. In a source archive
  // use the original zero block margins and padding as the layout control.
  const base = process.env.VALOR_SWIPE_BASE;
  if (base) assert.match(base, /^[0-9a-f]{7,40}$/);
  const control = base ? require("node:child_process").execFileSync("git", ["show", base + ":" + file],
    { cwd: path.resolve(__dirname, ".."), encoding: "utf8" }) :
    current + "\n.valor-featured-collection__grid--swipe-mobile { margin-block: 0; padding-block: 0; }";
  const failures = [];
  for (const shape of ["circle", "square", "none"]) for (const quick of [false, true]) {
    for (const align of ["left", "center", "right"]) for (const margin of [0, 16]) {
      const theme = {
        card_alignment_mobile: align, min_page_margin_mobile: margin, show_quick_add: quick,
        show_color_swatches: shape !== "none", product_swatch_shape: shape === "square" ? "square" : "circle",
      };
      const local = { swipe_on_mobile: true, empty_recommendations_swipe_on_mobile: true };
      const body = swipeHosts.map((name) => host(name, { theme, local })).join("") +
        '<section class="shopify-section"><p>After the row</p></section>';
      const source = html(body, theme).replace(current, '</style><style id="row"></style><style>');
      for (const dir of ["ltr", "rtl"]) {
        const label = [shape, quick, align, margin, dir].join(" ");
        await page.setContent(source.replace("<html>", '<html dir="' + dir + '">'));
        await page.evaluate(showRecentCards);
        await page.keyboard.press("Tab");
        const result = await page.evaluate(({ current, control, shape, quick }) => {
          const issues = [];
          const sheet = document.getElementById("row");
          const grids = [...document.querySelectorAll(".valor-featured-collection__grid--swipe-mobile")];
          const rect = (el) => el.getBoundingClientRect();
          // The scrollport itself may grow. Everything in it and following it must stay put.
          const boxes = (css) => {
            sheet.textContent = css;
            return [...document.querySelectorAll(".shopify-section, .valor-card, .valor-card__swatches, " +
              ".valor-card__swatch, .valor-card__quick-add, .valor-card__quick-add-button")].map((el) => {
              const { left, top, width, height } = rect(el);
              return [left, top, width, height];
            });
          };
          const before = boxes(control);
          const after = boxes(current);
          const moved = after.findIndex((box, i) => box.some((n, j) => n !== before[i][j]));
          if (moved >= 0) issues.push(["moved", moved, before[moved], after[moved]]);
          for (const grid of grids) {
            const name = grid.closest(".shopify-section").id;
            const cards = grid.querySelectorAll(".valor-card");
            if (grid.scrollHeight !== grid.clientHeight) issues.push([name, "vertical scroll"]);
            if (grid.scrollWidth <= grid.clientWidth || cards.length < 3) issues.push([name, "missing row"]);
            for (const card of [cards[0], cards[1], cards[cards.length - 1]]) {
              if (card !== cards[0]) card.scrollIntoView({ block: "nearest", inline: "start", behavior: "instant" });
              const clip = rect(grid);
              if (rect(card).left < clip.left - 1 || rect(card).right > clip.right + 1) issues.push([name, "partial card"]);
              if (!!card.querySelector(".valor-card__quick-add") !== quick) issues.push([name, "quick add"]);
              const active = card.querySelector(".valor-card__swatch.is-active");
              if (shape === "none") {
                if (card.querySelector(".valor-card__swatches")) issues.push([name, "unexpected swatches"]);
                continue;
              }
              if (!active || !active.closest(".valor-card__swatches--" + shape)) {
                issues.push([name, "missing selection", shape]);
                continue;
              }
              // Only the window itself may cut off ink at its very edge.
              const check = (el, reach) => {
                const r = rect(el);
                if (r.top - reach < clip.top || r.bottom + reach > clip.bottom ||
                    Math.max(0, r.left - reach) < clip.left || Math.min(innerWidth, r.right + reach) > clip.right)
                  issues.push([name, reach, r.left, r.right, r.bottom, clip.left, clip.right, clip.bottom]);
              };
              if (!getComputedStyle(active).boxShadow.endsWith("0px 0px 0px 2px")) issues.push([name, "ring"]);
              check(active, 2);
              for (const swatch of card.querySelectorAll(".valor-card__swatch")) {
                swatch.focus({ preventScroll: true });
                const css = getComputedStyle(swatch);
                if (!swatch.matches(":focus-visible") || css.outlineWidth !== "2px" || css.outlineOffset !== "3px")
                  issues.push([name, "focus", css.outline]);
                check(swatch, 5);
              }
            }
          }
          return { count: grids.length, issues };
        }, { current, control, shape, quick });
        assert.equal(result.count, swipeHosts.length);
        if (result.issues.length) failures.push([label, ...result.issues.slice(0, 2)]);
      }
    }
  }
  assert.deepEqual(failures.slice(0, 4), [], failures.length + " combinations failed");
});

test("the lower edge of the selected swatch paints the same two pixels with and without swipe", async (t) => {
  const page = await open(t, { viewport: { width: 390, height: 900 } });
  for (const shape of ["circle", "square"]) {
    const theme = { show_color_swatches: true, product_swatch_shape: shape, show_quick_add: false };
    const samples = [];
    for (const swipe of [false, true]) {
      await page.setContent(html(host("recently-viewed-products", { theme, local: { swipe_on_mobile: swipe } }), theme));
      await page.evaluate(showRecentCards);
      const box = await page.locator(".valor-card__swatch.is-active").first().boundingBox();
      const x = Math.round(box.x + box.width / 2), y = Math.round(box.y + box.height);
      samples.push([await pixel(page, x, y), await pixel(page, x, y + 1), await pixel(page, x, y + 2)]);
    }
    // The antialiased edge can be a lighter shade of the ring colour.
    const [inner, outer, background] = samples[0];
    assert.notEqual(inner, background, shape);
    assert.notEqual(outer, background, shape);
    assert.deepEqual(samples[1], samples[0], shape);
  }
});
