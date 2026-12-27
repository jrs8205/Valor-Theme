const { test } = require("node:test");
const assert = require("node:assert/strict");
const { markup, render, schemaLabel, settings, sectionPages, themeSettings } = require("./section-render.cjs");
const { read } = require("./footer-fixture.cjs");
const { main, featured, names, sample, schemas, section, pageHtml } = require("./product-fixture.cjs");
const { checkLoop, checkReopen, imageUrl, localViewer } = require("./media-fixture.cjs");
const open = sectionPages(5000, false);
const widths = [390, 750, 800, 990, 1280, 1440];

function gallery(name, local = {}, theme = settings, options = {}) {
  const product = sample();
  const image = product.featured_media;
  Object.assign(image, { id: 501, media_type: "image" });
  product.media = [image, { ...image, id: 502 }, { ...image, id: 503, media_type: "model" }];
  product.selected_or_first_available_variant.store_availabilities = [{ pick_up_enabled: true }];
  return section(name, { types: ["pickup_availability"], product, local, extra: { settings: theme }, ...options });
}

function locations(count = 1, available = true, name = "Helsinki", translations = {}) {
  return markup("pickup-availability", { id: "response" }, { translations, product_variant: {
    product: sample(), store_availabilities: Array.from({ length: count }, () =>
      ({ location: { name }, pick_up_enabled: true, available, pick_up_time: "Ready in one hour" })),
  } });
}

function viewer(theme = settings) {
  return "<style>" + read("assets/lightbox.css") + "</style>" + render("snippets/lightbox.liquid", { settings: theme });
}

test("both galleries inherit the theme indicator unless a store saved Counter or Progress", () => {
  const index = themeSettings.findIndex((f) => f.id === "gallery_enable_lightbox");
  assert.deepEqual(themeSettings.slice(index + 1, index + 3).map((f) => f.id), ["lightbox_counter_px", "lightbox_counter_px_mobile"]);
  assert.equal(settings.gallery_mobile_indicator, "counter");
  for (const name of names) {
    const fields = Object.fromEntries(schemas[name].settings.map((s) => [s.id, s]));
    assert.equal(fields.mobile_indicator.default, "default");
    assert.deepEqual(fields.mobile_indicator.options.map((o) => o.value), ["default", "counter", "progress"]);
    assert.equal(fields.gallery_counter_px.visible_if, undefined);
    assert.match(fields.gallery_counter_px_mobile.visible_if, /settings.gallery_mobile_indicator != 'progress'/);
    assert.equal(fields.lightbox_counter_px, undefined);
    assert.equal(fields.show_view_in_space.default, true);
    for (const id of ["view_in_space_px", "view_in_space_px_mobile", "view_in_space_text"])
      assert.equal(fields[id].visible_if, "{{ section.settings.show_view_in_space }}");
    for (const mode of ["counter", "progress"]) {
      const theme = { ...settings, gallery_mobile_indicator: mode };
      for (const value of ["initial", undefined, "default", "counter", "progress"]) {
        const markup = gallery(name, value === "initial" ? {} : { mobile_indicator: value }, theme);
        assert.equal(markup.match(/valor-product-media--mobile-indicator-(\w+)/)?.[1],
          ["counter", "progress"].includes(value) ? value : mode, name + " " + value);
      }
    }
  }
});

test("media actions put the position where the translation asks in both layouts", async (t) => {
  const page = await open(t);
  const product = sample();
  product.media = ["image", "model", "video"].map((media_type, id) => ({ ...product.featured_media, media_type, id: id + 1 }));
  const labels = (selector) => page.locator(selector).evaluateAll((buttons) => buttons.map((b) => b.ariaLabel));
  for (const translated of [false, true]) {
    const translations = translated ? {
      "accessibility.open_image": "{{ number }} open",
      "accessibility.show_model": "{{ number }} model",
      "accessibility.show_video": "{{ number }} video",
      "accessibility.show_image": "{{ number }} image",
    } : {};
    await page.setContent(section(main, { types: [], product, extra: { translations },
      local: { desktop_gallery_layout: "stacked", show_thumbnails: "on" } }));
    assert.deepEqual(await labels('button[data-media-type="image"]:not([data-thumb-for])'), Array(2).fill(translated ? "1 open" : "Open image 1"));
    assert.deepEqual(await labels("[data-thumb-for]"), translated
      ? ["1 image", "2 model", "3 video"] : ["Show image 1", "Show 3D model 2", "Show video 3"]);
  }
});

