const { test, before, after } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const playwright = require("playwright");

// VALOR_BROWSER=webkit|firefox runs the same tests on another engine.
const engine = playwright[process.env.VALOR_BROWSER || "chromium"];
const root = path.resolve(__dirname, "..");
const script = fs.readFileSync(path.join(root, "assets", "video.js"), "utf8");
const section = fs.readFileSync(path.join(root, "sections", "video.liquid"), "utf8");

let browser;
before(async () => {
  browser = await engine.launch({ headless: true });
});
after(async () => {
  await Promise.race([browser?.close(), new Promise((resolve) => setTimeout(resolve, 5000).unref())]);
});

// The Video section's frame as sections/video.liquid prints it.
// kind: "hosted" (Shopify's video tag, no controls of its own), "direct" (a
// video file by address, with the browser's controls when the play button is
// on), "youtube" or "vimeo" (the provider's player in a frame).
// cover: a cover image with the play button on it. playButton: the section's
// "Show play button"; off, the video plays by itself, muted.
const SOURCES = {
  youtube: "https://www.youtube.com/embed/abc123?rel=0&modestbranding=1&playsinline=1&enablejsapi=1",
  vimeo: "https://player.vimeo.com/video/123456?dnt=1&playsinline=1",
};
function frame({ kind = "hosted", cover = true, playButton = true, mute = false } = {}) {
  const useCover = cover && playButton;
  const coverMarkup = useCover
    ? `<div class="valor-video__cover" data-video-cover><img alt="" width="16" height="9">
        <button type="button" class="valor-video__play" data-video-play aria-label="Play video">Play</button></div>`
    : "";
  let media;
  if (kind === "hosted") media = `<video class="valor-video__el" playsinline${playButton ? "" : " autoplay muted"}></video>`;
  else if (kind === "direct") {
    media = `<video class="valor-video__el" playsinline${playButton ? " controls" : " autoplay muted"}></video>`;
  } else {
    const auto = kind === "youtube" ? "&autoplay=1&mute=1&controls=0" : "&autoplay=1&muted=1&background=1";
    media = `<iframe class="valor-video__el valor-video__el--iframe" src="${SOURCES[kind]}${playButton ? "" : auto}" title="Video"></iframe>`;
  }
  const toggle =
    playButton && !useCover && kind === "hosted"
      ? '<button type="button" class="valor-video__play valor-video__play--overlay" data-video-toggle aria-label="Play video">Toggle</button>'
      : "";
  return `<valor-video class="valor-video__frame valor-video__frame--desktop" data-show-play-button="${playButton}" data-loop="false" data-mute="${mute}" data-provider="${kind}">
    ${coverMarkup}
    <div class="valor-video__media" data-video-media${useCover ? " hidden" : ""}>${media}</div>
    ${toggle}
  </valor-video>`;
}

async function open(t, options) {
  const page = await browser.newPage({ viewport: { width: 1000, height: 700 } });
  const errors = [];
  page.on("pageerror", (error) => errors.push(error.message));
  t.after(async () => {
    await page.close();
    assert.deepEqual(errors, [], "no script errors");
  });
  // A provider's player: a page that tells the test what it is sent.
  await page.route(/youtube\.com|vimeo\.com/, (route) =>
    route.fulfill({
      contentType: "text/html",
      body: `<script>addEventListener("message", (event) => parent.postMessage({ player: location.host, heard: event.data, from: event.origin }, "*"));</script>`,
    }),
  );
  await page.route("http://valor.test/", (route) =>
    route.fulfill({
      contentType: "text/html",
      body: `<!doctype html><html><head><meta charset="utf-8"><style>[hidden] { display: none !important; }</style></head><body>
      <script>
        // A media element as far as the section's script uses one: play() and
        // pause() move paused, and play() answers with a promise.
        window.__calls = [];
        Object.defineProperty(HTMLMediaElement.prototype, "paused", { get() { return !this.__playing; } });
        HTMLMediaElement.prototype.play = function () { window.__calls.push("play"); this.__playing = true; return Promise.resolve(); };
        HTMLMediaElement.prototype.pause = function () { window.__calls.push("pause"); this.__playing = false; };
        window.__heard = [];
        addEventListener("message", (event) => { if (event.data && event.data.player) window.__heard.push(event.data); });
      </script>
      ${frame(options)}
      <script>${script}</script></body></html>`,
    }),
  );
  await page.goto("http://valor.test/");
  if (options && options.playButton === false && (options.kind || "hosted") !== "youtube" && options.kind !== "vimeo") {
    // What the autoplay attribute does on a real page.
    await page.evaluate(() => document.querySelector("video").play());
    await page.evaluate(() => (window.__calls = []));
  }
  return page;
}

