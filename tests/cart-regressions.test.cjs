const { test, before, after } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const playwright = require("playwright");
const { Liquid } = require("liquidjs");

// VALOR_BROWSER=webkit|firefox runs the same tests on another engine
// (webkit = Safari's engine); chromium by default.
const engine = playwright[process.env.VALOR_BROWSER || "chromium"];

// All storefront requests stay inside this fixture. No store credentials,
// customer data, checkout or Shopify mutation endpoints are used.
const root = path.resolve(__dirname, "..");
const strings = JSON.parse(fs.readFileSync(path.join(root, "locales/en.default.json"))).cart;
const blockLiquid = new Liquid({ root: path.join(root, "snippets"), extname: ".liquid", cache: true });
require("./storefront-filters.cjs").registerStorefrontFilters(blockLiquid);
let browser;
before(async () => {
  browser = await engine.launch({ headless: true });
});
after(async () => {
  // WebKit on Windows can stall in close() after every test has passed;
  // npm test runs with --test-force-exit, so a stalled close can't hold the run.
  await Promise.race([browser?.close(), new Promise((resolve) => setTimeout(resolve, 5000).unref())]);
});

function gate() {
  let release;
  const promise = new Promise((resolve) => {
    release = resolve;
  });
  return { promise, release };
}

const escapeHtml = (value) =>
  String(value).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);

// As Shopify renders `item.properties | json | escape` (checked on a live
// store): an array of [name, value] pairs whose strings Liquid has already
// HTML-escaped, then escaped again for the attribute.
const liquidProperties = (properties) =>
  escapeHtml(JSON.stringify(Object.entries(properties || {}).map(([name, value]) => [escapeHtml(name), escapeHtml(value)])));

// What Liquid's md5 filter gives the page: a fingerprint of a block's output.
const fingerprint = (html) => `${html.length}-${[...html].reduce((h, c) => (h * 31 + c.charCodeAt(0)) >>> 0, 7)}`;

// blocks: (cart) => [{ id, html, app }], the blocks of the cart page's summary
// as sections/main-cart.liquid prints them: a Custom Liquid block with its id
// and a fingerprint of its output, an app block (app: true) with its id only.
function markup(cart, surface, blocks) {
  const rows = cart.items
    .map(
      (item, i) => `
    <li data-cart-item data-line="${i + 1}" data-key="${item.key}" data-variant-id="${item.variant_id}"
      data-selling-plan-id="" data-properties="${liquidProperties(item.properties)}">
      <input data-quantity-field data-qty-input data-line="${i + 1}" value="${item.quantity}">
      <button data-line-remove data-line="${i + 1}">Remove ${item.key}</button>
      <div data-line-error data-line="${i + 1}"><small></small></div>
    </li>`,
    )
    .join("");
  const codes = cart.discount_codes
    .filter((d) => d.applicable !== false)
    .map(
      (d) => `
    <li data-discount-code="${d.code}"><button data-discount-remove data-discount-code="${d.code}">Remove</button></li>`,
    )
    .join("");
  // Mirrors the real forms. The cart page's form#cart (whose own submit is
  // Check out) wraps the lines and the summary, blocks and all. When a block
  // puts out a form of its own, the cart form ends before the summary
  // instead, and what belongs to it from out there names it. The drawer's
  // checkout form sits after the lines.
  const checkout = `<button type="submit" name="checkout" id="${surface}-checkout"${surface === "page" ? ' form="cart" data-cart-checkout' : ""}>Check out</button>`;
  const items = `<valor-cart-items><ul>${rows}</ul></valor-cart-items>`;
  const blockList = blocks ? blocks(cart) : [];
  const summaryBlocks = blockList
    .map((block) =>
      block.app
        ? `<div class="valor-cart__block valor-cart__block--app" data-cart-block="${block.id}">${block.html}</div>`
        : `<div class="valor-cart__block valor-cart__block--custom-liquid" data-cart-block="${block.id}" data-cart-block-version="${fingerprint(block.html)}">${block.html}</div>`,
    )
    .join("");
  const summary = `<aside data-cart-summary><div class="valor-cart__summary-inner"><div class="valor-cart__blocks">${summaryBlocks}</div>${checkout}</div></aside>`;
  const ownForm = blockList.some((block) => {
    const html = block.html.toLowerCase();
    return html.includes("<form") && blockLiquid.renderFileSync("block-has-form", { html }) === "true";
  });
  const pageBody = ownForm
    ? `<div class="valor-cart__layout"><form id="cart" action="/cart" method="post" data-cart-form data-cart-items-wrapper>${items}</form>${summary}</div>`
    : `<form id="cart" action="/cart" method="post" data-cart-form><div class="valor-cart__layout"><div data-cart-items-wrapper>${items}</div>${summary}</div></form>`;
  const body =
    surface === "page" ? pageBody : `${items}<form id="ValorCartDrawerForm" action="/cart" method="post">${checkout}</form>`;
  const notice = surface === "page" ? "<div data-cart-notice><small></small></div>" : "";
  const drawer = surface === "drawer";
  return `<valor-cart-${surface} id="${surface === "drawer" ? "ValorCartDrawer" : "CartPage"}"
    data-strings-error-generic="${strings.error_generic}" data-strings-line-changed="${strings.line_changed}"
    data-section-id="main-cart" data-cart-item-count="${cart.item_count}">
    ${drawer ? '<dialog class="valor-cart-drawer__dialog" style="position:static;display:block"><aside>' : ""}
    ${notice}${body}
    <div data-discount-form><input id="ValorCartDiscountInput" data-discount-input>
      <button data-discount-apply>Apply</button><p data-discount-message></p></div>
    <ul data-active-discounts>${codes}</ul>${drawer ? '</aside>' : ''}<p data-cart-live-region></p>
    ${drawer ? '</dialog>' : ''}
  </valor-cart-${surface}>`;
}

async function fixture(t, options = {}) {
  const page = await browser.newPage();
  const errors = [];
  page.on("pageerror", (error) => errors.push(error.message));
  const state = {
    // An item is a key (all lines share variant 1) or { key, variant, properties }.
    items: (options.items || ["A", "B", "C"]).map((item) => {
      const { key, variant = 1, properties = {} } = typeof item === "string" ? { key: item } : item;
      return { key, id: variant, variant_id: variant, properties, selling_plan_allocation: null, quantity: 1 };
    }),
    codes: options.codes || [],
    requests: [],
    missingSections: false,
    hook: null,
  };
  function snapshot() {
    return {
      items: structuredClone(state.items),
      item_count: state.items.reduce((sum, item) => sum + item.quantity, 0),
      currency: "EUR",
      total_price: 1000,
      items_subtotal_price: 1000,
      discount_codes: state.codes.map((code) => ({ code, applicable: code !== "INVALID" })),
    };
  }
  function withSections() {
    const cart = snapshot();
    if (!state.missingSections)
      cart.sections = { "cart-drawer": markup(cart, "drawer"), "main-cart": markup(cart, "page", options.blocks) };
    return cart;
  }
  await page.route("http://valor.test/**", async (route) => {
    const request = route.request();
    const url = new URL(request.url());
    if (url.pathname === "/standard-events.js" && process.env.VALOR_STANDARD_EVENTS) {
      return route.fulfill({
        contentType: "text/javascript",
        body: fs.readFileSync(process.env.VALOR_STANDARD_EVENTS, "utf8"),
      });
    }
    if (url.pathname.startsWith("/assets/")) {
      await route.fulfill({
        contentType: "text/javascript",
        body: fs.readFileSync(path.join(root, url.pathname), "utf8"),
      });
      return;
    }
    // options.serve: (path) => { body, status, contentType, delay }, a file
    // that a block's own markup asks for (a script, say).
    const served = options.serve && options.serve(url.pathname);
    if (served) {
      if (served.delay) await new Promise((resolve) => setTimeout(resolve, served.delay));
      await route.fulfill({
        status: served.status || 200,
        contentType: served.contentType || "text/javascript",
        body: served.body || "",
      });
      return;
    }
    if (request.isNavigationRequest()) {
      await route.fulfill({
        contentType: "text/html",
        body: `<!doctype html><html><body>
        <a class="valor-header__cart"><span class="valor-cart-count">${snapshot().item_count}</span>
          <span data-cart-count-text data-template="Cart (%count%)"></span></a>
        <output id="in-cart"></output>
        ${options.drawer === false ? "" : markup(snapshot(), "drawer")}
        ${options.page === false ? "" : markup(snapshot(), "page", options.blocks)}
        <script>window.Shopify = { routes: { root: '/' } };
          window.submits = 0; document.addEventListener('submit', function(e) {
            if (!e.defaultPrevented) { window.submits++; e.preventDefault(); }
          });
          window.broadcasts = []; document.addEventListener('valor:cart:updated', function(e) {
            broadcasts.push(e.detail.item_count); document.querySelector('#in-cart').textContent = e.detail.item_count;
          });</script>
        ${process.env.VALOR_STANDARD_EVENTS ? '<script type="module">import * as SE from "/standard-events.js"; window.StandardEvents=SE;</script>' : ""}
        <script src="/assets/storefront-events.js" defer></script>
        <script src="/assets/cart-surface.js" defer></script>
        <script src="/assets/cart-discounts.js" defer></script>
        <script src="/assets/cart-page.js" defer></script>
        ${options.drawerScript === false ? "" : '<script src="/assets/cart-drawer.js" defer></script>'}
      </body></html>`,
      });
      return;
    }
    const entry = { path: url.pathname, section: url.searchParams.get("section_id"), method: request.method() };
    state.requests.push(entry);
    let body;
    if (request.method() === "POST") {
      entry.body = request.postDataJSON();
      if (url.pathname === "/cart/change.js") {
        const item = entry.body.id
          ? state.items.find((item) => item.key === entry.body.id)
          : state.items[entry.body.line - 1];
        if (!item) {
          await route.fulfill({ status: 422, json: { message: "Unknown line" } });
          return;
        }
        item.quantity = entry.body.quantity;
        state.items = state.items.filter((item) => item.quantity > 0);
      }
      if (Object.hasOwn(entry.body, "discount")) state.codes = entry.body.discount.split(",").filter(Boolean);
      body = withSections();
    } else {
      body = entry.section ? markup(snapshot(), entry.section === "cart-drawer" ? "drawer" : "page", options.blocks) : snapshot();
    }
    const response = { status: 200, body };
    if (state.hook) await state.hook(entry, response);
    await route.fulfill(
      typeof response.body === "string"
        ? { status: response.status, contentType: "text/html", body: response.body }
        : { status: response.status, json: response.body },
    );
  });
  t.after(async () => {
    await page.close();
    assert.deepEqual(errors, [], "no unhandled browser errors");
  });
  if (options.hook) state.hook = options.hook;
  if (options.init) await page.addInitScript(options.init);
  await page.goto("http://valor.test/cart");
  if (!options.hook) await page.waitForLoadState("networkidle");
  return { page, state, snapshot, withSections };
}

