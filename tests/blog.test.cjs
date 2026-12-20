const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { tmpdir } = require("node:os");
const { read, schemaOf, stylesheetOf } = require("./footer-fixture.cjs");
const { defaults, markup, render, sampleImage, sectionPages, settings } = require("./section-render.cjs");
const { section, documentHtml } = require("./filter-fixture.cjs");

const open = sectionPages(5000);
const widths = [390, 749, 750, 989, 990, 1280, 1440];
const fields = schemaOf("sections/blog.liquid").settings;
const url = "/en-fi/blogs/news";
const long = "A guide to choosing the right fabric for cool mornings and late summer afternoons ".repeat(2).trim();
const words = Array.from({ length: 40 }, (_, i) => "word" + i).join(" ");
const post = (i) => ({
  object_type: "article", title: i % 2 ? long : "Winter & snow", url: url + "/post-" + i + "?a=1&b=2",
  author: i === 1 ? "" : "Lee & Pat", published_at: "2026-12-19", comments_count: i % 3,
  excerpt_or_content: i === 2 ? "" : "<p>Winter <i>guide</i> " + words + "</p>",
  image: i % 3 === 1 ? null : sampleImage(i),
});
const posts = (n) => Array.from({ length: n }, (_, i) => post(i));
const book = (items, local = {}, context = {}, id = "news") =>
  markup("blog", { id, settings: { ...defaults(fields), ...local }, blocks: [], index: 1, location: "template" }, {
    blog: { title: "News", articles: items, articles_count: items.length, "comments_enabled?": true },
    request: { path: url, page_type: "blog" }, settings, ...context,
  });
const resize = (page, width) => page.setViewportSize({ width, height: 900 });
const shared = "snippets/editorial-copy.liquid";
const styles = [read("assets/critical.css"), stylesheetOf("sections/blog.liquid"),
  stylesheetOf("snippets/action-label.liquid"), stylesheetOf("snippets/pagination.liquid"),
  stylesheetOf(shared), stylesheetOf("snippets/article-meta.liquid"), read("assets/page-layout.css")].join("\n");
function draw(page, content, dir = "ltr") {
  return page.setContent('<!doctype html><html dir="' + dir + '"><head>' + render("snippets/css-variables.liquid", { settings }) +
    "<style>" + styles + "</style></head><body><main>" + content + "</main></body></html>");
}

