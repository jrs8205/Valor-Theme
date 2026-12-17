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
const css = (section.match(/{%\s*stylesheet\s*%}([\s\S]*?){%\s*endstylesheet\s*%}/) || [])[1] || "";

let browser;
before(async () => {
  browser = await engine.launch({ ignoreDefaultArgs: ["--hide-scrollbars"] });
});
after(async () => {
  await Promise.race([browser?.close(), new Promise((resolve) => setTimeout(resolve, 5000).unref())]);
});

// The Video section's frame as sections/video.liquid prints it.
// kind: "hosted" (Shopify's video tag, no controls of its own; with the play
// button on it has the section's play/pause button, cover or no cover), "direct" (a
// video file by address, with the browser's controls when the play button is
// on), "youtube" or "vimeo" (the provider's player in a frame).
// cover: a cover image with the play button on it. playButton: the section's
// "Show play button"; off, the video plays by itself, muted.
const toggleIcons = section.match(/<button\s[^>]*?\bdata-video-toggle\b[^>]*>([\s\S]*?)<\/button>/)[1];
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
  if (kind === "hosted")
    media = `<video class="valor-video__el" playsinline${playButton ? "" : " autoplay muted"}></video>`;
  else if (kind === "direct") {
    media = `<video class="valor-video__el" playsinline${playButton ? " controls" : " autoplay muted"}></video>`;
  } else {
    const auto = kind === "youtube" ? "&autoplay=1&mute=1&controls=0" : "&autoplay=1&muted=1&background=1";
    media = `<iframe class="valor-video__el" src="${SOURCES[kind]}${playButton ? "" : auto}" title="Video"></iframe>`;
  }
  const toggle =
    playButton && kind === "hosted"
      ? '<button type="button" class="valor-video__play valor-video__play--overlay" data-video-toggle data-label-play="Play video" data-label-pause="Pause video" aria-label="Play video">' +
        toggleIcons +
        "</button>"
      : "";
  return `<valor-video class="valor-video__frame valor-video__frame--desktop" data-show-play-button="${playButton}" data-loop="false" data-mute="${mute}" data-provider="${kind}">
    ${coverMarkup}
    <div class="valor-video__media" data-video-media${useCover ? " hidden" : ""}>${media}</div>
    ${toggle}
  </valor-video>`;
}

// The Windows media backend reads a real HTTP video, including byte ranges.
async function clipPage(t) {
  const clip = fs.readFileSync(path.join(__dirname, "short-video.mp4"));
  const server = require("node:http").createServer((request, response) => {
    if (request.url !== "/clip.mp4") {
      response.writeHead(404).end();
      return;
    }
    const range = /^bytes=(\d+)-(\d*)$/.exec(request.headers.range || "");
    const start = range ? Number(range[1]) : 0;
    const end = range && range[2] ? Math.min(Number(range[2]), clip.length - 1) : clip.length - 1;
    if (start > end) {
      response.writeHead(416, { "Content-Range": "bytes */" + clip.length }).end();
      return;
    }
    response.setHeader("Content-Type", "video/mp4");
    response.setHeader("Accept-Ranges", "bytes");
    response.setHeader("Content-Length", end - start + 1);
    if (range) response.setHeader("Content-Range", `bytes ${start}-${end}/${clip.length}`);
    response.writeHead(range ? 206 : 200).end(clip.subarray(start, end + 1));
  });
  await new Promise((resolve, reject) => server.once("error", reject).listen(0, "127.0.0.1", resolve));
  t.after(
    () =>
      new Promise((resolve) => {
        server.close(resolve);
        server.closeAllConnections();
      }),
  );
  return "http://127.0.0.1:" + server.address().port + "/";
}

