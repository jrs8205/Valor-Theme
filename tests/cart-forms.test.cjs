const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { read, schemaOf, stylesheetOf } = require("./footer-fixture.cjs");
const { sectionPages, defaults, markup, screen, sampleImage, settings, schemaLabel } = require("./section-render.cjs");

const open = sectionPages(6000, false);
const names = ["main-cart", "cart-drawer"];
const owners = names.map((name) => schemaOf("sections/" + name + ".liquid"));
const fields = (type) => owners[0].blocks.find((block) => block.type === type).settings;
const css = [stylesheetOf("sections/cart-drawer.liquid"), stylesheetOf("snippets/cart-items.liquid"),
  stylesheetOf("snippets/cart-discount.liquid"), stylesheetOf("snippets/cart-note.liquid"), read("assets/cart-page.css")].join("\n");
const words = "L'été & \"bleu\" <ici>";
const longCode = "ABC123".repeat(5);
const codeOf = (title, type = "discount_code") => ({ title, type, total_allocated_amount: 400 });
const accepted = (code) => ({ code, applicable: true });
const refused = (code) => ({ code, applicable: false });
const sides = ["valor-cart-page", "valor-cart-drawer"];

function cart({ order = [], line = [], codes = [], note = "", long = false } = {}) {
  const title = long ? "Valor Premium Heavyweight Organic Cotton Hoodie" : "Linen shirt";
  const variant = long ? "Dark ocean blue and silver / Extra large with a longer hem" : "Blue";
  const price = long ? 123456789012 : 2000;
  return {
    note, item_count: 1, total_price: price, items_subtotal_price: price + 400,
    cart_level_discount_applications: order, discount_codes: codes,
    items: [{
      key: "42:key", quantity: 1, url: "/shirt", image: sampleImage(1), variant_id: 42, properties: [],
      product: { title, vendor: long ? title + " Company" : "Maker", has_only_default_variant: false },
      variant: { id: 42, title: variant, quantity_rule: { min: 1, increment: 1 } },
      options_with_values: [{ name: "Color", value: variant }],
      original_line_price: price, final_line_price: price,
      line_level_discount_allocations: line.map((discount_application) => ({ discount_application, amount: 400 })),
    }],
  };
}

function sections(data, { page = {}, drawer = {}, discount = {}, note = {}, translations = {}, split = false,
  enable = true, blocks = ["discount_code", "cart_note"] } = {}) {
  return names.map((name, i) => markup(name, {
    id: name, settings: defaults(owners[i].settings, i ? drawer : page),
    blocks: i ? [] : [
      ...blocks.map((type) => ({ id: type, type, settings: defaults(fields(type), type === "cart_note" ? note : discount) })),
      ...(split ? [{ id: "custom", type: "custom_liquid", settings: { custom_liquid: '<form id="other"></form>' } }] : []),
    ],
  }, { cart: data, translations, settings: { ...settings, enable_discount_input: enable, enable_cart_note: enable } } ));
}

async function display(page, width, parts, openNotes = true) {
  await screen(page, width, parts.join(""), css);
  await page.evaluate((expand) => {
    const drawer = document.querySelector("valor-cart-drawer");
    if (drawer) {
      drawer.hidden = false;
      drawer.setAttribute("data-open", "");
    }
    if (expand) document.querySelectorAll("details").forEach((el) => { el.open = true; });
  }, openNotes);
}

