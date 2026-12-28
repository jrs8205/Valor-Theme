const { test } = require("node:test");
const assert = require("node:assert/strict");
const { read, stylesheetOf, schemaOf } = require("./footer-fixture.cjs");
const { sectionPages, markup, render, defaults, settings, sampleImage } = require("./section-render.cjs");
const { clipPage } = require("./video-server.cjs");
const { swipe, checkLoop, checkReopen, imageUrl: viewerUrl, localViewer, checkTapHighlight } = require("./media-fixture.cjs");

const open = sectionPages(6000, false);
const openWithScrollbars = sectionPages(6000);
const file = "sections/media-grid.liquid";
const tile = "valor-media-grid button";
const counter = "[data-lightbox-counter]";
const image = (n) => ({ ...sampleImage(0), src: "https://grid.test/" + n + ".jpg", alt: 'Coat & "hat" ' + n });
const imageUrl = (img, { width }) => img.src.replace(".jpg", "-" + width + ".jpg");
const block = (n) => ({ id: "b" + n, type: "tile", settings: { image: image(n) } });
const blocks = (count) => Array.from({ length: count }, (_, i) => block(i + 1));
const section = (fields = {}, items = blocks(16), id = "grid", extra = {}) => markup("media-grid", {
  id, settings: { ...defaults(schemaOf(file).settings), ...fields }, blocks: items,
}, extra);
const frames = (page) => page.evaluate(() => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve()))));

test("the shared viewer can start on a film and immediately return to a single image", async (t) => {
  const page = await open(t);
  await page.setContent(render("snippets/lightbox.liquid", { settings }) + '<template><video controls playsinline></video></template>');
  await page.addScriptTag({ content: read("assets/lightbox.js") });
  const state = await page.evaluate(() => {
    const show = (detail) => document.dispatchEvent(new CustomEvent("valor:lightbox:open", { detail }));
    show({ items: [{ src: "still.jpg", video: document.querySelector("template") }] });
    const dialog = document.querySelector("dialog");
    const first = [dialog.open, !!dialog.querySelector("video"), dialog.getAttribute("aria-label")];
    if (dialog.open) dialog.close();
    show({ images: [{ src: "photo.jpg" }] });
    return [...first, !!dialog.querySelector("video"), dialog.getAttribute("aria-label")];
  });
  assert.deepEqual(state, [true, true, "Media viewer", false, "Image viewer"]);
  await frames(page);
  assert.ok(await page.locator("body.valor-no-scroll dialog[open] img").count());
});

async function setup(t, width = 390, options = {}, create = open) {
  const page = await create(t, { viewport: { width, height: 1000 }, ...options });
  const requested = new Set();
  await page.route("https://grid.test/**", (route) => {
    requested.add(new URL(route.request().url()).pathname);
    return route.fulfill({ contentType: "image/svg+xml", body: '<svg xmlns="http://www.w3.org/2000/svg" width="600" height="750"/>' });
  });
  const show = async (content, dir = "ltr", viewer = false) => {
    const css = read("assets/critical.css") + stylesheetOf(file) + read("assets/lightbox.css");
    const vars = render("snippets/css-variables.liquid", { settings });
    await page.setContent('<!doctype html><html dir="' + dir + '"><head>' + vars + "<style>" + css +
      "</style></head><body>" + content + (viewer ? render("snippets/lightbox.liquid", { settings }) : "") + "</body></html>");
    if (viewer) {
      await page.addScriptTag({ content: read("assets/lightbox.js") });
      await page.addScriptTag({ content: read("assets/media-grid.js") });
    }
  };
  return { page, show, requested };
}

