const { test } = require("node:test");
const assert = require("node:assert/strict");
const { english } = require("./schema-english.cjs");
const { read } = require("./footer-fixture.cjs");
const { render, sectionPages } = require("./section-render.cjs");
const { main, featured, names, schemas, sample, section, pageHtml } = require("./product-fixture.cjs");
const open = sectionPages(5000, false);

test("product dialogs read from the start independently of the column", async (t) => {
  const page = await open(t);
  const pickup = render("sections/pickup-availability.liquid", { product_variant: {
    title: "Green", product: { title: "Scarf" },
    store_availabilities: [{ pick_up_enabled: true, available: true, location: { name: "Shop", address: "Street" } }],
  } });
  const errors = [];
  for (const alignment of ["center", "right", "left"]) {
    const html = names.map((name) => section(name, {
      types: name === main ? ["popup", "legal_guarantee"] : ["popup"],
      local: { info_alignment: alignment },
      fields: { popup: { content: "<p>Body</p><ul><li>Entry</li></ul>" },
        legal_guarantee: { garan_label: { src: "/label.png" }, show_notice: false } },
    })).join("");
    await page.setContent(pageHtml(html));
    for (const dir of ["ltr", "rtl"]) {
      const bad = await page.evaluate(({ pickup, dir }) => {
        document.documentElement.dir = dir;
        const issues = [];
        for (const info of document.querySelectorAll("product-info")) {
          if (!info.querySelector("[data-pickup-dialog]")) info.insertAdjacentHTML("beforeend", pickup);
          const dialogs = info.querySelectorAll("dialog, [role=dialog]");
          if (dialogs.length !== (info.closest(".valor-mp") ? 3 : 2)) issues.push(["count", dialogs.length]);
          for (const dialog of dialogs) {
            if (dialog.matches("dialog")) dialog.open = true;
            else if (!dialog.matches(":popover-open")) dialog.showPopover();
            for (const selector of ["h2", "p", "ul", "li"]) {
              const nodes = dialog.querySelectorAll(selector);
              if (!nodes.length) issues.push(["missing", dialog.className, selector]);
              for (const node of nodes) {
                const align = getComputedStyle(node).textAlign;
                if (align !== "start" && align !== (dir === "rtl" ? "right" : "left"))
                  issues.push([dialog.className, selector, align]);
              }
            }
          }
        }
        return issues;
      }, { pickup, dir });
      if (bad.length) errors.push([dir, alignment, bad]);
    }
  }
  assert.deepEqual(errors, []);
});

async function start(page) {
  await page.addScriptTag({ content: read("assets/product-info.js") });
  await page.waitForFunction(() => [...document.querySelectorAll("product-info")].every((el) => el._initialized));
}

test("without options or a picker the sticky action keeps its server state", async (t) => {
  const page = await open(t);
  const html = [0, 1, 2].map((i) => {
    const product = sample(i);
    product.has_only_default_variant = i !== 1;
    product.selected_or_first_available_variant.title = i === 1 ? "Green" : "Default Title";
    return section(main, { product, id: "single-" + i, local: { enable_sticky_add_to_cart: true },
      types: i === 1 ? ["buy_buttons"] : ["variant_picker", "buy_buttons"] });
  }).join("");
  await page.setContent(pageHtml(html));
  const buttons = () => page.locator("[data-add-button],[data-sticky-add-button]").evaluateAll(
    (nodes) => nodes.map((el) => [el.disabled, el.textContent.trim(), el.form?.getAttribute("id")]));
  const before = await buttons();
  assert.equal(before.length, 6);
  assert.deepEqual(before.map(([disabled]) => disabled), [false, false, false, false, true, true]);
  await start(page);
  assert.deepEqual(await buttons(), before);
  assert.deepEqual(await page.locator("[data-sticky-variant-title]").allTextContents(), ["", "Green", ""]);
});