for (const surface of ["drawer", "page"]) {
  test(
    `queued ${surface} removals keep A/B/C identity, including duplicate variants`,
    { timeout: 15000 },
    async (t) => {
      const held = gate();
      const f = await fixture(t, { hook: (entry) => (entry.path === "/cart.js" ? held.promise : undefined) });
      await f.page.evaluate((surface) => {
        const host = document.querySelector(`valor-cart-${surface}`);
        host.querySelector('[data-line-remove][data-line="1"]').click();
        host.querySelector('[data-line-remove][data-line="2"]').click();
      }, surface);
      held.release();
      await f.page.waitForFunction(() => document.querySelector(".valor-cart-count").textContent === "1");
      assert.deepEqual(
        f.state.items.map((item) => item.key),
        ["C"],
      );
      assert.deepEqual(
        f.state.requests.filter((r) => r.method === "POST").map((r) => r.body.id),
        ["A", "B"],
      );
    },
  );
}

for (const surfaces of [
  ["drawer", "drawer"],
  ["page", "page"],
  ["drawer", "page"],
  ["page", "drawer"],
]) {
  test(`queued discount removals preserve both intents: ${surfaces.join(" then ")}`, { timeout: 15000 }, async (t) => {
    const held = gate();
    const f = await fixture(t, {
      codes: ["SAVE10", "SAVE20"],
      hook: (entry) => (entry.path === "/cart.js" ? held.promise : undefined),
    });
    await f.page.evaluate((surfaces) => {
      window.operations = Promise.all(
        surfaces.map((surface, i) =>
          document.querySelector(`valor-cart-${surface}`).removeDiscount(i ? "SAVE20" : "SAVE10"),
        ),
      );
    }, surfaces);
    held.release();
    await f.page.evaluate(() => window.operations);
    assert.deepEqual(f.state.codes, []);
    assert.deepEqual(
      f.state.requests.filter((r) => r.method === "POST").map((r) => r.body.discount),
      ["SAVE20", ""],
    );
  });
}

test(
  "queued remove and apply preserve the intended set and release it after completion",
  { timeout: 15000 },
  async (t) => {
    const held = gate();
    const f = await fixture(t, {
      codes: ["SAVE10", "SAVE20"],
      hook: (entry) => (entry.path === "/cart.js" ? held.promise : undefined),
    });
    await f.page.evaluate(() => {
      const drawer = document.querySelector("valor-cart-drawer");
      const page = document.querySelector("valor-cart-page");
      const first = drawer.removeDiscount("SAVE10");
      window.operations = Promise.all([
        first,
        page.applyDiscount("SAVE30"),
      ]);
    });
    held.release();
    await f.page.evaluate(() => window.operations);
    assert.deepEqual(f.state.codes, ["SAVE20", "SAVE30"]);
    await f.page.evaluate(() => document.querySelector("valor-cart-page").removeDiscount("save30"));
    assert.deepEqual(f.state.codes, ["SAVE20"]);
  },
);

test("fallback preserves a synchronous section start generation", { timeout: 15000 }, async (t) => {
  const f = await fixture(t, { drawer: false, drawerScript: false, items: ["A"] });
  const held = gate();
  const started = gate();
  let sections = 0;
  f.state.missingSections = true;
  f.state.hook = (entry) => {
    if (entry.section && ++sections === 1) {
      started.release();
      return held.promise;
    }
  };
  await f.page.evaluate(() => {
    window.oldRefresh = document.querySelector("valor-cart-page").refreshSection({ strict: true });
  });
  await started.promise;
  await f.page.evaluate(() => {
    window.change = document.querySelector("valor-cart-page").changeLine(1, 2);
  });
  await f.page.waitForFunction(() => document.querySelector(".valor-cart-count").textContent === "2");
  held.release();
  await f.page.evaluate(() => Promise.all([window.oldRefresh, window.change]));
  assert.equal(sections, 2);
  assert.equal(await f.page.locator("[data-quantity-field]").inputValue(), "2");
});

test("quantity mutations and strict refresh share one queue", { timeout: 15000 }, async (t) => {
  const f = await fixture(t, { items: ["A"] });
  const held = gate();
  const started = gate();
  f.state.hook = (entry) => {
    if (entry.body?.quantity === 2) {
      started.release();
      return held.promise;
    }
  };
  await f.page.evaluate(() => {
    const drawer = document.querySelector("valor-cart-drawer");
    window.operations = Promise.all([
      drawer.changeLine(1, 2),
      drawer.changeLine(1, 3),
      ValorCartDrawer.refreshCartUI({ strict: true }),
    ]);
  });
  await started.promise;
  assert.equal(f.state.requests.filter((r) => r.method === "POST").length, 1);
  held.release();
  await f.page.evaluate(() => window.operations);
  for (const surface of ["drawer", "page"])
    assert.equal(await f.page.locator(`valor-cart-${surface} [data-quantity-field]`).inputValue(), "3");
  assert.equal(await f.page.locator(".valor-cart-count").textContent(), "3");
  assert.equal(await f.page.locator("#in-cart").textContent(), "3");
});

for (const failure of ["drawer-http", "drawer-markup", "page-http", "page-markup", "cart-http"]) {
  test(`strict refresh rejects ${failure}`, { timeout: 15000 }, async (t) => {
    const f = await fixture(t);
    f.state.hook = (entry, response) => {
      const target = failure.startsWith("drawer")
        ? entry.section === "cart-drawer"
        : failure.startsWith("page")
          ? entry.section === "main-cart"
          : entry.path === "/cart.js";
      if (target) {
        response.body = "<p>Service unavailable</p>";
        response.status = failure.endsWith("http") ? 500 : 200;
      }
    };
    assert.equal(
      await f.page.evaluate(() =>
        ValorCartDrawer.refreshCartUI({ strict: true }).then(
          () => "handled",
          () => "failed",
        ),
      ),
      "failed",
    );
  });
}

test("a note completing during a cart read still produces the current broadcast", { timeout: 15000 }, async (t) => {
  const f = await fixture(t, { items: ["A"], page: false });
  const held = gate();
  const started = gate();
  let reads = 0;
  f.state.hook = (entry) => {
    if (entry.path === "/cart.js" && ++reads === 1) {
      started.release();
      return held.promise;
    }
  };
  await f.page.evaluate(() => {
    window.published = document.querySelector("valor-cart-drawer")._broadcastCartState(undefined, true);
  });
  await started.promise;
  // Model a completed external note write: it invalidates the pending read
  // without publishing a snapshot of its own.
  f.state.items[0].quantity = 2;
  await f.page.evaluate(() => ValorEvents.cartMutated());
  held.release();
  await f.page.evaluate(() => window.published);
  assert.equal(reads, 2);
  assert.equal(await f.page.locator("#in-cart").textContent(), "2");
});

test("broadcasts never regress after more than four invalidated reads", { timeout: 15000 }, async (t) => {
  const f = await fixture(t, { items: ["A"], page: false });
  const holds = Array.from({ length: 5 }, () => ({ started: gate(), held: gate() }));
  let reads = 0;
  f.state.hook = (entry) => {
    if (entry.path === "/cart.js") {
      const hold = holds[reads++];
      if (hold) {
        hold.started.release();
        return hold.held.promise;
      }
    }
  };
  await f.page.evaluate(() => {
    window.published = document.querySelector("valor-cart-drawer")._broadcastCartState(undefined, true);
  });
  for (let i = 0; i < holds.length; i++) {
    await holds[i].started.promise;
    f.state.items[0].quantity = i + 2;
    await f.page.evaluate((cart) => ValorCartDrawer.publishCartState(cart, ValorEvents.cartMutated()), f.snapshot());
    holds[i].held.release();
  }
  await f.page.evaluate(() => window.published);
  const broadcasts = await f.page.evaluate(() => window.broadcasts);
  assert.deepEqual(
    broadcasts,
    [...broadcasts].sort((a, b) => a - b),
  );
  assert.equal(broadcasts.at(-1), 6);
  assert.equal(reads, 6);
});

for (const drawer of [true, false]) {
  test(
    `overlapping external refreshes finish with the newest cart, drawer=${drawer}`,
    { timeout: 15000 },
    async (t) => {
      const f = await fixture(t, { items: ["A"], drawer });
      const held = gate();
      const started = gate();
      let reads = 0;
      f.state.hook = (entry) => {
        if ((drawer ? entry.section === "cart-drawer" : entry.path === "/cart.js") && ++reads === 1) {
          started.release();
          return held.promise;
        }
      };
      await f.page.evaluate(() => {
        window.oldRefresh = ValorCartDrawer.refreshCartUI({ strict: true });
      });
      await started.promise;
      f.state.items[0].quantity = 3;
      await f.page.evaluate(() => {
        window.newRefresh = ValorCartDrawer.refreshCartUI({ strict: true });
      });
      held.release();
      await f.page.evaluate(() => Promise.all([window.oldRefresh, window.newRefresh]));
      for (const surface of drawer ? ["drawer", "page"] : ["page"]) {
        assert.equal(await f.page.locator(`valor-cart-${surface} [data-quantity-field]`).inputValue(), "3");
      }
      assert.equal(await f.page.locator(".valor-cart-count").textContent(), "3");
    },
  );
}

test(
  "an own page broadcast during refresh does not suppress the following drawer change",
  { timeout: 15000 },
  async (t) => {
    const f = await fixture(t, { items: ["A"] });
    const held = gate();
    const started = gate();
    let sections = 0;
    f.state.hook = (entry) => {
      if (entry.section === "main-cart" && ++sections === 1) {
        started.release();
        return held.promise;
      }
    };
    await f.page.evaluate(() => {
      window.refresh = document.querySelector("valor-cart-page").refreshSection({ strict: true });
    });
    await started.promise;
    await f.page.evaluate(() => {
      window.change = document.querySelector("valor-cart-page").changeLine(1, 2);
    });
    held.release();
    await f.page.evaluate(() => Promise.all([window.refresh, window.change]));
    await f.page.evaluate(() => document.querySelector("valor-cart-drawer").changeLine(1, 4));
    await f.page.waitForFunction(() => document.querySelector("valor-cart-page [data-quantity-field]").value === "4");
    assert.equal(await f.page.locator(".valor-cart-count").textContent(), "4");
  },
);

