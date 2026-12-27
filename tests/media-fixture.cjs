const assert = require("node:assert/strict");

async function checkTapHighlight(page, css, controls) {
  const property = "-webkit-tap-highlight-color";
  const supported = await page.evaluate((name) => CSS.supports(name, "transparent"), property);
  // Desktop WebKit can omit this mobile property entirely. In that case
  // run the same selectors and cascade with a readable custom property.
  const name = supported ? property : "--test-tap-color";
  if (!supported) await page.addStyleTag({ content: css.replaceAll(property, name) });
  const colors = await controls.evaluateAll((els, name) =>
    els.map((el) => getComputedStyle(el).getPropertyValue(name).trim()), name);
  assert.deepEqual([...new Set(colors)], [supported ? "rgba(0, 0, 0, 0)" : "transparent"]);
}

async function swipe(locator, right = false) {
  await locator.evaluate((el, right) => {
    for (const [type, x] of [["touchstart", 230], ["touchend", 40]]) {
      const e = new Event(type, { bubbles: true });
      const p = [{ clientX: right ? 270 - x : x, clientY: 100 }];
      el.dispatchEvent(Object.assign(e, { touches: p, changedTouches: p }));
    }
  }, right);
}

// Start on the first of three pictures. With only two, a reversed gesture
// would reach the same item and go undetected.
async function checkLoop(page, dir) {
  const prev = page.locator("[data-lightbox-prev]");
  const next = page.locator("[data-lightbox-next]");
  const viewport = page.locator("[data-lightbox-viewport]");
  const rtl = dir === "rtl";
  const check = async (position) => {
    assert.equal(await page.locator("[data-lightbox-counter]").textContent(), position + " / 3");
    assert.equal(await viewport.locator("img").getAttribute("alt"), "Photo " + position);
    assert.ok(await prev.isEnabled() && await next.isEnabled());
  };
  await check(1);
  for (const step of [
    (back) => (back ? prev : next).click(),
    (back) => page.keyboard.press(back === rtl ? "ArrowRight" : "ArrowLeft"),
    (back) => swipe(viewport, back !== rtl),
  ]) {
    await step(true);
    await check(3);
    await step(false);
    await check(1);
  }
}

// Only the viewer at 1920px uses these URLs. The openers load smaller copies.
const imageUrl = (image, { width }) => width >= 1920
  ? "https://viewer.test/" + image.alt.split(" ").pop() + ".svg" : image.src;

async function localViewer(page) {
  // Keep the delayed pictures same-origin so a canvas can read the bitmap.
  await page.route("https://viewer.test/", (route) => route.fulfill({ contentType: "text/html", body: "<!doctype html>" }));
  await page.goto("https://viewer.test/");
}

async function checkReopen(page, triggers) {
  let release;
  const held = new Promise((resolve) => { release = resolve; });
  await page.route("https://viewer.test/**", async (route) => {
    const first = route.request().url().endsWith("/1.svg");
    if (!first) await held;
    return route.fulfill({ contentType: "image/svg+xml", body:
      '<svg xmlns="http://www.w3.org/2000/svg" width="600" height="600">' +
      '<rect width="600" height="600" fill="' + (first ? "red" : "blue") + '"/></svg>' });
  });
  await triggers.first().click();
  const img = page.locator("dialog img");
  await img.evaluate((el) => el.decode());
  assert.match(await img.evaluate((el) => el.currentSrc), /\/1\.svg$/);
  await page.locator("[data-lightbox-close]").click();

  // Sample the bitmap, not src, which changes before the pixels. Also
  // check that the previous surface is no longer exposed during loading
  // even in engines that already report empty image dimensions.
  await page.evaluate(() => {
    const ctx = document.createElement("canvas").getContext("2d", { willReadFrequently: true });
    const old = document.querySelector("dialog img");
    window.samples = [];
    function sample() {
      const el = document.querySelector("dialog[open] img");
      if (el) {
        const style = getComputedStyle(el);
        const visible = el.offsetWidth && style.visibility === "visible" && Number(style.opacity);
        ctx.clearRect(0, 0, 1, 1);
        if (visible) ctx.drawImage(el, 0, 0, 1, 1);
        const [red, , blue] = ctx.getImageData(0, 0, 1, 1).data;
        samples.push({ red, blue, reused: !!visible && el === old && !el.complete });
        if (blue) return;
      }
      requestAnimationFrame(sample);
    }
    requestAnimationFrame(sample);
  });
  try {
    const request = page.waitForRequest("https://viewer.test/2.svg");
    await triggers.nth(1).click();
    await request;
    await page.waitForFunction(() => samples.length >= 5);
    // The centre of the composited viewport must match the empty backdrop.
    const { width, height } = page.viewportSize();
    const clip = { x: width / 2 - 20, y: height / 2 - 20, width: 40, height: 40 };
    const waiting = await page.screenshot({ clip });
    const blank = await page.screenshot({ clip, style: "dialog img { visibility: hidden !important }" });
    assert.ok(waiting.equals(blank), "the previous picture remained on screen");
  } finally {
    release();
  }
  await page.waitForFunction(() => samples.at(-1)?.blue);
  const frames = await page.evaluate(() => samples);
  assert.ok(frames.every(({ red }) => !red), "the previous red bitmap was painted");
  assert.ok(frames.every(({ reused }) => !reused), "old image exposed during the new request");
  // Stepping inside the same opening still uses the loaded image surface.
  const second = await img.elementHandle();
  await page.keyboard.press("ArrowRight");
  assert.ok(await second.evaluate((el) => el.isConnected && el.alt === "Photo 3"));
}

module.exports = { swipe, checkLoop, checkReopen, imageUrl, localViewer, checkTapHighlight };
