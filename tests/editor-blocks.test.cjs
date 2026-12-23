const { test } = require("node:test");
const assert = require("node:assert/strict");
const { read, stylesheetOf } = require("./footer-fixture.cjs");
const { model, markup, sectionPages } = require("./section-render.cjs");
const { blockAttribute, editorMarkup, event, inline, preview } = require("./editor-fixture.cjs");
const products = require("./product-fixture.cjs");
const { sections, cart } = require("./cart-fixture.cjs");
const open = sectionPages(4000, false);
const paint = (frame) => frame.evaluate(() => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(() => done()))));
const active = ".valor-announcement-bar__item--active";
const toggle = "[data-drawer-toggle]";
const heading = ".valor-footer__heading-button";

async function clearMotion(frame) {
  await paint(frame);
  await frame.evaluate(() => { trace.motion = []; });
}

async function setup(t, name, width, { design = true, change, extra = "", head, scripts = [] } = {}) {
  const page = await open(t, { reducedMotion: "no-preference", viewport: { width: 1400, height: 980 } });
  const load = await preview(t, page);
  const product = products.names.includes(name);
  const id = "sections--24885694791845__" + name;
  const s = product ? { blocks: ["popup", "collapsible_tab"].map((type, i) => ({ id: "b" + i, type })), fields: {} } : model(name);
  s.id = id;
  change?.(s);
  const html = () => product ? products.section(name, {
    id, types: s.blocks.map((b) => b.type), fields: s.fields, attributes: design ? blockAttribute : undefined,
    extra: { request: { design_mode: design } },
  }) : design ? editorMarkup(s, name) : markup(name, s);
  const style = product ? stylesheetOf("sections/" + name + ".liquid") + read("assets/product-info.css") : "";
  const frame = await load({
    design, width, style, head, scripts: product ? ["product-info"] : scripts,
    body: '<main id="MainContent">' + html() + inline(name) + extra + markup("separator") + "</main>",
  });
  const root = frame.locator("#shopify-section-" + id);
  const block = (i) => root.locator("[" + blockAttribute(id, s.blocks[i]) + "]");
  const child = (i, kind, load) => event(block(i), kind, id, s.blocks[i].id, load);
  const pick = async (i, load = false) => {
    await event(root, "select", id, null, load);
    if (i !== undefined) await child(i, "select", load);
  };
  const redraw = async (i) => {
    await event(root, "unload", id);
    await root.evaluate((el, html) => { el.outerHTML = html; }, html());
    for (const [, content] of inline(name).matchAll(/<script>([\s\S]*?)<\/script>/g)) await frame.addScriptTag({ content });
    await event(root, "load", id);
    await pick(i, true);
  };
  const leave = async (i) => {
    await event(root, "deselect", id);
    await event(frame.locator("#shopify-section-separator"), "select", "separator");
    await child(i, "deselect");
  };
  // A click in the preview first makes focus theft observable in both engines.
  const input = page.locator("#host");
  const type = async () => {
    await paint(frame);
    const before = await input.inputValue();
    await page.keyboard.type("x");
    assert.equal(await input.inputValue(), before + "x");
    assert.deepEqual(await frame.evaluate(() => [trace.focus, trace.overlays, trace.requests, scrollY]), [[], 0, [], 0]);
  };
  await paint(frame);
  await frame.locator("#witness").click();
  await input.click();
  return { page, frame, root, s, block, child, pick, redraw, leave, type };
}

function announcements(s, rotate = true) {
  Object.assign(s.settings, { auto_rotate: rotate, rotate_speed: 5 });
  s.blocks.push({ id: "third", type: "announcement", settings: { text: "Three" } });
}