test("editor offers Media grid outside the password page with one unrestricted local tile type", () => {
  const schema = schemaOf(file);
  assert.equal(schema.name, "t:sections.media_grid.name");
  assert.equal(schema.presets[0].name, schema.name);
  assert.deepEqual(schema.disabled_on, { templates: ["password"] });
  assert.equal(schema.max_blocks ?? 50, 50);
  assert.equal(schema.blocks.length, 1);
  assert.equal(schema.blocks[0].type, "tile");
  assert.deepEqual(schema.blocks[0].settings.filter((f) => f.id).map((f) => f.type).sort(), ["image_picker", "video"]);
  const fields = Object.fromEntries(schema.settings.map((s) => [s.id, s]));
  for (const [id, min, max, initial] of [
    ["columns_desktop", 2, 8, 8], ["rows_desktop", 0, 50, 2], ["rows_mobile", 0, 50, 3],
    ["gap", 0, 40, 2], ["corner_radius", 0, 40, 0],
  ]) {
    const s = fields[id];
    assert.deepEqual([s.type, s.min, s.max, s.step, s.default], ["range", min, max, 1, initial], id);
  }
  assert.equal(fields.columns_mobile.default, "2");
  assert.deepEqual(fields.columns_mobile.options.map((o) => o.value), ["1", "2", "3"]);
  assert.equal(fields.full_width.default, true);
  assert.equal(fields.image_ratio.default, "square");
  assert.match(fields.rows_desktop.info, /^t:/);
  assert.equal(fields.rows_desktop.info, fields.rows_mobile.info);
  assert.match(read(file), /'media-grid\.js'[^>]+defer/);
});

async function layout(page, width, count, columns, gap = 2, ratio = 1, inset = 0, rtl = false) {
  await page.setViewportSize({ width, height: 1000 });
  await frames(page);
  const boxes = await page.locator(tile + ":visible").evaluateAll((buttons) =>
    buttons.map((b) => b.getBoundingClientRect().toJSON()));
  assert.equal(boxes.length, count, "visible at " + width);
  const row = boxes.filter((b) => b.top === boxes[0].top);
  assert.equal(row.length, Math.min(columns, count), "columns at " + width);
  const close = (a, b) => assert.ok(Math.abs(a - b) < 1, width + ": " + a + " vs " + b);
  for (const box of boxes) {
    close(box.width, (width - 2 * inset - (columns - 1) * gap) / columns);
    close(box.height, box.width / ratio);
  }
  close(rtl ? width - row[0].right : row[0].left, inset);
  if (row.length === columns) close(rtl ? row.at(-1).left : width - row.at(-1).right, inset);
  if (row.length > 1) close(Math.abs(row[1].left - row[0].left) - row[0].width, gap);
  if (count > columns) close(boxes[columns].top - row[0].bottom, gap);
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth), width);
}

for (const [width, columns, count] of [[1920, 8, 16], [1718, 8, 16], [1440, 6, 12], [1200, 5, 10],
  [1024, 4, 8], [768, 3, 6], [750, 3, 6], [749, 2, 6], [390, 2, 6], [320, 2, 6]]) {
  test("first paint at " + width + " requests only visible tiles, also when the grid grows and shrinks", async (t) => {
    const { page, show, requested } = await setup(t, width);
    await show(section());
    assert.equal(await page.locator(tile).count(), 16);
    const check = async (w, c, n, seen) => {
      await layout(page, w, n, c);
      await page.waitForFunction(() => [...document.querySelectorAll("valor-media-grid img")]
        .every((img) => !img.offsetWidth || (img.naturalWidth && img.currentSrc.startsWith("https:"))));
      await frames(page);
      assert.deepEqual([...requested].sort(), Array.from({ length: seen }, (_, i) => "/" + (i + 1) + ".jpg").sort(), w + "px");
      assert.equal(await page.getByRole("button").count(), n);
    };
    await check(width, columns, count, count);
    await check(1440, 6, 12, Math.max(count, 12));
    await check(390, 2, 6, Math.max(count, 12));
    await check(1920, 8, 16, 16);
  });
}

