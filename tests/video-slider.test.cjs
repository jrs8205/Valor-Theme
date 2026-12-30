const { test } = require("node:test");
const assert = require("node:assert/strict");
const { execFileSync } = require("node:child_process");
const { read, schemaOf, stylesheetOf } = require("./footer-fixture.cjs");
const { sectionPages, renderString, render, markup, defaults, settings, products, sampleImage } = require("./section-render.cjs");
const { editorMarkup, trackEditor } = require("./editor-fixture.cjs");
const { clipPage } = require("./video-server.cjs");
const { checkTapHighlight } = require("./media-fixture.cjs");

const open = sectionPages(7000, false);
const file = "sections/video-slider.liquid";
const host = "valor-video-slider";
const slide = ".valor-video-slider__slide";
const original = slide + ":not([aria-hidden])";
const active = slide + '[aria-current="true"]';
const windowBox = ".valor-video-slider__window";
const strip = ".valor-video-slider__product";
const toggle = ".valor-video-slider__toggle";
const next = ".valor-video-slider__next", prev = ".valor-video-slider__prev";
const near = (a, b) => assert.ok(Math.abs(a - b) < 1, a + " vs " + b);
const frames = (page) => page.evaluate(() => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve()))));

test("the card and slider share the price and the complete rendered cards match the base", () => {
  const name = "snippets/product-card.liquid";
  const base = process.env.VALOR_CARD_BASE;
  const before = base && execFileSync("git", ["show", base + ":" + name], { encoding: "utf8" });
  let count = 0;
  for (const swatches of [true, false]) {
    const theme = { ...settings, show_color_swatches: swatches, show_quick_add: swatches,
      compare_at_price_label: swatches ? "Earlier & lower" : "" };
    for (const context of [
      { example: 1 }, { product: products[0] }, { product: products[1] },
      { product: { ...products[0], price_varies: false, compare_at_price_varies: true } },
      { product: { ...products[1], price_varies: true } },
      { product: { ...products[0], available: false } },
      { product: products[0], show_price: false },
      { product: { ...products[1], selected_or_first_available_variant: {
        ...products[1].variants[0], unit_price: 75, unit_price_measurement: { reference_unit: "kg" },
      } } },
    ]) {
      const ctx = { ...context, settings: theme };
      const card = render(name, ctx);
      if (before) assert.equal(card, renderString(before, ctx), "card " + count);
      assert.equal(card.includes('class="valor-card__price"'), context.show_price !== false);
      count++;
    }
  }
  assert.equal(count, 16);
  for (const source of [name, file]) assert.match(read(source), /render 'card-price'/);
});

test("the editor offers an independent section, local videos, cover and product, with the video ratios", () => {
  const schema = schemaOf(file);
  assert.equal(schema.name, "t:sections.video_slider.name");
  assert.equal(schema.presets[0].name, schema.name);
  assert.equal(schema.disabled_on, schemaOf("sections/promo-grid.liquid").disabled_on);
  assert.deepEqual(schema.blocks.map((b) => b.type), ["video"]);
  assert.deepEqual(schema.blocks[0].settings.map((s) => s.type), ["video", "image_picker", "product"]);
  const fields = Object.fromEntries(schema.settings.map((s) => [s.id, s]));
  assert.deepEqual(fields.media_aspect_ratio.options, schemaOf("sections/video.liquid").settings.find((s) => s.id === "mobile_aspect").options);
  assert.equal(fields.media_aspect_ratio.default, "9-16");
  for (const [id, value] of Object.entries({ video_width: 210, video_width_mobile: 210, gap: 16,
    enlargement: 15, corner_radius: 12, show_arrows: true })) assert.equal(fields[id].default, value, id);
  assert.deepEqual([fields.corner_radius.min, fields.corner_radius.max], [0, 40]);
  assert.match(read(file), /'video-slider\.js'[^>]+defer/);
  assert.doesNotMatch(read("layout/theme.liquid"), /video-slider/);
});

function section(base, count, fields = {}, id = "films") {
  return {
    id, settings: { ...defaults(schemaOf(file).settings), heading: "Our videos", ...fields },
    blocks: Array.from({ length: count }, (_, n) => ({
      id: "s" + n, type: "video", settings: {
        video: { src: base + n + ".mp4", preview_image: sampleImage(n) },
        cover_image: n === 0 ? sampleImage(2) : null,
        product: n === 2 ? null : { ...products[n % products.length], available: n !== 1, url: "#coat-" + n },
      },
    })),
  };
}

async function setup(t, { width = 1280, count = 6, dir = "ltr", reduce = false, fields = {}, editor = false,
  second = false, delay = 0, touch = false, modify, images } = {}) {
  const requests = [];
  const base = await clipPage(t, { requests, delay });
  const page = await open(t, { viewport: { width, height: 900 }, hasTouch: touch, reducedMotion: reduce ? "reduce" : "no-preference" });
  const data = section(base, count, fields);
  if (modify) modify(data);
  const css = read("assets/critical.css") + read("assets/product-card.css") + stylesheetOf(file);
  if (images) {
    await page.route("https://films.test/**", (route) => {
      images.add(new URL(route.request().url()).pathname);
      return route.fulfill({ contentType: "image/svg+xml", body: '<svg xmlns="http://www.w3.org/2000/svg" width="640" height="640"/>' });
    });
  }
  const body = editor ? editorMarkup(data, "video-slider") : markup("video-slider", data, images ? {
    imageUrl: (image, { width }) => "https://films.test/" + width + ".jpg",
  } : {});
  const other = second ? markup("video-slider", section(base, 3, {}, "other")) : "";
  await page.setContent('<!doctype html><html dir="' + dir + '"><head>' + render("snippets/css-variables.liquid", { settings }) +
    "<style>" + css + '</style></head><body><button id="before">Before</button>' + body + other +
    '<button id="after">After</button><div style="height:200vh"></div></body></html>');
  await page.addScriptTag({ content: read("assets/video-playback.js") });
  await page.addScriptTag({ content: read("assets/video-slider.js") });
  const root = page.locator(host).first();
  const select = editor && await trackEditor(t, page, data);
  await frames(page);
  return { page, root, requests, select };
}