// Advance only rotation and the 300 ms fade, leaving the browser's frames alone.
const clock = `<script>
  const timers = new Map(), pending = new Map();
  let serial = 0, now = 0;
  window.setInterval = (run, ms) => {
    timers.set(++serial, { run, ms, at: now + ms });
    return serial;
  };
  window.clearInterval = (id) => timers.delete(id);
  const later = window.setTimeout, cancel = window.clearTimeout;
  window.setTimeout = (run, ms, ...args) => {
    if (ms !== 300) return later(run, ms, ...args);
    pending.set(-(++serial), { run, at: now + ms });
    return -serial;
  };
  window.clearTimeout = (id) => pending.delete(id) || cancel(id);
  window.tick = (ms) => {
    const end = now + ms;
    while (true) {
      const first = [...timers, ...pending].sort((a, b) => a[1].at - b[1].at)[0];
      if (!first || first[1].at > end) break;
      const [id, task] = first;
      now = task.at;
      if (task.ms) task.at += task.ms;
      else pending.delete(id);
      task.run();
    }
    now = end;
  };
</script>`;
const tick = (frame, ms) => frame.evaluate((ms) => tick(ms), ms);
const timers = (frame) => frame.evaluate(() => timers.size);
const current = (root) => root.locator(active).allTextContents().then((items) => items.map((item) => item.trim()));

function otherBar() {
  const s = model("announcement-bar");
  announcements(s, false);
  return markup("announcement-bar", s) + inline("announcement-bar");
}

test("shopper announcements rotate and both arrows step once even after a second initialization", async (t) => {
  const { root, frame } = await setup(t, "announcement-bar", 990, {
    design: false, change: announcements, head: clock, extra: otherBar(),
  });
  assert.equal(await frame.evaluate(() => "updateAnnouncementHeight" in window), false);
  await tick(frame, 5300);
  assert.deepEqual(await current(root), ["Two"]);
  const other = frame.locator("#shopify-section-announcement-bar");
  for (const [arrow, text] of [["prev", "Three"], ["next", "One"]]) {
    await other.locator("[data-" + arrow + "]").click();
    await tick(frame, 300);
    assert.deepEqual(await current(other), [text]);
  }
  assert.equal(await timers(frame), 1);
  await other.evaluate((el) => {
    el.remove();
    el.querySelector("[data-next]").click();
  });
  assert.equal(await frame.evaluate(() => pending.size), 0);
  await root.evaluate((el) => el.remove());
  assert.equal(await timers(frame), 0);
});

for (const during of [0, 10100]) test("the announcement holds through redraw and resumes after a full period at " + during, async (t) => {
  const { frame, root, pick, redraw, type, leave } = await setup(t, "announcement-bar", 990, {
    change: announcements, head: clock, extra: otherBar(),
  });
  await tick(frame, during);
  await clearMotion(frame);
  await pick(1);
  assert.deepEqual(await current(root), ["Two"]);
  assert.equal(await root.locator(active).evaluate((el) => getComputedStyle(el).opacity), "1");
  await type();
  await tick(frame, 10000);
  assert.deepEqual(await current(root), ["Two"]);
  for (let i = 0; i < 3; i++) {
    await redraw(1);
    await type();
    assert.deepEqual(await current(root), ["Two"]);
    assert.equal(await timers(frame), 0);
  }
  assert.deepEqual(await frame.evaluate(() => trace.motion), []);
  await leave(1);
  await type();
  assert.equal(await timers(frame), 1);
  await tick(frame, 4999);
  assert.deepEqual(await current(root), ["Two"]);
  await tick(frame, 301);
  assert.deepEqual(await current(root), ["Three"]);
  await redraw(1);
  assert.deepEqual(await current(root), ["One"]);
  assert.equal(await timers(frame), 1);
  const other = frame.locator("#shopify-section-announcement-bar");
  await other.locator("[data-next]").click();
  await tick(frame, 300);
  assert.deepEqual(await current(other), ["Two"]);
});

function menus(s) {
  const links = Array.from({ length: 28 }, (_, i) => ({ title: "Shorts " + i, url: "#link" + i, links: [] }));
  s.settings.menu = { links: ["Boots", "Shoes"].map((title) => ({ title, url: "#" + title.toLowerCase(), links })) };
  s.blocks.unshift({ id: "boots", type: "mega_menu", settings: { menu_item_title: "Boots" } });
}

