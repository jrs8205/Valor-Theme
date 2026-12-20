const { test, before, after } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const playwright = require("playwright");

// VALOR_BROWSER=webkit|firefox runs the same tests on another engine.
const engine = playwright[process.env.VALOR_BROWSER || "chromium"];

// Video, external video and 3D models in the product gallery
// (snippets/product-media.liquid, assets/product-media-gallery.js) with the
// real script and stylesheet. The markup mirrors what the snippets render.
// A video or a model shows its preview image and a control; activating it
// puts the player from its <template> on the stage. Only one is live at a
// time, and leaving it stops it.
const root = path.resolve(__dirname, "..");
const css = ["critical.css", "product-media-gallery.css"]
  .map((f) => fs.readFileSync(path.join(root, "assets", f), "utf8"))
  .join("\n");
const script = fs.readFileSync(path.join(root, "assets", "product-media-gallery.js"), "utf8");

let browser;
before(async () => {
  browser = await engine.launch({ headless: true });
});
after(async () => {
  await Promise.race([browser?.close(), new Promise((resolve) => setTimeout(resolve, 5000).unref())]);
});

const image = `data:image/svg+xml,${encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="800" height="1000"><rect width="800" height="1000" fill="#ccc"/></svg>')}`;

const PLAYER = {
  video: '<video controls playsinline preload="metadata" aria-label="Clip"></video>',
  external_video: '<iframe src="about:blank" title="Clip" allow="autoplay"></iframe>',
  model: '<model-viewer src="chair.glb" alt="Chair"></model-viewer>',
};
const ACTIVATE_LABEL = { video: "Play video", external_video: "Play video", model: "Load 3D model" };

function rich(type) {
  return `<button type="button" class="valor-product-media__poster" data-media-activate aria-label="${ACTIVATE_LABEL[type]}">
      <img src="${image}" width="800" height="1000" alt="">
      <span class="valor-product-media__control" aria-hidden="true"><svg viewBox="0 0 61 61"></svg></span>
    </button>
    <div class="valor-product-media__stage" data-media-stage hidden></div>
    <template data-media-template>${PLAYER[type]}</template>`;
}

// The rule for text that only a screen reader gets, which every page has
// from the header section (sections/header.liquid). The progress line's
// legend relies on it.
const HIDDEN_TEXT =
  ".visually-hidden { position: absolute !important; overflow: hidden; width: 1px; height: 1px; margin: -1px; padding: 0; border: 0; clip: rect(0 0 0 0); word-wrap: normal !important; }";

// The class the arrows carry when "Show navigation arrows" is turned off.
const NAV_OFF = "valor-product-media__nav--if-needed";

// items: [{ type, alt }] — type is image | video | external_video | model.
// arrows, thumbnails, lightbox: the three gallery settings, each rendered the
// way the snippet renders it. The arrows are in the markup either way; turned
// off they carry NAV_OFF. indicator: "counter" or "progress", what a phone
// shows. aspect: the gallery's media ratio setting.
function markup({
  items,
  layout = "single",
  lightbox = true,
  colorGrouping = false,
  colors = [],
  arrows = true,
  thumbnails = true,
  indicator = "counter",
  aspect = "portrait",
  below = "",
}) {
  const main = items
    .map((item, i) => {
      const state = `${i === 0 ? " is-active" : ""}`;
      const common = `data-media-id="${100 + i}" data-test-index="${i}" data-media-type="${item.type}" data-media-alt="${item.alt || ""}"${i === 0 ? "" : " hidden"}`;
      if (item.type === "image") {
        return `<button type="button" class="valor-product-media__main-item${state}" ${common} data-media-src="${image}" data-media-srcset="${image} 800w" aria-label="Open image ${i + 1}"><img src="${image}" width="800" height="1000" alt="${item.alt || ""}"></button>`;
      }
      return `<div class="valor-product-media__main-item valor-product-media__main-item--rich${state}" data-media-rich ${common}>${rich(item.type)}</div>`;
    })
    .join("");
  const grid =
    layout === "stacked"
      ? `<div class="valor-product-media__desktop-grid">${items
          .map((item, i) => {
            const common = `data-gallery-grid-item data-media-id="${100 + i}" data-test-index="${i}" data-media-type="${item.type}"`;
            if (item.type === "image") {
              return `<button type="button" class="valor-product-media__desktop-grid-item" ${common} aria-label="Open image ${i + 1}"><img src="${image}" width="800" height="1000" alt=""></button>`;
            }
            return `<div class="valor-product-media__desktop-grid-item valor-product-media__desktop-grid-item--rich" data-media-rich ${common}>${rich(item.type)}</div>`;
          })
          .join("")}</div>`
      : "";
  const thumbs = items
    .map((item, i) => {
      const badge =
        item.type === "image"
          ? ""
          : '<span class="valor-product-media__thumb-badge" aria-hidden="true"><svg viewBox="0 0 26 26"></svg></span>';
      return `<button type="button" class="valor-product-media__thumb${i === 0 ? " is-active" : ""}" data-thumb-for="${100 + i}" data-media-type="${item.type}" aria-label="Show media ${i + 1}"><img src="${image}" width="80" height="100" alt="">${badge}</button>`;
    })
    .join("");
  const models = items.map((item, i) => ({ item, i })).filter(({ item }) => item.type === "model");
  const xr = models.length
    ? `<button type="button" class="valor-product-media__xr" data-shopify-xr data-shopify-model3d-id="${100 + models[0].i}" data-default-model-id="${100 + models[0].i}" data-shopify-title="Chair" data-shopify-xr-hidden>View in your space</button>
       <script type="application/json" data-media-models>${JSON.stringify(models.map(({ i }) => ({ id: 100 + i, media_type: "model" })))}</script>`
    : "";
  const picker = colors.length
    ? `<fieldset>${colors.map((c, i) => `<label><input type="radio" name="color" value="${c}" data-option-color${i === 0 ? " checked" : ""}>${c}</label>`).join("")}</fieldset>`
    : "";
  const navOff = arrows ? "" : ` ${NAV_OFF}`;
  const nav =
    items.length > 1
      ? `<button type="button" class="valor-product-media__nav valor-product-media__nav--prev${navOff}" data-gallery-prev aria-label="Previous"></button>
          <button type="button" class="valor-product-media__nav valor-product-media__nav--next${navOff}" data-gallery-next aria-label="Next"></button>`
      : "";
  const settingClasses = ` valor-product-media--mobile-indicator-${indicator}${lightbox ? "" : " valor-product-media--no-lightbox"}${thumbnails ? "" : " valor-product-media--no-thumbnails"}`;
  const progress =
    items.length > 1
      ? `<fieldset class="valor-product-media__progress" data-gallery-progress style="--gallery-progress-width: ${100 / items.length}%; --gallery-progress-left: 0%;"><legend class="visually-hidden">Product media slides</legend><span class="valor-product-media__progress-indicator" aria-hidden="true"></span>${items
          .map(
            (item, i) =>
              `<button type="button" class="valor-product-media__progress-button" data-gallery-progress-button data-media-id="${100 + i}" data-test-index="${i}" aria-current="${i === 0}" aria-label="Go to slide ${i + 1}"></button>`,
          )
          .join("")}</fieldset>`
      : "";
  return `<!doctype html><html><head><meta charset="utf-8"><style>${css} body { margin: 0; } ${HIDDEN_TEXT}</style></head><body>
    <script>
      window.__calls = []; window.__lightbox = []; window.__features = []; window.__modelUi = 0; window.__modelCalls = [];
      HTMLMediaElement.prototype.play = function () { window.__calls.push("play"); this.__playing = true; return Promise.resolve(); };
      HTMLMediaElement.prototype.pause = function () { window.__calls.push("pause"); this.__playing = false; };
      window.Shopify = {
        loadFeatures(list) { list.forEach((f) => { window.__features.push(f.name); if (f.onLoad) f.onLoad(); }); },
        // Like Shopify's ModelViewerUI 1.0 (read from the library itself):
        // - the constructor moves the viewer into a container of its own, and
        //   a moved element loses keyboard focus;
        // - a new instance is paused: only play() makes the model live, and
        //   play() puts the focus on the viewer;
        // - pause() takes the viewer out of the tab order and blurs it;
        // - an instance is kept for its viewer for good, with listeners on
        //   the document; nothing takes one down again.
        ModelViewerUI: class {
          constructor(viewer) {
            if (viewer.__controls) return viewer.__controls;
            viewer.__controls = this;
            this.viewer = viewer;
            window.__modelUi += 1;
            const box = document.createElement("div");
            box.className = "shopify-model-viewer-ui";
            viewer.parentNode.insertBefore(box, viewer);
            box.appendChild(viewer);
          }
          play() {
            window.__modelCalls.push("play");
            this.viewer.focus();
            this.viewer.removeAttribute("tabindex");
          }
          pause() {
            window.__modelCalls.push("pause");
            this.viewer.setAttribute("tabindex", "-1");
            this.viewer.blur();
          }
        },
      };
      // Google's <model-viewer> takes the keyboard through an element inside
      // it, whatever tabindex its host has; an unknown tag would not.
      customElements.define("model-viewer", class extends HTMLElement {
        constructor() {
          super();
          this.attachShadow({ mode: "open", delegatesFocus: true }).innerHTML =
            '<div tabindex="0" style="width: 100%; height: 100%"></div>';
        }
      });
      window.ShopifyXR = { addModels(m) { window.__xrModels = m; }, setupXRElements() { window.__xrSetup = true; } };
      document.addEventListener("valor:lightbox:open", (e) => window.__lightbox.push(e.detail));
    </script>
    <div class="valor-mp" style="width: 640px">
      ${picker}
      <valor-product-media class="valor-product-media valor-product-media--${aspect} valor-product-media--fit-cover valor-product-media--desktop-layout-${layout}${settingClasses}" data-lightbox-enabled="${lightbox}" data-desktop-layout="${layout}"${colorGrouping ? ' data-color-grouping="true"' : ""}>
        <div class="valor-product-media__carousel">
          <div class="valor-product-media__main">${main}${nav}</div>
          ${items.length > 1 ? '<div class="valor-product-media__counter" data-gallery-counter></div>' : ""}
        </div>
        ${xr}
        ${grid}
        ${progress}
        ${thumbnails ? `<div class="valor-product-media__thumbs-wrap"><div class="valor-product-media__thumbs" data-thumbs-track>${thumbs}</div></div>` : ""}
      </valor-product-media>
    </div>
    ${below}
    <script>${script}</script>
  </body></html>`;
}