const widths = [390, 750, 800, 990, 1280, 1440];
const layouts = ["main", "wrapped", "split"];
const french = "L'été & l'hiver \"bleu\" <ici>";
const actions = { add_to_cart_text: "Ajouter " + french, sold_out_text: "Épuisé " + french };
const style = {
  add_to_cart_px: 25, add_to_cart_px_mobile: 19, sold_out_px: 31, sold_out_px_mobile: 21,
  recipient_px: 30, recipient_px_mobile: 20,
};

function buy(layout, {
  id = layout, index = 0, gift = false, media = "large", title = "Wool coat", buy = {}, local = {},
  extra = {}, picker = true, missing = false, unmatched = false,
} = {}) {
  const product = sample(index, title);
  product["gift_card?"] = gift;
  product.variants.forEach((v, i) => { v.title = v.options[0]; });
  if (unmatched) product.options_with_values[0].values.push("XL");
  const types = ["title"];
  if (picker) types.push("variant_picker");
  types.push(layout === "main" ? "quantity_selector" : "quantity", "share");
  if (!missing) types.push("buy_buttons");
  if (layout === "split") types.push("custom_liquid");
  return section(layout === "main" ? main : featured, {
    product, id, types, extra, local: { enable_sticky_add_to_cart: true, media_width: media, ...local },
    fields: { buy_buttons: buy, custom_liquid: { custom_liquid: '<form action="/other"></form>' } },
  });
}

function documentWith(body, reverse = false) {
  return pageHtml(body, reverse).replace("</style>", read("assets/recipient-form.css") + "</style>");
}

test("default buy actions, errors, sticky prices and recipient fields beside each gallery width", async (t) => {
  const page = await open(t);
  const rows = {};
  const issues = [];
  for (const layout of layouts) {
    const html = ["small", "medium", "large"].flatMap((media) => [0, 1, 2, 3].map((i) =>
      buy(layout, { id: layout + media + i, index: i % 3, gift: i === 3, media, picker: false })));
    await page.setContent(documentWith(html.join("")));
    await page.evaluate(() => {
      for (const el of document.querySelectorAll("[data-cart-error], [data-sticky-cart-error]")) {
        el.hidden = false;
        el.textContent = "Could not add that many.";
      }
      for (const el of document.querySelectorAll("[data-sticky-atc]")) {
        el.hidden = false;
        el.classList.add("is-visible");
      }
      for (const el of document.querySelectorAll("[data-recipient-fields]")) el.hidden = false;
    });
    for (const width of widths) {
      await page.setViewportSize({ width, height: 900 });
      const result = await page.evaluate(() => {
        const cases = {};
        const bad = [];
        for (const root of document.querySelectorAll(".shopify-section")) {
          const info = root.querySelector("product-info");
          const origin = info.getBoundingClientRect();
          const id = info.dataset.sectionId;
          const boxes = cases[id] = {};
          const selector = "product-info,[data-add-button],[data-cart-error],.shopify-payment-button,[class*=valor-recipient-form],[class*=valor-mp__sticky-atc]";
          for (const el of root.querySelectorAll(selector)) {
            if (!el.getClientRects().length) continue;
            const key = el.classList[0];
            const r = el.getBoundingClientRect();
            const style = getComputedStyle(el);
            const sticky = el.closest("[data-sticky-atc]");
            (boxes[key] ||= []).push([r.x - (sticky ? 0 : origin.x), r.y - (sticky ? 0 : origin.y),
              r.width, r.height, parseFloat(style.fontSize), style.color]);
            if (el.matches(".valor-recipient-form__label") && style.fontSize !== "15px") bad.push(id);
          }
          if (id.endsWith("3") && !info.querySelector("[data-recipient-toggle]")) bad.push(id);
        }
        return { cases, bad };
      });
      assert.equal(Object.keys(result.cases).length, html.length);
      rows[width] = { ...rows[width], ...result.cases };
      if (result.bad.length) issues.push([width, result.bad[0]]);
    }
  }
  const label = process.env.VALOR_BUY_SNAPSHOT;
  if (label) {
    const name = "valor-buy-" + process.env.VALOR_BROWSER + "-" + require("node:path").basename(label) + ".json";
    require("node:fs").writeFileSync(require("node:path").join(require("node:os").tmpdir(), name), JSON.stringify(rows));
  }
  assert.deepEqual(issues, []);
});

