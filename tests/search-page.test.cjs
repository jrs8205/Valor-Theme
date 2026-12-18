const test = require("node:test");
const assert = require("node:assert/strict");
const { writeFileSync } = require("node:fs");
const { tmpdir } = require("node:os");
const { join } = require("node:path");
const { read, schemaOf } = require("./footer-fixture.cjs");
const { sectionPages, checkFields, sampleImage } = require("./section-render.cjs");
const { goods } = require("./card-fixture.cjs");
const { section, documentHtml, active } = require("./filter-fixture.cjs");

const open = sectionPages(4000, false);
const widths = [390, 749, 750, 989, 990, 1280, 1440];
const text = "A guide to winter clothing and the best fabrics for travelling in cold weather. ".repeat(3);
const pageCard = { object_type: "page", url: "/pages/contact", title: "Contact us", content: "<p>" + text + "</p>" };
const article = { object_type: "article", url: "/blogs/news/winter", title: "Winter", image: sampleImage(2), excerpt_or_content: text };
const products = Array.from({ length: 12 }, (_, i) => ({ ...goods(1, false)[0], id: i + 1 }));
const mixed = [...products.slice(0, 2), pageCard, { ...pageCard, title: "Shipping policy", url: "/pages/policy" }, ...products.slice(2)];
const cases = {
  browse: { browse: true, fallback: products, pageLinks: true },
  products: { hits: products },
  mixed: { hits: mixed },
  none: { count: 0, noFilters: true, fallback: products },
  filtered: { count: 0, fallback: products },
};
function search(state, local = {}, options = {}) {
  const params = new URLSearchParams(state === "filtered" ? active : "");
  if (state !== "browse") params.set("q", { mixed: "the", none: "zzzzqqqq" }[state] || "valor");
  return section("search", params, { ...cases[state], local, id: state, ...options });
}

function grids(alternate) {
  for (const grid of document.querySelectorAll(".valor-search__grid")) {
    grid.dataset.gridViewDesktop = alternate ? "compact" : "default";
    grid.dataset.gridViewMobile = alternate ? "single" : "default";
  }
}

test("Search default boxes and inline spacing on both sides of each breakpoint", async (t) => {
  const p = await open(t);
  const records = [];
  await p.setContent(documentHtml(Object.keys(cases).map((state) => search(state)).join("")));
  for (const width of widths) {
    await p.setViewportSize({ width, height: 900 });
    for (const alternate of [false, true]) {
      await p.evaluate(grids, alternate);
      const rows = await p.locator("valor-collection").evaluateAll((els) => els.map((el) => {
        const top = el.getBoundingClientRect().top;
        const selectors = [
          "h1", ".valor-search__form", "#SearchInput", ".valor-search__reset", ".valor-search__submit",
          ".valor-search__status", ".valor-search__status a", ".valor-search__list-heading", ".valor-search__empty-toolbar",
          ".valor-search__toolbar", "[data-facets-bar]", ".valor-facets-bar__count", ".valor-facets__sort-wrap",
          "summary", ".valor-search__grid", ".valor-card", ".valor-search__resource", ".valor-search__resource-badge",
          ".valor-search__resource-title", ".valor-search__resource-excerpt", ".valor-pagination",
        ];
        const boxes = {};
        for (const key of selectors) {
          const node = el.querySelector(key);
          if (!node?.getClientRects().length) continue;
          const b = node.getBoundingClientRect(), css = getComputedStyle(node);
          boxes[key] = [b.x, b.y - top, b.width, b.height, css.fontSize, css.color, css.lineHeight,
            node.textContent.trim().replace(/\s+/g, " ")];
        }
        return { state: el.dataset.collectionSectionId, boxes, height: el.getBoundingClientRect().height };
      }));
      for (const row of rows) records.push({ width, alternate, ...row });
    }
  }
  if (process.env.VALOR_SEARCH_SNAPSHOT) writeFileSync(join(tmpdir(),
    "valor-search-" + process.env.VALOR_BROWSER + "-" + process.env.VALOR_SEARCH_SNAPSHOT + ".json"), JSON.stringify(records));
  for (const { boxes, state, width } of records) {
    assert.equal(!!boxes[".valor-pagination"], state === "browse");
    assert.equal(!!boxes[".valor-search__status"], state === "none" || state === "filtered");
    assert.equal(!!boxes[".valor-search__grid"], state !== "filtered");
    assert.equal(boxes.h1[4], width < 750 ? "33px" : "44px");
    if (boxes[".valor-search__list-heading"]) assert.equal(boxes[".valor-search__list-heading"][4], width < 750 ? "25px" : "32px");
  }
});