async function at(root, n, playing = true) {
  await root.evaluate((el, { active, original, n, playing, windowBox }) => new Promise((resolve, reject) => {
    const start = performance.now();
    function check() {
      const current = el.querySelector(active);
      const box = el.querySelector(windowBox).getBoundingClientRect();
      const rect = current?.getBoundingClientRect();
      const v = current?.querySelector("video");
      if (current && el.querySelectorAll(original)[n] === current && Math.abs(rect.left + rect.width / 2 - box.left - box.width / 2) < 1 &&
          (!playing || (v && !v.paused && v.currentTime > 0))) return resolve();
      if (performance.now() - start > 5400) return reject(new Error("not centred or playing at " + n + ", current index " +
        [...el.querySelectorAll(original)].indexOf(current)));
      requestAnimationFrame(check);
    }
    check();
  }), { active, original, n, playing, windowBox });
  assert.equal(await root.locator(active).count(), 1);
  if (playing) {
    assert.equal(await root.locator("video").count(), 1);
    assert.ok(await root.locator(active + " video").evaluate((v) =>
      v.muted && v.loop && v.playsInline && !v.controls && getComputedStyle(v).objectFit === "cover"));
  }
}

async function geometry(page, root, width, scale, gap) {
  const boxes = await root.locator(slide).evaluateAll((els) => els.map((el) => el.getBoundingClientRect().toJSON()).sort((a,b) => a.x-b.x));
  const rect = await root.locator(active).boundingBox();
  near(rect.width, width * scale);
  const i = boxes.findIndex((box) => Math.abs(box.x - rect.x) < 1);
  for (const other of [boxes[i - 1], boxes[i + 1]]) {
    near(other.width, width);
    near(other.height * scale, rect.height);
    near(Math.abs(other.x + other.width / 2 - rect.x - rect.width / 2), gap + (width + rect.width) / 2);
  }
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth), page.viewportSize().width);
}

for (const dir of ["ltr", "rtl"]) {
  test("centred selection, constant height and a continuous loop in " + dir, async (t) => {
    const { page, root, requests } = await setup(t, { dir, width: 1920, count: 3 });
    await at(root, 0);
    assert.deepEqual([...new Set(requests)], ["/0.mp4"]);
    const bottom = await page.locator("#after").boundingBox();
    await geometry(page, root, 210, 1.15, 16);
    const arrow = root.getByRole("button", { name: "Next item" });
    assert.equal((await arrow.boundingBox()).x > 960, dir === "ltr");
    await root.getByRole("button", { name: "Previous item" }).click();
    await at(root, 2);
    await arrow.click();
    await at(root, 0);
    assert.deepEqual(await page.locator("#after").boundingBox(), bottom);
    const neighbour = await root.evaluate((el, { slide, dir }) => {
      const x = el.getBoundingClientRect().left + el.clientWidth / 2 + (dir === "ltr" ? -242 : 242);
      return [...el.querySelectorAll(slide)].find((s) => {
        const r = s.getBoundingClientRect();
        return r.left < x && r.right > x;
      })?.querySelector("img").src;
    }, { slide, dir });
    assert.equal(neighbour, await root.locator(original).nth(2).locator("img").first().getAttribute("src"));
    assert.equal(await root.locator('[aria-hidden="true"] :is(button,a,video,template,[tabindex])').count(), 0);
    await page.setViewportSize({ width: 320, height: 900 });
    await frames(page);
    await at(root, 0);
    await geometry(page, root, 210, 1.15, 16);
  });
}

async function motion(root, target) {
  return root.evaluate(async (el, { original, target }) => {
    const node = el.querySelectorAll(original)[target];
    const start = performance.now();
    const positions = [node.getBoundingClientRect().x];
    node.querySelector("button").click();
    const early = [];
    do {
      await new Promise(requestAnimationFrame);
      positions.push(node.getBoundingClientRect().x);
      if (performance.now() - start < 200 && el.querySelector("video:not([hidden])")) early.push(true);
    } while (performance.now() - start < 500);
    return { positions, early };
  }, { original, target });
}

test("a click two places away glides through intermediate positions before playing", async (t) => {
  const { root, requests } = await setup(t);
  await at(root, 0);
  const former = await root.locator("video").elementHandle();
  const { positions, early } = await motion(root, 2);
  assert.ok(new Set(positions).size > 3);
  assert.deepEqual(early, []);
  assert.ok(await former.evaluate((v) => v.paused && !v.isConnected));
  await at(root, 2);
  assert.deepEqual([...new Set(requests)], ["/0.mp4", "/2.mp4"]);
  await root.locator(active).click({ position: { x: 95, y: 62 } });
  assert.equal(new URL(root.page().url()).hash, "");
});

