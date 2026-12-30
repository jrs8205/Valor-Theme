const { test } = require("node:test");
const assert = require("node:assert/strict");
const { read } = require("./footer-fixture.cjs");
const { editorMarkup, event, trackEditor } = require("./editor-fixture.cjs");
const {
  sectionPages,
  checkFields,
  schemaLabel,
  model,
  schemas,
  markup,
  screen,
  sampleImage,
  ordinaryHeader,
} = require("./section-render.cjs");
const banner = "image-banner",
  slides = "slideshow",
  promo = "promo-grid",
  names = [banner, slides, promo];
const open = sectionPages(4500);

function campaign(name, size, adapt = false) {
  const s = model(name);
  Object.assign(s.settings, {
    height_mobile: adapt ? "adapt" : "medium",
    height_desktop: adapt ? "adapt" : "large",
    image_height: adapt ? "adapt" : "medium",
  });
  const image = { ...sampleImage(0), aspect_ratio: 2, width: 1500 };
  const heading = "Your favourite layers for winter",
    copy = "<p>Explore the latest collection. Find your new favourite coat.</p>";
  if (name === banner) {
    s.settings.image_desktop = image;
    s.blocks[0].settings.heading = heading;
    s.blocks[1].settings.subheading = copy;
  } else {
    Object.assign(s.blocks[0].settings, { heading, text: copy, image });
    if (name === promo) {
      s.blocks[1].settings.card_size = "wide";
      s.blocks[2].settings.heading = "Accessories";
    }
  }
  if (size)
    for (const owner of [s, ...s.blocks])
      for (const key of Object.keys(owner.settings)) if (/_px(_mobile)?$/.test(key)) owner.settings[key] = size;
  return s;
}
const draw = (s) => markup(s.id, s);