test("gallery, model, pickup and viewer defaults at six widths", async (t) => {
  const page = await open(t);
  const html = names.flatMap((name) => ["large", "medium", "small"].map((media_width) =>
    gallery(name, { media_width }, settings, { id: name + media_width }))).join("");
  await startPickup(page, html + viewer(), { 101: locations() });
  await page.waitForFunction(() => document.querySelectorAll("[data-pickup-open]").length === 6);
  await page.evaluate(() => {
    for (const host of document.querySelectorAll("valor-pickup-availability"))
      host.append(host.failureView.cloneNode(true));
    for (const counter of document.querySelectorAll("[data-gallery-counter]")) counter.textContent = "1 / 3";
    for (const button of document.querySelectorAll("[data-shopify-xr]")) button.removeAttribute("data-shopify-xr-hidden");
    document.querySelector("dialog.valor-lightbox").showModal();
    document.querySelector("[data-lightbox-counter]").textContent = "1 / 2";
  });
  const boxes = {};
  for (const width of widths) {
    await page.setViewportSize({ width, height: 900 });
    boxes[width] = await page.evaluate(() => {
      const measure = (el) => {
        const r = el.getBoundingClientRect(), s = getComputedStyle(el);
        return [r.x, r.y + scrollY, r.width, r.height, parseFloat(s.fontSize), s.lineHeight];
      };
      return Object.fromEntries(["[data-gallery-counter]", "[data-shopify-xr]", "[data-shopify-xr] svg",
        ".valor-pickup__preview", ".valor-pickup__preview-title", ".valor-pickup__preview-time", "[data-pickup-open]",
        ".valor-pickup__preview-text", "[data-pickup-refresh]", "[data-lightbox-counter]"].map((s) => [s, [...document.querySelectorAll(s)].map(measure)]));
    });
    for (const [selector, records] of Object.entries(boxes[width])) {
      assert.equal(records.length, selector.includes("lightbox") ? 1 : selector === ".valor-pickup__preview" ? 12 : 6, selector);
      const defaults = { "[data-gallery-counter]": 12, "[data-shopify-xr]": 16, "[data-lightbox-counter]": 13,
        ".valor-pickup__preview-title": 15, ".valor-pickup__preview-time": 13, "[data-pickup-open]": 13,
        ".valor-pickup__preview-text": 13, "[data-pickup-refresh]": 13 };
      if (defaults[selector]) assert.ok(records.every((r) => r[4] === defaults[selector]), selector);
    }
  }
  const label = process.env.VALOR_GALLERY_SNAPSHOT;
  if (label) {
    const file = "valor-gallery-" + process.env.VALOR_BROWSER + "-" + require("node:path").basename(label) + ".json";
    require("node:fs").writeFileSync(require("node:path").join(require("node:os").tmpdir(), file), JSON.stringify(boxes));
  }
});

const wording = "L'été & l'hiver \"bleu\" <ici>";
const font = (element) => element.evaluate((el) => parseFloat(getComputedStyle(el).fontSize));

async function setup(page, html, reverse = false) {
  await page.setContent(pageHtml(html, reverse));
  await page.addScriptTag({ content: read("assets/product-media-gallery.js") });
  await page.addScriptTag({ content: read("assets/lightbox.js") });
}