const roles = {
  heading: "h1", search_field: "#SearchInput", status: ".valor-search__status", empty_link: ".valor-search__status--filtered a",
  list_heading: ".valor-search__list-heading", resource_badge: ".valor-search__resource-badge",
  resource_title: ".valor-search__resource-title", resource_excerpt: ".valor-search__resource-excerpt",
};

test("without inline sizes the shared headings, field, icons and copy keep their defaults", async (t) => {
  const p = await open(t);
  await p.setContent(states({}));
  await p.locator("valor-collection").evaluateAll((els) => els.forEach((el) => el.removeAttribute("style")));
  for (const width of [390, 1280]) {
    await p.setViewportSize({ width, height: 900 });
    const data = await p.evaluate((roles) => ({
      sizes: Object.values(roles).map((selector) => parseFloat(getComputedStyle(document.querySelector(selector)).fontSize)),
      icons: [".valor-search__reset", ".valor-search__submit"].map((selector) => {
        const icon = document.querySelector(selector + " svg").getBoundingClientRect();
        return [icon.width, icon.height];
      }),
    }), roles);
    assert.deepEqual(data.sizes, [width < 750 ? 33 : 44, 16, 15, 15, width < 750 ? 25 : 32, 11, 15, 13]);
    assert.deepEqual(data.icons, [[16, 16], [18, 18]]);
  }
});

test("the Search editor keeps heading choices, independent alignments and reachable sizes", () => {
  const { settings } = schemaOf("sections/search.liquid");
  const field = (id) => settings.find((f) => f.id === id);
  checkFields("search", settings.slice(settings.findIndex((f) => f.type === "header"), settings.indexOf(field("enable_filtering")) - 1));
  for (const [id, value] of Object.entries({
    heading_alignment: "center", list_heading_alignment: "heading", status_alignment: "heading", empty_alignment: "left",
    resource_title_alignment: "left", resource_text_alignment: "left",
  })) {
    const f = field(id);
    assert.equal(f?.default, value, id);
    assert.deepEqual(f.options.map((o) => o.value), [...(value === "heading" ? ["heading"] : []), "left", "center", "right"]);
    assert.ok(!f.visible_if, id);
  }
  for (const role in roles) for (const suffix of ["_px", "_px_mobile"])
    assert.equal(field(role + suffix)?.type, "range", role + suffix);
  assert.equal(field("empty_link_text").type, "text");
  assert.ok(!field("empty_link_text").visible_if);
});

test("only browsing paginates fallback products, both fallback lists use the chosen title and recommendation context", async (t) => {
  const p = await open(t);
  const title = "Shop & Jo's <em>pick</em>";
  for (const state of ["browse", "none", "filtered", "mixed", "products"]) {
    const hits = state === "mixed" || state === "products";
    const fallback = state === "browse" || state === "none";
    const local = hits ? {} : { products_per_page: 8, empty_state_collection: { title, products } };
    await p.setContent(documentHtml(search(state, local, { pageLinks: true })));
    assert.equal(await p.locator(".valor-pagination").count(), +(state === "browse" || hits));
    assert.deepEqual(await p.locator(".valor-search__list-heading").allTextContents(), fallback ? [title] : []);
    assert.equal(await p.locator(".valor-search__empty-toolbar").count(), +fallback);
    const contexts = await p.locator(".valor-card [view-event-payload]").evaluateAll((els) =>
      els.map((el) => JSON.parse(el.getAttribute("view-event-payload")).context));
    assert.deepEqual(contexts, Array(hits ? 12 : fallback ? 8 : 0).fill(hits ? "search" : "recommendation"));
    if (!fallback) continue;
    await p.setContent(documentHtml(search(state, {}, { fallback: [] })));
    assert.equal(await p.locator(".valor-search__list-heading, .valor-search__grid, .valor-pagination, .valor-search__empty-toolbar").count(), 0);
  }
});

