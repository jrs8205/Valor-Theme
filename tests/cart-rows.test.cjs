const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { read, schemaOf, stylesheetOf } = require("./footer-fixture.cjs");
const { sectionPages, defaults, markup, screen, sampleImage, schemaLabel } = require("./section-render.cjs");
const { rowRoles } = require("./cart-rows.cjs");

const open = sectionPages(4000, false);
const names = ["main-cart", "cart-drawer"];
const widths = [390, 749, 750, 989, 990, 1280, 1440];
const fields = names.map((name) => schemaOf("sections/" + name + ".liquid").settings);
const css = [stylesheetOf("sections/cart-drawer.liquid"), stylesheetOf("snippets/cart-items.liquid"),
  stylesheetOf("snippets/cart-summary-sizes.liquid"), read("assets/cart-page.css")];
const words = "L'été & \"bleu\" <ici>";

function item(i, long = "") {
  const warning = {
    title: { value: "Warning" + long }, content: "<div><p>Keep dry" + long + "</p></div>",
    display_preferences: { value: { surfaces: ["cart"] } },
  };
  return {
    key: "42:key" + i, quantity: 6, url: "/shirt?a=1&b=2", image: sampleImage(i), variant_id: 42,
    product: {
      title: "Linen shirt" + long, vendor: "Maker" + long, has_only_default_variant: false,
      metafields: { shopify: { disclosure: { value: [warning] } } },
    },
    variant: { id: 42, title: "Blue / L" + long, quantity_rule: { min: 6, max: 11, increment: 2 } },
    original_line_price: 2400, final_line_price: 2000, unit_price: 100, unit_price_measurement: { reference_unit: "kg" },
    options_with_values: [{ name: "Color", value: "Blue" + long }, { name: "Size", value: "L" }],
    selling_plan_allocation: { selling_plan: { id: 7, name: "Monthly" + long } },
    properties: [["_secret", "Private"], ["Gift", "Wrap" + i + long], ["File", "/uploads/a.png"], ["Empty", ""]],
    line_level_discount_allocations: [{ discount_application: { title: "Welcome" + long, type: "automatic" }, amount: 400 }],
  };
}

function carts(values = [], items = [item(1), item(2)], translations = {}) {
  const cart = { item_count: items.length * 6, items, cart_level_discount_applications: [], discount_codes: [],
    total_price: items.length * 2000 };
  return names.map((name, i) => markup(name, {
    id: name, settings: { ...defaults(fields[i]), ...values[i] }, blocks: [],
  }, { cart, translations })).join("");
}

async function display(page, width, body, reverse = false) {
  await screen(page, width, body, (reverse ? [...css].reverse() : css).join("\n"));
  await page.evaluate(() => {
    const drawer = document.querySelector("valor-cart-drawer");
    drawer.hidden = false;
    drawer.setAttribute("data-open", "");
    document.querySelectorAll("details").forEach((el) => { el.open = true; });
  });
}

function rowBoxes(page, dir = "ltr") {
  return page.evaluate((dir) => {
    document.documentElement.dir = dir;
    return [...document.querySelectorAll("valor-cart-items")].map((list) => {
      const first = list.querySelector("li");
      const box = (el) => {
        const r = el.getBoundingClientRect();
        const s = getComputedStyle(el);
        return [r.left, r.top, r.width, r.height, s.fontSize, s.lineHeight, s.color];
      };
      const cls = (name) => first.querySelector(".valor-cart-item__" + name);
      return Object.fromEntries(Object.entries({
        first, last: list.querySelector("ul").lastElementChild, image: first.querySelector("img"),
        header: cls("header"), total: cls("price-block"), title: cls("title"),
        ...(cls("vendor") && { vendor: cls("vendor") }),
        price: cls("price"), compare: first.querySelector("s"), unit: first.querySelector("[data-unit-price]"),
        details: cls("meta"), discount: cls("discount"), amount: cls("discount-amount"),
        summary: first.querySelector("summary"), warning: first.querySelector(".valor-disclosures__item-title"),
        body: first.querySelector(".valor-disclosures__text p"), input: first.querySelector("input"),
        minus: first.querySelector("button"), remove: first.querySelector("[data-line-remove]"),
      }).map(([key, el]) => [key, box(el)]));
    });
  }, dir);
}