for (const [wide, narrow, columns, visible, full] of [
  [1920, 720, 1, 1, true],
  [1270, 1269, 5, 10, true],
  [1194, 1193, 4, 8, false],
]) {
  test("only visible tiles fetch larger candidates after resizing from " + wide + " to " + narrow, async (t) => {
    const { page, show, requested } = await setup(t, wide);
    // Give each srcset width its own URL, as the store does.
    await show(section({ columns_mobile: "1", rows_mobile: 1, full_width: full }, blocks(16), "grid", { imageUrl }));
    const loaded = () => page.waitForFunction(() => [...document.querySelectorAll("valor-media-grid img")]
      .every((img) => !img.offsetWidth || (img.complete && img.naturalWidth && img.currentSrc.startsWith("https:"))));
    await loaded();
    assert.equal(requested.size, narrow < 750 ? 16 : visible + 2);
    requested.clear();
    await layout(page, narrow, visible, columns, 2, 1, full ? 0 : 20 + narrow * 0.04);
    await loaded();
    await frames(page);
    const ids = [...requested].map((path) => Number(path.match(/^\/(\d+)-\d+\.jpg$/)[1]));
    const sources = await page.locator(tile).evaluateAll((buttons) => buttons.map((b) => {
      const source = b.querySelector("source");
      return !!source && matchMedia(source.media).matches;
    }));
    assert.deepEqual(sources, Array.from({ length: 16 }, (_, i) => i >= visible));
    assert.deepEqual(ids.sort((a, b) => a - b), Array.from({ length: visible }, (_, i) => i + 1));
  });
}

test("the row cut and responsive sources agree at a breakpoint with a vertical page scrollbar", async (t) => {
  const { page, show } = await setup(t, 1270, {}, openWithScrollbars);
  await show('<style>html { overflow-y: scroll }</style>' + section({ rows_desktop: 50 }));
  await frames(page);
  const mismatch = await page.locator(tile).evaluateAll((buttons) => buttons.flatMap((button, i) => {
    const source = button.querySelector("source");
    const hidden = !!source && matchMedia(source.media).matches;
    return hidden === !!button.offsetWidth ? [i + 1] : [];
  }));
  assert.deepEqual(mismatch, []);
});

test("mobile choices, all rows, partial first row, gaps, cropped ratios, insets, RTL and maximum blocks", async (t) => {
  const { page, show } = await setup(t);
  for (const n of [1, 2, 3]) {
    await show(section({ columns_mobile: String(n), rows_mobile: 0, gap: 0 }), "rtl");
    await layout(page, 390, 16, n, 0, 1, 0, true);
  }
  await show(section({ rows_desktop: 0, image_ratio: "landscape", gap: 40, corner_radius: 19 }, blocks(50)), "rtl");
  await layout(page, 1920, 50, 7, 40, 1.6, 0, true);
  assert.equal(await page.locator(tile).first().evaluate((el) => getComputedStyle(el).borderRadius), "19px");
  await show(section({ full_width: false, image_ratio: "portrait" }));
  await layout(page, 1920, 10, 5, 2, 0.8, 428);
  await layout(page, 390, 6, 2, 2, 0.8, 32);
  await show(section({ columns_desktop: 3, rows_desktop: 50 }, blocks(8)));
  await layout(page, 1200, 6, 3);
  await show(section({}, blocks(2)));
  await layout(page, 1440, 2, 6);
  await show(section({ columns_mobile: "3" }, blocks(2)));
  await layout(page, 320, 2, 3);
});

test("the column floor uses rem and the chosen pixel gap, including the exact threshold", async (t) => {
  const { page, show, requested } = await setup(t, 899);
  const html = section({ gap: 20, rows_desktop: 1 });
  // Four tracks of 13.125rem and three 20px gaps need 900px at the default font size.
  assert.match(html, /@media .*min-width: calc\(52\.5rem \+ 60px\)/);
  await show(html);
  await layout(page, 899, 3, 3, 20);
  await page.waitForFunction(() => document.querySelectorAll("valor-media-grid img")[2].naturalWidth);
  assert.deepEqual([...requested].sort(), ["/1.jpg", "/2.jpg", "/3.jpg"]);
  await layout(page, 900, 4, 4, 20);
  await page.waitForFunction(() => document.querySelectorAll("valor-media-grid img")[3].naturalWidth);
  assert.deepEqual([...requested].sort(), ["/1.jpg", "/2.jpg", "/3.jpg", "/4.jpg"]);
});

