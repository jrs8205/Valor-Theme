const { test } = require("node:test");
const assert = require("node:assert/strict");
const { read } = require("./footer-fixture.cjs");
const { sources } = require("./theme-sources.cjs");
const { sectionPages, css, render, settings, markup, model } = require("./section-render.cjs");
const { cart, sections, css: cartCss } = require("./cart-fixture.cjs");
const { assets, event, watchStorage } = require("./editor-fixture.cjs");
const open = sectionPages(4000, false);
const drawer = "cart-drawer";
const main = "main-cart";
const note = "cart_note";
const section = (frame, id) => frame.locator("#shopify-section-" + id);
const folds = (frame, id) => section(frame, id).locator("details.valor-cart-note");
const dialog = (frame) => frame.locator("valor-cart-drawer dialog");
const panel = (frame) => dialog(frame).locator("aside");
const select = (frame, id, load = false) => event(section(frame, id), "select", id, null, load);
const dismiss = (frame, id) => event(section(frame, id), "deselect", id);
const block = (frame, id, kind = "select", load = false) =>
  event(section(frame, main).locator(id === note ? ".valor-cart-note" : "[data-discount-form]"), kind, main, id, load);
const opened = (target) => target.evaluate((el) => el.open);
const paint = (frame) => frame.evaluate(() => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve()))));

function parts({ size = 23, empty = false, design = true, enable = true, reverse = false, folded = true, unique = false, key, blocks } = {}) {
  const data = cart();
  const line = data.items[0];
  const warning = { title: { value: "Warning" }, content: "<div><p>Keep dry</p></div>",
    display_preferences: { value: { surfaces: ["cart"] } } };
  line.product.metafields = { shopify: { disclosure: { value: [warning] } } };
  if (key) line.key = key;
  data.items = empty ? [] : [line, { ...line, key: "42:twin" }];
  if (unique && !empty) data.items[1].properties = [["Gift", "private-wrap"]];
  if (reverse) data.items.reverse();
  data.item_count = data.items.length;
  return sections(data, {
    drawer: { heading_px: size, heading_px_mobile: size - 1, checkout_px: 19, note_px: 24 },
    note: { collapsed_by_default: folded, note_px: size }, enable, blocks,
    extra: { request: { design_mode: design, page_type: "cart" } },
  });
}

function inline(name) {
  return [...read("sections/" + name + ".liquid").matchAll(/<script>([\s\S]*?)<\/script>/g)].map((m) => m[0]).join("");
}

function header(tall = false) {
  const section = markup("header", model("header"), { cart: cart(), routes: { cart_url: "/cart" } });
  return tall ? section.replace(/<header\b[^>]*>/, '$&<div style="height:500px"></div>') : section;
}

// The editor unloads a connected section and replaces the wrapper itself.
// A render echo can name the block edited before the current selection.
async function replace(frame, id, html, echo) {
  const target = section(frame, id);
  await event(target, "unload", id);
  await target.evaluate((el, html) => { el.outerHTML = html; }, html);
  await event(target, "load", id);
  if (echo !== undefined) {
    await select(frame, id, true);
    if (echo) await block(frame, echo, "select", true);
  }
  await paint(frame);
}