async function open(t, options, { width = 1200 } = {}) {
  const page = await browser.newPage({ viewport: { width, height: 900 } });
  const errors = [];
  page.on("pageerror", (error) => errors.push(error.message));
  t.after(async () => {
    await page.close();
    assert.deepEqual(errors, [], "no script errors");
  });
  await page.setContent(markup(options));
  return page;
}

const state = (page) =>
  page.evaluate(() => {
    const items = [...document.querySelectorAll(".valor-product-media__main-item")];
    return {
      active: items.findIndex((el) => el.classList.contains("is-active")),
      live: [...document.querySelectorAll("[data-media-live]")].map(
        (el) => `${el.closest(".valor-product-media__desktop-grid") ? "grid" : "main"}:${el.dataset.testIndex}`,
      ),
      calls: window.__calls.slice(),
      lightbox: window.__lightbox.length,
      playing: [...document.querySelectorAll("video")].filter((v) => v.__playing).length,
      iframes: document.querySelectorAll("valor-product-media iframe").length,
      modelViewers: document.querySelectorAll("valor-product-media model-viewer").length,
    };
  });
const mainItem = (index) => `.valor-product-media__main .valor-product-media__main-item[data-test-index="${index}"]`;
const poster = (index) => `${mainItem(index)} [data-media-activate]`;
const thumb = (index) => `.valor-product-media__thumb[data-thumb-for="${100 + index}"]`;

// A touch gesture the way the gallery reads it: touchstart and touchend with
// the finger's position, dispatched on the element under the finger.
async function swipe(page, selector, dx) {
  await page.evaluate(
    ({ selector, dx }) => {
      const target = document.querySelector(selector);
      const fire = (type, x, list) => {
        const event = new Event(type, { bubbles: true });
        Object.defineProperty(event, list, { value: [{ clientX: x, clientY: 300 }] });
        Object.defineProperty(event, list === "touches" ? "changedTouches" : "touches", { value: [] });
        target.dispatchEvent(event);
      };
      fire("touchstart", 300, "touches");
      fire("touchend", 300 + dx, "changedTouches");
    },
    { selector, dx },
  );
}

const MIXED = [{ type: "image" }, { type: "video" }, { type: "image" }, { type: "external_video" }, { type: "model" }];

test("nothing is live on load, on a phone or on a computer", async (t) => {
  for (const width of [390, 1200]) {
    const page = await open(t, { items: [{ type: "video" }, { type: "image" }] }, { width });
    const s = await state(page);
    assert.deepEqual(s.live, [], `width ${width}`);
    assert.deepEqual(s.calls, [], `width ${width}`);
    assert.equal(s.active, 0);
  }
});

test("activating a hosted video puts the player on the stage, plays it and hides the preview", async (t) => {
  const page = await open(t, { items: MIXED }, { width: 390 });
  await page.click(thumb(1));
  assert.deepEqual((await state(page)).live, [], "on a phone moving to the video does not start it");
  await page.click(poster(1));
  const s = await state(page);
  assert.deepEqual(s.live, ["main:1"]);
  assert.deepEqual(s.calls, ["play"]);
  assert.equal(await page.locator(poster(1)).isHidden(), true);
  assert.equal(await page.locator(`${mainItem(1)} [data-media-stage] video[controls]`).count(), 1);
  assert.equal(
    await page.evaluate(() => document.activeElement && document.activeElement.tagName),
    "VIDEO",
    "focus moves from the hidden control to the player",
  );
  assert.equal(s.lightbox, 0, "a video never opens the image viewer");
});

for (const [name, leave] of [
  ["the next arrow", (page) => page.click("[data-gallery-next]")],
  ["a thumbnail", (page) => page.click(thumb(0))],
  ["a swipe on another gesture surface", (page) => swipe(page, ".valor-product-media__nav--prev", -120)],
  [
    "a variant change",
    (page) =>
      page.evaluate(() =>
        document
          .querySelector("valor-product-media")
          .dispatchEvent(new CustomEvent("valor:gallery:set-media", { detail: { mediaId: "100" } })),
      ),
  ],
]) {
  test(`leaving a playing hosted video by ${name} pauses it`, async (t) => {
    const page = await open(t, { items: MIXED }, { width: 390 });
    await page.click(thumb(1));
    await page.click(poster(1));
    await leave(page);
    const s = await state(page);
    assert.notEqual(s.active, 1, "another item is active");
    assert.equal(s.calls.at(-1), "pause");
    assert.equal(s.playing, 0, "no video keeps playing");
  });

  test(`leaving an external video by ${name} removes its player and brings the preview back`, async (t) => {
    const page = await open(t, { items: MIXED }, { width: 390 });
    await page.click(thumb(3));
    await page.click(poster(3));
    assert.equal((await state(page)).iframes, 1);
    await leave(page);
    const s = await state(page);
    assert.notEqual(s.active, 3);
    assert.equal(s.iframes, 0, "the iframe is gone, so no sound continues");
    assert.deepEqual(s.live, []);
    assert.equal(
      await page.locator(poster(3)).evaluate((el) => el.hidden),
      false,
      "the preview is back for the next visit",
    );
  });
}

for (const [type, index] of [
  ["hosted video", 1],
  ["external video", 3],
]) {
  test(`a ${type} shows its preview again after leaving it and can be started again`, async (t) => {
    const page = await open(t, { items: MIXED }, { width: 390 });
    const stage = page.locator(`${mainItem(index)} [data-media-stage]`);
    await page.click(thumb(index));
    await page.click(poster(index));
    assert.deepEqual((await state(page)).live, [`main:${index}`]);
    await page.click(thumb(0));
    await page.click(thumb(index));
    assert.deepEqual((await state(page)).live, [], "back on it, nothing is live");
    assert.equal(await stage.evaluate((el) => el.childElementCount), 0, "its player was taken away");
    assert.equal(await page.locator(poster(index)).isVisible(), true);
    await page.click(poster(index));
    assert.deepEqual((await state(page)).live, [`main:${index}`]);
    assert.equal(await stage.evaluate((el) => el.childElementCount), 1);
  });
}

test("a 3D model keeps its one viewer and its one set of controls however often the shopper leaves and returns", async (t) => {
  const page = await open(t, { items: MIXED }, { width: 390 });
  const stage = page.locator(`${mainItem(4)} [data-media-stage]`);
  await page.click(thumb(4));
  await page.click(poster(4));
  assert.ok((await page.evaluate(() => window.__features)).includes("model-viewer-ui"));
  assert.equal(await page.evaluate(() => window.__modelUi), 1);
  assert.deepEqual(
    await page.evaluate(() => window.__modelCalls),
    ["play"],
    "new controls start paused: the shopper already pressed the control, so the model is set going",
  );

  for (let trip = 1; trip <= 5; trip += 1) {
    await page.click(thumb(0));
    let s = await state(page);
    assert.deepEqual(s.live, [], `trip ${trip}: away, nothing is live`);
    assert.equal(await stage.isVisible(), false, `trip ${trip}: the viewer is out of sight`);
    assert.equal(await page.locator(poster(4)).evaluate((el) => el.hidden), false);
    assert.equal(s.modelViewers, 1, `trip ${trip}: and kept, not thrown away`);
    await page.click(thumb(4));
    assert.equal(await page.locator(poster(4)).isVisible(), true, `trip ${trip}: back on it, the preview shows`);
    await page.click(poster(4));
    s = await state(page);
    assert.deepEqual(s.live, ["main:4"]);
    assert.equal(await stage.isVisible(), true);
    assert.equal(s.modelViewers, 1, `trip ${trip}: the same viewer again`);
  }
  assert.equal(await page.evaluate(() => window.__modelUi), 1, "one set of controls was ever built");
  assert.deepEqual(
    await page.evaluate(() => window.__modelCalls),
    ["play", ...Array.from({ length: 5 }, () => ["pause", "play"]).flat()],
    "leaving pauses it, returning plays it",
  );
});