test("blank blocks leave no store controls, editor placeholders stay selectable, instances are independent", async (t) => {
  const { page, show } = await setup(t);
  const empty = { type: "tile", settings: {}, shopify_attributes: 'data-test-editor="b"' };
  await show(section({}, []) + section({}, [empty], "blank"));
  assert.equal(await page.locator("valor-media-grid").count(), 0);
  const editor = { request: { design_mode: true } };
  await show(section({}, [], "empty", editor) + section({}, [empty], "one", editor));
  const pictures = page.locator("valor-media-grid svg");
  assert.equal(await pictures.count(), 2);
  for (const picture of await pictures.all()) {
    const box = await picture.boundingBox();
    assert.ok(box?.width > 0 && box.height > 0, JSON.stringify(box));
    assert.deepEqual(box, await picture.locator("..").boundingBox());
  }
  assert.equal(await page.locator("valor-media-grid [data-test-editor]").count(), 1);
  await show(section({}, [block(1), empty, block(2)]) +
    section({ rows_mobile: 1 }, blocks(8), "other"), "ltr", true);
  assert.equal(await page.getByRole("button").count(), 4);
  await page.locator(tile).nth(1).click();
  assert.equal(await page.locator(counter).textContent(), "2 / 2");
});

function mixed(base) {
  const items = blocks(8);
  for (const i of [1, 6]) items[i].settings.video = {
    src: base + i + ".mp4", preview_image: image(20 + i), alt: "Film " + i,
  };
  delete items[6].settings.image;
  return section({}, items);
}

for (const [width, columns] of [[390, 2], [1920, 8]]) {
  for (const touch of [false, true]) {
    test("small centred play mark with " + columns + " columns and " + (touch ? "no hover" : "hover"), async (t) => {
      const { page, show, requested } = await setup(t, width, { hasTouch: touch });
      await show(mixed("/"), "ltr", true);
      assert.equal(await page.evaluate(() => matchMedia("(hover: hover)").matches), !touch);
      await layout(page, width, columns === 2 ? 6 : 8, columns);
      const buttons = page.locator(tile);
      const picture = buttons.first();
      const video = buttons.nth(1);
      const mark = video.locator("svg");
      const check = async (step, size = 20) => {
        assert.equal(await picture.locator("svg").count(), 0);
        const { opacity, hovered, focusVisible } = await mark.evaluate((svg) => {
          const button = svg.closest("button");
          const style = getComputedStyle(svg);
          return {
            opacity: svg.getClientRects().length && style.visibility === "visible" ? Number(style.opacity) : 0,
            hovered: button.matches(":hover"),
            focusVisible: button.matches(":focus-visible"),
          };
        });
        // Closing the viewer can restore :focus-visible even after a pointer activation.
        const shown = !touch && (hovered || focusVisible);
        assert.equal(opacity, shown ? 1 : 0, step + " (hover=" + hovered + ", focus-visible=" + focusVisible + ")");
        const box = await video.boundingBox();
        const icon = await mark.boundingBox();
        assert.deepEqual([icon.width, icon.height], [size, size]);
        assert.ok(Math.abs(icon.x + icon.width / 2 - box.x - box.width / 2) < 1);
        assert.ok(Math.abs(icon.y + icon.height / 2 - box.y - box.height / 2) < 1);
      };
      assert.equal(await page.getByRole("button", { name: "Open video 2" }).count(), 1);
      assert.equal(await mark.count(), 1);
      await check("at rest");
      assert.equal(await video.locator("img").getAttribute("loading"), "lazy");
      assert.ok(await video.locator("img").getAttribute("sizes"));
      assert.equal(requested.has("/21.jpg"), false);
      assert.match(await video.locator("img").getAttribute("src"), /\/2\.jpg/);
      assert.match(await buttons.nth(6).locator("img").getAttribute("src"), /\/26\.jpg/);
      if (touch) {
        for (const button of [video, picture]) {
          await button.tap();
          await page.locator("dialog[open]").waitFor();
          await check("tap");
          await page.locator("[data-lightbox-close]").tap();
          await frames(page);
          assert.ok(await button.evaluate((el) => el === document.activeElement));
          await check("close by tap");
        }
      } else {
        await video.hover();
        assert.ok(await video.evaluate((el) => el.matches(":hover")));
        await check("hover video");
        await picture.hover();
        await check("hover picture");
        await video.click();
        await check("click");
        await page.locator("[data-lightbox-close]").click();
        await frames(page);
        assert.ok(await video.evaluate((el) => el === document.activeElement));
        await check("close by click");
        await video.hover();
        await check("hover video again");
        await picture.hover();
        await check("hover picture again");
      }
      await picture.focus();
      await check("focus picture");
      await page.keyboard.press("Tab");
      assert.ok(await video.evaluate((el) => el.matches(":focus-visible")));
      await check("Tab to video");
      assert.equal(await mark.getAttribute("viewBox"), "0 0 26 26");
      await page.keyboard.press("Enter");
      await page.locator("dialog[open]").waitFor();
      await check("Enter");
      await page.keyboard.press("Escape");
      await page.locator("dialog[open]").waitFor({ state: "detached" });
      assert.ok(await video.evaluate((el) => el === document.activeElement));
      await check("Escape");
      await page.addStyleTag({ content: "html { font-size: 20px }" });
      await check("larger root size", 25);
      await page.keyboard.press("Shift+Tab");
      assert.ok(await picture.evaluate((el) => el.matches(":focus-visible")));
      await check("Shift+Tab to picture", 25);
    });
  }
}