async function open(t, options) {
  const page = await browser.newPage({ viewport: { width: 1000, height: 700 }, hasTouch: !!options?.touch });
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
      body: `<script>
        window.position = 0;
        addEventListener("message", (event) => {
          const data = JSON.parse(event.data);
          if (data.event === "listening" || data.method === "ping") {
            if (window.playerReady) parent.postMessage(data.method ? {method:"ping"} : JSON.stringify({event:"onReady",id:data.id}), event.origin);
            return;
          }
          parent.postMessage({ player: location.host, heard: event.data, from: event.origin }, event.origin);
        });
      </script>`,
    }),
  );
  const pageUrl = options?.realMedia ? await clipPage(t) : "http://valor.test/";
  await page.route(pageUrl, (route) =>
    route.fulfill({
      contentType: "text/html",
      body: `<!doctype html><html><head><meta charset="utf-8"><style>${css}</style></head><body>
      <script>
        // A media element as far as the section's script uses one: play() and
        // pause() move paused, and play() answers with a promise.
        window.__calls = [];
        if (!${!!options?.realMedia}) {
          Object.defineProperty(HTMLMediaElement.prototype, "paused", { get() { return !this.__playing; } });
          HTMLMediaElement.prototype.play = function () { window.__calls.push("play"); this.__playing = true; return Promise.resolve(); };
          HTMLMediaElement.prototype.pause = function () { window.__calls.push("pause"); this.__playing = false; };
        }
        window.__heard = [];
        addEventListener("message", (event) => { if (event.data && event.data.player) window.__heard.push(event.data);
          else if (event.source === document.querySelector("iframe")?.contentWindow) {
            const data = typeof event.data === "string" ? JSON.parse(event.data) : event.data;
            if (data.event === "onReady" || data.method === "ping") window.playerAcknowledged = true;
          } });
      </script>
      ${frame(options)}
      <script>${script}</script></body></html>`,
    }),
  );
  await page.goto(pageUrl);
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
      button: host.querySelector("[data-video-toggle]")
        ? host.querySelector("[data-video-toggle]").getAttribute("aria-label")
        : null,
      cover: cover ? !cover.hidden : null,
      media: !host.querySelector("[data-video-media]").hidden,
      src: iframe ? iframe.getAttribute("src") : null,
      calls: window.__calls.slice(),
    };
  });

const playing = (page) =>
  page.waitForFunction(() => document.querySelector("valor-video").getAttribute("data-playing") === "true");
// The play/pause button as the viewer has it: there to be pressed, or not.
const buttonShown = (page) =>
  page.evaluate(() => {
    const button = document.querySelector("[data-video-toggle]");
    const style = getComputedStyle(button);
    return style.display !== "none" && style.opacity !== "0";
  });

for (const event of ["valor:overlay:open", "valor:lightbox:open"]) {
  test(`a hosted video the viewer started from its cover is paused when a layer opens over the page (${event}), and its play/pause button starts it again`, async (t) => {
    const page = await open(t, { kind: "hosted", cover: true });
    await page.click("[data-video-play]");
    assert.deepEqual(await look(page), {
      playing: true,
      marked: "true",
      button: "Pause video",
      cover: false,
      media: true,
      src: null,
      calls: ["play"],
    });
    await layerOpens(page, event);
    assert.deepEqual(
      await look(page),
      {
        playing: false,
        marked: null,
        button: "Play video",
        cover: false,
        media: true,
        src: null,
        calls: ["play", "pause"],
      },
      "paused where it was; the cover stays away, the video's own button is the way on",
    );
    assert.equal(await buttonShown(page), true);
    await page.click("[data-video-toggle]");
    await playing(page);
    assert.deepEqual((await look(page)).calls, ["play", "pause", "play"]);
  });
}

test("a hosted video with a cover has the play/pause button too: out of the way while the cover is shown, there once the video was started", async (t) => {
  const page = await open(t, { kind: "hosted", cover: true });
  assert.equal(await buttonShown(page), false, "the cover has the button that starts the video");
  assert.equal(await page.locator("[data-video-play]").isVisible(), true);
  await page.click("[data-video-play]");
  await playing(page);
  // The viewer pauses it, which no control allowed before.
  await page.locator("[data-video-toggle]").dispatchEvent("click");
  await page.waitForFunction(() => !document.querySelector("valor-video").hasAttribute("data-playing"));
  assert.deepEqual(await look(page), {
    playing: false,
    marked: null,
    button: "Play video",
    cover: false,
    media: true,
    src: null,
    calls: ["play", "pause"],
  });
  assert.equal(await buttonShown(page), true, "paused: the button is in view");
  await page.click("[data-video-toggle]");
  await playing(page);
  assert.equal((await look(page)).button, "Pause video");
});

