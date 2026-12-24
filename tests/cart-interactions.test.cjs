const { test } = require("node:test");
const assert = require("node:assert/strict");
const path = require("node:path");
const { Liquid } = require("liquidjs");
const { read } = require("./footer-fixture.cjs");
const { sectionPages, markup, model } = require("./section-render.cjs");
const { cart, codeOf, sections, display, sides, words, longCode } = require("./cart-fixture.cjs");
const open = sectionPages(7000, false);
const translations = {
  "cart.item_updated": "Summa {{ subtotal }}",
  "cart.item_removed": "Poistettu",
  "cart.error_generic": "Yritä " + words,
  "cart.note_updated": "Tallennettu",
  "cart.line_changed": "Tarkista rivi",
  "cart.discount_invalid": "Ei käy",
  "cart.discount_added": "Käytössä",
  "cart.discount_removed": "Pois",
};
function bundle(data, options = {}) {
  const [main, drawer] = sections(data, { translations, ...options });
  return { ...data, sections: { "main-cart": main, "cart-drawer": drawer } };
}
function rows(...keys) {
  const data = cart();
  const line = data.items[0];
  data.items = keys.map((key) => ({ ...line, key, properties: [["Name", key]] }));
  data.item_count = keys.length;
  return data;
}

// The section fixture strips script tags. Render their Liquid separately in document order.
function cartScripts(drawer, { discount = drawer, pageType = drawer ? "cart" : "page", main = true } = {}) {
  const section = read("sections/main-cart.liquid");
  const liquid = new Liquid({ root: path.resolve(__dirname, "../snippets"), extname: ".liquid" });
  const context = {
    request: { page_type: pageType },
    settings: { enable_cart_drawer: drawer, enable_discount_input: discount },
  };
  const assets = (html) => [...html.matchAll(/<script src="(cart-[\w-]+)\.js" defer/g)].map((match) => match[1]);
  const content = main ? liquid.parseAndRenderSync(section.slice(0, section.indexOf("{%- liquid")), context) : "";
  if (pageType === "password") {
    const body = read("layout/password.liquid").split("<body>")[1];
    return assets(liquid.parseAndRenderSync(body, { ...context, content_for_layout: content }));
  }
  const layout = read("layout/theme.liquid");
  const before = layout.slice(layout.indexOf("%}", layout.indexOf("sections 'header-group'")) + 2, layout.indexOf("<main "));
  const tags = liquid.parseAndRenderSync(before, { ...context, content_for_layout: content });
  return ["storefront-events", ...assets(tags + content), "cart-drawer", "quantity-input"];
}

async function setup(t, side = 0, initial = bundle(cart()), width = 990, { drawer = true, modal = true } = {}) {
  const page = await open(t);
  const parts = [initial.sections["main-cart"]];
  if (drawer) parts.push(initial.sections["cart-drawer"]);
  const header = markup("header", model("header"), { cart: initial, routes: { cart_url: "/cart" } });
  const link = header.match(/<a [^>]*class="valor-header__cart"[^>]*>[\s\S]*?<\/a>/)[0];
  await display(page, width, [link, '<button id="outside">Other</button>', ...parts], false);
  await page.evaluate((initial) => {
    window.main = document.querySelector("valor-cart-page");
    window.drawer = document.querySelector("valor-cart-drawer");
    window.icon = document.querySelector(".valor-header__cart");
    if (drawer) {
      drawer.removeAttribute("data-open");
      drawer.hidden = true;
    }
    window.posts = [];
    window.submitted = [];
    window.broadcasts = [];
    window.current = initial;
    window.replies = [];
    document.addEventListener("valor:cart:updated", (e) => broadcasts.push(e.detail.item_count));
    document.addEventListener("submit", (e) => {
      if (!e.defaultPrevented) submitted.push(new FormData(e.target).get("note"));
      e.preventDefault();
    });
    window.fetch = async (url, init) => {
      if (url.includes("section_id=")) return new Response(current.sections[url.split("=")[1]]);
      if (!init?.body) return Response.json(current);
      posts.push(init.body instanceof FormData ? Object.fromEntries(init.body) : JSON.parse(init.body));
      const { body, status, hold, offline } = replies.shift() || { body: current, status: 200 };
      if (hold) await new Promise((resolve) => { window.release = resolve; });
      if (offline) throw Error("offline");
      if (status === 200 && body.sections) window.current = body;
      return Response.json(body, { status });
    };
  }, initial);
  if (!modal) await page.evaluate(() => { drawer.querySelector("dialog").showModal = undefined; });
  for (const name of cartScripts(drawer))
    await page.addScriptTag({ content: read("assets/" + name + ".js") });
  if (side) await page.evaluate(() => { icon.focus(); icon.click(); });
  const root = page.locator(sides[side]);
  const reply = (body, status = 200, flags = {}) => page.evaluate((r) => replies.push(r), { body, status, ...flags });
  const idle = () => page.evaluate(() => ValorCartDrawer.whenCartIdle());
  await page.evaluate(() => {
    window.announcements = [];
    for (const host of [main, drawer]) {
      if (!host) continue;
      const live = host.querySelector("[data-cart-live-region]");
      new MutationObserver((records) => {
        for (const record of records) for (const node of record.addedNodes)
          if (node.textContent) announcements.push([host.localName, node.textContent]);
      }).observe(live, { childList: true });
    }
  });
  const status = async () => {
    await page.waitForFunction(() => announcements.length);
    const messages = await page.evaluate(() => announcements.splice(0));
    const active = await root.locator("[data-cart-live-region]").allTextContents();
    assert.deepEqual(messages, [[sides[side], active[0]]]);
    if (drawer)
      assert.deepEqual(await page.locator(sides[1 - side] + " [data-cart-live-region]").allTextContents(), [""]);
    return active;
  };
  return { page, root, reply, idle, status };
}

