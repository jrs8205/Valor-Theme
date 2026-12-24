const { test, before, after } = require("node:test");
const assert = require("node:assert/strict");
const { english } = require("./schema-english.cjs");
const fs = require("node:fs");
const path = require("node:path");
const os = require("node:os");
const { Liquid } = require("liquidjs");
const { registerStorefrontFilters } = require("./storefront-filters.cjs");
const { read, engine, schemaOf } = require("./footer-fixture.cjs");
const { defaults, settings, pagination, PaginateTag, render } = require("./section-render.cjs");

const file = "sections/collection.liquid";
const schema = english(schemaOf(file));
const setting = (id) => schema.settings.find((s) => s.id === id);
const banner = ".valor-collection__banner";
const toggle = "[data-banner-video-toggle]";
const { clipPage } = require("./video-server.cjs");
const widths = [390, 749, 750, 1440];
let browser;
before(async () => {
  browser = await engine.launch({ headless: true });
});
after(async () => {
  await Promise.race([browser?.close(), new Promise((resolve) => setTimeout(resolve, 5000).unref())]);
});

// File references and generated tags measured on the collection t-shirt, 18 December 2026.
// Keep distinct URLs even for files of the same size, including the native poster.
const ids = new Map();
function id(name) {
  if (!ids.has(name)) ids.set(name, ids.size + 1);
  return ids.get(name);
}
function bitmap(name, width, height) {
  return { src: "/" + name + ".jpg", width, height, aspect_ratio: width / height, alt: "", presentation: null };
}
function image(name, mobile = false, alt = null, point = "50.0% 50.0%") {
  const preview_image = mobile ? bitmap(name, 1122, 1402) : bitmap(name, 1672, 941);
  return { ...preview_image, id: id(name), media_type: "image", alt, presentation: { focal_point: point }, preview_image };
}
function video(name, mobile = false) {
  const preview_image = mobile ? bitmap(name + "-preview", 1080, 1920) : bitmap(name + "-preview", 1920, 1080);
  const sources = [480, 1080, 720, 1080].map((size, i) => {
    const format = i === 3 ? "m3u8" : "mp4";
    const wide = Math.round(size * 16 / 9);
    return { format, mime_type: i === 3 ? "application/x-mpegURL" : "video/mp4",
      url: "/" + name + "-" + size + "." + format, width: mobile ? size : wide, height: mobile ? wide : size };
  });
  return { id: id(name), media_type: "video", width: null, height: null, alt: null, presentation: null,
    duration: 11750, aspect_ratio: mobile ? 0.563 : 1.775, preview_image, sources };
}
const reference = (value) => ({ type: "file_reference", "list?": false, value });
const ordinary = image("ordinary", false, "Ordinary", "25% 80%");
const slots = ["banner_video", "banner_image", "banner_video_mobile", "banner_image_mobile"];
function set(mask, prefix = "") {
  const values = [video(prefix + "d"), image(prefix + "wide", false, 'Sea &amp; "sky"', "20% 80%"),
    video(prefix + "m", true), image(prefix + "tall", true, "Snow", "70% 10%")];
  return Object.fromEntries(slots.map((key, i) => [key, mask & (1 << i) ? values[i] : null]));
}
const own = (values) => Object.fromEntries(Object.entries(values).map(([key, value]) => [key, reference(value)]));