test("recipient visibility, properties, error links, reset and server rejection belong to the submitting form", async (t) => {
  const page = await open(t);
  const errors = ["email", "send_on"];
  errors.messages = { email: "Invalid address", send_on: "Choose another day" };
  const server = { errors, email: "a@example.org", message: french, send_on: "2030-01-02" };
  const html = layouts.map((layout) => buy(layout, {
    gift: true, buy: style, extra: { product_form: layout === "main" ? {} : server },
  })).join("");
  await page.setContent(documentWith(html));
  const recipients = page.locator("valor-recipient-form");
  assert.equal(await recipients.count(), 3);
  assert.equal(await page.locator(".shopify-payment-button").count(), 0);
  const state = (el) => el.evaluate((host) => {
    const input = host.querySelector("input[type=email]");
    const toggle = host.querySelector("[data-recipient-toggle]");
    const data = new FormData(input.form);
    const fields = [...host.querySelectorAll("[data-recipient-field], [data-recipient-offset]")];
    return [toggle.checked, toggle.getAttribute("aria-expanded"), host.querySelector("[data-recipient-fields]").offsetHeight > 0,
      fields.filter((el) => !el.disabled).length, [...data.keys()].filter((key) => key.startsWith("properties[")).length,
      data.get("properties[Recipient email]"), !host.querySelector("[role=alert]").hidden];
  });
  const off = [false, "false", false, 0, 0, null, false];
  const rejected = [true, "true", true, 5, 6, "a@example.org", true];
  assert.deepEqual(await state(recipients.first()), off);
  assert.deepEqual(await state(recipients.last()), rejected);
  await page.addScriptTag({ content: read("assets/recipient-form.js") });
  for (const [i, host] of (await recipients.all()).entries()) {
    const toggle = host.locator("[data-recipient-toggle]");
    const input = host.locator("input[type=email]");
    const event = (name) => host.evaluate((el, name) => document.dispatchEvent(new CustomEvent("valor:product-form:" + name, {
      detail: { form: el.closest("form"), body: { errors: { email: ["Invalid address"], send_on: "Too early" } } },
    })), name);
    if (i) {
      assert.deepEqual(await state(host), rejected);
      assert.equal(await host.locator("textarea").inputValue(), french);
      assert.equal(await host.locator("input[type=date]").inputValue(), "2030-01-02");
      assert.equal(await host.locator("[role=alert] a").last().getAttribute("href"),
        "#" + await host.locator("input[type=date]").getAttribute("id"));
      await host.locator("[role=alert] a").last().click();
      await host.locator("input[type=date]:focus").waitFor();
      await toggle.press("Space");
    }
    assert.deepEqual(await state(host), off);
    await toggle.press("Space");
    assert.equal(await input.evaluate((el) => el.required), true);
    await input.fill("a@example.org");
    await event("error");
    assert.deepEqual(await state(host), rejected);
    assert.equal(await input.getAttribute("aria-invalid"), "true");
    await host.locator("[role=alert] a").first().click();
    await host.locator("input[type=email]:focus").waitFor();
    const sizes = await host.locator(".valor-recipient-form__errors-heading,[role=alert] a,.valor-recipient-form__hint,[data-recipient-field-error=email]").evaluateAll(
      (els) => els.map((el) => parseFloat(getComputedStyle(el).fontSize)));
    assert.deepEqual(sizes, [32, 32, 32, 26, 24]);
    await toggle.press("Space");
    assert.deepEqual(await state(host), off);
    assert.deepEqual(await host.locator("[data-recipient-field]").evaluateAll((els) => els.map((el) => el.value)), ["", "", "", ""]);
    assert.equal(await input.getAttribute("aria-invalid"), null);
    await event("error");
    assert.deepEqual(await state(host), off, "late error after opting out");
    await toggle.press("Space");
    await input.fill("b@example.org");
    await event("success");
    assert.deepEqual(await state(host), off);
  }
  await page.setContent(documentWith(buy("main", { gift: true, extra: { product_form: server } })));
  assert.deepEqual(await state(recipients.first()), rejected);
  await page.setContent(documentWith(buy("main", { gift: true, buy: { show_gift_card_recipient: false } })));
  assert.equal(await recipients.count(), 0);
  assert.equal(await page.locator(".shopify-payment-button").count(), 1);
});