test("all four layouts count media at tablet widths, inherit Progress only on phones and keep the model independent", async (t) => {
  const page = await open(t);
  const theme = { ...settings, gallery_mobile_indicator: "progress" };
  const layouts = ["single", "stacked", "column", "two_columns"];
  const html = layouts.map((desktop_gallery_layout, i) => gallery(names[i % 2], {
    desktop_gallery_layout, mobile_indicator: i === 1 ? "counter" : "default",
    gallery_counter_px: 25 + i, gallery_counter_px_mobile: 15 + i,
    view_in_space_px: 32 + i, view_in_space_px_mobile: 19 + i,
    show_view_in_space: i !== 3, view_in_space_text: i === 0 ? "   " : "  " + wording + " ",
  }, theme, { id: "gallery" + i })).join("");
  await setup(page, html, true);
  assert.equal(await page.locator("[data-media-models]").count(), 4);
  assert.equal(await page.locator("[data-shopify-xr-hidden]").count(), 3);
  assert.equal(await page.locator("[data-shopify-xr] span").first().textContent(), "View in your space");
  assert.equal(await page.locator("[data-shopify-xr] span").nth(1).textContent(), wording);
  await page.evaluate(() => {
    document.documentElement.dir = "rtl";
    document.querySelectorAll("[data-shopify-xr]").forEach((el) => el.removeAttribute("data-shopify-xr-hidden"));
  });
  for (const width of [390, 750, 800, 990, 1280]) {
    const mobile = width < 750;
    await page.setViewportSize({ width, height: 900 });
    const data = await page.locator("valor-product-media").evaluateAll((galleries) => galleries.map((root) => {
      const counter = root.querySelector("[data-gallery-counter]");
      const button = root.querySelector("[data-shopify-xr]");
      const px = (el) => parseFloat(getComputedStyle(el).fontSize);
      return [counter.textContent, getComputedStyle(counter).unicodeBidi, px(counter), !!counter.offsetWidth,
        !!root.querySelector("[data-gallery-progress]").offsetWidth, button && px(button)];
    }));
    assert.deepEqual(data, layouts.map((layout, i) => ["1 / 3", "plaintext", (mobile ? 15 : 25) + i,
      mobile ? i === 1 : width < 990 || i === 0, mobile && i !== 1, i === 3 ? null : (mobile ? 19 : 32) + i]));
  }
});

test("one viewer counts only images from either gallery and resizes while open without an event override", async (t) => {
  const page = await open(t);
  await setup(page, names.map((name) => gallery(name)).join("") +
    viewer({ ...settings, lightbox_counter_px: 35, lightbox_counter_px_mobile: 17 }));
  const counter = page.locator("[data-lightbox-counter]");
  for (const i of [0, 1, 0]) {
    await page.setViewportSize({ width: 390, height: 900 });
    await page.locator("valor-product-media").nth(i).locator(".valor-product-media__main-item").first().click();
    assert.equal(await counter.innerText(), "1 / 2");
    assert.equal(await font(counter), 17);
    await page.locator("[data-lightbox-next]").click();
    await page.setViewportSize({ width: 750, height: 900 });
    assert.equal(await counter.innerText(), "2 / 2");
    assert.equal(await font(counter), 35);
    await page.locator("[data-lightbox-close]").click();
  }
  await page.evaluate(() => document.dispatchEvent(new CustomEvent("valor:lightbox:open", {
    detail: { images: [{ src: "single.jpg" }] },
  })));
  assert.equal(await counter.isVisible(), false);
  assert.equal(await page.locator("dialog button:visible").count(), 1);
  await page.keyboard.press("ArrowLeft");
  assert.equal(await counter.textContent(), "1 / 1");
  assert.equal(await page.locator("[data-lightbox-close]").isVisible(), true);
});

async function pictures(t, dir, width = 1280) {
  const page = await open(t, { viewport: { width, height: 900 } });
  if (width === 1920) await localViewer(page);
  const product = sample();
  product.media = [1, 2, 3].map((id) => ({
    id, media_type: "image", preview_image: { ...product.featured_media.preview_image, alt: "Photo " + id },
  }));
  product.featured_media = product.media[0];
  await setup(page, section(main, {
    product, types: ["title"], local: { desktop_gallery_layout: "stacked" }, extra: { imageUrl },
  }) + viewer());
  await page.evaluate((dir) => { document.documentElement.dir = dir; }, dir);
  return { page, triggers: page.locator("[data-gallery-grid-item]") };
}

for (const dir of ["ltr", "rtl"]) {
  test("product viewer wraps by button, arrow key and swipe in " + dir, async (t) => {
    const { page, triggers } = await pictures(t, dir);
    await triggers.first().click();
    await checkLoop(page, dir);
  });
}

test("reopening from the gallery never paints the last opening's picture", async (t) => {
  const { page, triggers } = await pictures(t, "ltr", 1920);
  await checkReopen(page, triggers);
});

async function startPickup(page, html, replies) {
  await page.setContent(pageHtml(html));
  await page.evaluate((replies) => {
    window.fetch = async (url) => {
      const body = replies[url.match(/variants\/(\d+)/)[1]];
      return new Response(body, { status: body ? 200 : 503 });
    };
  }, replies);
  await page.addScriptTag({ content: read("assets/pickup-availability.js") });
}

function pickup(name, fields, local, extra) {
  return gallery(name, local, settings, { fields: { pickup_availability: fields }, ...extra });
}