test("picture and video taps leave no highlight over the viewer", async (t) => {
  const { page, show } = await setup(t, 390, { hasTouch: true });
  await show(mixed("/"));
  await checkTapHighlight(page, stylesheetOf(file), page.locator(tile));
});

function photos() {
  const items = blocks(4);
  items.forEach((b, i) => { b.settings.image.alt = "Photo " + (i + 1); });
  return section({ columns_mobile: "3", rows_mobile: 1 }, items, "grid", { imageUrl: viewerUrl });
}

for (const dir of ["ltr", "rtl"]) {
  test("Media grid wraps by button, arrow key and swipe in " + dir, async (t) => {
    const { page, show } = await setup(t);
    await show(photos(), dir, true);
    assert.equal(await page.locator(tile + ":visible").count(), 3);
    await page.locator(tile).first().click();
    await checkLoop(page, dir);
  });
}

test("wrapping from a playing last item stops it and returns to the first picture", async (t) => {
  const { page, show } = await setup(t, 390, { reducedMotion: "no-preference" });
  const items = blocks(2);
  items[1].settings.video = { src: await clipPage(t) + "last.mp4", preview_image: image(3) };
  await show(section({}, items), "ltr", true);
  await page.locator(tile).last().click();
  await page.waitForFunction(() => document.querySelector("dialog video")?.currentTime > 0);
  const video = await page.locator("dialog video").elementHandle();
  await page.keyboard.press("ArrowRight");
  assert.equal(await page.locator(counter).textContent(), "1 / 2");
  assert.ok(await video.evaluate((v) => v.paused && !v.isConnected));
  await swipe(page.locator("[data-lightbox-viewport]"), true);
  assert.equal(await page.locator(counter).textContent(), "2 / 2");
  assert.equal(await page.locator("dialog video").count(), 1);
});

test("reopening from another tile paints no previous picture while the new one loads", async (t) => {
  const { page, show } = await setup(t, 1920);
  await localViewer(page);
  await show(photos(), "ltr", true);
  await checkReopen(page, page.locator(tile));
});

for (const [width, fields, count] of [
  [390, {}, 6], [1200, {}, 10], [1920, {}, 16], [390, { rows_mobile: 0 }, 16], [1200, { rows_desktop: 0 }, 16],
]) {
  test("the viewer loops over exactly the " + count + " displayed tiles at " + width + "px", async (t) => {
    const { page, show, requested } = await setup(t, width);
    const items = blocks(16);
    items[6].settings.video = { src: "/seven.mp4", preview_image: image(7) };
    await show(section(fields, items), "ltr", true);
    assert.equal(await page.locator(tile + ":visible").count(), count);
    await page.getByRole("button", { name: "Open image 3" }).click();
    const dialog = page.locator("dialog[open]");
    const check = async (n) => {
      assert.equal(await dialog.locator(counter).textContent(), n + " / " + count);
      assert.equal(await dialog.locator("video").count(), n === 7 ? 1 : 0);
      if (n === 7) assert.equal(await dialog.locator("video").getAttribute("poster"), image(n).src);
      else assert.equal(await dialog.locator("img").getAttribute("src"), image(n).src);
    };
    await check(3);
    await page.keyboard.press("ArrowLeft");
    await check(2);
    for (let n = 3; n <= count; n++) {
      await page.keyboard.press("ArrowRight");
      await check(n);
    }
    await dialog.getByRole("button", { name: "Next item" }).click();
    await check(1);
    await dialog.getByRole("button", { name: "Previous item" }).click();
    await check(count);
    await frames(page);
    for (let n = count + 1; n <= items.length; n++) assert.ok(!requested.has("/" + n + ".jpg"));
  });
}