// Keep the section's conditional scripts, image widths and the nested fallback in video_tag.
const liquid = new Liquid({
  root: path.resolve(__dirname, "../snippets"), extname: ".liquid", cache: true,
  fs: {
    existsSync: fs.existsSync, dirname: path.dirname, sep: path.sep,
    resolve: (root, name, ext) => path.resolve(root, name + ext),
    readFileSync: (f) => fs.readFileSync(f, "utf8").replace(/{% stylesheet %}[\s\S]*?{% endstylesheet %}/g, ""),
  },
});
registerStorefrontFilters(liquid);
liquid.registerTag("paginate", PaginateTag);
liquid.registerFilter("md5", (text) => require("node:crypto").createHash("md5").update(text).digest("hex"));
liquid.registerFilter("stylesheet_tag", () => "");
liquid.registerFilter("asset_url", (name) => "/assets/" + name);
liquid.registerFilter("image_url", (value, ...args) => value.src + "?width=" + Object.fromEntries(args).width);
liquid.registerFilter("video_tag", (value, ...args) => {
  const opts = Object.fromEntries(args);
  const flags = ["playsinline", "autoplay", "muted", "loop", "controls"].filter((key) => opts[key]);
  const source = value.sources[1];
  const preview = value.preview_image;
  const size = Object.hasOwn(opts, "poster") && !opts.poster ? "small" : opts.image_size;
  const url = preview?.src.replace(".jpg", "_" + size + ".jpg");
  const poster = preview && size !== "small" ? ' poster="' + url + '"' : "";
  return `<video class="${opts.class}" ${flags.join(" ")} preload="${opts.preload}"${poster}>
    <source src="${source.url}" type="${source.mime_type}">${preview ? '<img src="' + url + '">' : ""}</video>`;
});
function themeFiles(load) {
  return {
    template: liquid.parse(load(file).split("{% schema %}")[0]),
    css: ["critical", "collection", "facets-bar"].map((name) => load("assets/" + name + ".css")).join("\n"),
    scripts: Object.fromEntries(["collection", "grid-view", "collection-banner-video"].map((name) =>
      ["/assets/" + name + ".js", load("assets/" + name + ".js")])),
  };
}
const current = themeFiles(read);
function section({ local = {}, custom = {}, picture = null, index = 1, location = "template", enabled = true,
  height = "medium", count = 12, theme = {} } = {}, { template } = current) {
  const section = { id: "main", location, index, settings: {
    ...defaults(schema.settings), ...set(0), show_collection_image: enabled, banner_height: height, ...local,
  } };
  const collection = {
    id: 21, handle: "t-shirt", title: "Tees &amp; shirts", image: picture, featured_image: image("first-product"),
    metafields: { custom }, products_count: count, all_products_count: 12, products: [{ title: "Tee", price: 2000 }],
    sort_options: [{ name: "Popular", value: "best-selling" }, { name: "Price", value: "price-ascending" }],
    filters: [{ type: "list", label: "Colour", active_values: [], values: [
      { label: "Blue", value: "blue", param_name: "filter.v.option.color", count: 3 },
    ] }],
  };
  return liquid.renderSync(template, {
    section, collection, settings: { ...settings, ...theme }, paginate: pagination(1, [1, 2], { pages: 2 }),
  });
}
function documentHtml(options, files) {
  const vars = render("snippets/css-variables.liquid", { settings: { ...settings, ...options.theme } });
  return `<!doctype html><html><head><meta charset="utf-8">${vars}<style>${files.css}</style></head>
    <body><div class="shopify-section">${section(options, files)}</div></body></html>`;
}

async function open(t, width, options = {}, mode = "normal", files = current) {
  const requests = [];
  const controlled = mode !== "native" && mode !== "noscript";
  // A native media backend can fetch the source even with a controlled play promise.
  // Reserve the unreachable host for explicit network failures and script-free pages.
  const server = files.origin || (controlled && new URL(await clipPage(t, { requests })).origin);
  const origin = server || "https://banner.test";
  const page = await browser.newPage({ viewport: { width, height: 900 }, javaScriptEnabled: mode !== "noscript",
    reducedMotion: mode === "reduce" ? "reduce" : "no-preference" });
  page.setDefaultTimeout(3500);
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  t.after(async () => {
    await page.close();
    assert.deepEqual(errors, []);
  });
  // Deterministic play promises for policy and timing tests. "native" leaves playback to the browser.
  if (controlled) await page.addInitScript((mode) => {
    window.plays = [];
    window.pending = [];
    const media = HTMLMediaElement.prototype;
    Object.defineProperty(media, "paused", { get() { return !this.running; } });
    Object.defineProperty(media, "currentTime", {
      get() { return this.time || 0; }, set(value) { this.time = value; },
    });
    media.play = function () {
      window.plays.push(this.querySelector("source").getAttribute("src"));
      if (mode === "blocked" && window.plays.length === 1) return Promise.reject(new DOMException("", "NotAllowedError"));
      this.running = true;
      if (mode === "pending") return new Promise((resolve, reject) => window.pending.push({ resolve, reject }));
      return Promise.resolve();
    };
    media.pause = function () {
      this.running = false;
    };
  }, mode);
  const fixture = { page, requests, options, fresh: null };
  await page.route(origin + "/**", (route) => {
    const url = new URL(route.request().url());
    const name = url.pathname;
    if (name.startsWith("/assets/")) return route.fulfill({ contentType: "text/javascript", body: files.scripts[name] });
    if (/\.(jpg|mp4|m3u8)$/.test(name)) {
      if (server && name.endsWith(".mp4")) return route.continue();
      requests.push(name + url.search);
      if (!name.endsWith(".jpg")) return route.abort();
      const [width, height] = name === "/tall.jpg" ? [1122, 1402] : [600, 400];
      return route.fulfill({ contentType: "image/svg+xml",
        body: `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}"><rect width="100%" height="100%" fill="green"/></svg>` });
    }
    const body = url.searchParams.has("section_id")
      ? section({ ...fixture.options, index: null, location: null, count: 3, ...fixture.fresh })
      : documentHtml(fixture.options, files);
    return route.fulfill({ contentType: "text/html", body });
  });
  await page.goto(origin + "/collections/t-shirt");
  return fixture;
}