test("pickup labels and type survive replacements, an unavailable location, failure and retry without sizing the sheet", async (t) => {
  const page = await open(t);
  const fields = { pickup_heading_px: 28, pickup_heading_px_mobile: 23, pickup_text_px: 24, pickup_text_px_mobile: 17,
    pickup_button_px: 26, pickup_button_px_mobile: 19, check_other_stores_text: wording + " 2", view_store_info_text: wording,
    refresh_text: "  " + wording + " 3 " };
  const translations = { "pickup_availability.view_store_info": wording + " FR", "pickup_availability.refresh": wording + " FR",
    "pickup_availability.check_other_stores": wording + " more" };
  const one = locations(1, true, wording, translations);
  await startPickup(page, pickup(main, fields) + pickup(featured, { view_store_info_text: "  " }, {},
    { extra: { settings, translations } }), { 101: one, 102: locations(2, true, wording, translations), 103: locations(1, false) });
  const hosts = page.locator("valor-pickup-availability");
  const host = hosts.first();
  const control = hosts.last();
  const update = async (target, id) => {
    await target.evaluate((el, id) => el.update({ available: true, id }), id);
    await page.waitForFunction(() => !document.querySelector("valor-pickup-availability[aria-busy]"));
  };
  const button = host.locator("[data-pickup-open]");
  await button.waitFor();
  assert.equal(await button.innerText(), wording);
  assert.equal(await host.locator(".valor-pickup__preview-title strong").innerText(), wording);
  assert.equal(await control.locator('[data-pickup-open="storeInfo"]').innerText(), wording + " FR");
  await update(control, 102);
  assert.equal(await control.locator('[data-pickup-open="otherStores"]').innerText(), wording + " more");
  for (const width of widths) {
    await page.setViewportSize({ width, height: 900 });
    const sizes = await hosts.evaluateAll((hosts) => hosts.map((el) =>
      [".valor-pickup__preview-title strong", ".valor-pickup__preview-time", "[data-pickup-open]", "[data-pickup-title]"]
        .map((s) => parseFloat(getComputedStyle(el.querySelector(s)).fontSize))));
    assert.deepEqual(sizes[0].slice(0, 3), width < 750 ? [23, 17, 19] : [28, 24, 26]);
    assert.deepEqual(sizes[1].slice(0, 3), [15, 13, 13]);
    assert.equal(sizes[0][3], sizes[1][3]);
  }
  await update(host, 102);
  assert.equal(await button.innerText(), wording + " 2");
  assert.equal(await font(button), 26);
  await button.click();
  assert.equal(await host.locator("dialog").isVisible(), true);
  await update(host, 103);
  assert.equal(await host.locator("dialog").isVisible(), false);
  assert.match(await host.locator(".valor-pickup__preview-title").innerText(), /unavailable/);
  assert.equal(await button.innerText(), wording);
  await update(host, 104);
  const refresh = host.locator("[data-pickup-refresh]");
  assert.equal(await refresh.innerText(), wording + " 3");
  for (const width of [750, 390]) {
    await page.setViewportSize({ width, height: 900 });
    assert.equal(await font(refresh), width < 750 ? 19 : 26);
    assert.equal(await font(host.locator(".valor-pickup__preview-text")), width < 750 ? 17 : 24);
  }
  await page.evaluate((html) => { window.fetch = async () => new Response(html); }, one);
  await refresh.click();
  await button.waitFor();
  assert.equal(await button.innerText(), wording);
  assert.equal(await font(button), 19);
  assert.equal(await control.locator("[data-pickup-open]").innerText(), wording + " more");
  await control.evaluate((el) => el.showFailure());
  assert.equal(await control.locator("[data-pickup-refresh]").innerText(), wording + " FR");
});