test("a 3D model opened with the keyboard has the focus once its controls are in place", async (t) => {
  const page = await open(t, { items: [{ type: "model" }, { type: "image" }] }, { width: 390 });
  await page.locator(poster(0)).focus();
  await page.keyboard.press("Enter");
  assert.equal(await page.evaluate(() => window.__modelUi), 1, "the controls were built, which moves the viewer");
  assert.equal(
    await page.evaluate(() => document.activeElement.tagName),
    "MODEL-VIEWER",
    "the keyboard is still on the viewer the shopper opened",
  );
  // Round trip by keyboard: away, back, open again.
  await page.click(thumb(1));
  await page.click(thumb(0));
  await page.locator(poster(0)).focus();
  await page.keyboard.press("Enter");
  assert.equal(await page.evaluate(() => document.activeElement.tagName), "MODEL-VIEWER");
});

test("controls that arrive after the shopper has moved on do not take the focus and start paused", async (t) => {
  const page = await open(t, { items: [{ type: "model" }, { type: "image" }] }, { width: 390 });
  // The viewer controls load a moment after the model is opened.
  await page.evaluate(() => {
    const load = window.Shopify.loadFeatures;
    window.Shopify.loadFeatures = (list) => {
      if (list[0].name !== "model-viewer-ui") return load(list);
      window.__features.push("model-viewer-ui");
      window.__finishLoading = () => list[0].onLoad();
    };
  });
  await page.click(poster(0));
  await page.click(thumb(1));
  assert.equal((await state(page)).active, 1);
  const before = await page.evaluate(() => document.activeElement.tagName);
  await page.evaluate(() => window.__finishLoading());
  assert.equal(await page.evaluate(() => window.__modelUi), 1);
  assert.equal(await page.evaluate(() => document.activeElement.tagName), before, "focus stays where the shopper is");
  assert.deepEqual(
    await page.evaluate(() => window.__modelCalls),
    ["pause"],
    "the viewer nobody is looking at is paused",
  );
});

test("a gallery that starts with a video renders it active and never opens the image viewer from it", async (t) => {
  const page = await open(t, { items: [{ type: "video" }, { type: "image" }] }, { width: 390 });
  assert.equal((await state(page)).active, 0);
  await page.click(poster(0));
  assert.equal((await state(page)).lightbox, 0);
});

test("a gallery with no image at all never opens the image viewer", async (t) => {
  const page = await open(t, { items: [{ type: "model" }, { type: "external_video" }] }, { width: 390 });
  await page.click(poster(0));
  await page.click(thumb(1));
  await page.click(poster(1));
  await page.evaluate(() => document.querySelector("valor-product-media").openLightbox("100"));
  assert.equal((await state(page)).lightbox, 0);
});

test("the image viewer lists the images only, in order", async (t) => {
  const page = await open(t, { items: MIXED }, { width: 390 });
  await page.click(thumb(2));
  await page.click(mainItem(2));
  const detail = await page.evaluate(() => window.__lightbox[0]);
  assert.equal(detail.images.length, 2, "two of the five media are images");
  assert.equal(detail.index, 1, "the third media is the second image");
});

test("with colour grouping the image viewer lists the selected colour's images only", async (t) => {
  const page = await open(
    t,
    {
      items: [
        { type: "image", alt: "Black front" },
        { type: "video", alt: "Black clip" },
        { type: "image", alt: "Black back" },
        { type: "image", alt: "Red front" },
        { type: "model", alt: "Red model" },
      ],
      colorGrouping: true,
      colors: ["Black", "Red"],
    },
    { width: 390 },
  );
  await page.waitForFunction(
    () => document.querySelectorAll(".valor-product-media__main-item.is-color-hidden").length === 2,
  );
  await page.click(mainItem(0));
  assert.equal((await page.evaluate(() => window.__lightbox[0])).images.length, 2, "Black has two images and a video");
  await page.check('input[value="Red"]');
  await page.waitForFunction(
    () => document.querySelector(".valor-product-media__main-item.is-active").dataset.testIndex === "3",
  );
  await page.click(mainItem(3));
  const detail = await page.evaluate(() => window.__lightbox[1]);
  assert.equal(detail.images.length, 1);
  assert.equal(detail.index, 0);
});

test("a swipe that starts inside a live player does not change the media; one on an image does", async (t) => {
  const page = await open(t, { items: MIXED }, { width: 390 });
  await page.click(thumb(4));
  await page.click(poster(4));
  await swipe(page, `${mainItem(4)} [data-media-stage]`, -120);
  assert.equal((await state(page)).active, 4, "rotating the model is not a swipe");
  await page.click(thumb(0));
  await swipe(page, mainItem(0), -120);
  assert.equal((await state(page)).active, 1);
});

test("a swipe on a preview that is not live yet still changes the media", async (t) => {
  const page = await open(t, { items: MIXED }, { width: 390 });
  await page.click(thumb(1));
  await swipe(page, poster(1), -120);
  assert.equal((await state(page)).active, 2);
});

test("the control is a named button that the keyboard reaches and activates", async (t) => {
  const page = await open(t, { items: [{ type: "model" }, { type: "image" }] }, { width: 390 });
  const control = page.locator(poster(0));
  assert.equal(await control.getAttribute("aria-label"), "Load 3D model");
  await control.focus();
  await page.keyboard.press("Enter");
  const s = await state(page);
  assert.deepEqual(s.live, ["main:0"]);
  assert.equal(s.modelViewers, 1);
});

test("the AR button registers the product's models and points at the visible model, else the first", async (t) => {
  const page = await open(t, { items: [{ type: "image" }, { type: "model" }, { type: "model" }] }, { width: 390 });
  assert.ok((await page.evaluate(() => window.__features)).includes("shopify-xr"));
  assert.deepEqual(await page.evaluate(() => window.__xrModels.map((m) => m.id)), [101, 102]);
  assert.equal(await page.evaluate(() => window.__xrSetup), true);
  const target = () => page.locator("[data-shopify-xr]").getAttribute("data-shopify-model3d-id");
  assert.equal(await target(), "101", "an image is showing: the first model");
  await page.click(thumb(2));
  assert.equal(await target(), "102", "the visible model");
  await page.click(thumb(0));
  assert.equal(await target(), "101", "back on an image: the first model again");
});

test("a product with no model loads no AR feature", async (t) => {
  const page = await open(t, { items: [{ type: "image" }, { type: "video" }] }, { width: 390 });
  assert.deepEqual(await page.evaluate(() => window.__features), []);
});

test("thumbnails of video and 3D media carry a badge; image thumbnails do not", async (t) => {
  const page = await open(t, { items: MIXED }, { width: 390 });
  const badges = await page.evaluate(() =>
    [...document.querySelectorAll(".valor-product-media__thumb")].map(
      (el) => `${el.dataset.mediaType}:${el.querySelectorAll(".valor-product-media__thumb-badge").length}`,
    ),
  );
  assert.deepEqual(badges, ["image:0", "video:1", "image:0", "external_video:1", "model:1"]);
  const size = await page.locator(`${thumb(1)} .valor-product-media__thumb-badge`).boundingBox();
  assert.ok(size.width >= 20 && size.height >= 20, "the badge is at least 20 by 20 pixels");
  const box = await page.locator(thumb(1)).boundingBox();
  assert.ok(
    size.width * size.height <= (box.width * box.height) / 9 + 1,
    "and covers at most a ninth of the thumbnail",
  );
});

test("the control on the featured media is between 60 and 90 pixels", async (t) => {
  const page = await open(t, { items: [{ type: "video" }] }, { width: 390 });
  const box = await page.locator(`${mainItem(0)} .valor-product-media__control`).boundingBox();
  assert.ok(box.width >= 60 && box.width <= 90 && box.height >= 60 && box.height <= 90, JSON.stringify(box));
});

test("on a computer moving to a video with the gallery's own controls starts it", async (t) => {
  const page = await open(t, { items: MIXED }, { width: 1200 });
  await page.click(thumb(1));
  let s = await state(page);
  assert.deepEqual(s.live, ["main:1"]);
  assert.deepEqual(s.calls, ["play"]);
  await page.click("[data-gallery-next]");
  await page.click("[data-gallery-next]");
  s = await state(page);
  assert.equal(s.active, 3);
  assert.deepEqual(s.live, ["main:3"], "only the external video is live");
  assert.equal(s.calls.at(-1), "pause", "the hosted video was paused on the way");
  assert.equal(s.playing, 0);
  assert.equal(s.iframes, 1);
});