test("name, price and the entire selected frame follow the visible product, including sold out", async (t) => {
  const { page, root } = await setup(t, { fields: { video_width: 250, gap: 8, enlargement: 25, product_name_px: 17, price_px: 13 },
    modify: (s) => { s.blocks[3].settings.product = { title: "Deleted" }; } });
  await at(root, 0);
  await geometry(page, root, 250, 1.25, 8);
  const items = root.locator(original);
  const name = ".valor-video-slider__name";
  const price = ".valor-card__price-current";
  assert.equal(await items.nth(0).locator(name).textContent(), products[0].title);
  assert.match(await items.nth(0).locator(price).textContent(), /EUR 29/);
  assert.match(await items.nth(0).locator("s").textContent(), /EUR 99/);
  for (const i of [0, 1]) for (const [selector, px] of [[name, 17], [price, 13]]) {
    assert.equal(await items.nth(i).locator(selector).evaluate((el) => getComputedStyle(el).fontSize), px + "px");
  }
  for (const i of [2, 3]) assert.equal(await items.nth(i).locator(strip + ", a").count(), 0);
  assert.equal(await root.getByRole("link", { name: products[0].title }).count(), 1);
  await root.locator(active).click({ position: { x: 82, y: 58 } });
  assert.equal(new URL(page.url()).hash, "#coat-0");
  await root.getByRole("button", { name: "Show video 2" }).click();
  await at(root, 1);
  assert.equal(new URL(page.url()).hash, "#coat-0");
  await root.locator(active).click({ position: { x: 95, y: 90 } });
  assert.equal(new URL(page.url()).hash, "#coat-1");
});

test("reduced motion waits for play and has no glide, with a working corner control", async (t) => {
  const { page, root, requests } = await setup(t, { reduce: true });
  await at(root, 0, false);
  assert.deepEqual(requests, []);
  const { positions, early } = await motion(root, 1);
  assert.equal(new Set(positions).size, 2);
  assert.deepEqual(early, []);
  await at(root, 1, false);
  assert.deepEqual(requests, []);
  await root.getByRole("button", { name: "Play video" }).click();
  await at(root, 1);
  await root.getByRole("button", { name: "Pause video" }).click();
  assert.ok(await root.locator("video").evaluate((v) => v.paused));
  assert.equal(new URL(page.url()).hash, "");
  await root.locator(next).click();
  await at(root, 2, false);
  assert.deepEqual([...new Set(requests)], ["/1.mp4"]);
});

test("the slide controls, product link and both arrows suppress the tap highlight", async (t) => {
  const { page, root } = await setup(t, { width: 390, touch: true, reduce: true });
  assert.equal(await root.locator("button:visible, a:visible").count(), 9);
  const controls = root.locator("button:visible, a:visible, " + slide + "[aria-hidden]");
  await checkTapHighlight(page, stylesheetOf(file), controls);
});

test("only the chosen cover paints until the first presented frame", async (t) => {
  let release;
  const held = new Promise((resolve) => { release = resolve; });
  const { root, page } = await setup(t, { width: 390, delay: (url) => url === "/1.mp4" && held });
  await at(root, 0);
  const target = root.locator(original).nth(1);
  await target.locator(".valor-video-slider__cover").evaluate((img) => img.decode());
  // Give an unmasked, empty desktop player an unmistakable paint, like the
  // system placeholder. Once playing, black distinguishes it from the cover.
  await page.addStyleTag({ content: slide + " video { background: black; filter: brightness(0) }" });
  await target.evaluate((el) => {
    const cover = el.querySelector("img");
    const source = cover.currentSrc;
    const shown = (node) => {
      const style = getComputedStyle(node);
      return node.offsetWidth && style.visibility === "visible" && Number(style.opacity) > 0;
    };
    // On each animation frame the cover must remain exposed and the
    // player must have no paint until its first presentation callback.
    // Without that API, playing with current data is the earliest signal.
    const watch = window.paint = { held: 0, exposed: 0, presented: false, playing: false };
    let watching = false;
    function sample() {
      const video = el.querySelector("video");
      if (video && !watching) {
        watching = true;
        if (video.requestVideoFrameCallback) {
          video.requestVideoFrameCallback(() => { watch.presented = true; });
        } else {
          video.addEventListener("playing", () => { watch.presented = video.readyState >= 2; }, { once: true });
        }
      }
      if (video && watch.presented) {
        if (shown(video) && !video.paused) {
          watch.playing = true;
          return;
        }
      } else if (el.hasAttribute("aria-current") && video) {
        watch.held++;
        if (shown(video) || !shown(cover) || cover.currentSrc !== source) watch.exposed++;
      }
      requestAnimationFrame(sample);
    }
    sample();
  });
  await root.locator(next).click();
  let waiting, still, clip;
  try {
    await page.waitForFunction(() => paint.held >= 5);
    const box = await target.boundingBox();
    clip = { x: Math.ceil(box.x + 5), y: Math.ceil(box.y + 45),
      width: Math.floor(box.width - 10), height: Math.floor(box.height - 50) };
    // Compare the actual composited pixels with the same slide showing
    // the still alone while every byte range of the video is held.
    waiting = await page.screenshot({ clip });
    still = await page.screenshot({ clip, style: "video { visibility: hidden !important }" });
    assert.equal(await page.evaluate(() => paint.presented), false);
  } finally {
    release();
  }
  await page.waitForFunction(() => paint.playing);
  assert.equal(await page.evaluate(() => paint.exposed), 0);
  // The playing event can precede the first composite. Wait for the
  // media clock and a paint before sampling the black video pixels.
  await at(root, 1);
  await frames(page);
  const area = { x: clip.x + 10, y: clip.y + 10, width: 4, height: 4 };
  const color = await pixels(page, area);
  assert.ok(color(area.x, area.y) <= 4, "the running video must cover the still");
  assert.ok(waiting.equals(still), "a player covered the still before the first frame");
});