test("a failed discount request releases pending intent for the next action", { timeout: 15000 }, async (t) => {
  const f = await fixture(t, { codes: ["SAVE10", "SAVE20"] });
  let failed = false;
  f.state.hook = (entry, response) => {
    if (!failed && entry.method === "POST") {
      failed = true;
      f.state.codes = ["SAVE10", "SAVE20"];
      response.status = 500;
      response.body = { message: "Temporarily unavailable" };
    }
  };
  await f.page.evaluate(() => document.querySelector("valor-cart-drawer").removeDiscount("SAVE10"));
  await f.page.evaluate(() => document.querySelector("valor-cart-page").removeDiscount("SAVE20"));
  assert.deepEqual(f.state.codes, ["SAVE10"]);
});

for (const operation of ["discount", "note"]) {
  test(`a failed page ${operation} response must not be published as a cart`, { timeout: 15000 }, async (t) => {
    const f = await fixture(t, { codes: ["SAVE10"], items: ["A"] });
    f.state.hook = (entry, response) => {
      if (entry.method === "POST") {
        response.status = 500;
        response.body = { message: "Service unavailable" };
      }
    };
    await f.page.evaluate((operation) => {
      const host = document.querySelector("valor-cart-page");
      return operation === "discount" ? host.removeDiscount("SAVE10") : host.updateNote("Note");
    }, operation);
    await f.page.waitForLoadState("networkidle");
    assert.equal(await f.page.locator(".valor-cart-count").count(), 1);
    assert.equal(await f.page.locator(".valor-cart-count").textContent(), "1");
    assert.equal(await f.page.evaluate(() => broadcasts.every((count) => typeof count === "number")), true);
  });
}

test("Enter in a cart page quantity field saves the line and does not start checkout", { timeout: 15000 }, async (t) => {
  const f = await fixture(t, { drawer: false });
  const field = 'valor-cart-page [data-quantity-field][data-line="1"]';
  await f.page.fill(field, "3");
  await f.page.press(field, "Enter");
  await f.page.waitForFunction(() => document.querySelector(".valor-cart-count").textContent === "5");
  await f.page.waitForTimeout(300);
  assert.equal(await f.page.evaluate(() => window.submits), 0);
  assert.deepEqual(
    f.state.requests.filter((r) => r.method === "POST").map((r) => [r.body.id, r.body.quantity]),
    [["A", 3]],
  );
});

for (const surface of ["drawer", "page"]) {
  test(`${surface} checkout waits for a pending quantity save, then submits once`, { timeout: 15000 }, async (t) => {
    const held = gate();
    const f = await fixture(t, {
      [surface === "drawer" ? "page" : "drawer"]: false,
      hook: (entry) => (entry.path === "/cart/change.js" ? held.promise : undefined),
    });
    const field = `valor-cart-${surface} [data-quantity-field][data-line="1"]`;
    await f.page.fill(field, "2");
    await f.page.click(`#${surface}-checkout`);
    // A second tap while waiting must not post twice (the held button is aria-disabled).
    await f.page.click(`#${surface}-checkout`, { force: true });
    await f.page.waitForTimeout(700);
    assert.equal(await f.page.evaluate(() => window.submits), 0, "no checkout while the save is pending");
    held.release();
    await f.page.waitForFunction(() => window.submits === 1);
    await f.page.waitForTimeout(300);
    assert.equal(await f.page.evaluate(() => window.submits), 1, "exactly one checkout");
    assert.deepEqual(
      f.state.requests.filter((r) => r.method === "POST").map((r) => [r.body.id, r.body.quantity]),
      [["A", 2]],
    );
  });
}

test("a rejected quantity keeps the buyer on the cart page", { timeout: 15000 }, async (t) => {
  const f = await fixture(t, { drawer: false });
  f.state.hook = (entry, response) => {
    if (entry.path === "/cart/change.js") {
      response.status = 422;
      response.body = { status: 422, message: "You can only add 1 of this item to your cart." };
    }
  };
  const field = 'valor-cart-page [data-quantity-field][data-line="1"]';
  await f.page.fill(field, "9");
  await f.page.click("#page-checkout");
  await f.page.waitForLoadState("networkidle");
  await f.page.waitForTimeout(300);
  assert.equal(await f.page.evaluate(() => window.submits), 0);
  assert.equal(await f.page.locator("#page-checkout").getAttribute("aria-disabled"), null);
});

test("checkout goes through once after the wait cap when a quantity save never settles", { timeout: 40000 }, async (t) => {
  const never = new Promise(() => {});
  const f = await fixture(t, {
    drawer: false,
    hook: (entry) => (entry.path === "/cart/change.js" ? never : undefined),
  });
  const field = 'valor-cart-page [data-quantity-field][data-line="1"]';
  await f.page.fill(field, "2");
  await f.page.click("#page-checkout");
  await f.page.waitForTimeout(2000);
  assert.equal(await f.page.evaluate(() => window.submits), 0, "held while the save is pending");
  await f.page.waitForFunction(() => window.submits === 1, null, { timeout: 20000 });
  await f.page.waitForTimeout(500);
  assert.equal(await f.page.evaluate(() => window.submits), 1, "exactly one checkout after the cap");
  assert.equal(await f.page.locator("#page-checkout").getAttribute("aria-disabled"), null);
});

test("a rejection whose body arrives after the checkout tap keeps the buyer on the cart", { timeout: 20000 }, async (t) => {
  // Headers (422) arrive first; the JSON body is released only after Check out.
  const init = () => {
    const realFetch = window.fetch;
    window.fetch = function (url, options) {
      // Only the first save is delayed.
      if (!String(url).includes("/cart/change.js") || window.__gated) return realFetch(url, options);
      window.__gated = true;
      return realFetch(url, options).then(async (response) => {
        const text = await response.text();
        let release;
        const gateBody = new Promise((resolve) => (release = resolve));
        window.__releaseBody = release;
        window.__headersArrived = true;
        const stream = new ReadableStream({
          async start(controller) {
            await gateBody;
            controller.enqueue(new TextEncoder().encode(text));
            controller.close();
          },
        });
        return new Response(stream, { status: response.status, headers: { "Content-Type": "application/json" } });
      });
    };
  };
  const f = await fixture(t, { drawer: false, init });
  f.state.hook = (entry, response) => {
    if (entry.path === "/cart/change.js") {
      response.status = 422;
      response.body = { status: 422, message: "You can only add 1 of this item to your cart." };
    }
  };
  const field = 'valor-cart-page [data-quantity-field][data-line="1"]';
  await f.page.fill(field, "9");
  // Commit the edit with a blur (one save), so the later Check out tap does
  // not send a second save that would hide the race.
  await f.page.$eval(field, (el) => el.blur());
  await f.page.waitForFunction(() => window.__headersArrived === true);
  await f.page.click("#page-checkout");
  await f.page.waitForTimeout(200);
  await f.page.evaluate(() => window.__releaseBody());
  await f.page.waitForTimeout(800);
  assert.equal(await f.page.evaluate(() => window.submits), 0);
  assert.equal(await f.page.locator("#page-checkout").getAttribute("aria-disabled"), null);
});

test("drawer keeps a pending quantity edit when an earlier save re-renders the drawer", { timeout: 15000 }, async (t) => {
  const f = await fixture(t, { page: false });
  const field = (line) => `valor-cart-drawer [data-quantity-field][data-line="${line}"]`;
  await f.page.fill(field(1), "2"); // A, saved after the 500 ms debounce
  await f.page.waitForTimeout(200);
  await f.page.fill(field(2), "4"); // B, still debouncing when A's response re-renders the drawer
  await f.page.waitForFunction(() => document.querySelector(".valor-cart-count").textContent === "7", null, { timeout: 5000 });
  assert.deepEqual(
    f.state.requests.filter((r) => r.method === "POST").map((r) => [r.body.id, r.body.quantity]),
    [
      ["A", 2],
      ["B", 4],
    ],
  );
});

/* Shopify can give lines new keys when the cart changes (a discount that
   starts or stops applying re-keys the lines it touches). The first
   /cart/change.js renames lines as given before its response is built. */
function rekeyOnFirstChange(f, renames) {
  let done = false;
  return (entry, response) => {
    if (done || entry.path !== "/cart/change.js" || entry.method !== "POST" || response.status !== 200) return false;
    done = true;
    for (const [from, to] of Object.entries(renames)) f.state.items.find((item) => item.key === from).key = to;
    response.body = f.withSections();
    return true;
  };
}

const posts = (f) =>
  f.state.requests.filter((r) => r.method === "POST").map((r) => [r.body.id ?? `line ${r.body.line}`, r.body.quantity]);

test("a pending drawer edit follows its line to the new key after an earlier change re-keys it", { timeout: 15000 }, async (t) => {
  const f = await fixture(t, {
    page: false,
    items: [
      { key: "A", variant: 1 },
      { key: "B", variant: 2 },
      { key: "C", variant: 3 },
    ],
  });
  f.state.hook = rekeyOnFirstChange(f, { B: "B2" });
  const field = (line) => `valor-cart-drawer [data-quantity-field][data-line="${line}"]`;
  await f.page.fill(field(1), "2"); // A, saved after the 500 ms debounce
  await f.page.waitForTimeout(200);
  await f.page.fill(field(2), "4"); // B, still debouncing when A's response re-keys it
  await f.page.waitForFunction(() => document.querySelector(".valor-cart-count").textContent === "7", null, { timeout: 5000 });
  assert.deepEqual(posts(f), [
    ["A", 2],
    ["B2", 4],
  ]);
});