const keys = ["add_to_cart", "sold_out", "in_cart_count", "in_cart_of", "total_in_cart", "share_link_copied"];
const translations = Object.fromEntries(keys.map((key) => ["product." + key, key + " " + french]));
translations["product.in_cart_of"] += " {{ selected }}/{{ total }}";
translations["product.in_cart_count"] += " {{ count }}";
translations["product.total_in_cart"] += " {{ total }}";

function clipboard() {
  Object.defineProperty(navigator, "share", { value: undefined });
  Object.defineProperty(navigator, "clipboard", { value: { writeText: async (s) => { window.copied = s; } } });
}

test("all product messages arrive decoded, including merchant actions, sold out, cart counts and copied links", async (t) => {
  const page = await open(t);
  const html = layouts.flatMap((layout) => [false, true].map((custom) => buy(layout, {
    id: layout + Number(custom), index: custom ? 2 : 0, unmatched: true, extra: { translations },
    buy: { ...style, ...(custom ? actions : { add_to_cart_text: "  ", sold_out_text: "" }) },
  }))).join("");
  await page.setContent(documentWith(html));
  assert.equal(await page.locator("[data-buy-example]").count(), 0);
  await page.evaluate(clipboard);
  await page.evaluate(() => { window.fetch = () => Promise.reject(new Error("offline")); });
  await start(page);
  for (const root of await page.locator(".shopify-section").all()) {
    const info = root.locator("product-info");
    const id = await info.getAttribute("data-section-id");
    const custom = id.endsWith("1");
    const add = custom ? actions.add_to_cart_text : translations["product.add_to_cart"];
    const sold = custom ? actions.sold_out_text : translations["product.sold_out"];
    const messages = await info.evaluate((el) => ({ ...el.i18n }));
    for (const key of keys) {
      const field = key.replace(/_([a-z])/g, (_, c) => c.toUpperCase());
      assert.equal(messages[field], field === "addToCart" ? add : field === "soldOut" ? sold : translations["product." + key].replace(/{{ (\w+) }}/g, "[$1]"));
    }
    const check = async (available) => {
      const buttons = await root.locator("[data-add-button],[data-sticky-add-button]").evaluateAll((els) =>
        els.map((el) => [el.textContent.trim(), el.disabled]));
      const expected = [available ? add : sold, !available];
      assert.deepEqual(buttons, id.startsWith("main") ? [expected, expected] : [expected]);
      const size = await info.locator("[data-add-button]").evaluate((el) => getComputedStyle(el).fontSize);
      assert.equal(size, available ? "25px" : "31px");
    };
    await check(!custom);
    for (const i of [1, 2, 3, 0]) {
      await info.locator(".valor-mp__option-pill").nth(i).click();
      await check(i < 2);
    }
    for (const [a, b, text] of [[2, 0, "in_cart_count " + french + " 2"], [1, 2, "in_cart_of " + french + " 1/3"],
      [0, 3, "total_in_cart " + french + " 3"]]) {
      await page.evaluate(([a, b]) => document.dispatchEvent(new CustomEvent("valor:cart:updated", { detail: { items: [
        { variant_id: 101, product_id: 1, quantity: a }, { variant_id: 102, product_id: 1, quantity: b },
      ] } })), [a, b]);
      assert.equal(await info.locator("[data-mp-cart-qty]").innerText(), "(" + text + ")");
    }
    await info.locator("[data-share-button]").click();
    await info.locator("[data-share-message]").waitFor();
    assert.equal(await info.locator("[data-share-message]").innerText(), translations["product.share_link_copied"]);
  }
});