for (const width of [990, 1280]) for (const dir of ["ltr", "rtl"])
  test("mega menu selection matches pointer placement and yields to another item " + width + " " + dir, async (t) => {
    const { frame, root, page, pick, block, child, redraw, leave, type } = await setup(t, "header", width, { change: menus });
    await frame.evaluate((dir) => { document.documentElement.dir = dir; }, dir);
    const items = root.locator(".valor-header__menu-item");
    const visible = root.locator(".valor-header__mega:visible");
    const measure = (i) => items.nth(i).locator(".valor-header__mega-inner").evaluate((el) => {
      const { x, y, width, height } = el.getBoundingClientRect();
      return [x, y, width, height, getComputedStyle(el).maxHeight];
    });
    const underPointer = [];
    for (const i of [0, 1]) {
      await items.nth(i).locator(".valor-header__menu-link").hover();
      assert.equal(await visible.count(), 1);
      underPointer.push(await measure(i));
      assert.ok(underPointer[i][3] > 0);
      assert.equal(await block(i).count(), 1);
      assert.equal(await block(i).evaluate((el) => el.tagName), "LI");
    }
    await page.mouse.move(1, 1);
    await clearMotion(frame);
    for (const i of [0, 1]) {
      if (i) await child(0, "deselect");
      await pick(i);
      await type();
      assert.deepEqual(await measure(i), underPointer[i]);
      assert.equal(await visible.count(), 1);
      await redraw(i);
      await type();
      assert.deepEqual(await measure(i), underPointer[i]);
    }
    await redraw(0);
    assert.deepEqual(await measure(1), underPointer[1]);
    assert.deepEqual(await frame.evaluate(() => trace.motion), []);
    await items.first().locator("a").first().hover();
    assert.equal(await visible.count(), 1);
    assert.deepEqual(await measure(0), underPointer[0]);
    await page.mouse.move(1, 1);
    await leave(1);
    await type();
    await redraw(1);
    assert.equal(await visible.count(), 0);
  });

test("only a matched desktop item with contents opens, also when a redraw supplies the match", async (t) => {
  const { root, pick, block, redraw, s } = await setup(t, "header", 1280, { change(s) {
    menus(s);
    s.blocks[0].settings.menu_item_title = "Nowhere";
  } });
  const panels = root.locator(".valor-header__mega:visible");
  assert.equal(await block(0).count(), 0);
  await pick(1);
  s.blocks[0].settings.menu_item_title = "Boots";
  await redraw(0);
  assert.equal(await block(0).locator(".valor-header__mega").isVisible(), true);
  s.settings.menu.links = [...s.settings.menu.links, { ...s.settings.menu.links[0] }];
  await redraw(0);
  assert.equal(await block(0).count(), 1);
  s.settings.menu.links.pop();
  s.settings.menu.links[0].title = "Renamed";
  await redraw();
  assert.equal(await panels.count(), 0);
  s.settings.menu.links[0] = { title: "Boots", url: "#boots", links: [] };
  await redraw(0);
  assert.equal(await panels.count(), 0);
});

test("a new match in a header left behind cannot replace the current section", async (t) => {
  const { root, pick, frame, redraw, s } = await setup(t, "header", 1280, { change(s) {
    menus(s);
    s.blocks[0].settings.menu_item_title = "Not matched";
  } });
  await pick();
  await event(root, "deselect", s.id);
  await event(frame.locator("#shopify-section-separator"), "select", "separator");
  s.blocks[0].settings.menu_item_title = "Boots";
  await redraw(0);
  assert.equal(await root.locator(".valor-header__mega:visible").count(), 0);
});