test("on a computer a variant change to a video does not start it", async (t) => {
  const page = await open(t, { items: MIXED }, { width: 1200 });
  await page.evaluate(() =>
    document
      .querySelector("valor-product-media")
      .dispatchEvent(new CustomEvent("valor:gallery:set-media", { detail: { mediaId: "101" } })),
  );
  const s = await state(page);
  assert.equal(s.active, 1);
  assert.deepEqual(s.live, []);
});

test("in the stacked desktop layout video and 3D media are players in the grid, one live at a time", async (t) => {
  const page = await open(t, { items: MIXED, layout: "stacked" }, { width: 1200 });
  const gridItem = (index) => `.valor-product-media__desktop-grid [data-test-index="${index}"]`;
  await page.click(`${gridItem(1)} [data-media-activate]`);
  let s = await state(page);
  assert.deepEqual(s.live, ["grid:1"]);
  assert.equal(s.lightbox, 0, "a video in the grid does not open the image viewer");
  await page.click(`${gridItem(4)} [data-media-activate]`);
  s = await state(page);
  assert.deepEqual(s.live, ["grid:4"], "starting the model stops the video");
  assert.equal(s.calls.at(-1), "pause");
  await page.click(gridItem(2));
  s = await state(page);
  assert.equal(s.lightbox, 1, "an image in the grid still opens the image viewer");
  assert.equal((await page.evaluate(() => window.__lightbox[0])).index, 1);
});

test("with the image viewer turned off an image does nothing and a video still plays", async (t) => {
  const page = await open(t, { items: MIXED, lightbox: false }, { width: 390 });
  await page.click(mainItem(0));
  assert.equal((await state(page)).lightbox, 0);
  await page.click(thumb(1));
  await page.click(poster(1));
  assert.deepEqual((await state(page)).live, ["main:1"]);
});

test("removing the gallery from the page stops what was playing", async (t) => {
  const page = await open(t, { items: MIXED }, { width: 390 });
  await page.click(thumb(1));
  await page.click(poster(1));
  await page.evaluate(() => document.querySelector("valor-product-media").remove());
  assert.equal((await page.evaluate(() => window.__calls)).at(-1), "pause");
});

// --- Round 2 ---------------------------------------------------------------

for (const layout of ["single", "column", "two_columns"]) {
  test(`media ratio "adapt", ${layout} layout: a live player keeps the height its preview had`, async (t) => {
    const page = await open(
      t,
      { items: [{ type: "video" }, { type: "image" }], layout, aspect: "adapt" },
      { width: 1200 },
    );
    const height = () => page.locator(mainItem(0)).evaluate((el) => Math.round(el.getBoundingClientRect().height));
    const before = await height();
    assert.ok(before > 100, `the preview has a height (${before})`);
    await page.click(poster(0));
    assert.deepEqual((await state(page)).live, ["main:0"]);
    assert.equal(await height(), before, "the item is as tall with the player as with the preview");
    const video = await page.locator(`${mainItem(0)} video`).boundingBox();
    assert.equal(Math.round(video.height), before, "and the player fills it");
  });
}

test("with the arrows turned off and thumbnails to move with, a live player still brings the arrows: a swipe on it is the player's", async (t) => {
  const page = await open(
    t,
    { items: [{ type: "image" }, { type: "video" }, { type: "image" }], arrows: false },
    { width: 390 },
  );
  const next = page.locator("[data-gallery-next]");
  assert.equal(await next.isVisible(), false, "the setting is off: no arrows on an image");
  await swipe(page, mainItem(0), -120);
  assert.equal((await state(page)).active, 1);
  assert.equal(await next.isVisible(), false, "nor on a preview");
  await page.click(poster(1));
  assert.deepEqual((await state(page)).live, ["main:1"]);
  await swipe(page, `${mainItem(1)} [data-media-stage]`, -120);
  assert.equal((await state(page)).active, 1, "the player keeps its own gestures");
  assert.equal(await next.isVisible(), true, "so the arrows are there while it is live");
  assert.equal(await page.locator("[data-gallery-prev]").isVisible(), true);
  await next.click();
  const s = await state(page);
  assert.equal(s.active, 2);
  assert.deepEqual(s.live, []);
  assert.equal(await next.isVisible(), false, "and gone again on the image");
});

for (const [from, to] of [
  [800, 1200],
  [1200, 800],
]) {
  test(`stacked layout: a player that the layout hides when the window goes from ${from}px to ${to}px is stopped`, async (t) => {
    const page = await open(t, { items: MIXED, layout: "stacked" }, { width: from });
    const narrow = from < 990;
    if (narrow) {
      await page.click(thumb(1));
      await page.click(poster(1));
      assert.deepEqual((await state(page)).live, ["main:1"]);
    } else {
      await page.click('.valor-product-media__desktop-grid [data-test-index="1"] [data-media-activate]');
      assert.deepEqual((await state(page)).live, ["grid:1"]);
    }
    await page.setViewportSize({ width: to, height: 900 });
    await page.waitForFunction(() => document.querySelectorAll("[data-media-live]").length === 0);
    const s = await state(page);
    assert.equal(s.calls.at(-1), "pause", "no sound from a player nobody can see");
    assert.equal(s.playing, 0);
  });
}

test("a resize that keeps the player on screen leaves it playing", async (t) => {
  const page = await open(t, { items: MIXED }, { width: 800 });
  await page.click(thumb(1));
  await page.click(poster(1));
  await page.setViewportSize({ width: 1200, height: 900 });
  await page.waitForTimeout(200);
  const s = await state(page);
  assert.deepEqual(s.live, ["main:1"]);
  assert.equal(s.playing, 1);
});

for (const layout of ["column", "two_columns", "stacked"]) {
  test(`${layout} layout: starting a model from its own control points the AR button at that model`, async (t) => {
    const page = await open(
      t,
      { items: [{ type: "image" }, { type: "model" }, { type: "model" }], layout },
      { width: 1200 },
    );
    const scope = layout === "stacked" ? ".valor-product-media__desktop-grid" : ".valor-product-media__main";
    const target = () => page.locator("[data-shopify-xr]").getAttribute("data-shopify-model3d-id");
    assert.equal(await target(), "101");
    await page.click(`${scope} [data-test-index="2"] [data-media-activate]`);
    assert.equal(await target(), "102", "the model the shopper just opened");
    await page.click(`${scope} [data-test-index="1"] [data-media-activate]`);
    assert.equal(await target(), "101");
  });
}

test("controls that arrive while the shopper is on the model but has moved the focus leave the focus alone", async (t) => {
  const page = await open(t, { items: [{ type: "model" }, { type: "image" }] }, { width: 390 });
  await page.evaluate(() => {
    const load = window.Shopify.loadFeatures;
    window.Shopify.loadFeatures = (list) => {
      if (list[0].name !== "model-viewer-ui") return load(list);
      window.__features.push("model-viewer-ui");
      window.__finishLoading = () => list[0].onLoad();
    };
  });
  await page.click(poster(0));
  // Still on the model, but the keyboard has gone on to the thumbnails.
  await page.locator(thumb(1)).focus();
  await page.evaluate(() => window.__finishLoading());
  assert.deepEqual((await state(page)).live, ["main:0"]);
  assert.deepEqual(await page.evaluate(() => window.__modelCalls), ["play"], "the model is set going all the same");
  assert.equal(
    await page.evaluate(() => document.activeElement.dataset.thumbFor),
    "101",
    "and the focus is back where the shopper had put it",
  );
});

// --- Round 4 ---------------------------------------------------------------

// Makes the viewer controls' loading wait for the test, and lets it fail.
const controlLoading = (page) =>
  page.evaluate(() => {
    const load = window.Shopify.loadFeatures;
    window.__loads = [];
    window.Shopify.loadFeatures = (list) => {
      if (list[0].name !== "model-viewer-ui") return load(list);
      window.__features.push("model-viewer-ui");
      window.__loads.push(list[0].onLoad);
    };
    window.__finishLoading = (errors) => window.__loads.shift()(errors);
  });

test("a 3D model whose controls failed to load asks for them again on the next visit", async (t) => {
  const page = await open(t, { items: [{ type: "model" }, { type: "image" }] }, { width: 390 });
  await controlLoading(page);
  await page.click(poster(0));
  await page.evaluate(() => window.__finishLoading([{ name: "model-viewer-ui", message: "network" }]));
  assert.equal(await page.evaluate(() => window.__modelUi), 0, "the first load failed");
  assert.deepEqual((await state(page)).live, ["main:0"], "the model itself is still shown");
  await page.click(thumb(1));
  await page.click(thumb(0));
  await page.click(poster(0));
  assert.equal(
    await page.evaluate(() => window.__features.filter((name) => name === "model-viewer-ui").length),
    2,
    "the controls are asked for again",
  );
  await page.evaluate(() => window.__finishLoading());
  assert.equal(await page.evaluate(() => window.__modelUi), 1);
  assert.equal((await state(page)).modelViewers, 1, "for the viewer that was kept");
  assert.deepEqual(await page.evaluate(() => window.__modelCalls), ["play"]);
});

