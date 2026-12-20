const test = require("node:test");
const assert = require("node:assert/strict");
const { writeFileSync } = require("node:fs");
const { tmpdir } = require("node:os");
const { join } = require("node:path");
const { read, schemaOf, stylesheetOf } = require("./footer-fixture.cjs");
const { defaults, collectionBlocks, sampleImage, markup, sectionPages, settings, render, pagination, schemaLabel } =
  require("./section-render.cjs");

const open = sectionPages(4000, false);
const widths = [390, 749, 750, 989, 990, 1280, 1440];
const alignments = ["left", "center", "right"];
const fields = schemaOf("sections/collections.liquid").settings;
const field = (id) => fields.find((s) => s.id === id);
const grid = ".valor-collections-page__grid";
const homeGrid = ".valor-collection-list__grid";
const long = "Warm layers and winter essentials for long days outside in the northern mountains";

function items(count) {
  return Array.from({ length: count }, (_, i) => ({
    title: ["Winter", "Shoes", "Tops", "Bags", "Coats"][i % 5], url: "/collections/c" + i,
    all_products_count: i, products_count: 7, image: null,
    featured_image: { ...sampleImage(i), alt: 'Photo "A" & B', presentation: { focal_point: "75% 30%" } },
  }));
}

function list({ id = "list", local = {}, data = items(1), index = 1, translations, paginate } = {}) {
  const section = { id, settings: { ...defaults(fields), ...local }, location: "template", index };
  return markup("collections", section, { collections: data, translations, paginate });
}

function home({ id = "home", local = {}, index = 1, blocks = collectionBlocks(5), theme = {} } = {}) {
  const section = { id, location: "template", index, blocks,
    settings: { ...defaults(schemaOf("sections/collection-list.liquid").settings), ...local } };
  return markup("collection-list", section, { settings: { ...settings, ...theme } });
}

// Include only the styles used by the section under test. Embedded styles can arrive in either order.
function html(body, name = "collections", reverse = false) {
  const file = "sections/" + name + ".liquid";
  const source = read(file);
  const snippets = name === "collections" ? ["section-prose", "pagination"] : ["section-copy", "collection-heading", "action-label"];
  if (source.includes("render 'collection-card'")) snippets.push("collection-card");
  const embedded = [file, ...snippets.map((s) => "snippets/" + s + ".liquid")].map(stylesheetOf);
  const assets = [...source.matchAll(/'([\w-]+\.css)' \| asset_url \| stylesheet_tag/g)].map(([, f]) => read("assets", f));
  const css = [read("assets/critical.css"), ...(reverse ? embedded.reverse() : embedded), ...assets].join("\n");
  return "<!doctype html><html><head>" + render("snippets/css-variables.liquid", { settings }) +
    "<style>" + css + "</style></head><body>" + body + "</body></html>";
}

test("Collections list keeps the translated heading and offers just one optional introduction", () => {
  assert.equal(field("title").type, "inline_richtext");
  assert.equal(field("text")?.type, "richtext");
  assert.ok(!("default" in field("text")));
  assert.equal(fields.filter((s) => s.type === "richtext").length, 1);
  for (const id of ["heading_alignment", "text_alignment", "card_title_alignment", "card_text_alignment", "empty_alignment"]) {
    const choices = id === "text_alignment" ? ["heading", ...alignments] : alignments;
    assert.deepEqual(field(id).options.map((o) => o.value), choices);
    assert.equal(field(id).default, id === "empty_alignment" ? "center" : choices[0]);
  }
  for (const f of fields.filter((s) => s.id)) {
    if (["text_alignment", "text_px", "text_px_mobile"].includes(f.id))
      assert.equal(f.visible_if, "{{ section.settings.text != blank }}");
    else assert.ok(!f.visible_if, f.id);
    assert.ok(schemaLabel(f.label), f.id);
  }
  assert.equal(schemaLabel(field("text_alignment").options[0].label), "Same as heading");
  for (const role of ["heading", "text", "card_title", "card_count", "empty_text"]) {
    const start = fields.indexOf(field(role + "_px"));
    assert.equal(fields[start + 1].id, role + "_px_mobile");
  }
});