test("large model and pickup text wraps, counters keep navigation clear in narrow views and both directions", async (t) => {
  const page = await open(t);
  const word = "Averylongwordwithoutanybreaks";
  const pair = (key, n) => ({ [key + "_px"]: n, [key + "_px_mobile"]: n });
  for (const n of [8, 40, 108]) {
    const local = { ...pair("gallery_counter", n), ...pair("view_in_space", n), view_in_space_text: word, media_width: "large" };
    const fields = { ...pair("pickup_heading", n), ...pair("pickup_text", n), ...pair("pickup_button", n),
      view_store_info_text: word, refresh_text: word };
    await startPickup(page, pickup(main, fields, local) + pickup(featured, fields, local) +
      viewer(pair("lightbox_counter", n)), { 101: locations(1, true, word) });
    await page.locator("[data-pickup-open]").first().waitFor();
    await page.evaluate(() => {
      document.querySelectorAll("[data-shopify-xr]").forEach((el) => el.removeAttribute("data-shopify-xr-hidden"));
      document.querySelectorAll("[data-gallery-counter]").forEach((el) => { el.textContent = "1 / 3"; });
      document.querySelectorAll("valor-pickup-availability")[1].showFailure();
      document.querySelector(".valor-lightbox").showModal();
      document.querySelector("[data-lightbox-counter]").textContent = "1 / 2";
    });
    for (const width of [320, 390, 750, 800, 990, 1280]) {
      await page.setViewportSize({ width, height: 900 });
      for (const dir of ["ltr", "rtl"]) {
        const bad = await page.evaluate((dir) => {
          document.documentElement.dir = dir;
          const errors = [];
          for (const el of document.querySelectorAll("product-info, [data-pickup-preview], [data-shopify-xr], [data-gallery-counter], [data-lightbox-counter]")) {
            if (el.scrollWidth > el.clientWidth + 1) errors.push([el.className, el.scrollWidth, el.clientWidth]);
          }
          for (const gallery of document.querySelectorAll("valor-product-media")) {
            const count = gallery.querySelector("[data-gallery-counter]").getBoundingClientRect();
            for (const el of gallery.querySelectorAll("[data-gallery-prev], [data-gallery-next], .valor-product-media__zoom-hint")) {
              const r = el.getBoundingClientRect();
              if (r.width && r.left < count.right && r.right > count.left && r.top < count.bottom && r.bottom > count.top)
                errors.push([el.className, count.height]);
            }
          }
          const counter = document.querySelector("[data-lightbox-counter]").getBoundingClientRect();
          for (const button of document.querySelectorAll(".valor-lightbox button")) {
            const b = button.getBoundingClientRect();
            if (b.left < counter.right && b.right > counter.left && b.top < counter.bottom && b.bottom > counter.top)
              errors.push([button.className, counter.height]);
          }
          return errors;
        }, dir);
        assert.deepEqual(bad, [], [n, width, dir].join(" "));
      }
    }
  }
});

test("pickup dots follow the first line of the location and failure at both breakpoints", async (t) => {
  const page = await open(t);
  const fields = { pickup_heading_px: 28, pickup_heading_px_mobile: 8, pickup_text_px: 40, pickup_text_px_mobile: 28 };
  const large = { pickup_heading_px: 108, pickup_heading_px_mobile: 40, pickup_text_px: 8, pickup_text_px_mobile: 108 };
  await startPickup(page, [{}, fields, large].map((sizes, i) =>
    pickup(main, sizes, { media_width: "large" }, { id: "dot" + i })).join(""), { 101: locations() });
  await page.waitForFunction(() => document.querySelectorAll("[data-pickup-open]").length === 3);
  await page.evaluate(() => {
    for (const host of document.querySelectorAll("valor-pickup-availability")) host.append(host.failureView.cloneNode(true));
  });
  for (const width of [390, 750, 800]) {
    await page.setViewportSize({ width, height: 900 });
    const dots = await page.locator("[data-pickup-preview]").evaluateAll((boxes) => boxes.map((box) => {
      const dot = box.querySelector(".valor-pickup__status-dot").getBoundingClientRect();
      const line = box.querySelector(".valor-pickup__preview-title, .valor-pickup__preview-text");
      const offset = dot.top - line.getBoundingClientRect().top;
      return [offset, offset + dot.height / 2 - parseFloat(getComputedStyle(line).lineHeight) / 2];
    }));
    assert.equal(dots.length, 6);
    for (const [, delta] of dots) assert.ok(Math.abs(delta) < 0.02, JSON.stringify({ width, dots }));
  }
});