test("the header button takes both labels from the translated page", async (t) => {
  const { markup, model } = require("./section-render.cjs");
  const { Liquid } = require("liquidjs");
  const liquid = new Liquid();
  require("./storefront-filters.cjs").registerStorefrontFilters(liquid);
  const page = await open(t);
  const translations = { "accessibility.open_menu": "Ouvrir " + french, "accessibility.close_menu": "Fermer " + french };
  const script = [...read("sections/header.liquid").matchAll(/<script>([\s\S]*?)<\/script>/g)]
    .find((m) => m[1].includes("getElementById('MobileDrawer')"))[1];
  await page.setContent(markup("header", model("header"), { translations }));
  await page.addScriptTag({ content: liquid.parseAndRenderSync(script, { translations }) });
  const button = page.locator("[data-drawer-toggle]");
  await button.click();
  await page.waitForSelector('[data-drawer-toggle][aria-expanded="true"]');
  assert.equal(await button.getAttribute("aria-label"), translations["accessibility.close_menu"]);
  await page.locator("[data-drawer-close]").first().click();
  assert.equal(await button.getAttribute("aria-label"), translations["accessibility.open_menu"]);
});

const bar = {
  sticky_title_px: 26, sticky_variant_px: 22, sticky_price_px: 28, sticky_compare_price_px: 19, sticky_button_px: 30,
  sticky_title_px_mobile: 20, sticky_variant_px_mobile: 17, sticky_button_px_mobile: 24,
  sticky_line_width: 5, sticky_line_color: "#135790",
};

test("a sticky action needs a buy form, follows its availability and keeps its own sizes and divider", async (t) => {
  const page = await open(t);
  const html = buy("main", { id: "none", missing: true }) + buy("main", { id: "disabled", local: { enable_sticky_add_to_cart: false } }) +
    buy("main", { local: bar, buy: { ...style, ...actions } }) + '<div style="height:2000px;flex:none"></div>';
  await page.setContent(documentWith(html));
  const sticky = page.locator("[data-sticky-atc]");
  assert.equal(await sticky.count(), 1);
  await start(page);
  const button = sticky.locator("button");
  const original = page.locator("#shopify-section-main [data-add-button]");
  await original.focus();
  await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
  await page.waitForSelector("[data-sticky-atc].is-visible");
  await button.focus();
  assert.equal(await button.evaluate((el) => el.form === document.querySelector("#shopify-section-main [data-add-button]").form), true);
  for (const width of widths) {
    await page.setViewportSize({ width, height: 600 });
    const data = await sticky.evaluate((el) => {
      const px = (selector) => parseFloat(getComputedStyle(el.querySelector(selector)).fontSize);
      const line = getComputedStyle(el, "::before");
      return [px(".valor-mp__sticky-atc-title"), px("[data-sticky-variant-title]"), px("button"),
        px(".valor-mp__sticky-atc-price-current"), px(".valor-mp__sticky-atc-price-compare"),
        !!el.querySelector(".valor-mp__sticky-atc-price").offsetWidth, line.height, line.backgroundColor, parseFloat(line.width)];
    });
    assert.deepEqual(data, [...(width < 750 ? [20, 17, 24] : [26, 22, 30]), 28, 19, width >= 750, "5px", "rgb(19, 87, 144)", width]);
  }
  await original.focus();
  await page.waitForSelector("[data-sticky-atc]", { state: "hidden" });
  assert.equal(await original.evaluate((el) => el === document.activeElement), true);
});