async function measure(page, name, cases) {
  const body = cases.map(name === "collections" ? list : home).join("");
  const source = html(body, name);
  const rows = [];
  for (const width of widths) {
    await page.setViewportSize({ width, height: 900 });
    await page.setContent(source);
    const data = await page.locator(".shopify-section").evaluateAll((sections, name) => sections.map((section) => {
      const top = section.getBoundingClientRect().top;
      const box = (el) => {
        if (!el) return null;
        const r = el.getBoundingClientRect();
        const s = getComputedStyle(el);
        return { x: r.x, y: r.top - top, w: r.width, h: r.height, size: parseFloat(s.fontSize),
          line: s.lineHeight, color: s.color, weight: s.fontWeight, background: s.backgroundImage,
          align: s.textAlign, transform: s.transform, snap: s.scrollSnapType, scroll: el.scrollWidth };
      };
      const lines = (el) => {
        const range = document.createRange();
        range.selectNodeContents(el);
        return range.getClientRects().length;
      };
      const find = (selector) => section.querySelector(selector);
      const grid = find(name === "collections" ? ".valor-collections-page__grid" : ".valor-collection-list__grid");
      const heading = find("h1, .valor-collection-heading__title");
      return {
        id: section.id.slice("shopify-section-".length), section: box(section), grid: box(grid),
        heading: box(heading), lines: lines(heading), empty: box(find(".valor-collections-page__empty")),
        actions: [...section.querySelectorAll(".valor-collection-heading__action")].map(box), pager: box(find("nav")),
        cards: [...(grid?.querySelectorAll("a") || [])].map((a) => {
          const title = a.querySelector("h2, h3");
          const media = a.firstElementChild;
          return { card: box(a), media: box(media), image: box(media.firstElementChild),
            overlay: box(media.querySelector(":scope > [aria-hidden=true]")), title: box(title), lines: lines(title),
            caption: box(title.nextElementSibling), arrow: box(a.querySelector(".valor-action-arrow")),
            text: a.textContent.trim().replace(/\s+/g, " "), url: a.getAttribute("href") };
        }),
      };
    }), name);
    rows.push(...data.map((r) => ({ width, ...r })));
  }
  assert.equal(rows.length, widths.length * cases.length);
  if (process.env.VALOR_LIST_SNAPSHOT) {
    const file = "valor-" + name + "-" + process.env.VALOR_BROWSER + "-" + process.env.VALOR_LIST_SNAPSHOT + ".json";
    writeFileSync(join(tmpdir(), file), JSON.stringify(rows));
  }
  return rows;
}

test("Collections list defaults, long names, missing picture and both empty branches across seven widths", async (t) => {
  const page = await open(t);
  const missing = items(2);
  missing[0].featured_image = null;
  const named = items(5);
  named[0].title = long;
  const paged = pagination(1, [1, 2, 3], { pages: 3, items: 28 });
  const rows = await measure(page, "collections", [
    ...[0, 1, 2, 5].map((n) => ({ id: "n" + n, data: items(n) })),
    { id: "many", data: items(12), paginate: paged }, { id: "missing", data: missing },
    { id: "long", local: { title: long }, data: named },
  ]);
  for (const { id, width, heading, grid, cards, empty, pager } of rows) {
    const phone = width < 750;
    assert.equal(heading.size, phone ? 33 : 44);
    assert.equal(!!pager, id === "many");
    if (id === "n0") {
      assert.deepEqual([grid, empty.size, empty.align], [null, 16, "center"]);
      continue;
    }
    assert.equal(empty, null);
    const columns = phone ? 2 : 3;
    assert.equal(cards.filter((c) => c.card.y === grid.y).length, Math.min(columns, cards.length));
    const gap = phone ? 16 : Math.max(20, Math.min(width * 0.025, 32));
    const expected = (grid.w - gap * (columns - 1)) / columns;
    for (const [i, c] of cards.entries()) {
      assert.equal(c.title.size, phone ? 18 : 24);
      assert.ok(Math.abs(c.card.w - expected) < 0.1, [id, width, c.card.w, expected].join(" "));
      assert.equal(c.caption.size, 14);
      assert.ok(c.text.endsWith(i === 1 ? " 1 product" : ` ${i} products`), c.text);
      assert.ok(Math.abs(c.media.h - c.media.w) < 0.1);
      assert.equal(c.title.y - c.media.y - c.media.h, 14);
      assert.ok(c.title.y + c.title.h <= c.caption.y && c.caption.y + c.caption.h <= c.card.y + c.card.h);
    }
  }
});

