const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { tmpdir } = require("node:os");
const { read, stylesheetOf } = require("./footer-fixture.cjs");
const { renderString, sectionPages, settings, groups, schemaLabel, checkFields } = require("./section-render.cjs");

const open = sectionPages(4000);
const file = "templates/gift_card.liquid";
const source = read(file);
const css = read("assets/critical.css") + stylesheetOf("snippets/action-label.liquid");
const widths = [320, 390, 479, 480, 749, 750, 990, 1280, 1440];
const roles = ["shop_name", "balance", "status", "expires", "instructions", "code", "copy", "shop_link", "print"];
const actions = roles.slice(-3);
const code = "TEST ONLY VOID ZERO";
const literal = 'L’été & "bleu" <ici>';
const shop = { name: "Test shop", url: "https://shop.example", currency: "USD" };
const expires = { expires_on: "2030-01-05" };
const wallet = { pass_url: "https://pass.example/synthetic" };
const card = { enabled: true, balance: 10000, code: code.replaceAll(" ", ""), qr_identifier: "synthetic-only" };
const status = "#GiftCardCopySuccess";
const image = (w, h) => "data:image/svg+xml," + encodeURIComponent(
  '<svg xmlns="http://www.w3.org/2000/svg" width="' + w + '" height="' + h + '"/>');
// Offline equivalent of the canvas-to-image handoff in vendor/qrcode-1f6c2eb7.js.
// Set VALOR_QR_SCRIPT to a local copy to draw the synthetic identifier with the vendor script.
const qr = process.env.VALOR_QR_SCRIPT ? fs.readFileSync(process.env.VALOR_QR_SCRIPT, "utf8") :
  `window.QRCode = function (box, options) {
    const canvas = document.createElement("canvas");
    canvas.width = options.width;
    canvas.height = options.height;
    const image = new Image();
    image.alt = options.imageAltText;
    image.src = canvas.toDataURL();
    canvas.style.display = "none";
    box.append(canvas, image);
  };`;
function html({ gift = {}, local = {}, rtl = false, foreign = false, translations = {}, date = "January 5, 2030",
  name = shop.name, logo } = {}) {
  const values = Object.fromEntries(Object.entries(local).map(([k, v]) => ["gift_card_" + k, v]));
  // Keep the template scripts and pass the global settings into the nested render.
  // Supply formatted values for the filters missing from the section renderer.
  const body = source.replace("{% layout none %}", "").replaceAll("<script", "<gift-script")
    .replace("render 'css-variables'", "render 'css-variables', settings: settings")
    .replace("gift_card.code | format_code", "formatted_code")
    .replace("gift_card.balance | money_without_trailing_zeros", "short_balance")
    .replace("gift_card.balance | money_with_currency", "foreign_balance")
    .replace("gift_card.expires_on | date: format: 'date'", "local_date");
  return renderString(body, {
    shop: { ...shop, name }, gift_card: { ...card, ...gift }, settings: { ...settings, ...values, logo }, translations,
    request: { locale: rtl ? { direction: "rtl", iso_code: "ar" } : { direction: "ltr", iso_code: "en" } },
    cart: { currency: { symbol: "$", iso_code: foreign ? "CAD" : "USD" } },
    formatted_code: code, short_balance: "$100", foreign_balance: "$100.00 CAD", local_date: date,
  }).replaceAll("<gift-script", "<script")
    .replace("gift-card/card.svg", image(380, 253)).replace("gift-card/add-to-apple-wallet.svg", image(120, 40))
    .replace(/<script src="[^"]*vendor\/qrcode\.js" defer><\/script>/, () => "<script>" + qr + "</script>")
    .replace("<head>", () => "<head><style>" + css + "</style>");
}
async function draw(page, options) {
  await page.setContent(html(options));
  await page.locator(".valor-gift-card__qr img").evaluate((el) => el.decode());
}
function sizes(desktop, mobile, step = 0) {
  return Object.fromEntries(roles.flatMap((k, i) => [[k + "_px", desktop + step * i], [k + "_px_mobile", mobile + step * i]]));
}

