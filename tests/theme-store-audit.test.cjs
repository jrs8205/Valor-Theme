const { test, before, after } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const playwright = require("playwright");

// VALOR_BROWSER=webkit|firefox runs the same tests on another engine.
const engine = playwright[process.env.VALOR_BROWSER || "chromium"];
// The Tab key, where it can be tested: the WebKit build that runs these tests
// moves focus to links neither with Tab nor with Option+Tab.
const TAB = engine.name() === "webkit" ? null : "Tab";

// Findings of the Theme Store audit of 2026-11-18 that were fixed in the
// theme: the password page's logo width, the third menu level in the plain
// desktop dropdown, the comment count on blog cards, product titles that are
// shown in full on cards, and asset addresses without a hard-coded protocol.
// Liquid is read from the source; the styles run in a browser.
const root = path.resolve(__dirname, "..");
const read = (...p) => fs.readFileSync(path.join(root, ...p), "utf8");
const markupOf = (source) => source.replace(/{%\s*schema\s*%}[\s\S]*?{%\s*endschema\s*%}/, "");

let browser;
before(async () => {
  browser = await engine.launch({ headless: true });
});
after(async () => {
  await Promise.race([browser?.close(), new Promise((resolve) => setTimeout(resolve, 5000).unref())]);
});

async function open(t, html, width = 1200) {
  const page = await browser.newPage({ viewport: { width, height: 800 } });
  const errors = [];
  page.on("pageerror", (error) => errors.push(error.message));
  t.after(async () => {
    await page.close();
    assert.deepEqual(errors, [], "no script errors");
  });
  await page.setContent(html);
  return page;
}

// --- Password page logo ------------------------------------------------------

test("the password page builds the logo's width before the image tag, not after it", () => {
  const source = markupOf(read("sections", "password.liquid"));
  const output = source.match(/{{\s*section\.settings\.logo\b[\s\S]*?}}/);
  assert.ok(output, "the logo is printed from section.settings.logo");
  const afterTag = output[0].split("image_tag")[1];
  assert.ok(afterTag, "through image_tag");
  assert.doesNotMatch(
    afterTag,
    /\|\s*(append|prepend|replace)\b/,
    "no filter after image_tag: it would work on the finished <img> tag, not on the style value",
  );
  assert.match(afterTag, /style:\s*logo_style\b/);
  assert.match(source, /assign logo_style = 'max-width: ' \| append: logo_max \| append: 'px'/);
  assert.ok(source.indexOf("assign logo_style") < output.index, "and the value exists before it is used");
});

// --- Third menu level in the plain desktop dropdown --------------------------

const headerSource = read("sections", "header.liquid");
const headerStyles = headerSource.match(/{%\s*stylesheet\s*%}([\s\S]*?){%\s*endstylesheet\s*%}/)[1];

test("the plain desktop dropdown renders a menu's third level", () => {
  const dropdown = headerSource.match(/<ul class="valor-header__submenu">([\s\S]*?)\n {16}<\/ul>/);
  assert.ok(dropdown, "the dropdown list");
  const loop = dropdown[1].match(/{% for child in link\.links %}([\s\S]*?){% endfor %}\s*$/);
  assert.ok(loop, "one item per second-level link");
  assert.match(loop[1], /{%-?\s*if child\.links != blank\s*-?%}/, "a child with links of its own");
  assert.match(
    loop[1],
    /<ul class="valor-header__submenu-sublist">\s*{% for grandchild in child\.links %}\s*<li>\s*<a href="{{ grandchild\.url }}">{{ grandchild\.title }}<\/a>/,
    "gets them listed under it",
  );
});