for (const [side, fallback] of [[0, false], [1, false], [0, true]]) {
  const name = sides[side] + (fallback ? " without the shared bubble helper" : "");
  test(name + " updates the header's spoken count and bubble after a step", async (t) => {
    const data = cart();
    data.item_count = data.items[0].quantity = 2;
    const { page, root, idle, reply } = await setup(t, side, bundle(data), 990, { drawer: Boolean(side) });
    const bubble = page.locator(".valor-header__cart .valor-cart-count");
    const spoken = page.locator("[data-cart-count-text]");
    assert.equal((await spoken.textContent()).trim(), "Cart (2)");
    if (fallback) {
      // Exercise the page's own bubble update without a second write from the shared publisher.
      await page.evaluate(() => {
        delete ValorCartDrawer.updateCartBubble;
        delete ValorCartDrawer.publishCartState;
      });
    }
    data.item_count = data.items[0].quantity = 3;
    await reply(bundle(data));
    await root.locator(side ? '[data-direction="1"]' : "[data-quantity-plus]").click();
    await idle();
    assert.deepEqual(await page.evaluate(() => posts.map((post) => post.quantity)), [3]);
    assert.equal(await bubble.textContent(), "3");
    assert.equal(await spoken.textContent(), "Cart (3)");
  });
}

test("a later drawer step replaces the queued draft for its own line only", async (t) => {
  const { page, idle } = await setup(t, 1, bundle(rows("A", "B")));
  await page.evaluate(() => {
    const [a, b] = drawer.querySelectorAll("[data-qty-input]");
    for (const el of [a, b]) {
      el.value = el === a ? "4" : "7";
      el.dispatchEvent(new Event("input", { bubbles: true }));
    }
    drawer.querySelector("[data-direction='1']").click();
  });
  await idle();
  assert.deepEqual(await page.evaluate(() => posts.map(({ id, quantity }) => [id, quantity])), [["A", 5], ["B", 7]]);
});

test("re-keying cannot collapse twins with differently ordered properties into one target", async (t) => {
  const data = rows("A", "B");
  const pair = [["Name", "same"], ["Text", "same"]];
  data.items[0].properties = pair;
  data.items[1].properties = [...pair].reverse();
  const { page, idle, status } = await setup(t, 1, bundle(data));
  await page.evaluate(() => {
    const target = ValorCartDrawer.lineTarget(drawer.querySelector("[data-cart-item]"));
    current.items = [{ variant_id: 42, key: "C", properties: { Name: "same", Text: "same" } }];
    ValorEvents.cartMutated();
    drawer.changeLine(1, 4, target);
  });
  await idle();
  assert.deepEqual(await page.evaluate(() => posts), []);
  assert.deepEqual(await status(), ["Tarkista rivi"]);
});

test("the section owners take fresh settings on bundled and single reads and ignore old markup", async (t) => {
  const { page } = await setup(t, 1);
  const updated = bundle(cart(), {
    page: { color_scheme: "blue", padding_top: 77, heading_alignment: "right" },
    drawer: { color_scheme: "red", heading_px: 38 },
    translations: { "cart.error_generic": "Fresh" },
  });
  const actual = await page.evaluate(async (data) => {
    const state = () => [main.style.getPropertyValue("--valor-section-padding-top").trim(), main.classList.contains("color-blue"),
      drawer.classList.contains("color-red"), main.dataset.stringsErrorGeneric, drawer.dataset.stringsErrorGeneric,
      drawer.hasAttribute("data-open"), drawer.hidden, getComputedStyle(drawer.querySelector("h2")).fontSize];
    const old = current;
    window.current = data;
    await ValorCartDrawer.refreshCartUI({ strict: true });
    const first = state();
    drawer.classList.remove("color-red");
    main.renderSection(data.sections["main-cart"], { generation: 3 });
    drawer.renderFromSections(data.sections, 3);
    drawer.renderFromSections(old.sections, 2);
    main.renderSection(old.sections["main-cart"], { generation: 2 });
    return [first, state()];
  }, updated);
  for (const state of actual) assert.deepEqual(state, ["77px", true, true, "Fresh", "Fresh", true, false, "38px"]);
});

test("keyboard entry, containment, dismissal, rapid reopen, disconnect and passive replacement", async (t) => {
  const { page } = await setup(t);
  await page.emulateMedia({ reducedMotion: "reduce" });
  const icon = page.locator(".valor-header__cart");
  const close = ".valor-cart-drawer__close";
  const active = () => page.evaluate(() => document.activeElement.className);
  await icon.press("Enter");
  assert.equal(await active(), close.slice(1));
  await page.evaluate(() => document.querySelector("#outside").focus());
  assert.equal(await active(), close.slice(1));
  await page.keyboard.press("Shift+Tab");
  assert.ok(await page.evaluate(() => drawer.contains(document.activeElement) && !document.activeElement.matches("[data-cart-drawer-close]")));
  await page.keyboard.press("Tab");
  assert.equal(await active(), close.slice(1));
  await page.keyboard.press("Escape");
  assert.equal(await active(), "valor-header__cart");
  await icon.press("Enter");
  await page.locator(".valor-cart-drawer__overlay").click({ position: { x: 8, y: 8 } });
  assert.equal(await active(), "valor-header__cart");
  await page.evaluate(() => { icon.click(); drawer.close(); icon.click(); });
  await page.waitForTimeout(300);
  await page.locator(close).click();
  assert.equal(await active(), "valor-header__cart");
  await page.evaluate(() => {
    const parent = drawer.parentNode;
    drawer.remove();
    parent.append(drawer);
    document.querySelector("#outside").focus();
    drawer.renderFromSections(current.sections);
  });
  assert.deepEqual(await page.evaluate(() => [document.activeElement.id, drawer.hasAttribute("data-open")]), ["outside", false]);
  await page.evaluate(() => { icon.focus(); icon.click(); drawer.remove(); });
  assert.deepEqual(await page.evaluate(() => [document.activeElement === icon, document.body.classList.contains("valor-cart-drawer-open")]), [true, false]);
});