async function sample(page) {
  return page.evaluate(({ banner, toggle }) => {
    const host = document.querySelector(banner);
    const rect = host?.getBoundingClientRect();
    const button = document.querySelector(toggle);
    const img = host?.querySelector("img");
    const shown = (el) => !!el?.getClientRects().length && getComputedStyle(el).visibility === "visible" &&
      getComputedStyle(el).opacity !== "0";
    const film = [...(host?.querySelectorAll("video") || [])].find(shown);
    return {
      box: rect && [rect.x, rect.y + scrollY, rect.width, rect.height, getComputedStyle(host).marginBottom],
      header: document.querySelector(".valor-collection__header").getBoundingClientRect().top + scrollY,
      action: shown(button) ? button.getAttribute("aria-label") : null,
      film: shown(film) ? film.querySelector("source").getAttribute("src") : null,
      still: shown(img) ? new URL(img.currentSrc).pathname : null,
      plays: window.plays,
    };
  }, { banner, toggle });
}

const legacy = {
  none: {}, ordinary: { picture: ordinary }, desktop: { local: set(1) }, mobile: { local: set(4) },
  pair: { local: set(5) }, mixed: { local: set(4), picture: ordinary },
};
async function existingCases(t, files, mode) {
  const rows = [];
  for (const width of widths) {
    const fixture = await open(t, width, {}, mode, files);
    for (const [name, options] of Object.entries(legacy)) {
      fixture.options = options;
      fixture.requests.length = 0;
      await fixture.page.reload();
      if (mode === "native") await frames(fixture.page);
      rows.push({ name, width, ...await sample(fixture.page), requests: [...fixture.requests] });
    }
    await fixture.page.close();
  }
  return rows;
}

test("existing banner cases keep the box, header position, active file and play control", async (t) => {
  const rows = await existingCases(t, current, "normal");
  const base = process.env.VALOR_BANNER_BASE;
  if (base) {
    assert.match(base, /^[0-9a-f]{7,40}$/);
    const previous = themeFiles((name) => require("node:child_process").execFileSync("git", ["show", base + ":" + name],
      { cwd: path.resolve(__dirname, ".."), encoding: "utf8" }));
    const before = await existingCases(t, previous, "normal");
    const nativeBefore = await existingCases(t, previous, "native");
    const nativeAfter = await existingCases(t, current, "native");
    const name = "valor-banner-" + base + "-" + process.env.VALOR_BROWSER + ".json";
    fs.writeFileSync(path.join(os.tmpdir(), name), JSON.stringify({ before, after: rows, nativeBefore, nativeAfter }, null, 2));
    const layout = ({ box, header, action, film, plays }) => ({ box, header, action, film, plays });
    assert.deepEqual(rows.map(layout), before.map(layout));
    for (const [i, row] of nativeAfter.entries()) {
      const movies = (sample) => [...new Set(sample.requests.filter((r) => r.endsWith(".mp4")))];
      assert.deepEqual(movies(row), movies(nativeBefore[i]), row.name + " " + row.width);
      const pictures = (sample) => sample.requests.filter((r) => r.includes(".jpg"));
      assert.deepEqual(pictures(row), pictures(rows[i]), row.name + " " + row.width);
      if (["none", "ordinary"].includes(row.name)) assert.deepEqual(row.requests, nativeBefore[i].requests);
    }
  }
  for (const row of rows) {
    const phone = row.width < 750;
    const portrait = phone && ["mobile", "pair", "mixed"].includes(row.name);
    const still = row.name === "ordinary" || (row.name === "mixed" && !phone);
    const film = row.name !== "none" && !still;
    assert.equal(row.action, film ? "Pause video" : null);
    assert.deepEqual(row.plays, film ? [portrait || row.name === "mobile" ? "/m-1080.mp4" : "/d-1080.mp4"] : []);
    if (!row.box) {
      assert.equal(row.name, "none");
      assert.deepEqual(row.requests, []);
      continue;
    }
    assert.ok(Math.abs(row.box[3] - row.box[2] / (portrait ? 0.563 : 3)) < 1);
    assert.equal(row.box[4], "24px");
    const selected = still ? "/ordinary.jpg" : portrait || row.name === "mobile" ? "/m-preview.jpg" : "/d-preview.jpg";
    assert.deepEqual(row.requests.filter((url) => url !== row.film).map((url) => url.split("?")[0]), [selected], JSON.stringify(row));
    assert.equal(row.film, film ? row.plays[0] : null);
  }
});