test("controls that are still on their way are not asked for a second time", async (t) => {
  const page = await open(t, { items: [{ type: "model" }, { type: "image" }] }, { width: 390 });
  await controlLoading(page);
  await page.click(poster(0));
  await page.click(thumb(1));
  await page.click(thumb(0));
  await page.click(poster(0));
  assert.equal(
    await page.evaluate(() => window.__features.filter((name) => name === "model-viewer-ui").length),
    1,
    "one request is out, and enough",
  );
  await page.evaluate(() => window.__finishLoading());
  assert.equal(await page.evaluate(() => window.__modelUi), 1);
  assert.deepEqual(await page.evaluate(() => window.__modelCalls), ["play"], "the shopper is on the model again");
});

test("controls that arrive after the shopper has scrolled on and is typing elsewhere leave the page where it is", async (t) => {
  const page = await open(
    t,
    {
      items: [{ type: "model" }, { type: "image" }],
      below: '<div style="height: 3000px"></div><input id="far" aria-label="Email"><div style="height: 400px"></div>',
    },
    { width: 390 },
  );
  await controlLoading(page);
  await page.click(poster(0));
  // The shopper scrolls down to the field and clicks into it. Scrolled here by
  // hand: not every engine scrolls to an element on a scripted focus.
  await page.evaluate(() => {
    const far = document.getElementById("far");
    far.scrollIntoView({ block: "center" });
    far.focus({ preventScroll: true });
  });
  await page.waitForFunction(() => window.scrollY > 1000);
  const before = await page.evaluate(() => window.scrollY);
  assert.ok(before > 1000, `the page is scrolled down to the field (${before})`);
  await page.evaluate(() => window.__finishLoading());
  assert.equal(await page.evaluate(() => window.__modelUi), 1);
  assert.equal(await page.evaluate(() => document.activeElement.id), "far", "the focus is still in the field");
  assert.equal(await page.evaluate(() => window.scrollY), before, "and the page has not jumped back to the model");
});

// --- Round 5 ---------------------------------------------------------------

// Turning the arrows off must never leave a media that only a touch screen
// can reach. Wherever the gallery shows one media at a time, the shopper has
// the thumbnails, or the image viewer when every media is an image, or else
// the arrows after all.
const IMAGES = [{ type: "image" }, { type: "image" }, { type: "image" }];
const IMAGE_FIRST = [{ type: "image" }, { type: "video" }, { type: "model" }];
const VIDEO_FIRST = [{ type: "video" }, { type: "image" }, { type: "image" }];

// The media a mouse or a keyboard can bring into view: what is on screen,
// what the visible thumbnails and arrows lead to, and the images the image
// viewer lists. No swipe.
async function reachable(page, items) {
  const found = new Set();
  const shown = () =>
    page.evaluate(() =>
      [...document.querySelectorAll(".valor-product-media__main-item, .valor-product-media__desktop-grid-item")]
        .filter((el) => el.getClientRects().length > 0)
        .map((el) => Number(el.dataset.testIndex)),
    );
  const note = async () => (await shown()).forEach((index) => found.add(index));
  await note();
  for (let i = 0; i < items.length; i += 1) {
    if (await page.locator(thumb(i)).isVisible()) {
      await page.click(thumb(i));
      await note();
    }
  }
  const next = page.locator("[data-gallery-next]");
  for (let i = 0; i < items.length; i += 1) {
    if (!(await next.isVisible())) break;
    await next.click();
    await note();
  }
  const image = page.locator(".valor-product-media__main-item.is-active:not([data-media-rich])");
  if ((await image.count()) && (await image.isVisible())) {
    await image.click();
    const viewer = await page.evaluate(() => window.__lightbox.at(-1));
    const images = items.map((item, i) => (item.type === "image" ? i : -1)).filter((i) => i >= 0);
    if (viewer && viewer.images.length === images.length) images.forEach((index) => found.add(index));
  }
  return [...found].sort((a, b) => a - b);
}

for (const width of [390, 800, 1200]) {
  for (const layout of ["single", "stacked", "column", "two_columns"]) {
    test(`${layout} layout at ${width}px: a mouse or a keyboard reaches every media whatever is turned off, and arrows that are turned off show only where nothing else does`, async (t) => {
      const oneAtATime = width < 990 || layout === "single";
      for (const [name, items] of [
        ["images only", IMAGES],
        ["an image, a video and a 3D model", IMAGE_FIRST],
        ["a video, then images", VIDEO_FIRST],
      ]) {
        const rich = items.some((item) => item.type !== "image");
        for (const arrows of [true, false]) {
          for (const thumbnails of [true, false]) {
            for (const lightbox of [true, false]) {
              const on = (value) => (value ? "on" : "off");
              const label = `${name}, arrows ${on(arrows)}, thumbnails ${on(thumbnails)}, image viewer ${on(lightbox)}`;
              const page = await open(t, { items, layout, arrows, thumbnails, lightbox }, { width });
              const shown = oneAtATime && (arrows || (!thumbnails && (rich || !lightbox)));
              assert.equal(await page.locator("[data-gallery-next]").isVisible(), shown, `next arrow: ${label}`);
              assert.equal(await page.locator("[data-gallery-prev]").isVisible(), shown, `previous arrow: ${label}`);
              assert.deepEqual(
                await reachable(page, items),
                items.map((item, i) => i),
                `every media: ${label}`,
              );
              await page.close();
            }
          }
        }
      }
    });
  }
}

const focusIs = (page, selector) => page.evaluate((s) => !!document.activeElement?.matches(s), selector);
// Tab until the focus is on the element, as a shopper would.
async function tabTo(page, selector, key = "Tab") {
  for (let presses = 0; presses < 25; presses += 1) {
    if (await focusIs(page, selector)) return true;
    await page.keyboard.press(key);
  }
  return focusIs(page, selector);
}

test("arrows and thumbnails turned off on a computer, a gallery that starts with an image: Tab finds the arrows and they lead through the video and the 3D model", async (t) => {
  const page = await open(t, { items: IMAGE_FIRST, arrows: false, thumbnails: false }, { width: 1200 });
  await page.locator(mainItem(0)).focus();
  await page.keyboard.press("Tab");
  assert.equal(await focusIs(page, "[data-gallery-prev]"), true, "from the image, Tab lands on the previous arrow");
  await page.keyboard.press("Tab");
  assert.equal(await focusIs(page, "[data-gallery-next]"), true, "then on the next arrow");
  await page.keyboard.press("Enter");
  let s = await state(page);
  assert.equal(s.active, 1);
  assert.deepEqual(s.live, ["main:1"], "on a computer arriving at the video starts it");
  assert.equal(await tabTo(page, "[data-gallery-next]"), true, "from the player, Tab reaches the arrow again");
  await page.keyboard.press("Enter");
  s = await state(page);
  assert.equal(s.active, 2);
  assert.deepEqual(s.live, ["main:2"], "the 3D model");
  assert.equal(s.playing, 0, "and the video was stopped");
  assert.equal(await tabTo(page, "[data-gallery-next]"), true);
  await page.keyboard.press("Enter");
  s = await state(page);
  assert.equal(s.active, 0, "round to the image again");
  assert.deepEqual(s.live, []);
  assert.equal(await page.locator("[data-gallery-next]").isVisible(), true, "the arrows are still there on the image");
  assert.equal(s.lightbox, 0, "none of it opened the image viewer");
});

for (const width of [390, 800]) {
  test(`arrows and thumbnails turned off at ${width}px: the arrows are there on an image, on a preview and on a live player, and the keyboard starts the video`, async (t) => {
    const page = await open(t, { items: IMAGE_FIRST, arrows: false, thumbnails: false }, { width });
    const next = page.locator("[data-gallery-next]");
    const prev = page.locator("[data-gallery-prev]");
    assert.equal(await next.isVisible(), true, "on the image");
    await page.locator(mainItem(0)).focus();
    assert.equal(await tabTo(page, "[data-gallery-next]"), true);
    await page.keyboard.press("Enter");
    let s = await state(page);
    assert.equal(s.active, 1);
    assert.deepEqual(s.live, [], "below the computer width the shopper starts the video");
    assert.equal(await next.isVisible(), true, "on the preview");
    assert.equal(await prev.isVisible(), true);
    assert.equal(await tabTo(page, poster(1), "Shift+Tab"), true, "the preview's control is one step back");
    await page.keyboard.press("Enter");
    s = await state(page);
    assert.deepEqual(s.live, ["main:1"]);
    assert.equal(await next.isVisible(), true, "on the live player");
    await next.click();
    s = await state(page);
    assert.equal(s.active, 2);
    assert.deepEqual(s.live, []);
    assert.equal(await next.isVisible(), true, "and on the next preview");
    await prev.click();
    await prev.click();
    assert.equal((await state(page)).active, 0, "back to the image with the other arrow");
  });
}

