const { test } = require("node:test");
const assert = require("node:assert/strict");
const { read } = require("./footer-fixture.cjs");
const { markup, render, screen, sectionPages } = require("./section-render.cjs");
const { cart, sections, css } = require("./cart-fixture.cjs");

const open = sectionPages(7000);
const icon = ".valor-header__cart";
const add = "[data-add-button]";
const close = ".valor-cart-drawer__close";

async function setup(t, width, dir, reducedMotion, count = 0) {
  const page = await open(t, { reducedMotion });
  const filled = cart();
  const line = filled.items[0];
  const items = Array.from({ length: count }, (_, i) => ({ ...line, key: "42:" + i }));
  const initial = { ...filled, item_count: count, items };
  const header = markup("header", undefined, { cart: initial, routes: { cart_url: "/cart" } });
  const form = render("snippets/product-buy-buttons.liquid", {
    form_id: "buy", product: line.product, variant: { ...line.variant, available: true }, add_text: "Add to cart",
  });
  await screen(page, width, header + '<main style="min-height:150vh">' + form + "</main>" + sections(initial)[1], css);
  await page.evaluate(({ dir, filled, html }) => {
    document.documentElement.dir = dir;
    window.fetch = async (url, init) => {
      if (url === "/cart/add.js" && init.method === "POST" && init.body.get("id") === "42" &&
          init.body.get("sections") === "cart-drawer")
        return Response.json({ ...filled.items[0], sections: { "cart-drawer": html } });
      if (url === "/cart.js") return Response.json(filled);
      throw Error("Unexpected request " + url);
    };
  }, { dir, filled, html: sections(filled)[1] });
  for (const name of ["storefront-events", "cart-surface", "cart-discounts", "cart-drawer"])
    await page.addScriptTag({ content: read("assets/" + name + ".js") });
  return page;
}

// Arm before the click. An add replaces the aside before opening the same dialog.
// Read the starting box as soon as data-open changes, then follow each paint.
async function measure(page, trigger) {
  await page.evaluate(() => {
    const root = document.documentElement;
    const drawer = document.querySelector("valor-cart-drawer");
    const dialog = drawer.querySelector("dialog");
    const overlay = dialog.querySelector(".valor-cart-drawer__overlay");
    const before = dialog.querySelector("aside");
    const pageWidth = () => [root.scrollWidth, root.clientWidth];
    const trace = { before: pageWidth(), frames: [] };
    window.trace = trace;
    const observer = new MutationObserver(() => {
      observer.disconnect();
      const panel = dialog.querySelector("aside");
      trace.replaced = panel !== before;
      trace.focused = document.activeElement.matches(".valor-cart-drawer__close");
      trace.modal = dialog.matches(":modal");
      const moving = () => panel.getAnimations().length || overlay.getAnimations().length;
      const sample = () => {
        if (!drawer.hidden) {
          trace.frames.push({
            panel: panel.getBoundingClientRect().toJSON(), overlay: overlay.getBoundingClientRect().toJSON(),
            x: dialog.scrollLeft, y: dialog.scrollTop, page: pageWidth(), height: root.clientHeight,
            moving: Boolean(moving()),
          });
        }
        if (drawer.hidden || (dialog.open && !trace.frames.at(-1).moving)) {
          trace.after = pageWidth();
          return;
        }
        requestAnimationFrame(sample);
      };
      sample();
    });
    observer.observe(drawer, { attributes: true, attributeFilter: ["data-open"] });
  });
  await page.locator(trigger).click();
  await page.waitForFunction(() => window.trace.after);
  return page.evaluate(() => window.trace);
}

function check(trace, trigger, dir, reduced = false) {
  const { before, after, modal, focused, replaced, frames } = trace;
  assert.equal(modal, trigger !== close);
  assert.equal(replaced, trigger === add);
  assert.equal(focused, trigger !== close);
  for (const [scroll, client] of [before, after]) assert.equal(scroll, client);
  for (const { page, x, y, overlay, height, moving } of frames) {
    assert.equal(page[0], page[1]);
    assert.deepEqual([x, y], [0, 0], trigger + " scrolled the dialog by " + [x, y]);
    assert.deepEqual([overlay.left, overlay.top, overlay.right, overlay.bottom], [0, 0, page[1], height]);
    if (reduced) assert.equal(moving, false);
  }
  if (reduced && trigger === close) return assert.equal(frames.length, 0);
  assert.ok(frames.length, trigger);
  // Distance from the panel's resting edge, positive outwards in either direction.
  const distance = frames.map(({ panel, page }) => dir === "rtl" ? -panel.left : panel.right - page[1]);
  const width = frames[0].panel.width;
  assert.ok(width > 0);
  if (trigger === close) distance.reverse();
  assert.ok(Math.abs(distance.at(-1)) <= 1, JSON.stringify(distance));
  if (reduced) return assert.ok(distance.every((x) => Math.abs(x) <= 1));
  // The 250 ms close timer can hide the drawer before its last paint.
  assert.ok(distance[0] >= width * (trigger === close ? 0.8 : 1) - 1, JSON.stringify(distance));
  assert.ok(distance.some((x) => x > width * 0.1 && x < width * 0.9), JSON.stringify(distance));
  assert.ok(distance.every((x, i) => !i || x <= distance[i - 1] + 1), JSON.stringify(distance));
}

for (const width of [390, 1718]) for (const dir of ["ltr", "rtl"]) {
  test("cart slides on screen from empty, after add and on reopening at " + width + " " + dir, async (t) => {
    const page = await setup(t, width, dir, "no-preference");
    for (const [trigger, count] of [[icon, 0], [add, 1], [icon, 1]]) {
      check(await measure(page, trigger), trigger, dir);
      assert.equal(await page.locator("valor-cart-drawer [data-cart-item]").count(), count);
      check(await measure(page, close), close, dir);
    }
  });
}

test("reduced motion is immediate and a long cart scrolls only inside the panel", async (t) => {
  const page = await setup(t, 390, "ltr", "reduce", 12);
  check(await measure(page, icon), icon, "ltr", true);
  const result = await page.locator("valor-cart-drawer dialog").evaluate((dialog) => {
    const panel = dialog.querySelector("aside");
    const checkout = panel.querySelector("[name=checkout]");
    checkout.scrollIntoView({ block: "end" });
    return [panel.scrollTop > 0, checkout.getBoundingClientRect().bottom <= innerHeight + 1,
      dialog.scrollLeft, dialog.scrollTop];
  });
  assert.deepEqual(result, [true, true, 0, 0]);
  check(await measure(page, close), close, "ltr", true);
});