test("the banner group explains both sets, order, compatibility and paired stills", () => {
  const group = schema.settings.slice(schema.settings.findIndex((s) => s.content === "Banner"),
    schema.settings.findIndex((s) => s.content === "Header"));
  const text = group.map((s) => s.info || s.content).join(" ");
  assert.equal(setting("show_collection_image").default, false);
  assert.match(setting("banner_height").visible_if, /section.settings.show_collection_image/);
  for (const [i, key] of slots.entries()) {
    const field = setting(key);
    assert.ok(group.includes(field), key);
    assert.equal(field.type, i % 2 ? "image_picker" : "video");
    assert.equal(field.visible_if, undefined);
    assert.ok(field.info.includes("custom." + key));
    if (i % 2) {
      assert.match(field.info, /File \(images\)/);
      assert.equal(field.label, i === 1 ? "Banner image" : "Mobile image");
    }
  }
  assert.match(setting("banner_image_mobile").info, /crop/i);
  assert.match(setting("banner_image_mobile").info, /whole/i);
  for (const phrase of [/whole set/i, /computer/i, /phone/i, /still/i, /only.*mobile video/i, /collection picture/i])
    assert.match(text, phrase);
});

// The index is the mask of video, picture, mobile video, mobile picture.
// Each cell names the first still and, if present, the moving file.
const choices = [
  ["ordinary", "ordinary"], ["d-preview d", "d-preview d"], ["wide", "wide"], ["wide d", "wide d"],
  ["ordinary", "m-preview m"], ["d-preview d", "m-preview m"], ["wide", "m-preview m"], ["wide d", "m-preview m"],
  ["tall", "tall"], ["d-preview d", "tall"], ["wide", "tall"], ["wide d", "tall"],
  ["tall m", "tall m"], ["d-preview d", "tall m"], ["wide", "tall m"], ["wide d", "tall m"],
];
for (const owner of ["collection", "section"]) {
  test(owner + " slots resolve all 16 combinations without borrowing from another set", async (t) => {
    const page = await browser.newPage();
    t.after(() => page.close());
    for (const [mask, expected] of choices.entries()) {
      const options = owner === "collection" && mask ? { custom: own(set(mask)), local: set(15, "foreign-") }
        : { local: set(mask) };
      const html = section({ ...options, picture: ordinary });
      assert.equal(html.includes("collection-banner-video.js"), !!(mask & 5), String(mask));
      const actual = await page.evaluate(({ html, banner }) => {
        const inert = document.createElement("template");
        inert.innerHTML = html;
        const el = inert.content.querySelector(banner);
        const pictures = el.querySelectorAll("picture img");
        const desktop = el.querySelector("picture source");
        const videos = el.querySelectorAll("template");
        const chosen = (screen) => {
          const image = (screen === "desktop" && desktop) || pictures[0];
          const still = image?.srcset.trim().split(".jpg")[0].slice(1);
          const movie = [...videos].find((item) => item.hasAttribute("data-" + screen));
          const source = movie?.content.querySelector("source").getAttribute("src").slice(1).split("-1080")[0];
          return [still, source].filter(Boolean).join(" ");
        };
        return [chosen("desktop"), chosen("mobile"), pictures.length, !!desktop, videos.length];
      }, { html, banner });
      assert.deepEqual(actual, [...expected, 1, expected[0].split(" ")[0] !== expected[1].split(" ")[0],
        Number(!!(mask & 1)) + Number(!!(mask & 4))], owner + " " + mask);
    }
  });
}
test("wrong, list, generic and deleted files cannot claim a set or fill a slot", () => {
  const local = set(15);
  const invalid = {
    banner_video: reference(image("wrong")),
    banner_video_mobile: reference(null),
    banner_image: reference(video("wrong")),
    banner_image_mobile: { type: "list.file_reference", value: [image("wrong")] },
  };
  const clean = section({ local });
  for (const bad of [invalid, { banner_image: reference({ media_type: "generic_file", preview_image: ordinary }) },
    { banner_image: { type: "string", value: image("wrong") } },
    { banner_video: { type: "list.file_reference", value: video("wrong") } }])
    assert.equal(section({ local, custom: bad }), clean);
  assert.equal(section({ local, custom: { ...invalid, banner_image_mobile: reference(ordinary) } }),
    section({ local: { banner_image_mobile: ordinary } }));
});
test("off or empty emits no banner, gap, player or first-product substitute", () => {
  for (const result of [section(), section({ enabled: false, custom: own(set(15)), picture: ordinary })])
    assert.doesNotMatch(result, /valor-collection__banner|collection-banner-video|first-product/);
});
test("one responsive image has priority only in the first template section and sizes follow the grid", () => {
  const local = set(10);
  for (const [index, location, early] of [[1, "template", true], [2, "template", false], [1, "footer", false], [null, null, false]]) {
    const body = section({ local, index, location });
    const img = body.match(/<picture\b[\s\S]*?(<img\b[^>]+>)/)?.[1];
    assert.ok(img);
    assert.ok(img.includes('loading="' + (early ? "eager" : "lazy") + '"'));
    assert.ok(img.includes('fetchpriority="' + (early ? "high" : "auto") + '"'));
    assert.match(img, /width="1122"\s+height="1402"/);
    assert.match(body, /<source\s+media="\(min-width: 750px\)"[^>]*width="1672"\s+height="941"/);
    for (const tag of body.match(/<(?:img|source)\b[^>]+(?:wide|tall)[^>]+>/g)) {
      assert.match(tag, /600w,[^>]+1000w/);
      assert.match(tag, /sizes="[^"]*75rem[^"]*40px/);
    }
    assert.match(img, /sizes="[^"]*32px/);
  }
  const full = section({ local, theme: { max_page_width: "100%", min_page_margin: 37, min_page_margin_mobile: 0 } });
  assert.match(full, /sizes="[^"]*0px[^"]*74px/);
  assert.doesNotMatch(full, /sizes="[^"]*(?:100%|\drem)/);
});