test("started from the cover with the keyboard, the focus goes on to the play/pause button", async (t) => {
  const page = await open(t, { kind: "hosted", cover: true });
  await page.locator("[data-video-play]").focus();
  await page.keyboard.press("Enter");
  await playing(page);
  assert.equal(await page.evaluate(() => document.activeElement.hasAttribute("data-video-toggle")), true);
  await page.keyboard.press("Enter");
  await page.waitForFunction(() => !document.querySelector("valor-video").hasAttribute("data-playing"));
  assert.equal((await look(page)).playing, false, "and pauses the video from there");
});

test("a hosted video without a cover, started with its own button, is paused when a layer opens, and the button says play again", async (t) => {
  const page = await open(t, { kind: "hosted", cover: false });
  assert.equal((await look(page)).button, "Play video");
  await page.click("[data-video-toggle]");
  await playing(page);
  assert.equal((await look(page)).button, "Pause video", "the button is named for what it does now");
  await layerOpens(page);
  assert.deepEqual(await look(page), {
    playing: false,
    marked: null,
    button: "Play video",
    cover: null,
    media: true,
    src: null,
    calls: ["play", "pause"],
  });
  await page.click("[data-video-toggle]");
  await playing(page);
  assert.equal((await look(page)).playing, true);
});

test("a video file with the browser's own controls is paused when a layer opens; it keeps its controls, so no cover comes back", async (t) => {
  const page = await open(t, { kind: "direct", cover: true });
  await page.click("[data-video-play]");
  await layerOpens(page);
  assert.deepEqual(await look(page), {
    playing: false,
    marked: null,
    button: null,
    cover: false,
    media: true,
    src: null,
    calls: ["play", "pause"],
  });
});

for (const kind of ["hosted", "direct"]) {
  test(`a ${kind} video that plays by itself, muted, goes on playing under a layer`, async (t) => {
    const page = await open(t, { kind, playButton: false });
    await layerOpens(page);
    const after = await look(page);
    assert.deepEqual([after.playing, after.cover, after.media, after.calls], [true, null, true, []]);
  });
}

test("a video that is not playing is left as it is when a layer opens", async (t) => {
  const page = await open(t, { kind: "hosted", cover: true });
  await layerOpens(page);
  const after = await look(page);
  assert.deepEqual(
    [after.playing, after.marked, after.cover, after.media, after.calls],
    [false, null, true, false, []],
  );
});

// A provider's player, once it runs, takes a pause command as a message. One
// that was set going a moment ago may not be listening yet.
const heard = (page) => page.evaluate(() => window.__heard);
const playerLoaded = (page) => page.frameLocator("iframe").locator("body").waitFor();
const later = (page, ms) =>
  page.evaluate((ms) => {
    const now = Date.now() + ms;
    Date.now = () => now;
  }, ms);
const PAUSE = {
  youtube: { event: "command", func: "pauseVideo", args: "" },
  vimeo: { method: "pause" },
};