function saveBoxes(snapshots, suffix = "") {
  if (!process.env.VALOR_CART_SNAPSHOT) return;
  const file = "valor-cart-" + process.env.VALOR_BROWSER + "-" + path.basename(process.env.VALOR_CART_SNAPSHOT) + suffix + ".json";
  fs.writeFileSync(path.join(require("node:os").tmpdir(), file), JSON.stringify(snapshots));
}

test("cart defaults, one and several items, at each layout boundary", async (t) => {
  const page = await open(t);
  const snapshots = {};
  const failures = [];
  for (const count of [1, 2]) {
    const items = [item(1), item(2)].slice(0, count);
    await display(page, 390, carts([], items));
    for (const width of widths) {
      await page.setViewportSize({ width, height: 900 });
      const boxes = await rowBoxes(page);
      snapshots[count + "-" + width] = boxes;
      assert.equal(boxes.length, 2);
      boxes.forEach((box, i) => {
        const sizes = { title: i ? 15 : 16, price: i ? 15 : 16, compare: 13, unit: 12, details: 13,
          discount: i ? 12 : 13, amount: i ? 12 : 13, summary: 13, warning: 13, body: 13, input: 14, remove: 13 };
        for (const [role, size] of Object.entries(sizes)) {
          if (box[role][4] !== size + "px") failures.push([count, width, i, role, box[role]]);
        }
        const image = i ? 80 : width < 750 ? 96 : 128;
        if (box.image[2] !== image || box.image[3] !== image || box.input[2] !== (i ? 36 : 40))
          failures.push([count, width, i, box.image, box.input]);
      });
    }
  }
  saveBoxes(snapshots);
  assert.deepEqual(failures.slice(0, 1), []);
});

test("long titles keep the page total below at the start and the drawer total alongside", async (t) => {
  const page = await open(t);
  const title = "Valor Premium Heavyweight Organic Cotton Hoodie";
  const snapshots = {};
  const failures = [];
  for (const name of [title, title + " " + title]) {
    const line = item(1);
    line.product.title = name;
    line.product.vendor = "Northern European Organic Cotton and Wool Clothing Company";
    line.options_with_values[0].value = "Deep ocean blue with contrasting silver sleeves";
    line.options_with_values[1].value = "Extra large with a relaxed shoulder and a longer hem";
    line.variant.title = line.options_with_values.map((option) => option.value).join(" / ");
    await display(page, 390, carts([{ show_vendor: true }], [line]));
    for (const width of widths) {
      await page.setViewportSize({ width, height: 900 });
      for (const dir of ["ltr", "rtl"]) {
        const key = [name.length, width, dir].join("-");
        const boxes = await rowBoxes(page, dir);
        snapshots[key] = boxes;
        assert.equal(boxes.length, 2);
        assert.ok(boxes[0].vendor && !boxes[1].vendor);
        const start = (r) => dir === "rtl" ? r[0] + r[2] : r[0];
        boxes.forEach(({ header, title, total }, i) => {
          const gap = total[1] - title[1] - title[3];
          const beside = dir === "rtl" ? total[0] + total[2] <= title[0] : title[0] + title[2] <= total[0];
          const below = i === 0 && (name.length === 95 || width === 390 || width === 990);
          if (below) {
            if (title[2] !== header[2] || gap !== 16 || start(total) !== start(header))
              failures.push([key, i, header[2], title[2], gap, start(total) - start(header)]);
          } else if (!beside || gap >= 0) {
            failures.push([key, i, "beside", gap]);
          }
        });
      }
    }
  }
  saveBoxes(snapshots, "-titles");
  assert.deepEqual(failures, []);
});