test("gift card actions are independently optional and use translated labels by default", () => {
  const group = groups.find((g) => schemaLabel(g.name) === "Gift card");
  assert.ok(group);
  checkFields("Gift card", group.settings);
  const fields = Object.fromEntries(group.settings.map((s) => [s.id, s]));
  for (const action of actions) {
    const id = "gift_card_show_" + action;
    assert.equal(fields[id].default, true);
    for (const suffix of ["_text", "_px", "_px_mobile", ...(action === "shop_link" ? ["_arrow"] : [])]) {
      const field = fields[suffix === "_arrow" ? id + suffix : "gift_card_" + action + suffix];
      assert.equal(field.visible_if, "{{ settings." + id + " }}");
    }
  }
  assert.equal(fields.gift_card_show_shop_link_arrow.default, false);
  assert.match(source, /gift_card\.code \| format_code/);
  assert.match(source, /gift_card\.expires_on \| date: format: 'date'/);
  assert.doesNotMatch(source, /!important/);
});

test("screen and print boxes across the action and size breakpoints", async (t) => {
  const page = await open(t);
  const cases = { ordinary: {}, disabled: { gift: { enabled: false, expired: true, ...expires } },
    expired: { gift: { expired: true, ...expires } }, expires: { gift: expires },
    long: { gift: { balance: 123456789012345 } }, wallet: { gift: wallet },
    rtl: { rtl: true }, left: { local: { heading_alignment: "left", text_alignment: "right" } },
    right: { local: { heading_alignment: "right", text_alignment: "left" } },
    print: { gift: { ...wallet, ...expires, balance: 123456789012345 } },
  };
  for (const action of actions) cases["no_" + action] = { local: { ["show_" + action]: false } };
  const snapshots = {};
  const failures = [];
  for (const [name, options] of Object.entries(cases)) {
    await page.emulateMedia({ media: name === "print" ? "print" : "screen" });
    await draw(page, options);
    for (const width of widths) {
      await page.setViewportSize({ width, height: 900 });
      if (name === "print") {
        await page.waitForFunction((w) => innerWidth === w && document.body.clientWidth === w, width);
      }
      const key = name + "/" + width;
      const { boxes, overflow } = await page.evaluate(() => {
        const boxes = {};
        const overflow = [];
        for (const el of document.querySelectorAll("main, main > :not([hidden]), main img, .valor-gift-card__buttons > *")) {
          const s = getComputedStyle(el), r = el.getBoundingClientRect();
          if (!r.width) continue;
          const name = el.closest(".valor-gift-card__buttons") && !el.matches("div") ?
            (el.id ? "copy" : el.matches("a") ? "shop" : "print") :
            el.matches("img") ? el.parentNode.className.split(" ")[0] + "-image" : el.classList[0];
          const id = name.replace("valor-gift-card__", "");
          boxes[id] = [r.x, r.y, r.width, r.height, s.fontSize, s.lineHeight, s.letterSpacing, s.color,
            s.fontWeight, s.textAlign, s.backgroundColor, s.borderRadius];
          if (r.left < -0.5 || r.right > innerWidth + 0.5 || el.scrollWidth > el.clientWidth + 1) overflow.push(id);
        }
        return { boxes, overflow };
      });
      snapshots[key] = boxes;
      if (overflow.length) failures.push([key, overflow]);
      if (name === "ordinary") {
        const heights = [boxes.copy, boxes.shop, boxes.print].map((v) => v[3]);
        if (heights.some((h) => h !== 47)) failures.push([key, heights]);
        const rows = new Set([boxes.copy, boxes.shop, boxes.print].map((v) => v[1])).size;
        if (rows !== (width < 480 ? 3 : width === 480 ? 2 : 1)) failures.push([key, rows]);
        if (boxes.balance[4] !== (width < 750 ? "33px" : "44px") ||
            boxes.code[4] !== (width < 750 ? "16px" : "20px")) failures.push([key, "size"]);
      }
    }
  }
  const tag = process.env.VALOR_GIFT_SNAPSHOT;
  if (tag) fs.writeFileSync(path.join(tmpdir(), "gift-" + process.env.VALOR_BROWSER + "-" + tag + ".json"), JSON.stringify(snapshots));
  assert.deepEqual(failures, []);
});

