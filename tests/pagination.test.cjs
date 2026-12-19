const test = require("node:test");
const assert = require("node:assert/strict");
const { writeFileSync } = require("node:fs");
const { tmpdir } = require("node:os");
const { join } = require("node:path");
const { read, schemaOf, stylesheetOf } = require("./footer-fixture.cjs");
const { sectionPages, schemaLabel, settings, defaults, render, renderString, markup, pagination } = require("./section-render.cjs");
const { host, goods } = require("./card-fixture.cjs");

const open = sectionPages(5000, false);
const owners = ["collection", "search", "collections", "blog", "article"];
const paths = [...owners, "fallback"];
const sectionName = (path) => path === "fallback" ? "search" : path;
const nav = ".valor-pagination";
const gap = "&hellip;";
const first = [1, 2, 3, gap, 12];
const middle = [1, gap, 3, 4, 5, 6, 7, gap, 12];
const last = [1, gap, 10, 11, 12];
const states = [pagination(1, first), pagination(5, middle), pagination(12, last)];
const text = {
  "general.pagination.previous": "Précédent & «l'été»",
  "general.pagination.next": 'Suite & "fin"',
  "accessibility.previous_page": "Page précédente & l'été",
  "accessibility.next_page": 'Page suivante & "fin"',
  "accessibility.pagination": "Pages & résultats",
  "accessibility.page": "Vers {{ number }}",
  "accessibility.current_page": "Page active {{ number }}",
};
const overrides = { pagination_previous_text: 'Go "back" & <start>', pagination_next_text: "L'été & <i>more</i>" };

function body(path, paginate, local = {}, translations = {}, id = path) {
  const name = sectionName(path);
  const extra = { paginate, translations };
  if (name === "collection" || name === "search") {
    if (path === "fallback") extra.search = { performed: false, results: [], results_count: 0, filters: [] };
    return host(name, { items: goods(1), id, local, extra });
  }
  const article = { title: "News", url: "/news", comments_count: 12, comments: [{ id: 1, content: "Comment" }] };
  const blog = { title: "Journal", articles: [article], articles_count: 12, "comments_enabled?": true };
  const collections = [{ title: "Coats", url: "/coats", all_products_count: 1 }];
  const fields = schemaOf("sections/" + name + ".liquid").settings;
  return markup(name, { id, settings: { ...defaults(fields), ...local }, blocks: [] }, { ...extra, collections, article, blog });
}

// Only the assets linked by this section, in their own order.
function html(path, content, dir = "ltr", reverse = false) {
  const file = "sections/" + sectionName(path) + ".liquid";
  const assets = [...read(file).matchAll(/'([\w-]+\.css)' \| asset_url \| stylesheet_tag/g)].map(([, name]) => read("assets", name));
  const embedded = [file, "snippets/action-label.liquid", "snippets/pagination.liquid"].map(stylesheetOf);
  if (path === "blog" || path === "search") embedded.push(stylesheetOf("snippets/editorial-copy.liquid"));
  if (path === "collections") embedded.push(stylesheetOf("snippets/collection-card.liquid"), stylesheetOf("snippets/section-prose.liquid"));
  const css = [read("assets/critical.css"), ...(reverse ? embedded.reverse() : embedded), ...assets].join("\n");
  return '<!doctype html><html dir="' + dir + '"><head>' + render("snippets/css-variables.liquid", { settings }) +
    "<style>" + css + "</style></head><body>" + content + "</body></html>";
}