test("cart fields, short and long codes, notes and money at all layout boundaries", async (t) => {
  const page = await open(t);
  const snapshots = {};
  const failures = [];
  for (const kind of ["empty", "short", "long"]) {
    const long = kind === "long";
    const data = cart(kind === "empty" ? {} : {
      long, order: [codeOf(long ? longCode : "SAVE")], line: long ? [codeOf("SECOND")] : [],
      codes: long ? [accepted("SHIPPING")] : [], note: long ? "Please use the side door. ".repeat(12) : "Please ring",
    });
    await display(page, 390, sections(data, { page: { show_vendor: long } }));
    for (const width of [390, 749, 750, 989, 990, 1280, 1440]) {
      await page.setViewportSize({ width, height: 900 });
      const result = await page.evaluate(() => [...document.querySelectorAll("valor-cart-page, valor-cart-drawer")].map((host) => {
        const input = host.querySelector('[placeholder="Discount code"]');
        const note = host.querySelector("[data-cart-note]");
        const list = host.querySelector("[data-active-discounts]");
        const root = input.parentElement.parentElement;
        const box = (el) => {
          const r = el.getBoundingClientRect();
          const s = getComputedStyle(el);
          return [r.x, r.y, r.width, r.height, s.fontSize, s.lineHeight, s.color];
        };
        return {
          boxes: { form: box(root), input: box(input), apply: box(host.querySelector("[data-discount-apply]")),
            message: box(host.querySelector("[data-discount-message]")), list: box(list),
            pills: [...list.children].map(box), notice: [...host.querySelectorAll("[data-shipping-discount-notice]")].map(box),
            note: box(note), label: box(note.parentElement.querySelector("summary, label")),
            row: box(host.querySelector(".valor-cart-item")), total: box(host.querySelector('[class$="__totals-value"]')) },
          overflow: [...list.children].some((el) => el.offsetWidth > list.clientWidth + 1 ||
            [...el.querySelectorAll("span")].some((s) => s.clientWidth && s.scrollWidth > s.clientWidth + 1)),
        };
      }));
      snapshots[kind + "-" + width] = result.map(({ boxes }) => boxes);
      result.forEach(({ boxes, overflow }, i) => {
        assert.equal(boxes.input[4], i ? "15px" : "14px");
        assert.equal(boxes.apply[4], "14px");
        assert.equal(boxes.message[4], "13px");
        assert.equal(boxes.note[4], i ? "15px" : "14px");
        assert.equal(boxes.pills.length, long ? 3 : kind === "short" ? 1 : 0);
        if (overflow) failures.push([kind, width, i]);
      });
    }
  }
  if (process.env.VALOR_CART_FORMS_SNAPSHOT) {
    const file = "valor-forms-" + process.env.VALOR_BROWSER + "-" + path.basename(process.env.VALOR_CART_FORMS_SNAPSHOT) + ".json";
    fs.writeFileSync(path.join(require("node:os").tmpdir(), file), JSON.stringify(snapshots));
  }
  assert.deepEqual(failures, []);
});

test("codes keep punctuation, order, case-insensitive identity and eligibility separate from automatic totals", async (t) => {
  const page = await open(t);
  const data = cart({ order: [codeOf("Save"), codeOf("Save", "automatic")],
    line: [codeOf("NO"), codeOf("sAVE"), codeOf("UN~|~IT"), codeOf("Gift", "automatic")],
    codes: [accepted("save"), accepted("un~|~it"), refused("NO"), accepted("SH$&IP"), accepted("sh$&ip")] });
  await display(page, 390, sections(data, { discount: { remove_discount_text: words } }));
  for (const [i, selector] of sides.entries()) {
    const host = page.locator(selector);
    assert.deepEqual(await host.locator("[data-active-discounts] li").evaluateAll((els) => els.map((el) => [
      el.dataset.discountCode, el.querySelector("button").getAttribute("aria-label"),
    ])), ["Save", "UN~|~IT", "SH$&IP"].map((code) => [code, (i ? "Remove discount" : words) + ": " + code]));
    assert.equal(await host.locator("[data-shipping-discount-notice]").count(), 1);
  }
  assert.equal(await page.locator(".valor-cart__discount-row--code").count(), 1);
  await display(page, 990, sections(cart({ line: [codeOf("Winter")], codes: [accepted("WINTER"), refused("NO")] })));
  assert.equal(await page.locator("[data-shipping-discount-notice]").count(), 0);
  assert.equal(await page.locator("[data-discount-remove]").count(), 2);
});