test("a removed recommendation opener falls back to the header, passive updates never open the drawer", async (t) => {
  const { page } = await setup(t);
  const result = await page.evaluate(async () => {
    let calls = 0;
    document.addEventListener("valor:overlay:open", () => calls++);
    const button = document.querySelector("#outside");
    button.focus();
    document.dispatchEvent(new CustomEvent("valor:cart:added", { detail: current }));
    button.remove();
    const entered = document.activeElement.matches(".valor-cart-drawer__close");
    drawer.renderFromSections(current.sections);
    drawer.close();
    await ValorCartDrawer.refreshCartUI();
    return [entered, calls, document.activeElement === icon, drawer.hasAttribute("data-open")];
  });
  assert.deepEqual(result, [true, 1, true, false]);
});

for (const [side, selector] of sides.entries()) {
  test(selector + " keeps the verified row, adjacent Remove, empty action and a draft with its selection", async (t) => {
    const { page, root, idle, reply } = await setup(t, side, bundle(rows("A", "B", "C")));
    const redraw = (data) => page.evaluate(([side, fresh]) => {
      if (side) drawer.renderFromSections(fresh.sections);
      else main.renderSection(fresh.sections["main-cart"]);
    }, [side, bundle(data)]);
    const field = root.locator("[data-cart-note]");
    await root.locator(".valor-cart-note summary").click();
    await field.fill("draft");
    await field.evaluate((el) => el.setSelectionRange(1, 3));
    await redraw(rows("C", "A", "B"));
    assert.deepEqual(await field.evaluate((el) => [el.value, el.selectionStart, el.selectionEnd, document.activeElement === el, el.closest("details").open]),
      ["draft", 1, 3, true, true]);
    assert.deepEqual(await page.evaluate(() => posts), []);
    const remove = root.locator("[data-line-remove]");
    await reply(bundle({ ...rows("C", "A", "B"), note: "draft" }));
    await remove.nth(1).focus();
    await idle();
    assert.deepEqual(await page.evaluate(() => posts.map((post) => post.note)), ["draft"]);
    const rekey = rows("B", "A", "C");
    rekey.items[1].key = "A2";
    await redraw(rekey);
    const key = () => page.evaluate(() => document.activeElement.closest("[data-cart-item]")?.dataset.key);
    assert.equal(await key(), "A2");
    await redraw(rows("B", "C"));
    assert.equal(await key(), "C");
    await redraw(rows());
    assert.ok(await root.locator(".valor-cart-empty .valor-button").evaluate((el) => document.activeElement === el));
  });

  test(selector + " accepts a translated zero subtotal once, including after section recovery", async (t) => {
    const { page, root, reply, idle, status } = await setup(t, side);
    const fresh = bundle({ ...cart(), items_subtotal_price: 0, total_price: 0 });
    await reply(fresh);
    await root.evaluate((el) => el.changeLine(1, 2));
    await idle();
    assert.deepEqual(await status(), ["Summa 0"]);
    assert.equal(await root.locator('[aria-live], [role="alert"], [role="status"]').count(), 1);
    await page.evaluate(() => {
      for (const id of Object.keys(current.sections))
        current.sections[id] = current.sections[id].replace("Summa 0", "Summa ¥0 &amp; Ø");
    });
    await reply({ ...cart(), items_subtotal_price: 0 });
    await root.evaluate((el) => el.changeLine(1, 3));
    await idle();
    assert.deepEqual(await status(), ["Summa ¥0 & Ø"]);
  });

  test(selector + " reports a declined line once, keeps its error after refresh and never calls a failed note saved", async (t) => {
    const { root, reply, idle, status, page } = await setup(t, side);
    await reply({ description: words }, 422);
    await root.evaluate((el) => el.changeLine(1, 3));
    await idle();
    assert.deepEqual(await status(), [words]);
    await page.evaluate(() => ValorCartDrawer.refreshCartUI());
    assert.equal(await root.locator("[data-line-error]:visible").allTextContents().then((a) => a[0]?.trim()), words);
    for (const [body, code, flags] of [[{}, 500], [{ message: "no cart" }, 200], [{}, 0, { offline: true }]]) {
      await reply(body, code, flags);
      await root.evaluate((el) => el.updateNote("retry"));
      await idle();
      assert.deepEqual(await status(), ["Yritä " + words]);
      assert.ok(await root.locator("[data-cart-notice]:visible").count());
    }
    await reply(bundle(cart({ note: "done" })));
    await root.evaluate((el) => el.updateNote("done"));
    await idle();
    assert.deepEqual(await status(), ["Tallennettu"]);
    assert.equal(await root.locator("[data-cart-notice]:visible").count(), 0);
  });

  test(selector + " distinguishes refusal from failed discount updates and restores focus by code", async (t) => {
    const { root, reply, idle, status, page } = await setup(t, side);
    const field = root.locator("[data-discount-input]");
    for (const [body, code, message] of [
      [bundle(cart({ codes: [{ code: "X", applicable: false }] })), 200, "Ei käy"],
      [{}, 500, "Yritä " + words], [{}, 200, "Yritä " + words],
      [bundle(cart({ order: [codeOf("X"), codeOf("Y")] })), 200, "Käytössä"],
    ]) {
      await reply(body, code);
      await field.fill("X");
      await field.press("Enter");
      await idle();
      assert.deepEqual(await status(), [message]);
      assert.equal(await field.inputValue(), message === "Käytössä" ? "" : "X");
    }
    const remove = root.locator("[data-discount-remove]");
    await remove.first().focus();
    await reply(bundle(cart({ order: [codeOf("Y")] })));
    await remove.first().press("Enter");
    await idle();
    assert.deepEqual(await status(), ["Pois"]);
    assert.equal(await page.evaluate(() => document.activeElement.dataset.discountCode), "Y");
  });

  test(selector + " preserves the first newline through replacement", async (t) => {
    const data = bundle(cart({ note: "\n" + words }));
    const { page, root } = await setup(t, side, data);
    const field = root.locator("[data-cart-note]");
    assert.equal(await field.inputValue(), data.note);
    await page.evaluate(() => ValorCartDrawer.refreshCartUI({ strict: true }));
    assert.equal(await field.inputValue(), data.note);
  });
}