test("arrows and thumbnails turned off, images only: the image viewer is the way to the other images, and it lists them all", async (t) => {
  const page = await open(t, { items: IMAGES, arrows: false, thumbnails: false }, { width: 1200 });
  assert.equal(await page.locator("[data-gallery-next]").isVisible(), false, "the setting is kept");
  await page.locator(mainItem(0)).focus();
  await page.keyboard.press("Enter");
  const detail = await page.evaluate(() => window.__lightbox[0]);
  assert.equal(detail.images.length, 3);
  assert.equal(detail.index, 0);
});

test("arrows, thumbnails and the image viewer all turned off, images only: the arrows stay, or the other images could not be seen at all", async (t) => {
  const page = await open(t, { items: IMAGES, arrows: false, thumbnails: false, lightbox: false }, { width: 1200 });
  for (const direction of ["prev", "next"])
    assert.equal(await page.locator("[data-gallery-" + direction + "]").isVisible(), true);
  await page.locator(mainItem(0)).focus();
  assert.equal(await tabTo(page, "[data-gallery-next]"), true);
  await page.keyboard.press("Enter");
  assert.equal((await state(page)).active, 1);
  await page.keyboard.press("Enter");
  assert.equal((await state(page)).active, 2);
  await page.click("[data-gallery-prev]");
  assert.equal((await state(page)).active, 1);
  assert.equal((await state(page)).lightbox, 0);
});

test("a phone swipe changes images with arrows, thumbnails and the viewer all off", async (t) => {
  const page = await open(t, { items: IMAGES, arrows: false, thumbnails: false, lightbox: false }, { width: 390 });
  assert.equal((await state(page)).active, 0);
  await swipe(page, mainItem(0), -120);
  assert.equal((await state(page)).active, 1);
  assert.equal((await state(page)).lightbox, 0);
});

test("arrows turned off, thumbnails on: no arrows on a gallery with a video, and the thumbnails take the keyboard to it", async (t) => {
  const page = await open(t, { items: IMAGE_FIRST, arrows: false }, { width: 1200 });
  assert.equal(await page.locator("[data-gallery-next]").isVisible(), false);
  assert.equal(await page.locator("[data-gallery-prev]").isVisible(), false);
  await page.locator(mainItem(0)).focus();
  assert.equal(await tabTo(page, thumb(1)), true, "Tab passes the hidden arrows and reaches the thumbnails");
  await page.keyboard.press("Enter");
  const s = await state(page);
  assert.equal(s.active, 1);
  assert.deepEqual(s.live, ["main:1"]);
});

test("arrows and thumbnails turned off with colour grouping: the arrows step through the selected colour's media only", async (t) => {
  const page = await open(
    t,
    {
      items: [
        { type: "image", alt: "Black front" },
        { type: "video", alt: "Black clip" },
        { type: "image", alt: "Red front" },
        { type: "model", alt: "Red model" },
        { type: "image", alt: "Blue front" },
        { type: "image", alt: "Blue back" },
      ],
      colorGrouping: true,
      colors: ["Black", "Red", "Blue"],
      arrows: false,
      thumbnails: false,
    },
    { width: 1200 },
  );
  await page.waitForFunction(
    () => document.querySelectorAll(".valor-product-media__main-item.is-color-hidden").length === 4,
  );
  const next = page.locator("[data-gallery-next]");
  assert.equal(await next.isVisible(), true);
  await next.click();
  assert.equal((await state(page)).active, 1, "Black's video");
  await next.click();
  assert.equal((await state(page)).active, 0, "and round to Black's image: Red's media are not in the round");
  await page.check('input[value="Red"]');
  await page.waitForFunction(
    () => document.querySelector(".valor-product-media__main-item.is-active").dataset.testIndex === "2",
  );
  assert.equal(await next.isVisible(), true);
  await next.click();
  let s = await state(page);
  assert.equal(s.active, 3, "Red's 3D model");
  assert.deepEqual(s.live, ["main:3"]);
  // A colour with images only, on a product that has video elsewhere: the
  // arrows are a matter of the product, and they still keep to the colour.
  await page.check('input[value="Blue"]');
  await page.waitForFunction(
    () => document.querySelector(".valor-product-media__main-item.is-active").dataset.testIndex === "4",
  );
  s = await state(page);
  assert.deepEqual(s.live, [], "leaving Red stopped its model");
  assert.equal(await next.isVisible(), true);
  await next.click();
  assert.equal((await state(page)).active, 5);
  await next.click();
  assert.equal((await state(page)).active, 4, "round within Blue");
});

test("arrows and thumbnails turned off on a phone with the progress line: the arrows and the line's segments both lead on", async (t) => {
  const page = await open(
    t,
    { items: IMAGE_FIRST, arrows: false, thumbnails: false, indicator: "progress" },
    { width: 390 },
  );
  const segment = (index) => `[data-gallery-progress-button][data-test-index="${index}"]`;
  assert.equal(await page.locator("[data-gallery-next]").isVisible(), true);
  assert.equal(await page.locator("[data-gallery-counter]").isVisible(), false, "the line replaces the counter");
  const line = await page.locator("[data-gallery-progress]").boundingBox();
  assert.equal(line.height, 4);
  for (const index of [0, 1, 2]) {
    const box = await page.locator(segment(index)).boundingBox();
    assert.ok(box && box.height >= 3, `segment ${index + 1} is as tall as the line (${box && box.height}px)`);
  }
  await page.click(segment(2));
  let s = await state(page);
  assert.equal(s.active, 2, "a press on the line's third segment shows the third media");
  assert.equal(await page.locator(segment(2)).getAttribute("aria-current"), "true");
  await page.locator(segment(1)).focus();
  await page.keyboard.press("Enter");
  assert.equal((await state(page)).active, 1, "and the keyboard works the segments too");
  await page.click(segment(2));
  await page.click("[data-gallery-next]");
  s = await state(page);
  assert.equal(s.active, 0);
  assert.equal(await page.locator(segment(0)).getAttribute("aria-current"), "true", "the line follows the arrows");
  const arrow = await page.locator("[data-gallery-next]").boundingBox();
  assert.ok(arrow.y + arrow.height <= line.y, "the arrows sit on the media, clear of the line below it");
});

// With thumbnails to move with, turned-off arrows show only while a player is
// live. Pressed with the keyboard, an arrow can lead to a media on which it
// is hidden again: the focus must not be left on a button that is gone.
for (const width of [390, 1200]) {
  test(`arrows turned off, thumbnails on, at ${width}px: an arrow that goes away once it has been used hands its focus to the media it led to`, async (t) => {
    const page = await open(
      t,
      { items: [{ type: "image" }, { type: "video" }, { type: "image" }], arrows: false },
      { width },
    );
    const next = page.locator("[data-gallery-next]");
    const prev = page.locator("[data-gallery-prev]");
    const start = async () => {
      await page.click(thumb(1));
      if (width < 990) await page.click(poster(1));
      assert.deepEqual((await state(page)).live, ["main:1"]);
      assert.equal(await next.isVisible(), true, "live: the arrows are there");
    };
    await start();
    await next.focus();
    await page.keyboard.press("Enter");
    assert.equal((await state(page)).active, 2);
    assert.equal(await next.isVisible(), false, "on the image the arrows are hidden again");
    assert.equal(await focusIs(page, mainItem(2)), true, "the focus is on the image the arrow led to");
    await start();
    await prev.focus();
    await page.keyboard.press("Enter");
    assert.equal((await state(page)).active, 0);
    assert.equal(await focusIs(page, mainItem(0)), true, "and the same the other way");
    assert.equal((await state(page)).lightbox, 0, "moving the focus opened nothing");
  });
}

test("arrows turned off, thumbnails on, below the computer width: an arrow that leads from a live video to another video's preview hands its focus to that preview's control", async (t) => {
  const page = await open(t, { items: [{ type: "video" }, { type: "external_video" }], arrows: false }, { width: 800 });
  await page.click(poster(0));
  const next = page.locator("[data-gallery-next]");
  assert.equal(await next.isVisible(), true);
  await next.focus();
  await page.keyboard.press("Enter");
  const s = await state(page);
  assert.equal(s.active, 1);
  assert.deepEqual(s.live, [], "the shopper starts the next one");
  assert.equal(await next.isVisible(), false);
  assert.equal(await focusIs(page, poster(1)), true, "one press of Enter away from playing it");
});

test("an arrow that stays in view keeps the focus, so it can be pressed again", async (t) => {
  for (const options of [{ items: IMAGES }, { items: IMAGE_FIRST, arrows: false, thumbnails: false }]) {
    const page = await open(t, options, { width: 390 });
    await page.locator("[data-gallery-next]").focus();
    await page.keyboard.press("Enter");
    assert.equal(await focusIs(page, "[data-gallery-next]"), true);
    await page.keyboard.press("Enter");
    assert.equal((await state(page)).active, 2);
    await page.close();
  }
});