test("pause holds the stopped frame through resume and scrolling away and back", async (t) => {
  const { page, root } = await setup(t, { width: 390, count: 1, reduce: true });
  const current = root.locator(active);
  const button = current.locator(toggle);
  await current.locator(".valor-video-slider__cover").evaluate((img) => img.decode());
  // Keep the changing button and the product outside the pixel comparison.
  const box = await current.boundingBox();
  const clip = { x: Math.ceil(box.x + 8), y: Math.ceil(box.y + 50),
    width: Math.floor(box.width - 16), height: Math.floor(box.height - 170) };
  const cover = await page.screenshot({ clip });
  await button.click();
  await at(root, 0);
  const video = await current.locator("video").elementHandle();
  await page.waitForFunction((v) => getComputedStyle(v).opacity === "1", video);
  // Watch the original video continuously, including the first frame after
  // each restart. A hidden or translucent player would expose the cover.
  await video.evaluate((v) => {
    window.paint = { paused: 0, exposed: 0 };
    function sample() {
      const style = getComputedStyle(v);
      if (!v.isConnected || !v.offsetWidth || style.visibility !== "visible" || style.opacity !== "1") paint.exposed++;
      if (v.paused) paint.paused++;
      paint.frame = requestAnimationFrame(sample);
    }
    sample();
  });
  await button.click();
  await page.waitForFunction(() => paint.paused >= 5);
  assert.equal(await button.getAttribute("aria-label"), "Play video");
  const stopped = await video.evaluate((v) => v.currentTime);
  const paused = await page.screenshot({ clip });
  // Use the very same decoded frame as the reference, with the player forced opaque.
  const frame = await page.screenshot({ clip, style: "video { opacity: 1 !important }" });
  assert.equal(await video.evaluate((v) => v.currentTime), stopped);
  const resumed = (time) => page.waitForFunction(([v, time]) => !v.paused && v.currentTime !== time, [video, time]);
  await button.click();
  await resumed(stopped);
  await frames(page);
  assert.equal(await button.getAttribute("aria-label"), "Pause video");
  await page.evaluate(() => scrollTo(0, 1500));
  await page.waitForFunction((v) => v.paused, video);
  const away = await video.evaluate((v) => {
    // Buffered playback sometimes resumes without a second playing event.
    v.addEventListener("playing", (event) => event.stopImmediatePropagation(), { capture: true });
    return v.currentTime;
  });
  await page.evaluate(() => scrollTo(0, 0));
  await resumed(away);
  await frames(page);
  assert.equal(await button.getAttribute("aria-label"), "Pause video");
  const exposed = await page.evaluate(() => {
    cancelAnimationFrame(paint.frame);
    return paint.exposed;
  });
  assert.deepEqual({ exposed, stoppedFrame: paused.equals(frame), cover: paused.equals(cover) },
    { exposed: 0, stoppedFrame: true, cover: false });
});

test("a failed film leaves the merchant's cover in place", async (t) => {
  const { page, root } = await setup(t, {
    count: 1, modify(s) { s.blocks[0].settings.video.src += ".missing"; },
  });
  await page.waitForFunction(() => document.querySelector("video")?.error);
  await frames(page);
  const cover = root.locator(".valor-video-slider__cover");
  await cover.evaluate((img) => img.decode());
  assert.ok(await cover.isVisible());
  assert.equal(await root.locator("video").evaluate((v) => getComputedStyle(v).opacity), "0");
});

test("leaving the viewport and hiding the page resume the same player unless paused by the shopper", async (t) => {
  const { page, root } = await setup(t);
  await at(root, 0);
  const video = await root.locator("video").elementHandle();
  const state = async (paused) => page.waitForFunction(([v, p]) => v.isConnected && v.paused === p, [video, paused]);
  await page.evaluate(() => document.dispatchEvent(new CustomEvent("valor:lightbox:open")));
  await frames(page);
  await state(false);
  const scroll = async (y) => { await page.evaluate((y) => window.scrollTo(0, y), y); await frames(page); };
  await scroll(1500);
  await state(true);
  const time = await video.evaluate((v) => v.currentTime);
  await frames(page);
  assert.equal(await video.evaluate((v) => v.currentTime), time);
  await scroll(0);
  await state(false);
  for (const hidden of [true, false]) {
    await page.evaluate((hidden) => {
      Object.defineProperty(document, "hidden", { configurable: true, value: hidden });
      document.dispatchEvent(new Event("visibilitychange"));
    }, hidden);
    await state(hidden);
  }
  await root.locator(active + " " + toggle).click();
  await state(true);
  await scroll(1500);
  await scroll(0);
  await frames(page);
  await state(true);
  assert.equal(new URL(page.url()).hash, "");
  await root.locator(next).click();
  await at(root, 1);
  await root.locator(active + " " + toggle).click();
  await root.locator(active + " " + toggle).click();
  await at(root, 1);
});