test("saving a drawer note updates the open page's checkout value without a second write", async (t) => {
  const { page, root, reply, idle } = await setup(t, 1, bundle(cart({ note: "old" })));
  const note = "\n" + words;
  await reply(bundle(cart({ note })));
  await root.locator(".valor-cart-note summary").click();
  await root.locator("[data-cart-note]").fill(note);
  await root.locator("[data-cart-note]").blur();
  await idle();
  assert.deepEqual(await page.evaluate(() => {
    drawer.close();
    main.querySelector("[data-cart-checkout]").click();
    return [submitted, posts.map((p) => p.note)];
  }), [[note], [note]]);
});

test("in a short window the last action and the items are reachable and long money fits the summary", async (t) => {
  const local = { checkout_px_mobile: 108, checkout_text: "W".repeat(12), heading_px_mobile: 108, total_px_mobile: 108 };
  const initial = bundle({ ...cart({ long: true, order: [longCode, "SECOND", "THIRD"].map((s) => codeOf(s)) }),
    total_price: "9".repeat(30) }, { page: local, drawer: local });
  const { page } = await setup(t, 1, initial, 390);
  for (const width of [320, 390, 750, 990, 1280]) {
    await page.setViewportSize({ width, height: 300 });
    const result = await page.evaluate(() => {
      const panel = drawer.querySelector("aside");
      const action = drawer.querySelector("[name=checkout]");
      action.scrollIntoView({ block: "end" });
      const bottom = action.getBoundingClientRect().bottom;
      const item = drawer.querySelector("[data-cart-item]");
      item.scrollIntoView({ block: "start" });
      const top = item.getBoundingClientRect().top;
      return [bottom <= innerHeight + 1, top >= -1 && top < innerHeight, panel.scrollWidth <= panel.clientWidth + 1,
        ...[...main.querySelectorAll(".valor-cart__summary-inner, [data-cart-checkout]")].map((el) => el.scrollWidth <= el.clientWidth + 1)];
    });
    assert.ok(result.every(Boolean), JSON.stringify({ width, result }));
  }
});

test("a product without a drawer gets the translated add failure through the layout", async (t) => {
  const page = await open(t);
  await page.setContent('<form action="/cart/add"><button>Add</button><small hidden data-cart-error></small></form>');
  await page.evaluate(() => { window.fetch = async () => Response.json({}, { status: 500 }); });
  await page.addScriptTag({ content: 'document.currentScript.dataset.cartAddError = "Lisäys";\n' + read("assets/cart-drawer.js") });
  await page.locator("button").click();
  await page.locator("[data-cart-error]").waitFor();
  assert.equal(await page.locator("small").textContent(), "Lisäys");
  assert.match(read("layout/theme.liquid"), /data-cart-add-error="{{ 'cart.add_error' \| t }}"/);
});

test("missing drawer markup recovers its own section without a second broadcast or focus theft", async (t) => {
  const { page, reply, idle } = await setup(t);
  const fresh = bundle(cart(), { drawer: { heading: words } });
  await reply({ ...fresh, sections: { "main-cart": fresh.sections["main-cart"], "cart-drawer": null } });
  await page.evaluate((data) => {
    const fetch = window.fetch;
    window.fetch = (url, init) => url.includes("section_id=cart-drawer") ? Promise.resolve(new Response(data)) : fetch(url, init);
    document.querySelector("#outside").focus();
    return main.changeLine(1, 2);
  }, fresh.sections["cart-drawer"]);
  await idle();
  assert.deepEqual(await page.evaluate(() => [drawer.querySelector("h2").textContent.trim(), document.activeElement.id,
    drawer.hasAttribute("data-open"), broadcasts]), [words, "outside", false, [1]]);
});

