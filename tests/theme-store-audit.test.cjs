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
const { pixel } = require("./footer-fixture.cjs");
const markupOf = (source) => source.replace(/{%\s*schema\s*%}[\s\S]*?{%\s*endschema\s*%}/, "");

let browser;
before(async () => {
  browser = await engine.launch({ headless: true });
});
after(async () => {
  await Promise.race([browser?.close(), new Promise((resolve) => setTimeout(resolve, 5000).unref())]);
});

async function open(t, html, width = 1200, height = 800) {
  const page = await browser.newPage({ viewport: { width, height } });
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
  assert.doesNotMatch(source, /\boptions\./);
  assert.match(source, /\n      {%- render 'section-prose',\s+copy: shop\.password_message,\s+copy_class: 'valor-password__message',/);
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
  const dropdown = headerSource.match(/^([ \t]*)<ul class="valor-header__submenu">([\s\S]*?)\n\1<\/ul>/m);
  assert.ok(dropdown, "the dropdown list");
  const loop = dropdown[2].match(/{% for child in link\.links %}([\s\S]*?){% endfor %}\s*$/);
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

test("third-level links have the colour scheme's text colour, undimmed, as the second-level links have", async (t) => {
  const page = await open(t, dropdownPage());
  await page.locator("#top").focus();
  const colour = (id) => page.locator(`#${id}`).evaluate((el) => getComputedStyle(el).color);
  assert.equal(await colour("tops"), "rgb(51, 51, 51)");
  assert.equal(await colour("tees"), "rgb(51, 51, 51)", "a text colour that just meets the contrast need still does");
});

// --- A menu panel longer than the room under the header ------------------------

// The script that measures the room when a panel opens (sections/header.liquid).
const menuRoomScript = (headerSource.match(/<script>\s*(\/\* Menu panel room[\s\S]*?)<\/script>/) || [])[1] || "";

// A page with a bar above a header that stays at the top of the window, as
// the theme's header does by default. Red page, green header, blue bar: what
// shows through a see-through part of the panel is told by its colour.
// kind: "dropdown" (the plain list) or "mega" (the mega menu panel).
// start: how far from the window's starting edge the menu begins, in px.
// atEnd: the menu stands at the far end of the header instead, as the last
// items of a long menu do. longName: the text of the first third-level link.
const menuPage = ({
  kind = "dropdown",
  groups = 4,
  perGroup = 5,
  dir = "ltr",
  start = 40,
  atEnd = false,
  longName = "",
} = {}) => {
  const children = Array.from({ length: groups }, (_, g) => {
    const links = Array.from(
      { length: perGroup },
      (_, i) =>
        `<li><a href="#g${g}l${i}" id="g${g}l${i}">${longName && g === 0 && i === 0 ? longName : `Group ${g + 1} link ${i + 1}`}</a></li>`,
    ).join("");
    if (kind === "mega") {
      return `<li class="valor-header__mega-column"><a href="#g${g}" class="valor-header__mega-heading" id="g${g}">Group ${g + 1}</a><ul class="valor-header__mega-sublist">${links}</ul></li>`;
    }
    return `<li><a href="#g${g}" id="g${g}">Group ${g + 1}</a>${perGroup ? `<ul class="valor-header__submenu-sublist">${links}</ul>` : ""}</li>`;
  }).join("");
  const panel =
    kind === "mega"
      ? `<div class="valor-header__mega"><div class="valor-header__mega-inner valor-header__mega-inner--links-only"><div class="valor-header__mega-links"><ul class="valor-header__mega-list">${children}</ul></div></div></div>`
      : `<ul class="valor-header__submenu">${children}</ul>`;
  return `<!doctype html><html dir="${dir}"><head><meta charset="utf-8">
  <style>*, *::before, *::after { box-sizing: border-box; }
    :root { --color-foreground: #333333; --color-background: #ffffff; --font-body--weight-bold: 700; }
    body { margin: 0; background: rgb(255, 0, 0); font: 16px/1.5 sans-serif; } a { color: inherit; text-decoration: none; }
    .bar { height: 40px; background: rgb(0, 0, 255); }
    .head { position: sticky; top: 0; height: 80px; padding-inline: ${start}px 40px; display: flex; align-items: center; justify-content: ${atEnd ? "flex-end" : "flex-start"}; background: rgb(0, 128, 0); }
    main { height: 3000px; }</style>
  <style>${headerStyles}</style></head><body>
  <div class="bar"></div>
  <div class="head"><ul class="valor-header__menu-list">
    <li class="valor-header__menu-item${kind === "mega" ? " valor-header__menu-item--mega" : ""}">
      <a href="#shop" class="valor-header__menu-link" id="top">Shop</a>${panel}
    </li>
  </ul></div>
  <main></main>
  <script>${menuRoomScript}</script></body></html>`;
};

const WINDOW_HEIGHT = 640;
const atItsEnd = (page, selector) =>
  page.waitForFunction((selector) => {
    const el = document.querySelector(selector);
    return el.scrollTop > 0 && el.scrollTop + el.clientHeight >= el.scrollHeight - 1;
  }, selector);

// The wheel turned once more at a panel's end does not move the page under
// it (overscroll-behavior). The WebKit build that runs these tests does not
// know the property at all (CSS.supports says so; Safari has had it since
// 16): there the page moves, and the callers check that the panel is still
// usable afterwards.
async function wheelAtTheEnd(page, scrolled) {
  await page.mouse.wheel(0, 400);
  await page.waitForTimeout(200);
  if (await page.evaluate(() => CSS.supports("overscroll-behavior", "contain"))) {
    assert.equal(await page.evaluate(() => window.scrollY), scrolled, "the page stays where it was");
  }
}

// scrolled 0: the bar is above the header, so the panel starts lower in the
// window. scrolled 700: the header is pinned to the top of the window, where
// scrolling the page can never bring the end of a long panel into view.
for (const scrolled of [0, 700]) {
  test(`a dropdown longer than the room under the header ends inside the window and scrolls inside itself (page scrolled ${scrolled}px)`, async (t) => {
    const page = await open(t, menuPage(), 1200, WINDOW_HEIGHT);
    await page.evaluate((y) => window.scrollTo(0, y), scrolled);
    await page.hover("#top");
    const panel = page.locator(".valor-header__submenu");
    assert.equal(await panel.isVisible(), true);
    const box = await panel.boundingBox();
    assert.ok(box.y + box.height <= WINDOW_HEIGHT, `the dropdown ends at ${box.y + box.height}px`);
    const last = page.locator("#g3l4");
    const hiddenAt = (await last.boundingBox()).y;
    assert.ok(hiddenAt >= box.y + box.height - 8, "the last link starts out beyond the dropdown's end");

    // The pointer goes down from the link, over the gap, into the dropdown,
    // and the wheel turns there.
    await page.mouse.move(box.x + 60, box.y + 60, { steps: 8 });
    assert.equal(await panel.isVisible(), true, "crossing the gap under the link does not close it");
    await page.mouse.wheel(0, 3000);
    await atItsEnd(page, ".valor-header__submenu");
    const shown = await last.boundingBox();
    assert.ok(shown.y >= box.y, "the last link is in the dropdown now");
    assert.ok(shown.y + shown.height <= box.y + box.height + 0.5, "all of it");
    assert.ok(shown.y + shown.height <= WINDOW_HEIGHT, "and inside the window");

    // The box is drawn where it was, however far its content has moved; the
    // gap above it stays empty, with no link showing through it.
    assert.equal(await pixel(page, box.x + 4, box.y + 6), "rgb(0, 128, 0)", "the gap shows the header behind it");
    assert.equal(await pixel(page, box.x + 4, box.y + 18), "rgb(255, 255, 255)", "the box has its background");
    assert.equal(await pixel(page, box.x + 4, box.y + box.height - 14), "rgb(255, 255, 255)", "down to its lower edge");

    await wheelAtTheEnd(page, scrolled);
    assert.equal(await panel.isVisible(), true, "the dropdown is still open");
    const still = await last.boundingBox();
    assert.ok(still.y >= 0 && still.y + still.height <= WINDOW_HEIGHT, "with its last link in the window");

    // Closed and opened again, it starts from its first link.
    await page.mouse.move(700, 400, { steps: 4 });
    assert.equal(await panel.isVisible(), false, "the pointer left: closed");
    await page.hover("#top");
    assert.equal(await panel.isVisible(), true);
    assert.equal(await panel.evaluate((el) => el.scrollTop), 0, "opened again it is at its start");
    const again = await panel.boundingBox();
    assert.ok(again.y + again.height <= WINDOW_HEIGHT, "and ends inside the window where the header is now");
  });
}

for (const dir of ["ltr", "rtl"]) {
  test(`the keyboard brings every link of a long dropdown into view, with a focus ring drawn inside the dropdown (${dir})`, async (t) => {
    const page = await open(t, menuPage({ dir }), 1200, WINDOW_HEIGHT);
    await page.locator("#top").focus();
    const box = await page.locator(".valor-header__submenu").boundingBox();
    assert.ok(box.y + box.height <= WINDOW_HEIGHT, "opened with the keyboard it ends inside the window too");
    const top = box.y + 12 - 0.5;
    const bottom = box.y + box.height - 8 + 0.5;
    for (const id of ["g0", "g1l2", "g3l4", "g0"]) {
      const target = page.locator("#" + id);
      await target.focus();
      await page.waitForFunction(({ id, top, bottom }) => {
        const el = document.getElementById(id);
        const rect = el.getBoundingClientRect();
        return document.activeElement === el && rect.top >= top && rect.bottom <= bottom;
      }, { id, top, bottom }, { timeout: 1000 });
      const link = await target.boundingBox();
      assert.ok(link.y >= top, `${id} is not under the gap above the box`);
      assert.ok(link.y + link.height <= bottom, `${id} is inside the box`);
      const ring = await target.evaluate((el) => {
        const range = document.createRange();
        range.selectNodeContents(el);
        const text = range.getBoundingClientRect();
        const list = el.closest(".valor-header__submenu");
        const inner = list.getBoundingClientRect();
        // The part of the list that is not under a scrollbar.
        const start = inner.left + list.clientLeft;
        return {
          shown: el.matches(":focus-visible"),
          style: getComputedStyle(el).outlineStyle,
          width: parseFloat(getComputedStyle(el).outlineWidth),
          offset: parseFloat(getComputedStyle(el).outlineOffset),
          textInside: text.left >= start - 0.5 && text.right <= start + list.clientWidth + 0.5,
        };
      });
      assert.equal(ring.shown, true, "the focus is shown");
      assert.equal(ring.style, "solid");
      assert.ok(ring.width >= 2 && ring.offset <= -ring.width, `the ring lies inside the link (${ring.offset}px)`);
      assert.equal(ring.textInside, true, `${id}: the text is clear of the list's edges and its scrollbar`);
    }

    // Left at its end, closed and opened again: it starts from its first
    // link. (A closed list's links cannot take the focus, so the keyboard
    // always opens it from the top link.)
    const panel = page.locator(".valor-header__submenu");
    await page.locator("#g3l4").focus();
    await page.waitForFunction(() => document.querySelector(".valor-header__submenu").scrollTop > 0, null, { timeout: 1000 });
    await page.evaluate(() => document.activeElement.blur());
    assert.equal(await panel.isVisible(), false, "the focus left: closed");
    await page.locator("#top").focus();
    assert.equal(await panel.evaluate((el) => el.scrollTop), 0, "opened again it is at its start");
    // The pointer coming over the list while a link inside has the focus
    // does not take that link out of view.
    await page.locator("#g3l4").focus();
    await page.mouse.move(700, 400);
    await page.hover("#g3l3");
    const last = await page.locator("#g3l4").boundingBox();
    assert.ok(
      last.y + last.height <= box.y + box.height - 8 + 0.5 && last.y >= box.y + 12 - 0.5,
      "the link that has the focus stays in view when the pointer arrives",
    );
  });
}

test("a short dropdown is as tall as its links, has nothing to scroll and keeps its box and its line", async (t) => {
  const page = await open(t, menuPage({ groups: 2, perGroup: 0 }), 1200, WINDOW_HEIGHT);
  await page.hover("#top");
  const measured = await page.locator(".valor-header__submenu").evaluate((el) => ({
    scrollable: el.scrollHeight - el.clientHeight,
    height: el.getBoundingClientRect().height,
    links: [...el.querySelectorAll("a")].reduce((sum, a) => sum + a.getBoundingClientRect().height, 0),
    width: el.getBoundingClientRect().width,
  }));
  assert.equal(measured.scrollable, 0);
  assert.ok(
    Math.abs(measured.height - (measured.links + 12 + 8)) <= 0.5,
    `the links, the gap above the box and the space under it (${measured.height}px)`,
  );
  assert.ok(Math.abs(measured.width - 192) <= 0.5, "at its smallest width, with no room kept for a scrollbar");
  const box = await page.locator(".valor-header__submenu").boundingBox();
  assert.equal(await pixel(page, box.x + 4, box.y + 6), "rgb(0, 128, 0)", "the gap is see-through");
  assert.equal(await pixel(page, box.x + 4, box.y + 30), "rgb(255, 255, 255)", "the box has its background");
  // The line around the box: a tenth of the text colour over the background.
  for (const [name, x, y] of [
    ["left", box.x, box.y + 30],
    ["right", box.x + box.width - 1, box.y + 30],
    ["top", box.x + 40, box.y + 12],
    ["bottom", box.x + 40, box.y + box.height - 9],
  ]) {
    const channels = (await pixel(page, x, y)).match(/\d+/g).map(Number);
    assert.ok(
      channels.every((c) => Math.abs(c - 235) <= 2),
      `the ${name} edge has the line (${channels})`,
    );
  }
});

for (const scrolled of [0, 700]) {
  test(`a mega menu longer than the room under the header ends inside the window and scrolls inside itself (page scrolled ${scrolled}px)`, async (t) => {
    const page = await open(t, menuPage({ kind: "mega", perGroup: 30 }), 1200, WINDOW_HEIGHT);
    await page.evaluate((y) => window.scrollTo(0, y), scrolled);
    await page.locator("#top").focus();
    const panel = page.locator(".valor-header__mega-inner");
    assert.equal(await panel.isVisible(), true);
    const box = await panel.boundingBox();
    assert.ok(box.y + box.height <= WINDOW_HEIGHT, `the panel ends at ${box.y + box.height}px`);
    const last = page.locator("#g3l29");
    assert.ok((await last.boundingBox()).y >= box.y + box.height - 40, "the last link starts out beyond its end");
    await page.mouse.move(box.x + 200, box.y + 100);
    await page.mouse.wheel(0, 3000);
    await atItsEnd(page, ".valor-header__mega-inner");
    const shown = await last.boundingBox();
    assert.ok(shown.y >= box.y && shown.y + shown.height <= box.y + box.height, "the last link is in the panel now");
    assert.ok(shown.y + shown.height <= WINDOW_HEIGHT, "and inside the window");
    await wheelAtTheEnd(page, scrolled);
    const still = await last.boundingBox();
    assert.ok(still.y >= 0 && still.y + still.height <= WINDOW_HEIGHT, "the last link is still in the window");
    // The keyboard: the first link again. The panel is measured anew, as it
    // has moved with the header where the page moved.
    await page.locator("#g0").focus();
    const first = await page.locator("#g0").boundingBox();
    const now = await panel.boundingBox();
    assert.ok(first.y >= now.y && first.y + first.height <= now.y + now.height, "the keyboard brings a link into view");
  });
}

test("a mega menu that fits has nothing to scroll", async (t) => {
  const page = await open(t, menuPage({ kind: "mega", perGroup: 5 }), 1200, WINDOW_HEIGHT);
  await page.locator("#top").focus();
  assert.equal(await page.locator(".valor-header__mega-inner").evaluate((el) => el.scrollHeight - el.clientHeight), 0);
});

test("a mega menu's third-level links have the colour scheme's text colour, undimmed, as its headings have", async (t) => {
  const page = await open(t, menuPage({ kind: "mega" }), 1200, WINDOW_HEIGHT);
  await page.locator("#top").focus();
  const colour = (id) => page.locator(`#${id}`).evaluate((el) => getComputedStyle(el).color);
  assert.equal(await colour("g0"), "rgb(51, 51, 51)");
  assert.equal(await colour("g0l0"), "rgb(51, 51, 51)", "a text colour that just meets the contrast need still does");
});

// --- Review round 7: an open panel and the window ------------------------------

test("a long dropdown that is open while the window gets lower is measured again, and stays where it was scrolled to", async (t) => {
  const page = await open(t, menuPage(), 1200, 800);
  await page.hover("#top");
  const panel = page.locator(".valor-header__submenu");
  const box = await panel.boundingBox();
  await page.mouse.move(box.x + 60, box.y + 60, { steps: 4 });
  await page.mouse.wheel(0, 3000);
  await atItsEnd(page, ".valor-header__submenu");
  const scrolledTo = await panel.evaluate((el) => el.scrollTop);

  await page.setViewportSize({ width: 1200, height: 450 });
  await page.waitForFunction(() => {
    const el = document.querySelector(".valor-header__submenu");
    return window.innerHeight === 450 && el.getBoundingClientRect().bottom <= 450;
  });
  assert.equal(await panel.isVisible(), true, "still open");
  assert.ok((await panel.evaluate((el) => el.scrollTop)) >= scrolledTo, "not sent back to its start");
  await page.mouse.wheel(0, 3000);
  await atItsEnd(page, ".valor-header__submenu");
  const last = await page.locator("#g3l4").boundingBox();
  assert.ok(last.y + last.height <= 450, `the last link ends at ${last.y + last.height}px in a window 450px high`);

  await page.setViewportSize({ width: 1200, height: 800 });
  await page.waitForFunction(() => {
    const el = document.querySelector(".valor-header__submenu");
    return window.innerHeight === 800 && el.getBoundingClientRect().height > 450;
  });
  assert.ok((await panel.boundingBox()).y + (await panel.boundingBox()).height <= 800, "and it takes the room back");
});

test("a long mega menu that is open while the window gets lower is measured again", async (t) => {
  const page = await open(t, menuPage({ kind: "mega", perGroup: 30 }), 1200, 800);
  await page.locator("#top").focus();
  const panel = page.locator(".valor-header__mega-inner");
  const box = await panel.boundingBox();
  await page.mouse.move(box.x + 200, box.y + 100);
  await page.mouse.wheel(0, 3000);
  await atItsEnd(page, ".valor-header__mega-inner");
  await page.setViewportSize({ width: 1200, height: 450 });
  await page.waitForFunction(() => {
    const el = document.querySelector(".valor-header__mega-inner");
    return window.innerHeight === 450 && el.getBoundingClientRect().bottom <= 450;
  });
  assert.ok((await panel.evaluate((el) => el.scrollTop)) > 0, "not sent back to its start");
  await page.mouse.wheel(0, 3000);
  await atItsEnd(page, ".valor-header__mega-inner");
  const last = await page.locator("#g3l29").boundingBox();
  assert.ok(last.y + last.height <= 450, `the last link ends at ${last.y + last.height}px`);
});

// Where a dropdown and the text of its links lie, and the window's width.
const acrossTheWindow = (page) =>
  page.evaluate(() => {
    const panel = document.querySelector(".valor-header__submenu");
    const rect = panel.getBoundingClientRect();
    const texts = [...panel.querySelectorAll("a")].map((a) => {
      const range = document.createRange();
      range.selectNodeContents(a);
      const box = range.getBoundingClientRect();
      return { id: a.id, left: box.left, right: box.right, lines: Math.round(box.height / 24) };
    });
    const top = document.getElementById("top").getBoundingClientRect();
    return {
      view: document.documentElement.clientWidth,
      left: rect.left,
      right: rect.right,
      texts,
      link: { left: top.left, right: top.right },
    };
  });
const EDGE = 16;
const A_LONG_NAME = "Waterproof insulated mountaineering jackets and shells for winter expeditions";

for (const dir of ["ltr", "rtl"]) {
  test(`a dropdown at the far end of the menu with a long third-level name is moved inside the window, its names on one line (${dir})`, async (t) => {
    const page = await open(t, menuPage({ dir, atEnd: true, perGroup: 2, longName: A_LONG_NAME }), 990, WINDOW_HEIGHT);
    await page.hover("#top");
    const s = await acrossTheWindow(page);
    assert.ok(s.left >= EDGE - 0.5, `the dropdown starts at ${s.left}px`);
    assert.ok(s.right <= s.view - EDGE + 0.5, `and ends at ${s.right}px in a window ${s.view}px wide`);
    for (const text of s.texts) {
      assert.ok(text.left >= s.left && text.right <= s.right, `${text.id}: the text lies inside the dropdown`);
      assert.equal(text.lines, 1, `${text.id}: on one line`);
    }
    assert.ok(s.left <= s.link.left + 0.5 && s.right >= s.link.right - 0.5, "the dropdown still lies under its link");
    // The pointer goes from the link down into the dropdown without it closing.
    const box = await page.locator(".valor-header__submenu").boundingBox();
    const from = await page.locator("#top").boundingBox();
    await page.mouse.move(from.x + from.width / 2, box.y + 40, { steps: 6 });
    assert.equal(await page.locator(".valor-header__submenu").isVisible(), true);
  });

  test(`a dropdown whose longest name is wider than the window breaks the name into lines and fills the window's width (${dir})`, async (t) => {
    const page = await open(
      t,
      menuPage({ dir, atEnd: true, perGroup: 2, longName: `${A_LONG_NAME} and ${A_LONG_NAME.toLowerCase()}` }),
      990,
      WINDOW_HEIGHT,
    );
    await page.locator("#top").focus();
    const s = await acrossTheWindow(page);
    assert.ok(s.left >= EDGE - 0.5 && s.right <= s.view - EDGE + 0.5, `from ${s.left}px to ${s.right}px`);
    const long = s.texts.find((text) => text.id === "g0l0");
    assert.ok(long.lines > 1, "the long name takes more than one line");
    for (const text of s.texts) {
      assert.ok(text.left >= s.left && text.right <= s.right, `${text.id}: the text lies inside the dropdown`);
    }
    assert.equal(s.texts.find((text) => text.id === "g1").lines, 1, "a short name stays on one line");
  });
}

test("a dropdown that fits where it opens is not moved, and its names stay on one line", async (t) => {
  const page = await open(t, menuPage({ perGroup: 2, longName: A_LONG_NAME }), 1200, WINDOW_HEIGHT);
  await page.hover("#top");
  const s = await acrossTheWindow(page);
  assert.ok(Math.abs(s.left - s.link.left) <= 0.5, "it starts where its link starts");
  assert.ok(s.texts.every((text) => text.lines === 1));
});

test("a dropdown that is open while the window gets narrower is moved inside it, and back when the window is wide again", async (t) => {
  const page = await open(t, menuPage({ start: 700, perGroup: 2, longName: A_LONG_NAME }), 1500, WINDOW_HEIGHT);
  await page.locator("#top").focus();
  let s = await acrossTheWindow(page);
  assert.ok(Math.abs(s.left - s.link.left) <= 0.5, "1500px: it fits where it opens");
  await page.setViewportSize({ width: 990, height: WINDOW_HEIGHT });
  await page.waitForFunction(
    () => document.querySelector(".valor-header__submenu").getBoundingClientRect().right <= window.innerWidth,
  );
  s = await acrossTheWindow(page);
  assert.ok(s.left >= EDGE - 0.5 && s.right <= s.view - EDGE + 0.5, `990px: from ${s.left}px to ${s.right}px`);
  await page.setViewportSize({ width: 1500, height: WINDOW_HEIGHT });
  await page.waitForFunction(() => {
    const panel = document.querySelector(".valor-header__submenu").getBoundingClientRect();
    return (
      window.innerWidth === 1500 &&
      Math.abs(panel.left - document.getElementById("top").getBoundingClientRect().left) <= 0.5
    );
  });
});
// --- Comment count on blog cards --------------------------------------------

test("a blog card shows the post's comment count when the blog takes comments", () => {
  const source = markupOf(read("sections", "blog.liquid"));
  const card = source.match(/<div class="valor-blog-card__body [^"]+">([\s\S]*?)render 'editorial-copy'/);
  assert.ok(card, "the card's meta line comes before its title");
  assert.match(card[1], /render 'article-meta',[\s\S]*post: article,[\s\S]*comments_enabled: blog\.comments_enabled\?/);
  const meta = markupOf(read("snippets", "article-meta.liquid"));
  assert.match(meta, /if comments_enabled and post\.comments_count > 0/);
  assert.match(meta, /{{-?\s*'blog\.comments_count' \| t: count: post\.comments_count\s*-?}}/);
  assert.match(meta, /if has_date or has_author or show_comment_count\s*-?%}\s*<p /, "the count can stand alone");
});

test("the comment count has a singular and a plural form", () => {
  const locale = JSON.parse(read("locales", "en.default.json"));
  assert.deepEqual(locale.blog.comments_count, { one: "{{ count }} comment", other: "{{ count }} comments" });
});

// --- Product titles on cards --------------------------------------------------

const cardStyles = read("assets", "product-card.css");
const cardPage = (title) => `<!doctype html><html><head><meta charset="utf-8">
  <style>body { margin: 0; font: 16px/1.5 sans-serif; }</style>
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
  for (const file of ["product-card.liquid", "product-card-horizontal.liquid"]) {
    const snippet = read("snippets", file);
    assert.doesNotMatch(snippet, /product\.title[^}]*\|\s*truncate/, `${file}: no truncate filter on product.title`);
  }
});

// The small card with the image beside the text (complementary products on
// the product page): snippets/product-card-horizontal.liquid.
const horizontalCardPage = (title) => `<!doctype html><html><head><meta charset="utf-8">
  <style>:root { --color-foreground: #333333; --color-background: #ffffff; --valor-border-strong: #cccccc; } body { margin: 0; font: 16px/1.5 sans-serif; }</style>
  <style>${cardStyles}</style></head><body>
  <div style="width: 260px"><a href="/products/tee" class="valor-card-horizontal">
    <div class="valor-card-horizontal__media"><div class="valor-card-horizontal__placeholder"></div></div>
    <div class="valor-card-horizontal__info">
      <div class="valor-card-horizontal__title">${title}</div>
      <div class="valor-card-horizontal__price"><span class="valor-card-horizontal__price-current">€29.00</span></div>
    </div>
  </a></div></body></html>`;

for (const [name, title] of [
  ["many words", "Organic cotton long sleeve crew neck relaxed fit t-shirt in washed midnight blue"],
  ["one long word", "Baumwolllangarmrundhalsausschnittfreizeithemd in Mitternachtsblau gewaschen"],
]) {
  test(`a product title that needs more than two lines on the small card beside its image is shown in full (${name})`, async (t) => {
    const page = await open(t, horizontalCardPage(title));
    const measured = await page.locator(".valor-card-horizontal__title").evaluate((el) => {
      const range = document.createRange();
      range.selectNodeContents(el);
      const text = range.getBoundingClientRect();
      const box = el.getBoundingClientRect();
      const card = el.closest(".valor-card-horizontal").getBoundingClientRect();
      const price = el.parentElement.querySelector(".valor-card-horizontal__price").getBoundingClientRect();
      return {
        lines: Math.round(text.height / parseFloat(getComputedStyle(el).lineHeight)),
        cut: text.bottom - box.bottom,
        beside: text.right - card.right,
        overflow: getComputedStyle(el).overflow,
        priceBelow: price.top - text.bottom,
        priceInCard: card.bottom - price.bottom,
      };
    });
    assert.ok(measured.lines > 2, `the title takes ${measured.lines} lines here`);
    assert.ok(measured.cut <= 0.5, `none of it lies under the title's box (${measured.cut}px did)`);
    assert.ok(measured.beside <= 0, `or beside the card (${measured.beside}px did)`);
    assert.equal(measured.overflow, "visible", "and nothing clips it");
    assert.ok(measured.priceBelow >= 0, "the price comes after the whole title");
    assert.ok(measured.priceInCard >= 0, "inside the card, which grew with it");
  });
}