test("Collection list keeps the block grid, overlay, optional actions, placeholder and swipe", async (t) => {
  const page = await open(t);
  const blocks = collectionBlocks(3);
  blocks[0].settings.collection = null;
  const rows = await measure(page, "collection-list", [
    { id: "defaults" },
    { id: "square", local: { image_ratio: "square", columns_desktop: 2, columns_mobile: "1", show_shop_now: false } },
    { id: "landscape", local: { image_ratio: "landscape", columns_desktop: 4, show_view_all: true } },
    { id: "five", local: { columns_desktop: 5, show_shop_now_arrow: true } },
    { id: "swipe", local: { swipe_on_mobile: true, show_shop_now_arrow: true, show_view_all: true,
      show_view_all_arrow: true }, theme: { arrow_style: "long" } },
    { id: "placeholder", blocks },
  ]);
  for (const { width, id, cards, grid } of rows) {
    assert.equal(cards.length, id === "placeholder" ? 3 : 5);
    assert.equal(grid.snap, id === "swipe" && width < 750 ? "x mandatory" : "none");
    for (const c of cards) {
      assert.ok(c.overlay.background.includes("linear-gradient"));
      assert.deepEqual([c.title.size, c.title.h > 0], [width < 750 ? 18 : 24, true]);
      assert.equal(!!c.caption, id !== "square" && c.url !== "#");
      assert.equal(!!c.arrow, id === "swipe" || id === "five");
    }
  }
});

test("an absent introduction leaves the heading gap alone, and supplied markup follows its own alignment", async (t) => {
  const page = await open(t);
  const title = "<em>New</em> arrivals";
  const text = '<h2>Wool</h2><p>Read <a href="#more">more</a></p><ul><li>Coats</li></ul>';
  const cases = [undefined, "", "   ", text].map((value, i) => list({ id: "c" + i,
    local: { title, heading_alignment: "right", ...(value === undefined ? {} : { text: value }) } }));
  for (const reverse of [false, true]) {
    await page.setContent(html(cases.join(""), "collections", reverse));
    for (const width of [390, 750, 1440]) {
      await page.setViewportSize({ width, height: 900 });
      assert.equal(await page.locator("h1 em").count(), 4);
      const offsets = await page.locator(grid).evaluateAll((grids) => grids.map((g) =>
        g.getBoundingClientRect().top - g.closest(".shopify-section").getBoundingClientRect().top));
      assert.ok(offsets.slice(0, 3).every((v) => v === offsets[0]) && offsets[3] > offsets[0]);
      const intro = page.locator("header .rte");
      assert.equal(await intro.count(), 1);
      assert.equal((await intro.innerHTML()).trim(), text);
      assert.deepEqual(await intro.evaluate((el) => [getComputedStyle(el).textAlign, getComputedStyle(el).fontSize,
        getComputedStyle(el.querySelector("h2")).fontSize, getComputedStyle(el.querySelector("li")).listStylePosition]),
        ["end", "16px", width < 750 ? "24px" : "30px", "inside"]);
    }
  }
});