for (const dir of ["ltr", "rtl"]) {
  test("touch, copy taps and horizontal wheel follow the reading direction in " + dir, async (t) => {
    const { page, root } = await setup(t, { count: 2, width: 390, touch: true, dir,
      fields: { video_width_mobile: 190, gap: 10, enlargement: 20, show_arrows: false } });
    await at(root, 0);
    await geometry(page, root, 190, 1.2, 10);
    assert.equal(await root.locator(next).count(), 0);
    const sign = dir === "rtl" ? -1 : 1;
    const rect = await root.locator(active).boundingBox();
    await page.touchscreen.tap(195 - sign * 140, rect.y + 90);
    await at(root, 1);
    assert.equal(new URL(page.url()).hash, "");
    await root.locator(active).evaluate((el, sign) => {
      for (const [type, dx] of [["pointerdown", 0], ["pointermove", -100], ["pointermove", -200], ["pointerup", -200]]) {
        el.dispatchEvent(new PointerEvent(type, { bubbles: true, pointerId: 99, pointerType: "touch", isPrimary: true,
          clientX: 195 + sign * (100 + dx), clientY: 100 }));
      }
    }, sign);
    await at(root, 0);
    assert.equal(new URL(page.url()).hash, "");
    await root.locator(windowBox).evaluate((el, dx) => el.dispatchEvent(new WheelEvent("wheel", {
      bubbles: true, deltaX: dx, cancelable: true,
    })), sign * 190);
    await at(root, 1);
    await page.touchscreen.tap(195, rect.y + 90);
    await page.waitForURL(/#coat-1$/);
    assert.equal(new URL(page.url()).hash, "#coat-1");
    if ((process.env.VALOR_BROWSER || "chromium") === "chromium") {
      const session = await page.context().newCDPSession(page);
      const touch = (type, x) => session.send("Input.dispatchTouchEvent", {
        type, touchPoints: type === "touchEnd" ? [] : [{ x, y: Math.round(rect.y + 90) }],
      });
      await touch("touchStart", 195 + sign * 100);
      for (let dx = 80; dx >= -100; dx -= 20) await touch("touchMove", 195 + sign * dx);
      await touch("touchEnd");
      await at(root, 0);
      assert.equal(new URL(page.url()).hash, "#coat-1");
    }
  });
}

test("successive arrows, reversal during the glide and a late first video cannot steal selection", async (t) => {
  const { root, page, requests } = await setup(t, { delay: 400 });
  await page.waitForFunction(() => document.querySelector("valor-video-slider video"));
  const old = await root.locator("video").elementHandle();
  await root.evaluate((el, { prev, next }) => {
    el.querySelector(next).click();
    el.querySelector(next).click();
    setTimeout(() => el.querySelector(prev).click(), 80);
  }, { prev, next });
  await at(root, 1);
  assert.ok(await old.evaluate((v) => v.paused && !v.isConnected));
  assert.equal(requests.includes("/2.mp4"), false);
  await root.locator(next).click();
  await frames(page);
  await root.locator(prev).click();
  await at(root, 1);
  await root.locator(prev).click();
  await at(root, 0);
});

test("a click during a backward wrap glides straight to the visible frame", async (t) => {
  const { root } = await setup(t);
  await at(root, 0);
  const xs = await root.evaluate(async (el, { original, prev }) => {
    const target = el.querySelectorAll(original)[4];
    el.querySelector(prev).click();
    const start = performance.now();
    while (performance.now() - start < 100) await new Promise(requestAnimationFrame);
    const xs = [target.getBoundingClientRect().x];
    target.querySelector("button").click();
    while (performance.now() - start < 550) {
      await new Promise(requestAnimationFrame);
      xs.push(target.getBoundingClientRect().x);
    }
    return xs;
  }, { original, prev });
  assert.ok(xs[0] > 0 && xs[0] < xs.at(-1), JSON.stringify(xs));
  assert.ok(xs.every((x, i) => !i || x >= xs[i - 1] - 1), JSON.stringify(xs));
  await at(root, 4);
});

for (const dir of ["ltr", "rtl"]) {
  test("dragging from the product link selects the next video without losing the next click in " + dir, async (t) => {
    const { root, page } = await setup(t, { dir, count: 4 });
    await at(root, 0);
    const box = await root.locator(active).boundingBox();
    const x = box.x + box.width / 2;
    await page.mouse.move(x, box.y + 80);
    await page.mouse.down();
    await page.mouse.move(x + (dir === "ltr" ? -226 : 226), box.y + 80, { steps: 10 });
    await page.mouse.up();
    await at(root, 1);
    assert.equal(new URL(page.url()).hash, "");
    await root.locator(next).click();
    await at(root, 2);
  });
}

test("moving an editor section preserves one selection and stops the detached player", async (t) => {
  const { root, select } = await setup(t, { editor: true });
  await select(3);
  await at(root, 3);
  const player = await root.locator("video").elementHandle();
  await root.evaluate((el) => el.parentNode.insertBefore(el, el.nextSibling));
  assert.ok(await player.evaluate((v) => v.paused && !v.isConnected));
  await at(root, 3);
});

test("a cover and a product picture request candidates for their own boxes on mobile and desktop", async (t) => {
  const images = new Set();
  const { page, root } = await setup(t, { width: 390, reduce: true, count: 1, images,
    fields: { video_width_mobile: 200, video_width: 400 } });
  for (const [width, cover] of [[390, 240], [1920, 480]]) {
    await page.setViewportSize({ width, height: 900 });
    await page.waitForFunction((cover) => document.querySelector(".valor-video-slider__cover").currentSrc.endsWith("/" + cover + ".jpg"), cover);
    assert.equal(await root.locator(strip + " img").evaluate((img) => img.currentSrc), "https://films.test/40.jpg");
  }
  assert.deepEqual([...images].sort(), ["/240.jpg", "/40.jpg", "/480.jpg"]);
});

test("the smallest landscape frame keeps the standard sale and compare-at price inside the strip", async (t) => {
  const width = schemaOf(file).settings.find((s) => s.id === "video_width").min;
  const { root } = await setup(t, { reduce: true, fields: { video_width: width, media_aspect_ratio: "16-9" } });
  await root.locator(next).click();
  await at(root, 1, false);
  const product = root.locator(original).first().locator(strip);
  const bounds = await product.evaluate((el) => {
    const r = el.getBoundingClientRect();
    const text = el.lastElementChild.getBoundingClientRect();
    return { top: text.top - r.top, bottom: r.bottom - text.bottom };
  });
  assert.ok(bounds.top >= -1 && bounds.bottom >= -1, JSON.stringify(bounds));
});

test("editor selection reaches the requested block, several rows act independently", async (t) => {
  const { page, root, select } = await setup(t, { editor: true, second: true, reduce: true });
  await select(4);
  await at(root, 4, false);
  const other = page.locator(host).nth(1);
  await at(other, 0, false);
  await root.locator(next).click();
  await at(root, 5, false);
  await at(other, 0, false);
});

test("keyboard reaches every original, activates a slide, and leaves the endless row", async (t) => {
  const { page, root } = await setup(t, { width: 390, reduce: true });
  const button = root.getByRole("button", { name: "Show video 2" });
  await button.focus();
  await page.keyboard.press("Enter");
  await at(root, 1, false);
  await page.locator("#before").focus();
  const seen = new Set();
  for (let step = 0; step < 24; step++) {
    await page.keyboard.press("Tab");
    await frames(page);
    const data = await page.evaluate(({ original, slide }) => {
      const current = document.activeElement;
      const r = current.getBoundingClientRect();
      return { id: current.id, visible: r.right > 0 && r.left < innerWidth,
        index: [...document.querySelectorAll(original)].indexOf(current.closest(slide)) };
    }, { original, slide });
    if (data.id === "after") break;
    assert.ok(data.visible);
    if (data.index >= 0) seen.add(data.index);
  }
  assert.deepEqual([...seen], [0, 1, 2, 3, 4, 5]);
  assert.ok(await page.locator("#after").evaluate((el) => el === document.activeElement));
  for (let step = 0; step < 24; step++) {
    await page.keyboard.press("Shift+Tab");
    if (await page.locator("#before").evaluate((el) => el === document.activeElement)) return;
  }
  assert.fail("Shift+Tab did not leave the row");
});

test("one video, mobile limits and responsive pictures", async (t) => {
  const s = section("/", 2);
  delete s.blocks[0].settings.video;
  const html = markup("video-slider", s, { imageUrl: (image, { width }) => "cover-" + width + ".jpg" });
  assert.doesNotMatch(html, /s0\.mp4/);
  assert.equal((html.match(/<template/g) || []).length, 1);
  const { page, root } = await setup(t, { width: 320, count: 1, fields: {
    full_width: false, video_width_mobile: 420, media_aspect_ratio: "4-5", corner_radius: 24,
  } });
  await at(root, 0);
  assert.equal(await root.locator(slide).count(), 1);
  assert.equal(await root.locator(next + ", " + prev).count(), 0);
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth), 320);
  const rect = await root.locator(active).boundingBox();
  near(rect.width / rect.height, 0.8);
  assert.equal(await root.locator(active).evaluate((s) => getComputedStyle(s).borderRadius), "24px");
  const pictures = await root.locator("img").evaluateAll((imgs) => imgs.map((img) => [img.src, img.srcset, img.sizes]));
  assert.equal(pictures.length, 2);
  assert.equal(pictures[0][0], sampleImage(2).src);
  for (const [, set, sizes] of pictures) {
    assert.match(set, /\d+w, /);
    assert.ok(sizes && !/[\r\n]/.test(sizes));
  }
});

