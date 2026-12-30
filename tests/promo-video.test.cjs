const { test } = require("node:test");
const assert = require("node:assert/strict");
const { read } = require("./footer-fixture.cjs");
const { model, markup, renderString, screen, sectionPages, sampleImage } = require("./section-render.cjs");
const { clipPage } = require("./video-server.cjs");

const open = sectionPages(7000, false);
const name = "promo-grid";
const link = ".valor-promo-card__link";
const cover = ".valor-promo-card__image";
const frames = (page) => page.evaluate(() => new Promise((resolve) =>
  requestAnimationFrame(() => requestAnimationFrame(() => resolve()))));
const picture = (id) => ({ ...sampleImage(id), src: "https://promo.test/" + id + ".jpg", alt: "Picture " + id });
function grid(base, count, settings = {}) {
  const section = model(name);
  Object.assign(section, { index: 1, location: "template" });
  Object.assign(section.settings, { full_width: true, columns_desktop: 2, columns_mobile: "2",
    column_gap_mobile: 4, heading: "", text: "", ...settings });
  const first = section.blocks[0];
  section.blocks = Array.from({ length: count }, (_, i) => ({
    ...first, id: "p" + i, settings: { ...first.settings, heading: "Story " + i, link: "#story-" + i,
      image: i === 1 ? null : picture(i), video: { preview_image: picture(100 + i),
        sources: [{ url: base + i + ".mp4", mime_type: "video/mp4" }] } },
  }));
  return section;
}

// Retain the section's own script choices and order without running external assets.
const source = read("sections/promo-grid.liquid").replaceAll("<script ", "<asset ").replaceAll("</script>", "</asset>");
function scripts(section) {
  return [...renderString(source, { section }).matchAll(/<asset src="([^"]+)" defer>/g)].map((m) => m[1]);
}
test("only video grids request the deferred player, shared with the slider", () => {
  const s = grid("/", 2);
  assert.deepEqual(scripts(s), ["video-playback.js", "promo-video.js"]);
  for (const b of s.blocks) delete b.settings.video;
  assert.deepEqual(scripts(s), []);
  assert.doesNotMatch(markup(name, s), /<video|<template|<button/);
  assert.match(read("sections/video-slider.liquid"), /'video-playback\.js'[^>]+defer/);
  assert.doesNotMatch(read("layout/theme.liquid"), /promo-video|video-playback/);
});

async function setup(t, { width = 900, count = 2, settings, change, reduce = false, delay, touch = false } = {}) {
  const requests = [], images = [];
  const base = await clipPage(t, { requests, delay });
  const page = await open(t, { reducedMotion: reduce ? "reduce" : "no-preference", hasTouch: touch });
  await page.route("https://promo.test/**", (route) => {
    images.push(new URL(route.request().url()).pathname);
    return route.fulfill({ contentType: "image/svg+xml",
      body: '<svg xmlns="http://www.w3.org/2000/svg" width="640" height="800"><rect width="640" height="800" fill="red"/></svg>' });
  });
  const s = grid(base, count, settings);
  change?.(s);
  await screen(page, width, markup(name, s, {
    imageUrl: (image, { width }) => image.src + "?width=" + width,
  }) + '<div style="height:200vh"></div>', "body{--page-width:100%}");
  await page.evaluate(() => {
    document.addEventListener("error", (e) => {
      if (e.target.matches?.("video source, video")) window.failedFilm = true;
    }, true);
  });
  const assets = scripts(s);
  assert.equal(assets.length, 2);
  for (const file of assets) await page.addScriptTag({ content: read("assets", file) });
  await frames(page);
  return { page, requests, images, card: (i) => page.locator("article").nth(i) };
}
async function playing(card) {
  const video = await card.locator("video").elementHandle();
  await card.page().waitForFunction((v) => !v.paused && v.currentTime > 0 && getComputedStyle(v).opacity === "1", video);
  return video;
}
async function hide(page, hidden) {
  await page.evaluate((hidden) => {
    Object.defineProperty(document, "hidden", { configurable: true, value: hidden });
    document.dispatchEvent(new Event("visibilitychange"));
  }, hidden);
  await frames(page);
}