test("media groups, translations, saved alignment paths and the home template", () => {
  const groups = [
    [["Colors", "Image", "Text", "Layout"], ["Heading"], ["Subheading"], ["Button 1", "Button 2"]],
    [
      ["Colors", "Layout", "Spacing"],
      ["Colors", "Image", "Eyebrow", "Heading", "Text", "Button 1", "Button 2", "Layout"],
    ],
    [
      ["Colors", "Heading", "Text", "Layout", "Spacing"],
      ["Colors", "Image", "Eyebrow", "Heading", "Text", "Button", "Layout"],
    ],
  ];
  for (const [i, name] of names.entries()) {
    const schema = schemas[name];
    assert.doesNotMatch(read("sections/" + name + ".liquid"), /heading_size/);
    for (const [j, owner] of [schema, ...schema.blocks].entries()) {
      const fields = owner.settings;
      checkFields(name, fields, groups[i][j]);
      for (const f of fields) {
        if (f.id?.endsWith("alignment")) {
          const same =
            name === promo && !j
              ? f.id === "text_alignment"
                ? "heading"
                : null
              : f.id.includes("heading")
                ? "text"
                : null;
          assert.deepEqual(
            f.options.map((o) => o.value),
            [...(same ? [same] : []), "left", "center", "right"],
          );
          if (same) {
            assert.equal(f.default, same);
            assert.equal(schemaLabel(f.options[0].label), "Same as " + same);
          }
        }
        if (f.id?.startsWith("show_button")) assert.equal(f.default, true);
        if (f.id?.includes("button") && f.id.includes("_px")) assert.match(f.visible_if, /block.settings.show_button/);
      }
    }
  }
  const home = JSON.parse(read("templates/index.json")).sections.image_banner;
  assert.deepEqual(home.blocks.heading.settings, {
    heading_px: 60,
    heading_px_mobile: 32,
  });
});
test("empty campaigns have editor examples only, real blocks retain priority and optional media", async (t) => {
  const p = await open(t);
  for (const name of names) {
    const s = campaign(name);
    s.location = "template";
    s.index = 1;
    await screen(p, 390, draw(s));
    assert.equal(await p.locator("img").first().getAttribute("fetchpriority"), "high");
    s.blocks = [];
    await screen(p, 390, draw(s));
    assert.equal(await p.locator("[data-slide],article").count(), 0);
    if (name !== banner) {
      await screen(p, 390, markup(name, s, { request: { design_mode: true } }));
      const examples = p.locator("[data-slide] h2,article h3");
      assert.equal(await examples.count(), name === slides ? 1 : 3);
      assert.equal(
        await examples.first().evaluate((e) => getComputedStyle(e).fontSize),
        name === slides ? "32px" : "24px",
      );
    }
  }
});
test("independent action switches, links and labels omit every empty row and preserve block colors", async (t) => {
  const p = await open(t);
  for (const name of [banner, slides]) {
    const s = model(name);
    if (name === slides) s.blocks.length = 1;
    const a = s.blocks.at(-1).settings;
    Object.assign(name === banner ? s.settings : a, { button_text_color: "#123456" });
    const one = name === banner ? "_1" : "";
    a.button_label_2 = 'A & "B" <b>';
    for (const key of [
      "show_button_1",
      "button_label" + one,
      "button_link" + one,
      "show_button_2",
      "button_label_2",
      "button_link_2",
      "both",
    ]) {
      const b = structuredClone(s),
        f = b.blocks.at(-1).settings;
      const second = key.endsWith("2");
      if (key === "both") f.show_button_1 = f.show_button_2 = false;
      else f[key] = key.startsWith("show") ? false : "";
      await screen(p, 390, draw(b));
      const row = p.locator(".valor-hero__buttons,.valor-slideshow__buttons");
      if (key === "both") {
        assert.equal(await row.count(), 0);
        continue;
      }
      const act = row.locator("a");
      assert.equal(await act.count(), 1, key);
      assert.equal(await act.getAttribute("href"), second ? "#shop" : "#story");
      if (!second) assert.equal((await act.innerText()).trim(), 'A & "B" <b>');
      assert.match(await act.getAttribute("class"), second ? /primary/ : /secondary/);
      assert.equal(await act.evaluate((e) => getComputedStyle(e).color), "rgb(18, 52, 86)");
    }
  }
});
test("promo action needs a destination, leaves the whole card named and keeps rich links separate", async (t) => {
  const p = await open(t),
    s = model(promo);
  const [a, b, c] = s.blocks.map((x) => x.settings);
  a.link = "";
  b.show_button = false;
  Object.assign(c, { heading: "Winter & spring", text: '<p>See <a href="#details">details</a>.</p>' });
  await screen(p, 800, draw(s));
  const cards = p.locator("article");
  assert.equal(await cards.nth(0).locator("a,.valor-button").count(), 0);
  assert.equal(await cards.nth(1).locator(".valor-button").count(), 0);
  assert.equal(await cards.nth(1).getByRole("link", { name: "Promotion" }).count(), 1);
  assert.equal(
    await cards
      .nth(2)
      .getByRole("link", { name: /Shop now.*Winter & spring/ })
      .count(),
    1,
  );
  assert.equal(await cards.nth(2).locator("a").count(), 2);
  await p.locator('a[href="#details"]').click({ trial: true });
  await cards
    .nth(2)
    .locator(".valor-promo-card__link")
    .click({ trial: true, position: { x: 6, y: 6 } });
  b.heading = "";
  await screen(p, 390, draw(s));
  assert.equal(
    await cards.nth(1).locator("a").getAttribute("aria-label"),
    JSON.parse(read("locales/en.default.json")).sections.promo_grid.card_link,
  );
});
test("desktop and phone inheritance, forced edges, real centers and hanging list indents in both directions", async (t) => {
  const p = await open(t);
  for (const dir of ["ltr", "rtl"])
    for (const align of ["left", "center", "right"]) {
      const [a, b, c] = names.map((n) => model(n));
      const mobile = { left: "right", right: "center", center: "left" }[align];
      const copy =
        "<p>Words</p><ul><li>Choose soft wool layers for cooler days and add a lightweight jacket for the journey home.</li></ul><h2>More</h2>";
      Object.assign(a.settings, { desktop_content_alignment: align, mobile_content_alignment: mobile });
      a.blocks[1].settings.subheading = copy;
      Object.assign(b.blocks[0].settings, { content_alignment: align, mobile_content_alignment: mobile, text: copy });
      Object.assign(c.settings, { heading_alignment: align, text: copy });
      Object.assign(c.blocks[0].settings, { content_alignment: align, content_position: "middle-right", text: copy });
      for (const override of [false, true]) {
        if (override) {
          Object.assign(a.blocks[0].settings, { desktop_heading_alignment: mobile, mobile_heading_alignment: align });
          Object.assign(b.blocks[0].settings, { heading_alignment: mobile, mobile_heading_alignment: align });
          c.blocks[0].settings.heading_alignment = mobile;
          c.settings.text_alignment = mobile;
        }
        for (const w of [390, 990]) {
          await screen(p, w, [a, b, c].map(draw).join(""));
          const rows = await p.evaluate((dir) => {
            document.documentElement.dir = dir;
            return [
              ".valor-hero__content",
              ".valor-slideshow__content",
              ".valor-promo-card__group",
              ".valor-promo-grid__header",
            ].map((sel) => {
              const root = document.querySelector(sel),
                q = (s) => root.querySelector(s),
                css = (e) => getComputedStyle(e);
              const pos = (e) => {
                const r = document.createRange();
                r.selectNodeContents(e);
                const x = r.getBoundingClientRect(),
                  box = root.getBoundingClientRect(),
                  pad = parseFloat(css(root).paddingLeft);
                return [
                  x.left - box.left - pad,
                  (x.left + x.right - box.left - box.right) / 2,
                  box.right - x.right - pad,
                ];
              };
              return {
                heading: pos(q("h2,h3")),
                body: pos(q("p:not([class])")),
                marker: css(q("ul")).listStylePosition,
                indent: parseFloat(css(q("ul")).paddingInlineStart),
                size: parseFloat(css(q(".rte h2")).fontSize),
              };
            });
          }, dir);
          rows.forEach((r, i) => {
            const text = i === 3 && override ? mobile : i >= 2 || w >= 750 ? align : mobile;
            const heading = i === 3 ? align : !override ? text : i === 2 || w >= 750 ? mobile : align;
            const edge = (side) => (side === "center" ? 1 : (side === "left") === (dir === "ltr") ? 0 : 2);
            const label = JSON.stringify({ w, dir, i, text, heading, r });
            assert.ok(Math.abs(r.heading[edge(heading)]) < 1 && Math.abs(r.body[edge(text)]) < 1, label);
            assert.equal(r.marker, text === "left" ? "outside" : "inside", label);
            assert.equal(r.indent > 0, text === "left");
            assert.equal(r.size, w < 750 ? 24 : 30);
          });
        }
      }
    }
});