test("an empty section and its preset show a sized placeholder only in the editor", async (t) => {
  const empty = section("/", 0, { color_scheme: "night" }, "empty");
  const preset = section("/", 0, { color_scheme: "night" });
  preset.blocks = schemaOf(file).presets[0].blocks.map((block, i) => ({ ...block, id: "s" + i, settings: {} }));
  for (const data of [empty, preset]) assert.doesNotMatch(markup("video-slider", data), /<svg|valor-video-slider/);

  const page = await open(t, { viewport: { width: 390, height: 900 } });
  const vars = render("snippets/css-variables.liquid", { settings: { ...settings, color_schemes: [
    { id: "day", settings: { background: "#ffffff", text: "#111111" } },
    { id: "night", settings: { background: "#112233", text: "#ddeeff" } },
  ] } });
  await page.setContent("<!doctype html>" + vars + "<style>" + read("assets/critical.css") + stylesheetOf(file) +
    "</style>" + editorMarkup(empty, "video-slider") + editorMarkup(preset, "video-slider"));
  const select = await trackEditor(t, page, preset);
  const check = async (target) => {
    const picture = target.locator("svg");
    assert.equal(await picture.getAttribute("viewBox"), "0 0 1052 400");
    assert.equal(await picture.getAttribute("width"), null);
    assert.equal(await picture.getAttribute("height"), null);
    const box = await picture.boundingBox();
    assert.ok(box?.width > 0 && box.height > 0, JSON.stringify(box));
    near(box.height, box.width * 400 / 1052);
    assert.deepEqual(box, await picture.locator("..").boundingBox());
    const colors = await picture.evaluate((svg) =>
      [getComputedStyle(svg.parentElement).backgroundColor, getComputedStyle(svg).fill]);
    assert.deepEqual(colors, ["rgb(17, 34, 51)", "rgb(221, 238, 255)"]);
  };
  await check(page.locator("#shopify-section-empty"));
  await select();
  await check(page.locator("#shopify-section-films"));
  await page.setViewportSize({ width: 1440, height: 900 });
  await select(0);
  await check(select.block(0));
});

