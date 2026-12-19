const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { tmpdir } = require("node:os");
const { read, schemaOf, stylesheetOf } = require("./footer-fixture.cjs");
const { defaults, markup, render, renderString, sampleImage, sectionPages, settings } = require("./section-render.cjs");

const open = sectionPages(4000);
const file = "sections/article.liquid";
const schema = schemaOf(file);
const shipped = JSON.parse(read("templates/article.json").replace(/^\s*\/\*[\s\S]*?\*\//, "")).sections.main;
const widths = [390, 749, 750, 989, 990, 1280, 1440];
const names = ["featured_image", "title", "content", "share"];
const networks = ["facebook", "twitter", "pinterest"];
const site = "https://shop.example";
const url = "/en-fi/blogs/news/winter";
const photo = { ...sampleImage(0), src: "//cdn.example/article.jpg?v=5&width=800" };
const word = "W".repeat(36);
const literal = 'Open & "read" <b>it</b>';
const content = "<p>Winter clothing</p>";
const rich = [1, 2, 3, 4, 5, 6].map((n) => `<h${n}>Heading ${n}</h${n}><p>Paragraph</p>`).join("") +
  '<p style="font-size:19px">Author size</p><ul><li>Coats<ol><li>Wool</li></ol></li></ul><blockquote>Cold days</blockquote>' +
  '<hr><p><a href="/news">' + word + '</a></p><table style="width:1600px"><tr><td>Wide cell</td></tr></table>' +
  '<pre>' + word.repeat(4) + '</pre><img width="80" height="50" alt="" src="' + sampleImage(0).src + '">';
const basic = { title: "Winter", author: "Lee & Pat", published_at: "2026-12-19", image: sampleImage(0), content, url };
const comments = (count) => Array.from({ length: count }, (_, i) => ({
  id: 100 + i, author: "Pat", created_at: "2026-12-19", content: "<p>Public comment " + (i + 1) + "</p>",
}));
const block = (type, local = {}, id = type) => ({
  type, id, settings: defaults(schema.blocks.find((b) => b.type === type).settings, local),
  shopify_attributes: 'data-block="' + id + '"',
});
function article({ local = {}, byType = {}, blocks = names.map((type) => block(type, byType[type])), id = "post",
  post = {}, count, moderated = false, form = {}, translations = {}, current_page = 1 } = {}) {
  return markup("article", { id, settings: defaults(schema.settings, local), blocks }, {
    settings, shop: { url: site }, request: { path: url, page_type: "article" }, current_page, form, translations,
    blog: { "comments_enabled?": count != null, "moderated?": moderated },
    article: { ...basic, comments_count: count || 0, comments: comments(count || 0), ...post },
  });
}
const css = [read("assets/critical.css"), read("assets/page-layout.css"), read("assets/contact-form.css"),
  ...[file, "snippets/article-meta.liquid", "snippets/action-label.liquid", "snippets/section-prose.liquid", "snippets/pagination.liquid"].map(stylesheetOf)].join("\n");
function draw(page, html, dir = "ltr") {
  return page.setContent('<!doctype html><html dir="' + dir + '"><head>' + render("snippets/css-variables.liquid", { settings }) +
    "<style>" + css + "</style></head><body><main>" + html + "</main></body></html>");
}
const resize = (page, width) => page.setViewportSize({ width, height: 900 });
const failure = { errors: Object.assign(["body"], { messages: { body: "Write a message" } }), author: "Name", email: "reader@example.org" };
const success = { "posted_successfully?": true };
function app() {
  const section = { settings: defaults(schema.settings), blocks: [{ type: "@app", app: '<p class="app">From app</p>' }] };
  const source = read(file).replace("{% render block %}", "{{ block.app }}");
  return '<div class="shopify-section">' + renderString(source, { section, blog: {} }) + "</div>";
}

test("the shipped article has the four default blocks in order and renders their output", async (t) => {
  const page = await open(t);
  assert.equal(shipped.type, "article");
  const blocks = (shipped.block_order || []).map((id) => {
    const { type, settings } = shipped.blocks[id];
    const saved = block(type, settings, id);
    assert.deepEqual(saved.settings, block(type).settings);
    return saved;
  });
  await draw(page, article({ blocks, local: shipped.settings }));
  assert.deepEqual(await page.locator("article > [data-block]").evaluateAll((els) => els.map((el) => el.tagName)),
    ["DIV", "HEADER", "DIV", "DIV"]);
  assert.deepEqual(blocks.map((b) => b.type), names);
  assert.deepEqual(schema.default.blocks.map((b) => b.type), names);
  assert.equal(await page.locator("article img").count(), 1);
  assert.equal(await page.locator("article h1").innerText(), basic.title);
  assert.equal(await page.locator("[data-block=content] p").innerText(), "Winter clothing");
  const links = page.locator(".valor-article__share a");
  assert.deepEqual(await links.allTextContents(), ["Facebook", "Twitter", "Pinterest"]);
  assert.deepEqual(await links.evaluateAll((els) => els.map((el) => el.getAttribute("aria-label"))),
    ["Share on Facebook", "Share on Twitter", "Share on Pinterest"]);
  for (const width of [390, 750, 1280]) {
    await resize(page, width);
    assert.deepEqual(await links.evaluateAll((els) => els.map((el) => [getComputedStyle(el).fontSize, el.offsetHeight])),
      Array(3).fill(["14px", 24]));
    assert.equal(await page.locator(".valor-article__share").evaluate((el) => el.offsetHeight), 64);
  }
  await draw(page, article({ blocks: [] }));
  assert.equal(await page.locator("article > *").count(), 0);
  const old = blocks.map((b) => ({ ...b, settings: shipped.blocks[b.id].settings }));
  await draw(page, article({ blocks: old }));
  assert.deepEqual(await links.allTextContents(), ["Facebook", "Twitter", "Pinterest"]);
  assert.equal(await page.locator(".valor-article__meta time").count(), 1);
  assert.equal(await page.locator("header h1").evaluate((h) => getComputedStyle(h).fontSize), "44px");
});

test("article boxes with the same four blocks, optional copy, comment pages and responses", async (t) => {
  const page = await open(t);
  const cases = {
    plain: article(), author: article({ byType: { title: { show_author: true } } }),
    noPicture: article({ post: { image: null } }),
    long: article({ post: { title: "Dressing for a cold day in the country ".repeat(5).trim() } }),
    rich: article({ post: { content: rich } }),
    noLabel: article({ byType: { share: { share_label: "" } } }),
    custom: article({ blocks: [block("custom_liquid", { custom_liquid: "<p>Custom text</p>" })] }),
    app: app(), empty: article({ count: 0 }), one: article({ count: 1 }), several: article({ count: 3 }),
    first: article({ count: 12 }), second: article({ count: 12, current_page: 2 }),
    error: article({ count: 0, form: failure }), accepted: article({ count: 1, form: success }),
    pending: article({ count: 1, moderated: true, form: success }),
  };
  const records = {}, problems = [];
  for (const [name, html] of Object.entries(cases)) {
    await draw(page, html);
    for (const width of widths) {
      await resize(page, width);
      const key = name + "-" + width;
      records[key] = await page.evaluate(() => [...document.querySelectorAll(
        "article,article > *,article img,header h1,header p,.rte,.rte > *,.rte li,.rte td,.app,[data-block=custom_liquid] p," +
        ".valor-article__share-wrap span,.valor-article__share-wrap a,#comments h2,#comments h3,#comments ul,#comments li," +
        "#comments p,#comments time,#comments strong,#comments nav,#comments nav a,form,form label,form input,textarea,form button,[role=alert]"
      )].map((e) => {
        const s = getComputedStyle(e), { x, y, width, height } = e.getBoundingClientRect();
        return [e.localName, x, y, width, height, parseFloat(s.fontSize), s.lineHeight, s.textAlign, s.color, s.fontWeight, s.fontFamily];
      }));
      const expected = { h1: width < 750 ? 33 : 44, h2: width < 750 ? 25 : 32, h3: width < 750 ? 18 : 24,
        label: 14, input: 16, textarea: 16, button: 15, time: 14, strong: 14, nav: 16 };
      for (const [tag, , , , , size] of records[key]) {
        if (tag in expected && size !== expected[tag]) problems.push([key, tag, size]);
        if (tag === "h1" && name === "rich") break;
      }
    }
  }
  if (process.env.VALOR_ARTICLE_SNAPSHOT) {
    const file = "article-" + process.env.VALOR_BROWSER + "-" + path.basename(process.env.VALOR_ARTICLE_SNAPSHOT) + ".json";
    fs.writeFileSync(path.join(tmpdir(), file), JSON.stringify(records));
  }
  assert.deepEqual(problems, []);
});

test("the three share links keep their destinations and encode each value separately", async (t) => {
  const page = await open(t);
  for (const image of [photo, { ...photo, src: "https:" + photo.src }, null]) {
    const post = { ...basic, title: literal, url: url + "?tag=red&view=one#post", image };
    await draw(page, article({ post }));
    const address = site + post.url;
    const dest = await page.locator(".valor-article__share a").evaluateAll((els) => els.map((e) => {
      const u = new URL(e.href);
      return [u.origin + u.pathname, Object.fromEntries(u.searchParams), u.hash, e.target, e.rel];
    }));
    const end = ["", "_blank", "noopener noreferrer"];
    assert.deepEqual(dest, [
      ["https://www.facebook.com/sharer.php", { u: address }, ...end],
      ["https://twitter.com/share", { text: post.title, url: address }, ...end],
      ["https://pinterest.com/pin/create/button/", image ?
        { url: address, media: "https:" + photo.src, description: post.title } : { url: address }, ...end],
    ]);
  }
});

test("share label, translated link names, overrides and switches have one owner", async (t) => {
  const page = await open(t);
  const translations = { "blog.share": "Jaa & lue", "blog.share_on": "Jaa kohteessa {{ network }}", "blog.twitter": "X & Y" };
  const share = (local) => article({ byType: { share: local }, translations });
  await draw(page, share({ facebook_text: literal, twitter_text: "   ", show_pinterest: false }));
  const row = page.locator(".valor-article__share");
  assert.equal((await row.locator(".valor-article__share-label").textContent()).trim(), translations["blog.share"]);
  assert.equal(await row.locator("a").count(), 2);
  for (const label of [literal, "X & Y"]) {
    const link = row.getByRole("link", { name: "Jaa kohteessa " + label, exact: true });
    assert.equal((await link.textContent()).trim(), label);
    assert.equal(await link.locator("b").count(), 0);
  }
  await draw(page, share({ share_label: "  " + literal + "  ", show_twitter: false, show_facebook: false, pinterest_text: "Save" }));
  assert.equal(await row.locator("span").textContent(), literal);
  assert.equal(await row.getByRole("link", { name: "Jaa kohteessa Save" }).count(), 1);
  await draw(page, share({ share_label: "" }));
  assert.equal(await row.locator(".valor-article__share-label").count(), 0);
  await draw(page, share(Object.fromEntries(networks.map((s) => ["show_" + s, false]))));
  assert.equal(await page.locator(".valor-article__share-wrap").count(), 0);
  assert.ok(read(file).includes("render 'product-share'"));
});

test("date and author have one separator only when both values are present", async (t) => {
  const page = await open(t);
  const title = schema.blocks.find((b) => b.type === "title");
  for (const id of ["meta_px", "meta_px_mobile", "meta_alignment"])
    assert.equal(title.settings.find((s) => s.id === id).visible_if, "{{ block.settings.show_date or block.settings.show_author }}");
  const part = (post, local, id) => article({ post, blocks: [block("title", { show_author: true, ...local })], id });
  await draw(page, part({}, {}, "both") + part({ published_at: "" }, {}, "author") +
    part({ author: "" }, {}, "date") + part({ author: "" }, { show_date: false }, "none") +
    part({}, { show_date: false, show_author: false }, "off"));
  const lines = await page.locator("header p").allTextContents();
  assert.equal(lines.length, 3);
  assert.deepEqual(lines.map((v) => v.trim()), [lines[2].trim() + " · Lee & Pat", "Lee & Pat", lines[2].trim()]);
  assert.equal(await page.locator('header time[datetime="2026-12-19"]').count(), 2);
});

const roles = {
  title: { heading: "header h1", meta: "header p" },
  content: { text: "[data-block=content] p" },
  share: { share: ".valor-article__share a" },
  custom_liquid: { text: "[data-block=custom_liquid] p" },
  section: { comments_heading: "#comments h2", comment_meta: "#comments strong", comment_text: ".valor-article__comment-body p",
    form_heading: "form h3", field: "form input", button: "form button", pagination: "#comments nav" },
};

function sizes(desktop, mobile) {
  let index = 0;
  return Object.fromEntries(Object.entries(roles).map(([owner, fields]) => [owner, Object.fromEntries(
    Object.keys(fields).flatMap((stem) => {
      const n = index++;
      return [[stem + "_px", desktop ?? 30 + n], [stem + "_px_mobile", mobile ?? 10 + n]];
    }),
  )]));
}

test("all twelve pairs follow their owners at 750, including repeatable Liquid, labels and moderation", async (t) => {
  const page = await open(t);
  const { section, ...copy } = sizes();
  copy.title.heading_alignment = "right";
  copy.title.meta_alignment = "center";
  copy.content.text_alignment = "center";
  copy.share.share_alignment = "right";
  copy.custom_liquid.custom_liquid = "<p>Text</p><p style='font-size:19px'>Authored</p>";
  const blocks = Object.entries(copy).map(([k, v]) => block(k, v));
  blocks.push(block("custom_liquid", { custom_liquid: "<p>More</p>", text_alignment: "right" }, "extra"));
  const local = { ...section, comments_heading_alignment: "center", comment_text_alignment: "right",
    form_heading_alignment: "right", form_alignment: "center", post_text: literal, show_arrow: true };
  for (const dir of ["ltr", "rtl"]) {
    await draw(page, article({ blocks, local, count: 11, moderated: true, form: failure }), dir);
    const metric = (selector, property) => page.locator(selector).first().evaluate((el, key) => getComputedStyle(el)[key], property);
    for (const width of [749, 750]) {
      await resize(page, width);
      let i = 0;
      for (const fields of Object.values(roles)) {
        for (const selector of Object.values(fields)) {
          assert.equal(await metric(selector, "fontSize"), (width < 750 ? 10 : 30) + i++ + "px", selector);
        }
      }
      const field = width < 750 ? section.field_px_mobile : section.field_px;
      for (const selector of ["form label", ".valor-article__comment-moderation", "form [role=alert]"])
        assert.equal(await metric(selector, "fontSize"), field * 0.875 + "px");
      for (const selector of ["header h1", "[data-block=extra] p", ".valor-article__comment-body p", "form h3"])
        assert.equal(await metric(selector, "textAlign"), "end", selector);
      for (const selector of ["header p", "[data-block=content] p", "#comments h2", "form label"])
        assert.equal(await metric(selector, "textAlign"), "center", selector);
      for (const selector of [".valor-article__share", ".valor-article__comment-meta"])
        assert.equal(await metric(selector, "justifyContent"), "end", selector);
      assert.equal(await metric("form input", "textAlign"), "start");
      assert.equal(await metric("[data-block=extra] p", "fontSize"), "16px");
      assert.equal(await metric("[data-block=custom_liquid] p + p", "fontSize"), "19px");
    }
    const button = page.getByRole("button", { name: literal });
    assert.equal(await button.locator('[aria-hidden="true"]').count(), 1);
    assert.equal(await button.locator("b").count(), 0);
  }
});

test("raw and already escaped comment authors both show as literal text once", async (t) => {
  const page = await open(t);
  const name = "O'Brien & <b>Pat</b>";
  const entries = comments(2);
  entries[0].author = name;
  entries[1].author = "O&#39;Brien &amp; &lt;b&gt;Pat&lt;/b&gt;";
  await draw(page, article({ count: entries.length, post: { comments: entries } }));
  const authors = page.locator(".valor-article__comment-author");
  assert.deepEqual(await authors.allTextContents(), [name, name]);
  assert.equal(await authors.locator("*").count(), 0);
});

test("comment anchors, page boundaries and responses preserve the published list", async (t) => {
  const page = await open(t);
  const words = JSON.parse(read("locales/en.default.json")).blog;
  await draw(page, article());
  assert.equal(await page.locator("#comments").count(), 0);
  for (const n of [0, 1, 3, 10, 11]) {
    const local = { pagination_previous_text: "Earlier", pagination_next_text: "Later", post_text: "   " };
    for (const current_page of n > 10 ? [1, 2] : [1]) {
      await draw(page, article({ count: n, local, current_page, translations: { "blog.comment_post": "Post & go" } }));
      assert.equal((await page.locator("#comments h2").textContent()).trim(), n ? n + (n === 1 ? " comment" : " comments") : words.comments);
      const ids = await page.locator("#comments li[id]").evaluateAll((els) => els.map((el) => el.id));
      const first = (current_page - 1) * 10;
      assert.deepEqual(ids, comments(n).slice(first, first + 10).map((comment) => String(comment.id)));
      assert.equal(await page.locator("#comments nav").count(), n > 10 ? 1 : 0);
      if (n > 10) assert.equal(await page.locator("#comments nav a").filter({ hasText: current_page === 1 ? "Later" : "Earlier" }).getAttribute("href"),
        url + "?page=" + (3 - current_page));
      assert.equal(await page.getByRole("button", { name: "Post & go" }).count(), 1);
      assert.equal(await page.locator("form button svg").count(), 0);
    }
  }
  for (const moderated of [false, true]) {
    await draw(page, article({ count: 1, moderated, form: success }));
    assert.equal((await page.locator("[role=status]").textContent()).trim(), moderated ? words.comment_pending : words.comment_added);
    assert.equal(await page.locator(".valor-article__comment").count(), 1);
    assert.equal(await page.locator(".valor-article__comment-moderation").count(), Number(moderated));
  }
  await draw(page, article({ count: 1, form: failure }));
  assert.equal(await page.locator("[role=status]").count(), 0);
  assert.equal(await page.locator("#CommentBody").getAttribute("aria-describedby"), "CommentErrors");
  assert.match(await page.locator("#CommentErrors").textContent(), /Write a message/);
  assert.equal(await page.locator("#CommentAuthor").inputValue(), failure.author);
});

test("the share lines move together and comment rules stay inside their list", async (t) => {
  const page = await open(t);
  await resize(page, 1280);
  for (const [length, width, thickness] of [["content", 608, 1], ["page", 1160, 10], ["full", null, 0]]) {
    const share = { share_line_width: thickness, share_line_length: length, share_line_color: "#663355" };
    await draw(page, article({ byType: { share }, count: 2, local: { comment_line_width: thickness, comment_line_color: "#663355" } }));
    const lines = await page.locator(".valor-article__share-wrap .valor-divider").evaluateAll((els) => els.map((el) => {
      const s = getComputedStyle(el, "::before");
      return [parseFloat(s.width), parseFloat(s.height), s.backgroundColor];
    }));
    assert.deepEqual(lines, Array(2).fill([width ?? await page.evaluate(() => document.documentElement.clientWidth), thickness, "rgb(102, 51, 85)"]));
    assert.deepEqual(await page.locator(".valor-article__comment").evaluateAll((els) => els.map((el) => {
      const s = getComputedStyle(el);
      return [parseFloat(s.borderTopWidth), parseFloat(s.borderBottomWidth), s.borderTopColor];
    })), [[thickness, 0, "rgb(102, 51, 85)"], [thickness, thickness, "rgb(102, 51, 85)"]]);
  }
});

test("rich copy scrolls locally and extreme sizes wrap in both directions", async (t) => {
  const page = await open(t);
  const { section, ...byType } = sizes(8, 108);
  Object.assign(byType.share, { twitter_text: word, share_alignment: "right", share_line_length: "full" });
  byType.content.text_alignment = "right";
  const local = { ...section, post_text: word, show_arrow: true };
  const post = { title: word, content: rich, author: word };
  byType.title.show_author = true;
  for (const dir of ["ltr", "rtl"]) {
    await draw(page, article({ byType, local, post, count: 11, moderated: true }), dir);
    for (const width of [320, 390, 750]) {
      await resize(page, width);
      const result = await page.evaluate(() => {
        const root = document.querySelector("[data-block=content]");
        const scroll = [...root.querySelectorAll(".rte,pre")].map((e) => e.scrollWidth > e.clientWidth);
        const overflow = [...document.querySelectorAll("article *")].filter((el) => {
          const box = el.getBoundingClientRect();
          return (box.left < -1 || box.right > innerWidth + 1) && !el.closest("table, pre, .visually-hidden");
        }).map((el) => el.className || el.localName);
        return [document.documentElement.scrollWidth - document.documentElement.clientWidth, scroll, getComputedStyle(root.querySelector("ul")).listStylePosition,
          getComputedStyle(root.querySelector("h2")).fontSize, overflow];
      });
      assert.deepEqual(result, [0, [true, true], "inside", width < 750 ? "162px" : "15px", []], dir + " " + width);
    }
  }
});