test("article and page cards keep one link, plain content, image path, word limits and line clamps", async (t) => {
  const p = await open(t);
  const title = "Tops &amp; Jo's <b>guide</b>";
  const copy = "<p>A &amp; B <i>guide</i> " + Array.from({ length: 28 }, (_, i) => "word" + i).join(" ") + "</p>";
  const hits = [{ ...pageCard, title, content: copy }, { ...article, title, excerpt_or_content: copy },
    { ...article, image: null, excerpt_or_content: "" }];
  await p.setContent(documentHtml(search("mixed", {}, { hits })));
  const cards = p.locator("a.valor-search__resource");
  assert.equal(await cards.count(), 3);
  assert.equal(await cards.nth(1).locator("img").count(), 1);
  assert.equal(await cards.nth(2).locator("img, p").count(), 0);
  for (const i of [0, 1]) {
    const card = cards.nth(i);
    assert.equal(await card.getAttribute("href"), hits[i].url);
    assert.equal(await card.locator("h2").textContent(), "Tops & Jo's <b>guide</b>");
    const badge = i ? "Article" : "Page";
    assert.equal((await card.locator(".valor-search__resource-badge").textContent()).trim(), badge);
    assert.ok((await card.textContent()).trim().replace(/\s+/g, " ").startsWith(badge + " Tops & Jo's <b>guide</b> A & B"));
    assert.equal(await card.locator("p i, h2 b").count(), 0);
    const excerpt = (await card.locator("p").textContent()).trim();
    assert.ok(excerpt.startsWith("A & B guide "));
    assert.equal(excerpt.split(/\s+/).length, i ? 20 : 24);
    assert.deepEqual(await card.locator("h2, p").evaluateAll((els) => els.map((el) => getComputedStyle(el).webkitLineClamp)), ["2", "3"]);
  }
});

test("filtered recovery keeps a translated anchor or inserts one escaped override at the translator's position", async (t) => {
  const p = await open(t);
  const translations = {
    "templates.search.no_results_filtered_html": '<a href="{{ link }}">L\'été &amp; plus</a> sans filtres.',
    "templates.search.filtered_message_html": "Essayer {{ link }} maintenant.",
  };
  const query = 'Tops & Tee\'s "blue" <b> &amp;';
  for (const label of [undefined, "", "   ", "Clear & Jo's <b>all</b>"]) {
    const local = label === undefined ? {} : { empty_link_text: label };
    const source = section("search", "q=" + encodeURIComponent(query) + "&" + active, { count: 0, local, translations });
    await p.setContent(documentHtml(source));
    const status = p.locator(".valor-search__status--filtered"), link = status.locator("a");
    const text = label?.trim();
    assert.equal((await status.textContent()).trim(), text ? "Essayer " + label + " maintenant." : "L'été & plus sans filtres.");
    assert.equal(await link.locator("*").count(), 0);
    const url = new URL(await link.getAttribute("href"), "https://valor.test");
    assert.deepEqual([...url.searchParams], [["q", query], ["options[prefix]", "last"], ["type", "article,page,product"]]);
    assert.equal(await p.locator("#SearchInput").inputValue(), query);
  }
  await p.setContent(documentHtml(section("search", "q=" + encodeURIComponent(query), { count: 0, noFilters: true })));
  assert.equal((await p.locator(".valor-search__status strong").textContent()), '"' + query + '"');
  assert.equal(await p.locator(".valor-search__status b").count(), 0);
});

function sizes(desktop, mobile) {
  return Object.fromEntries(Object.keys(roles).flatMap((key, i) => [
    [key + "_px", desktop(i)], [key + "_px_mobile", mobile(i)],
  ]));
}

function states(local) {
  return documentHtml(["mixed", "none", "filtered"].map((state) => search(state, local, state === "mixed"
    ? { hits: [{ ...pageCard, title: "WWW.WWW.WWW" }, article, products[0]] } : {})).join(""));
}