const frames = (page) => page.evaluate(() => new Promise((resolve) =>
  requestAnimationFrame(() => requestAnimationFrame(() => resolve()))));
const resize = async (page, width, still) => {
  await page.setViewportSize({ width, height: 900 });
  await frames(page);
  // The player can switch while currentSrc still names the previous file or is empty.
  await page.waitForFunction(({ banner, still }) => {
    const img = document.querySelector(banner + " picture img");
    return img?.complete && img.naturalWidth > 0 && img.currentSrc && new URL(img.currentSrc).pathname === still;
  }, { banner, still });
};
const all = { custom: own(set(15)) };
// The playback tests wait for the video itself once the deferred scripts have run.
const playbackWait = { timeout: 10000 };
const reloadForPlayback = (page) => page.reload({ waitUntil: "domcontentloaded", ...playbackWait });
for (const width of [390, 1280]) {
  test("a delayed MP4 starts without input on repeated cold loads at " + width, async (t) => {
    const requests = [];
    const base = await clipPage(t, { delay: 180, requests });
    const files = { ...current, origin: new URL(base).origin };
    const { page } = await open(t, width, all, "native", files);
    const movie = width < 750 ? "/m-1080.mp4" : "/d-1080.mp4";
    for (let load = 1; load <= 3; load++) {
      if (load > 1) {
        requests.length = 0;
        await reloadForPlayback(page);
      }
      await page.waitForFunction(() => {
        const video = document.querySelector("valor-banner-video video");
        return video && !video.paused && video.currentTime > 0.05 && video.hasAttribute("data-frame");
      }, null, { timeout: 5000 });
      const state = await sample(page);
      assert.equal(state.action, "Pause video");
      assert.equal(state.film, movie);
      assert.deepEqual([...new Set(requests)], [movie]);
    }
  });
}

test("a late source error from the template cannot cancel a real pending start", async (t) => {
  const base = await clipPage(t, { delay: 250 });
  const { page } = await open(t, 390, all, "native", { ...current, origin: new URL(base).origin });
  // Save the inert source before deferred scripts run. Deliver its queued error
  // during the next loadstart, independently of the browser's event timing.
  await page.addInitScript(() => {
    document.addEventListener("readystatechange", () => {
      if (document.readyState !== "interactive") return;
      const source = document.querySelector("template[data-mobile]").content.querySelector("source");
      document.addEventListener("loadstart", (event) => {
        if (!event.target.matches("valor-banner-video video")) return;
        source.dispatchEvent(new Event("error"));
        window.sentOldError = true;
      }, true);
    });
  });
  await reloadForPlayback(page);
  await page.waitForFunction(() => window.sentOldError, null, playbackWait);
  await page.waitForFunction(() => document.querySelector("video").readyState >= 2, null, playbackWait);
  assert.equal((await sample(page)).action, "Pause video");
  await page.waitForFunction(() => document.querySelector("video").currentTime > 0.05);
});

for (const mode of ["normal", "reduce", "noscript", "blocked", "native"]) {
  test(mode + " cold pages request only the matching still and activate at most the visible film", async (t) => {
    for (const width of widths) {
      const phone = width < 750;
      const { page, requests } = await open(t, width, all, mode);
      if (mode !== "noscript") await frames(page);
      const still = phone ? "/tall.jpg" : "/wide.jpg";
      const movie = phone ? "/m-1080.mp4" : "/d-1080.mp4";
      const idle = mode === "reduce" || mode === "noscript";
      assert.deepEqual(requests.filter((r) => r.includes(".jpg")).map((s) => s.split("?")[0]), [still], width + " " + requests);
      assert.ok(requests.every((url) => url.startsWith(still) || (!idle && url === movie)), requests.join(", "));
      assert.equal(await page.locator(banner + " video").count(), idle ? 0 : 1);
      if (mode === "native") await page.locator(toggle + '[data-playing="false"]').waitFor();
      const state = await sample(page);
      if (idle || mode === "blocked" || mode === "native") {
        assert.equal(state.still, still);
        assert.equal(state.action, mode === "noscript" ? null : "Play video");
      }
      if (mode === "normal") {
        assert.equal(state.film, movie);
        assert.equal(state.action, "Pause video");
        assert.deepEqual(state.plays, [movie]);
      }
      if (!idle) {
        const flags = await page.locator(banner + " video").evaluate((el) => [
          el.muted, el.loop, el.playsInline, el.preload, el.autoplay, el.controls, el.hasAttribute("poster"), !!el.querySelector("img"),
          el.querySelector("source").getAttribute("type"), el.getAttribute("aria-hidden"),
        ]);
        assert.deepEqual(flags, [true, true, true, "none", false, false, false, false, "video/mp4", "true"]);
      }
      if (mode === "reduce" || mode === "blocked") {
        await page.click(toggle);
        const playing = await sample(page);
        assert.equal(playing.film, movie);
        assert.equal(playing.action, "Pause video");
        assert.deepEqual(playing.box, state.box);
      }
    }
  });
}