for (const kind of ["youtube", "vimeo"]) {
  test(`a ready player keeps its position and pauses immediately (${kind})`, async (t) => {
    const page = await open(t, { kind, cover: true });
    assert.equal((await look(page)).src, SOURCES[kind]);
    await page.click("[data-video-play]");
    const started = await look(page);
    assert.match(started.src, /[?&]autoplay=1/, "the player was told to start");
    assert.deepEqual([started.cover, started.media, started.marked], [false, true, "true"]);
    await playerLoaded(page);
    await page.evaluate(() => {
      document.querySelector("iframe").dataset.mark = "the viewer's player";
      window.__heard = [];
    });
    const player = page.frames().find((frame) => frame.url().includes("autoplay=1"));
    await player.evaluate(() => {
      window.position = 42;
      window.playerReady = true;
    });
    // Let a slow-to-listen player answer the next readiness handshake.
    await page.waitForFunction(() => window.playerAcknowledged === true, null, { timeout: 4000 });

    await layerOpens(page);
    await page.waitForFunction(() => window.__heard.length > 0, null, { timeout: 2000 });
    const messages = await heard(page);
    assert.equal(messages.length, 1);
    assert.deepEqual(JSON.parse(messages[0].heard), PAUSE[kind], "in the provider's own words");
    const after = await look(page);
    assert.deepEqual(
      [after.cover, after.media, after.src],
      [false, true, started.src],
      "the player is not put back or loaded again",
    );
    assert.equal(await page.locator("iframe").getAttribute("data-mark"), "the viewer's player");
    assert.equal(await player.evaluate(() => window.position), 42);
    // The viewer goes on in the player; a layer that opens later pauses it again.
    await layerOpens(page);
    await page.waitForFunction(() => window.__heard.length === 2);
  });

  test(`a player still loading after ten seconds returns to its cover before readiness (${kind})`, async (t) => {
    const page = await open(t, { kind, cover: true });
    await page.click("[data-video-play]");
    assert.match((await look(page)).src, /[?&]autoplay=1/);
    await later(page, 60000);
    await page.evaluate((kind) => {
      const frame = document.querySelector("iframe");
      const data = kind === "youtube" ? { event: "onReady" } : { event: "ready" };
      window.dispatchEvent(new MessageEvent("message", { data, source: window, origin: new URL(frame.src).origin }));
      window.dispatchEvent(new MessageEvent("message", { data, source: frame.contentWindow, origin: location.origin }));
    }, kind);
    await layerOpens(page);
    const after = await look(page);
    assert.deepEqual(
      [after.marked, after.cover, after.media, after.src],
      [null, true, false, SOURCES[kind]],
      "the player is as it was before the viewer started it: nothing can play on",
    );
    await page.click("[data-video-play]");
    assert.match((await look(page)).src, /[?&]autoplay=1/, "and the cover starts it again");
  });

  test(`a ${kind} video that was never started keeps its player when a layer opens`, async (t) => {
    const page = await open(t, { kind, cover: true });
    await layerOpens(page);
    const after = await look(page);
    assert.deepEqual([after.cover, after.media, after.src], [true, false, SOURCES[kind]]);
    assert.equal((await heard(page)).length, 0, "and is told nothing");
  });

  test(`a ${kind} video with no cover, started in the provider's own player, is told to pause when a layer opens`, async (t) => {
    const page = await open(t, { kind, cover: false });
    await playerLoaded(page);
    await layerOpens(page);
    await page.waitForFunction(() => window.__heard.length > 0, null, { timeout: 2000 });
    const messages = await heard(page);
    assert.equal(messages.length, 1);
    assert.equal(messages[0].from, "http://valor.test");
    assert.deepEqual(JSON.parse(messages[0].heard), PAUSE[kind], "in the provider's own words");
    assert.equal((await look(page)).src, SOURCES[kind], "and its player stays as it is");
  });

  test(`a ${kind} video that plays by itself, muted, is told nothing when a layer opens`, async (t) => {
    const page = await open(t, { kind, playButton: false });
    await playerLoaded(page);
    await layerOpens(page);
    await page.waitForTimeout(200);
    assert.deepEqual(await heard(page), []);
  });
}

test("a video frame taken off the page no longer listens for layers", async (t) => {
  const page = await open(t, { kind: "hosted", cover: false });
  await page.click("[data-video-toggle]");
  await playing(page);
  await page.evaluate(() => {
    window.__frame = document.querySelector("valor-video");
    window.__video = window.__frame.querySelector("video");
    window.__frame.remove();
    window.__calls = [];
    document.dispatchEvent(new CustomEvent("valor:overlay:open", { detail: { overlay: "cart-drawer" } }));
  });
  assert.deepEqual(await page.evaluate(() => window.__calls), []);
});