test("a pending drawer edit tells re-keyed lines of one variant apart by their properties", { timeout: 15000 }, async (t) => {
  const f = await fixture(t, {
    page: false,
    items: [
      { key: "A", variant: 1 },
      { key: "B", variant: 2, properties: { Engraving: `Left "A" & <B> 'C'` } },
      { key: "C", variant: 2, properties: { Engraving: `Right "A" & <B> 'C'` } },
    ],
  });
  f.state.hook = rekeyOnFirstChange(f, { B: "B2", C: "C2" });
  const field = (line) => `valor-cart-drawer [data-quantity-field][data-line="${line}"]`;
  await f.page.fill(field(1), "2");
  await f.page.waitForTimeout(200);
  await f.page.fill(field(2), "4");
  await f.page.waitForFunction(() => document.querySelector(".valor-cart-count").textContent === "7", null, { timeout: 5000 });
  assert.deepEqual(posts(f), [
    ["A", 2],
    ["B2", 4],
  ]);
});

test("a queued cart page change follows its line to the new key", { timeout: 15000 }, async (t) => {
  const held = gate();
  const f = await fixture(t, {
    drawer: false,
    items: [
      { key: "A", variant: 1 },
      { key: "B", variant: 2 },
      { key: "C", variant: 3 },
    ],
  });
  const rekey = rekeyOnFirstChange(f, { B: "B2" });
  f.state.hook = (entry, response) => (rekey(entry, response) ? held.promise : undefined);
  const field = (line) => `valor-cart-page [data-quantity-field][data-line="${line}"]`;
  await f.page.fill(field(1), "2");
  await f.page.$eval(field(1), (el) => el.blur());
  await f.page.waitForFunction(() => document.querySelector('valor-cart-page [data-line="1"]'));
  await f.page.fill(field(2), "4");
  await f.page.$eval(field(2), (el) => el.blur()); // queued behind A, which re-keys B
  held.release();
  await f.page.waitForFunction(() => document.querySelector(".valor-cart-count").textContent === "7", null, { timeout: 5000 });
  assert.deepEqual(posts(f), [
    ["A", 2],
    ["B2", 4],
  ]);
});

test("an edit whose line cannot be told apart after re-keying is not sent to a guessed line", { timeout: 15000 }, async (t) => {
  const held = gate();
  const f = await fixture(t, {
    drawer: false,
    items: [
      { key: "A", variant: 1 },
      { key: "B", variant: 2 },
      { key: "C", variant: 2 },
    ],
  });
  const rekey = rekeyOnFirstChange(f, { B: "B2", C: "C2" });
  f.state.hook = (entry, response) => (rekey(entry, response) ? held.promise : undefined);
  const field = (line) => `valor-cart-page [data-quantity-field][data-line="${line}"]`;
  await f.page.fill(field(1), "2");
  await f.page.$eval(field(1), (el) => el.blur());
  await f.page.fill(field(2), "4");
  await f.page.$eval(field(2), (el) => el.blur());
  held.release();
  // The page re-renders from the cart as it stands: B2 and C2 keep 1 each.
  await f.page.waitForFunction(
    () => document.querySelector('valor-cart-page [data-cart-item][data-line="2"]')?.getAttribute("data-key") === "B2",
    null,
    { timeout: 5000 },
  );
  await f.page.waitForLoadState("networkidle");
  assert.deepEqual(posts(f), [["A", 2]]);
  assert.equal(await f.page.locator(field(2)).inputValue(), "1");
  assert.deepEqual(
    f.state.items.map((item) => [item.key, item.quantity]),
    [
      ["A", 2],
      ["B2", 1],
      ["C2", 1],
    ],
  );
});

test("a pending drawer edit reads the cart when it changed outside the queue and re-keyed the line", { timeout: 15000 }, async (t) => {
  const f = await fixture(t, {
    page: false,
    items: [
      { key: "A", variant: 1 },
      { key: "B", variant: 2 },
      { key: "C", variant: 3 },
    ],
  });
  await f.page.fill('valor-cart-drawer [data-quantity-field][data-line="2"]', "4");
  // A change that did not go through the theme's queue (e.g. an app writing
  // through the Storefront API) re-keys B before the debounce ends.
  f.state.items[1].key = "B2";
  await f.page.evaluate(() => ValorEvents.cartMutated());
  await f.page.waitForFunction(() => document.querySelector(".valor-cart-count").textContent === "6", null, { timeout: 5000 });
  assert.deepEqual(posts(f), [["B2", 4]]);
});

for (const surface of ["drawer", "page"]) {
  test(`a second ${surface} removal of a split line does not remove its identical twin`, { timeout: 15000 }, async (t) => {
    // A discount split one variant into the identical lines A and B. Remove
    // on A is activated twice before the first response arrives.
    const held = gate();
    let first = true;
    const f = await fixture(t, {
      [surface === "drawer" ? "page" : "drawer"]: false,
      items: [
        { key: "A", variant: 2 },
        { key: "B", variant: 2 },
        { key: "C", variant: 3 },
      ],
      hook: (entry) => {
        if (entry.path === "/cart/change.js" && first) {
          first = false;
          return held.promise;
        }
      },
    });
    await f.page.evaluate((surface) => {
      const remove = document.querySelector(`valor-cart-${surface} [data-line-remove][data-line="1"]`);
      remove.click();
      remove.click();
      window.idle = ValorCartDrawer.whenCartIdle();
    }, surface);
    held.release();
    const idle = await f.page.evaluate(() => window.idle);
    assert.deepEqual(posts(f), [["A", 0]]);
    assert.deepEqual(
      f.state.items.map((item) => item.key),
      ["B", "C"],
    );
    assert.equal(idle.failed, 0, "the line is gone as asked: nothing failed, checkout is not held back");
  });
}

test("a change aimed at a removed line is not applied to a line re-added with the same key", { timeout: 15000 }, async (t) => {
  const f = await fixture(t, {
    page: false,
    items: [
      { key: "A", variant: 2 },
      { key: "C", variant: 3 },
    ],
  });
  // The target a second tap on A's Remove would carry, read before the removal.
  await f.page.evaluate(() => {
    window.staleTarget = ValorCartDrawer.lineTarget(document.querySelector('valor-cart-drawer [data-key="A"]'));
  });
  await f.page.evaluate(() => document.querySelector("valor-cart-drawer").changeLine(1, 0));
  // The same item is added again elsewhere (same properties → same key),
  // outside the theme's queue.
  f.state.items.unshift({ key: "A", id: 2, variant_id: 2, properties: {}, selling_plan_allocation: null, quantity: 1 });
  await f.page.evaluate(() => ValorEvents.cartMutated());
  await f.page.evaluate(() => document.querySelector("valor-cart-drawer").changeLine(1, 0, window.staleTarget));
  assert.deepEqual(posts(f), [["A", 0]]);
  assert.deepEqual(
    f.state.items.map((item) => item.key),
    ["A", "C"],
  );
});

test("a pending edit for a line removed elsewhere is not moved to its identical twin on screen", { timeout: 15000 }, async (t) => {
  const f = await fixture(t, {
    page: false,
    items: [
      { key: "A", variant: 2 },
      { key: "B", variant: 2 },
      { key: "C", variant: 3 },
    ],
  });
  await f.page.fill('valor-cart-drawer [data-quantity-field][data-line="1"]', "4");
  // A is removed outside the theme's queue (another tab) during the debounce.
  f.state.items = f.state.items.filter((item) => item.key !== "A");
  await f.page.evaluate(() => ValorEvents.cartMutated());
  await f.page.waitForFunction(() => !document.querySelector('valor-cart-drawer [data-key="A"]'), null, { timeout: 5000 });
  await f.page.waitForTimeout(300);
  assert.deepEqual(posts(f), []);
  assert.deepEqual(
    f.state.items.map((item) => [item.key, item.quantity]),
    [
      ["B", 1],
      ["C", 1],
    ],
  );
});

for (const surface of ["drawer", "page"]) {
  test(`${surface}: a double removal after the line was re-keyed in the queue keeps its identical twin`, { timeout: 15000 }, async (t) => {
    // A and B are identical (split) lines. C's change re-keys A → A2 (and a
    // removal would re-key B → B2). Remove on A is pressed twice before any
    // response arrives. With an identical twin on screen a new key is never
    // guessed: nothing is removed (the change is not sent, the cart
    // re-renders and the cart page says so), and B is never touched.
    const held = gate();
    let changes = 0;
    const f = await fixture(t, {
      [surface === "drawer" ? "page" : "drawer"]: false,
      items: [
        { key: "A", variant: 2 },
        { key: "B", variant: 2 },
        { key: "C", variant: 3 },
      ],
    });
    f.state.hook = (entry, response) => {
      if (entry.path !== "/cart/change.js" || response.status !== 200) return;
      changes += 1;
      const rename = changes === 1 ? ["A", "A2"] : changes === 2 ? ["B", "B2"] : null;
      const item = rename && f.state.items.find((line) => line.key === rename[0]);
      if (item) item.key = rename[1];
      response.body = f.withSections();
      if (changes === 1) return held.promise;
    };
    await f.page.evaluate((surface) => {
      const host = document.querySelector(`valor-cart-${surface}`);
      const remove = host.querySelector('[data-line-remove][data-line="1"]');
      window.operations = Promise.all([host.changeLine(3, 2), (remove.click(), remove.click(), null)]);
      window.idle = ValorCartDrawer.whenCartIdle();
    }, surface);
    held.release();
    await f.page.evaluate(() => window.idle);
    assert.deepEqual(posts(f), [["C", 2]]);
    assert.deepEqual(
      f.state.items.map((item) => [item.key, item.quantity]),
      [
        ["A2", 1],
        ["B", 1],
        ["C", 2],
      ],
    );
  });
}

test("with an identical twin on screen, a re-keyed line's change is not sent to a guessed key", { timeout: 15000 }, async (t) => {
  // A and B are identical (split) lines. C's change re-keys A → A2 while
  // changes to A and B wait in the queue. Between identical lines Shopify's
  // new keys can't be told apart (the next response may re-key the twin),
  // so A's change is not sent; B still has its key and is sent.
  const held = gate();
  let changes = 0;
  const f = await fixture(t, {
    drawer: false,
    items: [
      { key: "A", variant: 2 },
      { key: "B", variant: 2 },
      { key: "C", variant: 3 },
    ],
  });
  f.state.hook = (entry, response) => {
    if (entry.path !== "/cart/change.js" || response.status !== 200) return;
    changes += 1;
    if (changes === 1) f.state.items.find((line) => line.key === "A").key = "A2";
    response.body = f.withSections();
    if (changes === 1) return held.promise;
  };
  await f.page.evaluate(() => {
    const host = document.querySelector("valor-cart-page");
    window.operations = Promise.all([host.changeLine(3, 2), host.changeLine(1, 3), host.changeLine(2, 4)]);
  });
  held.release();
  await f.page.evaluate(() => window.operations);
  assert.deepEqual(posts(f), [
    ["C", 2],
    ["B", 4],
  ]);
  assert.deepEqual(
    f.state.items.map((item) => [item.key, item.quantity]),
    [
      ["A2", 1],
      ["B", 4],
      ["C", 2],
    ],
  );
});