test("cart note text, form ownership, translated blanks, saved and folded variants and the drawer line", async (t) => {
  const page = await open(t);
  for (const split of [false, true]) {
    const value = "\n" + words + "\n</textarea><b>note</b> &amp;";
    for (const [saved, folded] of [["", true], ["", false], [value, true]]) {
      const translations = { "cart.note": "Label " + words, "cart.note_add": "Add " + words, "cart.discount_apply": words };
      await display(page, 390, sections(cart({ note: saved }), { split, translations,
        discount: { apply_text: "   " }, note: { collapsed_by_default: folded, note_text: "", note_add_text: "  " },
        drawer: { note_text: words, apply_text: "Go " + words, note_line_width: 10, note_line_color: "#124678" } }));
      for (const [i, selector] of sides.entries()) {
        const host = page.locator(selector);
        const field = host.locator("[data-cart-note]");
        assert.deepEqual(await field.evaluate((el) => [el.value, el.form?.id, el.labels[0]?.textContent.trim(),
          !!el.closest("details")]), [saved, i ? "ValorCartDrawerForm" : "cart", i ? words : "Label " + words, !!i || (folded && !saved)]);
        assert.equal((await host.locator("[data-discount-apply]").textContent()).trim(), (i ? "Go " : "") + words);
        if (!i && folded && !saved) assert.equal((await host.locator("summary").first().textContent()).trim(), "Add " + words);
      }
      assert.equal(await page.locator("ici, b").count(), 0);
      assert.deepEqual(await page.locator("valor-cart-drawer textarea").evaluate((el) =>
        [getComputedStyle(el).borderTopWidth, getComputedStyle(el).borderTopColor]), ["10px", "rgb(18, 70, 120)"]);
    }
  }
  await display(page, 390, sections(cart(), { note: { note_text: words, note_add_text: "Add " + words } }));
  assert.equal((await page.locator("valor-cart-page summary").first().textContent()).trim(), "Add " + words);
  assert.equal(await page.locator("valor-cart-page textarea").evaluate((el) => el.labels[0].textContent), words);
  await display(page, 990, sections(cart(), { enable: false, blocks: [] }));
  assert.equal(await page.locator("[data-cart-note],[data-discount-apply]").count(), 0);
});

const sizes = { discount_field: '[data-discount-input]', apply: '[data-discount-apply]',
  active_code: '[data-active-discounts] li', note: '[data-cart-note]' };

test("cart field settings and labels follow their owners, with one conditional drawer line", () => {
  for (const [i, owner] of owners.entries()) {
    const all = i ? owner.settings : [...fields("discount_code"), ...fields("cart_note")];
    for (const id of ["apply_text", "remove_discount_text", "note_text", ...i ? [] : ["note_add_text"]]) {
      const field = all.find((f) => f.id === id);
      assert.equal(field.info, "t:labels.translated_text_info");
      assert.ok(!Object.hasOwn(field, "default"));
      assert.ok(schemaLabel(field.label));
    }
    for (const id of ["note_field_alignment", "discount_field_alignment", "note_label_alignment", "discount_text_alignment"]) {
      const field = all.find((f) => f.id === id);
      assert.equal(field.default, i || id.includes("field") ? "left" : "text");
      assert.deepEqual(field.options.slice(-3).map((o) => o.value), ["left", "center", "right"]);
    }
    if (i) {
      const line = all.find((f) => f.id === "note_line_width");
      assert.deepEqual([line.min, line.max, line.default, line.step], [0, 10, 1, 1]);
      assert.match(all.find((f) => f.id === "note_line_color").visible_if, /note_line_width > 0/);
    }
  }
  assert.equal(owners[0].settings.find((f) => f.id === "summary_text_alignment").options[2].value, "right");
});

test("each desktop and mobile choice changes its own field, label and feedback only", async (t) => {
  const page = await open(t);
  const data = cart({ codes: [accepted("SHIP")] });
  for (const side of [0, 1]) {
    for (const role of Object.keys(sizes)) {
      const choice = { [role + "_px"]: 28, [role + "_px_mobile"]: 30 };
      const options = side ? { drawer: choice } : { [role === "note" ? "note" : "discount"]: choice };
      await display(page, 749, sections(data, options));
      for (const width of [749, 750]) {
        await page.setViewportSize({ width, height: 900 });
        const actual = await page.evaluate((sizes) => [...document.querySelectorAll("valor-cart-page, valor-cart-drawer")].map((host) => {
          const size = (el, pseudo) => parseFloat(getComputedStyle(el, pseudo).fontSize);
          const input = host.querySelector(sizes.discount_field);
          const note = host.querySelector(sizes.note);
          return [...Object.values(sizes).map((s) => size(host.querySelector(s))), size(input.labels[0]), size(input, "::placeholder"),
            size(note.labels[0]), size(note.parentElement.querySelector("summary")), size(note, "::placeholder"),
            size(host.querySelector("[data-discount-message]")), size(host.querySelector("[data-shipping-discount-notice]"))];
        }), sizes);
        actual.forEach((values, i) => {
          const fixed = i ? 15 : 14;
          const [field, apply, code, note] = Object.keys(sizes).map((id) =>
            i === side && id === role ? width < 750 ? 30 : 28 : ["note", "discount_field"].includes(id) ? fixed : 14);
          const msg = 13 * field / fixed;
          [field, apply, code, note, field, field, note, note, note, msg, msg].forEach((expected, k) =>
            assert.ok(Math.abs(values[k] - expected) < 0.02, JSON.stringify({ side, role, width, i, k, values, expected })));
        });
      }
    }
  }
});