test("each frame gets the playback mode and a translated toggle only for manual hosted video", () => {
  const { model, markup, sampleImage } = require("./section-render.cjs");
  const names = JSON.parse(fs.readFileSync(path.join(root, "locales/en.default.json"))).video;
  for (const manual of [true, false]) {
    for (const cover of [null, sampleImage(0)]) {
      for (const hosted of [
        [true, true],
        [true, false],
        [false, true],
        [false, false],
      ]) {
        const s = model("video");
        s.settings.show_play_button = manual;
        for (const [i, prefix] of ["", "mobile_"].entries()) {
          s.settings[prefix + "video"] = hosted[i] ? { id: i + 1 } : null;
          s.settings[prefix + "video_url"] = hosted[i] ? "" : "clip.mp4";
          s.settings[prefix + "cover_image"] = cover;
        }
        const frames = markup("video", s).match(/<valor-video\s[\s\S]*?<\/valor-video>/g) || [];
        assert.equal(frames.length, 2);
        for (const [i, frame] of frames.entries()) {
          assert.ok(frame.includes("valor-video__frame--" + (i ? "mobile" : "desktop")));
          assert.ok(frame.includes(`data-show-play-button="${manual}"`));
          const buttons = frame.match(/<button\s[^>]*data-video-toggle[^>]*>/g) || [];
          assert.equal(buttons.length, manual && hosted[i] ? 1 : 0);
          if (!buttons.length) continue;
          for (const [attr, value] of Object.entries({
            "data-label-play": names.play,
            "data-label-pause": names.pause,
            "aria-label": names.play,
          }))
            assert.ok(buttons[0].includes(`${attr}="${value}"`), attr);
        }
      }
    }
  }
  for (const attr of ["data-label-play", "aria-label", "data-label-pause"]) {
    const key = attr.endsWith("pause") ? "pause" : "play";
    assert.ok(section.includes(`${attr}="{{ 'video.${key}' | t }}"`));
  }
});

test("a pending native play interrupted by a layer never retries muted", async (t) => {
  const page = await open(t, { kind: "hosted" });
  await page.evaluate(() => {
    const video = document.querySelector("video");
    let rejectPlay;
    video.play = () => {
      window.__calls.push("play");
      video.__playing = true;
      return new Promise((_, reject) => (rejectPlay = reject));
    };
    video.pause = () => {
      window.__calls.push("pause");
      video.__playing = false;
      rejectPlay(new DOMException("Interrupted", "AbortError"));
    };
    document.querySelector("[data-video-play]").click();
    document.dispatchEvent(new CustomEvent("valor:overlay:open"));
  });
  const state = await look(page);
  assert.deepEqual([state.calls, state.playing, state.button], [["play", "pause"], false, "Play video"]);
});

test("a hosted video that ends naturally offers Play and can be replayed", async (t) => {
  const page = await open(t, { kind: "hosted", realMedia: true });
  const waitForEnd = async () => {
    await page.waitForFunction(() => document.querySelector("video").ended, null, { timeout: 5000 });
    // The ended flag can precede the event that changes the button.
    await page.waitForFunction(
      () => document.querySelector("[data-video-toggle]").getAttribute("aria-label") === "Play video",
      null,
      { timeout: 1000 },
    );
  };
  await page.locator("video").evaluate((el) => (el.src = "/clip.mp4"));
  await page.click("[data-video-play]");
  await waitForEnd();
  const state = await look(page);
  assert.deepEqual([state.button, state.marked], ["Play video", null]);
  assert.equal(await page.locator(".valor-video__play-icon--play").isVisible(), true);
  assert.equal(await page.locator(".valor-video__play-icon--pause").isVisible(), false);
  await page.locator("video").evaluate((el) =>
    el.addEventListener(
      "playing",
      () => {
        window.replayed = {
          active: !el.paused && !el.ended && el.currentTime < el.duration,
          pauseIcon: getComputedStyle(document.querySelector(".valor-video__play-icon--pause")).display !== "none",
          label: document.querySelector("[data-video-toggle]").getAttribute("aria-label"),
        };
      },
      { once: true },
    ),
  );
  await page.getByRole("button", { name: "Play video", exact: true }).click();
  await page
    .waitForFunction(() => !!window.replayed, null, { timeout: 5000 })
    .catch(async (error) => {
      const state = await page
        .locator("video")
        .evaluate((el) => ({ paused: el.paused, ended: el.ended, time: el.currentTime, error: el.error?.code }));
      throw new Error("No replay event: " + JSON.stringify(state), { cause: error });
    });
  assert.deepEqual(await page.evaluate(() => window.replayed), { active: true, pauseIcon: true, label: "Pause video" });
  await waitForEnd();
  assert.deepEqual(await page.locator("video").evaluate((el) => [el.error?.code || 0, el.videoWidth > 0]), [0, true]);
  assert.equal((await look(page)).button, "Play video");
});