test("a double removal of a line re-keyed in the queue does not remove a new identical line", { timeout: 15000 }, async (t) => {
  // A has no twin. C's change re-keys A → A2; the removal of A2 brings in a
  // new identical line A3 (e.g. an app adds the same variant). Remove on A
  // is pressed twice before any response arrives: the second press must
  // know A is already removed and leave A3 alone.
  const held = gate();
  let changes = 0;
  const f = await fixture(t, {
    drawer: false,
    items: [
      { key: "A", variant: 2 },
      { key: "C", variant: 3 },
    ],
  });
  f.state.hook = (entry, response) => {
    if (entry.path !== "/cart/change.js" || response.status !== 200) return;
    changes += 1;
    if (changes === 1) f.state.items.find((line) => line.key === "A").key = "A2";
    if (changes === 2) f.state.items.unshift({ key: "A3", id: 2, variant_id: 2, properties: {}, selling_plan_allocation: null, quantity: 1 });
    response.body = f.withSections();
    if (changes === 1) return held.promise;
  };
  await f.page.evaluate(() => {
    const host = document.querySelector("valor-cart-page");
    const remove = host.querySelector('[data-line-remove][data-line="1"]');
    host.changeLine(2, 2);
    remove.click();
    remove.click();
    window.idle = ValorCartDrawer.whenCartIdle();
  });
  held.release();
  const idle = await f.page.evaluate(() => window.idle);
  assert.deepEqual(posts(f), [
    ["C", 2],
    ["A2", 0],
  ]);
  assert.deepEqual(
    f.state.items.map((item) => [item.key, item.quantity]),
    [
      ["A3", 1],
      ["C", 2],
    ],
  );
  assert.equal(idle.failed, 0);
});

// Error messages shown on the cart page: [key of the line it is on, or
// "cart" for one above the lines, text].
const shownErrors = (f) =>
  f.page.evaluate(() =>
    [...document.querySelectorAll('valor-cart-page [data-has-error="true"]')].map((el) => [
      el.closest("[data-cart-item]")?.getAttribute("data-key") ?? "cart",
      el.textContent.trim(),
    ]),
  );

// A and B are identical (split) lines; the first change re-keys A → A2 and
// is held until released.
async function splitLinesRekeyedByFirstChange(t) {
  const held = gate();
  let changes = 0;
  const f = await fixture(t, {
    drawer: false,
    items: [
      { key: "A", variant: 2 },
      { key: "B", variant: 2 },
      { key: "C", variant: 3 },
    ],
  });
  f.state.hook = (entry, response) => {
    if (entry.path !== "/cart/change.js" || response.status !== 200) return;
    changes += 1;
    if (changes === 1) f.state.items.find((line) => line.key === "A").key = "A2";
    response.body = f.withSections();
    if (changes === 1) return held.promise;
  };
  return { f, held };
}

test("cart page: a removal that is not sent keeps its message after the cart re-renders", { timeout: 15000 }, async (t) => {
  // C's change re-keys A → A2 while Remove on A waits. The removal is not
  // sent (A's new key can't be told from B's), and the re-render that
  // follows must not take away the message saying so.
  const { f, held } = await splitLinesRekeyedByFirstChange(t);
  const start = f.state.requests.length;
  await f.page.evaluate(() => {
    const host = document.querySelector("valor-cart-page");
    host.changeLine(3, 2);
    host.querySelector('[data-line-remove][data-line="1"]').click();
    window.idle = ValorCartDrawer.whenCartIdle();
  });
  held.release();
  await f.page.evaluate(() => window.idle);
  await f.page.waitForFunction(() => document.querySelector('valor-cart-page [data-key="A2"]'), null, { timeout: 5000 });
  await f.page.waitForLoadState("networkidle");
  await f.page.waitForTimeout(300);
  assert.deepEqual(posts(f), [["C", 2]]);
  assert.ok(
    f.state.requests.slice(start).some((r) => r.method === "GET" && r.section === "main-cart"),
    "the cart page re-rendered after the removal was not sent",
  );
  const errors = await shownErrors(f);
  assert.equal(errors.length, 1, `one message is shown, got ${JSON.stringify(errors)}`);
  assert.ok(errors[0][1].length > 0);
});

test("cart page: a later queued change keeps that message, and the buyer's next change clears it", { timeout: 15000 }, async (t) => {
  const { f, held } = await splitLinesRekeyedByFirstChange(t);
  await f.page.evaluate(() => {
    const host = document.querySelector("valor-cart-page");
    window.operations = Promise.all([host.changeLine(3, 2), host.changeLine(1, 3), host.changeLine(2, 4)]);
  });
  held.release();
  await f.page.evaluate(() => window.operations);
  await f.page.waitForLoadState("networkidle");
  await f.page.waitForTimeout(300);
  assert.deepEqual(posts(f), [
    ["C", 2],
    ["B", 4],
  ]);
  assert.equal((await shownErrors(f)).length, 1, "A's change was not made: B's render and the refresh keep saying so");
  await f.page.evaluate(() => document.querySelector("valor-cart-page").changeLine(3, 1));
  await f.page.waitForLoadState("networkidle");
  assert.deepEqual(await shownErrors(f), [], "the buyer's next change clears it");
});

test("a rejected cart page quantity keeps its error on its line after the cart re-renders", { timeout: 15000 }, async (t) => {
  const f = await fixture(t, { drawer: false });
  f.state.hook = (entry, response) => {
    if (entry.path !== "/cart/change.js") return;
    f.state.items.find((line) => line.key === "A").quantity = 1; // rejected: unchanged
    response.status = 422;
    response.body = { status: 422, message: "Cart Error", description: "You can only add 1 of this item to your cart." };
  };
  const field = 'valor-cart-page [data-quantity-field][data-line="1"]';
  await f.page.fill(field, "9");
  await f.page.$eval(field, (el) => el.blur());
  await f.page.waitForFunction(() => document.querySelector('valor-cart-page [data-quantity-field][data-line="1"]').value === "1", null, {
    timeout: 5000,
  });
  await f.page.waitForLoadState("networkidle");
  await f.page.waitForTimeout(300);
  assert.deepEqual(await shownErrors(f), [["A", "You can only add 1 of this item to your cart."]]);
});

test("a rejected cart page change shows its error on its own line when an earlier removal shifts the lines", { timeout: 15000 }, async (t) => {
  const held = gate();
  const f = await fixture(t, { drawer: false });
  f.state.hook = (entry, response) => {
    if (entry.path !== "/cart/change.js") return;
    if (entry.body.id === "A") return held.promise;
    f.state.items.find((line) => line.key === "B").quantity = 1; // rejected: unchanged
    response.status = 422;
    response.body = { status: 422, message: "Cart Error", description: "You can only add 1 of this item to your cart." };
  };
  await f.page.evaluate(() => {
    const host = document.querySelector("valor-cart-page");
    window.operations = Promise.all([host.changeLine(1, 0), host.changeLine(2, 9)]);
  });
  held.release();
  await f.page.evaluate(() => window.operations);
  // A's removal moved B to line 1 and C to line 2.
  assert.deepEqual(await shownErrors(f), [["B", "You can only add 1 of this item to your cart."]]);
});

for (const body of ["json", "html"]) {
  test(`a failed cart page removal (${body} 500) shows its error on the line's new key after a queued re-key`, { timeout: 15000 }, async (t) => {
    // A has no twin. C's change re-keys A → A2 while Remove on A waits; the
    // removal is sent for A2 and fails. Its error belongs on A2's row.
    const held = gate();
    let changes = 0;
    let before;
    const f = await fixture(t, {
      drawer: false,
      items: [
        { key: "A", variant: 1 },
        { key: "B", variant: 2 },
        { key: "C", variant: 3 },
      ],
    });
    f.state.hook = (entry, response) => {
      if (entry.path !== "/cart/change.js" || entry.method !== "POST") return;
      changes += 1;
      if (changes === 1) {
        f.state.items.find((line) => line.key === "A").key = "A2";
        before = structuredClone(f.state.items);
        response.body = f.withSections();
        return held.promise;
      }
      f.state.items = before; // failed: unchanged
      response.status = 500;
      response.body = body === "json" ? { status: 500, message: "Cart Error", description: "Please try again later." } : "<h1>Server error</h1>";
    };
    await f.page.evaluate(() => {
      const host = document.querySelector("valor-cart-page");
      window.operations = Promise.all([host.changeLine(3, 2), host.changeLine(1, 0)]);
    });
    held.release();
    await f.page.evaluate(() => window.operations);
    await f.page.waitForLoadState("networkidle");
    assert.deepEqual(posts(f), [
      ["C", 2],
      ["A2", 0],
    ]);
    assert.deepEqual(await shownErrors(f), [["A2", body === "json" ? "Please try again later." : "Something went wrong. Please try again."]]);
  });
}

test("a cart page error whose line is re-keyed after it appeared is shown above the lines", { timeout: 15000 }, async (t) => {
  // A=9 is rejected; B=4, queued before the error appeared, re-keys A → A3.
  // The error can't be pointed at A any more but must stay visible.
  const f = await fixture(t, {
    drawer: false,
    items: [
      { key: "A", variant: 1 },
      { key: "B", variant: 2 },
      { key: "C", variant: 3 },
    ],
  });
  f.state.hook = (entry, response) => {
    if (entry.path !== "/cart/change.js" || entry.method !== "POST") return;
    if (entry.body.id === "A") {
      f.state.items.find((line) => line.key === "A").quantity = 1; // rejected: unchanged
      response.status = 422;
      response.body = { status: 422, message: "Cart Error", description: "You can only add 1 of this item to your cart." };
      return;
    }
    f.state.items.find((line) => line.key === "A").key = "A3";
    response.body = f.withSections();
  };
  await f.page.evaluate(() => {
    const host = document.querySelector("valor-cart-page");
    window.operations = Promise.all([host.changeLine(1, 9), host.changeLine(2, 4)]);
  });
  await f.page.evaluate(() => window.operations);
  await f.page.waitForLoadState("networkidle");
  assert.deepEqual(posts(f), [
    ["A", 9],
    ["B", 4],
  ]);
  assert.deepEqual(await shownErrors(f), [["cart", "You can only add 1 of this item to your cart."]]);
});