test("an absent price choice uses the same layout for the list and both original totals", async (t) => {
  const page = await open(t);
  await display(page, 390, carts(names.map(() => ({ item_price_alignment: null }))));
  const alignments = await page.locator("valor-cart-items").evaluateAll((lists) => lists.map((list) => [
    list.dataset.itemPrice,
    ...["price-block", "compare-price"].map((name) =>
      getComputedStyle(list.querySelector(".valor-cart-item__" + name)).textAlign.replace("start", "left").replace("end", "right")),
  ]));
  assert.deepEqual(alignments, [["layout", "right", "right"], ["layout", "right", "left"]]);
  const source = read("snippets/cart-items.liquid") + read("snippets/cart-line-item.liquid");
  assert.equal(source.match(/\boptions\.item_price_alignment\b/g).length, 1);
});

test("the quantity input declares only the arguments supplied by the cart row", () => {
  const call = read("snippets/cart-line-item.liquid").match(/render 'quantity-input',([\s\S]*?)%}/)[1];
  const passed = [...call.matchAll(/\b(\w+):/g)].map((m) => m[1]);
  const declared = [...read("snippets/quantity-input.liquid").matchAll(/^  - (\w+):/gm)].map((m) => m[1]);
  assert.deepEqual(declared.sort(), passed.sort());
});

test("both cart sections share row controls and translated field hints", () => {
  const local = (i) => fields[i].filter((f) => f.id && /^(item_|remove_(?:text|px)|disclosure_|line_|selling_plan_|compare_price_|unit_price_|quantity_)/.test(f.id));
  assert.equal(local(0).length, 31);
  assert.deepEqual(local(0).map((f) => f.id), local(1).map((f) => f.id));
  for (const i of [0, 1]) {
    for (const field of local(i)) {
      assert.ok(schemaLabel(field.label));
      if (field.type === "text") {
        assert.equal(field.info, "t:labels.translated_text_info");
        assert.ok(!Object.hasOwn(field, "default"));
      }
    }
    const field = (id) => fields[i].find((f) => f.id === id);
    for (const id of ["remove_text", "disclosure_text_label"]) assert.equal(field(id).type, "text");
    const line = field("item_line_width");
    assert.deepEqual([line.min, line.max, line.default, line.step], [0, 10, 1, 1]);
    assert.match(field("item_line_color").visible_if, /section.settings.item_line_width > 0/);
    assert.ok(!field("item_line_length"));
  }
  for (const f of fields[0].filter((f) => f.id?.startsWith("vendor_px"))) assert.match(f.visible_if, /section.settings.show_vendor/);
});

test("each of the 50 ranges changes only its own visible role and width, including its fallback", async (t) => {
  const page = await open(t);
  const roles = names.map(rowRoles);
  const samples = [];
  const add = (i, id, n) => {
    const values = [{ show_vendor: true }, {}];
    if (id) values[i][id] = n;
    samples.push(carts(values, [item(1)]));
  };
  add();
  const cases = [];
  for (const [i, group] of roles.entries()) {
    for (const role of Object.keys(group)) {
      for (const suffix of ["_px", "_px_mobile"]) {
        const id = role + suffix;
        cases.push([i, role, id]);
        add(i, id, 37);
        add(i, id, null);
      }
    }
  }
  assert.equal(cases.length, 50);
  await display(page, 390, samples[0]);
  for (const width of [390, 749, 750, 1440]) {
    await page.setViewportSize({ width, height: 900 });
    const failures = await page.evaluate(({ samples, roles, cases, width }) => {
      const bad = [];
      samples.forEach((html, k) => {
        document.body.innerHTML = html;
        document.querySelector("valor-cart-drawer").hidden = false;
        document.querySelectorAll("details").forEach((el) => { el.open = true; });
        const [owner, changed, id] = cases[Math.floor((k - 1) / 2)] || [];
        const lists = document.querySelectorAll("valor-cart-items");
        if (lists.length !== 2) throw Error("lists");
        lists.forEach((list, i) => {
          for (const [role, [normal, selector]] of Object.entries(roles[i])) {
            const el = list.querySelector(selector);
            const active = k % 2 && i === owner && role === changed && id.endsWith("_mobile") === (width < 750);
            const size = active ? 37 : normal;
            if (!el?.offsetHeight || parseFloat(getComputedStyle(el).fontSize) !== size)
              bad.push([width, owner, id, i, role, size, el && getComputedStyle(el).fontSize]);
          }
        });
      });
      return bad.slice(0, 3);
    }, { samples, roles, cases, width });
    assert.deepEqual(failures, []);
  }
});

