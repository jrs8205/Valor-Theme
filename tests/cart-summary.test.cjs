const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { read } = require("./footer-fixture.cjs");
const { sectionPages, products, render, schemaLabel } = require("./section-render.cjs");
const { summary, owners, fields, words, longCode, codeOf, cart, sections, display } = require("./cart-fixture.cjs");
const open = sectionPages(9000, false);
const widths = [390, 749, 750, 989, 990, 1280, 1440];
const account = "/en-fi/login?x=1&y=2";
const policy = { body: "Delivery", url: "/en-fi/shipping?x=1&y=2" };
const heading = "Your shopping cart with items reserved for delivery and local pickup";
const choices = ["discount_code", "shipping_note", "cart_note", "trust_badges", "custom_liquid"];

function renderCarts({ empty = false, long = false, signed = false, accounts = true, page = {}, drawer = {},
  items = products, blocks = choices, data, translations, blockSettings = {}, enable = true } = {}) {
  const title = long ? { heading } : {};
  const order = long ? [codeOf(longCode), codeOf("SECOND"), codeOf("Seasonal sale", "automatic")] : [];
  return sections(data || (empty ? { item_count: 0, items: [] } : cart({ order, long })), {
    page: { ...title, ...(long ? { empty_recommendations_heading: heading, show_vendor: true } : {}), ...page },
    drawer: { ...title, ...drawer }, enable, translations, blocks,
    blockSettings: { ...blockSettings, custom_liquid: { custom_liquid: "<p>Message</p>", ...blockSettings.custom_liquid } },
    extra: {
      customer: signed ? { id: 1 } : null,
      shop: { shipping_policy: policy, customer_accounts_enabled: accounts },
      collections: { all: { products: items }, chosen: { url: "/chosen", products: items.slice(0, 1) } },
      routes: { cart_url: "/en-fi/cart", all_products_collection_url: "/en-fi/all", account_login_url: account },
    },
  });
}

// Drawer at 5d62f3d in a 900 px high window. Box coordinates are in viewport pixels.
// All tested widths from 749 up share the same 448 px panel at the end edge.
function drawerAtBase(width, empty, long, signed) {
  const narrow = width === 390;
  const panel = narrow ? 390 : 448;
  const left = width - panel;
  const inner = narrow ? 350 : 408;
  const webkit = process.env.VALOR_BROWSER === "webkit";
  const ink = "rgb(51, 51, 51)";
  const muted = "color(srgb 0.2 0.2 0.2 / 0.85)";
  const boxes = {};
  function box(name, x, y, w, h, font, line, color = ink) {
    boxes["drawer-" + name] = [left + x, y, w, h, font + "px", line ? line + "px" : "normal", color];
  }
  const close = long ? (narrow ? 25.1875 : 29.25) : 44;
  box("title0", 20, long ? 20 : 29, long ? (narrow ? 334.8125 : 388.75) : 36.015625, long ? 36 : 18, 18, 18);
  box("close0", panel - 10 - close, 16, close, 44, webkit ? 13 : 13.3333, null);
  if (empty) {
    box("empty0", narrow ? 121.46875 : 150.46875, 145, 147.0625, 27, 18, 27, muted);
    box("action0", narrow ? 100.890625 : 129.890625, 196, 188.203125, 48, 15, 18, "rgb(255, 255, 255)");
    if (!signed) {
      box("invitation0", 20, 325, inner, 24, 16, 24);
      box("invitation1", 20, 357, inner, 22.5, 15, 22.5, muted);
    }
  } else {
    const rowHeight = (narrow ? 170 : 150.5) + (webkit ? 0.5 : 0);
    const value = long ? 120.140625 : 40.046875;
    const button = narrow ? 170 : 199;
    const offset = signed ? 35 : 0;
    box("row0", 20, 97, inner, long ? rowHeight : 94, 16, 24);
    box("footer0", 0, 580.5 + offset, panel, 319.5 - offset, 16, 24);
    box("amounts0", 20, 726.5 + offset, inner, 35, 16, 24);
    box("totals-label0", 20, 736.5 + offset, 58.71875, 24, 16, 24);
    box("totals-value0", panel - 20 - value, 734.5 + offset, value, 27, 18, 27);
    box("taxes0", 20, 767.5 + offset, inner, 19.5, 13, 19.5, "color(srgb 0.2 0.2 0.2 / 0.8)");
    box("action0", 20, 801 + offset, button, 48, 15, 18);
    box("action1", 30 + button, 801 + offset, button, 48, 15, 18, "rgb(255, 255, 255)");
    if (!signed) box("login-inline0", 20, 863, inner, 21, 14, 21, muted);
  }
  return boxes;
}