test("pagination resolves the written list in the scope of its first read", () => {
  const all = { products: Array.from({ length: 12 }, (_, i) => i + 1) };
  const pick = { products: [1, 2, 3, 4] };
  const assign = "{% assign k = section.settings.pick | default: collections.all %}";
  const choose = "{% if section.settings.pick != blank %}{% assign k = section.settings.pick %}" +
    "{% else %}{% assign k = collections.all %}{% endif %}";
  const links = "{% render 'pagination', paginate: paginate %}";
  const counts = "{{ paginate.pages }}/{{ paginate.items }}/{{ paginate.current_page }}";
  const probe = (list, body, selected = null, before = assign, current_page = 2) => renderString(
    before + "{% paginate " + list + " by " + (selected ? 3 : 5) + " %}" + body + "{% endpaginate %}",
    { section: { settings: { pick: selected } }, collections: { all }, request: { path: "/search" }, current_page, paginate: null });
  assert.throws(() => probe("k.products", links), /Array 'k\.products' is not paginateable\./);
  assert.equal(probe("k.products", "{{ k.products | join: ',' }}"), "6,7,8,9,10");
  assert.equal(probe("k.products", counts, null, choose), "3/12/2");
  assert.equal(probe("k.products", counts, pick, choose), "2/4/2");
  const first = probe("k.products", "{{ paginate.next.url }}", null, assign, 1);
  assert.equal(first, "/search?page=2");
  const second = probe("k.products", counts + links);
  assert.match(second, /^3\/12\/2/);
  assert.match(second, /href="\/search\?page=3"/);
  const navigation = probe("collections.all.products", links);
  assert.equal(second, "3/12/2" + navigation);
  assert.equal(probe("k.products", "{% render 'pagination', paginate: paginate, k: k %}"), navigation);
  assert.match(probe("section.settings.pick.products", links, pick), /href="\/search\?page=1"/);
  assert.equal(probe("collections[handle].products", links, null, "{% assign handle = 'all' %}").trim(), "");
});

test("the renderer keeps numeric titles, entity gaps and absent links distinct", () => {
  const [start, fifth] = states;
  assert.deepEqual([start.pages, start.items, start.current_page, start.page_param, start.previous], [12, 12, 1, "page", null]);
  assert.deepEqual(start.parts.map((p) => p.title), [1, 2, 3, "&hellip;", 12]);
  assert.deepEqual(fifth.parts.filter((p) => !p.is_link), ["&hellip;", 5, "&hellip;"].map((title) =>
    ({ title, is_link: false, url: null })));
  assert.deepEqual(fifth.previous, { title: "&laquo; Previous", url: "/?page=4", is_link: true });
  assert.deepEqual(fifth.next, { title: "Next &raquo;", url: "/?page=6", is_link: true });
  assert.equal(states[2].next, null);
});

test("pagination controls follow the page length and are independent of card sizing", () => {
  for (const name of owners) {
    const { settings } = schemaOf("sections/" + name + ".liquid");
    const start = settings.findIndex((f) => name === "article" ? f.content === "t:labels.pagination" : f.id?.endsWith("_per_page")) + 1;
    const fields = settings.slice(start, start + 4);
    assert.deepEqual(fields.map((f) => f.id), ["pagination_previous_text", "pagination_next_text", "pagination_px", "pagination_px_mobile"]);
    assert.deepEqual(fields.map((f) => schemaLabel(f.label)),
      ["Previous page text", "Next page text", "Pagination size (desktop)", "Pagination size (mobile)"]);
    assert.deepEqual(fields.map((f) => f.type), ["text", "text", "range", "range"]);
    assert.ok(fields.every((f) => !f.visible_if && f.label === "t:labels." + f.id));
  }
});

test("each host loads its own navigation with the expected default metrics", async (t) => {
  const page = await open(t);
  const samples = [];
  for (const path of paths) {
    const content = states.map((p) => body(path, p, {}, {}, path + p.current_page)).join("");
    await page.setContent(html(path, content));
    assert.equal(await page.locator(nav).count(), states.length, path);
    for (const width of [320, 390, 749, 750, 989, 990, 1280, 1440]) {
      await page.setViewportSize({ width, height: 900 });
      const rows = await page.locator(nav).evaluateAll((navs) => navs.map((el) => {
        const origin = el.getBoundingClientRect();
        const box = (node) => {
          const s = getComputedStyle(node);
          const r = node.getBoundingClientRect();
          return [r.left - origin.left, r.top - origin.top, r.width, r.height, s.fontSize, s.fontWeight,
            s.color, s.backgroundColor, s.opacity, s.borderRadius, s.textDecorationLine];
        };
        return {
          x: origin.x, available: origin.width, height: origin.height, display: getComputedStyle(el).display,
          margin: getComputedStyle(el).marginTop, list: getComputedStyle(el.querySelector("ol")).listStyleType,
          boxes: [...el.querySelectorAll("ol, .valor-pagination__link, .valor-pagination__page, svg, .valor-pagination__link span")].map(box),
        };
      }));
      rows.forEach((row, i) => samples.push({ path, width, current: states[i].current_page, ...row }));
    }
  }
  if (process.env.VALOR_PAGINATION_SNAPSHOT) {
    const file = "valor-pagination-" + process.env.VALOR_BROWSER + "-" + process.env.VALOR_PAGINATION_SNAPSHOT + ".json";
    writeFileSync(join(tmpdir(), file), JSON.stringify(samples));
  }
  for (const { path, width, available, current, height, display, margin, list, boxes } of samples) {
    const size = ["collections", "blog", "article"].includes(path) ? 16 : 14;
    assert.deepEqual([display, margin, list], ["flex", "40px", "none"], path);
    assert.ok(boxes.every((b) => b[4] === size + "px" && b[0] >= -0.02 && b[0] + b[2] <= available + 0.02), path + width);
    if (width >= 750) assert.equal(height, 32, path + width);
    else if (width >= 390 || current !== 5) assert.equal(height, 72, path + width);
  }
});