async function setup(t, options = {}) {
  const page = await open(t, { reducedMotion: "no-preference", viewport: { width: 1400, height: 980 } });
  await page.route("https://admin.example.test/**", (r) => r.fulfill({ contentType: "text/html", body: '<input id="host">' }));
  await page.goto("https://admin.example.test/");
  await watchStorage(t, page);
  const documents = [];
  await page.route("https://preview.example.test/**", (route) => {
    const url = new URL(route.request().url());
    const name = url.pathname.split("/").pop();
    if (name.endsWith(".js") || name.endsWith(".css"))
      return route.fulfill({ contentType: name.endsWith(".js") ? "text/javascript" : "text/css", body: read("assets/" + name) });
    if (route.request().resourceType() === "document")
      return route.fulfill({ contentType: "text/html", body: documents[Number(url.searchParams.get("doc"))] });
    return route.abort();
  });
  const create = async ({ design = true, late = false, early = false, width = 990, siteHeader = false, ...rest } = {}) => {
    const [pageCart, drawerCart] = parts({ ...rest, design });
    const tags = assets("theme", design);
    const scripts = ["cart-surface", "cart-discounts", "cart-page"];
    if (!late) scripts.push("cart-drawer");
    const top = siteHeader ? header() + inline("header") + markup("announcement-bar") + inline("announcement-bar") :
      '<a class="valor-header__cart" href="#cart">Cart</a>';
    const number = documents.length;
    documents.push(`<!doctype html><html lang="en"><head>
      ${render("snippets/css-variables.liquid", { settings })}
      <script>
        window.Shopify = { designMode: ${design} };
        window.trace = { listeners: [], focus: [], views: 0, overlays: 0, requests: [], motion: [] };
        const listen = EventTarget.prototype.addEventListener;
        EventTarget.prototype.addEventListener = function(type, ...rest) {
          if (/^shopify:(section|block):/.test(type)) trace.listeners.push(type);
          return listen.call(this, type, ...rest);
        };
        for (const [type, name] of [[HTMLElement, "focus"], [HTMLDialogElement, "show"], [HTMLDialogElement, "showModal"]]) {
          const method = type.prototype[name];
          type.prototype[name] = function(...args) {
            trace.focus.push(name);
            return method.apply(this, args);
          };
        }
        window.fetch = async (url, init) => {
          if (!init?.body && url.endsWith("cart.js")) return Response.json({ discount_codes: [] });
          trace.requests.push(url);
          throw Error("unexpected request");
        };
        document.addEventListener("valor:overlay:open", () => trace.overlays++);
        for (const type of ["transitionrun", "animationstart"]) document.addEventListener(type, (e) => {
          if (e.target.closest("valor-cart-drawer,details")) trace.motion.push(e.target.className);
        });
        customElements.define("valor-view-event", class extends HTMLElement { dispatchViewEvent() { trace.views++; } });
      </script>
      ${tags}
      <style>${css}\n${cartCss}</style>
      ${scripts.map((name) => '<script defer src="/' + name + '.js"></script>').join("")}
    </head><body><input id="witness">
      ${top + pageCart + drawerCart}<div style="height:1800px"></div>
      <script>
        if (${early}) document.getElementById("shopify-section-cart-drawer").dispatchEvent(
          new CustomEvent("shopify:section:select", { bubbles: true, detail: { sectionId: "cart-drawer", load: false } })
        );
      </script>
    </body></html>`);
    const url = "https://preview.example.test/cart?doc=" + number;
    await page.evaluate(({ url, width }) => new Promise((resolve) => {
      const frame = document.createElement("iframe");
      frame.width = width;
      frame.height = 600;
      frame.style.border = "0";
      frame.onload = () => resolve();
      frame.src = url;
      document.body.append(frame);
    }), { url, width });
    return page.frame({ url });
  };
  const frame = await create(options);
  return { page, frame, create };
}