test("the cart fits and the drawer without order discounts keeps its empty and filled geometry", async (t) => {
  const page = await open(t);
  const snapshots = {};
  const failures = [];
  for (const empty of [true, false]) for (const variant of ["short", "long", "discounts"]) for (const signed of [false, true]) {
    if (empty && variant === "discounts") continue;
    const long = variant !== "short";
    const data = !empty && variant === "long" ? cart({ long: true }) : undefined;
    const parts = renderCarts({ empty, data, long, signed, translations: long ? { "cart.title": heading } : {}, page: { empty_recommendations_show_view_all: long } });
    await display(page, 390, parts, false);
    await page.addStyleTag({ content: "* { transition: none !important }" });
    await page.locator("valor-cart-drawer dialog").evaluate((dialog) => dialog.showModal());
    for (const width of widths) {
      await page.setViewportSize({ width, height: 900 });
      const { boxes, wide } = await page.evaluate(() => {
        const boxes = {};
        const measure = (root, name, selector) => root.querySelectorAll(selector).forEach((el, i) => {
          const r = el.getBoundingClientRect();
          if (!r.width) return;
          const s = getComputedStyle(el);
          boxes[name + i] = [r.x, r.y, r.width, r.height, s.fontSize, s.lineHeight, s.color];
        });
        for (const [i, host] of [...document.querySelectorAll("valor-cart-page, valor-cart-drawer")].entries()) {
          const prefix = i ? "drawer-" : "page-";
          const stem = i ? ".valor-cart-drawer__" : ".valor-cart__";
          for (const id of ["heading", "title", "close", "totals-label", "totals-value", "discount-title", "discount-amount",
            "taxes", "taxes-note", "block--shipping-note", "trust-badges-heading", "trust-badges-content", "continue-shopping",
            "login-inline", "block--custom-liquid"]) measure(host, prefix + id,
              id === "totals-label" ? ".valor-cart-amounts__row:first-child > span:first-child" :
              id === "totals-value" ? ".valor-cart-amounts__row:first-child > span:last-child" : stem + id);
          measure(host, prefix + "footer", stem + "footer");
          measure(host, prefix + "amounts", ".valor-cart-amounts");
          measure(host, prefix + "action", ".valor-button");
          measure(host, prefix + "empty", ".valor-cart-empty__text," + stem + "empty-text");
          measure(host, prefix + "invitation", ".valor-cart-login > *," + stem + "empty-login > *," + stem + "login > *");
          measure(host, prefix + "row", ".valor-cart-item");
        }
        measure(document, "recommendation", ".valor-cart__recommendations h2");
        measure(document, "cards", ".valor-cart__recommendations .valor-featured-collection__grid");
        measure(document, "view", ".valor-cart__recommendations a[href='/en-fi/all']");
        return { boxes, wide: document.documentElement.scrollWidth > innerWidth + 1 };
      });
      const key = [empty ? "empty" : "filled", variant, signed ? "in" : "out", width].join("-");
      if (variant !== "discounts") {
        const drawer = Object.fromEntries(Object.entries(boxes).filter(([id]) => id.startsWith("drawer-")));
        assert.deepEqual(drawer, drawerAtBase(width, empty, long, signed), key);
      }
      snapshots[key] = boxes;
      if (wide) failures.push(key);
    }
  }
  if (process.env.VALOR_SUMMARY_SNAPSHOT) {
    const name = "summary-" + process.env.VALOR_BROWSER + "-" + path.basename(process.env.VALOR_SUMMARY_SNAPSHOT) + ".json";
    fs.writeFileSync(path.join(require("node:os").tmpdir(), name), JSON.stringify(snapshots));
  }
  assert.deepEqual(failures, []);
});