test("actions and rejection messages use their own sizes, including pending and sold-out states", async (t) => {
  const page = await open(t);
  for (const reverse of [false, true]) {
    const html = layouts.flatMap((layout) => [0, 2].map((index) =>
      buy(layout, { index, id: layout + index, gift: true, buy: style, local: bar }))).join("");
    await page.setContent(documentWith(html, reverse));
    for (const width of [390, 749, 750, 800, 990, 1440]) {
      await page.setViewportSize({ width, height: 600 });
      const result = await page.evaluate(() => [...document.querySelectorAll(".shopify-section")].map((root) => {
        const action = root.querySelector("[data-add-button]");
        action.disabled = true;
        action.setAttribute("aria-busy", "true");
        const values = [parseFloat(getComputedStyle(action).fontSize)];
        for (const el of root.querySelectorAll("[data-cart-error], [data-sticky-cart-error]")) {
          el.hidden = false;
          el.textContent = "Something went wrong";
          values.push(+parseFloat(getComputedStyle(el).fontSize).toFixed(2));
        }
        const recipient = root.querySelector("valor-recipient-form");
        for (const el of recipient.querySelectorAll("label,[data-recipient-field]")) {
          values.push(parseFloat(getComputedStyle(el).fontSize));
        }
        return values;
      }));
      const [add, sold, sticky] = width < 750 ? [19, 21, 24] : [25, 31, 30];
      for (const [i, row] of result.entries()) {
        const feedback = (n) => +(n * 14 / 15).toFixed(2);
        assert.deepEqual(row, [i % 2 ? sold : add, feedback(add), ...(i < 2 ? [feedback(sticky)] : []),
          ...Array(9).fill(width < 750 ? 20 : 30)]);
      }
    }
  }
});

test("the editor shows both button sizes without a second submit or announcement", async (t) => {
  const page = await open(t);
  await page.setContent(documentWith(layouts.map((layout, i) => buy(layout, {
    index: i === 1 ? 2 : 0, buy: { ...style, ...actions }, extra: { request: { design_mode: true } },
  })).join("")));
  await page.evaluate(() => { window.fetch = () => Promise.reject(new Error("offline")); });
  await start(page);
  for (const info of await page.locator("product-info").all()) {
    assert.equal(await info.locator("[data-add-button]").count(), 1);
    for (const index of [null, 2, 0]) {
      if (index !== null) await info.locator(".valor-mp__option-pill").nth(index).click();
      const labels = await info.locator(".valor-mp__add").evaluateAll((els) => els.filter((el) => el.offsetHeight)
        .map((el) => [el.textContent.trim(), getComputedStyle(el).fontSize]).sort());
      assert.deepEqual(labels, [[actions.add_to_cart_text, "25px"], [actions.sold_out_text, "31px"]].sort());
    }
    assert.equal(await info.locator("form [data-buy-example], [data-buy-example] :is(button,[role=alert])").count(), 0);
    const hint = info.locator("[data-buy-example] > :first-child");
    assert.equal(await hint.innerText(), "Preview only. The red message below is an example. No error occurred. Customers won't see this preview.");
    assert.equal(await hint.evaluate((note) =>
      note.nextElementSibling.getBoundingClientRect().top - note.getBoundingClientRect().bottom), 8);
    const example = info.locator("[data-buy-example] .valor-mp__add-error");
    assert.equal(await example.isVisible(), true);
    await info.locator("[data-cart-error]").evaluate((el) => { el.hidden = false; });
    assert.equal(await example.isVisible(), false);
  }
});

test("the editor preview explains its translated samples and has no controls", async (t) => {
  const page = await open(t);
  const translations = { "product.buy_examples": "Aperçu & exemple", "product.add_to_cart": "Ajouter",
    "product.sold_out": "Épuisé", "cart.error_generic": "Erreur" };
  for (const available of [true, false]) for (const design_mode of [true, false]) {
    await page.setContent(pageHtml(names.map((name) => section(name, {
      types: ["buy_buttons"], product: sample(available ? 0 : 2), extra: { request: { design_mode }, translations },
    })).join("")));
    const preview = page.locator("[data-buy-example]");
    assert.equal(await preview.count(), design_mode ? 2 : 0);
    if (!design_mode) continue;
    assert.equal(await preview.locator("a,button,input,select,textarea,[tabindex],[role=alert],[role=button]").count(), 0);
    for (const node of await preview.all())
      assert.deepEqual(await node.locator(":scope > *").evaluateAll((els) => els.map((el) => el.textContent.trim())),
        ["Aperçu & exemple", available ? "Épuisé" : "Ajouter", "Erreur"]);
  }
});