// Measure each picture in its own coordinates, including off-screen slides.
function geometry() {
  const rect = (e) => e.getBoundingClientRect();
  const items = [...document.querySelectorAll(".valor-hero,[data-slide],article")];
  const errors = [];
  for (const item of items) {
    const media = rect(item.querySelector('[class$="__media"]'));
    const area = rect(item),
      img = item.querySelector("img");
    if (Math.abs(area.height - media.height) > 1 || (img && Math.abs(rect(img).height - area.height) > 1))
      errors.push(["media", item.className, area.height, media.height, img && rect(img).height]);
    for (const el of item.querySelectorAll("h1,h2,h3,p,li,.valor-button")) {
      const b = rect(el);
      if (
        b.top < media.top - 1 ||
        b.bottom > media.bottom + 1 ||
        b.left < media.left - 1 ||
        b.right > media.right + 1 ||
        el.scrollWidth > el.clientWidth + 1
      )
        errors.push([
          item.className,
          el.tagName,
          el.textContent.slice(0, 12),
          b.x,
          b.y,
          b.width,
          b.height,
          media,
          el.scrollWidth,
        ]);
    }
  }
  if (document.documentElement.scrollWidth > document.documentElement.clientWidth + 1) errors.push("page");
  return errors;
}
test("pictures grow with ordinary, large, boxed and unbroken copy in fixed and Adapt layouts", async (t) => {
  const p = await open(t);
  for (const size of [0, 40, 8, 108])
    for (const adapt of [false, true]) {
      const parts = names.map((n) => campaign(n, size, adapt));
      for (const s of parts) {
        s.settings.show_text_box = adapt;
        s.settings.columns_desktop = 4;
        if (s.id === slides) s.blocks[0].settings.show_text_box = adapt;
        if (size === 108) {
          const rich = "<h1>W</h1><ol><li>Winter</li></ol><p>WWWWWWWW</p>";
          if (s.id === banner) s.blocks[1].settings.subheading = rich;
          else s.blocks[0].settings.text = rich;
        }
      }
      for (const w of [390, 800, 1440, 320, 749, 750, 990]) {
        await screen(p, w, parts.map(draw).join(""));
        assert.deepEqual(await p.evaluate(geometry), [], JSON.stringify({ w, size, adapt }));
      }
    }
});
test("ordinary campaign words remain whole on the phone and across the desktop breakpoint", async (t) => {
  const p = await open(t);
  for (const w of [390, 750, 800, 990, 1280, 1440]) {
    await screen(p, w, names.map((n) => draw(campaign(n))).join(""));
    const split = await p.evaluate(() => {
      const errors = [];
      for (const el of document.querySelectorAll("p,h2,h3,.valor-button")) {
        const n = el.firstChild;
        if (n.nodeType !== 3) continue;
        for (const m of n.data.matchAll(/\S+/g)) {
          const r = document.createRange();
          r.setStart(n, m.index);
          r.setEnd(n, m.index + m[0].length);
          if (r.getClientRects().length > 1) errors.push([el.className, m[0]]);
        }
      }
      return errors;
    });
    assert.deepEqual(split, [], String(w));
  }
});
test("transparent header shadow stays inside the page with a vertical scrollbar", async (t) => {
  const p = await open(t),
    a = campaign(banner);
  a.settings.enable_transparent_header = true;
  for (const w of [390, 990, 1440]) {
    await screen(
      p,
      w,
      markup("header", ordinaryHeader(6, "left")) +
        '<main id="MainContent">' +
        draw(a) +
        '</main><div style="height:1200px;flex:none"></div>',
    );
    assert.equal(
      await p.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth),
      0,
      String(w),
    );
  }
});
test("preset banner and Shop now retain their original spacing and padding", async (t) => {
  const p = await open(t),
    a = model(banner);
  a.blocks[2].settings.button_link_1 = a.blocks[2].settings.button_link_2 = "";
  for (const [title, lines] of [[a.blocks[0].settings.heading, 2], ["Image banner", 1]]) {
    a.blocks[0].settings.heading = title;
    await screen(p, 390, draw(a) + draw(campaign(promo)));
    const result = await p.evaluate(() => [
      document.querySelector(".valor-hero__content").getBoundingClientRect().height,
      parseFloat(getComputedStyle(document.querySelector(".valor-promo-card__button")).paddingLeft),
    ]);
    assert.ok(Math.abs(result[0] - (lines * 32 * 1.1 + 16 + 16 * 1.5 + 16)) < 0.1, JSON.stringify(result));
    assert.equal(result[1], 28);
  }
});
test("transparent header clears campaigns even at the top, mobile below keeps the media separate", async (t) => {
  const p = await open(t);
  for (const name of [banner, slides]) {
    const s = campaign(name, 40, true);
    s.settings.enable_transparent_header = true;
    s.settings.desktop_content_position = "top-left";
    s.blocks[0].settings.content_position = "top-left";
    for (const width of [390, 990, 1440]) {
      await screen(
        p,
        width,
        markup("header", ordinaryHeader(8, "center")) + '<main id="MainContent">' + draw(s) + "</main>",
      );
      const gap = await p.evaluate(
        () =>
          document.querySelector(".valor-hero__content,.valor-slideshow__content").getBoundingClientRect().top -
          document.querySelector(".valor-section-header").getBoundingClientRect().bottom,
      );
      assert.ok(gap >= 0, name + " " + width + " " + gap);
    }
    if (name === banner) {
      s.settings.show_text_below = true;
      await screen(p, 390, draw(s));
      const media = await p.locator(".valor-hero__media").boundingBox(),
        content = await p.locator(".valor-hero__content").boundingBox();
      assert.ok(content.y >= media.y + media.height);
    }
  }
});
const start = (p) => p.addScriptTag({ content: read("assets/slideshow.js") });
for (const order of ["stale", "added", "same", "first after reload"]) {
  test("the held slide pauses the replacement slideshow (" + order + " block selection)", async (t) => {
    const page = await open(t, { reducedMotion: "no-preference" });
    const s = model(slides);
    Object.assign(s.settings, { autoplay: true, pause_on_hover: false, autoplay_interval: 3 });
    await screen(page, 750, editorMarkup(s) + '<div class="shopify-section"></div>');
    const select = await trackEditor(t, page, s);
    await start(page);
    const state = () => page.locator("valor-slideshow").evaluate((el) => [el.currentIndex, !!el.timer]);
    assert.deepEqual(await state(), [0, true]);
    if (order === "added" || order === "first after reload") {
      await select();
      if (order === "added") s.blocks.push({ ...s.blocks[1], id: "new" });
      assert.deepEqual(await state(), [0, true]);
    } else {
      if (order === "stale") {
        await select(0);
        await select(0, "deselect");
      }
      await select(1);
      assert.deepEqual(await state(), [1, false]);
    }
    const held = order === "added" ? 2 : 1;
    await select.replace(order === "stale" ? 0 : held);
    assert.deepEqual(await state(), [held, false]);
    if (order === "stale") {
      await page.waitForTimeout(3200);
      assert.deepEqual(await state(), [held, false]);
    }
    if (order === "same") {
      const root = page.locator("#shopify-section-slideshow");
      await root.evaluate((el) => el.nextElementSibling.after(el));
      assert.deepEqual(await state(), [1, true]);
      await event(root, "reorder", s.id);
      assert.deepEqual(await state(), [1, false]);
    }
    await select(held, "deselect");
    assert.deepEqual(await state(), [held, true]);
    if (order === "same") {
      s.blocks.push({ ...s.blocks[1], id: "duplicate" });
      await select.replace(2);
      assert.deepEqual(await state(), [2, false]);
    }
  });
}