test("only order allocations add rows and the total line is independent of the drawer footer", async (t) => {
  const page = await open(t);
  const label = "Remise & <vente>";
  for (const order of [[], [codeOf(label, "automatic"), codeOf(longCode)]]) {
    const data = cart({ order, line: [codeOf("Line")], codes: [{ code: "SHIP", applicable: true }] });
    data.total_price = order.length ? 0 : 800;
    data.items_subtotal_price = 800;
    const drawer = { total_line_width: 5, total_line_color: "#123456", footer_line_width: 2,
      total_px: 25, total_px_mobile: 20, summary_discount_px: 17, summary_discount_px_mobile: 12, totals_alignment: "right" };
    await display(page, 390, renderCarts({ data, drawer }));
    for (const surface of ["valor-cart-page", "valor-cart-drawer"]) {
      const rows = page.locator(surface + " .valor-cart-amounts__row");
      const expected = ["Subtotal 800"];
      if (order.length) expected.push("− " + label + " −EUR 4", "− " + longCode + " −EUR 4", "Total 0");
      assert.deepEqual((await rows.allTextContents()).map((s) => s.trim().replace(/\s+/g, " ")), expected, surface);
      assert.equal(await page.locator(surface + " .valor-cart-amounts").getByRole("list", { name: "Discounts" }).count(), order.length ? 1 : 0);
    }
    if (!order.length) continue;
    const footer = page.locator(".valor-cart-drawer__footer");
    assert.equal(await footer.evaluate((e) => getComputedStyle(e).borderTopWidth), "2px");
    for (const width of [749, 750]) {
      await page.setViewportSize({ width, height: 900 });
      const total = footer.locator(".valor-cart__totals-row--total");
      assert.deepEqual(await total.evaluate((e) => [getComputedStyle(e).borderTopWidth, getComputedStyle(e).borderTopColor]),
        ["5px", "rgb(18, 52, 86)"]);
      const sizes = await footer.locator(".valor-cart__discount-title,.valor-cart__discount-amount,.valor-cart__totals-row--total span")
        .evaluateAll((els) => els.map((el) => parseFloat(getComputedStyle(el).fontSize)));
      assert.deepEqual(sizes, width < 750 ? [12, 12, 12, 12, 20, 20] : [17, 17, 17, 17, 25, 25]);
    }
  }
});

test("a 30-character cart allocation and long amounts fit the 390 px cart column without truncation", async (t) => {
  const page = await open(t);
  await display(page, 390, renderCarts({ data: cart({ long: true, order: [codeOf(longCode)] }) }));
  for (const dir of ["ltr", "rtl"]) {
    assert.deepEqual(await page.evaluate((dir) => {
      document.documentElement.dir = dir;
      const title = document.querySelector(".valor-cart__discount-title");
      const row = document.querySelector(".valor-cart-item");
      return [row.offsetWidth, document.documentElement.scrollWidth, title.scrollWidth <= title.clientWidth + 1];
    }, dir), [358, 390, true]);
  }
});

test("summary roles and their mobile partners reach the empty and filled surfaces", async (t) => {
  const page = await open(t);
  for (const changed of [false, true]) for (const empty of [true, false]) {
    const opts = { page: { empty_recommendations_show_view_all: true }, drawer: {}, blockSettings: {} };
    const probes = [];
    let i = 0;
    for (const [owner, roles] of Object.entries(summary)) {
      const block = owner.split(".")[1];
      const target = block ? opts.blockSettings[block] = {} : owner === "main-cart" ? opts.page : opts.drawer;
      for (const [role, [desktop, selector, mobile = desktop]] of Object.entries(roles)) {
        const isEmpty = /^(empty_|login_)/.test(role);
        if (role !== "heading" || block) {
          if (isEmpty !== empty) continue;
        }
        i++;
        if (changed) {
          target[role + "_px"] = 20 + i;
          target[role + "_px_mobile"] = 46 + i;
        }
        probes.push([owner === "cart-drawer" ? "valor-cart-drawer " : "#shopify-section-main-cart ", selector,
          changed ? 20 + i : desktop, changed ? 46 + i : mobile]);
      }
    }
    await display(page, 749, renderCarts({ ...opts, empty, long: true }));
    for (const width of [749, 750]) {
      await page.setViewportSize({ width, height: 900 });
      const sizes = await page.evaluate((probes) => probes.map(([parent, selector]) => {
        const element = [...document.querySelectorAll(parent + selector)].find((el) => el.offsetWidth);
        return element && parseFloat(getComputedStyle(element).fontSize);
      }), probes);
      probes.forEach(([host, selector, desktop, mobile], i) =>
        assert.equal(sizes[i], width === 749 ? mobile : desktop, host + selector + " at " + width));
    }
  }
});