test("Share has no rule for a second message beside the real one", () => {
  assert.doesNotMatch(read("assets/product-info.css"), /\[data-share-message\][^{]*\+\s*\.valor-mp__share-message/);
});

test("the pickup hint follows an empty variant in the editor and never appears beside a preview or retry", async (t) => {
  const page = await open(t);
  const title = "Pickup & availability";
  const detail = "This variant isn't available here.";
  const editor = { extra: { request: { design_mode: true }, settings, translations: {
    "pickup_availability.editor_heading": title, "pickup_availability.editor_text": detail,
  } } };
  const hints = ".valor-product-pickup .valor-mp__collapsible-empty";
  await page.setContent(pageHtml(names.map((name) => pickup(name, {}, {}, editor)).join("")));
  assert.equal(await page.locator(".valor-pickup[available]:not(:defined)").count(), 2);
  assert.equal(await page.locator(hints).count(), 2);
  assert.equal(await page.locator(hints + ":visible").count(), 0);
  await startPickup(page, names.map((name) => pickup(name, {}, {}, { ...editor, product: sample() })).join(""),
    { 101: locations(), 102: "<div></div>" });
  assert.equal(await page.locator(hints + ":visible").count(), 2);
  assert.deepEqual(await page.locator(hints + " p").allInnerTexts(), [title, detail, title, detail]);
  await page.evaluate(() => {
    const fetch = window.fetch;
    const gate = new Promise((resolve) => { window.answer = resolve; });
    window.fetch = (...args) => gate.then(() => fetch(...args));
    for (const host of document.querySelectorAll("valor-pickup-availability")) host.update({ available: true, id: 101 });
  });
  assert.equal(await page.locator("valor-pickup-availability[aria-busy=true]").count(), 2);
  assert.equal(await page.locator(hints + ":visible").count(), 0);
  await page.evaluate(() => answer());
  await page.waitForFunction(() => document.querySelectorAll("[data-pickup-preview]").length === 2);
  const check = async (variant, count, retry = false) => {
    await page.locator("valor-pickup-availability").evaluateAll((els, v) => els.forEach((el) => el.update(v)), variant);
    await page.waitForFunction(() => !document.querySelector("valor-pickup-availability[aria-busy]"));
    assert.equal(await page.locator(hints + ":visible").count(), count ? 0 : 2);
    assert.equal(await page.locator(".valor-pickup__preview").count(), count);
    assert.equal(await page.locator("[data-pickup-refresh]").count(), retry ? 2 : 0);
  };
  await check({ available: true, id: 102 }, 0);
  await check({ available: true, id: 103 }, 2, true);
  await check({ available: false, id: 101 }, 0);
  await page.setContent(pageHtml(names.map((name) => pickup(name, {}, {}, { product: sample() })).join("")));
  assert.equal(await page.locator(hints).count(), 0);
});

test("View in your space has one help line and only an inactive button in the editor", async (t) => {
  const page = await open(t);
  const editor = { extra: { request: { design_mode: true }, settings } };
  const local = { view_in_space_text: wording, view_in_space_px: 28 };
  for (const name of names) {
    const field = schemas[name].settings.find((s) => s.id === "show_view_in_space");
    assert.equal(schemaLabel(field.info), "Customers see this button on supported devices when the product has a 3D model.");
    const plain = gallery(name, local, settings, { ...editor, product: sample() });
    assert.doesNotMatch(plain, /class="valor-product-media__xr"|supported device/, name);
    await page.setContent(pageHtml(gallery(name, local, settings, editor)));
    const xr = page.locator(".valor-product-media__xr");
    assert.equal(await xr.count(), 1);
    assert.equal(await xr.isDisabled(), true);
    assert.equal(await page.getByText(/supported device/).count(), 0);
    assert.equal(await xr.innerText(), wording);
    assert.equal(await font(xr), 28);
    assert.equal(await page.locator("[data-shopify-xr]").count(), 0);
    const appearance = () => xr.evaluate((button) => [button, button.querySelector("svg"), button.querySelector("span")].map((el) => {
      const { x, y, width, height } = el.getBoundingClientRect();
      const { font, color, backgroundColor, opacity, border, padding, fill } = getComputedStyle(el);
      return { x, y, width, height, font, color, backgroundColor, opacity, border, padding, fill };
    }));
    const inactive = await appearance();
    await page.setContent(pageHtml(gallery(name, local, settings)));
    await xr.evaluate((el) => el.removeAttribute("data-shopify-xr-hidden"));
    assert.equal(await xr.isEnabled(), true);
    assert.deepEqual(await appearance(), inactive);
    await page.setContent(pageHtml(gallery(name, { show_view_in_space: false }, settings, editor)));
    assert.equal(await xr.count(), 0);
  }
});