test("extreme sizes wrap without losing the form, sticky action or errors in narrow columns", async (t) => {
  const page = await open(t);
  const title = "Averylongwordwithoutanybreaks";
  for (const n of [8, 40, 60, 108]) {
    const sizes = (obj) => Object.fromEntries(Object.keys(obj).filter((key) => key.includes("_px")).map((key) => [key, n]));
    const local = { ...sizes(bar), sticky_line_width: 0 };
    const html = layouts.map((layout) => buy(layout, { local, title, gift: true, picker: false,
      buy: { ...sizes(style), add_to_cart_text: title + " " + french } })).join("");
    await page.setContent(documentWith(html));
    await page.evaluate(() => {
      for (const el of document.querySelectorAll("[data-sticky-atc], [data-recipient-fields]")) el.hidden = false;
      document.querySelector("[data-sticky-atc]").classList.add("is-visible");
      for (const el of document.querySelectorAll("[role=alert], [data-recipient-field-error]")) {
        el.hidden = false;
        el.append("Averylongwordwithoutanybreaks");
      }
    });
    for (const width of [320, 390, 750, 800, 990, 1440]) {
      await page.setViewportSize({ width, height: 600 });
      for (const dir of ["ltr", "rtl"]) {
        const bad = await page.evaluate(({ dir, n }) => {
          document.documentElement.dir = dir;
          const errors = [];
          const sticky = document.querySelector("[data-sticky-atc]");
          if (sticky.offsetHeight > innerHeight * 0.6 || parseFloat(getComputedStyle(sticky, "::before").height) > 0) errors.push("bar");
          for (const el of document.querySelectorAll("product-info, [data-sticky-atc], [data-add-button], [data-sticky-add-button], valor-recipient-form, [data-cart-error], [data-sticky-cart-error]")) {
            if (el.scrollWidth > el.clientWidth + 1) errors.push([el.className, el.scrollWidth, el.clientWidth]);
            if (el.matches("[data-cart-error],[data-sticky-cart-error]") &&
              Math.abs(parseFloat(getComputedStyle(el).fontSize) - Math.max(8, n * 14 / 15)) > 0.01) errors.push("error size");
          }
          return errors;
        }, { dir, n });
        assert.deepEqual(bad, [], [n, width, dir].join(" "));
      }
    }
  }
});

test("a declined add reaches the submitted form and the sticky sibling through the cart handler", async (t) => {
  const page = await open(t);
  await page.setContent(documentWith(layouts.map((layout) => buy(layout, { buy: style, local: bar, picker: false })).join("")));
  await page.evaluate((message) => {
    window.fetch = async (url, init) => {
      if (!url.endsWith("/cart/add.js")) return Response.json({ items: [], item_count: 0 });
      window.submitted = init.body.get("id");
      return Response.json({ description: message }, { status: 422 });
    };
    const sticky = document.querySelector("[data-sticky-atc]");
    sticky.hidden = false;
    sticky.classList.add("is-visible");
  }, french);
  await page.addScriptTag({ content: read("assets/cart-drawer.js") });
  for (const root of await page.locator(".shopify-section").all()) {
    const sticky = await root.locator("[data-sticky-add-button]").count();
    await root.locator(sticky ? "[data-sticky-add-button]" : "[data-add-button]").evaluate((el) => el.click());
    await root.locator("[data-cart-error]").waitFor();
    assert.equal(await page.evaluate(() => window.submitted), "101");
    const result = await root.locator("[data-cart-error], [data-sticky-cart-error]").evaluateAll((els) =>
      els.map((el) => [el.textContent, el.hidden, parseFloat(getComputedStyle(el).fontSize).toFixed(2)]));
    const expected = [[french, false, "23.33"]];
    if (sticky) expected.push([french, false, "28.00"]);
    const alerts = root.locator('[data-cart-error][role="alert"]:visible, [data-sticky-cart-error][role="alert"]:visible');
    assert.equal(await alerts.count(), 1);
    assert.equal(await alerts.evaluate((el) => el.hasAttribute("data-sticky-cart-error")), !!sticky);
    assert.deepEqual(result, expected);
  }
});