test("resizing changes the set of tiles only on the next opening", async (t) => {
  const { page, show } = await setup(t);
  await show(section(), "ltr", true);
  const trigger = page.getByRole("button", { name: "Open image 6" });
  await trigger.click();
  await page.setViewportSize({ width: 1920, height: 1000 });
  assert.equal(await page.locator(tile + ":visible").count(), 16);
  await page.keyboard.press("ArrowRight");
  assert.equal(await page.locator(counter).textContent(), "1 / 6");
  await page.keyboard.press("Escape");
  await trigger.click();
  assert.equal(await page.locator(counter).textContent(), "6 / 16");
  await page.setViewportSize({ width: 390, height: 1000 });
  assert.equal(await page.locator(tile + ":visible").count(), 6);
  await page.keyboard.press("ArrowRight");
  assert.equal(await page.locator(counter).textContent(), "7 / 16");
  await page.keyboard.press("Escape");
  await trigger.click();
  assert.equal(await page.locator(counter).textContent(), "6 / 6");
});

test("mixed media returns focus and resets the gallery labels", async (t) => {
  const { page, show } = await setup(t, 1024);
  await show(mixed("/"), "rtl", true);
  const trigger = page.getByRole("button", { name: "Open image 6" });
  await trigger.click();
  const dialog = page.getByRole("dialog", { name: "Media viewer" });
  const position = () => dialog.locator(counter).textContent();
  assert.equal(await position(), "6 / 8");
  await page.keyboard.press("ArrowLeft");
  assert.equal(await position(), "7 / 8");
  const video = dialog.locator("video");
  assert.equal(await video.count(), 1);
  assert.equal(await video.evaluate((v) => v.paused && !v.autoplay && v.controls && v.muted && v.playsInline), true);
  assert.match(await video.getAttribute("poster"), /26\.jpg/);
  await dialog.getByRole("button", { name: "Next item" }).click();
  assert.equal(await position(), "8 / 8");
  assert.equal(await dialog.locator("img").getAttribute("alt"), 'Coat & "hat" 8');
  await swipe(dialog.locator("[data-lightbox-viewport]"));
  assert.equal(await position(), "7 / 8");
  await dialog.getByRole("button", { name: "Previous item" }).click();
  assert.equal(await position(), "6 / 8");
  await page.keyboard.press("Escape");
  await page.waitForFunction(() => !document.querySelector("dialog").open);
  assert.equal(await trigger.evaluate((el) => el === document.activeElement), true);
  await page.evaluate(() => document.dispatchEvent(new CustomEvent("valor:lightbox:open",
    { detail: { images: [{ src: "a" }, { src: "b" }], index: 0 } })));
  assert.equal(await page.getByRole("dialog", { name: "Image viewer" }).count(), 1);
  assert.equal(await page.getByRole("button", { name: "Next image" }).count(), 1);
});

test("reduced motion waits for a gesture even on a playable video reached by stepping from an image", async (t) => {
  const requests = [];
  const base = await clipPage(t, { requests });
  const { page, show } = await setup(t);
  await show(mixed(base), "ltr", true);
  await page.getByRole("button", { name: "Open image 1" }).click();
  await frames(page);
  assert.deepEqual(requests, []);
  await page.keyboard.press("ArrowRight");
  const player = page.locator("dialog video");
  await frames(page);
  assert.equal(await player.evaluate((v) => v.paused && v.currentTime === 0 && !!v.poster), true);
  await player.evaluate((v) => v.play());
  await page.waitForFunction(() => document.querySelector("dialog video").currentTime > 0);
  await swipe(page.locator("[data-lightbox-viewport]"));
  assert.equal(await page.locator(counter).textContent(), "3 / 6");
  assert.equal(await player.count(), 0);
});