const dropdownPage = (dir = "ltr") => `<!doctype html><html dir="${dir}"><head><meta charset="utf-8">
  <style>:root { --color-foreground: #333333; --color-background: #ffffff; --font-body--weight-bold: 700; } body { margin: 40px; font: 16px/1.5 sans-serif; } a { color: inherit; text-decoration: none; }</style>
  <style>${headerStyles}</style></head><body>
  <ul style="list-style: none; margin: 0; padding: 0; display: flex; gap: 2rem;">
    <li class="valor-header__menu-item" style="position: relative">
      <a href="#shop" class="valor-header__menu-link" id="top">Shop</a>
      <ul class="valor-header__submenu">
        <li><a href="#tops" id="tops">Tops</a>
          <ul class="valor-header__submenu-sublist">
            <li><a href="#tees" id="tees">T-shirts</a></li>
            <li><a href="#long" id="long">A third level menu item with a long title of fifty characters</a></li>
          </ul>
        </li>
        <li><a href="#bottoms" id="bottoms">Bottoms</a></li>
      </ul>
    </li>
  </ul></body></html>`;

for (const dir of ["ltr", "rtl"]) {
  test(`third-level links show in the open dropdown, set in under their parent and inside its box (${dir})`, async (t) => {
    const page = await open(t, dropdownPage(dir));
    assert.equal(await page.locator("#tees").isVisible(), false, "closed: nothing shows");
    await page.locator("#top").focus();
    for (const id of ["tops", "tees", "long", "bottoms"]) {
      assert.equal(await page.locator(`#${id}`).isVisible(), true, `${id} shows in the open dropdown`);
    }
    const textStart = (id) =>
      page.locator(`#${id}`).evaluate((el) => {
        const range = document.createRange();
        range.selectNodeContents(el);
        const box = range.getBoundingClientRect();
        return getComputedStyle(el).direction === "rtl" ? -box.right : box.left;
      });
    const inset = (await textStart("tees")) - (await textStart("tops"));
    assert.ok(inset >= 8 && inset <= 24, `the third level is set in a little from the second (${inset}px)`);
    assert.equal(
      await page.locator(".valor-header__submenu-sublist").evaluate((el) => getComputedStyle(el).listStyleType),
      "none",
      "and its list has no markers of its own",
    );
    const panel = await page.locator(".valor-header__submenu").boundingBox();
    for (const id of ["tees", "long"]) {
      const box = await page.locator(`#${id}`).boundingBox();
      assert.ok(
        box.x >= panel.x - 0.5 && box.x + box.width <= panel.x + panel.width + 0.5,
        `${id} lies inside the dropdown's width`,
      );
      assert.ok(box.y + box.height <= panel.y + panel.height + 0.5, `${id} lies inside the dropdown's height`);
    }
    const order = [];
    if (TAB) {
      for (let i = 0; i < 4; i += 1) {
        await page.keyboard.press(TAB);
        order.push(await page.evaluate(() => document.activeElement.id));
      }
    } else {
      // What Tab depends on: the links in document order that are rendered and
      // not taken out of the tab order. Each is then given the focus in turn.
      const ids = await page.evaluate(() =>
        [...document.querySelectorAll(".valor-header__submenu a")]
          .filter((a) => a.getClientRects().length > 0 && a.tabIndex >= 0)
          .map((a) => a.id),
      );
      for (const id of ids) {
        await page.locator(`#${id}`).focus();
        order.push(await page.evaluate(() => document.activeElement.id));
      }
    }
    assert.deepEqual(order, ["tops", "tees", "long", "bottoms"], "the keyboard goes through them in reading order");
    assert.equal(await page.locator("#tees").isVisible(), true, "and the dropdown stays open on the way");
  });
}

// --- Comment count on blog cards --------------------------------------------