test("two films run silently over their own stills, pause independently and keep the presented frame", async (t) => {
  let release;
  const waiting = new Promise((resolve) => release = resolve);
  const { page, requests, images, card } = await setup(t, { delay: (url) => url === "/0.mp4" && waiting });
  const first = card(0), second = card(1);
  let other;
  try {
    other = await playing(second);
    for (const c of [first, second]) await c.locator(cover).evaluate((img) => img.decode());
    assert.deepEqual([...new Set(images)].sort(), ["/0.jpg", "/101.jpg"]);
    assert.equal(await first.locator(cover).getAttribute("fetchpriority"), "high");
    assert.equal(await first.locator(cover).getAttribute("loading"), "eager");
    assert.equal(await second.locator(cover).getAttribute("loading"), "lazy");
    assert.equal(await first.locator("video").evaluate((v) => getComputedStyle(v).opacity), "0");
    assert.deepEqual([...new Set(requests)].sort(), ["/0.mp4", "/1.mp4"]);
  } finally {
    release();
  }
  const video = await playing(first);
  assert.deepEqual(await video.evaluate((v) => {
    const box = v.closest("article").getBoundingClientRect();
    const r = v.getBoundingClientRect();
    v.focus();
    return [v.muted, v.loop, v.playsInline, v.controls, v.autoplay, v.hasAttribute("poster"), !!v.querySelector("img"),
      v.getAttribute("aria-hidden"), v === document.activeElement, getComputedStyle(v).objectFit,
      r.x === box.x && r.y === box.y && r.width === box.width && r.height === box.height];
  }), [true, true, true, false, false, false, false, "true", false, "cover", true]);
  const button = first.getByRole("button", { name: "Pause video" });
  await button.press("Space");
  await page.waitForFunction((v) => v.paused, video);
  const stopped = await video.evaluate((v) => v.currentTime);
  assert.equal(await other.evaluate((v) => v.paused), false);
  assert.equal(new URL(page.url()).hash, "");
  await hide(page, true);
  assert.ok(await other.evaluate((v) => v.paused));
  await hide(page, false);
  await playing(second);
  await page.evaluate(() => scrollTo(0, document.body.scrollHeight));
  await page.waitForFunction((v) => v.paused, other);
  const time = await other.evaluate((v) => v.currentTime);
  await page.evaluate(() => scrollTo(0, 0));
  await page.waitForFunction(([v, time]) => !v.paused && v.currentTime > time, [other, time]);
  assert.deepEqual(await video.evaluate((v) => [v.paused, v.currentTime, getComputedStyle(v).opacity]), [true, stopped, "1"]);
  await first.getByRole("button", { name: "Play video" }).press("Enter");
  await page.waitForFunction(([v, time]) => !v.paused && v.currentTime > time, [video, stopped]);
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.waitForFunction(() => [...document.querySelectorAll("video")].every((v) => v.paused));
});

test("reduced motion waits for the button even on an unlinked film, and a tap elsewhere follows the link", async (t) => {
  const { page, card, requests } = await setup(t, { width: 390, reduce: true, touch: true,
    change(s) { s.blocks[1].settings.link = ""; } });
  assert.equal(await page.locator("video").count(), 0);
  assert.deepEqual(requests, []);
  assert.equal(await card(1).locator("a").count(), 0);
  await card(1).getByRole("button", { name: "Play video" }).tap();
  await playing(card(1));
  assert.deepEqual([...new Set(requests)], ["/1.mp4"]);
  assert.equal(await card(0).locator(link).getAttribute("aria-label"), "Shop now Story 0");
  await card(0).tap({ position: { x: 65, y: 12 } });
  assert.equal(new URL(page.url()).hash, "#story-0");
});

test("with the button off the upper card is a link and off-screen films request no bytes", async (t) => {
  const { page, card, requests } = await setup(t, { count: 6, settings: { show_pause_button: false } });
  assert.equal(await page.locator("article button").count(), 0);
  await playing(card(0));
  assert.ok(!requests.includes("/4.mp4"));
  await card(4).scrollIntoViewIfNeeded();
  await playing(card(4));
  assert.ok(requests.includes("/4.mp4"));
  await card(4).click({ position: { x: 100, y: 18 } });
  assert.equal(new URL(page.url()).hash, "#story-4");
});

test("the button is optional even with motion reduced, a failed film keeps its still", async (t) => {
  const { page, requests, card } = await setup(t, { count: 1, settings: { show_pause_button: false }, reduce: true });
  assert.deepEqual(requests, []);
  assert.equal(await page.locator("video,article button").count(), 0);
  await card(0).locator(cover).evaluate((img) => img.decode());
  const failed = await setup(t, { count: 1, change(s) { s.blocks[0].settings.video.sources[0].url += ".missing"; } });
  await failed.page.waitForFunction(() => window.failedFilm);
  assert.equal(await failed.card(0).locator("video").evaluate((v) => getComputedStyle(v).opacity), "0");
  assert.ok(await failed.card(0).locator(cover).isVisible());
});