test("the three gift card actions keep equal insets and wrap only when their natural widths need it", async (t) => {
  const page = await open(t);
  const failures = [];
  for (const arrow of [false, true]) {
    await draw(page, { local: { show_shop_link_arrow: arrow } });
    const buttons = page.locator(".valor-gift-card__buttons");
    assert.equal(await buttons.locator("a svg").count(), Number(arrow));
    for (const width of [480, 749, 750, 990, 1280, 1440]) {
      await page.setViewportSize({ width, height: 900 });
      const { gap, available, row } = await buttons.evaluate((el) => ({
        gap: getComputedStyle(el).columnGap,
        available: el.getBoundingClientRect().width,
        row: Array.from(el.children, (button) => {
          const style = getComputedStyle(button);
          const { y, width, height } = button.getBoundingClientRect();
          return { start: style.paddingInlineStart, end: style.paddingInlineEnd, y, width, height };
        }),
      }));
      const needed = row.reduce((sum, item) => sum + item.width, 20);
      const lines = new Set(row.map((item) => item.y)).size;
      if (gap !== "10px" || lines !== (needed <= available ? 1 : 2) || row.length !== 3 ||
        row.some(({ start, end, height }) => start !== "24px" || end !== start || height !== 47))
        failures.push({ width, arrow, gap, available, needed, row });
    }
  }
  assert.deepEqual(failures, []);
});

test("the store name stays literal in the heading group, document title and logo fallback", async (t) => {
  const page = await open(t);
  const name = "Shop &amp; <b>Co</b>";
  await draw(page, { name, logo: { src: image(288, 192), alt: "" } });
  assert.equal(await page.locator(".valor-gift-card__shop-name").textContent(), name);
  assert.equal(await page.title(), name + " — $100 gift card");
  assert.equal(await page.locator(".valor-gift-card__hero-image").getAttribute("alt"), name);
});

test("the standalone page preserves the code, currency, expiry priority, direction, artwork and link description", async (t) => {
  const page = await open(t);
  await draw(page);
  assert.equal(await page.title(), "Test shop — $100 gift card");
  assert.equal(await page.locator("main").count(), 1);
  assert.equal(await page.locator("h1").innerText(), "$100.00");
  assert.equal(await page.locator("html").getAttribute("dir"), "ltr");
  assert.equal(await page.locator(".valor-gift-card__apple-wallet").count(), 0);
  assert.equal(await page.locator(".valor-gift-card__buttons svg").count(), 0);
  for (const action of await page.locator(".valor-gift-card__buttons > *").all()) {
    await action.evaluate((el) => { el.style.transition = "none"; });
    await action.hover();
    assert.equal(await action.evaluate((el) => getComputedStyle(el).opacity), "0.85");
  }
  const link = page.locator(".valor-gift-card__buttons a");
  assert.deepEqual(await link.evaluate((a) => [a.getAttribute("href"), a.target, a.rel,
    Boolean(document.getElementById(a.getAttribute("aria-describedby")).textContent)]), [shop.url, "_blank", "noopener", true]);
  await draw(page, { gift: { ...expires, ...wallet }, rtl: true, foreign: true, date: "5.1.2030" });
  assert.equal(await page.locator("html").getAttribute("dir"), "rtl");
  assert.equal(await page.locator("h1").innerText(), "$100.00 CAD");
  assert.equal(await page.locator(".valor-gift-card__expires").innerText(), "Expires on 5.1.2030.");
  assert.deepEqual(await page.locator("#GiftCardCode").evaluate((el) => [el.textContent.trim(), getComputedStyle(el).direction]), [code, "ltr"]);
  assert.deepEqual(await page.locator(".valor-gift-card__apple-wallet img").evaluate((el) =>
    [el.parentNode.href, el.width, el.height, el.alt]), [wallet.pass_url, 120, 40, "Add to Apple Wallet"]);
  for (const enabled of [true, false]) {
    await draw(page, { gift: { ...expires, expired: true, enabled } });
    assert.equal(await page.locator(".valor-gift-card__status").textContent(), enabled ? "Expired" : "Disabled");
    assert.equal(await page.locator(".valor-gift-card__expires").count(), 0);
  }
});