test("a pending edit follows a selling plan across a redraw and checkout waits for the new target", async (t) => {
  const data = rows("A", "B");
  data.items.forEach((item, i) => {
    item.properties = [];
    item.selling_plan_allocation = { selling_plan: { id: 700 + i, name: "Plan " + i } };
  });
  const { page, reply } = await setup(t, 1, bundle(data));
  data.items.reverse();
  for (const item of data.items) item.key += "2";
  const fresh = bundle(data);
  await reply(fresh, 200, { hold: true });
  const before = await page.evaluate((data) => {
    const field = drawer.querySelector("[data-qty-input]");
    field.focus();
    field.value = "7";
    field.dispatchEvent(new Event("input", { bubbles: true }));
    window.current = data;
    drawer.renderFromSections(data.sections, ValorEvents.cartMutated());
    const seen = [document.activeElement.value, document.activeElement.closest("[data-cart-item]")?.dataset.key];
    drawer.querySelector("[name=checkout]").click();
    return seen;
  }, fresh);
  assert.deepEqual(before, ["7", "A2"]);
  await page.waitForFunction(() => window.release);
  assert.deepEqual(await page.evaluate(() => [posts.map((p) => [p.id, p.quantity]), submitted.length]), [[["A2", 7]], 0]);
  await page.evaluate(() => window.release());
  await page.waitForFunction(() => submitted.length);
  assert.deepEqual(await page.evaluate(() => [posts.length, submitted.length]), [1, 1]);
});

const continueButton = ".valor-cart-empty .valor-button";
const allProducts = "/en-fi/collections/all";
for (const [selector, destination] of [
  [continueButton, allProducts],
  [continueButton, "/en-fi/collections/new"],
  [".valor-cart-item__title", "/shirt"],
  [".valor-cart-item__media", "/shirt"],
]) {
  test(selector + " navigates to " + destination + " with the drawer still open", async (t) => {
    const { page, root, reply, idle } = await setup(t, 1, bundle(cart()), 1280);
    if (selector === continueButton) {
      await reply(bundle(rows(), { extra: {
        routes: { all_products_collection_url: allProducts },
        settings: destination === allProducts ? {} : { continue_shopping_collection: { url: destination } },
      } }));
      await root.locator("[data-line-remove]").press("Enter");
      await idle();
    }
    // Let the browser request the destination without replacing the departing document.
    await page.evaluate(() => document.head.insertAdjacentHTML("beforeend", '<base href="https://shop.test/">'));
    await page.route("https://shop.test/**", (route) => route.fulfill({ status: 204 }));
    const link = root.locator(selector);
    const [request] = await Promise.all([
      page.waitForRequest((req) => req.isNavigationRequest()),
      link.click(),
    ]);
    assert.equal(request.url(), "https://shop.test" + destination);
    assert.ok(await root.evaluate((el) => el.hasAttribute("data-open") && el.dialog.matches(":modal")
      && !el.inert && !el.hidden && document.body.classList.contains("valor-cart-drawer-open")));
    assert.equal(await link.getAttribute("data-cart-drawer-close"), null);
  });
}

for (const persisted of [true, false]) {
  test("Back to a " + (persisted ? "restored" : "rebuilt") + " page leaves the drawer closed and updates the count quietly", async (t) => {
    const { page, idle } = await setup(t, persisted ? 1 : 0);
    await page.evaluate(({ persisted, fresh }) => {
      window.current = fresh;
      window.focused = [];
      document.addEventListener("focusin", (event) => focused.push(event.target.localName));
      if (!persisted) performance.getEntriesByType = (type) => type === "navigation" ? [{ type: "back_forward" }] : [];
      window.dispatchEvent(new PageTransitionEvent("pageshow", { persisted }));
      if (!persisted) delete performance.getEntriesByType;
    }, { persisted, fresh: bundle(rows("A", "B")) });
    await page.waitForFunction(() => broadcasts.includes(2));
    await idle();
    assert.deepEqual(await page.evaluate(() => ({
      hidden: drawer.hidden, inert: drawer.inert, open: drawer.hasAttribute("data-open"),
      dialog: drawer.dialog.open, modal: drawer.dialog.matches(":modal"),
      locked: document.body.classList.contains("valor-cart-drawer-open"),
    })), { hidden: true, inert: true, open: false, dialog: false, modal: false, locked: false });
    assert.deepEqual(await page.evaluate(() => [focused, announcements]), [[], []]);
    assert.equal(await page.locator(".valor-header__cart .valor-cart-count").textContent(), "2");
    assert.equal((await page.locator("[data-cart-count-text]").textContent()).trim(), "Cart (2)");
    await page.locator("#outside").focus();
    assert.equal(await page.evaluate(() => document.activeElement.id), "outside");
    await page.locator(".valor-header__cart").press("Enter");
    assert.ok(await page.evaluate(() => drawer.dialog.matches(":modal") && !drawer.inert));
  });
}

test("one live update after a removal and back navigation never replays the view", async (t) => {
  const { page, root, idle, reply, status } = await setup(t, 1);
  await reply(bundle(rows()));
  await root.locator("[data-line-remove]").press("Enter");
  await idle();
  assert.deepEqual(await status(), ["Poistettu"]);
  assert.ok(await root.locator(".valor-cart-empty .valor-button").evaluate((el) => el === document.activeElement));
  await page.evaluate(() => {
    drawer.close();
    window.views = 0;
    document.addEventListener("valor:overlay:open", () => views++);
    window.dispatchEvent(new PageTransitionEvent("pageshow", { persisted: true }));
  });
  await idle();
  assert.deepEqual(await page.evaluate(() => [views, document.activeElement === icon, drawer.hidden || drawer.inert]), [0, true, true]);
});