for (const [width, count, columns_desktop] of [[749, 3, 4], [750, 6, 4]]) {
  test("hidden media stays off the network at " + width + " and stops again after resizing", async (t) => {
    const { page, requests, images, card } = await setup(t, { width, count,
      settings: { columns_desktop, show_full_rows_only: true },
      change(s) {
        for (const b of s.blocks) Object.assign(b.settings, { heading_px: 17, text: "", eyebrow: "", button_label: "" });
      } });
    const index = count - 1;
    const target = card(index);
    await playing(card(0));
    assert.ok(await target.isHidden());
    assert.ok(!images.includes("/" + index + ".jpg") && !requests.includes("/" + index + ".mp4"));
    await page.setViewportSize({ width: 1499 - width, height: 1900 });
    await page.waitForFunction((img) => img.complete && img.naturalWidth && img.currentSrc.startsWith("https:"),
      await target.locator(cover).elementHandle());
    const video = await playing(target);
    assert.ok(images.includes("/" + index + ".jpg") && requests.includes("/" + index + ".mp4"));
    images.length = 0;
    await page.setViewportSize({ width, height: 1900 });
    await page.waitForFunction((v) => v.paused, video);
    await frames(page);
    assert.ok(await target.isHidden());
    assert.ok(!images.includes("/" + index + ".jpg"));
  });
}

test("the 32px corner button clears the copy at all nine positions, wide and 193px, LTR and RTL", async (t) => {
  const page = await open(t);
  const s = grid("/", 10);
  const positions = ["top", "middle", "bottom"].flatMap((y) => ["left", "center", "right"].map((x) => y + "-" + x));
  for (const width of [1440, 390]) {
    s.blocks.forEach((b, i) => Object.assign(b.settings, { content_position: positions[i % 9],
      card_size: width === 390 ? "standard" : "wide", text: "<p>Long copy at every edge. </p>".repeat(4) }));
    await screen(page, width, markup(name, s));
    for (const file of scripts(s)) await page.addScriptTag({ content: read("assets", file) });
    for (const dir of ["ltr", "rtl"]) {
      const bad = await page.evaluate((dir) => {
        document.documentElement.dir = dir;
        return [...document.querySelectorAll("article")].flatMap((a, i) => {
          const r = a.getBoundingClientRect(), button = a.querySelector(":scope > button");
          if (!button) return [i];
          const b = button.getBoundingClientRect();
          const c = a.querySelector(".valor-promo-card__group").getBoundingClientRect();
          return b.width === 32 && b.height === 32 && b.top >= r.top && b.left >= r.left && b.right <= r.right &&
            b.bottom <= c.top && c.bottom <= r.bottom && (innerWidth !== 390 || r.width === 193) ? [] : [{i, r, b, c, hidden: button.hidden}];
        });
      }, dir);
      assert.deepEqual(bad, [], JSON.stringify([width, dir, bad[0]]));
    }
  }
});

test("a paused film holds the actual painted frame and a detached card stops", async (t) => {
  const { page, card } = await setup(t, { count: 1, reduce: true });
  const first = card(0);
  await first.locator(cover).evaluate((img) => img.decode());
  const clip = { x: 50, y: 125, width: 120, height: 85 };
  const still = await page.screenshot({ clip });
  await first.getByRole("button", { name: "Play video" }).click();
  const video = await playing(first);
  await frames(page);
  await first.getByRole("button", { name: "Pause video" }).click();
  await frames(page);
  const paused = await page.screenshot({ clip });
  assert.ok(!paused.equals(still));
  assert.ok(paused.equals(await page.screenshot({ clip, style: "video { opacity:1 !important }" })));
  await first.getByRole("button", { name: "Play video" }).click();
  await playing(first);
  await first.evaluate((node) => node.remove());
  assert.ok(await video.evaluate((v) => !v.isConnected && v.paused));
});

test("enabling a pause control preserves middle alignment and the bottom text inset", async (t) => {
  const page = await open(t);
  const s = grid("/", 2);
  s.blocks.forEach((b, i) => Object.assign(b.settings, { content_position: i ? "bottom-left" : "middle-center",
    eyebrow: "", text: "", button_label: "", heading_px_mobile: 14 }));
  for (const width of [390, 1440]) {
    const positions = async (on) => {
      s.settings.show_pause_button = on;
      await screen(page, width, markup(name, s));
      for (const file of scripts(s)) await page.addScriptTag({ content: read("assets", file) });
      return page.locator("article h3").evaluateAll((els) => els.map((el) => el.getBoundingClientRect().y));
    };
    assert.deepEqual(await positions(true), await positions(false));
  }
});