test("unequal slides keep the same frame through startup, line buttons, keyboard, swipe and editor selection", async (t) => {
  for (const dir of ["ltr", "rtl"])
    for (const w of [390, 990]) {
      const p = await open(t);
      const s = campaign(slides, 40, true);
      s.settings.autoplay = true;
      s.blocks[1].settings.text = "<p>Short.</p>";
      await screen(p, w, '<main dir="' + dir + '">' + editorMarkup(s) + '</main><div id="next">Next</div>');
      const select = await trackEditor(t, p, s);
      const measure = () =>
        p.evaluate(() =>
          [
            ...document.querySelectorAll("[data-slide],.valor-slideshow__media,.valor-slideshow__line-controls,#next"),
          ].map((e) => {
            const b = e.getBoundingClientRect();
            return [b.top, b.height];
          }),
        );
      const first = await measure();
      await start(p);
      assert.deepEqual(await measure(), first);
      const check = async (i) => {
        await p
          .waitForFunction((i) => {
            const v = document.querySelector("valor-slideshow");
            return v.currentIndex === i && Math.abs(v.viewport.scrollLeft - v.getSlideOffset(v.slides[i])) < 1;
          }, i)
          .catch(async (e) => {
            throw new Error(
              JSON.stringify({
                w,
                dir,
                i,
                actual: await p
                  .locator("valor-slideshow")
                  .evaluate((s) => [
                    s.initialized,
                    s.currentIndex,
                    s.viewport?.scrollLeft,
                    s.slides?.length,
                    s.slides?.map((x) => s.getSlideOffset(x)),
                    s.outerHTML.slice(0, 100),
                  ]),
              }),
              { cause: e },
            );
          });
        assert.deepEqual(await measure(), first);
        assert.equal(await p.locator("[aria-current=true]").getAttribute("data-slide-index"), String(i));
        assert.equal(await p.locator('[data-slide][aria-hidden=true] a:not([tabindex="-1"])').count(), 0);
        assert.equal(await p.locator("valor-slideshow").evaluate((s) => s.timer), null);
      };
      await check(0);
      await p.locator("[data-slide-button]").last().click();
      await check(1);
      await p.locator("[data-slide-button]").last().focus();
      await p.keyboard.press(dir === "ltr" ? "ArrowLeft" : "ArrowRight");
      await check(0);
      await p.evaluate((dir) => {
        const v = document.querySelector("[data-slideshow-viewport]");
        for (const [type, x] of [
          ["touchstart", 150],
          ["touchend", dir === "ltr" ? 260 : 40],
        ]) {
          const event = new Event(type);
          Object.defineProperty(event, "changedTouches", { value: [{ clientX: x, clientY: 45 }] });
          v.dispatchEvent(event);
        }
      }, dir);
      await check(1);
      await select(0);
      await check(0);
      assert.equal(
        await p.locator("[data-slideshow-viewport]").evaluate((v) => getComputedStyle(v).scrollBehavior),
        "auto",
      );
    }
});
test("autoplay advances, stays paused through focus and hover and responds to reduced motion", async (t) => {
  const p = await open(t, { reducedMotion: "no-preference" }),
    s = model(slides);
  Object.assign(s.settings, { autoplay: true, autoplay_interval: 3 });
  await screen(p, 390, draw(s) + '<button id="outside">Other</button>');
  await p.mouse.move(350, 850);
  await start(p);
  await p.waitForFunction(() => document.querySelector("valor-slideshow").currentIndex === 1);
  const paused = async (expected) =>
    assert.equal(await p.locator("valor-slideshow").evaluate((s) => s.timer === null), expected);
  await p.locator("valor-slideshow").hover();
  await paused(true);
  await p.locator("[data-slide-button]").first().focus();
  await p.mouse.move(350, 850);
  await paused(true);
  await p.keyboard.press("Enter");
  await paused(true);
  await p.locator("#outside").focus();
  await paused(false);
  await p.emulateMedia({ reducedMotion: "reduce" });
  await p.waitForFunction(() => !document.querySelector("valor-slideshow").timer);
  await p.emulateMedia({ reducedMotion: "no-preference" });
  await p.waitForFunction(() => !!document.querySelector("valor-slideshow").timer);
});