test("default blog, two pages and Search boxes at all breakpoints", async (t) => {
  const page = await open(t);
  const cases = { empty: book([]) };
  for (const layout of ["grid", "list"]) {
    for (const count of [1, 2, 3, 7]) for (const show_image of [true, false]) {
      cases[[layout, show_image ? "media" : "text", count].join("-")] = book(posts(count), { layout, show_image });
    }
    for (const current_page of [1, 2]) {
      cases[layout + "-page-" + current_page] = book(posts(7), { layout, posts_per_page: 4, show_author: true }, { current_page });
    }
  }
  const hits = [post(0), post(1), { ...post(2), title: long },
    { object_type: "page", title: long, url: "/pages/help", content: "<p>" + words + "</p>" }];
  cases.search = documentHtml(section("search", "q=winter", { hits, noFilters: true }));
  const records = {}, problems = [];
  for (const [name, html] of Object.entries(cases)) {
    if (name === "search") await page.setContent(html);
    else await draw(page, html);
    for (const width of widths) {
      await resize(page, width);
      const data = await page.evaluate(() => {
        const nodes = document.querySelectorAll(".valor-blog, .valor-blog > .valor-page__inner, .valor-blog > div > header, .valor-blog h1, .valor-blog__empty," +
          ".valor-blog__list, .valor-blog-card, .valor-blog-card__media, .valor-blog-card__body, .valor-blog-card__meta," +
          ".valor-blog-card h2, .valor-blog-card__excerpt, .valor-blog-card__cta, .valor-pagination, .valor-pagination__link," +
          ".valor-search__resource, .valor-search__resource-media, .valor-search__resource-body, .valor-search__resource-badge," +
          ".valor-search__resource h2, .valor-search__resource p");
        return [...nodes].map((e) => {
          const s = getComputedStyle(e), { x, y, width, height } = e.getBoundingClientRect();
          return [e.matches("h1,h2") ? e.localName : e.classList[0], x, y, width, height, parseFloat(s.fontSize),
            s.lineHeight, s.textAlign, s.fontWeight, s.color, s.fontFamily];
        });
      });
      const key = name + "-" + width;
      records[key] = data;
      if (name === "search") {
        assert.equal(data.filter(([role]) => role === "valor-search__resource").length, 4);
        continue;
      }
      const title = data.find(([role]) => role === "h1");
      if (title[5] !== (width < 750 ? 33 : 44)) problems.push(key);
      const sizes = { h2: width < 750 ? 18 : 24, "valor-blog-card__meta": 13, "valor-blog-card__excerpt": 16,
        "valor-blog-card__cta": 14, "valor-blog__empty": 16, "valor-pagination": 16 };
      for (const [role, , , , , size, , align] of data) {
        if (role in sizes) assert.equal(size, sizes[role], key + " " + role);
        if (role === "valor-blog__empty") assert.equal(align, "center");
      }
      const cards = data.filter(([role]) => role === "valor-blog-card");
      const expected = name === "empty" ? 0 : name.includes("page") ? (name.endsWith("1") ? 4 : 3) : Number(name.at(-1));
      assert.equal(cards.length, expected, key);
      const cols = name.startsWith("list") ? 1 : width < 750 ? 1 : width < 990 ? 2 : 3;
      assert.equal(cards.filter((row) => row[2] === cards[0][2]).length, Math.min(expected, cols), key);
      const list = data.find(([role]) => role === "valor-blog__list");
      for (const [, x, , w] of cards) {
        if (w > list[3] / cols + 1 || x + w > list[1] + list[3] + 1) problems.push([key, x, w, list[3]]);
      }
    }
  }
  if (process.env.VALOR_BLOG_SNAPSHOT) {
    const file = "blog-" + process.env.VALOR_BROWSER + "-" + path.basename(process.env.VALOR_BLOG_SNAPSHOT) + ".json";
    fs.writeFileSync(path.join(tmpdir(), file), JSON.stringify(records));
  }
  assert.deepEqual(problems, []);
});

test("a list without pictures gives the whole card to copy, including at the tablet boundary", async (t) => {
  const page = await open(t);
  await draw(page, book(posts(3), { layout: "list", show_image: false }));
  for (const width of widths) {
    await resize(page, width);
    const sizes = await page.locator(".valor-blog-card__body").evaluateAll((els) =>
      els.map((e) => [e.offsetWidth, e.parentElement.offsetWidth]));
    assert.ok(sizes.every(([body, card]) => body === card), width + " " + JSON.stringify(sizes));
  }
});