test("phones center the numbers above a single pair of directions in every host and reading direction", async (t) => {
  const page = await open(t);
  const two = pagination(1, [1, 2], { pages: 2 });
  const labels = {
    "general.pagination.previous": "Go back to the previous page of results",
    "general.pagination.next": "Continue to the next page of results",
  };
  const cases = [two, ...states].flatMap((p) => [{ p }, { p, labels }]);
  for (const path of paths) {
    const content = cases.map(({ p, labels }, i) => body(path, p, {}, labels, "p" + i)).join("");
    for (const dir of ["ltr", "rtl"]) {
      await page.setContent(html(path, content, dir));
      for (const width of [320, 360, 390, 749]) {
        await page.setViewportSize({ width, height: 900 });
        const rows = await page.locator(nav).evaluateAll((navs) => navs.map((row) => {
          const [prev, list, next] = row.children;
          const box = row.getBoundingClientRect();
          const [a, numbers, b] = [prev, list, next].map((el) => el.getBoundingClientRect());
          const links = [prev, next];
          const items = [...list.children].map((el) => el.getBoundingClientRect());
          const lines = [...new Set(items.map((r) => r.top))].map((top) => items.filter((r) => r.top === top));
          const centered = (rects) => Math.abs(Math.min(...rects.map((r) => r.left)) +
            Math.max(...rects.map((r) => r.right)) - box.left - box.right) < 0.1;
          return {
            order: prev.matches(".valor-pagination__link--prev") && list.matches("ol") && next.matches(".valor-pagination__link--next"),
            above: numbers.top === box.top && numbers.bottom + 7.9 <= Math.min(a.top, b.top),
            paired: Math.abs(a.top + a.bottom - b.top - b.bottom) < 0.1 &&
              (document.dir === "rtl" ? b.right < a.left : a.right < b.left),
            centered: lines.every(centered) && centered([a, b]),
            fits: items.reduce((sum, item) => sum + item.width, 4 * (items.length - 1)) <= box.width + 0.01,
            single: lines.length === 1,
            contained: links.every((el) => el.scrollWidth <= el.clientWidth + 1) &&
              [a, b, ...items].every((r) => r.left >= box.left - 0.1 && r.right <= box.right + 0.1),
            disabled: links.map((el) => !el.matches("a") && getComputedStyle(el).opacity === "0.3"),
            height: box.height,
          };
        }));
        assert.equal(rows.length, cases.length);
        for (const [i, row] of rows.entries()) {
          const { p, labels } = cases[i];
          const info = [path, dir, width, p.current_page, p.pages, !!labels, JSON.stringify(row)].join(" ");
          assert.ok(row.order && row.above && row.paired && row.centered && row.contained, info);
          assert.deepEqual(row.disabled, [!p.previous, !p.next], info);
          assert.equal(row.single, row.fits, info);
          if (!labels && row.fits) assert.equal(row.height, 72, info);
        }
      }
    }
  }
});