for (const dir of ["ltr", "rtl"]) {
  test("arrows form a centred pair below the unchanged video row in " + dir, async (t) => {
    const page = await open(t);
    const theme = { ...settings, gallery_arrow_size: 52 };
    const slider = (id, count, show_arrows) => markup("video-slider", section("/", count, { show_arrows }, id), { settings: theme });
    await page.setContent('<!doctype html><html dir="' + dir + '"><head>' +
      render("snippets/css-variables.liquid", { settings: theme }) +
      "<style>" + read("assets/critical.css") + stylesheetOf(file) + "</style></head><body>" +
      slider("pair", 2, true) + slider("off", 2, false) + slider("single", 1, true) + "</body></html>");
    const sliders = page.locator(host);
    const row = ".valor-video-slider__row";
    for (const width of [390, 1440]) {
      await page.setViewportSize({ width, height: 900 });
      const videos = await sliders.first().locator(row).boundingBox();
      const left = await sliders.first().locator(dir === "ltr" ? prev : next).boundingBox();
      const right = await sliders.first().locator(dir === "ltr" ? next : prev).boundingBox();
      for (const box of [left, right]) {
        assert.ok(box.y >= videos.y + videos.height, width + "px: arrow overlaps videos");
        near(box.width, 52);
        near(box.height, 52);
      }
      near(left.y, right.y);
      assert.ok(left.x + left.width < right.x);
      near((left.x + right.x + right.width) / 2, videos.x + videos.width / 2);
      for (const index of [1, 2]) {
        assert.equal(await sliders.nth(index).locator(prev + ", " + next).count(), 0);
        near((await sliders.nth(index).locator(row).boundingBox()).height, videos.height);
      }
    }
  });
}

// Read the composited pixels, including the browser's own rounded corner coverage.
async function pixels(page, rect) {
  const x = Math.floor(rect.x), y = Math.floor(rect.y);
  const width = Math.ceil(rect.x + rect.width) - x, height = Math.ceil(rect.y + rect.height) - y;
  const png = await page.screenshot({ clip: { x, y, width, height } });
  const values = await page.evaluate(async (data) => {
    const img = new Image();
    img.src = "data:image/png;base64," + data;
    await img.decode();
    const canvas = document.createElement("canvas");
    canvas.width = img.width;
    canvas.height = img.height;
    const ctx = canvas.getContext("2d");
    ctx.drawImage(img, 0, 0);
    const rgba = ctx.getImageData(0, 0, img.width, img.height).data;
    // White cover, black background. The lightest channel bounds the luminance.
    const result = [];
    for (let i = 0; i < rgba.length; i += 4) result.push(Math.max(rgba[i], rgba[i + 1], rgba[i + 2]));
    return result;
  }, png.toString("base64"));
  assert.equal(values.length, width * height);
  return (px, py) => values[(py - y) * width + px - x];
}

async function whiteSlides(t, fields, unit = false) {
  const cover = '<svg xmlns="http://www.w3.org/2000/svg" width="600" height="750"><rect width="100%" height="100%" fill="white"/></svg>';
  const { page, root } = await setup(t, {
    width: 1718, count: 2, reduce: true, fields,
    modify(s) {
      for (const block of s.blocks) {
        block.settings.cover_image = { ...sampleImage(0), src: "data:image/svg+xml;base64," + Buffer.from(cover).toString("base64") };
      }
      if (unit) s.blocks[0].settings.product.selected_or_first_available_variant = {
        ...products[0].variants[0], unit_price: 75, unit_price_measurement: { reference_unit: "kg" },
      };
    },
  });
  await root.evaluate((el) => el.style.setProperty("--color-background", "#000"));
  await root.locator(active + " .valor-video-slider__cover").evaluate((img) => img.decode());
  return { page, root };
}