test("the meta line has exactly the available parts even with author enabled but blank", async (t) => {
  const page = await open(t);
  const cases = [], expected = [];
  const switchIndex = fields.findIndex((f) => f.id === "show_comment_count");
  assert.equal(switchIndex, fields.findIndex((f) => f.id === "show_author") + 1);
  assert.equal(fields[switchIndex].default, true);
  for (const id of ["card_meta_px", "card_meta_px_mobile"])
    assert.equal(fields.find((f) => f.id === id).visible_if,
      "{{ section.settings.show_date or section.settings.show_author or section.settings.show_comment_count }}");
  for (const show_comment_count of [false, true]) for (const show_date of [false, true])
    for (const author of ["", "Lee & Pat"]) for (const enabled of [false, true]) for (const count of [0, 1, 2]) {
      const article = { ...post(0), author, comments_count: count };
      cases.push(book([], { show_date, show_author: true, show_comment_count, layout: show_date ? "list" : "grid" }, {
        blog: { title: "News", articles: [article], articles_count: 1, "comments_enabled?": enabled },
      }, String(cases.length)));
      expected.push([show_date ? "date" : "", author, enabled && show_comment_count && count ? count + (count === 1 ? " comment" : " comments") : ""]
        .filter(Boolean).join(" · ") || null);
    }
  const saved = JSON.parse(read("templates/blog.json").replace(/^\/\*[\s\S]*?\*\//, "")).sections.main.settings;
  assert.ok(!Object.hasOwn(saved, "show_comment_count"));
  cases.push(book([post(2)], saved, {}, String(cases.length)));
  expected.push("date · 2 comments");
  for (const published_at of [null, "", "2026-12-19"]) {
    cases.push(book([{ ...post(1), author: "Hide this", published_at }], { show_author: false }, {}, String(cases.length)));
    expected.push(published_at ? "date · 1 comment" : "1 comment");
  }
  await draw(page, cases.join(""));
  const actual = await page.locator(".valor-blog-card__body").evaluateAll((els) => els.map((e) => {
    const meta = e.querySelector(".valor-blog-card__meta");
    if (!meta) return null;
    const time = meta.querySelector("time");
    if (time && time.dateTime === "2026-12-19" && time.textContent.trim()) time.textContent = "date";
    return meta.textContent.trim().replace(/\s+/g, " ");
  }));
  assert.deepEqual(actual, expected);
});

test("the title and excerpt stay complete, safely linked and distinct from the clamped Search hit", async (t) => {
  const page = await open(t);
  const item = { ...post(1), title: long + ' & "snow" <i>', excerpt_or_content: "<p>A &amp; B <b>guide</b> " + words + "</p>" };
  await draw(page, book([item, post(2), { ...post(0), excerpt_or_content: "<p> </p>" }]));
  const first = page.locator(".valor-blog-card").first();
  const link = first.getByRole("link", { name: item.title, exact: true });
  assert.equal(await link.getAttribute("href"), item.url);
  assert.equal(await first.locator("h2").evaluate((e) => getComputedStyle(e).webkitLineClamp), "none");
  const excerpt = page.locator(".valor-blog-card__excerpt");
  assert.equal(await excerpt.count(), 1);
  const text = (await excerpt.textContent()).trim();
  assert.ok(text.startsWith("A & B guide ") && text.split(/\s+/).length === 30);
  assert.equal(await first.locator("h2 i, .valor-blog-card__excerpt b").count(), 0);
  assert.equal(await page.locator(".valor-blog-card__placeholder").count(), 1);
  assert.equal(await page.locator(".valor-blog-card__media[aria-hidden=true][tabindex='-1']").count(), 3);
});

test("Read more follows the store or an override and can disappear without losing the title link", async (t) => {
  const page = await open(t);
  const translations = { "blog.read_more": 'Lire & "voir" <ici>' };
  for (const read_more_text of [undefined, "  ", 'Read &amp; "see" <b>']) {
    const own = !!read_more_text?.trim();
    await draw(page, book(posts(1), { read_more_text, show_read_more_arrow: own }, { translations }));
    const expected = own ? 'Read & "see" <b>' : translations["blog.read_more"];
    const link = page.getByRole("link", { name: expected, exact: true });
    assert.equal(await link.getAttribute("href"), post(0).url);
    assert.equal(await link.locator('svg[aria-hidden="true"]').count(), Number(own));
  }
  await draw(page, book(posts(1), { show_read_more: false, show_excerpt: false }));
  assert.equal(await page.locator(".valor-blog-card__cta, .valor-blog-card__excerpt").count(), 0);
  const title = page.getByRole("link", { name: post(0).title });
  assert.equal(await title.evaluate((e) => e.tabIndex), 0);
  await page.keyboard.press("Tab");
  await title.focus();
  assert.ok(await title.evaluate((e) => e.matches(":focus-visible") && getComputedStyle(e).outlineStyle !== "none"));
});

test("the seven Blog pairs use their own breakpoint, fallback and section", async (t) => {
  const page = await open(t);
  const roles = {
    heading: ["h1", 44, 33], card_title: ["h2", 24, 18], card_meta: [".valor-blog-card__meta", 13],
    card_excerpt: [".valor-blog-card__excerpt", 16], read_more: [".valor-blog-card__cta", 14],
    empty_text: [".valor-blog__empty", 16], pagination: [".valor-pagination", 16],
  };
  const names = Object.keys(roles);
  const pairs = names.flatMap((id, i) => [[id + "_px", i + 21], [id + "_px_mobile", i + 31]]);
  const own = Object.fromEntries(pairs);
  const missing = Object.fromEntries(pairs.map(([id]) => [id, null]));
  const parts = (local, id) => book(posts(4), { ...local, posts_per_page: 3 }, {}, id) + book([], local, {}, id + "-empty");
  await draw(page, parts(own, "own") + parts(missing, "missing"));
  for (const width of [390, 749, 750, 1440]) {
    await resize(page, width);
    for (const id of ["own", "missing"]) {
      const px = await page.evaluate(({ id, roles }) => Object.entries(roles).map(([role, [selector]]) => {
        const scope = "#shopify-section-" + id + (role === "empty_text" ? "-empty" : "");
        return parseFloat(getComputedStyle(document.querySelector(scope + " " + selector)).fontSize);
      }), { id, roles });
      assert.deepEqual(px, names.map((role, i) => id === "own" ? i + (width < 750 ? 31 : 21) :
        (width < 750 ? roles[role][2] : null) ?? roles[role][1]));
    }
  }
});

test("heading, card heading, card text and empty message align independently in both directions", async (t) => {
  const page = await open(t);
  for (const dir of ["ltr", "rtl"]) for (const value of ["left", "center", "right"]) {
    const local = { heading_alignment: "center", card_title_alignment: "right", card_text_alignment: value, empty_text_alignment: "left" };
    await draw(page, book(posts(1), local) + book([], local, {}, "empty"), dir);
    const align = { left: "start", center: "center", right: "end" }[value];
    const data = await page.evaluate(() => {
      const text = ["h1", "h2", ".valor-blog-card__meta", ".valor-blog-card__excerpt", ".valor-blog__empty"]
        .map((s) => getComputedStyle(document.querySelector(s)).textAlign);
      const cta = document.querySelector(".valor-blog-card__cta");
      const button = cta.getBoundingClientRect(), body = cta.parentNode.getBoundingClientRect();
      return { text, ratio: (button.left - body.left) / (body.width - button.width) };
    });
    assert.deepEqual(data.text, ["center", "end", align, align, "start"]);
    assert.ok(Math.abs(data.ratio - (value === "center" ? 0.5 : (dir === "ltr") === (value === "left") ? 0 : 1)) < 0.01);
  }
});

test("long words and the last letter with an arrow fit at the size limits", async (t) => {
  const page = await open(t);
  const word = "W".repeat(18), errors = [];
  for (const n of [8, 40, 108]) for (const dir of ["ltr", "rtl"]) {
    const local = { show_read_more_arrow: true, read_more_text: word, show_author: true };
    for (const key of ["heading", "card_title", "card_meta", "card_excerpt", "read_more", "empty_text"])
      local[key + "_px"] = local[key + "_px_mobile"] = n;
    const items = posts(3).map((article) => ({ ...article, title: word, author: word, excerpt_or_content: word }));
    const blog = { title: word, articles: items, articles_count: 3, "comments_enabled?": true };
    const context = { blog, settings: { ...settings, arrow_style: "long" } };
    await draw(page, book([], local, context) + book([], { ...local, layout: "list" }, context, "list") +
      book([], local, { translations: { "blog.empty": word } }, "empty"), dir);
    for (const root of [16, 20]) for (const width of [320, 390, 750, 990, 1440]) {
      await resize(page, width);
      const bad = await page.evaluate((root) => {
        document.documentElement.style.fontSize = root + "px";
        const result = [];
        for (const el of document.querySelectorAll("h1,h2,.valor-blog__empty,.valor-blog-card__body,.valor-blog-card__cta")) {
          const box = el.getBoundingClientRect();
          const icon = el.querySelector(":scope > .valor-action-label svg")?.getBoundingClientRect();
          if (el.scrollWidth > el.clientWidth + 1 || box.left < -1 || box.right > document.documentElement.clientWidth + 1 ||
            (icon && (icon.width <= 0 || icon.left < box.left - 1 || icon.right > box.right + 1))) result.push([el.className, box.width, el.scrollWidth]);
        }
        return result;
      }, root);
      if (bad.length) errors.push([dir, n, width, root, ...bad[0]]);
    }
  }
  assert.deepEqual(errors, [], JSON.stringify(errors));
});

test("list pictures and placeholders retain their ratio and occupy 18 rem from 750", async (t) => {
  const page = await open(t);
  for (const [image_ratio, ratio] of [["landscape", 4 / 3], ["square", 1], ["portrait", 3 / 4]]) {
    await draw(page, book(posts(2), { image_ratio, layout: "list" }));
    for (const width of widths) {
      await resize(page, width);
      const media = await page.locator(".valor-blog-card__media").evaluateAll((els) => els.map((e) => {
        const { width, height } = e.getBoundingClientRect();
        return [width, height, e.parentNode.getBoundingClientRect().width];
      }));
      assert.equal(media.length, 2);
      for (const [w, h, card] of media) {
        assert.equal(w, width < 750 ? card : 288);
        assert.ok(Math.abs(w / h - ratio) < 0.001);
      }
    }
  }
});

test("Blog and Search share just the editorial copy and the list declares its real image slot", () => {
  const blog = read("sections/blog.liquid");
  for (const source of [blog, read("snippets/search-grid.liquid")]) {
    assert.equal(source.match(/render 'editorial-copy'/g)?.length, 1);
    assert.doesNotMatch(source, /truncatewords/);
  }
  assert.match(blog, /\(min-width: 750px\) 18rem, 100vw/);
  assert.match(blog, /sizes: image_sizes/);
  assert.match(blog, /section\.location == 'template' and section\.index == 1 and forloop\.first/);
  assert.match(blog, /loading: article_image_loading,[\s\S]*fetchpriority: article_image_fetchpriority/);
  for (const section of [blog, read("sections/article.liquid")])
    assert.equal(section.match(/render 'article-meta'/g)?.length, 1);
  assert.match(read("snippets/article-meta.liquid"), /published_at \| date: format: 'date'/);
});

test("the second slice retains the blog path and Article forwards its own pagination options", () => {
  const next = book(posts(7), { posts_per_page: 4 }, { current_page: 2 });
  assert.match(next, /post-4/);
  assert.doesNotMatch(next, /post-3/);
  assert.ok(next.includes(url + "?page=1"));
  const article = { comments: Array.from({ length: 11 }, (_, i) => ({ id: i + 1, content: "Comment " + (i + 1) })), comments_count: 11 };
  const page = markup("article", { id: "post", settings: { pagination_next_text: "More comments" }, blocks: [] },
    { article, blog: { "comments_enabled?": true }, request: { path: post(0).url.split("?")[0] } });
  assert.match(page, /More comments/);
  assert.match(page, /post-0\?page=2/);
  assert.doesNotMatch(page, /Comment 11/);
});

test("the shipped blog keeps the Read more arrow and its width until the arrow is switched off", async (t) => {
  const page = await open(t);
  const { main } = JSON.parse(read("templates/blog.json").replace(/^\s*\/\*[\s\S]*?\*\//, "")).sections;
  assert.equal(main.type, "blog");
  await draw(page, book(posts(1), main.settings) +
    book(posts(1), { ...main.settings, show_read_more_arrow: false }, {}, "off"));
  const links = page.getByRole("link", { name: "Read more", exact: true });
  assert.equal(await links.count(), 2);
  for (const width of [390, 1280]) {
    await resize(page, width);
    const [normal, off] = await links.evaluateAll((els) => els.map((el) => {
      const { width, height } = el.getBoundingClientRect();
      return { width, height, arrows: el.querySelectorAll('svg.valor-action-arrow[aria-hidden="true"]').length };
    }));
    assert.deepEqual([normal.arrows, off.arrows], [1, 0]);
    assert.deepEqual([normal.height, off.height], [24, 24]);
    assert.equal(normal.width, off.width + 17.5);
  }
});

test("Blog, Search and Article escape the same title and image text once", async (t) => {
  const page = await open(t);
  const title = 'Snow &amp; ice & "sun" <b>guide</b>';
  const expected = 'Snow & ice & "sun" <b>guide</b>';
  const hits = ["", "Photo &amp; credit"].map((alt, i) => ({ ...post(i), title, image: { ...sampleImage(i), alt } }));
  const blocks = [{ type: "featured_image" }, { type: "title" }];
  const articles = hits.map((article, i) => markup("article", { id: "post-" + i, settings: {}, blocks }, { article, blog: {} }));
  await draw(page, book(hits) + section("search", "q=snow", { hits, noFilters: true }) + articles.join(""));
  const copies = await page.locator(".valor-blog-card, .valor-search__resource, .valor-article").evaluateAll((els) =>
    els.map((el) => [el.querySelector("h1,h2").textContent.trim(), el.querySelector("img").alt]));
  const pair = [[expected, expected], [expected, "Photo & credit"]];
  assert.deepEqual(copies, [...pair, ...pair, ...pair]);
});