for (const [side, selector] of sides.entries()) {
  test(selector + " keeps a newer draft, rejects an unconfirmed note and only reports a matching save", async (t) => {
    const { page, root, idle, reply, status } = await setup(t, side, bundle(cart({ note: "old" })));
    await reply(bundle(cart({ note: "old" })));
    await root.evaluate((el) => el.updateNote("new"));
    assert.deepEqual(await status(), ["Yritä " + words]);
    await reply(bundle(cart({ note: "first" })), 200, { hold: true });
    const field = root.locator("[data-cart-note]");
    if (side) await root.locator(".valor-cart-note summary").click();
    await field.fill("first");
    await field.blur();
    await page.waitForFunction(() => window.release);
    await field.fill("second");
    await page.evaluate(() => window.release());
    await idle();
    assert.equal(await field.inputValue(), "second");
    assert.deepEqual(await page.evaluate(() => posts.map((p) => p.note)), ["new", "first"]);
    assert.equal(await page.locator(sides[1 - side] + " [data-cart-note]").inputValue(), "first");
  });

  test(selector + " holds a focused Apply through replacement unless the buyer moves away", async (t) => {
    const { root, reply, idle, page } = await setup(t, side);
    const input = root.locator("[data-discount-input]");
    const apply = root.locator("[data-discount-apply]");
    for (const code of ["ONE", "TWO"]) {
      await input.fill(code);
      await reply(bundle(cart({ order: [codeOf(code)] })), 200, { hold: true });
      await apply.press("Enter");
      await page.waitForFunction(() => window.release);
      if (code === "TWO") await root.locator("[name=checkout]").focus();
      await page.evaluate(() => { window.release(); delete window.release; });
      await idle();
      assert.equal(await page.evaluate(() => document.activeElement.matches("[data-discount-apply]")), code === "ONE");
      if (code === "TWO") assert.equal(await page.evaluate(() => document.activeElement.name), "checkout");
    }
  });
}

test("a page quantity typed before passive replacement is committed once on blur", async (t) => {
  const { root, page, idle } = await setup(t);
  const input = root.locator("[data-quantity-field]");
  await input.fill("6");
  await page.evaluate(() => main.renderSection(current.sections["main-cart"]));
  assert.equal(await input.inputValue(), "6");
  assert.deepEqual(await page.evaluate(() => posts), []);
  await input.blur();
  await idle();
  assert.deepEqual(await page.evaluate(() => posts.map((p) => [p.id, p.quantity])), [["42:key", 6]]);
});

test("a refusal to remove a code leaves its pill and never announces removal", async (t) => {
  const active = bundle(cart({ order: [codeOf("SAVE")] }));
  const { root, reply, status, idle } = await setup(t, 0, active);
  await reply(active);
  await root.locator("[data-discount-remove]").press("Enter");
  await idle();
  assert.deepEqual(await status(), ["Yritä " + words]);
  assert.equal(await root.locator("[data-discount-remove]").count(), 1);
});

test("a drawer redraw keeps a saved note open with its selection", async (t) => {
  const { page, root } = await setup(t, 1, bundle(cart({ note: "saved" })));
  await root.locator(".valor-cart-note summary").click();
  const field = root.locator("[data-cart-note]");
  await field.focus();
  await field.evaluate((el) => el.setSelectionRange(1, 4));
  await page.evaluate(() => drawer.renderFromSections(current.sections));
  assert.deepEqual(await field.evaluate((el) => [document.activeElement === el, el.selectionStart, el.selectionEnd]), [true, 1, 4]);
});

test("a dirty note on the open page survives a redraw containing a new collapsed note", async (t) => {
  const { page, root } = await setup(t, 0, bundle(cart({ note: "saved" })));
  const field = root.locator("[data-cart-note]");
  await field.fill("draft");
  await page.evaluate((html) => main.renderSection(html), bundle(cart()).sections["main-cart"]);
  assert.deepEqual(await field.evaluate((el) => [el.value, document.activeElement === el, el.closest("details").open]), ["draft", true, true]);
});

for (const [side, selector] of sides.entries()) {
  test(selector + " follows a focused upload or safety summary on the verified line", async (t) => {
    const data = rows("A", "B");
    const warning = { title: "Warning", content: "<p>Keep dry</p>", display_preferences: { value: { surfaces: ["cart"] } } };
    for (const item of data.items) {
      item.properties.push(["First", "/uploads/a.png"], ["Second", "/uploads/b.png"]);
      item.product.metafields = { shopify: { disclosure: { value: [warning] } } };
    }
    const { page, root } = await setup(t, side, bundle(data));
    const redraw = () => page.evaluate(([side, fresh]) => {
      if (side) drawer.renderFromSections(fresh.sections);
      else main.renderSection(fresh.sections["main-cart"]);
    }, [side, bundle(data)]);
    const control = (key, name) => root.locator('[data-cart-item][data-key="' + key + '"] ' + name);
    const second = 'a[href="/uploads/b.png"]';
    await control("A", second).focus();
    data.items[0].key = "A2";
    data.items.reverse();
    await redraw();
    const focused = await control("A2", second).evaluate((el) => el === document.activeElement);
    await control("A2", "summary").press("Enter");
    await redraw();
    const expanded = await control("A2", "summary").evaluate((el) => [el === document.activeElement, el.parentElement.open]);
    assert.deepEqual([focused, ...expanded], [true, true, true]);
  });
}