for (const ratio of ["9-16", "16-9"]) {
  test("the smallest name and prices on white still give 4.5:1 at " + ratio, async (t) => {
    const { root, page } = await whiteSlides(t, {
      product_name_px: 8, price_px: 8, media_aspect_ratio: ratio, video_width: 190,
    }, true);
    if (ratio === "16-9") await root.locator(next).click();
    const first = root.locator(original).first();
    const product = first.locator(strip);
    const name = ".valor-video-slider__name", price = ".valor-card__price-current";
    assert.match(await product.locator(price).textContent(), /Sale price/);
    assert.match(await product.locator(".valor-card__price-compare").textContent(), /Regular price/);
    const copies = root.locator(slide + "[aria-hidden]");
    assert.ok(await copies.count() > 0);
    assert.equal(await root.locator(strip).count(), await root.locator(slide).count());
    const styles = await root.locator(strip).evaluateAll((els, { name, price }) => els.map((el) => {
      const style = getComputedStyle(el);
      const text = [...el.querySelectorAll([name, price, ".valor-card__price-compare", "s", "[data-unit-price]"].join())];
      return { background: style.backgroundColor, image: style.backgroundImage,
        text: text.map((node) => [getComputedStyle(node).color, getComputedStyle(node).fontSize]) };
    }), { name, price });
    for (const style of styles) {
      assert.equal(style.background, "rgba(0, 0, 0, 0)");
      assert.match(style.image, /linear-gradient/);
      assert.ok(style.text.length >= 2);
      for (const pair of style.text) assert.deepEqual(pair, ["rgb(255, 255, 255)", "8px"]);
    }

    // Leave the text boxes in place and sample the actual backdrop under each one.
    await page.addStyleTag({ content: strip + " > * { opacity: 0 }" });
    const rect = await first.boundingBox();
    const color = await pixels(page, rect);
    const cx = Math.floor(rect.x + rect.width / 2);
    assert.equal(color(cx, Math.floor(rect.y + 10)), 255);
    for (const selector of [name, price, "s", "[data-unit-price]"]) {
      const box = await product.locator(selector).boundingBox();
      let brightest = 0;
      for (let y = Math.floor(box.y); y < box.y + box.height; y++) {
        for (let x = Math.floor(box.x); x < box.x + box.width; x++) brightest = Math.max(brightest, color(x, y));
      }
      const c = brightest / 255;
      const luminance = c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
      const contrast = 1.05 / (luminance + 0.05);
      t.diagnostic(ratio + " " + selector + " contrast " + contrast.toFixed(2));
      assert.ok(contrast >= 4.5, selector + " contrast " + contrast);
    }
    const top = Math.floor((await product.locator(name).boundingBox()).y);
    const above = color(cx, Math.floor(((await product.boundingBox()).y + top) / 2));
    assert.ok(above > color(cx, top) && above < 255, "the gradient must fade above the text");
  });
}

for (const radius of [0, 12, 40]) {
  test("the media and gradient share one clean edge at radius " + radius, async (t) => {
    const { page, root } = await whiteSlides(t, { corner_radius: radius });
    const current = root.locator(active);
    await page.addStyleTag({ content: strip + " > * { opacity: 0 }" });
    const rect = await current.boundingBox();
    const bottom = Math.ceil(rect.y + rect.height), cx = Math.floor(rect.x + rect.width / 2);
    const area = { ...rect, y: Math.floor(rect.y + 40), height: bottom - Math.floor(rect.y + 40) };
    const shaded = await pixels(page, area);
    const product = current.locator(strip);
    await product.evaluate((el) => el.style.visibility = "hidden");
    const bare = await pixels(page, area);
    await product.evaluate((el) => el.style.removeProperty("visibility"));
    assert.equal(bare(cx, bottom - 5), 255);
    let worst = 0;
    for (let y = area.y; y < bottom; y++) {
      // The white cover on black measures the exact antialiasing of the rounded shape.
      // Every pixel on this scan line must have the same shade times that coverage.
      const shade = shaded(cx, y);
      for (let x = Math.floor(rect.x); x < rect.x + rect.width; x++) {
        const expected = bare(x, y) * shade / (bare(cx, y) || 255);
        worst = Math.max(worst, Math.abs(shaded(x, y) - expected));
      }
      if (y > area.y) assert.ok(shade <= shaded(cx, y - 1) + 3, "bright line across the bottom");
    }
    assert.ok(worst <= 4, "edge differs by " + worst + " levels after antialiasing");

    // A black playing frame against black must completely cover the white still.
    await page.addStyleTag({ content: active + " video { filter: brightness(0) }" });
    await current.locator(toggle).click();
    await at(root, 0);
    const playing = await pixels(page, area);
    let light = 0;
    for (let y = area.y; y < bottom; y++) {
      for (let x = Math.floor(rect.x); x < rect.x + rect.width; x++) light = Math.max(light, playing(x, y));
    }
    assert.ok(light <= 4, "cover visible through the video: " + light);
    t.diagnostic("radius " + radius + ", maximum deviation " + worst.toFixed(2) + ", playing " + light);
  });
}

test("the product stays below the corner control in the shortest landscape frame", async (t) => {
  const { root } = await setup(t, { reduce: true, fields: {
    video_width: 190, media_aspect_ratio: "16-9", corner_radius: 40,
  }, modify: (s) => { s.blocks[0].settings.product.title = "Long name ".repeat(20); } });
  for (const index of [0, 1]) {
    const item = root.locator(original).first();
    const button = await item.locator(index ? ".valor-video-slider__mark" : toggle).boundingBox();
    const product = await item.locator(strip).boundingBox();
    assert.ok(product.y >= button.y + button.height - 0.1);
    const name = item.locator(".valor-video-slider__name");
    assert.ok(await name.evaluate((el) => el.scrollWidth > el.clientWidth && getComputedStyle(el).textOverflow === "ellipsis"));
    if (!index) await root.locator(next).click();
  }
});