test("numbers, entity gaps, current page and missing ends keep distinct roles and native URLs", async (t) => {
  const page = await open(t);
  for (const path of paths) {
    const pages = [...states, pagination(1, [], { pages: 1 })];
    await page.setContent(html(path, pages.map((p, i) => body(path, p, {}, text, "p" + i)).join("")));
    assert.equal(await page.locator(nav).count(), 3, path);
    for (const [i, p] of states.entries()) {
      const row = page.locator("#shopify-section-p" + i + " " + nav);
      assert.equal(await row.getAttribute("aria-label"), text["accessibility.pagination"]);
      assert.deepEqual(await row.locator("li > *").evaluateAll((parts) => parts.map((el) => [
        el.textContent, el.getAttribute("href"), el.getAttribute("aria-current"), el.getAttribute("aria-hidden"), el.getAttribute("aria-label"),
      ])), p.parts.map(({ title, url }) => title === gap ? ["…", null, null, "true", null] :
        [String(title), url, title === p.current_page ? "page" : null, null,
          (title === p.current_page ? "Page active " : "Vers ") + title]));
      const controls = await row.locator(":scope > :is(a,span)").evaluateAll((els) => els.map((el) =>
        [el.tagName, el.textContent.trim(), el.getAttribute("href"), el.getAttribute("aria-label"), el.getAttribute("aria-hidden")]));
      assert.deepEqual(controls, [p.previous, p.next].map((link, j) => {
        const key = j ? "next" : "previous";
        return [link ? "A" : "SPAN", text["general.pagination." + key], link?.url ?? null,
          link ? text["accessibility." + key + "_page"] : null, link ? null : "true"];
      }));
    }
  }
  const custom = pagination(5, middle, { page_param: "comments_page", url: (n) => "/fr/story?view=all&comments_page=" + n + "#comments" });
  await page.setContent(html("article", body("article", custom)));
  assert.equal(await page.locator("#comments nav a").last().getAttribute("href"), custom.next.url);
  assert.doesNotMatch(body("search", undefined), /class="valor-pagination/);
});

test("one page needs no navigation even if its own number is supplied", () => {
  for (const path of paths) {
    assert.doesNotMatch(body(path, pagination(1, [1], { pages: 1 })), /class="valor-pagination/, path);
  }
});

test("each direction handles custom, cleared and blank wording, with or without a link", async (t) => {
  const page = await open(t);
  for (const path of paths) {
    for (const p of [states[0], states[2]]) {
      const local = { pagination_previous_text: "  ", pagination_next_text: "" };
      const content = body(path, p, overrides, text) + body(path, p, local, text, "other");
      await page.setContent(html(path, content));
      const rows = page.locator(nav);
      assert.deepEqual(await rows.first().locator(".valor-pagination__link span").allTextContents(), Object.values(overrides));
      assert.equal(await rows.first().locator(".valor-pagination__link :is(start,i)").count(), 0);
      const custom = p.previous ? overrides.pagination_previous_text : overrides.pagination_next_text;
      assert.equal(await rows.first().getByRole("link", { name: custom, exact: true }).count(), 1);
      assert.deepEqual(await rows.last().locator(".valor-pagination__link span").allTextContents(),
        [text["general.pagination.previous"], text["general.pagination.next"]]);
    }
    const mixed = { pagination_next_text: overrides.pagination_next_text };
    await page.setContent(html(path, body(path, states[1], mixed, text)));
    assert.equal(await page.getByRole("link", { name: text["accessibility.previous_page"], exact: true }).count(), 1);
    assert.equal(await page.getByRole("link", { name: mixed.pagination_next_text, exact: true }).count(), 1);
  }
});

test("each size changes only that instance at its breakpoint and the chevrons track it", async (t) => {
  const page = await open(t);
  for (const path of paths) {
    const normal = ["collections", "blog", "article"].includes(path) ? 16 : 14;
    const local = { pagination_px: 40, pagination_px_mobile: 8 };
    const content = body(path, states[1], local) + body(path, states[1], {}, {}, "other");
    await page.setContent(html(path, content));
    await page.locator(nav).last().evaluate((el) => el.removeAttribute("style"));
    for (const width of [390, 749, 750, 990, 1440]) {
      await page.setViewportSize({ width, height: 900 });
      const sizes = await page.locator(nav).evaluateAll((rows) => rows.map((row) => {
        const elements = row.querySelectorAll(".valor-pagination__page, .valor-pagination__link, .valor-pagination__link span");
        return [[...new Set([...elements].map((el) => parseFloat(getComputedStyle(el).fontSize)))],
          ...[...row.querySelectorAll("svg")].map((svg) => svg.getBoundingClientRect().width),
          [...row.previousElementSibling.querySelectorAll("a,span,h2,strong,time")].map((el) => getComputedStyle(el).fontSize)];
      }));
      const px = width < 750 ? 8 : 40;
      assert.deepEqual(sizes[0].slice(0, 3), [[px], px, px], path + width);
      assert.deepEqual(sizes[1].slice(0, 3), [[normal], normal, normal]);
      assert.ok(sizes[0][3].length);
      assert.deepEqual(sizes[0][3], sizes[1][3]);
    }
  }
});

test("long translations and page numbers wrap at 320 px with keyboard focus in either direction", async (t) => {
  const page = await open(t, { viewport: { width: 320, height: 800 } });
  const labels = { "general.pagination.previous": "WidePrevious".repeat(3), "general.pagination.next": "Weiter".repeat(4) };
  const paged = pagination(5, [1, gap, 5, gap, 12000], { pages: 12000 });
  for (const dir of ["ltr", "rtl"]) {
    for (const path of owners) {
      const content = body(path, paged, { pagination_px_mobile: 108 }, labels);
      await page.setContent(html(path, content, dir, dir === "rtl"));
      for (const root of [16, 20]) {
        const layout = await page.locator(nav).evaluate((row, size) => {
          document.documentElement.style.fontSize = size + "px";
          const box = row.getBoundingClientRect();
          const els = [...row.querySelectorAll(".valor-pagination__link, .valor-pagination__page")];
          const bounds = els.map((el) => el.getBoundingClientRect());
          const links = [...row.querySelectorAll(".valor-pagination__link")];
          return {
            inside: box.left >= 0 && box.right <= innerWidth && bounds.every((r, i) => r.left >= box.left - 0.1 && r.right <= box.right + 0.1 &&
              r.top >= box.top && r.bottom <= box.bottom && els[i].scrollWidth <= els[i].clientWidth + 1 &&
              els[i].scrollHeight <= els[i].clientHeight + 1),
            separate: bounds.every((r, i) => bounds.slice(i + 1).every((b) =>
              r.bottom <= b.top || b.bottom <= r.top || r.right <= b.left || b.right <= r.left)),
            paired: Math.abs(bounds[0].top + bounds[0].bottom - bounds.at(-1).top - bounds.at(-1).bottom) < 0.1,
            icons: links.map((el) => getComputedStyle(el.querySelector("svg")).transform),
            ends: links.map((el) => {
              const icon = el.querySelector("svg").getBoundingClientRect();
              const label = el.querySelector("span").getBoundingClientRect();
              if (icon.bottom <= label.top || label.bottom <= icon.top) return icon.top < label.top;
              return document.dir === "rtl" ? icon.left > label.left : icon.left < label.left;
            }),
            px: getComputedStyle(row).fontSize,
          };
        }, root);
        const mirror = dir === "rtl" ? "matrix(-1, 0, 0, 1, 0, 0)" : "none";
        assert.deepEqual(layout, { inside: true, separate: true, paired: true, icons: [mirror, mirror], ends: [true, false],
          px: 108 * root / 16 + "px" }, path + dir + root);
      }
      const links = page.locator(nav + " a");
      await links.first().focus();
      // Some engines skip links on Tab. Establish keyboard modality, then visit each real anchor.
      await page.keyboard.press("Tab");
      for (const link of await links.all()) {
        await link.focus();
        assert.equal(await link.evaluate((el) => el.matches(":focus-visible") && getComputedStyle(el).outlineStyle !== "none"), true);
      }
    }
  }
});

test("Collection and Search follow a real pagination click and keep the query and local controls after replacement", async (t) => {
  for (const path of ["collection", "search", "fallback"]) {
    const page = await open(t);
    const url = (n) => "/fr/results?q=hat%20box&filter.v.availability=1&page=" + n;
    const local = { pagination_px: 24, pagination_next_text: "Suivant & plus" };
    const start = html(path, body(path, pagination(5, middle, { url }), local));
    const result = body(path, pagination(6, [1, gap, 5, 6, 7, gap, 12], { url }), local);
    await page.route("https://valor.test/**", (route) => {
      const query = new URL(route.request().url()).searchParams;
      return route.fulfill({ contentType: "text/html", body: query.has("section_id") ? result : start });
    });
    await page.goto("https://valor.test" + url(5));
    await page.addScriptTag({ content: read("assets/collection.js") });
    const row = page.locator(nav);
    const next = row.getByRole("link", { name: local.pagination_next_text });
    assert.equal(await next.getAttribute("href"), url(6));
    await next.click();
    await row.locator('[aria-current="page"]', { hasText: "6" }).waitFor();
    assert.equal(page.url(), "https://valor.test" + url(6));
    assert.equal(await next.evaluate((el) => getComputedStyle(el).fontSize), "24px");
    assert.equal(await next.getAttribute("href"), url(7));
  }
});