test("each role changes once at 750 and labels, alignments and switches are independent", async (t) => {
  const page = await open(t);
  const local = { ...sizes(22, 10, 1), heading_alignment: "right", text_alignment: "left",
    copy_text: "   ", shop_link_text: literal, print_text: literal, show_shop_link_arrow: true };
  for (const gift of [expires, { enabled: false }]) {
    await draw(page, { local, gift, translations: { "gift_cards.issued.copy_code": literal } });
    assert.deepEqual((await page.locator(".valor-gift-card__buttons > *").allTextContents()).map((s) => s.trim()), Array(3).fill(literal));
    assert.equal(await page.locator(".valor-gift-card__buttons a svg").getAttribute("aria-hidden"), "true");
    for (const width of [749, 750]) {
      await page.setViewportSize({ width, height: 900 });
      const measures = await page.evaluate(() => {
        const style = (s) => getComputedStyle(document.querySelector(s));
        return [[".valor-gift-card__shop-name", "h1", ".valor-gift-card__status", ".valor-gift-card__expires",
          ".valor-gift-card__instructions", "#GiftCardCode", "#GiftCardCopyButton", ".valor-gift-card__buttons a",
          ".valor-gift-card__buttons button:last-child", "#GiftCardCopySuccess"]
          .map((s) => document.querySelector(s) ? parseFloat(style(s).fontSize) : null),
        style("h1").textAlign, style(".valor-gift-card__instructions").textAlign,
        style(".valor-gift-card__buttons").justifyContent];
      });
      const expected = roles.map((_, i) => i === (gift.enabled === false ? 3 : 2) ? null : (width < 750 ? 10 : 22) + i);
      assert.deepEqual(measures, [[...expected, expected[6]], "end", "start", "start"]);
    }
  }
  const off = {};
  for (const name of actions) {
    off["show_" + name] = false;
    await draw(page, { local: off });
    assert.equal(await page.locator(".valor-gift-card__buttons > *").count(), 2 - actions.indexOf(name));
    assert.equal(await page.locator(status).count(), 0);
    assert.equal(await page.locator("#GiftCardCode").innerText(), code);
    assert.ok(await page.locator(".valor-gift-card__instructions").isVisible());
  }
  assert.equal(await page.locator(".valor-gift-card__buttons").count(), 0);
});