test("arrows and thumbnails turned off, stacked layout: the arrows come and go with the one-at-a-time view as the window crosses 990px", async (t) => {
  const page = await open(
    t,
    { items: IMAGE_FIRST, layout: "stacked", arrows: false, thumbnails: false },
    { width: 800 },
  );
  const next = page.locator("[data-gallery-next]");
  const gridShown = () =>
    page.evaluate(
      () =>
        [...document.querySelectorAll(".valor-product-media__desktop-grid-item")].filter(
          (el) => el.getClientRects().length > 0,
        ).length,
    );
  assert.equal(await next.isVisible(), true, "800px: one media at a time");
  assert.equal(await gridShown(), 0);
  await page.setViewportSize({ width: 1200, height: 900 });
  await page.waitForFunction(() => window.innerWidth === 1200);
  assert.equal(await next.isVisible(), false, "1200px: every media is on screen, no arrows");
  assert.equal(await gridShown(), 3);
  await page.setViewportSize({ width: 800, height: 900 });
  await page.waitForFunction(() => window.innerWidth === 800);
  assert.equal(await next.isVisible(), true, "800px again");
  await next.click();
  assert.equal((await state(page)).active, 1);
});

// --- Review round 6 ---------------------------------------------------------

// Starts the video or model at an index where the layout shows it: in the
// one-at-a-time view the shopper moves to it first.
async function start(page, layout, width, index) {
  if (layout === "stacked" && width >= 990) {
    await page.click(`.valor-product-media__desktop-grid [data-test-index="${index}"] [data-media-activate]`);
  } else if (layout === "single" || width < 990) {
    await page.click(thumb(index));
    if (!(await state(page)).live.length) await page.click(poster(index));
  } else {
    await page.click(poster(index));
  }
}

// What is still going: live items, playing videos, external players, and
// whether the last word to a 3D model's controls was "pause".
const going = (page) =>
  page.evaluate(() => ({
    live: document.querySelectorAll("[data-media-live]").length,
    playing: [...document.querySelectorAll("video")].filter((v) => v.__playing).length,
    iframes: document.querySelectorAll("valor-product-media iframe").length,
    modelPlaying: window.__modelCalls.length > 0 && window.__modelCalls.at(-1) !== "pause",
  }));
const STOPPED = { live: 0, playing: 0, iframes: 0, modelPlaying: false };

for (const layout of ["column", "two_columns", "stacked"]) {
  for (const [type, index] of [
    ["hosted video", 1],
    ["external video", 3],
    ["3D model", 4],
  ]) {
    test(`${layout} layout: opening the image viewer from another image stops a playing ${type}, which can be started again afterwards`, async (t) => {
      const page = await open(t, { items: MIXED, layout }, { width: 1200 });
      const scope = layout === "stacked" ? ".valor-product-media__desktop-grid" : ".valor-product-media__main";
      await start(page, layout, 1200, index);
      assert.equal((await going(page)).live, 1, "it is live");
      assert.equal((await state(page)).active, 0, "and the active media is still the first image");
      await page.click(`${scope} [data-test-index="2"]`);
      assert.equal((await state(page)).lightbox, 1, "the image viewer opened");
      assert.deepEqual(await going(page), STOPPED, "nothing goes on playing under it");
      assert.equal(
        await page.locator(`${scope} [data-test-index="${index}"] [data-media-activate]`).isVisible(),
        true,
        "its preview and control are back",
      );
      await start(page, layout, 1200, index);
      assert.equal((await going(page)).live, 1, "and it starts again");
    });
  }
}

test("an image viewer opened by anything else on the page stops the gallery's player too", async (t) => {
  const page = await open(t, { items: MIXED }, { width: 390 });
  await start(page, "single", 390, 1);
  assert.equal((await going(page)).playing, 1);
  await page.evaluate(() =>
    document.dispatchEvent(new CustomEvent("valor:lightbox:open", { detail: { images: [], index: 0 } })),
  );
  assert.deepEqual(await going(page), STOPPED);
});

test("an image viewer that does not open, because the media asked for is no image, stops nothing", async (t) => {
  const page = await open(t, { items: MIXED }, { width: 390 });
  await start(page, "single", 390, 1);
  await page.evaluate(() => document.querySelector("valor-product-media").openLightbox("101"));
  assert.equal((await state(page)).lightbox, 0);
  assert.equal((await going(page)).playing, 1, "the video plays on");
});

const settle = (page) =>
  page.evaluate(() => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))));
const colourHidden = (page, count) =>
  page.waitForFunction(
    (count) => document.querySelectorAll(".valor-product-media__main-item.is-color-hidden").length === count,
    count,
  );

for (const [layout, width, type] of [
  ["single", 390, "video"],
  ["single", 1200, "external_video"],
  ["stacked", 1200, "external_video"],
  ["column", 1200, "model"],
  ["two_columns", 1200, "video"],
]) {
  // otherColour: whether the colour the shopper changes to has media.
  for (const otherColour of [false, true]) {
    const label = otherColour ? "a colour with media of its own" : "a colour with no media at all";
    test(`${layout} layout at ${width}px: changing to ${label} stops the ${type} that was playing, and it starts again on the way back`, async (t) => {
      const items = [
        { type: "image", alt: "Black front" },
        { type, alt: "Black in motion" },
        { type: "image", alt: "Black back" },
      ];
      if (otherColour) items.push({ type: "image", alt: "Red front" });
      const page = await open(t, { items, layout, colorGrouping: true, colors: ["Black", "Red"] }, { width });
      await colourHidden(page, otherColour ? 1 : 0);
      await settle(page);
      await start(page, layout, width, 1);
      assert.equal((await going(page)).live, 1, "it is live");

      await page.check('input[value="Red"]');
      await colourHidden(page, 3);
      assert.equal(
        await page.evaluate(
          () => [...document.querySelectorAll("[data-media-rich]")].filter((el) => el.getClientRects().length).length,
        ),
        0,
        "the video or model is out of sight",
      );
      assert.deepEqual(await going(page), STOPPED, "and nothing goes on playing there");

      await page.check('input[value="Black"]');
      await colourHidden(page, otherColour ? 1 : 0);
      await settle(page);
      await start(page, layout, width, 1);
      assert.equal((await going(page)).live, 1, "back on Black it starts again");
    });
  }
}

test("a player that had the keyboard focus when the image viewer opens hands it to its control before the viewer opens", async (t) => {
  const page = await open(t, { items: MIXED, layout: "column" }, { width: 1200 });
  await start(page, "column", 1200, 1);
  assert.equal(await page.evaluate(() => document.activeElement.tagName), "VIDEO", "the focus is in the player");
  // What has the focus at the moment the viewer is asked to open is where
  // the viewer returns it when it closes.
  await page.evaluate(() => {
    document.addEventListener("valor:lightbox:open", () => {
      const el = document.activeElement;
      window.__focusAtOpen = el.hasAttribute("data-media-activate") && el.isConnected && el.getClientRects().length > 0;
    });
    document.querySelector("valor-product-media").openLightbox("102");
  });
  assert.equal((await state(page)).lightbox, 1);
  assert.equal(await page.evaluate(() => window.__focusAtOpen), true, "the video's own control, back in view");
});

// --- Review round 7 ---------------------------------------------------------

// Every layer of the theme that opens over the page says so on the document
// before it opens ("valor:overlay:open"): the cart drawer, the menu drawer,
// the search panel, the filter drawer, a product popup, the pickup dialog.
// Each one's own test file checks that it does; here, what the gallery does
// when it hears it.
const layerOpens = (page) =>
  page.evaluate(() =>
    document.dispatchEvent(new CustomEvent("valor:overlay:open", { detail: { overlay: "cart-drawer" } })),
  );

for (const [layout, width] of [
  ["single", 390],
  ["single", 1200],
  ["stacked", 1200],
  ["two_columns", 1200],
]) {
  for (const [type, index] of [
    ["hosted video", 1],
    ["external video", 3],
    ["3D model", 4],
  ]) {
    test(`${layout} layout at ${width}px: a layer that opens over the page stops a playing ${type}, which can be started again afterwards`, async (t) => {
      const page = await open(t, { items: MIXED, layout }, { width });
      await start(page, layout, width, index);
      assert.equal((await going(page)).live, 1, "it is live");
      await layerOpens(page);
      assert.deepEqual(await going(page), STOPPED, "nothing goes on playing under the layer");
      await start(page, layout, width, index);
      assert.equal((await going(page)).live, 1, "and it starts again");
    });
  }
}