test("account, discount input, tax, duty, fee and shipping policy combinations keep complete translated sentences", async (t) => {
  const page = await open(t);
  const tails = JSON.parse(read("locales/en.default.json")).cart.tax_note.at_checkout;
  const cases = [];
  for (let mask = 0; mask < 32; mask++) for (const own of ["", words]) {
    const [taxes, duties, fees, discounts, linked] = [1, 2, 4, 8, 16].map((bit) => !!(mask & bit));
    const key = (taxes ? "" : "taxes_") + (discounts ? "" : "discounts_") + (fees ? "fees_" : "") + "shipping";
    const lead = taxes && duties ? "Duties and taxes included. " : taxes ? "Taxes included. " : duties ? "Duties included. " : "";
    const html = render("snippets/cart-tax-note.liquid", { cart: { taxes_included: taxes, duties_included: duties, checkout_fees_enabled: fees },
      shop: { shipping_policy: linked ? policy : null }, discounts_in_cart: discounts, shipping_link_text: own, translations: {} });
    cases.push({ html, expected: [lead + (linked && own ? tails[key].replace(/shipping/i, () => own) : tails[key]), linked ? policy.url : null] });
  }
  await page.setContent(cases.map((c) => c.html).join(""));
  assert.deepEqual(await page.locator("p").evaluateAll((ps) => ps.map((p) => [
    p.textContent.trim().replace(/\s+/g, " "), p.querySelector("a")?.getAttribute("href") ?? null,
  ])), cases.map((c) => c.expected));
});

test("blank and custom actions, invitation visibility, drawer name and recommendation fallback", async (t) => {
  const page = await open(t);
  const custom = Object.fromEntries(["heading", "empty_button_text", "checkout_text", "continue_text", "view_cart_text",
    "login_link_text", "shipping_link_text", "empty_recommendations_view_all_text"].map((id) => [id, words]));
  for (const empty of [true, false]) {
    await display(page, 390, renderCarts({ empty, drawer: custom, page: { ...custom,
      empty_recommendations_show_view_all: true, empty_recommendations_show_view_all_arrow: true,
      empty_recommendations_view_all_style: "primary", empty_recommendations_collection: "chosen" } }));
    assert.equal(await page.locator("#ValorCartDrawerTitle").textContent().then((s) => s.trim()), words);
    assert.equal(await page.locator("valor-cart-drawer dialog").getAttribute("aria-labelledby"), "ValorCartDrawerTitle");
    const count = empty ? 2 : 1;
    assert.equal(await page.locator('a[href*="/login"]').count(), count);
    assert.equal(await page.locator('a[href*="/shipping"]').count(), empty ? 0 : 2);
    for (const el of await page.locator('a[href*="/login"], a[href*="/shipping"], .valor-button:not(.valor-product-card *), .valor-cart__continue-shopping').all())
      assert.equal((await el.textContent()).trim(), words);
    assert.equal(await page.locator("ici").count(), 0);
    if (empty) {
      for (const width of [390, 1280]) {
        await page.setViewportSize({ width, height: 900 });
        const link = page.locator('.valor-collection-heading a[href="/chosen"]:visible');
        assert.equal(await link.count(), 1);
        assert.match(await link.getAttribute("class"), /valor-button--primary/);
        assert.equal(await link.locator(".valor-action-arrow").count(), 1);
      }
    }
    for (const state of [{ signed: true }, { accounts: false }, { page: { show_login: false }, drawer: { show_login: false } }]) {
      await display(page, 990, renderCarts({ empty, ...state, page: { ...state.page, show_continue: false } }));
      assert.equal(await page.locator('a[href*="/login"], .valor-cart__continue-shopping').count(), 0);
      assert.equal(await page.locator(empty ? 'a[href="/en-fi/all"]' : '[name=checkout]').count(), 2);
      if (!empty) assert.equal(await page.locator('.valor-cart-drawer__ctas a').count(), 1);
    }
  }
  await display(page, 990, renderCarts({ empty: true, items: [] }));
  assert.equal(await page.locator(".valor-cart__recommendations").count(), 0);
});