test("no script exposes just the chosen description, including a still's text and the title fallback", async (t) => {
  for (const [options, wide, tall] of [
    [all, 'Sea & "sky"', "Snow"],
    [{ local: { banner_image: image("blank") } }, "Tees & shirts", "Tees & shirts"],
    [{ local: set(9) }, null, "Snow"],
    [legacy.mixed, "Ordinary", null],
  ]) {
    const { page } = await open(t, 750, options, "noscript");
    for (const [width, label] of [[750, wide], [749, tall]]) {
      await page.setViewportSize({ width, height: 900 });
      const exposed = page.locator(banner).getByRole("img");
      assert.equal(await exposed.count(), label ? 1 : 0);
      if (label) assert.equal(await page.locator(banner).getByRole("img", { name: label, exact: true }).count(), 1);
    }
  }
});

test("the phone picture stays whole alone and fills a different-shaped video frame at its focal point", async (t) => {
  for (const [options, ratio, fit, point] of [
    [{ local: set(10), height: "small" }, 1122 / 1402, "contain", "70% 10%"],
    [all, 0.563, "cover", "70% 10%"],
    [{ local: set(2), height: "large" }, 2, "cover", "20% 80%"],
    [{ local: set(6) }, 0.563, "contain", "50% 50%"],
  ]) {
    const { page } = await open(t, 390, options, "reduce");
    const geometry = async () => page.locator(banner + " picture img").evaluate((img) => {
      const style = getComputedStyle(img);
      return [img.clientWidth / img.clientHeight, style.objectFit, style.objectPosition];
    });
    const [shape, crop, focal] = await geometry();
    assert.ok(Math.abs(shape - ratio) < 0.02);
    assert.deepEqual([crop, focal], [fit, point]);
    if (options === all) {
      const still = page.locator(banner + " picture img");
      const sourceRatio = await still.evaluate((img) => img.naturalWidth / img.naturalHeight);
      assert.ok(Math.abs(sourceRatio - 0.8) < 0.01);
      const box = await still.boundingBox();
      assert.equal(box.width, 358);
      assert.equal(Math.round(box.height), 636);
    }
    await resize(page, 750, "/wide.jpg");
    const [desktop, cover, position] = await geometry();
    assert.ok(Math.abs(desktop - ({ small: 4, large: 2 }[options.height] || 3)) < 0.02);
    assert.deepEqual([cover, position], ["cover", "20% 80%"]);
  }
});

test("video without a preview never borrows a different slot's picture", async (t) => {
  const local = { ...set(9), banner_video: { ...video("unseen"), preview_image: null } };
  const { page, requests } = await open(t, 1280, { local }, "reduce");
  assert.deepEqual(requests, []);
  assert.equal(await page.locator(banner + " img").evaluate((el) => el.naturalWidth), 1);
  assert.equal((await sample(page)).action, "Play video");
  await resize(page, 390, "/tall.jpg");
  assert.equal((await sample(page)).action, null);
  assert.equal(requests.length, 1);
});

test("a missing mobile preview leaves the phone empty and both missing previews need no picture", async (t) => {
  const film = { ...video("no-preview", true), preview_image: null };
  const local = { banner_video_mobile: film, banner_image: ordinary };
  const { page, requests } = await open(t, 390, { local }, "reduce");
  assert.deepEqual(requests, []);
  assert.equal(await page.locator(banner + " img").evaluate((el) => el.naturalWidth), 1);
  await resize(page, 750, "/ordinary.jpg");
  assert.equal((await sample(page)).action, null);
  const html = section({ local: { banner_video: film } });
  assert.doesNotMatch(html, /<picture/);
  assert.match(html, /data-banner-video-toggle/);
});

test("the same movie in both slots plays once and uses each slot's still and shape", async (t) => {
  const local = set(15);
  local.banner_video_mobile = local.banner_video;
  const { page } = await open(t, 390, { local });
  assert.equal(await page.locator(banner + " template").count(), 1);
  const a = await sample(page);
  assert.ok(Math.abs(a.box[2] / a.box[3] - 1.775) < 0.01);
  await resize(page, 1440, "/wide.jpg");
  const b = await sample(page);
  assert.deepEqual(b.plays, ["/d-1080.mp4"]);
  assert.ok(Math.abs(b.box[2] / b.box[3] - 3) < 0.01);
});