test("a blog card shows the post's comment count when the blog takes comments", () => {
  const source = markupOf(read("sections", "blog.liquid"));
  const card = source.match(/<div class="valor-blog-card__body">([\s\S]*?)<h2 class="valor-blog-card__title/);
  assert.ok(card, "the card's meta line comes before its title");
  assert.match(card[1], /blog\.comments_enabled\?/, "only when comments are on for the blog");
  assert.match(card[1], /article\.comments_count > 0/, "and the post has some");
  assert.match(
    card[1],
    /<span class="valor-blog-card__comments">\s*{{-?\s*'blog\.comments_count' \| t: count: article\.comments_count\s*-?}}\s*<\/span>/,
  );
  assert.match(
    card[1],
    /{%-?\s*if show_date or show_author or show_comment_count\s*-?%}\s*<p class="valor-blog-card__meta">/,
    "the meta line is there for the count alone too",
  );
});

test("the comment count has a singular and a plural form", () => {
  const locale = JSON.parse(read("locales", "en.default.json"));
  assert.deepEqual(locale.blog.comments_count, { one: "{{ count }} comment", other: "{{ count }} comments" });
});

// --- Product titles on cards --------------------------------------------------

const cardStyles = read("assets", "product-card.css");
const cardPage = (title) => `<!doctype html><html><head><meta charset="utf-8">
  <style>:root { --font-heading-scale: 1; } body { margin: 0; font: 16px/1.5 sans-serif; }</style>
  <style>${cardStyles}</style></head><body>
  <div style="width: 160px"><h3 class="valor-card__title"><a class="valor-card__title-link" href="/products/tee">${title}</a></h3></div>
  </body></html>`;

test("a product title that needs more than two lines on a card is shown in full", async (t) => {
  const page = await open(
    t,
    cardPage("Organic cotton long sleeve crew neck relaxed fit t-shirt in washed midnight blue"),
  );
  const measured = await page.locator(".valor-card__title").evaluate((el) => {
    const link = el.querySelector("a").getBoundingClientRect();
    const box = el.getBoundingClientRect();
    const line = parseFloat(getComputedStyle(el).lineHeight);
    return {
      lines: Math.round(link.height / line),
      cut: link.bottom - box.bottom,
      overflow: getComputedStyle(el).overflow,
    };
  });
  assert.ok(measured.lines > 2, `the title takes ${measured.lines} lines here`);
  assert.ok(measured.cut <= 0.5, `none of it lies outside the title's box (${measured.cut}px did)`);
  assert.equal(measured.overflow, "visible", "and nothing clips it");
});

test("a short product title still keeps room for two lines, so prices line up across a row", async (t) => {
  const page = await open(t, cardPage("Tee"));
  const measured = await page.locator(".valor-card__title").evaluate((el) => ({
    height: el.getBoundingClientRect().height,
    line: parseFloat(getComputedStyle(el).lineHeight),
  }));
  assert.ok(Math.abs(measured.height - 2 * measured.line) <= 1, `${measured.height}px for a ${measured.line}px line`);
});

test("the product card's Liquid does not shorten the title either", () => {
  const snippet = read("snippets", "product-card.liquid");
  assert.doesNotMatch(snippet, /product\.title[^}]*\|\s*truncate/, "no truncate filter on product.title");
});

// --- Asset addresses ----------------------------------------------------------

test("no stylesheet, script or module is linked with a hard-coded http or https", () => {
  const folders = ["layout", "sections", "snippets", "templates", "blocks"];
  const found = [];
  for (const folder of folders) {
    for (const file of fs.readdirSync(path.join(root, folder))) {
      if (!file.endsWith(".liquid")) continue;
      const source = markupOf(read(folder, file));
      const patterns = [
        /<link\b[^>]*\bhref="https?:\/\/[^"]*"/g,
        /<script\b[^>]*\bsrc="https?:\/\/[^"]*"/g,
        /\bimport\b[^;'"]*\bfrom\s*['"]https?:\/\/[^'"]*['"]/g,
        /\bimport\s*\(\s*['"]https?:\/\/[^'"]*['"]/g,
      ];
      for (const pattern of patterns) {
        for (const match of source.matchAll(pattern)) found.push(`${folder}/${file}: ${match[0].slice(0, 90)}`);
      }
    }
  }
  assert.deepEqual(found, []);
});

test("the two assets from Shopify's own CDN keep their addresses, without the protocol", () => {
  assert.match(
    read("snippets", "product-media-gallery.liquid"),
    /href="\/\/cdn\.shopify\.com\/shopifycloud\/model-viewer-ui\/assets\/v1\.0\/model-viewer-ui\.css"/,
  );
  assert.match(
    read("layout", "theme.liquid"),
    /import \* as StandardEvents from '\/\/cdn\.shopify\.com\/storefront\/standard-events\.js';/,
  );
});