for (const action of [
  "finish",
  "open a layer",
  "mouse",
  "touch",
  "keyboard",
  "restart",
  "remove the section",
  "emptied",
  "error",
]) {
  test(`a held replay seek offers Pause immediately and can finish or be cancelled: ${action}`, async (t) => {
    const page = await open(t, { kind: "hosted", cover: false, touch: action === "touch" });
    await page.locator("video").evaluate((video) => {
      let ended = true;
      let seeking = false;
      Object.defineProperties(video, {
        ended: { get: () => ended },
        seeking: { get: () => seeking },
        currentTime: {
          set(value) {
            if (value !== 0) throw new Error("Expected a seek to the beginning");
            seeking = true;
            ended = false;
          },
        },
      });
      video.play = async () => {
        window.__calls.push(seeking ? "play during seek" : "play");
        if (seeking) throw new DOMException("Seek interrupted play", "AbortError");
        video.__playing = true;
        video.dispatchEvent(new Event("playing"));
      };
      window.finishSeek = () => {
        seeking = false;
        video.dispatchEvent(new Event("seeked"));
      };
    });
    const toggle = page.locator("[data-video-toggle]");
    const press = () =>
      action === "touch" ? toggle.tap() : action === "keyboard" ? toggle.press("Enter") : toggle.click();
    async function check(pause) {
      const state = await look(page);
      assert.deepEqual([state.marked, state.button], pause ? ["true", "Pause video"] : [null, "Play video"]);
      assert.equal(await buttonShown(page), true);
      assert.equal(await toggle.locator(".valor-video__play-icon--pause").isVisible(), pause);
      assert.equal(await toggle.locator(".valor-video__play-icon--play").isVisible(), !pause);
    }
    await press();
    assert.equal(await page.locator("video").evaluate((video) => video.seeking), true);
    await check(true);
    // A queued pause from the previous end cannot change the pending action.
    await page.locator("video").dispatchEvent("pause");
    await check(true);
    if (action === "open a layer") await layerOpens(page);
    if (["emptied", "error"].includes(action)) await page.locator("video").dispatchEvent(action);
    if (["mouse", "touch", "keyboard", "restart"].includes(action)) await press();
    if (action === "remove the section") await page.locator("valor-video").evaluate((host) => host.remove());
    else if (action !== "finish") await check(false);
    if (action === "restart") {
      await press();
      await check(true);
    }
    const attempts = () => page.evaluate(() => window.__calls.filter((call) => call !== "pause"));
    assert.deepEqual(await attempts(), []);
    await page.evaluate(() => window.finishSeek());
    const starts = action === "finish" || action === "restart";
    assert.deepEqual(await attempts(), starts ? ["play"] : []);
    if (action !== "remove the section") {
      assert.equal((await look(page)).playing, starts);
      await check(starts);
    }
  });
}

test("a touch-only viewer can see and tap pause after starting from the cover", async (t) => {
  const page = await open(t, { kind: "hosted", touch: true });
  assert.equal(await page.evaluate(() => matchMedia("(hover: none)").matches), true);
  await page.tap("[data-video-play]");
  await page.locator("[data-video-toggle]").evaluate((el) => {
    el.blur();
    el.style.transition = "none";
  });
  assert.equal(await buttonShown(page), true);
  await page.tap("[data-video-toggle]");
  assert.equal((await look(page)).playing, false);
});

test("a native permission rejection retries muted once and a second refusal leaves Play available", async (t) => {
  const page = await open(t, { kind: "hosted" });
  await page.evaluate(() => {
    const video = document.querySelector("video");
    video.play = () => {
      window.__calls.push(video.muted ? "muted" : "sound");
      return Promise.reject(new DOMException("Blocked", "NotAllowedError"));
    };
    document.querySelector("[data-video-play]").click();
  });
  const state = await look(page);
  assert.deepEqual([state.calls, state.button, state.marked], [["sound", "muted"], "Play video", null]);
});