test("pause retains the frame and focus, survives a switch and reuses the activated movie on return", async (t) => {
  const { page } = await open(t, 1440, all);
  // Keep the new picture in flight while the player switches screens.
  await page.route("**/*.jpg*", async (route) => {
    await new Promise((resolve) => setTimeout(resolve, 400));
    await route.fallback();
  });
  await page.locator(toggle).focus();
  await page.keyboard.press("Space");
  const paused = await sample(page);
  assert.equal(paused.film, "/d-1080.mp4");
  assert.equal(paused.action, "Play video");
  assert.equal(await page.locator(toggle).evaluate((b) => b.matches(":focus-visible") && getComputedStyle(b).outlineStyle !== "none"), true);
  await page.evaluate(() => { window.desktopFilm = document.querySelector("video"); });
  await resize(page, 390, "/tall.jpg");
  const phone = await sample(page);
  assert.equal(phone.still, "/tall.jpg");
  assert.deepEqual(phone.plays, ["/d-1080.mp4"]);
  await page.click(toggle);
  assert.equal((await sample(page)).film, "/m-1080.mp4");
  await resize(page, 1440, "/wide.jpg");
  const back = await sample(page);
  assert.equal(back.film, "/d-1080.mp4");
  assert.deepEqual(back.plays, ["/d-1080.mp4", "/m-1080.mp4", "/d-1080.mp4"]);
  assert.equal(await page.evaluate(() => [...document.querySelectorAll("video")].every((v) => v.paused === (v !== window.desktopFilm))), true);
});

test("a pending start can be paused, and late completion leaves its still and Play intact", async (t) => {
  const { page } = await open(t, 1440, all, "pending");
  const pending = await sample(page);
  assert.equal(pending.still, "/wide.jpg");
  assert.equal(pending.film, null);
  assert.equal(pending.action, "Pause video");
  await page.click(toggle);
  await page.evaluate(() => window.pending[0].resolve());
  const paused = await sample(page);
  assert.equal(paused.film, null);
  assert.equal(paused.action, "Play video");
  await page.click(toggle);
  await page.evaluate(() => window.pending[1].resolve());
  assert.equal((await sample(page)).film, "/d-1080.mp4");
});

test("an obsolete success or refusal cannot change the active film, and a media error restores the still", async (t) => {
  const { page } = await open(t, 1440, all, "pending");
  assert.equal((await sample(page)).still, "/wide.jpg");
  await resize(page, 390, "/tall.jpg");
  await resize(page, 1440, "/wide.jpg");
  await page.evaluate(() => window.pending[0].resolve());
  assert.equal((await sample(page)).still, "/wide.jpg");
  await page.evaluate(() => window.pending[2].resolve());
  await page.evaluate(() => window.pending[1].reject(new DOMException("", "AbortError")));
  const live = await sample(page);
  assert.equal(live.action, "Pause video");
  assert.equal(live.film, "/d-1080.mp4");
  await page.evaluate(() => document.querySelector("video:not([hidden])").dispatchEvent(new Event("error")));
  const failed = await sample(page);
  assert.equal(failed.still, "/wide.jpg");
  assert.equal(failed.action, "Play video");
  await page.click(toggle);
  await page.evaluate(() => window.pending[3].resolve());
  assert.equal((await sample(page)).film, "/d-1080.mp4");
});

test("moving into picture mode stops playback and hides the control, moving back resumes", async (t) => {
  const { page } = await open(t, 750, { local: set(9) });
  await resize(page, 749, "/tall.jpg");
  assert.equal(await page.locator("video").evaluate((el) => el.paused), true);
  const phone = await sample(page);
  assert.equal(phone.action, null);
  assert.equal(phone.still, "/tall.jpg");
  await resize(page, 750, "/d-preview.jpg");
  assert.equal((await sample(page)).action, "Pause video");
});

async function refresh(page, action = "sort") {
  await page.evaluate(() => {
    window.refreshed = false;
    document.addEventListener("valor:collection:refreshed", () => { window.refreshed = true; }, { once: true });
  });
  if (action === "filter") await page.locator('[data-facets] input[type="checkbox"]').first().evaluate((el) => el.click());
  if (action === "sort") await page.locator("[data-collection-sort]").first().evaluate((el) => {
    el.value = "price-ascending";
    el.dispatchEvent(new Event("change", { bubbles: true }));
  });
  if (action === "next") await page.locator(".valor-pagination a").last().click();
  if (action === "back") await page.goBack();
  await page.waitForFunction(() => window.refreshed);
  await frames(page);
  const query = new URL(page.url()).searchParams;
  if (action === "filter") assert.equal(query.get("filter.v.option.color"), "blue");
  if (action === "sort" || action === "back") assert.equal(query.get("sort_by"), "price-ascending");
  if (action === "next") assert.equal(query.get("page"), "2");
  assert.equal(await page.locator("valor-collection").getAttribute("data-results-count"), "3");
}