for (const width of [375, 1280]) {
  const menu = (s) => { menus(s); s.settings.show_desktop_menu_button = true; };
  test("shopper menu slides in and unlocks after closing at " + width, async (t) => {
    const { frame, root } = await setup(t, "header", width, { design: false, change: menu });
    await frame.evaluate(() => {
      window.slides = 0;
      document.addEventListener("transitionrun", (e) => {
        if (e.target.id === "MobileDrawer" && e.propertyName === "transform") slides++;
      });
    });
    await root.locator(toggle).click();
    await frame.waitForSelector("#MobileDrawer[data-open]");
    await paint(frame);
    assert.deepEqual(await frame.evaluate(() => [slides, getComputedStyle(document.body).overflowY]), [1, "hidden"]);
    await frame.locator("#witness").focus();
    await frame.page().keyboard.press("Escape");
    assert.notEqual(await frame.evaluate(() => getComputedStyle(document.body).overflowY), "hidden");
  });

  test("a replacement header owns its menu once and leaves the page free at " + width, async (t) => {
    const { frame, root, pick, redraw } = await setup(t, "header", width, { change: menu });
    await pick(1);
    for (let i = 0; i < 3; i++) await redraw(1);
    assert.equal(await root.locator(".valor-header__mega:visible, #MobileDrawer[data-open]").count(), 0);
    const press = async () => {
      await root.locator(toggle).click();
      await frame.waitForSelector("#MobileDrawer[data-open]");
      return frame.evaluate(() => trace.overlays);
    };
    const opens = await press();
    await redraw(1);
    assert.equal(await root.locator("#MobileDrawer").isHidden(), true);
    const locked = await frame.evaluate(() => document.body.classList.contains("valor-drawer-open"));
    assert.deepEqual({ opens, locked }, { opens: 1, locked: false });
    assert.equal(await press(), 2);
  });
}

for (const design of [false, true]) for (const enabled of [false, true])
  test("cart button semantics follow the live drawer " + enabled + " in design mode " + design, async (t) => {
    const { root, frame, redraw } = await setup(t, "header", 990, {
      design, scripts: enabled ? ["cart-surface", "cart-discounts", "cart-drawer"] : [],
      extra: enabled ? sections(cart())[1] : "",
    });
    const link = root.locator(".valor-header__cart");
    const check = async () => {
      const attributes = await link.evaluate((el) => ["role", "aria-haspopup", "aria-controls"].map((name) => el.getAttribute(name)));
      assert.deepEqual(attributes, enabled ? ["button", "dialog", await frame.locator("valor-cart-drawer").getAttribute("id")] : [null, null, null]);
    };
    await check();
    if (design) {
      await redraw();
      await check();
    }
    if (enabled) {
      await link.press("Space");
      assert.equal(await frame.locator("valor-cart-drawer dialog:modal").count(), 1);
    }
  });

test("a replacement cart link stays a link without modal support", async (t) => {
  const { root, redraw } = await setup(t, "header", 990, {
    head: "<script>HTMLDialogElement.prototype.showModal = undefined;</script>",
    scripts: ["cart-surface", "cart-discounts", "cart-drawer"], extra: sections(cart())[1],
  });
  const button = root.locator(".valor-header__cart[role],.valor-header__cart[aria-haspopup],.valor-header__cart[aria-controls]");
  assert.equal(await button.count(), 0);
  await redraw();
  assert.equal(await button.count(), 0);
});