test("the QR and copy feedback use the translated text once and only the latest successful write speaks", async (t) => {
  const page = await open(t);
  await page.evaluate(() => {
    window.writes = [];
    Object.defineProperty(navigator, "clipboard", { configurable: true, value: {
      writeText: (value) => new Promise((resolve, reject) => writes.push({ value, resolve, reject })),
    } });
  });
  await draw(page, { translations: { "gift_cards.issued.qr_image_alt": "Code " + literal,
    "gift_cards.issued.copy_code_success": "Copié " + literal } });
  assert.match(source, /text:\s*qrContainer\.dataset\.identifier/);
  assert.deepEqual(await page.locator(".valor-gift-card__qr").evaluate((el) => {
    const img = el.querySelector("img");
    return [el.dataset.identifier, el.getAttribute("aria-label"), img.alt, img.width, img.height, el.offsetWidth, el.offsetHeight];
  }), [card.qr_identifier, "Code " + literal, "Code " + literal, 160, 160, 178, 178]);
  const button = page.locator("#GiftCardCopyButton");
  const message = page.locator(status);
  assert.equal(await message.getAttribute("role"), "status");
  const name = await button.textContent();
  const click = () => button.evaluate((el) => el.click());
  const finish = (i, ok) => page.evaluate(([i, ok]) => {
    const entry = writes[i];
    if (ok) entry.resolve();
    else entry.reject(new Error("denied"));
    return entry.value;
  }, [i, ok]);
  await click();
  assert.equal(await finish(0, true), code);
  assert.equal(await message.textContent(), "Copié " + literal);
  await click();
  assert.equal(await message.textContent(), "");
  await click();
  await finish(2, false);
  await finish(1, true);
  assert.equal(await message.textContent(), "");
  await click();
  await finish(3, true);
  assert.equal(await message.textContent(), "Copié " + literal);
  assert.equal(await button.textContent(), name);
  await page.waitForFunction(() => document.getElementById("GiftCardCopySuccess").textContent === "", null, { timeout: 5000 });
  await page.evaluate(() => Object.defineProperty(navigator, "clipboard", { value: undefined }));
  await click();
  assert.equal(await message.textContent(), "");
  await page.evaluate(() => { window.print = () => { window.printed = true; }; });
  await page.locator(".valor-gift-card__buttons button").last().click();
  assert.equal(await page.evaluate(() => window.printed), true);
});

test("extreme screen sizes wrap without shrinking the QR and print independently of sliders", async (t) => {
  const page = await open(t, { viewport: { width: 320, height: 640 } });
  const print = [];
  for (const n of [8, 108]) {
    const local = { ...sizes(n, n), show_shop_link_arrow: true, shop_link_text: "W".repeat(24), copy_text: literal,
      print_text: literal };
    await page.emulateMedia({ media: "screen" });
    for (const rtl of [false, true]) {
      await draw(page, { local, rtl, gift: { ...expires, ...wallet, balance: 123456789012345 } });
      for (const width of [320, 480, 750]) {
        await page.setViewportSize({ width, height: 640 });
        const overflow = await page.evaluate(() => Array.from(document.querySelectorAll("main, main *"))
          .filter((el) => {
            const r = el.getBoundingClientRect();
            return r.width && (r.left < -1 || r.right > innerWidth + 1);
          }).map((el) => el.tagName));
        assert.deepEqual(overflow, [], [n, rtl, width, ...overflow].join(" "));
      }
    }
    await page.emulateMedia({ media: "print" });
    await page.evaluate((n) => { document.documentElement.style.zoom = n === 108 ? "2" : "1"; }, n);
    print.push(await page.evaluate(() => {
      const style = (s) => getComputedStyle(document.querySelector(s));
      return [style("h1").fontSize, style("#GiftCardCode").fontSize, style(".valor-gift-card__expires").fontSize,
        style("body").backgroundColor, style("main").color, style("#GiftCardCode").breakInside,
        style(".valor-gift-card__qr-wrap").breakInside, document.querySelector(".valor-gift-card__qr img").width,
        ...[".valor-gift-card__buttons", ".valor-gift-card__apple-wallet", "#GiftCardCopySuccess"].map((s) => style(s).display)];
    }));
    await page.evaluate(() => { document.documentElement.style.zoom = ""; });
  }
  assert.deepEqual(print[0], print[1]);
  assert.deepEqual(print[0].slice(3), ["rgb(255, 255, 255)", "rgb(0, 0, 0)", "avoid", "avoid", 160, "none", "none", "none"]);
  assert.ok(print[0].slice(0, 3).every((s) => parseFloat(s) >= 14 && parseFloat(s) <= 44));
});