test("the cart drawer says that it opens, once, before it is open: what plays on the page can stop first", async (t) => {
  const f = await fixture(t);
  await f.page.evaluate(() => customElements.whenDefined("valor-cart-drawer"));
  await f.page.evaluate(() => {
    window.__overlays = [];
    document.addEventListener("valor:overlay:open", (event) => {
      window.__overlays.push({
        overlay: event.detail && event.detail.overlay,
        openAlready: document.querySelector("valor-cart-drawer").hasAttribute("data-open"),
      });
    });
    document.querySelector("valor-cart-drawer").open();
  });
  assert.deepEqual(await f.page.evaluate(() => window.__overlays), [{ overlay: "cart-drawer", openAlready: false }]);
  assert.equal(
    await f.page.evaluate(() => document.querySelector("valor-cart-drawer").hasAttribute("data-open")),
    true,
    "and then it is open",
  );
  await f.page.evaluate(() => document.querySelector("valor-cart-drawer").open());
  assert.equal(await f.page.evaluate(() => window.__overlays.length), 1, "open already: nothing more is said");
});

// --- The cart page's Custom Liquid block (review round 7) ---------------------

// What a merchant's block may hold: a control and a script that wires it up
// when it runs. It counts its own runs and the clicks it hears.
const PROBE =
  '<button type="button" id="Probe">Probe</button>' +
  '<script>window.probeRuns = (window.probeRuns || 0) + 1;' +
  'document.getElementById("Probe").addEventListener("click", function () { window.probeClicks = (window.probeClicks || 0) + 1; });</scr' +
  "ipt>";
const cartPage = (page) => page.locator("valor-cart-page");
const quantityShows = (page, line, value) =>
  page.waitForFunction(
    ({ line, value }) => {
      const field = document.querySelector(`valor-cart-page [data-quantity-field][data-line="${line}"]`);
      return field && field.value === value;
    },
    { line, value },
  );

test("a form inside the cart page's Custom Liquid block is a form of its own, beside the cart form", async (t) => {
  const f = await fixture(t, {
    drawer: false,
    drawerScript: false,
    blocks: () => [
      {
        id: "c1",
        html: '<form action="/contact" method="post" id="Own"><input name="contact[email]" id="OwnField"><button type="submit" id="OwnSubmit">Join</button></form>',
      },
    ],
  });
  const found = await f.page.evaluate(() => ({
    ownForm: !!document.getElementById("Own"),
    submitGoesTo: document.getElementById("OwnSubmit").form && document.getElementById("OwnSubmit").form.getAttribute("action"),
    fieldBelongsTo: document.getElementById("OwnField").form && document.getElementById("OwnField").form.id,
    checkoutBelongsTo: document.getElementById("page-checkout").form && document.getElementById("page-checkout").form.id,
    insideCartForm: !!document.getElementById("cart").querySelector(".valor-cart__blocks"),
  }));
  assert.deepEqual(found, {
    ownForm: true,
    submitGoesTo: "/contact",
    fieldBelongsTo: "Own",
    checkoutBelongsTo: "cart",
    insideCartForm: false,
  });
});

test("a Custom Liquid block whose output is the same after a cart update stays the very element it was, with what its script did", async (t) => {
  const f = await fixture(t, { drawer: false, drawerScript: false, blocks: () => [{ id: "c1", html: PROBE }] });
  await f.page.click("#Probe");
  await f.page.evaluate(() => {
    document.getElementById("Probe").dataset.mark = "the first one";
  });
  await f.page.evaluate(() => document.querySelector("valor-cart-page").changeLine(1, 4));
  await quantityShows(f.page, 1, "4");
  assert.equal(await f.page.locator("#Probe").getAttribute("data-mark"), "the first one", "the same button");
  await f.page.click("#Probe");
  assert.deepEqual(
    await f.page.evaluate(() => [window.probeRuns, window.probeClicks]),
    [1, 2],
    "its script ran once, and the click after the update was heard",
  );
  assert.equal(await cartPage(f.page).locator(".valor-cart__block--custom-liquid").count(), 1, "one block, not two");
});

test("a Custom Liquid block whose output changed with the cart is replaced, and its script runs again on the new markup", async (t) => {
  const f = await fixture(t, {
    drawer: false,
    drawerScript: false,
    blocks: (cart) => [{ id: "c1", html: `<p id="Count">${cart.item_count} in the cart</p>${PROBE}` }],
  });
  assert.equal(await f.page.locator("#Count").textContent(), "3 in the cart");
  await f.page.click("#Probe");
  await f.page.evaluate(() => document.querySelector("valor-cart-page").changeLine(1, 4));
  await quantityShows(f.page, 1, "4");
  assert.equal(await f.page.locator("#Count").textContent(), "6 in the cart", "the block shows the cart as it is now");
  await f.page.click("#Probe");
  assert.deepEqual(
    await f.page.evaluate(() => [window.probeRuns, window.probeClicks]),
    [2, 2],
    "the script ran again for the new button, and its click was heard",
  );
});

test("a focused field in a Custom Liquid block that stays keeps the focus and what was typed through a cart update", async (t) => {
  const f = await fixture(t, {
    drawer: false,
    drawerScript: false,
    blocks: () => [{ id: "c1", html: '<form action="/contact" id="Own"><input name="contact[email]" id="OwnField"></form>' }],
  });
  await f.page.locator("#OwnField").pressSequentially("me@example.org");
  await f.page.evaluate(() => document.querySelector("valor-cart-page").changeLine(2, 3));
  await quantityShows(f.page, 2, "3");
  assert.equal(await f.page.evaluate(() => document.activeElement.id), "OwnField");
  assert.equal(await f.page.locator("#OwnField").inputValue(), "me@example.org");
});

test("a named field in a block that has no form of its own goes with the cart form, as when the form wrapped the summary; a field in the block's own form stays with that form", async (t) => {
  const f = await fixture(t, {
    drawer: false,
    drawerScript: false,
    blocks: (cart) => [
      {
        id: "c1",
        html: `<p>${cart.item_count}</p><input name="attributes[Gift note]" id="Loose"><form action="/contact" id="Own"><input name="contact[email]" id="Owned"></form><input id="Nameless">`,
      },
    ],
  });
  const owners = () =>
    f.page.evaluate(() =>
      ["Loose", "Owned", "Nameless", "Late"].map((id) => {
        const field = document.getElementById(id);
        return field ? (field.form ? field.form.id : null) : "absent";
      }),
    );
  assert.deepEqual(await owners(), ["cart", "Own", null, "absent"]);
  await f.page.evaluate(() => document.querySelector("valor-cart-page").changeLine(1, 2));
  await quantityShows(f.page, 1, "2");
  assert.deepEqual(await owners(), ["cart", "Own", null, "absent"], "the same after the block was rendered again");
  // A field that a script adds later is taken in when Check out is pressed.
  await f.page.evaluate(() => {
    const late = document.createElement("input");
    late.name = "attributes[Delivery day]";
    late.id = "Late";
    late.value = "Friday";
    document.querySelector(".valor-cart__block--custom-liquid").appendChild(late);
  });
  await f.page.click("#page-checkout");
  assert.deepEqual(await owners(), ["cart", "Own", null, "cart"]);
  assert.equal(await f.page.evaluate(() => window.submits), 1, "and the cart form was sent");
});

// --- The cart summary's blocks through a cart update (review round 8) -------------

const SCRIPT_END = "</scr" + "ipt>";
const cartFormData = (page) =>
  page.evaluate(() => Object.fromEntries(new FormData(document.getElementById("cart")).entries()));
const framed = (page, id) =>
  page.waitForFunction((id) => {
    const frame = document.getElementById(id);
    return !!(frame && frame.contentDocument && frame.contentDocument.getElementById("In"));
  }, id);

test("a block that changes with the cart keeps what the shopper put in the fields that are still there", async (t) => {
  const f = await fixture(t, {
    drawer: false,
    drawerScript: false,
    blocks: (cart) => [
      {
        id: "c1",
        html:
          `<p id="Count">${cart.item_count} in the cart</p>` +
          '<input name="attributes[Gift message]" id="Gift">' +
          '<textarea name="attributes[Card]" id="Card"></textarea>' +
          '<input type="checkbox" name="attributes[Wrap]" id="Wrap" value="yes">' +
          '<input type="radio" name="attributes[Bow]" id="BowRed" value="red" checked>' +
          '<input type="radio" name="attributes[Bow]" id="BowBlue" value="blue">' +
          '<select name="attributes[Paper]" id="Paper"><option value="plain">Plain</option><option value="dots">Dots</option></select>',
      },
    ],
  });
  await f.page.locator("#Gift").fill("Happy birthday");
  await f.page.locator("#Card").fill("With love");
  await f.page.locator("#Wrap").check();
  await f.page.locator("#BowBlue").check();
  await f.page.locator("#Paper").selectOption("dots");
  const typed = {
    "attributes[Gift message]": "Happy birthday",
    "attributes[Card]": "With love",
    "attributes[Wrap]": "yes",
    "attributes[Bow]": "blue",
    "attributes[Paper]": "dots",
  };
  assert.deepEqual(await cartFormData(f.page), typed, "what goes with the cart before the update");
  await f.page.evaluate(() => document.querySelector("valor-cart-page").changeLine(1, 4));
  await quantityShows(f.page, 1, "4");
  assert.equal(await f.page.locator("#Count").textContent(), "6 in the cart", "the block was rendered again");
  assert.deepEqual(await cartFormData(f.page), typed, "and the same goes with the cart after it");
});