test("summary settings and conditional cart lines", async (t) => {
  const page = await open(t);
  for (const owner of owners) {
    for (const id of ["heading_size", "empty_recommendations_heading_size", "close_text"])
      assert.ok(!owner.settings.some((s) => s.id === id));
    for (const field of owner.settings.filter((f) => f.id && /^(heading|.*_text)$/.test(f.id) && f.type === "text")) {
      assert.ok(!Object.hasOwn(field, "default"));
      assert.equal(field.info, "t:labels.translated_text_info", field.id);
      assert.ok(schemaLabel(field.label));
    }
    assert.equal(owner.settings.find((s) => s.id === "totals_alignment").default, "layout");
  }
  for (const [all, lines] of [[owners[0].settings, ["login", "total", "totals"]], [owners[1].settings, ["login", "header", "footer", "total"]],
    [fields("trust_badges"), ["trust"]]]) {
    for (const stem of lines) {
      const field = all.find((s) => s.id === stem + "_line_width");
      assert.deepEqual([field.min, field.max, field.step, field.default], [0, 10, 1, 1]);
      assert.ok(all.find((s) => s.id === stem + "_line_color").visible_if.includes(stem + "_line_width > 0"));
    }
  }
  for (const width of [0, 1, 10]) for (const empty of [true, false]) {
    const local = {};
    for (const key of ["login", "totals", "total", "header", "footer", "trust"]) {
      local[key + "_line_width"] = width;
      local[key + "_line_color"] = "#123456";
    }
    await display(page, 990, renderCarts({ empty, long: true, page: local, drawer: local, blockSettings: { trust_badges: local } }));
    const lines = await page.locator(".valor-cart-login, .valor-cart-drawer__topbar, .valor-cart-drawer__footer, .valor-cart__totals, .valor-cart__totals-row--total, .valor-cart__block--trust-badges").evaluateAll((els) => els.map((el) => {
      const side = el.matches(".valor-cart-drawer__topbar, .valor-cart__totals") ? "Bottom" : "Top";
      const s = getComputedStyle(el);
      return [s["border" + side + "Width"], s["border" + side + "Color"]];
    }));
    assert.deepEqual(lines, Array(empty ? 3 : 6).fill([width + "px", "rgb(18, 52, 86)"]));
  }
});

test("alignments follow reading direction, totals start split and the invitation moves with its text", async (t) => {
  const page = await open(t);
  for (const [align, logical] of [["left", "start"], ["center", "center"], ["right", "end"]]) {
    const own = { heading_alignment: align, empty_alignment: align, login_heading_alignment: "left", login_text_alignment: align,
      tax_note_alignment: align, totals_alignment: align, checkout_alignment: align, view_cart_alignment: align,
      footer_login_alignment: align, continue_link_alignment: align, summary_text_alignment: align };
    for (const empty of [true, false]) {
      await display(page, 1280, renderCarts({ page: own, drawer: own, empty,
        blockSettings: { trust_badges: { heading_alignment: "right" } } }));
      for (const dir of ["ltr", "rtl"]) {
        const failed = await page.evaluate(({ dir, logical, empty }) => {
          document.documentElement.dir = dir;
          const errors = [];
          function check(selector, expected) {
            const elements = document.querySelectorAll(selector);
            if (!elements.length) errors.push(selector);
            for (const el of elements) {
              let actual = getComputedStyle(el).textAlign;
              if (actual === "left") actual = dir === "rtl" ? "end" : "start";
              if (actual === "right") actual = dir === "rtl" ? "start" : "end";
              if (actual !== expected) errors.push([el.className, expected, actual]);
            }
          }
          check(".valor-cart__heading, #ValorCartDrawerTitle", logical);
          if (empty) {
            check(".valor-cart-login__heading", "start");
            check(".valor-cart-login__text, .valor-cart-empty__text", logical);
            const login = document.querySelector("valor-cart-page .valor-cart-login");
            if (login) {
              const x = login.getBoundingClientRect(), parent = login.parentElement.getBoundingClientRect();
              const a = x.left - parent.left, b = parent.right - x.right;
              if (Math.abs(logical === "center" ? a - b : (logical === "start") === (dir === "ltr") ? a : b) > 1)
                errors.push("invitation");
            }
          } else {
            check(".valor-cart__totals-label, .valor-cart__totals-value, .valor-cart__taxes-note, .valor-cart-drawer__taxes, " +
              "[name=checkout], .valor-cart__continue-shopping, .valor-cart-drawer__ctas a, .valor-cart-drawer__login-inline, " +
              ".valor-cart__block--shipping-note, .valor-cart__trust-badges-content, .valor-cart__block--custom-liquid", logical);
            check(".valor-cart__trust-badges-heading", "end");
          }
          return errors;
        }, { dir, logical, empty });
        assert.deepEqual(failed, [], dir + " " + align + " " + JSON.stringify(failed));
      }
    }
  }
});