for (const name of products.names) {
  test("a passive popup yields to its real opener, and manual dismissal survives an edit in " + name, async (t) => {
    const { frame, root, s, page, pick, redraw, leave, type } = await setup(t, name, 1280);
    const dialog = root.locator(".valor-mp__popup-dialog");
    const trigger = root.locator("[data-popup-trigger]");
    const close = root.locator("[data-popup-close]");
    const panel = dialog.locator(".valor-mp__popup-dialog-inner");
    const shown = async () => {
      assert.equal(await dialog.isVisible(), true);
      assert.equal(await dialog.evaluate((el) => el.matches(":modal")), false);
      assert.equal(await frame.evaluate(() => getComputedStyle(document.body).position === "fixed"), false);
      assert.equal(await dialog.locator("h2").evaluate((h) => {
        const box = h.getBoundingClientRect();
        return h.closest("dialog").contains(document.elementFromPoint(box.x + box.width / 2, box.y + box.height / 2));
      }), true);
      await type();
    };
    await pick(0);
    await shown();
    s.fields.popup = { content: "<p>Change while typing</p>" };
    await redraw(0);
    await shown();
    assert.match(await panel.innerText(), /Change while typing/);
    await leave(0);
    await type();
    await redraw(0);
    assert.equal(await dialog.isVisible(), false);
    for (const dismiss of [
      () => close.click(),
      () => frame.locator("#witness").click(),
      () => page.keyboard.press("Escape"),
    ]) {
      await pick(0);
      assert.equal(await dialog.isVisible(), true);
      await dismiss();
      await paint(frame);
      assert.equal(await dialog.isVisible(), false);
      await redraw(0);
      assert.equal(await dialog.isVisible(), false);
      assert.deepEqual(await frame.evaluate(() => trace.focus), []);
    }
    await pick(0);
    const box = await panel.boundingBox();
    await trigger.click();
    assert.equal(await dialog.evaluate((el) => el.matches(":modal") && el.contains(document.activeElement)), true);
    assert.deepEqual(await panel.boundingBox(), box);
    assert.deepEqual(await frame.evaluate(() => [trace.overlays, document.body.style.position]), [1, "fixed"]);
    await leave(0);
    assert.equal(await dialog.isVisible(), true);
    await close.click();
    await frame.waitForFunction(() => document.activeElement.matches("[data-popup-trigger]"));
  });
}

for (const name of products.names) test("the popup matches the shopper's panel and backdrop in " + name, async (t) => {
  const { frame, pick, leave, root } = await setup(t, name, 390);
  const element = await frame.frameElement();
  const dialog = root.locator(".valor-mp__popup-dialog");
  const boxes = () => dialog.evaluate((el) => {
    const box = (node) => {
      const { x, y, width, height } = node.getBoundingClientRect();
      return [x, y, width, height, getComputedStyle(node).fontSize];
    };
    return [getComputedStyle(el, el.matches(":modal") ? "::backdrop" : null).backgroundColor,
      ...[el, el.firstElementChild, el.querySelector("h2"), el.querySelector("p")].map(box)];
  });
  for (const width of [390, 750, 1280]) for (const direction of ["ltr", "rtl"]) {
    await element.evaluate((el, w) => { el.width = w; }, width);
    await frame.evaluate((dir) => { document.documentElement.dir = dir; }, direction);
    await pick(0);
    const passive = await boxes();
    await leave(0);
    await root.locator("[data-popup-trigger]").click();
    assert.equal(await root.locator("dialog:modal").count(), 1);
    assert.deepEqual(await boxes(), passive, width + direction);
    await root.locator("[data-popup-close]").click();
    await frame.waitForFunction(() => !document.body.dataset.valorScrollLock);
  }
});

for (const name of [...products.names, "collapsible-content"])
  test("the selected fold returns to its prior state in " + name, async (t) => {
    const standalone = name === "collapsible-content";
    const { root, pick, block, leave, redraw, type, frame } = await setup(t, name, 990, {
      change(s) { if (standalone) s.settings.open_first = true; },
    });
    const row = block(1);
    const expanded = () => row.evaluate((el) => el.open);
    assert.equal(await expanded(), false);
    await pick(1);
    await type();
    assert.equal(await expanded(), true);
    await redraw(1);
    await type();
    assert.equal(await expanded(), true);
    await leave(1);
    await type();
    assert.equal(await expanded(), false);
    await redraw(1);
    assert.equal(await expanded(), false);
    if (standalone) assert.equal(await root.locator("details").first().evaluate((el) => el.open), true);
    await pick(1);
    await row.locator("summary").click();
    await paint(frame);
    await redraw(1);
    assert.equal(await expanded(), false);
    await leave(1);
    await row.locator("summary").click();
    await pick(1);
    await leave(1);
    assert.equal(await expanded(), true);
  });