test("sticky dividers follow content, page and full widths including zero", async (t) => {
  const page = await open(t);
  const html = ["content", "page", "full", "none"].map((length) => buy("main", {
    id: length, picker: false, local: { sticky_line_length: length, sticky_line_width: length === "none" ? 0 : 4 },
  })).join("");
  await page.setContent(documentWith(html));
  for (const width of widths) {
    await page.setViewportSize({ width, height: 900 });
    const data = await page.locator("[data-sticky-atc]").evaluateAll((bars) => bars.map((el) => {
      el.hidden = false;
      const line = getComputedStyle(el, "::before");
      const content = el.querySelector(".valor-mp__sticky-atc-inner");
      return [parseFloat(line.width), parseFloat(line.height), content.getBoundingClientRect().width,
        el.closest("section").getBoundingClientRect().width, el.offsetHeight];
    }));
    assert.ok(Math.abs(data[0][0] - data[0][2]) < 0.1);
    assert.ok(Math.abs(data[1][0] - data[1][3]) < 0.1);
    assert.equal(data[2][0], width);
    assert.deepEqual(data.map((row) => row[1]), [4, 4, 4, 0]);
    assert.equal(data[2][4] - data[3][4], 4);
  }
});

test("buy settings agree in both sections and depend only on the switches that own them", () => {
  const block = (name) => schemas[name].blocks.find((b) => b.type === "buy_buttons").settings;
  assert.deepEqual(english(block(main)), english(block(featured)));
  for (const setting of block(main)) {
    assert.equal(setting.visible_if, setting.id.startsWith("recipient_px")
      ? "{{ block.settings.show_gift_card_recipient }}" : undefined, setting.id);
  }
  const sticky = schemas[main].settings.filter((s) => s.id?.startsWith("sticky_"));
  for (const field of sticky) {
    const line = ["sticky_line_color", "sticky_line_length"].includes(field.id);
    assert.equal(field.visible_if, line
      ? "{{ section.settings.enable_sticky_add_to_cart and section.settings.sticky_line_width > 0 }}"
      : "{{ section.settings.enable_sticky_add_to_cart }}", field.id);
  }
  const fallback = (id) => sticky.find((s) => s.id === id).default;
  assert.equal(fallback("sticky_line_width"), 1);
  assert.equal(fallback("sticky_line_length"), "full");
});

test("sticky height depends on the chosen sizes, never on the length of the names", async (t) => {
  const page = await open(t);
  const titles = ["Coat", "Organic cotton oversized t-shirt", "Organic cotton oversized t-shirt with a long embroidered sleeve and collar"];
  for (const large of [false, true]) {
    const html = titles.map((title, i) => {
      const product = sample(0, title);
      product.selected_or_first_available_variant.title = title + " / S";
      const sizes = large ? Object.fromEntries(Object.keys(bar).filter((key) => key.includes("_px")).map((key) => [key, 40])) : {};
      return section(main, { id: "sticky-" + i, product, types: ["buy_buttons"], local: { enable_sticky_add_to_cart: true, ...sizes } });
    });
    await page.setContent(pageHtml(html.join("")));
    for (const width of [320, 390, 750, 800, 1280]) {
      await page.setViewportSize({ width, height: 900 });
      const rows = await page.locator("[data-sticky-atc]").evaluateAll((bars) => bars.map((el) => {
        el.hidden = false;
        const names = el.querySelector(".valor-mp__sticky-atc-copy");
        const action = el.querySelector("button");
        return {
          height: el.offsetHeight, below: action.getBoundingClientRect().top >= names.getBoundingClientRect().bottom,
          fits: el.scrollWidth <= el.clientWidth && action.scrollWidth <= action.clientWidth,
          names: [...names.children].map((n) => [n.textContent, getComputedStyle(n).textOverflow, getComputedStyle(n).whiteSpace]),
        };
      }));
      assert.deepEqual(rows.map((r) => r.height), Array(3).fill(rows[0].height), String(width));
      for (const [i, row] of rows.entries()) {
        assert.equal(row.fits, true);
        if (!large || width < 750) assert.equal(row.below, large);
        assert.deepEqual(row.names, [titles[i], titles[i] + " / S"].map((s) => [s, "ellipsis", "nowrap"]));
      }
    }
  }
});