test("only editor requests in both layouts include the shared presentation and script", () => {
  for (const layout of ["theme", "password"]) {
    assert.equal(assets(layout, false).trim(), "");
    assert.match(assets(layout, true), /theme-editor\.js/);
    assert.match(assets(layout, true), /theme-editor\.css/);
  }
  for (const [file, source] of Object.entries(sources)) {
    if (file === "snippets/theme-editor.liquid" || file === "assets/theme-editor.js") continue;
    assert.doesNotMatch(source, /shopify:(?:section|block)|["']shopify:["']/, file);
  }
});

test("shopper events do nothing and register no editor listeners or storage access", async (t) => {
  const { frame } = await setup(t, { design: false });
  await select(frame, drawer);
  await block(frame, note);
  assert.equal(await opened(dialog(frame)), false);
  assert.equal(await opened(folds(frame, main)), false);
  assert.equal(await section(frame, drawer).evaluate((el) => getComputedStyle(el).position), "relative");
  assert.deepEqual(await frame.evaluate(() => trace.listeners), []);
});

test("typing in the host survives automatic entry, redraw, blur redraw, release and a new document", async (t) => {
  const { page, frame, create } = await setup(t);
  await frame.locator("#witness").click();
  await frame.evaluate(() => { scrollTo(0, 500); trace.focus = []; });
  const host = page.locator("#host");
  await host.click();
  const type = async (c) => {
    await page.keyboard.type(c);
    assert.equal(await host.inputValue(), "abcdefg".slice(0, c.charCodeAt(0) - 96));
  };
  await type("a");
  await select(frame, drawer);
  assert.equal(await opened(dialog(frame)), true);
  assert.equal(await frame.locator(":modal").count(), 0);
  await type("b");
  const [, next] = parts({ size: 37 });
  for (const c of ["c", "d"]) {
    await replace(frame, drawer, next, null);
    assert.equal(await dialog(frame).locator("h2").evaluate((h) => getComputedStyle(h).fontSize), "37px");
    assert.equal(await opened(dialog(frame)), true);
    await type(c);
  }
  const fresh = await create();
  assert.equal(await opened(dialog(fresh)), false);
  await select(fresh, drawer);
  assert.equal(await opened(dialog(fresh)), true);
  await type("e");
  await dismiss(fresh, drawer);
  assert.equal(await opened(dialog(fresh)), false);
  await type("f");
  await dismiss(frame, drawer);
  await block(frame, note);
  await paint(frame);
  await block(frame, note, "deselect");
  await type("g");
  assert.equal(await frame.evaluate(() => scrollY), 500);
  for (const f of [frame, fresh]) {
    const { focus, views, overlays, requests, motion } = await f.evaluate(() => trace);
    assert.deepEqual({ focus, views, overlays, requests, motion }, { focus: [], views: 0, overlays: 0, requests: [], motion: [] });
  }
});

test("real and passive panels have the same box, backdrop and type at both breakpoints and directions", async (t) => {
  const { frame } = await setup(t);
  const measure = () => dialog(frame).evaluate((root) => {
    const box = (q) => {
      const el = root.querySelector(q);
      const { x, y, width, height } = el.getBoundingClientRect();
      const { opacity, backgroundColor, fontSize } = getComputedStyle(el);
      return { x, y, width, height, opacity, backgroundColor, fontSize };
    };
    return ["aside", ".valor-cart-drawer__overlay", "h2", ".valor-cart-note__summary", "[data-discount-input]",
      "[data-discount-apply]", ".valor-cart-item__title", "[name=checkout]"].map(box);
  });
  const element = await frame.frameElement();
  for (const width of [390, 750, 1280]) for (const dir of ["ltr", "rtl"]) {
    await element.evaluate((el, width) => { el.width = width; }, width);
    await frame.evaluate((dir) => { document.documentElement.dir = dir; }, dir);
    await frame.evaluate(() => { trace.motion = []; });
    await frame.locator(".valor-header__cart").click();
    assert.equal(await frame.locator(":modal").count(), 1);
    await dialog(frame).evaluate((el) => Promise.all(el.getAnimations({ subtree: true }).map((a) => a.finished)));
    await paint(frame);
    const motion = await frame.evaluate(() => trace.motion);
    assert.ok(motion.includes("valor-cart-drawer__inner"), JSON.stringify(motion));
    assert.ok(motion.includes("valor-cart-drawer__overlay"), JSON.stringify(motion));
    const real = await measure();
    assert.equal(real[1].width, width);
    assert.equal(real[2].fontSize, width < 750 ? "22px" : "23px");
    await dialog(frame).locator("button[data-cart-drawer-close]").click();
    await frame.waitForFunction(() => document.querySelector("valor-cart-drawer").hidden);
    await select(frame, drawer);
    await paint(frame);
    assert.deepEqual(await measure(), real, width + dir);
    await dismiss(frame, drawer);
  }
  assert.deepEqual(await frame.evaluate(() => [trace.views, trace.overlays]), [6, 6]);
});

test("the editor keeps the drawer wrapper above an open mobile menu and out of the page flow", async (t) => {
  const { frame } = await setup(t, { width: 390, siteHeader: true });
  await frame.locator("[data-drawer-toggle]").click();
  await frame.waitForSelector("#MobileDrawer[data-open]");
  await frame.locator("#MobileDrawer").evaluate((el) => Promise.all(el.getAnimations().map((a) => a.finished)));
  await select(frame, drawer);
  assert.equal(await panel(frame).evaluate((el) => {
    const box = el.getBoundingClientRect();
    return el.contains(document.elementFromPoint(box.x + box.width / 2, box.y + box.height / 2));
  }), true);
  assert.equal(await section(frame, drawer).evaluate((el) => getComputedStyle(el).position), "fixed");
});

test("the replacement header is measured without a resize or another font load", async (t) => {
  const { frame } = await setup(t, { siteHeader: true });
  const row = frame.locator(".valor-header");
  assert.equal(await row.getAttribute("data-scroll-row"), null);
  await event(section(frame, "header"), "unload", "header");
  await section(frame, "header").evaluate((el, html) => { el.outerHTML = html; }, header(true));
  for (const [, content] of inline("header").matchAll(/<script>([\s\S]*?)<\/script>/g)) await frame.addScriptTag({ content });
  assert.ok(await row.evaluate((el) => el.offsetHeight > 0.6 * innerHeight));
  await event(section(frame, "header"), "load", "header");
  assert.equal(await row.getAttribute("data-scroll-row"), "");
});

test("removing the announcement bar releases the header offset on the next frame", async (t) => {
  const { frame } = await setup(t, { siteHeader: true });
  const height = () => frame.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue("--valor-announcement-height"));
  await paint(frame);
  assert.ok(parseFloat(await height()) > 0);
  await event(section(frame, "announcement-bar"), "unload", "announcement-bar");
  await section(frame, "announcement-bar").evaluate((el) => el.remove());
  await paint(frame);
  assert.equal(await height(), "0px");
});

test("a real header click takes over from selection and keeps the modal through deselection", async (t) => {
  const { frame } = await setup(t);
  await select(frame, drawer);
  assert.equal(await opened(dialog(frame)), true);
  assert.equal(await frame.locator(":modal").count(), 0);
  await frame.locator(".valor-header__cart").click();
  await dismiss(frame, drawer);
  assert.equal(await frame.locator(":modal").count(), 1);
  assert.equal(await frame.evaluate(() => trace.views), 1);
});

test("a new folded Cart note is selected only by the load event, even when inserted first", async (t) => {
  const { frame } = await setup(t, { blocks: ["discount_code"] });
  await select(frame, main);
  await block(frame, "discount_code");
  await block(frame, "discount_code", "deselect");
  await replace(frame, main, parts({ blocks: [note, "discount_code"] })[0], note);
  assert.equal(await opened(folds(frame, main)), true);
  await block(frame, note, "deselect");
  assert.equal(await opened(folds(frame, main)), false);
});

async function expandAndScroll(frame) {
  await folds(frame, drawer).locator("summary").click();
  await dialog(frame).locator(".valor-disclosures summary").first().click();
  await panel(frame).evaluate((el) => { el.scrollTop = el.scrollHeight - el.clientHeight - 4; });
  await paint(frame);
  const top = await panel(frame).evaluate((el) => el.scrollTop);
  assert.ok(top > 137);
  return top;
}

for (const state of ["selected", "dismissed", "manual"]) {
  test("a fresh preview waits for selection after a " + state + " drawer", async (t) => {
    const { frame, create } = await setup(t);
    if (state === "manual") {
      await frame.locator(".valor-header__cart").click();
      await expandAndScroll(frame);
      assert.equal(await opened(folds(frame, drawer)), true);
      assert.equal(await dialog(frame).locator(".valor-disclosures[open]").count(), 1);
    } else {
      await select(frame, drawer);
      if (state === "dismissed") await dialog(frame).locator("button[data-cart-drawer-close]").click();
    }
    assert.equal(await opened(dialog(frame)), state !== "dismissed");
    const fresh = await create();
    const closed = async () => {
      assert.equal(await opened(dialog(fresh)), false);
      assert.equal(await opened(folds(fresh, drawer)), false);
      assert.equal(await dialog(fresh).locator(".valor-disclosures[open]").count(), 0);
      assert.equal(await panel(fresh).evaluate((el) => el.scrollTop), 0);
    };
    await closed();
    if (state !== "manual") {
      await select(fresh, drawer);
      assert.equal(await opened(dialog(fresh)), true);
      await dialog(fresh).locator("button[data-cart-drawer-close]").click();
    }
    await replace(fresh, drawer, parts({ size: 31 })[1], state === "manual" ? undefined : null);
    await closed();
  });
}

test("hand-opened drawer survives release and becomes passive on replacement, keeping scroll and only matching folds", async (t) => {
  const { frame, page } = await setup(t);
  await frame.locator(".valor-header__cart").click();
  await select(frame, drawer);
  await dismiss(frame, drawer);
  assert.equal(await frame.locator(":modal").count(), 1);
  const offset = await expandAndScroll(frame);
  await page.locator("#host").click();
  await paint(frame);
  await frame.evaluate(() => { trace.focus = []; trace.motion = []; });
  const [, next] = parts({ reverse: true });
  await replace(frame, drawer, next);
  assert.equal(await opened(dialog(frame)), true);
  assert.equal(await opened(folds(frame, drawer)), true);
  assert.equal(await panel(frame).evaluate((p) => p.scrollTop), offset);
  assert.deepEqual(await panel(frame).locator(".valor-disclosures[open]").evaluateAll((els) =>
    els.map((el) => el.closest("[data-cart-item]").dataset.key)), ["42:key"]);
  assert.equal(await frame.locator(":modal, body.valor-cart-drawer-open").count(), 0);
  assert.deepEqual(await frame.evaluate(() => [trace.focus, trace.motion]), [[], []]);
  await page.keyboard.type("ok");
  assert.equal(await page.locator("#host").inputValue(), "ok");
});

test("Close, Escape and backdrop dismiss until a fresh selection", async (t) => {
  const { frame } = await setup(t, { empty: true });
  await frame.locator("#witness").focus();
  for (const method of ["escape", "button", "backdrop"]) {
    await select(frame, drawer);
    assert.equal(await dialog(frame).locator(".valor-cart-empty").isVisible(), true);
    if (method === "escape") {
      assert.equal(await frame.locator("#witness").evaluate((el) => document.activeElement === el), true);
      await frame.locator("#witness").press("Escape");
    } else if (method === "button") await dialog(frame).locator("button[data-cart-drawer-close]").click();
    else await frame.locator("#witness").click();
    assert.equal(await opened(dialog(frame)), false);
    await replace(frame, drawer, parts({ empty: true })[1], null);
    assert.equal(await opened(dialog(frame)), false);
    await dismiss(frame, drawer);
  }
});

test("the cart page is neutral, its folded note belongs to its block and late selections cannot revive it", async (t) => {
  const { frame } = await setup(t);
  const field = folds(frame, main);
  const [next] = parts({ size: 31 });
  await select(frame, main);
  assert.equal(await opened(field), false);
  await block(frame, note);
  assert.equal(await opened(field), true);
  await replace(frame, main, next, note);
  assert.equal(await opened(field), true);
  assert.equal(await field.locator("textarea").evaluate((el) => getComputedStyle(el).fontSize), "31px");
  await field.locator("summary").click();
  await replace(frame, main, next, note);
  assert.equal(await opened(field), false);
  await block(frame, note, "deselect");
  await block(frame, note);
  assert.equal(await opened(field), true);
  await block(frame, note, "deselect");
  assert.equal(await opened(field), false);
  for (const id of [note, "discount_code"]) {
    await select(frame, main);
    await block(frame, id);
    await replace(frame, main, next, note);
    assert.equal(await opened(field), id === note);
    await dismiss(frame, main);
    assert.equal(await opened(field), false);
    await select(frame, drawer);
    await block(frame, id, "deselect");
    assert.equal(await opened(dialog(frame)), true);
    await dismiss(frame, drawer);
  }
  await field.locator("summary").click();
  await block(frame, note);
  await block(frame, note, "deselect");
  await section(frame, main).locator(".valor-disclosures summary").first().click();
  await replace(frame, main, next);
  assert.equal(await opened(field), true);
  assert.equal(await section(frame, main).locator(".valor-disclosures[open]").count(), 1);
  await replace(frame, main, parts({ folded: false })[0], note);
  assert.equal(await folds(frame, main).count(), 0);
  assert.equal(await section(frame, main).locator("[data-cart-note]").isVisible(), true);
});

test("a selection before deferred scripts and a late definition respect the latest choice", async (t) => {
  const { frame, create } = await setup(t, { late: true, early: true });
  const listeners = await frame.evaluate(() => trace.listeners);
  assert.equal(new Set(listeners).size, 7);
  assert.equal(listeners.length, 7);
  await frame.addScriptTag({ content: read("assets/cart-drawer.js") });
  assert.equal(await opened(dialog(frame)), true);
  await replace(frame, drawer, parts()[1], null);
  assert.equal(await opened(dialog(frame)), true);
  const fresh = await create({ late: true });
  await select(fresh, drawer);
  await dismiss(fresh, drawer);
  await fresh.addScriptTag({ content: read("assets/cart-drawer.js") });
  assert.equal(await opened(dialog(fresh)), false);
});

test("the first load selection reveals the held note after a section-only startup", async (t) => {
  const { frame, create } = await setup(t);
  await select(frame, main);
  await block(frame, note);
  assert.equal(await opened(folds(frame, main)), true);
  const fresh = await create();
  const field = folds(fresh, main);
  assert.equal(await opened(field), false);
  await select(fresh, main);
  assert.equal(await opened(field), false);
  await replace(fresh, main, parts({ size: 31 })[0], note);
  assert.equal(await opened(field), true);
  await field.locator("summary").click();
  await replace(fresh, main, parts()[0], note);
  assert.equal(await opened(field), false);
});

test("leaving the held note for its own section before the first edit refuses its late selection", async (t) => {
  const { frame } = await setup(t);
  await select(frame, main);
  await block(frame, note, "deselect");
  await replace(frame, main, parts()[0], note);
  assert.equal(await opened(folds(frame, main)), false);
});

test("the cart's own redraw keeps a unique re-keyed disclosure on both surfaces and drops an ambiguous one", async (t) => {
  for (const unique of [true, false]) {
    const { frame } = await setup(t, { unique });
    await select(frame, drawer);
    await frame.evaluate(() => {
      for (const root of document.querySelectorAll("valor-cart-page, valor-cart-drawer"))
        root.querySelector(".valor-disclosures").open = true;
    });
    await paint(frame);
    const redraw = (html) => frame.evaluate(([page, panel]) => {
      const current = document.querySelector("valor-cart-page");
      const drawer = document.querySelector("valor-cart-drawer");
      return [current.renderSection(page), drawer.renderFromSections({ "cart-drawer": panel })];
    }, html);
    assert.deepEqual(await redraw(parts({ key: "42:new", unique })), [true, true]);
    await paint(frame);
    for (const id of [main, drawer]) {
      const keys = await section(frame, id).locator(".valor-disclosures[open]").evaluateAll((els) =>
        els.map((el) => el.closest("[data-cart-item]").dataset.key));
      assert.deepEqual(keys, unique ? ["42:new"] : []);
    }
    await redraw(parts({ empty: true }));
    assert.equal(await dialog(frame).locator(".valor-cart-empty").isVisible(), true);
    await redraw(parts({ key: "42:new", unique }));
    assert.equal(await frame.locator(".valor-disclosures[open]").count(), 0);
  }
});

test("independent owners survive reorder, a removed section cannot transfer its choice", async (t) => {
  const { frame } = await setup(t);
  await block(frame, note);
  const duplicate = parts()[0].replaceAll(main, "another");
  await frame.evaluate((html) => document.body.insertAdjacentHTML("beforeend", html), duplicate);
  await event(section(frame, "another"), "load", "another");
  await section(frame, main).evaluate((el) => document.body.append(el));
  await event(section(frame, main), "reorder", main);
  assert.equal(await opened(folds(frame, "another")), false);
  assert.equal(await opened(folds(frame, main)), true);
  await section(frame, main).evaluate((el, sectionId) => {
    el.dispatchEvent(new CustomEvent("shopify:section:unload", { bubbles: true, detail: { sectionId } }));
    el.remove();
  }, main);
  await paint(frame);
  await frame.evaluate((html) => document.body.insertAdjacentHTML("beforeend", html), parts()[0]);
  await event(section(frame, main), "load", main);
  assert.equal(await opened(folds(frame, main)), false);
});