test("sweep 300 to 2600 by half pixels for picture bounds, snapped widths and card tracks", async (t) => {
  const p = await open(t);
  const [a, b, c] = names.map((n) => campaign(n, 108, true));
  a.settings.show_text_box = true;
  b.blocks[0].settings.show_text_box = true;
  c.settings.columns_desktop = 4;
  c.settings.column_gap = c.settings.column_gap_mobile = 40;
  const long = "<h1>W</h1><ol><li>W</li></ol>";
  a.blocks[1].settings.subheading = long;
  for (const x of [b, c])
    Object.assign(x.blocks[0].settings, {
      heading: "W",
      text: long,
      content_alignment: "left",
      mobile_content_alignment: "left",
      button_label: "W",
    });
  a.settings.mobile_content_alignment = "left";
  const d = model(promo);
  d.id = "normal";
  d.blocks[2].settings.heading = "Accessories";
  await screen(p, 1440, [a, b, c].map(draw).join("") + markup(promo, d), "body{--page-width:100%}");
  const result = await p.evaluate(async () => {
    const frame = document.createElement("iframe"),
      ready = new Promise((resolve) => (frame.onload = resolve));
    frame.style.cssText = "height:60000px;position:absolute;top:0;left:0;border:0";
    frame.srcdoc = document.documentElement.outerHTML;
    document.body.replaceChildren(frame);
    await ready;
    const doc = frame.contentDocument;
    await doc.fonts.ready;
    const all = (sel) => [...doc.querySelectorAll(sel)],
      r = (e) => e.getBoundingClientRect();
    const items = all(".valor-hero,[data-slide],article").map((e) => [
      e,
      e.querySelector('[class$="__media"]'),
      [...e.querySelectorAll("p,li,h1,h2,h3,.valor-button")],
    ]);
    const slides = all("[data-slide]"),
      controls = doc.querySelector("fieldset"),
      v = doc.querySelector("[data-slideshow-viewport]");
    const words = all("#shopify-section-normal h3").map((h) => {
      const x = doc.createRange();
      x.selectNodeContents(h);
      return x;
    });
    const lastCard = doc.querySelector("#shopify-section-normal article:last-child");
    for (let w = 300; w <= 2600; w += 0.5) {
      frame.style.width = Math.floor(w) + "px";
      doc.body.style.width = w + "px";
      for (const [item, media, children] of items) {
        const box = r(media);
        if (
          Math.abs(r(item).height - box.height) > 1 ||
          (item.matches("article") && (box.left < -1 || box.right > w + 1))
        )
          return { w, box, where: item.className };
        for (const e of children) {
          const z = r(e);
          if (
            z.left < box.left - 1 ||
            z.right > box.right + 1 ||
            z.top < box.top - 1 ||
            z.bottom > box.bottom + 1 ||
            e.scrollWidth > e.clientWidth + 1
          )
            return {
              w,
              where: item.className,
              el: e.tagName,
              text: e.textContent.slice(0, 15),
              box,
              z,
              scroll: e.scrollWidth,
            };
        }
      }
      if (
        Math.abs(r(slides[1]).left - r(slides[0]).right) > 1 ||
        Math.abs(r(slides[0]).width - r(v).width) > 1 ||
        r(controls).top < r(v).bottom
      )
        return { w, reason: "slide geometry" };
      if (words.some((x) => x.getClientRects().length !== 1)) return { w, reason: "ordinary word" };
      if (w >= 750) {
        const card = r(lastCard);
        const title = r(words.at(-1));
        if (Math.min(title.left - card.left, card.right - title.right) < 15.9)
          return { w, reason: "promo inset", card, title };
      }
    }
    return null;
  });
  assert.equal(result, null, JSON.stringify(result));
});