for (const state of ["playing", "paused", "pictures", "ordinary"]) {
  test("filter, sort, next and Back keep the " + state + " banner continuously connected", async (t) => {
    const options = state === "pictures" ? { local: set(10) } : state === "ordinary" ? legacy.ordinary : all;
    const { page, requests } = await open(t, 1440, options);
    if (state === "paused") await page.click(toggle);
    await page.evaluate((selector) => {
      window.saved = document.querySelector(selector);
      window.view = document.querySelector("valor-view-event");
      window.film = window.saved.querySelector("video");
      if (window.film) window.film.currentTime = 7;
      window.moves = 0;
      new MutationObserver((rows) => {
        for (const row of rows)
          for (const node of [...row.removedNodes, ...row.addedNodes])
            if (node.matches?.(selector) || node.contains(window.saved)) window.moves++;
      }).observe(document.querySelector("valor-collection"), { childList: true });
    }, banner);
    const start = await sample(page);
    // Byte ranges for the active movie can arrive after page load. Count its
    // starts in sample(). Keep every picture and any other movie in the log.
    const otherRequests = () => requests.filter((url) => url !== start.plays[0]);
    const initial = otherRequests();
    for (const action of ["filter", "sort", "next", "back"]) {
      await refresh(page, action);
      const kept = await page.evaluate((selector) => [
        window.saved === document.querySelector(selector), window.moves, window.view === document.querySelector("valor-view-event"),
        window.film === window.saved.querySelector("video"), window.film?.currentTime, window.film?.paused,
      ], banner);
      const movie = state === "playing" || state === "paused";
      assert.deepEqual(kept, [true, 0, true, true, movie ? 7 : undefined, movie ? state === "paused" : undefined], action);
      assert.deepEqual(await sample(page), start, action);
      assert.deepEqual(otherRequests(), initial, action);
    }
    assert.ok(!page.url().includes("page=2"));
  });
}

test("effective image, preview, ratio, alt, focal point and height change the key, rendering position does not", () => {
  const key = (options) => section(options).match(/data-banner-key="([^"]+)"/)?.[1];
  const local = set(9);
  const base = key({ local });
  assert.ok(base);
  assert.equal(key({ local, index: null, location: null }), base);
  assert.equal(key({ local, picture: ordinary }), base);
  for (const options of [
    { local, height: "small" },
    { local, theme: { min_page_margin: 70 } },
    { local: { ...local, banner_video: { ...local.banner_video, preview_image: ordinary } } },
    { local: { ...local, banner_image_mobile: image("other", true) } },
    ...[{ alt: "Other" }, { presentation: { focal_point: "0% 50%" } }, { aspect_ratio: 1.5 }].map((changes) =>
      ({ local: { ...local, banner_image_mobile: { ...local.banner_image_mobile, ...changes } } })),
  ]) assert.notEqual(key(options), base);
  assert.notEqual(key(legacy.mixed), key({ ...legacy.mixed, picture: image("other") }));
});

test("a changed banner replaces the old one once, starts the first player on demand and can disappear", async (t) => {
  const fixture = await open(t, 1440, legacy.ordinary);
  const { page } = fixture;
  await page.evaluate((selector) => {
    window.added = 0;
    new MutationObserver((rows) => {
      for (const row of rows)
        for (const node of row.addedNodes) if (node.matches?.(selector)) window.added++;
    }).observe(document.querySelector("valor-collection"), { childList: true });
  }, banner);
  fixture.fresh = all;
  await refresh(page);
  await page.waitForFunction(() => window.plays.length === 1);
  assert.equal((await sample(page)).film, "/d-1080.mp4");
  assert.equal(await page.evaluate(() => window.added), 1);
  fixture.fresh = { enabled: false };
  await refresh(page);
  assert.equal(await page.locator(banner).count(), 0);
  assert.equal(await page.evaluate(() => window.added), 1);
});

test("the filter drawer says that it opens before it is open: what plays on the page can stop first", async (t) => {
  const { page } = await open(t, 390, all);
  const result = await page.evaluate(() => {
    const collection = document.querySelector("valor-collection");
    const seen = [];
    document.addEventListener("valor:overlay:open", (event) => {
      seen.push({
        overlay: event.detail && event.detail.overlay,
        openAlready: collection.hasAttribute("data-drawer-open"),
      });
    });
    collection._openDrawer();
    return { seen, open: collection.hasAttribute("data-drawer-open") };
  });
  assert.deepEqual(result, { seen: [{ overlay: "filter-drawer", openAlready: false }], open: true });
});