const layerOpens = (page, name = "valor:overlay:open") =>
  page.evaluate((name) => {
    document.dispatchEvent(new CustomEvent(name, { detail: { overlay: "cart-drawer" } }));
  }, name);
const look = (page) =>
  page.evaluate(() => {
    const host = document.querySelector("valor-video");
    const video = host.querySelector("video");
    const iframe = host.querySelector("iframe");
    const cover = host.querySelector("[data-video-cover]");
    return {
      playing: video ? !video.paused : null,
      marked: host.getAttribute("data-playing"),
      cover: cover ? !cover.hidden : null,
      media: !host.querySelector("[data-video-media]").hidden,
      src: iframe ? iframe.getAttribute("src") : null,
      calls: window.__calls.slice(),
    };
  });

for (const event of ["valor:overlay:open", "valor:lightbox:open"]) {
  test(`a hosted video the viewer started from its cover is paused when a layer opens over the page (${event}), and the cover's button starts it again`, async (t) => {
    const page = await open(t, { kind: "hosted", cover: true });
    await page.click("[data-video-play]");
    assert.deepEqual(await look(page), { playing: true, marked: "true", cover: false, media: true, src: null, calls: ["play"] });
    await layerOpens(page, event);
    assert.deepEqual(
      await look(page),
      { playing: false, marked: null, cover: true, media: false, src: null, calls: ["play", "pause"] },
      "paused, and its cover is back: the video has no other control to start it with",
    );
    await page.click("[data-video-play]");
    assert.deepEqual(await look(page), {
      playing: true,
      marked: "true",
      cover: false,
      media: true,
      src: null,
      calls: ["play", "pause", "play"],
    });
  });
}

test("a hosted video without a cover, started with its own button, is paused when a layer opens, and the button shows play again", async (t) => {
  const page = await open(t, { kind: "hosted", cover: false });
  await page.click("[data-video-toggle]");
  await page.waitForFunction(() => document.querySelector("valor-video").getAttribute("data-playing") === "true");
  await layerOpens(page);
  assert.deepEqual(await look(page), { playing: false, marked: null, cover: null, media: true, src: null, calls: ["play", "pause"] });
  await page.click("[data-video-toggle]");
  await page.waitForFunction(() => document.querySelector("valor-video").getAttribute("data-playing") === "true");
  assert.equal((await look(page)).playing, true);
});

test("a video file with the browser's own controls is paused when a layer opens; it keeps its controls, so no cover comes back", async (t) => {
  const page = await open(t, { kind: "direct", cover: true });
  await page.click("[data-video-play]");
  await layerOpens(page);
  assert.deepEqual(await look(page), { playing: false, marked: null, cover: false, media: true, src: null, calls: ["play", "pause"] });
});

for (const kind of ["hosted", "direct"]) {
  test(`a ${kind} video that plays by itself, muted, goes on playing under a layer`, async (t) => {
    const page = await open(t, { kind, playButton: false });
    await layerOpens(page);
    assert.deepEqual(await look(page), { playing: true, marked: null, cover: null, media: true, src: null, calls: [] });
  });
}