test("summary, labels and input alignments are independent in both directions", async (t) => {
  const page = await open(t);
  const own = { note_label_alignment: "center", discount_text_alignment: "right",
    note_field_alignment: "right", discount_field_alignment: "center", note_line_width: 0 };
  await display(page, 990, sections(cart({ codes: [accepted("SHIP")] }), {
    page: { summary_text_alignment: "right" }, drawer: own,
  }));
  for (const dir of ["ltr", "rtl"]) {
    const actual = await page.evaluate((dir) => {
      document.documentElement.dir = dir;
      return [...document.querySelectorAll("valor-cart-page, valor-cart-drawer")].map((host) => {
        const align = (selector) => {
          const v = getComputedStyle(host.querySelector(selector)).textAlign;
          return v === "left" ? dir === "rtl" ? "end" : "start" : v === "right" ? dir === "rtl" ? "start" : "end" : v;
        };
        return [align("[data-discount-input]"), align("[data-cart-note]"), align("[data-discount-message]"),
          getComputedStyle(host.querySelector("summary")).justifyContent];
      });
    }, dir);
    assert.deepEqual(actual, [["start", "start", "end", "end"], ["center", "end", "end", "center"]]);
  }
  assert.equal(await page.locator("valor-cart-drawer textarea").evaluate((el) => getComputedStyle(el).borderTopWidth), "0px");
});

test("codes, messages and note controls fit at the size limits", async (t) => {
  const page = await open(t);
  for (const n of [8, 40, 108]) {
    const values = { apply_text: "W".repeat(12), note_text: "W".repeat(16), note_add_text: "W".repeat(16) };
    for (const id of Object.keys(sizes)) values[id + "_px"] = values[id + "_px_mobile"] = n;
    await display(page, 320, sections(cart({ codes: [accepted("W".repeat(30))] }), { drawer: values, note: values, discount: values }));
    await page.addStyleTag({ content: "* { transition: none !important }" });
    for (const width of [320, 390, 750, 990, 1440]) {
      await page.setViewportSize({ width, height: 900 });
      for (const dir of ["ltr", "rtl"]) {
        const failures = await page.evaluate((dir) => {
          document.documentElement.dir = dir;
          document.documentElement.style.fontSize = dir === "rtl" ? "20px" : "";
          const bad = [];
          for (const host of document.querySelectorAll("valor-cart-page, valor-cart-drawer")) {
            const msg = host.querySelector("[data-discount-message]");
            msg.textContent = "W".repeat(24);
            msg.dataset.state = "success";
            for (const root of [msg.parentElement, host.querySelector("textarea").parentElement]) {
              const bounds = root.getBoundingClientRect();
              for (const el of [root, ...root.querySelectorAll("*")]) {
                if (!el.offsetWidth || el.closest(".visually-hidden")) continue;
                const r = el.getBoundingClientRect();
                if (r.left < bounds.left - 1 || r.right > bounds.right + 1 || r.left < -1 || r.right > innerWidth + 1 ||
                    (!el.matches("input,textarea") && el.clientWidth && el.scrollWidth > el.clientWidth + 1)) bad.push([el.className, r.x, r.width, el.scrollWidth, el.clientWidth]);
              }
            }
          }
          return bad;
        }, dir);
        assert.deepEqual(failures, [], JSON.stringify({ n, width, dir, failures }));
      }
    }
  }
});