test("one row implementation, two names and two line identities, including literal text and upload links", async (t) => {
  const page = await open(t);
  const a = item(1), b = item(2);
  a.variant.title = a.line_level_discount_allocations[0].discount_application.title = words;
  a.selling_plan_allocation.selling_plan.name = words;
  b.product.has_only_default_variant = true;
  b.properties = [["_secret", "Private"], ["Blank", ""]];
  b.image = b.selling_plan_allocation = b.unit_price_measurement = null;
  b.original_line_price = b.final_line_price;
  const own = "My " + words;
  await display(page, 390, carts([{ remove_text: own, disclosure_text_label: own, show_vendor: true },
    { remove_text: "   ", disclosure_text_label: "" }], [a, b],
    { "cart.remove": words, "product.disclosures.cart_label": words }));
  const result = await page.evaluate(() => [...document.querySelectorAll("valor-cart-items")].map((list) => {
    const [first, second] = list.querySelector("ul").children;
    const field = first.querySelector("input");
    const remove = first.querySelector("[data-line-remove]");
    return [
      remove.textContent.trim(), remove.getAttribute("aria-label"), first.querySelector("summary").textContent.trim(),
      field.name, field.form?.id || "", field.closest("li").dataset.key, first.dataset.sellingPlanId,
      first.querySelector(".valor-cart-item__selling-plan")?.textContent.trim(),
      first.querySelector(".valor-cart-item__discount-title")?.textContent.trim(),
      !!first.querySelector(".valor-cart-item__vendor"), first.querySelector("a[target=_blank]").textContent.trim(),
      !!second.querySelector(".valor-cart-item__meta, s, [data-unit-price-wrapper]:not([hidden]), a:empty:not([tabindex='-1'])"),
      /Private|Blank|Empty/.test(list.innerText), first.querySelector(".valor-cart-item__meta-item")?.textContent.trim(),
    ];
  }));
  assert.deepEqual(result, [own, words].map((label, i) => [
    label, label + ": Linen shirt", label, i ? "updates[42:key1]" : "updates[]", i ? "" : "cart", "42:key1", "7",
    words, words, !i, "a.png", false, false, i ? words : "Color: Blue",
  ]));
  assert.equal(await page.locator("valor-cart-items [id]").evaluateAll((els) => new Set(els.map((el) => el.id)).size), 8);
  assert.equal(await page.locator("valor-cart-items [id]").count(), 8);
  assert.equal(await page.locator("valor-cart-items ici").count(), 0);
  assert.equal(await page.locator("valor-cart-items .valor-disclosures__text.valor-prose").count(), 4);
});