test("a video that is not playing is left as it is when a layer opens", async (t) => {
  const page = await open(t, { kind: "hosted", cover: true });
  await layerOpens(page);
  assert.deepEqual(await look(page), { playing: false, marked: null, cover: true, media: false, src: null, calls: [] });
});

for (const kind of ["youtube", "vimeo"]) {
  test(`a ${kind} video the viewer started from its cover goes back to its cover when a layer opens, and starts from the cover again`, async (t) => {
    const page = await open(t, { kind, cover: true });
    assert.equal((await look(page)).src, SOURCES[kind]);
    await page.click("[data-video-play]");
    const started = await look(page);
    assert.match(started.src, /[?&]autoplay=1/, "the player was told to start");
    assert.deepEqual([started.cover, started.media, started.marked], [false, true, "true"]);
    await layerOpens(page);
    assert.deepEqual(
      await look(page),
      { playing: null, marked: null, cover: true, media: false, src: SOURCES[kind], calls: [] },
      "the player is as it was before the viewer started it",
    );
    await page.click("[data-video-play]");
    assert.match((await look(page)).src, /[?&]autoplay=1/);
  });

  test(`a ${kind} video that was never started keeps its player when a layer opens`, async (t) => {
    const page = await open(t, { kind, cover: true });
    await page.evaluate(() => {
      document.querySelector("iframe").dataset.mark = "the first player";
    });
    await layerOpens(page);
    const after = await look(page);
    assert.deepEqual([after.cover, after.media, after.src], [true, false, SOURCES[kind]]);
    assert.equal(await page.evaluate(() => window.__heard.length), 0, "and is told nothing");
  });

  test(`a ${kind} video with no cover, started in the provider's own player, is told to pause when a layer opens`, async (t) => {
    const page = await open(t, { kind, cover: false });
    await page.frameLocator("iframe").locator("body").waitFor();
    await layerOpens(page);
    await page.waitForFunction(() => window.__heard.length > 0);
    const heard = await page.evaluate(() => window.__heard);
    assert.equal(heard.length, 1);
    assert.equal(heard[0].from, "http://valor.test");
    assert.deepEqual(
      JSON.parse(heard[0].heard),
      kind === "youtube" ? { event: "command", func: "pauseVideo", args: "" } : { method: "pause" },
      "in the provider's own words",
    );
    assert.equal((await look(page)).src, SOURCES[kind], "and its player stays as it is");
  });

  test(`a ${kind} video that plays by itself, muted, is told nothing when a layer opens`, async (t) => {
    const page = await open(t, { kind, playButton: false });
    await page.frameLocator("iframe").locator("body").waitFor();
    await layerOpens(page);
    await page.waitForTimeout(200);
    assert.deepEqual(await page.evaluate(() => window.__heard), []);
  });
}

test("a video frame taken off the page no longer listens for layers", async (t) => {
  const page = await open(t, { kind: "hosted", cover: false });
  await page.click("[data-video-toggle]");
  await page.waitForFunction(() => document.querySelector("valor-video").getAttribute("data-playing") === "true");
  await page.evaluate(() => {
    window.__frame = document.querySelector("valor-video");
    window.__video = window.__frame.querySelector("video");
    window.__frame.remove();
    window.__calls = [];
    document.dispatchEvent(new CustomEvent("valor:overlay:open", { detail: { overlay: "cart-drawer" } }));
  });
  assert.deepEqual(await page.evaluate(() => window.__calls), []);
});

test("the section's frame tells its script whether the play button is on", () => {
  const frames = section.match(/<valor-video\s[^>]*>/g) || [];
  assert.equal(frames.length, 2, "the desktop frame and the phone frame");
  for (const tag of frames) {
    assert.match(tag, /data-show-play-button="{{ section\.settings\.show_play_button }}"/);
  }
});