for (const [side, selector] of sides.entries()) {
  for (const wrapped of [true, false]) {
    test(selector + " confirms an order code with " + (wrapped ? "wrapped" : "flat") + " allocations", async (t) => {
      const { page, root, reply, idle, status } = await setup(t, side);
      const application = { ...codeOf("0JVCPJWKKX1K"), allocation_method: "across", target_selection: "all",
        target_type: "line_item", total_allocated_amount: 500, value: "5.0", value_type: "fixed_amount" };
      const data = bundle({ ...cart({ order: [application], codes: [{ code: "0jvcpjwkkx1k", applicable: true }] }),
        items_subtotal_price: 8000, total_price: 7500 });
      if (wrapped) data.cart_level_discount_applications = [{ amount: 500, discount_application: application }];
      const totals = () => page.locator(".valor-cart-amounts").evaluateAll((hosts) => hosts.map((host) =>
        [...host.querySelectorAll(".valor-cart-amounts__row")].map((row) => row.textContent.trim().replace(/\s+/g, " "))));
      const expected = ["Subtotal 8000", "− 0JVCPJWKKX1K −EUR 5", "Total 7500"];
      await reply(data);
      const field = root.locator("[data-discount-input]");
      await field.fill(application.title);
      await field.press("Enter");
      await idle();
      assert.deepEqual(await status(), ["Käytössä"]);
      assert.equal(await root.locator("[data-discount-message]").textContent(), "0JVCPJWKKX1K applied");
      assert.deepEqual(await totals(), [expected, expected]);
      assert.equal(await field.inputValue(), "");
      const previous = await root.locator(".valor-cart-amounts").elementHandle();
      await reply(wrapped ? data : { ...data, sections: undefined });
      await root.evaluate((el) => el.changeLine(1, 2));
      await idle();
      assert.equal(await page.locator("[data-shipping-discount-notice]").count(), 0);
      assert.equal(await root.locator("[data-discount-remove]").count(), 1);
      assert.deepEqual(await totals(), [expected, expected]);
      assert.equal(await previous.evaluate((node) => node.isConnected), false);
      assert.deepEqual(await status(), ["Summa 8000"]);
      await reply(bundle(cart()));
      await root.locator("[data-discount-remove]").click();
      await idle();
      assert.deepEqual(await totals(), [["Subtotal 2000"], ["Subtotal 2000"]]);
      assert.deepEqual(await status(), ["Pois"]);
    });
  }

  test(selector + " draws changed line prices and totals even when a code is refused", async (t) => {
    const { root, reply, idle, status } = await setup(t, side);
    const data = cart({ codes: [{ code: "bad", applicable: false }], line: [codeOf("Automatic", "automatic")] });
    data.total_price = data.items_subtotal_price = data.items[0].final_line_price = 1600;
    await reply(bundle(data));
    const input = root.locator("[data-discount-input]");
    await input.fill("BAD");
    await input.press("Enter");
    await idle();
    assert.deepEqual(await status(), ["Ei käy"]);
    assert.equal(await root.locator("[data-discount-message]").textContent(), "Ei käy");
    assert.equal(await input.inputValue(), "BAD");
    assert.ok(await input.evaluate((e) => e === document.activeElement));
    assert.equal(await root.locator(".valor-cart-item__price").textContent(), "EUR 16");
    assert.equal(await root.locator(".valor-cart__totals-value").first().textContent(), "1600");
    assert.equal(await root.locator("[data-discount-remove]").count(), 0);
  });

  for (const shipping of [false, true]) {
    const kind = shipping ? "a script-added shipping code" : "an order code";

    test(selector + " clears a refused draft when it becomes " + kind, async (t) => {
      const { root, reply, idle } = await setup(t, side);
      const input = root.locator("[data-discount-input]");
      await input.fill("  Spring ");
      await reply(bundle(cart({ codes: [{ code: "spring", applicable: false }] })));
      await input.press("Enter");
      await idle();
      assert.equal(await input.inputValue(), "  Spring ");
      const active = bundle(cart({ order: shipping ? [] : [codeOf("SPRING")] }));
      active.discount_codes = [{ code: "spring", applicable: true }];
      await reply(active);
      await root.evaluate((el) => el.changeLine(1, 2));
      await idle();
      assert.equal(await root.locator("[data-discount-remove]").count(), 1);
      assert.equal(await root.locator("[data-shipping-pill]").count(), Number(shipping));
      assert.equal(await input.inputValue(), "");
    });

    test(selector + " keeps a prefix matching " + kind + " already active before a queued redraw", async (t) => {
      const active = bundle(cart({ order: shipping ? [] : [codeOf("VIP")] }));
      active.discount_codes = [{ code: "vip", applicable: true }];
      const { page, root, reply, idle } = await setup(t, side, active);
      const input = root.locator("[data-discount-input]");
      const pills = root.locator("[data-discount-remove]");
      await pills.waitFor({ state: "attached" });
      await reply(active, 200, { hold: true });
      await root.evaluate((el) => { el.changeLine(1, 2); });
      await page.waitForFunction(() => !!window.release);
      await input.fill("ViP");
      await page.evaluate(() => window.release());
      await idle();
      assert.equal(await input.inputValue(), "ViP");
      await input.pressSequentially("20");
      assert.equal(await input.inputValue(), "ViP20");
      assert.equal(await pills.count(), 1);
      assert.equal(await root.locator("[data-shipping-pill]").count(), Number(shipping));
      await reply({ ...active, discount_codes: [...active.discount_codes, { code: "other", applicable: true }] });
      await root.evaluate((el) => el.changeLine(1, 3));
      await idle();
      assert.equal(await pills.count(), 2);
      assert.equal(await input.inputValue(), "ViP20");
    });
  }

  test(selector + " clears the live sentence between consecutive removals", async (t) => {
    const { page, root, idle, reply, status } = await setup(t, side, bundle(rows("A", "B")));
    await root.locator("[data-cart-live-region]").evaluate((live) => {
      window.changes = [];
      new MutationObserver(() => changes.push(live.textContent)).observe(live, { childList: true });
    });
    for (const cart of [rows("B"), rows()]) {
      await reply(bundle(cart));
      await root.locator("[data-line-remove]").first().press("Enter");
      await idle();
      assert.deepEqual(await status(), ["Poistettu"]);
    }
    assert.deepEqual(await page.evaluate(() => changes), ["Poistettu", "", "Poistettu"]);
  });

  test(selector + " announces its displayed subtotal with and without a cart discount", async (t) => {
    const { root, reply, idle, status } = await setup(t, side);
    const discounted = cart({ order: [{ ...codeOf("SAVE"), total_allocated_amount: 500 }] });
    for (const [data, expected] of [
      [{ ...discounted, items_subtotal_price: 8000, total_price: 7500 }, "8000"],
      [{ ...cart(), items_subtotal_price: 8000, total_price: 7500 }, "7500"],
    ]) {
      await reply(bundle(data));
      await root.evaluate((el) => el.changeLine(1, 2));
      await idle();
      const shown = await root.locator(".valor-cart__totals-value").first().textContent();
      assert.equal(shown, expected);
      assert.deepEqual(await status(), ["Summa " + expected]);
    }
  });
}