test("independent item dividers, logical alignments and no doubled last edge", async (t) => {
  const page = await open(t);
  for (const [k, alignment] of ["left", "center", "right"].entries()) {
    const values = [0, 1, 10];
    const opts = names.map((_, i) => ({
      item_line_width: values[(k + i) % 3], item_line_color: "#124678",
      item_heading_alignment: alignment, item_text_alignment: ["right", "left", "center"][k],
      item_price_alignment: ["center", "right", "left"][k],
    }));
    await display(page, 990, carts(opts), k === 1);
    for (const dir of ["ltr", "rtl"]) {
      const actual = await page.evaluate((dir) => {
        document.documentElement.dir = dir;
        return [...document.querySelectorAll("valor-cart-items")].map((list) => {
          const [a, b] = list.querySelector("ul").children;
          const style = getComputedStyle(a);
          const align = (selector) => {
            const value = getComputedStyle(a.querySelector(selector)).textAlign;
            if (value === "left") return dir === "rtl" ? "end" : "start";
            if (value === "right") return dir === "rtl" ? "start" : "end";
            return value;
          };
          const position = (selector) => {
            const controls = a.querySelector(selector);
            const parent = controls.getBoundingClientRect();
            const rects = [...controls.children].map((e) => e.getBoundingClientRect());
            const left = Math.min(...rects.map((r) => r.left)) - parent.left;
            const right = parent.right - Math.max(...rects.map((r) => r.right));
            if (Math.abs(left - right) < 1) return "center";
            return (left < right) === (dir === "ltr") ? "start" : "end";
          };
          return [style.borderBottomWidth, style.borderBottomColor, getComputedStyle(b).borderBottomWidth,
            align(".valor-cart-item__title"), align(".valor-cart-item__meta"), align(".valor-cart-item__price"),
            position(".valor-cart-item__controls"), position(".valor-cart-item__discount")];
        });
      }, dir);
      const logical = { left: "start", center: "center", right: "end" };
      assert.deepEqual(actual, opts.map((o) => [o.item_line_width + "px", "rgb(18, 70, 120)", "0px",
        logical[o.item_heading_alignment], logical[o.item_text_alignment], logical[o.item_price_alignment],
        logical[o.item_text_alignment], logical[o.item_text_alignment]]));
    }
  }
});

test("large and small rows fit the available column in both directions, including longer words and browser text", async (t) => {
  const page = await open(t);
  const failures = [];
  for (const [n, single] of [[108], [40], [8], ...Object.keys(rowRoles(names[0])).map((role) => [108, role])]) {
    const values = names.map((name) => {
      const fields = { show_vendor: true, remove_text: "Remove".repeat(12), disclosure_text_label: "W".repeat(12) };
      for (const role of Object.keys(rowRoles(name))) {
        if (!single || role === single) fields[role + "_px"] = fields[role + "_px_mobile"] = n;
      }
      return fields;
    });
    const long = item(1, "W".repeat(24));
    long.unit_price = long.final_line_price = 123456789;
    await display(page, 320, carts(values, [long]), n === 40);
    for (const width of single ? [320] : [320, 390, 750, 990, 1440]) {
      await page.setViewportSize({ width, height: 900 });
      for (const dir of ["ltr", "rtl"]) {
        const bad = await page.evaluate(({ dir, quantity }) => {
          document.documentElement.dir = dir;
          document.documentElement.style.fontSize = dir === "rtl" ? "20px" : "";
          const bad = [];
          for (const list of document.querySelectorAll("valor-cart-items")) {
            const row = list.querySelector("li");
            const box = row.getBoundingClientRect();
            const field = row.querySelector("input");
            if (parseFloat(getComputedStyle(field).fontSize) !== quantity * (dir === "rtl" ? 1.25 : 1)) bad.push("input");
            if (box.left < -1 || box.right > innerWidth + 1) bad.push("row");
            for (const el of row.querySelectorAll("*")) {
              if (!el.offsetWidth || el.closest(".visually-hidden")) continue;
              const r = el.getBoundingClientRect();
              if (r.left < box.left - 1 || r.right > box.right + 1 ||
                  (el !== field && el.clientWidth && el.scrollWidth > el.clientWidth + 1))
                bad.push([list.closest("[data-section-type]") ? "page" : "drawer", el.className, r.left, r.width, el.scrollWidth, el.clientWidth]);
            }
          }
          return bad.slice(0, 6);
        }, { dir, quantity: values[0].quantity_px ?? 14 });
        if (bad.length) failures.push({ dir, n, single, width, bad });
      }
    }
  }
  assert.deepEqual(failures, [], JSON.stringify(failures));
});