test("inset photos still contain boxed wide letters and list markers, and neighboring sliders stay independent", async (t) => {
  const p = await open(t);
  for (const size of [39, 40, 41, 108]) {
    const [a, b, c] = names.map((n) => campaign(n, size, true));
    Object.assign(a.settings, { show_text_box: true, full_width_mobile: false, mobile_content_alignment: "left" });
    Object.assign(b.settings, { full_width: false });
    Object.assign(b.blocks[0].settings, { show_text_box: true, mobile_content_alignment: "left" });
    const rich = "<h1>W</h1><ol><li>W</li></ol>";
    a.blocks[1].settings.subheading = rich;
    b.blocks[0].settings.text = rich;
    c.blocks[0].settings.text = rich;
    for (const w of [300, 390, 749, 750, 990]) {
      await screen(p, w, [a, b, c].map(draw).join(""), size === 108 ? "" : "html{font-size:20px}");
      assert.deepEqual(await p.evaluate(geometry), [], JSON.stringify({ size, w }));
      for (const sel of [".valor-hero__buttons a", ".valor-slideshow__buttons a", ".valor-promo-card__button"]) {
        const got = await p
          .locator(sel)
          .first()
          .evaluate((e) => parseFloat(getComputedStyle(e).fontSize));
        assert.equal(got, size === 108 ? 108 : size * 1.25);
      }
    }
  }
});
test("many line controls stay reachable and the native scroller changes slides without moving content below", async (t) => {
  const p = await open(t);
  const s = model(slides);
  s.blocks = Array.from({ length: 12 }, (_, i) => ({ ...structuredClone(s.blocks[0]), id: "s" + i }));
  await screen(p, 390, draw(s) + '<p id="after">After</p>');
  const top = () => p.locator("#after").evaluate((e) => e.getBoundingClientRect().top);
  const y = await top();
  await start(p);
  const bounds = await p
    .locator("[data-slide-button]")
    .evaluateAll((buttons) =>
      buttons
        .map((b) => b.getBoundingClientRect())
        .every((r) => r.left >= 0 && r.right <= document.documentElement.clientWidth),
    );
  assert.equal(bounds, true);
  await p.locator("[data-slideshow-viewport]").evaluate((e) => e.scrollBy({ left: e.clientWidth }));
  await p.waitForFunction(() => document.querySelector("valor-slideshow").currentIndex === 1);
  assert.equal(await top(), y);
  await p.locator("[data-slide-button]").last().click();
  await p.waitForFunction(() => document.querySelector("valor-slideshow").currentIndex === 11);
  assert.equal(await top(), y);
});

test("focused slideshow indicators fit inside the picture section with zero bottom padding", async (t) => {
  const p = await open(t);
  await screen(p, 390, draw(model(slides)));
  await start(p);
  const button = p.locator("[data-slide-button]").first();
  await button.focus();
  const room = await button.evaluate((b) => {
    const css = getComputedStyle(b);
    return (
      b.closest("valor-slideshow").getBoundingClientRect().bottom -
      b.getBoundingClientRect().bottom -
      parseFloat(css.outlineWidth) -
      parseFloat(css.outlineOffset)
    );
  });
  assert.ok(room >= 0, String(room));
});

test("tablet tracks keep three small titles and the wide card spans two at 800", async (t) => {
  const p = await open(t),
    s = campaign(promo);
  for (const card of s.blocks) card.settings.heading_px = 24;
  Object.assign(s.blocks[0].settings, { heading: "Winter layers" });
  await screen(p, 800, draw(s));
  const [first, wide] = await p.locator("article").evaluateAll((cards) =>
    cards.map((e) => {
      const r = e.getBoundingClientRect();
      return [r.x, r.width, e.querySelector("h3").getBoundingClientRect().x - r.x];
    }),
  );
  const w = await p.evaluate(() => document.documentElement.clientWidth);
  assert.ok(Math.abs(first[0] - 52) < 1 && Math.abs(first[1] - (w - 104 - 40) / 3) < 1, JSON.stringify(first));
  assert.ok(Math.abs(wide[1] - (((w - 104 - 40) * 2) / 3 + 20)) < 1, JSON.stringify(wide));
  assert.ok(first[2] >= 28, JSON.stringify(first));
});