test("summary roles wrap at their limits, including a long currency, translated controls and the drawer title", async (t) => {
  const page = await open(t);
  for (const n of [8, 40, 108]) for (const empty of [true, false]) {
    const local = { heading: "W".repeat(12), empty_recommendations_heading: "W".repeat(12),
      empty_recommendations_show_view_all: true, empty_recommendations_show_view_all_arrow: true };
    for (const roles of Object.values(summary)) for (const id of Object.keys(roles))
      local[id + "_px"] = local[id + "_px_mobile"] = n;
    for (const id of ["login_link", "shipping_link", "checkout", "empty_button", "view_cart", "continue", "empty_recommendations_view_all"])
      local[id + "_text"] = "W".repeat(14);
    const data = cart({ long: true, order: [{ ...codeOf(longCode), total_allocated_amount: 12345678901234 }] });
    data.total_price = "123456789012345678901234567890";
    await display(page, 320, renderCarts({ page: local, drawer: local, empty, data: empty ? null : data,
      blockSettings: { shipping_note: local, trust_badges: local, custom_liquid: local } }), false);
    await page.addStyleTag({ content: "* { transition: none !important }" });
    for (const width of [320, 390, 750, 990, 1440]) {
      await page.setViewportSize({ width, height: 900 });
      for (const dir of ["ltr", "rtl"]) {
        const bad = await page.evaluate((dir) => {
          document.documentElement.dir = dir;
          document.documentElement.style.fontSize = dir === "rtl" ? "20px" : "";
          const failures = [];
          if (document.documentElement.scrollWidth > innerWidth + 1) failures.push("page");
          for (const el of document.querySelectorAll(".valor-cart__summary-inner, .valor-cart-amounts *, .valor-cart-empty *, " +
            ".valor-cart__checkout-flow *, .valor-cart-drawer__topbar, .valor-cart-drawer__footer, .valor-cart-drawer__ctas *, " +
            ".valor-collection-heading, .valor-cart__blocks > *")) {
            // The collection action may borrow the outer gutters for a wide letter and its arrow.
            if (el.matches(".valor-collection-heading")) {
              const action = el.querySelector("a");
              if (action?.offsetWidth) {
                const box = action.getBoundingClientRect();
                if (box.left < -1 || box.right > innerWidth + 1 || action.scrollWidth > action.clientWidth + 1)
                  failures.push(["action", box.x, box.width, action.scrollWidth]);
              }
              continue;
            }
            if (el.clientWidth && el.scrollWidth > el.clientWidth + 1) failures.push([el.className, el.scrollWidth, el.clientWidth]);
          }
          return failures;
        }, dir);
        assert.deepEqual(bad, [], JSON.stringify({ n, empty, width, dir, bad }));
      }
    }
  }
});

test("last removal and first add replace the sibling, keep card settings and leave a stable custom block intact", async (t) => {
  const page = await open(t);
  const own = { empty_recommendations_show_view_all: true, empty_recommendations_heading_px: 38,
    empty_recommendations_view_all_px: 26, empty_recommendations_products_to_show: 2,
    empty_recommendations_swipe_on_mobile: true, empty_recommendations_full_width: true };
  const make = (empty, size) => renderCarts({ empty, page: own, blockSettings: { custom_liquid: {
    custom_liquid: '<span style="font-size:11px">Inner</span>', text_px: size } } })[0];
  await display(page, 1280, [make(false, 22)]);
  await page.evaluate(() => { window.fetch = async () => new Response("{}"); });
  await page.addScriptTag({ content: read("assets/cart-surface.js") });
  await page.addScriptTag({ content: read("assets/cart-page.js") });
  const result = await page.evaluate(([filled, empty]) => {
    const host = document.querySelector("valor-cart-page");
    const selector = ".valor-cart__block--custom-liquid";
    const original = host.querySelector("[data-cart-block]");
    host.renderSection(filled);
    const px = (el) => getComputedStyle(el).fontSize;
    const kept = [original === host.querySelector("[data-cart-block]"), px(host.querySelector(selector)), px(original.querySelector("span"))];
    host.renderSection(empty);
    const rec = host.parentElement.querySelector(":scope > .valor-cart__recommendations");
    const inserted = [px(rec.querySelector("h2")), px(rec.querySelector(".valor-collection-heading__action")),
      rec.querySelector(".valor-featured-collection__grid--swipe-mobile").children.length,
      !!rec.querySelector(".valor-featured-collection__inner--full-width")];
    host.renderSection(filled);
    return [...kept, ...inserted, !!document.querySelector(".valor-cart__recommendations")];
  }, [make(false, 31), make(true)]);
  assert.deepEqual(result, [true, "31px", "11px", "38px", "26px", 2, true, false]);
});