test("a layer cancels the browser's pending native play before the video is ready", { timeout: 12000 }, async (t) => {
  const page = await open(t, { kind: "hosted", realMedia: true });
  const calls = await page.locator("video").evaluate(async (video) => {
    const attempts = [];
    const play = video.play.bind(video);
    video.play = () => {
      const request = play();
      attempts.push(
        request.then(
          () => "played",
          (e) => e.name,
        ),
      );
      return request;
    };
    video.src = "/clip.mp4";
    document.querySelector("[data-video-play]").click();
    document.dispatchEvent(new CustomEvent("valor:overlay:open"));
    await Promise.all(attempts);
    return Promise.all(attempts);
  });
  const state = await look(page);
  assert.deepEqual([calls, state.playing, state.button], [["AbortError"], false, "Play video"]);
});

test("native pause, play and ended events update the visible icon and accessible action", async (t) => {
  const page = await open(t, { kind: "hosted" });
  await page.click("[data-video-play]");
  for (const [event, active] of [
    ["pause", false],
    ["play", true],
    ["ended", false],
  ]) {
    await page.locator("video").evaluate(
      (video, [event, active]) => {
        video.__playing = active;
        video.dispatchEvent(new Event(event));
      },
      [event, active],
    );
    assert.equal((await look(page)).button, active ? "Pause video" : "Play video");
    assert.equal(await page.locator(".valor-video__play-icon--play").isVisible(), !active);
    assert.equal(await page.locator(".valor-video__play-icon--pause").isVisible(), active);
  }
});

for (const input of ["mouse", "touch", "keyboard"]) {
  test(
    "a playing clip keeps its position and sound when copy changes rows by " + input,
    { timeout: 15000 },
    async (t) => {
      const { model, markup, screen, sampleImage } = require("./section-render.cjs");
      const page = await browser.newPage({ hasTouch: input === "touch", reducedMotion: "reduce" });
      t.after(() => page.close());
      page.setDefaultTimeout(4500);
      const base = await clipPage(t);
      const s = model("video");
      Object.assign(s.settings, {
        video: { src: base + "clip.mp4" },
        cover_image: sampleImage(0),
        desktop_content_position: "top-left",
      });
      s.blocks[0].settings.heading = "Winter layers";
      s.blocks = [s.blocks[0], s.blocks[2]];
      await screen(page, 1440, markup("video", s));
      await page.addScriptTag({ content: script });
      const press = (q) =>
        input === "touch" ? page.tap(q) : input === "keyboard" ? page.press(q, "Enter") : page.click(q);
      await page.locator("video").evaluate((el) => {
        el.playbackRate = 0.25;
        el.volume = 0.7;
        window.player = el;
        el.addEventListener(
          "playing",
          () => {
            window.started = true;
          },
          { once: true },
        );
      });
      await press("[data-video-play]");
      await page.waitForFunction(() => window.started && window.player.currentTime > 0);
      await page.evaluate(() => {
        window.interruptions = [];
        for (const type of ["pause", "play", "emptied", "seeking", "volumechange"])
          window.player.addEventListener(type, () => window.interruptions.push(type));
      });
      let previous = 0;
      for (const width of [1440, 390, 1440]) {
        await page.setViewportSize({ width, height: 900 });
        const state = await page.evaluate(async () => {
          await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
          const el = document.querySelector("video");
          const below =
            document.querySelector(".valor-video__content").getBoundingClientRect().top >=
            el.getBoundingClientRect().bottom;
          return {
            below,
            time: el.currentTime,
            stable: el === window.player && !el.paused && !el.muted && Math.abs(el.volume - 0.7) < 0.01,
            interruptions: window.interruptions,
          };
        });
        assert.equal(state.below, width === 390, JSON.stringify(state));
        assert.ok(state.stable && state.time >= previous, JSON.stringify(state));
        assert.deepEqual(state.interruptions, []);
        previous = state.time;
      }
      await press("[data-video-toggle]");
      assert.equal(await page.locator("video").evaluate((el) => el.paused), true);
      await press('a[href="#shop"]');
      assert.equal(await page.evaluate(() => location.hash), "#shop");
    },
  );
}