const controller = read("sections/header.liquid").match(
  /<script>\s*\/\* Sticky header controller[\s\S]*?<\/script>/,
)[0];
const settle = () => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));

// Hold the height of the text constant to isolate placement from the change
// from fluid to fixed type. In 2.4.0 the two vertical pads were unequal on
// mobile slides. The rest of the free space went above, below or half each.
for (const name of [banner, slides]) {
  test("resizing across a button wrap releases the spare line in " + name, async (t) => {
    const p = await open(t);
    const s = campaign(name);
    Object.assign(s.settings, {
      enable_transparent_header: true,
      image_height: "small",
      height_mobile: "small",
      desktop_content_position: "middle-center",
    });
    if (name === slides) s.blocks.length = 1;
    await screen(p, 390, '<main id="MainContent">' + draw(s) + "</main>", "html{--valor-measured-header-height:89px}");
    for (const width of [390, 396, 400, 500, 749, 390]) {
      await p.setViewportSize({ width, height: 900 });
      const [picture, copy] = await p.evaluate(() =>
        [".valor-hero,[data-slide]", ".valor-hero__content,.valor-slideshow__content"].map(
          (sel) => document.querySelector(sel).getBoundingClientRect().height,
        ),
      );
      const expected = name === banner ? Math.max(352, 89 + copy + 32) : Math.max(384, 89 + copy + 64);
      assert.ok(Math.abs(picture - expected) < 0.1, JSON.stringify({ width, picture, copy, expected }));
    }
  });

  for (const behavior of ["none", "always"]) {
    test("header clearance preserves 2.4.0 positions and height for " + name + " " + behavior, async (t) => {
      const p = await open(t);
      const s = campaign(name);
      Object.assign(s.settings, { enable_transparent_header: true, transparent_header_behavior: behavior });
      if (name === slides) s.blocks.length = 1;
      const header = markup("header", ordinaryHeader(6, "left"));
      for (const width of [390, 800, 1440]) {
        await p.goto("about:blank");
        await screen(
          p,
          width,
          header + controller + '<main id="MainContent">' + draw(s) + "</main>",
          ".valor-section-header {height:89px} .valor-hero__content > *, .valor-slideshow__content > * {display:none}",
        );
        await p.evaluate(settle);
        const failures = await p.evaluate(
          async ({ hero, width, behavior }) => {
            const errors = [];
            const frame = document.querySelector(".valor-hero,[data-slide]");
            const wrapper = frame.querySelector('[class*="__content-wrapper"]');
            const content = wrapper.firstElementChild;
            const section = document.querySelector(".valor-hero,valor-slideshow");
            const phone = width === 390;
            const pad = Math.max(32, Math.min(80, width * (hero ? 0.05 : 0.06)));
            const bottom = !hero && phone ? 64 : pad;
            for (const header of [89, 134, 80]) {
              document.querySelector(".valor-section-header").style.height = header + "px";
              await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
              const sticky = parseFloat(getComputedStyle(document.documentElement).scrollPaddingTop) || 0;
              if (sticky !== (behavior === "none" ? 0 : header)) errors.push({ header, sticky });
              for (const size of ["small", "medium"]) {
                const prefix = hero ? "valor-hero--" : "valor-slideshow--" + (phone ? "mobile-" : "") + "height-";
                section.classList.remove(...["large", "medium", "small"].map((x) => prefix + x));
                section.classList.add(prefix + size);
                const minHeight =
                  size === "small" ? (phone ? (hero ? 352 : 384) : 448) : phone ? (hero ? 448 : 512) : 608;
                for (const vertical of ["top", "middle", "bottom"])
                  for (const horizontal of ["left", "center", "right"]) {
                    const host = hero ? wrapper : frame;
                    const base = hero ? "valor-hero__content-wrapper--pos-" : "valor-slideshow__slide--content-";
                    host.classList.remove([...host.classList].find((c) => c.startsWith(base)));
                    host.classList.add(base + vertical + "-" + horizontal);
                    for (const height of hero ? [251, 270] : [150, 180]) {
                      content.style.height = height + "px";
                      const free = Math.max(0, minHeight - pad - bottom - height);
                      const oldTop = pad + free * { top: 0, middle: 0.5, bottom: 1 }[vertical];
                      const expectedTop = Math.max(oldTop, header);
                      const expectedHeight = Math.max(minHeight, expectedTop + height + bottom);
                      const rect = frame.getBoundingClientRect();
                      const top = content.getBoundingClientRect().top - rect.top;
                      if (Math.abs(rect.height - expectedHeight) > 0.1 || Math.abs(top - expectedTop) > 0.1)
                        errors.push({
                          width,
                          header,
                          size,
                          vertical,
                          horizontal,
                          height,
                          expectedHeight,
                          actual: rect.height,
                          expectedTop,
                          top,
                        });
                    }
                  }
              }
            }
            return errors.slice(0, 3);
          },
          { hero: name === banner, width, behavior },
        );
        assert.deepEqual(failures, []);
      }
    });
  }
}