test("one quantity handler per surface, by key after a drawer redraw, and one Remove per click", async (t) => {
  const page = await open(t);
  await display(page, 990, carts());
  await page.evaluate(() => {
    window.fetch = async () => new Response('{"items":[],"discount_codes":[]}');
  });
  for (const name of ["cart-surface", "cart-page", "cart-drawer", "quantity-input"]) await page.addScriptTag({ content: read("assets/" + name + ".js") });
  const result = await page.evaluate((fresh) => {
    const page = document.querySelector("valor-cart-page"), drawer = document.querySelector("valor-cart-drawer");
    const commits = [];
    page.changeLine = (line, n) => commits.push(["page", line, n]);
    drawer.changeLine = (line, n, target) => commits.push(["drawer", line, n, target?.key || "", target?.sellingPlanId || ""]);
    const field = page.querySelector("[data-quantity-field]");
    page.querySelector("[data-quantity-minus]").click();
    const min = field.value;
    page.querySelector("[data-quantity-plus]").click();
    const change = (el, v, event) => {
      el.value = v;
      el.dispatchEvent(new Event(event, { bubbles: true }));
    };
    for (const value of ["1", "17", "0", ""]) change(field, value, "change");
    page.querySelector("[data-line-remove]").click();
    drawer.querySelector("[data-direction='-1']").click();
    drawer.querySelector("[data-direction='1']").click();
    const input = drawer.querySelector("[data-qty-input]");
    change(input, "17", "input");
    page.renderSection(fresh);
    page.querySelector("[data-quantity-plus]").click();
    drawer.renderFromSections({ "cart-drawer": fresh });
    const enter = (el) => el.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", cancelable: true }));
    enter(input);
    const next = drawer.querySelector("[data-qty-input]");
    for (const value of ["1", "", "0"]) {
      change(next, value, "input");
      enter(next);
    }
    const remove = drawer.querySelector("[data-line-remove]");
    remove.click();
    const price = page.querySelector(".valor-cart-item__price");
    return [min, commits, remove.textContent.trim(), getComputedStyle(remove).fontSize, getComputedStyle(price).fontSize];
  }, carts([{ line_price_px: 27 }, { remove_text: words, remove_px: 25 }]));
  assert.deepEqual(result, ["6", [
    ...[8, 6, 11, 0, 0, 0].map((n) => ["page", 1, n]),
    ...[0, 8].map((n) => ["drawer", 1, n, "", ""]),
    ["page", 1, 8],
    ...[10, 6, 0, 0].map((n) => ["drawer", 1, n, "42:key1", "7"]),
    ["drawer", 1, 0, "", ""],
  ], words, "25px", "27px"]);
});

test("row spacing, page error ratios and drawer-only styles survive the other surface being absent", async (t) => {
  const page = await open(t);
  const items = [item(1), item(2)];
  const values = [{ quantity_px: 42, quantity_px_mobile: 8 }, { item_line_width: 0 }];
  const html = carts(values, items);
  for (const width of [390, 1440]) {
    await display(page, width, html);
    const result = await page.evaluate(() => {
      const notices = [...document.querySelectorAll("[data-cart-notice],[data-line-error]")];
      for (const el of notices) {
        el.dataset.hasError = "true";
        el.querySelector("small").textContent = "Unavailable";
      }
      const sizes = notices.map((el) => getComputedStyle(el.querySelector("small")).fontSize);
      const positions = [...document.querySelectorAll("valor-cart-items")].map((list) => {
        const [a, b] = list.querySelector("ul").children;
        const edge = a.getBoundingClientRect();
        const style = getComputedStyle(a);
        return [b.getBoundingClientRect().top - edge.bottom, style.paddingBottom, style.borderBottomWidth,
          getComputedStyle(b).paddingBottom];
      });
      return [sizes, positions];
    });
    assert.deepEqual(result, [[...Array(3).fill(width < 750 ? "8px" : "39px"), ...Array(3).fill("13px")],
      [[24, "24px", "1px", "0px"], [20, "20px", "0px", "0px"]]]);
    const standalone = html.slice(html.indexOf('<div id="shopify-section-cart-drawer"'));
    await screen(page, width, standalone, css.slice(0, 3).join("\n"));
    await page.locator("valor-cart-drawer").evaluate((el) => { el.hidden = false; el.setAttribute("data-open", ""); });
    assert.equal(await page.locator(".valor-cart-item__price").first().evaluate((el) => getComputedStyle(el).fontSize), "15px");
  }
});