test("no product card style caps a title's lines", () => {
  assert.doesNotMatch(cardStyles, /line-clamp/);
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

// --- Review round 8: a window with less room than a panel was once given at least ---

for (const [kind, selector, last, perGroup] of [
  ["dropdown", ".valor-header__submenu", "#g3l4", 5],
  ["mega menu", ".valor-header__mega-inner", "#g3l29", 30],
]) {
  test(`a ${kind} in a window 150px high, under a header pinned to its top, ends inside the window, and its last link can be reached`, async (t) => {
    const LOW = 150;
    const page = await open(t, menuPage({ kind: kind === "dropdown" ? "dropdown" : "mega", perGroup }), 1100, LOW);
    await page.evaluate(() => window.scrollTo(0, 700));
    if (kind === "dropdown") await page.hover("#top");
    else await page.locator("#top").focus();
    const panel = page.locator(selector);
    assert.equal(await panel.isVisible(), true);
    const box = await panel.boundingBox();
    assert.ok(box.y + box.height <= LOW, `the panel ends at ${box.y + box.height}px in a window ${LOW}px high`);
    assert.ok(box.height >= 30, `and has the room that is left (${box.height}px)`);
    await page.mouse.move(box.x + 60, box.y + box.height - 8, { steps: 8 });
    assert.equal(await panel.isVisible(), true);
    await page.mouse.wheel(0, 6000);
    await atItsEnd(page, selector);
    const shown = await page.locator(last).boundingBox();
    const middle = shown.y + shown.height / 2;
    assert.ok(middle >= box.y && middle <= LOW, `the last link's middle is at ${middle}px`);
    assert.equal(
      await page.evaluate(({ x, y, last }) => document.elementFromPoint(x, y) === document.querySelector(last), {
        x: shown.x + shown.width / 2,
        y: middle,
        last,
      }),
      true,
      "and the pointer finds it there",
    );
  });
}