for (const action of ["mouse", "tap", "swipe"]) {
  test("automatic change resumes a full interval after " + action, async (t) => {
    const p = await open(t, { hasTouch: action !== "mouse", reducedMotion: "no-preference" });
    const s = model(slides);
    s.blocks = Array.from({ length: 4 }, (_, i) => ({ ...structuredClone(s.blocks[0]), id: "s" + i }));
    Object.assign(s.settings, { autoplay: true, autoplay_interval: 3, pause_on_hover: true });
    await screen(p, 390, draw(s) + '<button id="outside">Outside</button>');
    await p.mouse.move(350, 880);
    await start(p);
    const second = p.locator("[data-slide-button]").nth(1);
    const index = () => p.locator("valor-slideshow").evaluate((s) => s.currentIndex);
    if (action === "mouse") {
      await second.click();
      assert.equal(await p.locator("valor-slideshow").evaluate((s) => s.timer), null);
      await p.mouse.move(350, 880);
    } else {
      await second.tap();
      if (action === "swipe") {
        await p.waitForTimeout(1000);
        // The middle swipe scrolls natively, unlike wraparound at either end.
        await p.locator("[data-slideshow-viewport]").evaluate((v) => {
          for (const [type, x] of [
            ["touchstart", 280],
            ["touchend", 60],
          ]) {
            const e = new Event(type, { bubbles: true });
            Object.defineProperty(e, "changedTouches", { value: [{ clientX: x, clientY: 75 }] });
            v.dispatchEvent(e);
            if (type === "touchstart") v.scrollBy({ left: v.clientWidth });
          }
        });
      }
    }
    const selected = action === "swipe" ? 2 : 1;
    await p.waitForTimeout(2500);
    assert.equal(await index(), selected);
    await p.waitForFunction((i) => document.querySelector("valor-slideshow").currentIndex === i, selected + 1, {
      timeout: 2000,
    });
  });
}

test("a mouse already over the picture at startup and a keyboard after a click both pause automatic change", async (t) => {
  const p = await open(t, { reducedMotion: "no-preference" });
  const s = model(slides);
  Object.assign(s.settings, { autoplay: true, pause_on_hover: true });
  await screen(p, 390, editorMarkup(s) + '<button id="outside">Outside</button>');
  const select = await trackEditor(t, p, s);
  await p.mouse.move(80, 120);
  await start(p);
  const paused = async (value) => assert.equal(await p.locator("valor-slideshow").evaluate((s) => !s.timer), value);
  await paused(true);
  await p.mouse.move(350, 880);
  await paused(false);
  const button = p.locator("[data-slide-button]").last();
  await button.click();
  await p.mouse.move(350, 880);
  await paused(false);
  await button.press("ArrowRight");
  await paused(true);
  await select(0);
  await p.locator("#outside").focus();
  await paused(true);
  await select(0, "deselect");
  await paused(false);
});

test("tablet tracks never create an implicit extra column for wide promos at a larger root size", async (t) => {
  const p = await open(t);
  for (const size of [24, 37, 38, 60]) {
    const s = campaign(promo);
    for (const card of s.blocks) card.settings.heading_px = size;
    await screen(p, 750, draw(s), "html{font-size:20px}");
    const widths = await p.locator("article").evaluateAll((els) => els.map((x) => x.getBoundingClientRect().width));
    assert.ok(
      widths.every((w) => w >= 240),
      JSON.stringify({ size, widths }),
    );
    assert.deepEqual(await p.evaluate(geometry), [], String(size));
  }
});

test("largest promo heading sets the tablet column count and keeps a rem on both sides", async (t) => {
  const p = await open(t);
  for (const size of [38, 24, 60]) {
    const s = model(promo);
    for (const b of s.blocks) b.settings.heading_px = 24;
    Object.assign(s.blocks[2].settings, { heading: "Accessories", heading_px: size });
    for (const width of [750, 800, 989, 990, 1440]) {
      await screen(p, width, draw(s));
      const result = await p.evaluate(() => {
        const grid = document.querySelector(".valor-promo-grid__items");
        const h = grid.lastElementChild.querySelector("h3");
        const card = grid.lastElementChild.getBoundingClientRect();
        const range = document.createRange();
        range.selectNodeContents(h);
        const ink = range.getBoundingClientRect();
        return {
          columns: getComputedStyle(grid).gridTemplateColumns.split(" ").length,
          left: ink.left - card.left,
          right: card.right - ink.right,
          lines: range.getClientRects().length,
        };
      });
      const why = JSON.stringify({ size, width, result });
      assert.ok(Math.min(result.left, result.right) >= 15.9, why);
      assert.equal(result.columns, width >= 990 || size === 24 ? 3 : size === 38 ? 2 : 1, why);
      if (width < 990 || size <= 38) assert.equal(result.lines, 1, why);
    }
  }
});