test("a player that had the keyboard focus when a layer opens over the page hands it to its control", async (t) => {
  const page = await open(t, { items: MIXED, layout: "column" }, { width: 1200 });
  await start(page, "column", 1200, 1);
  assert.equal(await page.evaluate(() => document.activeElement.tagName), "VIDEO", "the focus is in the player");
  await layerOpens(page);
  assert.equal(
    await page.evaluate(() => {
      const el = document.activeElement;
      return el.hasAttribute("data-media-activate") && el.getClientRects().length > 0;
    }),
    true,
    "the layer finds the focus on the video's control, and can return it there when it closes",
  );
});

test("a gallery that was taken off the page no longer listens for layers", async (t) => {
  const page = await open(t, { items: MIXED }, { width: 390 });
  await start(page, "single", 390, 1);
  const calls = await page.evaluate(() => {
    const gallery = document.querySelector("valor-product-media");
    gallery.remove();
    const before = window.__calls.length;
    gallery.stopAllMedia = () => window.__calls.push("heard");
    document.dispatchEvent(new CustomEvent("valor:overlay:open", { detail: { overlay: "cart-drawer" } }));
    document.dispatchEvent(new CustomEvent("valor:lightbox:open", { detail: { images: [], index: 0 } }));
    return window.__calls.slice(before);
  });
  assert.deepEqual(calls, []);
});

// --- Review round 8 ---------------------------------------------------------

const arrowsShown = (page) =>
  page.evaluate(
    () =>
      [...document.querySelectorAll("[data-gallery-prev], [data-gallery-next]")].filter(
        (el) => el.getClientRects().length > 0,
      ).length,
  );
const markedCurrent = (page) =>
  page.evaluate(
    () =>
      document.querySelectorAll(
        ".valor-product-media__main-item.is-active, .valor-product-media__thumb.is-active, [data-gallery-progress-button][aria-current='true'], [data-gallery-grid-item].is-active",
      ).length,
  );

test("a colour with no media leaves no media active and no arrows: the video that was playing cannot be started from out of sight", async (t) => {
  const page = await open(
    t,
    {
      items: [
        { type: "image", alt: "Black front" },
        { type: "video", alt: "Black in motion" },
        { type: "image", alt: "Black back" },
      ],
      colorGrouping: true,
      colors: ["Black", "Red"],
    },
    { width: 1200 },
  );
  await colourHidden(page, 0);
  await settle(page);
  assert.equal(await arrowsShown(page), 2, "three media: both arrows");
  await start(page, "single", 1200, 1);
  assert.equal((await going(page)).live, 1, "the video plays");

  await page.check('input[value="Red"]');
  await colourHidden(page, 3);
  assert.equal((await state(page)).active, -1, "no media is the active one");
  assert.equal(await markedCurrent(page), 0, "and no thumbnail or segment is marked as current");
  assert.equal(await arrowsShown(page), 0, "nothing to step to: no arrows");
  // Whatever still reaches the arrows' handlers: nothing starts.
  const before = (await state(page)).calls.length;
  await page.evaluate(() => {
    document.querySelector("[data-gallery-next]").click();
    document.querySelector("[data-gallery-prev]").click();
  });
  assert.deepEqual((await state(page)).calls.slice(before), [], "no player was told to play");
  assert.deepEqual(await going(page), STOPPED);

  await page.check('input[value="Black"]');
  await colourHidden(page, 0);
  await settle(page);
  assert.equal((await state(page)).active, 0, "back on Black its first media is active");
  assert.equal(await arrowsShown(page), 2, "and the arrows are back");
  await page.click("[data-gallery-next]");
  assert.equal((await going(page)).live, 1, "the arrow leads to the video and starts it, as it did");
});

test("a colour with one media has no arrows and no counter; a colour with more has both", async (t) => {
  const page = await open(
    t,
    {
      items: [
        { type: "image", alt: "Black front" },
        { type: "image", alt: "Black back" },
        { type: "image", alt: "Red front" },
      ],
      colorGrouping: true,
      colors: ["Black", "Red"],
    },
    { width: 1200 },
  );
  const counterShown = () => page.locator("[data-gallery-counter]").evaluate((el) => !el.hidden);
  await colourHidden(page, 1);
  await settle(page);
  assert.equal(await arrowsShown(page), 2, "Black has two images");
  await page.check('input[value="Red"]');
  await page.waitForFunction(
    () => document.querySelector(".valor-product-media__main-item.is-active").dataset.testIndex === "2",
  );
  assert.equal(await arrowsShown(page), 0, "Red has one: nowhere to step");
  assert.equal(await counterShown(), false);
  await page.check('input[value="Black"]');
  await page.waitForFunction(
    () => document.querySelector(".valor-product-media__main-item.is-active").dataset.testIndex === "0",
  );
  assert.equal(await arrowsShown(page), 2);
  assert.equal(await counterShown(), true);
});

test("a gallery without colour grouping keeps its arrows whatever the media", async (t) => {
  const page = await open(t, { items: MIXED }, { width: 1200 });
  assert.equal(await arrowsShown(page), 2);
  await page.click("[data-gallery-next]");
  assert.equal(await arrowsShown(page), 2);
});

for (const width of [390, 1200]) {
  test(`the AR button goes back to the product's first model when the colour leaves no media in view (${width}px)`, async (t) => {
    const page = await open(
      t,
      {
        items: [
          { type: "model", alt: "Black chair" },
          { type: "model", alt: "Black stool" },
        ],
        colorGrouping: true,
        colors: ["Black", "Red"],
      },
      { width },
    );
    const target = () => page.locator("[data-shopify-xr]").getAttribute("data-shopify-model3d-id");
    await colourHidden(page, 0);
    await settle(page);
    await page.click(thumb(1));
    assert.equal(await target(), "101", "the second model is in view");
    await page.check('input[value="Red"]');
    await colourHidden(page, 2);
    assert.equal(await target(), "100", "no model in view: the first model, as the button was rendered");
    await page.check('input[value="Black"]');
    await colourHidden(page, 0);
    await settle(page);
    assert.equal(await target(), "100", "back on Black its first model is in view");
    await page.click(thumb(1));
    assert.equal(await target(), "101");
  });
}

// --- Review round 8 ---------------------------------------------------------------

const xrTarget = (page) => page.locator("[data-shopify-xr]").getAttribute("data-shopify-model3d-id");
const IMAGE_AND_MODELS = [{ type: "image" }, { type: "model" }, { type: "model" }];
const gridControl = (index) => `.valor-product-media__desktop-grid [data-test-index="${index}"] [data-media-activate]`;
const noneLive = (page) => page.waitForFunction(() => document.querySelectorAll("[data-media-live]").length === 0);

test("stacked layout: the AR button lets go of a model that a narrower window takes out of sight", async (t) => {
  const page = await open(t, { items: IMAGE_AND_MODELS, layout: "stacked" }, { width: 1200 });
  await page.click(gridControl(2));
  assert.equal(await xrTarget(page), "102", "the model the shopper opened in the grid");
  await page.setViewportSize({ width: 800, height: 900 });
  await noneLive(page);
  assert.equal((await state(page)).active, 0, "the one-at-a-time view shows the image");
  assert.equal(await xrTarget(page), "101", "no model in view: the product's first model");
});

test("stacked layout: a model that a layer stopped and a narrower window then took out of sight is let go of too", async (t) => {
  const page = await open(t, { items: IMAGE_AND_MODELS, layout: "stacked" }, { width: 1200 });
  await page.click(gridControl(2));
  await page.evaluate(() => document.dispatchEvent(new CustomEvent("valor:overlay:open", { detail: { overlay: "test" } })));
  await noneLive(page);
  assert.equal(await xrTarget(page), "102", "stopped, and still in view in the grid");
  await page.setViewportSize({ width: 800, height: 900 });
  await page.waitForFunction(
    () => document.querySelector("[data-shopify-xr]").getAttribute("data-shopify-model3d-id") === "101",
  );
});

test("stacked layout: the AR button keeps the model the shopper was on when a wider window shows it in the grid", async (t) => {
  const page = await open(t, { items: IMAGE_AND_MODELS, layout: "stacked" }, { width: 800 });
  await page.click(thumb(2));
  await page.click(poster(2));
  assert.equal(await xrTarget(page), "102");
  await page.setViewportSize({ width: 1200, height: 900 });
  await noneLive(page);
  assert.equal(await xrTarget(page), "102", "it is in view in the grid");
});

test("stacked layout: the AR button lets go of a model in the grid that a colour change hides", async (t) => {
  const page = await open(
    t,
    {
      items: [
        { type: "image", alt: "Black front" },
        { type: "model", alt: "Black chair" },
        { type: "model", alt: "Black stool" },
        { type: "image", alt: "Red front" },
      ],
      layout: "stacked",
      colorGrouping: true,
      colors: ["Black", "Red"],
    },
    { width: 1200 },
  );
  await colourHidden(page, 1);
  await settle(page);
  await page.click(gridControl(2));
  assert.equal(await xrTarget(page), "102");
  await page.check('input[value="Red"]');
  await colourHidden(page, 3);
  assert.equal(await xrTarget(page), "101", "no model in view: the product's first model");
});