for (const width of [390, 1200]) {
  test("only the open film loads and plays, controls keep input at " + width, async (t) => {
    const requests = [];
    const base = await clipPage(t, { requests });
    const { page, show } = await setup(t, width, { reducedMotion: "no-preference" });
    await show(mixed(base), "ltr", true);
    await frames(page);
    assert.deepEqual(requests, []);
    assert.equal(await page.locator("video").count(), 0);
    const play = page.getByRole("button", { name: "Open video 2" });
    await play.click();
    const playing = () => page.waitForFunction(() => {
      const v = document.querySelector("dialog video");
      return v && !v.paused && v.currentTime > 0;
    });
    await playing();
    assert.deepEqual([...new Set(requests)], ["/1.mp4"]);
    const player = page.locator("dialog video");
    assert.equal(await player.count(), 1);
    assert.equal(await player.evaluate((v) => v.controls && v.muted && v.playsInline), true);
    assert.match(await player.getAttribute("poster"), /2\.jpg/);
    const label = page.locator(counter);
    const a = await player.boundingBox(), b = await label.boundingBox();
    assert.ok(b.y + b.height <= a.y || b.y >= a.y + a.height, "counter clears controls");
    await player.focus();
    assert.equal(await player.evaluate((v) => document.activeElement === v), true);
    const position = width === 390 ? "2 / 6" : "2 / 5";
    await page.keyboard.press("ArrowRight");
    assert.equal(await label.textContent(), position);
    await page.keyboard.press("ArrowLeft");
    assert.equal(await label.textContent(), position);
    await swipe(player);
    assert.equal(await label.textContent(), position);
    const old = await player.elementHandle();
    await page.locator("[data-lightbox-next]").click();
    assert.equal(await old.evaluate((v) => v.paused && !v.isConnected), true);
    await page.locator("[data-lightbox-prev]").click();
    await playing();
    const last = await player.elementHandle();
    await page.keyboard.press("Escape");
    await page.waitForFunction((v) => v.paused && !v.isConnected, last);
    assert.equal(await play.evaluate((el) => document.activeElement === el), true);
  });
}

async function viewerRequests(t, width, items) {
  const { page, show, requested } = await setup(t, width, { deviceScaleFactor: 1 });
  await show(section({ rows_mobile: 1 }, items, "grid", { imageUrl }), "ltr", true);
  await page.waitForFunction(() => [...document.querySelectorAll("valor-media-grid img")]
    .every((img) => !img.offsetWidth || (img.complete && img.naturalWidth)));
  requested.clear();
  return { page, requested };
}

for (const [width, candidate] of [[390, 480], [1920, 1920]]) {
  test("the viewer requests only the smallest picture covering " + width + "px at 1x", async (t) => {
    const { page, requested } = await viewerRequests(t, width, blocks(3));
    const picture = page.locator("dialog img");
    const check = async (n) => {
      await picture.evaluate((img) => img.decode());
      await frames(page);
      assert.deepEqual([...requested], ["/" + n + "-" + candidate + ".jpg"]);
      assert.equal(await picture.getAttribute("sizes"), "100vw");
      assert.equal(await picture.getAttribute("srcset"), await page.locator(tile).nth(n - 1).locator("img").getAttribute("srcset"));
    };
    await page.getByRole("button", { name: "Open image 2" }).click();
    await check(2);
    requested.clear();
    // At 390px only the first two pictures fit in the row.
    await page.locator("[data-lightbox-next]").click();
    await check(width === 390 ? 1 : 3);
  });
}

test("the video poster requests one moderate cover at 390px", async (t) => {
  const film = block(1);
  film.settings.video = { src: "/film.mp4", preview_image: image(9) };
  const { page, requested } = await viewerRequests(t, 390, [film]);
  const poster = page.waitForRequest("https://grid.test/**");
  await page.getByRole("button", { name: "Open video 1" }).click();
  await poster;
  await frames(page);
  assert.deepEqual([...requested], ["/1-960.jpg"]);
  assert.equal(await page.locator("dialog video").getAttribute("poster"), "https://grid.test/1-960.jpg");
});

test("the rendered grid sizes stay on one line", () => {
  for (const full_width of [true, false]) {
    const html = section({ full_width }, blocks(1));
    const sizes = html.match(/\bsizes="([^"]+)"/)[1];
    assert.match(sizes, /^auto, /);
    assert.doesNotMatch(sizes, /[\r\n]/);
  }
});