async function live(t, side, standalone = false) {
  const page = await open(t);
  const translations = { "cart.discount_applied": "OK {{ code }} " + words, "cart.discount_invalid": "Invalid " + words,
    "cart.error_generic": "Retry " + words, "cart.shipping_discount_notice": "Soon " + words };
  const host = sides[side];
  const options = { apply_text: "Own " + words, remove_discount_text: words, apply_px: 25, active_code_px: 21 };
  const other = { remove_discount_text: "Other " + words };
  const parts = (data) => sections(data, { translations, drawer: side ? options : other, discount: side ? other : options });
  const start = cart();
  await display(page, 1280, standalone ? [parts(start)[0]] : parts(start));
  if (!side && !standalone) await page.locator(sides[1]).evaluate((el) => {
    el.hidden = true;
    el.removeAttribute("data-open");
  });
  await page.evaluate((data) => {
    window.posts = [];
    window.replies = [];
    window.fetch = async (url, init) => {
      if (url.includes("?section_id=")) return new Response(data.sections["main-cart"]);
      if (!init?.body) return new Response(JSON.stringify(data));
      window.posts.push(JSON.parse(init.body));
      const next = window.replies.shift();
      if (!next) throw new Error("Unexpected request");
      if (next.hold) await new Promise((resolve) => { window.release = resolve; });
      if (next.status === 200) data = next.body;
      return new Response(JSON.stringify(next.body), { status: next.status });
    };
  }, start);
  for (const name of ["cart-discounts", ...standalone ? [] : ["cart-drawer"], "cart-page"]) await page.addScriptTag({ content: read("assets/" + name + ".js") });
  const reply = async (data, status = 200, hold = false, rendered = data) => {
    const [main, drawer] = parts(rendered);
    await page.evaluate((r) => window.replies.push(r), { body: { ...data,
      sections: { "main-cart": main, "cart-drawer": drawer } }, status, hold });
  };
  const root = page.locator(host);
  const input = root.locator('input[placeholder="Discount code"]');
  const message = root.locator("[data-discount-message]");
  const apply = async (code) => {
    await input.fill(code);
    await root.locator("[data-discount-apply]").click();
  };
  return { page, root, input, message, reply, apply, posts: () => page.evaluate(() => window.posts) };
}

for (const [side, standalone] of [[0, false], [1, false], [0, true]]) {
  test("discount feedback, literal replacement, retry, shipping sync and removal on " + (standalone ? "page alone" : sides[side]), async (t) => {
    const { page, root, input, message, reply, apply, posts } = await live(t, side, standalone);
    await apply("   ");
    assert.equal((await posts()).length, 0);
    await reply(cart({ order: [codeOf("BAD")], codes: [refused("bad")] }));
    await apply("BAD");
    await page.waitForFunction((s) => document.querySelector(s + " [data-discount-message]").dataset.state === "error", sides[side]);
    assert.equal(await message.textContent(), "Invalid " + words);
    await reply(cart(), 500);
    const code = "X$&~|~Q";
    await apply(code);
    await page.waitForFunction((s) => document.querySelector(s + " [data-discount-message]").textContent.startsWith("Retry"), sides[side]);
    assert.equal(await message.textContent(), "Retry " + words);
    const applied = cart({ order: [codeOf(code), codeOf(code, "automatic")] });
    await reply(applied, 200, true);
    await apply(code);
    await page.waitForFunction(() => !!window.release);
    assert.equal(await message.textContent(), "");
    assert.equal(await root.locator("[data-discount-apply]").isDisabled(), true);
    await page.evaluate(() => window.release());
    await root.locator('[data-discount-message][data-state="success"]').waitFor();
    assert.equal(await message.textContent(), "OK " + code + " " + words);
    assert.equal((await root.locator("[data-discount-apply]").textContent()).trim(), "Own " + words);
    assert.equal(await root.locator("[data-discount-apply]").evaluate((el) => getComputedStyle(el).fontSize), "25px");
    const ship = "Ship$&";
    const both = { ...applied, discount_codes: [accepted(code.toLowerCase()), accepted(ship), accepted(ship.toUpperCase())] };
    await reply(both, 200, false, applied);
    await input.fill(ship);
    await input.press("Enter");
    await root.locator("[data-shipping-discount-notice]").waitFor();
    assert.equal(await root.locator("[data-shipping-discount-notice]").textContent().then((s) => s.trim()), "Soon " + words);
    assert.equal(await message.textContent(), "");
    const remove = root.locator("[data-discount-remove]");
    assert.equal(await remove.count(), 2);
    assert.equal(await remove.last().getAttribute("aria-label"), words + ": " + ship);
    assert.equal(await root.locator("[data-active-discounts] li").last().evaluate((el) => getComputedStyle(el).fontSize), "21px");
    if (!standalone) {
      const other = page.locator(sides[1 - side]);
      await other.locator("[data-shipping-discount-notice]").waitFor({ state: "attached" });
      assert.equal(await other.locator("[data-discount-remove]").last().getAttribute("aria-label"), "Other " + words + ": " + ship);
      assert.equal(await other.locator("[data-shipping-discount-notice]").count(), 1);
    }
    await reply(applied);
    await remove.last().click();
    await page.waitForFunction((s) => document.querySelectorAll(s + " [data-discount-remove]").length === 1, sides[side]);
    assert.equal(await root.locator("[data-shipping-discount-notice]").count(), 0);
    assert.deepEqual((await posts()).map((p) => p.discount), ["BAD", code, code, code + "," + ship, code]);
    await reply(cart({ order: [codeOf(code, "automatic")] }));
    await remove.click();
    await remove.waitFor({ state: "detached" });
    assert.equal((await posts()).at(-1).discount, "");
    if (!side) assert.equal(await root.locator("[data-discount-title]").count(), 1);
  });
}