for (const width of [320, 390, 750, 1280]) {
  const small = width < 750;
  test("Search sizes at " + width + " keep both grid views, the two icon slots and a usable query field", async (t) => {
    const p = await open(t, { viewport: { width, height: 900 } });
    for (const size of [8, 108, null]) {
      const expected = (i) => size ?? (small ? 20 : 32) + i;
      const local = sizes((i) => small ? 45 : expected(i), (i) => small ? expected(i) : 46);
      await p.setContent(states(local));
      const field = p.locator("#SearchInput").first();
      await field.fill("A long query for winter sports");
      assert.deepEqual(await field.evaluate((el) => [...new FormData(el.form)]),
        [["options[prefix]", "last"], ["q", "A long query for winter sports"]]);
      assert.equal(await p.locator(".valor-search__reset").first().getAttribute("href"), "/search");
      for (const alternate of [false, true]) {
        await p.evaluate(grids, alternate);
        const metrics = await p.evaluate((roles) => {
          const all = (selector) => [...document.querySelectorAll(selector)];
          const css = (el) => getComputedStyle(el);
          const box = (el) => el.getBoundingClientRect();
          const fields = all(".valor-search__field").at(0);
          const input = fields.querySelector("input");
          const button = (selector) => {
            const el = fields.querySelector(selector);
            return [box(el).width, box(el.querySelector("svg")).width];
          };
          const overflow = all("h1, .valor-search__list-heading, .valor-search__status, .valor-search__resource, .valor-search__resource-body > *")
            .filter((el) => el.scrollWidth > el.clientWidth + 1).map((el) => [el.className, el.scrollWidth, el.clientWidth]);
          return {
            sizes: Object.values(roles).map((selector) => [...new Set(all(selector).map((el) => parseFloat(css(el).fontSize)))]),
            placeholder: parseFloat(getComputedStyle(input, "::placeholder").fontSize),
            reset: button(".valor-search__reset"), submit: button(".valor-search__submit"),
            room: box(input).width - parseFloat(css(input).paddingInlineStart) - parseFloat(css(input).paddingInlineEnd),
            overflow, page: document.documentElement.scrollWidth,
          };
        }, roles);
        assert.deepEqual(metrics.sizes, Object.keys(roles).map((_, i) => [expected(i)]));
        assert.equal(metrics.placeholder, expected(1));
        assert.ok(metrics.room >= expected(1), JSON.stringify(metrics));
        for (const [slot, icon] of [metrics.reset, metrics.submit]) {
          assert.ok(icon > 0 && icon <= slot && (size !== 108 || icon > 18));
        }
        assert.deepEqual([metrics.reset[0], metrics.submit[0]], [40, 48]);
        assert.deepEqual(metrics.overflow, [], JSON.stringify(metrics));
        assert.equal(metrics.page, width);
      }
    }
  });
}

test("heading followers, filtered text and resource copy align independently of the field and the suggestion list", async (t) => {
  const p = await open(t);
  const css = read("assets/component-predictive-search.css");
  for (const heading of ["left", "center", "right"]) {
    for (const follow of [true, false]) {
      const local = {
        heading_alignment: heading, status_alignment: follow ? "heading" : "left",
        list_heading_alignment: follow ? "heading" : "right", empty_alignment: "right",
        resource_title_alignment: "right", resource_text_alignment: "center",
      };
      await p.setContent(states(local));
      await p.addStyleTag({ content: css });
      const expected = { left: "start", center: "center", right: "end" }[heading];
      for (const width of [390, 1280]) {
        await p.setViewportSize({ width, height: 900 });
        const result = await p.evaluate(() => {
          const align = (s) => getComputedStyle(document.querySelector(s)).textAlign;
          const form = document.querySelector(".valor-search__form").getBoundingClientRect();
          const selectors = ["h1", "header .valor-search__status", ".valor-search__list-heading", ".valor-search__status--filtered",
            ".valor-search__status--filtered a", ".valor-search__resource-title", ".valor-search__resource-badge", ".valor-search__resource-excerpt"];
          return { align: selectors.map(align), centered: Math.abs(form.x + form.width / 2 - innerWidth / 2) < 1,
            field: align("#SearchInput"), suggestions: align("[data-suggestion-results]") };
        });
        assert.deepEqual(result.align, [expected, follow ? expected : "start", follow ? expected : "end", "end", "end", "end", "center", "center"]);
        assert.ok(result.centered);
        assert.equal(result.field, "start");
        assert.equal(result.suggestions, "start");
      }
    }
  }
});