test("heading, introduction, card title, translated count and empty message align independently in both directions", async (t) => {
  const page = await open(t);
  const cases = alignments.flatMap((heading_alignment, i) => alignments.map((text_alignment, j) => ({
    heading_alignment, text_alignment, card_title_alignment: text_alignment, card_text_alignment: heading_alignment,
    empty_alignment: alignments[(i + j) % 3], text: "<p>Read</p>",
  })));
  const body = cases.map((local, i) => list({ local, id: "c" + i }) + list({ local, id: "e" + i, data: [] })).join("");
  await page.setContent(html(body));
  for (const width of [390, 1440]) {
    await page.setViewportSize({ width, height: 900 });
    for (const dir of ["ltr", "rtl"]) {
      const actual = await page.evaluate((dir) => {
        document.documentElement.dir = dir;
        const edge = (node, parent = node) => {
          const range = document.createRange();
          range.selectNodeContents(node);
          const box = parent.getBoundingClientRect(), r = range.getBoundingClientRect();
          if (Math.abs(box.left + box.right - r.left - r.right) < 2) return "center";
          if (Math.abs(box.left - r.left) < 1) return dir === "ltr" ? "left" : "right";
          if (Math.abs(box.right - r.right) < 1) return dir === "ltr" ? "right" : "left";
          return "off";
        };
        return [...document.querySelectorAll(".valor-collections-page__grid")].map((g) => {
          const root = g.closest(".shopify-section");
          const link = g.querySelector("a");
          return [edge(root.querySelector("h1")), edge(root.querySelector("header p")),
            edge(link.querySelector("h2"), link), edge(link.querySelector("span"), link),
            edge(root.nextElementSibling.querySelector(".valor-collections-page__empty"))];
        });
      }, dir);
      assert.deepEqual(actual, cases.map((c) => [c.heading_alignment, c.text_alignment, c.card_title_alignment,
        c.card_text_alignment, c.empty_alignment]), dir + width);
    }
  }
});

test("both cards keep the featured image, focus, link, block attributes and first-image priority", async (t) => {
  const page = await open(t);
  const data = items(3);
  data[0].metafields = { custom: { banner_image: { value: sampleImage(3) } } };
  data[0].title = 'Hats & "Coats" <cold>';
  data[2].featured_image = null;
  const blocks = data.map((collection, i) => ({ id: "b" + i, settings: { collection }, shopify_attributes: 'data-block="' + i + '"' }));
  for (const name of ["collections", "collection-list"]) {
    const isPage = name === "collections";
    const content = [1, 2].map((index) => isPage ? list({ id: "p" + index, index, data }) :
      home({ id: "h" + index, index, blocks })).join("");
    await page.setContent(html(content, name));
    const links = page.locator((isPage ? grid : homeGrid) + " a");
    assert.equal(await links.count(), 6);
    for (let i = 0; i < 6; i++) {
      const link = links.nth(i);
      assert.equal(await link.getAttribute("href"), data[i % 3].url);
      assert.equal(await link.getAttribute("data-block"), isPage ? null : String(i % 3));
      assert.equal(await link.locator(isPage ? "h2" : "h3").innerText(), data[i % 3].title);
      if (isPage) assert.ok(await link.evaluate((a) => a.parentElement.matches('ul[role="list"] > li')));
      if (i % 3 === 2) {
        assert.equal(await link.locator("img").count(), 0);
        assert.equal(await link.locator("svg").count(), 1);
      } else {
        const image = await link.locator("img").evaluate((img) => [
          img.getAttribute("src"), img.alt, img.getAttribute("width"), img.getAttribute("height"),
          getComputedStyle(img).objectPosition, img.getAttribute("loading"), img.getAttribute("fetchpriority"),
        ]);
        assert.deepEqual(image, [data[i % 3].featured_image.src, 'Photo "A" & B', "600", "750", "75% 30%",
          i === 0 ? "eager" : "lazy", i === 0 ? "high" : "auto"]);
      }
    }
    await page.keyboard.press("Tab");
    await links.first().focus();
    assert.ok(await links.first().evaluate((el) => el.matches(":focus-visible") && getComputedStyle(el).outlineStyle !== "none"));
  }
});

test("after a desktop view every page card fits the narrower grid again", async (t) => {
  const page = await open(t);
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.setContent(html(list({ data: items(5) })));
  const tracks = () => page.locator(grid).evaluate((g) => [g.clientWidth, g.scrollWidth, g.firstElementChild.clientWidth]);
  assert.deepEqual(await tracks(), [1064, 1064, 333]);
  await page.setViewportSize({ width: 390, height: 900 });
  assert.deepEqual(await tracks(), [326, 326, 155]);
});