test("a field whose own markup the cart update changed takes the new value; the one beside it keeps what was typed", async (t) => {
  const f = await fixture(t, {
    drawer: false,
    drawerScript: false,
    blocks: (cart) => [
      {
        id: "c1",
        html: `<input name="attributes[Pieces]" id="Pieces" value="${cart.item_count}"><input name="attributes[Gift message]" id="Gift">`,
      },
    ],
  });
  await f.page.locator("#Pieces").fill("typed over");
  await f.page.locator("#Gift").fill("Happy birthday");
  await f.page.evaluate(() => document.querySelector("valor-cart-page").changeLine(1, 4));
  await quantityShows(f.page, 1, "4");
  assert.deepEqual(await cartFormData(f.page), {
    "attributes[Pieces]": "6",
    "attributes[Gift message]": "Happy birthday",
  });
});

test("the field the shopper is typing in keeps the focus and the caret when its block is rendered again", async (t) => {
  const f = await fixture(t, {
    drawer: false,
    drawerScript: false,
    blocks: (cart) => [{ id: "c1", html: `<p>${cart.item_count}</p><input name="attributes[Gift message]" id="Gift">` }],
  });
  await f.page.locator("#Gift").pressSequentially("Happy birthday");
  await f.page.evaluate(() => document.getElementById("Gift").setSelectionRange(5, 5));
  await f.page.evaluate(() => document.querySelector("valor-cart-page").changeLine(2, 3));
  await quantityShows(f.page, 2, "3");
  assert.deepEqual(
    await f.page.evaluate(() => [document.activeElement.id, document.activeElement.value, document.activeElement.selectionStart]),
    ["Gift", "Happy birthday", 5],
  );
});

for (const [name, own] of [
  ["the cart form around the summary", ""],
  ["the summary after the cart form", '<form action="/contact" id="Own"><input name="contact[email]"></form>'],
]) {
  for (const app of [false, true]) {
    test(`${app ? "an app block" : "a Custom Liquid block whose output is the same"} is never taken out of the page by a cart update: a frame in it keeps its document (${name})`, async (t) => {
      const f = await fixture(t, {
        drawer: false,
        drawerScript: false,
        blocks: () => [
          { id: "b1", app, html: `<iframe id="Frame" srcdoc="<input id='In'>"></iframe>${own}` },
          { id: "b2", html: "<p>Another block</p>" },
        ],
      });
      await framed(f.page, "Frame");
      await f.page.evaluate(() => {
        const frame = document.getElementById("Frame");
        frame.contentWindow.mark = "the first document";
        frame.contentDocument.getElementById("In").value = "typed in the frame";
        window.removals = 0;
        new MutationObserver((records) => {
          records.forEach((record) =>
            record.removedNodes.forEach((node) => {
              if (node === frame || (node.contains && node.contains(frame))) window.removals += 1;
            }),
          );
        }).observe(document.querySelector("valor-cart-page"), { childList: true, subtree: true });
      });
      await f.page.evaluate(() => document.querySelector("valor-cart-page").changeLine(1, 4));
      await quantityShows(f.page, 1, "4");
      assert.deepEqual(
        await f.page.evaluate(() => {
          const frame = document.getElementById("Frame");
          return {
            mark: frame.contentWindow.mark,
            typed: frame.contentDocument.getElementById("In") && frame.contentDocument.getElementById("In").value,
            removals: window.removals,
            blocks: document.querySelectorAll("valor-cart-page [data-cart-block]").length,
          };
        }),
        { mark: "the first document", typed: "typed in the frame", removals: 0, blocks: 2 },
      );
    });
  }
}

test("an app block stays as it is through a cart update, with what its script did, as in Shopify's reference theme", async (t) => {
  const f = await fixture(t, {
    drawer: false,
    drawerScript: false,
    blocks: (cart) => [{ id: "a1", app: true, html: `<p id="AppCount">${cart.item_count} in the cart</p>${PROBE}` }],
  });
  await f.page.click("#Probe");
  await f.page.evaluate(() => {
    document.getElementById("Probe").dataset.mark = "the first one";
  });
  await f.page.evaluate(() => document.querySelector("valor-cart-page").changeLine(1, 4));
  await quantityShows(f.page, 1, "4");
  assert.equal(await f.page.locator("#Probe").getAttribute("data-mark"), "the first one", "the same button");
  assert.equal(await f.page.locator("#AppCount").textContent(), "3 in the cart", "the app's markup is the app's to update");
  await f.page.click("#Probe");
  assert.deepEqual(await f.page.evaluate(() => [window.probeRuns, window.probeClicks]), [1, 2]);
  assert.equal(await cartPage(f.page).locator(".valor-cart__block--app").count(), 1, "one block, not two");
});

test("a block that comes with a cart update has its scripts run; one that leaves with it is gone", async (t) => {
  const f = await fixture(t, {
    drawer: false,
    drawerScript: false,
    blocks: (cart) =>
      cart.item_count > 3 ? [{ id: "a1", app: true, html: PROBE }] : [{ id: "c9", html: '<p id="Small">A small cart</p>' }],
  });
  assert.equal(await f.page.locator("#Probe").count(), 0);
  await f.page.evaluate(() => document.querySelector("valor-cart-page").changeLine(1, 4));
  await quantityShows(f.page, 1, "4");
  await f.page.click("#Probe");
  assert.deepEqual(await f.page.evaluate(() => [window.probeRuns, window.probeClicks]), [1, 1]);
  assert.equal(await f.page.locator("#Small").count(), 0);
});

test("a submit button in a block that has no form of its own sends the cart form, as when the form wrapped the summary", async (t) => {
  const f = await fixture(t, {
    drawer: false,
    drawerScript: false,
    blocks: () => [
      {
        id: "a1",
        app: true,
        html: '<input name="attributes[Gift note]" id="Loose" value="For you"><button type="submit" name="checkout" id="AppCheckout">Buy now</button><button id="Plain">Plain</button>',
      },
      { id: "c1", html: '<form action="/contact" id="Own"><input name="contact[email]" id="Owned"><button id="OwnSubmit">Join</button></form>' },
    ],
  });
  const owners = (ids) =>
    f.page.evaluate(
      (ids) =>
        ids.map((id) => {
          const control = document.getElementById(id);
          return control ? (control.form ? control.form.id : null) : "absent";
        }),
      ids,
    );
  assert.deepEqual(await owners(["Loose", "AppCheckout", "Plain", "Owned", "OwnSubmit"]), ["cart", "cart", "cart", "Own", "Own"]);
  await f.page.evaluate(() => {
    window.sent = [];
    document.addEventListener(
      "submit",
      (event) => window.sent.push([event.target.id, event.submitter && event.submitter.id, new FormData(event.target, event.submitter).get("attributes[Gift note]")]),
      true,
    );
  });
  await f.page.click("#AppCheckout");
  assert.deepEqual(await f.page.evaluate(() => window.sent), [["cart", "AppCheckout", "For you"]]);
  await f.page.evaluate(() => document.querySelector("valor-cart-page").changeLine(1, 2));
  await quantityShows(f.page, 1, "2");
  assert.deepEqual(await owners(["Loose", "AppCheckout", "Owned", "OwnSubmit"]), ["cart", "cart", "Own", "Own"], "the same after a cart update");
  // A button that a block's script adds later is the cart form's by the time its click is acted on.
  await f.page.evaluate(() => {
    window.sent = [];
    const late = document.createElement("button");
    late.id = "LateSubmit";
    late.textContent = "Buy";
    document.querySelector(".valor-cart__block--app").appendChild(late);
  });
  await f.page.click("#LateSubmit");
  assert.deepEqual(await f.page.evaluate(() => window.sent.map((entry) => entry.slice(0, 2))), [["cart", "LateSubmit"]]);
});

test("with no form of its own in any block the cart form wraps the summary: a block's fields and buttons are the cart form's with no attribute added", async (t) => {
  const f = await fixture(t, {
    drawer: false,
    drawerScript: false,
    blocks: () => [
      { id: "c1", html: '<input name="attributes[Gift note]" id="Loose"><button type="submit" name="checkout" id="BlockCheckout">Buy now</button>' },
    ],
  });
  assert.deepEqual(
    await f.page.evaluate(() =>
      ["Loose", "BlockCheckout"].map((id) => {
        const control = document.getElementById(id);
        return [control.form && control.form.id, control.hasAttribute("form"), !!control.closest("form#cart")];
      }),
    ),
    [
      ["cart", false, true],
      ["cart", false, true],
    ],
  );
});

test("the scripts of a block that is rendered again run in the order they stand in: the library before the script that uses it", async (t) => {
  const f = await fixture(t, {
    drawer: false,
    drawerScript: false,
    serve: (pathname) =>
      pathname === "/library.js"
        ? { delay: 400, body: "window.Library = { loads: ((window.Library && window.Library.loads) || 0) + 1 };" }
        : pathname === "/gone.js"
          ? { status: 404, contentType: "text/plain", body: "Not found" }
          : null,
    blocks: (cart) => [
      {
        id: "c1",
        html:
          `<p>${cart.item_count}</p>` +
          `<script type="application/json" id="Settings">{"greeting":"hello"}${SCRIPT_END}` +
          `<script src="/gone.js">${SCRIPT_END}` +
          `<script src="/library.js">${SCRIPT_END}` +
          `<script>window.order = window.order || []; window.order.push([typeof window.Library, window.Library && window.Library.loads, JSON.parse(document.getElementById("Settings").textContent).greeting]);${SCRIPT_END}`,
      },
    ],
  });
  assert.deepEqual(await f.page.evaluate(() => window.order), [["object", 1, "hello"]], "as the browser runs them on a page load");
  await f.page.evaluate(() => {
    delete window.Library;
    return document.querySelector("valor-cart-page").changeLine(1, 4);
  });
  await quantityShows(f.page, 1, "4");
  await f.page.waitForFunction(() => window.order.length === 2);
  assert.deepEqual(await f.page.evaluate(() => window.order[1]), ["object", 1, "hello"], "and the same after a cart update");
});

test("a script marked async in a block that is rendered again does not hold the scripts after it", async (t) => {
  const f = await fixture(t, {
    drawer: false,
    drawerScript: false,
    serve: (pathname) => (pathname === "/slow.js" ? { delay: 600, body: "window.order.push('slow');" } : null),
    blocks: (cart) => [
      {
        id: "c1",
        html: `<p>${cart.item_count}</p><script>window.order = window.order || [];${SCRIPT_END}<script async src="/slow.js">${SCRIPT_END}<script>window.order.push("inline");${SCRIPT_END}`,
      },
    ],
  });
  await f.page.waitForFunction(() => window.order.length === 2);
  await f.page.evaluate(() => {
    window.order = [];
    return document.querySelector("valor-cart-page").changeLine(1, 4);
  });
  await quantityShows(f.page, 1, "4");
  await f.page.waitForFunction(() => window.order.length === 2);
  assert.deepEqual(await f.page.evaluate(() => window.order), ["inline", "slow"]);
});