test("a single page hit keeps the selected tracks even with no other cards to fill them", async (t) => {
  const p = await open(t);
  const columns = [2, 3, 4, 5];
  await p.setContent(documentHtml(columns.map((n) => section("search", "q=contact", {
    id: "columns-" + n, hits: [pageCard], local: { columns_desktop: n, columns_mobile: String(1 + n % 2) },
  })).join("")));
  for (const width of widths) {
    await p.setViewportSize({ width, height: 900 });
    const tracks = await p.locator(".valor-search__grid").evaluateAll((els) =>
      els.map((el) => getComputedStyle(el).gridTemplateColumns.split(" ").length));
    assert.deepEqual(tracks, width < 750 ? [1, 2, 1, 2] : columns, String(width));
  }
});

test("clamped titles and excerpts keep the entire ellipsis at both ends and in the center", async (t) => {
  const p = await open(t);
  const hits = [
    { ...pageCard, title: "Your Privacy Choices and everything else you need to know about your choices", content: text },
    { ...article, title: "خيارات الخصوصية الخاصة بك وكل ما تحتاج إلى معرفته عن اختياراتك الشخصية وكيفية الاحتفاظ بالمعلومات وحماية خصوصيتك", excerpt_or_content:
      "باستخدام إعدادات الخصوصية المتقدمة يمكنك التحكم بالمعلومات الشخصية والتفضيلات المرتبطة بحسابك وتحديث اختياراتك ومراجعتها بالتفصيل لتناسب احتياجاتك ومتطلباتك المستقبلية" },
  ];
  const problems = [];
  for (const alignment of ["left", "center", "right"]) {
    for (const size of ["default", "large", "maximum"]) {
      const local = { resource_title_alignment: alignment, resource_text_alignment: alignment };
      if (size === "large") Object.assign(local, { resource_title_px: 24, resource_title_px_mobile: 20,
        resource_excerpt_px: 18, resource_excerpt_px_mobile: 16 });
      if (size === "maximum") Object.assign(local, { resource_title_px: 108, resource_title_px_mobile: 108,
        resource_excerpt_px: 108, resource_excerpt_px_mobile: 108 });
      await p.setContent(documentHtml(search("mixed", local, { hits })));
      for (const width of [390, 1280]) {
        await p.setViewportSize({ width, height: 900 });
        for (const dir of ["ltr", "rtl"]) {
          const metrics = await p.evaluate(({ dir, width, size }) => {
            document.documentElement.dir = dir;
            const body = document.querySelectorAll(".valor-search__resource-body")[dir === "ltr" ? 0 : 1];
            if (size !== "maximum") body.style.width = width === 390 ? "121.5px" : "230px";
            return [...body.querySelectorAll("h2, p")].map((el) => {
              const { scrollWidth, clientWidth, clientHeight } = el;
              const line = parseFloat(getComputedStyle(el).lineHeight);
              const rows = el.matches("h2") ? 2 : 3;
              const correctHeight = Math.abs(clientHeight - rows * line) < 1.5;
              el.style.webkitLineClamp = "unset";
              const shortened = el.clientHeight > clientHeight;
              el.style.removeProperty("-webkit-line-clamp");
              return { tag: el.tagName, shortened, correctHeight, hidden: scrollWidth - clientWidth };
            });
          }, { dir, width, size });
          for (const m of metrics) if (!m.shortened || !m.correctHeight || m.hidden) problems.push({ alignment, size, width, dir, ...m });
        }
      }
    }
  }
  const extra = await p.locator(".valor-search__resource-title").first().evaluate((el) => {
    el.firstElementChild.textContent = "Hi";
    return el.clientHeight - parseFloat(getComputedStyle(el).lineHeight);
  });
  assert.ok(Math.abs(extra) < 1.5, "extra height on a short title: " + extra);
  assert.deepEqual(problems, []);
});