test("main-cart on a non-cart template sends quantities and codes with the drawer disabled", async (t) => {
  const { page, root, reply, idle } = await setup(t, 0, bundle(cart()), 990, { drawer: false });
  await reply(bundle(cart()));
  const field = root.locator("[data-quantity-field]");
  await field.fill("3");
  await field.press("Enter");
  await idle();
  await reply(bundle(cart({ order: [codeOf("SAVE")] })));
  const input = root.locator("[data-discount-input]");
  await input.fill("SAVE");
  await input.press("Enter");
  await idle();
  assert.deepEqual(await page.evaluate(() => posts.map((post) => post.discount || [post.id, post.quantity])), [["42:key", 3], "SAVE"]);
  assert.deepEqual(cartScripts(false), cartScripts(true));
  assert.deepEqual(cartScripts(true, { pageType: "page", discount: false }), cartScripts(true));
});

test("without showModal the header link keeps native navigation and the host stays hidden", async (t) => {
  const { page } = await setup(t, 0, bundle(cart()), 990, { modal: false });
  await page.evaluate(() => {
    document.addEventListener("click", (event) => {
      window.intercepted = event.defaultPrevented;
      event.preventDefault();
    }, { once: true });
  });
  await page.locator(".valor-header__cart").press("Enter");
  assert.deepEqual(await page.evaluate(() => [intercepted, icon.getAttribute("role"), icon.getAttribute("href"),
    drawer.hidden, document.body.classList.contains("valor-cart-drawer-open")]), [false, null, "/cart", true, false]);
});

test("undoing a page note leaves it ready for the drawer's next save and checkout", async (t) => {
  const { page, root, idle, reply } = await setup(t, 0, bundle(cart({ note: "old" })));
  const note = root.locator("[data-cart-note]");
  await note.fill("changed");
  await note.fill("old");
  await note.blur();
  await idle();
  assert.deepEqual(await page.evaluate(() => posts), []);
  await reply(bundle(cart({ note: "saved" })));
  await page.locator(".valor-header__cart").press("Enter");
  await page.locator("valor-cart-drawer summary").press("Enter");
  const other = page.locator("valor-cart-drawer [data-cart-note]");
  await other.fill("saved");
  await other.blur();
  await idle();
  await page.keyboard.press("Escape");
  assert.equal(await note.inputValue(), "saved");
  await page.evaluate(() => main.renderSection(current.sections["main-cart"]));
  await root.locator("[data-cart-checkout]").click();
  assert.deepEqual(await page.evaluate(() => [posts.map((post) => post.note), submitted]), [["saved"], ["saved"]]);
});

test("a failed drawer change and failed recovery each log once, with one shopper message", async (t) => {
  const { page, root, status, idle } = await setup(t, 1);
  await idle();
  const errors = [];
  page.on("console", (message) => { if (message.type() === "error") errors.push(message.text()); });
  await page.evaluate(() => {
    window.fetch = async (url) => { throw Error(url.includes("section_id=") ? "lost section" : "lost change"); };
  });
  await root.evaluate((el) => el.changeLine(1, 3));
  assert.deepEqual(await status(), ["Yritä " + words]);
  assert.equal(errors.length, 2);
  assert.match(errors[0], /lost change/);
  assert.match(errors[1], /lost section/);
});

test("the section owns its dependencies in a layout without the drawer, with the drawer setting on", () => {
  const shared = ["cart-surface", "cart-discounts"];
  assert.deepEqual(cartScripts(true, { pageType: "password" }), [...shared, "cart-page"]);
  assert.deepEqual(cartScripts(true), ["storefront-events", ...shared, "cart-page", "cart-drawer", "quantity-input"]);
  assert.deepEqual(cartScripts(true, { main: false }), ["storefront-events", ...shared, "cart-drawer", "quantity-input"]);
});

test("a third matching status during the empty interval is distinct and newer wording cancels stale repeats", async (t) => {
  const { page, idle } = await setup(t, 1);
  await idle();
  await page.clock.install();
  await page.evaluate(async () => {
    window.changes = [];
    const live = drawer.querySelector("[data-cart-live-region]");
    new MutationObserver(() => changes.push(live.textContent)).observe(live, { childList: true });
    drawer.announce("Saved");
    await Promise.resolve();
    drawer.announce("Saved");
    drawer.announce("Saved");
  });
  await page.clock.runFor(250);
  assert.deepEqual(await page.evaluate(() => changes), ["Saved", "", "Saved", "", "Saved"]);
  await page.evaluate(() => {
    drawer.announce("Saved");
    drawer.announce("Removed");
  });
  await page.clock.runFor(100);
  assert.equal(await page.evaluate(() => changes.at(-1)), "Removed");
});