test("page grids respect column choices, the tablet limit and adaptive and fixed media", async (t) => {
  const page = await open(t);
  const cases = [2, 3, 4, 5].flatMap((columns_desktop, i) => ["square", "portrait", "adapt"].map((image_ratio) =>
    ({ columns_desktop, image_ratio, columns_mobile: i % 2 ? "1" : "2" })));
  await page.setContent(html(cases.map((local, i) => list({ local, id: "g" + i, data: items(5) })).join("")));
  for (const width of [320, 749, 750, 989, 990, 1440]) {
    await page.setViewportSize({ width, height: 900 });
    const grids = await page.locator(grid).evaluateAll((grids) => grids.map((g) => {
      const first = g.querySelector("img").getBoundingClientRect();
      return [[...g.children].filter((el) => el.offsetTop === g.firstElementChild.offsetTop).length, first.width / first.height];
    }));
    for (const [i, { columns_mobile, columns_desktop, image_ratio }] of cases.entries()) {
      const expected = width < 750 ? +columns_mobile : width < 990 ? Math.min(3, columns_desktop) : columns_desktop;
      assert.equal(grids[i][0], expected, JSON.stringify({ width, i }));
      assert.ok(Math.abs(grids[i][1] - { square: 1, portrait: 0.75, adapt: 0.8 }[image_ratio]) < 0.01);
    }
  }
});

test("both grids zoom the image on hover, with a pointer check on the page", async (t) => {
  for (const hasTouch of [false, true]) {
    const page = await open(t, { hasTouch });
    const fine = await page.evaluate(() => matchMedia("(hover: hover) and (pointer: fine)").matches);
    for (const name of ["collections", "collection-list"]) {
      const isPage = name === "collections";
      await page.setContent(html(isPage ? list() : home(), name));
      const img = page.locator((isPage ? grid : homeGrid) + " img").first();
      await img.hover();
      const [zoom, duration] = await img.evaluate((el) => {
        const s = getComputedStyle(el);
        for (const a of el.getAnimations()) a.finish();
        return [Math.round(new DOMMatrix(s.transform === "none" ? undefined : s.transform).a * 100), s.transitionDuration];
      });
      assert.deepEqual([zoom, duration], [isPage && !fine ? 100 : 104, isPage ? "0.4s" : "0.5s"]);
    }
  }
});

test("long collection names and counts wrap within the page even with enlarged text", async (t) => {
  const page = await open(t);
  const word = "WWinterAccessoriesWW";
  const translations = { "collections.product_count": { one: "{{ count }} " + word, other: "{{ count }} " + word }, "collections.empty": word };
  const data = items(5);
  data[0].title = word;
  const cases = [8, 40, 108].map((px) => {
    const sizes = Object.fromEntries(["heading", "text", "card_title", "card_count", "empty_text"].flatMap((role) =>
      ["_px", "_px_mobile"].map((suffix) => [role + suffix, px])));
    const local = { ...sizes, columns_desktop: 5, title: word, text: `<p>${word}</p><ul><li>${word}</li></ul>` };
    return list({ id: "g" + px, data, local, translations }) + list({ id: "e" + px, data: [], local, translations });
  });
  await page.setContent(html(cases.join("")));
  for (const width of [320, 390, 750, 990, 1440]) {
    await page.setViewportSize({ width, height: 900 });
    for (const [root, dir] of [[16, "ltr"], [20, "rtl"]]) {
      const bad = await page.evaluate(({ root, dir }) => {
        document.documentElement.style.fontSize = root + "px";
        document.documentElement.dir = dir;
        const failures = [];
        for (const section of document.querySelectorAll(".shopify-section")) {
          const size = parseInt(section.id.match(/\d+$/)[0]) * root / 16;
          for (const el of section.querySelectorAll("h1, header p, header li, h2, .valor-collection-card__count, .valor-collections-page__empty")) {
            const range = document.createRange();
            range.selectNodeContents(el);
            const box = (el.closest("a") || el).getBoundingClientRect();
            const r = range.getBoundingClientRect();
            if (parseFloat(getComputedStyle(el).fontSize) !== size || r.left < box.left - 1 || r.right > box.right + 1 ||
              box.left < 0 || box.right > innerWidth || el.closest("a")?.scrollHeight > box.height + 1)
              failures.push([section.id, el.className, box.width, r.width]);
          }
        }
        return failures;
      }, { root, dir });
      assert.deepEqual(bad, [], [width, root, dir].join(" "));
    }
  }
});