test("a refused code is not sent again with a pending code on the other surface", async (t) => {
  const { page, reply, posts } = await live(t, 0);
  await reply(cart({ codes: [refused("BAD")] }), 200, true);
  await reply(cart({ order: [codeOf("GOOD")] }));
  await page.evaluate(() => {
    const a = document.querySelector("valor-cart-page"), b = document.querySelector("valor-cart-drawer");
    b.querySelector("#ValorCartDiscountInput").value = "GOOD";
    window.changes = Promise.all([a.applyDiscount("BAD"), b.applyDiscount()]);
  });
  await page.waitForFunction(() => !!window.release);
  await page.evaluate(() => { window.release(); return window.changes; });
  assert.deepEqual((await posts()).map((p) => p.discount), ["BAD", "GOOD"]);
});

test("the page without the drawer script keeps both queued removals", async (t) => {
  const { page, reply, posts, apply, root } = await live(t, 0, true);
  await reply(cart({ order: [codeOf("A"), codeOf("B")] }));
  await apply("A");
  await root.locator("[data-discount-remove]").last().waitFor();
  await reply(cart({ order: [codeOf("B")] }), 200, true);
  await reply(cart());
  await page.evaluate(() => {
    const host = document.querySelector("valor-cart-page");
    window.changes = Promise.all([host.removeDiscount("a"), host.removeDiscount("b")]);
  });
  await page.waitForFunction(() => !!window.release);
  await page.evaluate(() => { window.release(); return window.changes; });
  assert.deepEqual((await posts()).map((p) => p.discount), ["A", "B", ""]);
  assert.equal(await root.locator("[data-discount-remove]").count(), 0);
});

for (const [side, selector] of sides.entries()) {
  test("note change sends the literal value once on " + selector, async (t) => {
    const { page, root, reply, posts } = await live(t, side);
    const note = words + "\n</textarea> &amp;";
    await reply(cart({ note }));
    const field = root.locator("[data-cart-note]");
    await field.fill(note);
    await field.blur();
    await page.waitForFunction(() => window.posts.length === 1);
    if (!side) await root.locator("details [data-cart-note]").waitFor({ state: "detached" });
    assert.equal(await field.inputValue(), note);
    assert.deepEqual((await posts()).map((p) => p.note), [note]);
  });
}

test("discount codes and confirmation icons follow explicit alignment and preserve the inherited layout", async (t) => {
  const page = await open(t);
  for (const [summary, choice, expected] of [["center", "text", "start"], ["right", "text", "end"],
    ["right", "left", "start"], ["left", "center", "center"], ["left", "right", "end"]]) {
    const own = { discount_text_alignment: choice };
    await display(page, 1280, sections(cart({ codes: [accepted("SHIP")] }), {
      page: { summary_text_alignment: summary }, discount: own, drawer: choice === "text" ? {} : own,
      translations: { "cart.shipping_discount_notice": "Soon" },
    }));
    for (const dir of ["ltr", "rtl"]) {
      const positions = await page.evaluate((dir) => {
        document.documentElement.dir = dir;
        return [...document.querySelectorAll("[data-discount-form]")].map((form) => {
          const message = form.querySelector("[data-discount-message]");
          message.dataset.state = "success";
          message.textContent = "OK";
          const list = form.querySelector("[data-active-discounts]");
          const item = list.firstElementChild.getBoundingClientRect();
          const rect = list.getBoundingClientRect();
          const left = Math.abs(rect.left - item.left) < 1;
          const right = Math.abs(rect.right - item.right) < 1;
          const start = dir === "rtl" ? right : left;
          const end = dir === "rtl" ? left : right;
          return [start ? "start" : end ? "end" : "center", getComputedStyle(message).justifyContent,
            getComputedStyle(form.querySelector("[data-shipping-discount-notice]")).justifyContent];
        });
      }, dir);
      assert.deepEqual(positions, [Array(3).fill(expected), Array(3).fill(choice === "text" ? "start" : expected)]);
    }
  }
});