test("translated sentences can move the link and blank overrides keep the complete store wording", async (t) => {
  const page = await open(t);
  const translations = {
    "cart.login_text_html": 'First <a href="{{ link }}">sign &amp; go</a>!',
    "cart.login_text_link_html": 'First {{ link }}!',
    "cart.tax_note.at_checkout.taxes_shipping_html": 'Ask about <a href="{{ link }}">fees &amp; delivery</a>.',
    "cart.tax_note.at_checkout.taxes_shipping_link_html": 'Ask about {{ link }}.',
    "cart.checkout": words, "cart.view_cart": words, "cart.continue_shopping": words,
    "cart.heading": words, "cart.title": words,
  };
  for (const own of ["  ", words]) for (const empty of [true, false]) {
    const local = { heading: " ", shipping_link_text: own, login_link_text: own, checkout_text: "  ",
      view_cart_text: " ", continue_text: " ", empty_button_text: " " };
    await display(page, 390, renderCarts({ empty, drawer: local, page: local, translations }));
    const links = await page.locator('a[href*="/login"], a[href*="/shipping"]').evaluateAll((els) =>
      els.map((el) => [el.getAttribute("href"), el.parentElement.textContent.trim()]));
    const login = [account, "First " + (own.trim() || "sign & go") + "!"];
    const shipping = [policy.url, "Ask about " + (own.trim() || "fees & delivery") + "."];
    assert.deepEqual(links, empty ? [login, login] : [shipping, shipping, login]);
    for (const el of await page.locator(".valor-cart__heading, #ValorCartDrawerTitle, .valor-cart-action, .valor-cart-empty .valor-button, .valor-cart__continue-shopping").all())
      assert.equal((await el.textContent()).trim(), words);
  }
});

test("cleared blocks and headings leave only enabled actions and rich headings follow the 13 px base", async (t) => {
  const page = await open(t);
  for (const show of [false, true]) {
    await display(page, 390, renderCarts({ empty: true, page: { empty_recommendations_heading: "",
      empty_recommendations_show_view_all: show, empty_recommendations_collection: "missing" } }));
    for (const width of [390, 1280]) {
      await page.setViewportSize({ width, height: 900 });
      const rec = page.locator(".valor-cart__recommendations");
      assert.equal(await rec.locator("h2").count(), 0);
      assert.equal(await rec.locator(".valor-collection-heading:visible").count(), Number(show));
      if (show) {
        const link = rec.locator(".valor-collection-heading a:visible");
        assert.equal(await link.getAttribute("href"), "/en-fi/all");
        assert.match(await link.getAttribute("class"), /valor-button--secondary/);
        assert.equal(await link.locator("svg").count(), 0);
      }
    }
  }
  await display(page, 990, renderCarts({ blockSettings: {
    trust_badges: { content: "", heading: "" }, shipping_note: { note: "" }, custom_liquid: { custom_liquid: "" },
  } }));
  assert.equal(await page.locator(".valor-cart__block--trust-badges, .valor-cart__block--shipping-note, [data-cart-block]").count(), 0);
  const rich = "<h2>Terms</h2><p>Text</p>";
  const sizes = { text_px: 26, text_px_mobile: 39 };
  await display(page, 749, renderCarts({ blockSettings: {
    trust_badges: { ...sizes, content: rich }, shipping_note: { ...sizes, note: rich },
  } }));
  for (const [width, expected] of [[749, 72], [750, 60]]) {
    await page.setViewportSize({ width, height: 900 });
    assert.deepEqual(await page.locator(".valor-cart__summary .valor-prose h2").evaluateAll((els) =>
      els.map((el) => parseFloat(getComputedStyle(el).fontSize))), [expected, expected]);
  }
});