test("a replay that resets immediately also offers Pause before the play promise settles", async (t) => {
  const page = await open(t, { kind: "hosted", cover: false });
  const button = page.locator("[data-video-toggle]");
  await page.locator("video").evaluate((video) => {
    let ended = true;
    Object.defineProperties(video, {
      ended: { get: () => ended },
      currentTime: {
        set(time) {
          if (time !== 0) throw new Error("Expected a replay from zero");
          ended = false;
        },
      },
    });
    video.play = () => new Promise((resolve) => (window.completePlay = resolve));
    const label = document.querySelector("[data-video-toggle]").dataset;
    label.labelPause = "Pause clip";
    label.labelPlay = "Play clip";
  });
  await button.click();
  assert.equal(await button.getAttribute("aria-label"), "Pause clip");
  assert.ok(await button.locator(".valor-video__play-icon--pause").isVisible());
  await button.click();
  assert.equal(await button.getAttribute("aria-label"), "Play clip");
  await page.evaluate(() => window.completePlay());
  assert.equal((await look(page)).marked, null);
  assert.ok(await button.locator(".valor-video__play-icon--play").isVisible());
});

for (const kind of ["youtube", "vimeo", "direct", "hosted"]) {
  test("starting playback keeps copy and page in place with and without a cover: " + kind, async (t) => {
    const { model, markup, screen, sampleImage } = require("./section-render.cjs");
    const page = await browser.newPage({ reducedMotion: "reduce" });
    page.setDefaultTimeout(4500);
    const errors = [];
    page.on("pageerror", (e) => errors.push(e.message));
    t.after(async () => {
      await page.close();
      assert.deepEqual(errors, []);
    });
    const native = kind === "direct" || kind === "hosted";
    const base = native ? await clipPage(t) : "about:blank";
    if (native) {
      await page.route(base, (route) => route.fulfill({ contentType: "text/html", body: "" }));
    } else {
      await page.route(/youtube\.com|vimeo\.com/, (route) =>
        route.fulfill({
          contentType: "text/html",
          body: '<button style="position:fixed;inset:0" onclick="this.textContent=\'Pause\'">Play</button>',
        }),
      );
    }
    const sources = { youtube: "https://youtu.be/abcd", vimeo: "https://vimeo.com/1234", direct: base + "clip.mp4" };
    const s = model("video");
    Object.assign(s.settings, {
      heading: "",
      width: "large",
      video: kind === "hosted" ? { src: base + "clip.mp4" } : "",
      video_url: sources[kind] || "",
    });
    s.blocks = [s.blocks[0]];
    Object.assign(s.blocks[0].settings, { heading: "Winter essentials", heading_px: 20, heading_px_mobile: 20 });

    const positions = () =>
      page.evaluate(async () => {
        await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
        const rect = (q) => document.querySelector(q).getBoundingClientRect();
        const frame = rect("valor-video");
        const copy = rect(".valor-video__content-heading");
        return {
          top: copy.top - frame.top,
          left: copy.left - frame.left,
          below: copy.top >= frame.bottom,
          following: rect("#after").top,
        };
      });

    for (const width of [390, 1280]) {
      for (const place of ["top-left", "middle-left", "bottom-left"]) {
        for (const cover of [true, false]) {
          s.settings.desktop_content_position = place;
          s.settings.cover_image = cover ? sampleImage(0) : "";
          await page.goto(base);
          await screen(page, width, markup("video", s) + '<div id="after">After</div>');
          await page.addScriptTag({ content: script });
          const before = await positions();
          if (cover) await page.locator("[data-video-play]").click();
          else if (kind === "hosted") await page.locator("[data-video-toggle]").click();
          else if (kind === "direct") await page.locator("video").click();
          else {
            const button = page.frameLocator("iframe").getByRole("button");
            await button.click();
            assert.equal(await button.textContent(), "Pause");
          }
          if (native) await page.waitForFunction(() => document.querySelector("video").currentTime > 0);
          else if (cover) assert.match(await page.locator("iframe").getAttribute("src"), /autoplay=1/);

          const after = await positions();
          assert.deepEqual(after, before, JSON.stringify({ width, place, cover }));
          if (width === 390 && place === "top-left") assert.equal(before.below, kind !== "hosted");
          if (width === 1280) assert.equal(before.below, false);
        }
      }
    }
  });
}