test("a held Footer column follows the phone boundary without a press", async (t) => {
  const { frame, block, pick, type, leave } = await setup(t, "footer", 750);
  const element = await frame.frameElement();
  await pick(0);
  for (const width of [749, 750]) {
    await element.evaluate((el, width) => { el.width = width; }, width);
    await type();
    assert.equal(await block(0).locator(heading).getAttribute("aria-expanded"), String(width < 750));
  }
  await leave(0);
  assert.deepEqual(await frame.evaluate(() => trace.motion), []);
});

test("shopper footer columns animate on a real press", async (t) => {
  const { root, frame } = await setup(t, "footer", 390, { design: false });
  await root.locator(heading).first().click();
  await paint(frame);
  assert.ok(await frame.evaluate(() => trace.motion.includes("valor-footer__menu valor-footer__panel")));
});

for (const width of [390, 749, 750]) for (const mode of ["all", "menus", "none"])
  test("footer selection follows the folding columns at " + width + " in " + mode, async (t) => {
    const { frame, block, leave, type, pick, redraw, s } = await setup(t, "footer", width, {
      change(s) { s.settings.mobile_columns = mode; },
    });
    for (const index of [0, 1, 2, 3]) {
      const col = block(index);
      const folds = mode !== "none" && (index === 0 || (mode === "all" && index !== 2));
      const button = col.locator(heading);
      assert.equal(await button.count(), Number(folds));
      const active = () => col.evaluate((el) => el.classList.contains("is-active"));
      await pick(index);
      await type();
      assert.equal(await active(), folds && width < 750);
      if (width < 750 && folds) {
        if (index === 0) s.blocks[index].settings.menu = { links: Array(8).fill({ title: "Longer menu", url: "#long" }) };
        else if (index === 1) s.blocks[index].settings.subtext = "<p>" + "Longer text ".repeat(100) + "</p>";
        await redraw(index);
        await type();
        assert.equal(await button.getAttribute("aria-expanded"), "true");
        const panel = col.locator(".valor-footer__panel");
        assert.ok(await panel.evaluate((el) => el.offsetHeight > 0 && el.scrollHeight <= el.clientHeight + 1));
      }
      await leave(index);
      await type();
      assert.equal(await active(), false);
      if (index === 0) {
        await redraw(index);
        assert.equal(await active(), false);
      }
    }
    assert.deepEqual(await frame.evaluate(() => trace.motion), []);
    if (mode === "all" && width < 750) {
      await pick(0);
      await block(0).locator(heading).click();
      await redraw(0);
      assert.equal(await block(0).locator(heading).getAttribute("aria-expanded"), "false");
      await block(0).locator(heading).click();
      await pick(0);
      await leave(0);
      assert.equal(await block(0).locator(heading).getAttribute("aria-expanded"), "true");
    }
  });

for (const dir of ["ltr", "rtl"]) test("the country sheet covers Back to top on a phone in " + dir, async (t) => {
  const buttons = model("buttons");
  Object.assign(buttons.settings, { enable_back_to_top: true, back_to_top_position_mobile: "right" });
  const { root, frame } = await setup(t, "footer", 375, {
    design: false, extra: markup("buttons", buttons), scripts: ["locale-picker"],
    change(s) { s.settings.enable_country_selector = true; },
  });
  const top = frame.locator(".valor-back-to-top");
  await top.evaluate((el, dir) => {
    document.documentElement.dir = dir;
    el.hidden = false;
    el.classList.add("is-visible");
  }, dir);
  await root.locator(".valor-localization__panel--country").evaluate((el) => el.closest("details").querySelector("summary").click());
  await paint(frame);
  assert.ok(await top.evaluate((el) => {
    const box = el.getBoundingClientRect();
    return box.width > 0 && !!document.elementFromPoint(box.x + box.width / 2, box.y + box.height / 2)
      .closest(".valor-localization__panel--country");
  }));
});