test("a deferred script in a block that is rendered again runs after the scripts written into the block, as on a page load", async (t) => {
  const f = await fixture(t, {
    drawer: false,
    drawerScript: false,
    serve: (pathname) => (pathname === "/widget.js" ? { body: "window.order.push('widget with ' + window.widgetSettings);" } : null),
    blocks: (cart) => [
      {
        id: "c1",
        html: `<p>${cart.item_count}</p><script>window.order = window.order || [];${SCRIPT_END}<script defer src="/widget.js">${SCRIPT_END}<script>window.widgetSettings = "settings " + ${cart.item_count};${SCRIPT_END}`,
      },
    ],
  });
  await f.page.waitForFunction(() => window.order.length === 1);
  await f.page.evaluate(() => document.querySelector("valor-cart-page").changeLine(1, 4));
  await quantityShows(f.page, 1, "4");
  await f.page.waitForFunction(() => window.order.length === 2);
  assert.deepEqual(await f.page.evaluate(() => window.order), ["widget with settings 3", "widget with settings 6"]);
});

test("when a cart update moves the summary out of the cart form (a block now has a form of its own), a block that stays is still the element it was", async (t) => {
  const f = await fixture(t, {
    drawer: false,
    drawerScript: false,
    blocks: (cart) => [
      { id: "a1", app: true, html: PROBE },
      {
        id: "c1",
        html: cart.item_count > 3 ? '<form action="/contact" id="Own"><input name="contact[email]" id="Owned"></form>' : "<p>No form yet</p>",
      },
    ],
  });
  const summaryInForm = () => f.page.evaluate(() => !!document.getElementById("cart").querySelector("[data-cart-summary]"));
  assert.equal(await summaryInForm(), true, "the cart form wraps the summary");
  await f.page.click("#Probe");
  await f.page.evaluate(() => {
    document.getElementById("Probe").dataset.mark = "the first one";
  });
  await f.page.evaluate(() => document.querySelector("valor-cart-page").changeLine(1, 4));
  await quantityShows(f.page, 1, "4");
  assert.equal(await summaryInForm(), false, "the summary now follows the cart form");
  assert.equal(await f.page.evaluate(() => document.getElementById("Owned").form.id), "Own");
  assert.equal(await f.page.locator("#Probe").getAttribute("data-mark"), "the first one", "the app block is the same element");
  await f.page.click("#Probe");
  assert.deepEqual(await f.page.evaluate(() => [window.probeRuns, window.probeClicks]), [1, 2], "its script did not run a second time");
  assert.equal(await cartPage(f.page).locator(".valor-cart__block--app").count(), 1);
  // And back: the form wraps the summary again.
  await f.page.evaluate(() => document.querySelector("valor-cart-page").changeLine(1, 1));
  await quantityShows(f.page, 1, "1");
  assert.equal(await summaryInForm(), true);
  await f.page.click("#Probe");
  assert.deepEqual(await f.page.evaluate(() => [window.probeRuns, window.probeClicks]), [1, 3]);
});

const updateCartBlock = async (page) => {
  await page.evaluate(() => document.querySelector("valor-cart-page").changeLine(1, 4));
  await quantityShows(page, 1, "4");
};

test("personalization follows its line and form when duplicate names change order or disappear", async (t) => {
  const blocks = (cart) => [{
    id: "engraving",
    html: cart.items.map(({ key }) => `<label data-key="${key}"><input name="engraving"></label>`).join("") +
      '<form id="other"><input name="engraving" value="separate"></form>',
  }];
  const f = await fixture(t, { drawer: false, drawerScript: false, items: ["A", "B"], blocks });
  const values = () => f.page.evaluate(() => new FormData(document.getElementById("cart")).getAll("engraving"));
  await f.page.locator('label[data-key="A"] input').fill("Alice");
  await f.page.locator('label[data-key="B"] input').fill("Bob");
  f.state.items.reverse();
  await f.page.evaluate(() => document.querySelector("valor-cart-page").changeLine(1, 4));
  await quantityShows(f.page, 2, "4");
  assert.deepEqual(await values(), ["Bob", "Alice"]);
  await f.page.evaluate(() => document.querySelector("valor-cart-page").changeLine(2, 0));
  await f.page.waitForFunction(() => !document.querySelector('label[data-key="A"]'));
  assert.deepEqual(await values(), ["Bob"]);
});

test("an ambiguous personalization field never inherits another line's entry", async (t) => {
  const f = await fixture(t, { drawer: false, drawerScript: false, items: ["A", "B"],
    blocks: cart => [{ id: "b", html: cart.items.map(() => '<input name="engraving">').join("") }] });
  await f.page.locator('[name="engraving"]').first().fill("Alice");
  await f.page.evaluate(() => document.querySelector("valor-cart-page").changeLine(1, 0));
  await f.page.waitForFunction(() => document.querySelectorAll('[name="engraving"]').length === 1);
  assert.equal(await f.page.locator('[name="engraving"]').inputValue(), "");
});

test("pickup hidden fields keep a shopper's selection while a changed server value wins", async (t) => {
  const f = await fixture(t, { drawer: false, drawerScript: false, blocks: cart => [{ id: "pickup",
    html: `<input id="Pickup" type="hidden" name="attributes[Pickup]" value="">
      <input id="Zone" type="hidden" name="attributes[Zone]" value="${cart.item_count}">
      <button type="button" onclick="Pickup.value='123'; Zone.value='shopper'">Choose pickup</button>` }] });
  await f.page.getByText("Choose pickup").click();
  await updateCartBlock(f.page);
  assert.deepEqual(await cartFormData(f.page), { "attributes[Pickup]": "123", "attributes[Zone]": "6" });
});

test("a file selected in the block's upload form is still submitted after a cart update", async (t) => {
  const f = await fixture(t, { drawer: false, drawerScript: false, blocks: cart => [{ id: "upload",
    html: `<form action="/upload"><input name="art" type="file"></form><p>${cart.item_count}</p>` }] });
  await f.page.locator('[name="art"]').setInputFiles({ name: "art.txt", mimeType: "text/plain", buffer: Buffer.from("chosen") });
  await updateCartBlock(f.page);
  assert.deepEqual(await f.page.evaluate(async () => {
    const file = new FormData(document.querySelector('form[action="/upload"]')).get("art");
    return [file.name, await file.text()];
  }), ["art.txt", "chosen"]);
});

test("a changed radio group default wins even when the shopper's radio comes last", async (t) => {
  const f = await fixture(t, { drawer: false, drawerScript: false, blocks: cart => [{ id: "radios",
    html: ["A","C","B"].map(v => `<input type="radio" name="wrap" value="${v}"${v === (cart.item_count === 3 ? "A" : "C") ? " checked" : ""}>`).join("") }] });
  await f.page.locator('[value="B"]').check();
  await updateCartBlock(f.page);
  assert.equal((await cartFormData(f.page)).wrap, "C");
});

test("a choice removed from a select leaves the new server selection intact", async (t) => {
  const f = await fixture(t, { drawer: false, drawerScript: false, blocks: cart => [{ id: "choice",
    html: `<select name="wrap"><option>A</option><option selected>C</option>${cart.item_count === 3 ? "<option>B</option>" : ""}</select>` }] });
  await f.page.selectOption("select", "B");
  await updateCartBlock(f.page);
  assert.equal((await cartFormData(f.page)).wrap, "C");
});

test("a changed block's inline script can bind to its field's cart form immediately", async (t) => {
  const f = await fixture(t, { drawer: false, drawerScript: false, blocks: cart => [{ id: "script",
    html: `<form id="own"></form><input name="wrap" id="wrap">${cart.item_count === 3 ? "" :
      "<script>wrap.form?.addEventListener('submit', () => window.owner = wrap.form.id);" + SCRIPT_END}` }] });
  await updateCartBlock(f.page);
  await f.page.locator("[data-cart-checkout]").click();
  assert.equal(await f.page.evaluate(() => window.owner), "cart");
});

test("two changed cart blocks run their scripts together in page order", async (t) => {
  const f = await fixture(t, { drawer: false, drawerScript: false,
    serve: p => p === "/dependency.js" ? { delay: 250, body: "window.order.push('library')" } : null,
    blocks: cart => [
      { id: "a", html: cart.item_count === 3 ? "" : `<script>window.order=[];${SCRIPT_END}<script src="/dependency.js">${SCRIPT_END}` },
      { id: "b", html: cart.item_count === 3 ? "" : `<script>window.order.push('consumer');${SCRIPT_END}` },
    ] });
  await updateCartBlock(f.page);
  await f.page.waitForFunction(() => window.order?.length === 2, null, { timeout: 5000 });
  assert.deepEqual(await f.page.evaluate(() => window.order), ["library", "consumer"]);
});

test("a cart block waits for an inline module's slow import before the next module", async (t) => {
  const f = await fixture(t, { drawer: false, drawerScript: false,
    serve: p => p === "/slow-module.js" ? { delay: 350, body: "export default 'first'" } :
      p === "/second-module.js" ? { body: "window.order.push('second')" } : null,
    blocks: cart => [{ id: "a", html: cart.item_count === 3 ? "" :
      `<script>window.order=[];${SCRIPT_END}<script type="module">import word from '/slow-module.js'; window.order.push(word);${SCRIPT_END}<script type="module" src="/second-module.js">${SCRIPT_END}` }] });
  await updateCartBlock(f.page);
  await f.page.waitForFunction(() => window.order?.length === 2, null, { timeout: 5000 });
  assert.deepEqual(await f.page.evaluate(() => window.order), ["first", "second"]);
});

test("a personalization field whose form owner changes keeps the new owner's value", async (t) => {
  const f = await fixture(t, {
    drawer: false, drawerScript: false,
    blocks: cart => [{ id: "form", html:
      `<form id="${cart.item_count === 3 ? "first" : "second"}"><input name="engraving" id="engraving"></form>` }],
  });
  await f.page.locator("#engraving").fill("Alice");
  await updateCartBlock(f.page);
  assert.equal(await f.page.evaluate(() => new FormData(document.getElementById("second")).get("engraving")), "");
});
