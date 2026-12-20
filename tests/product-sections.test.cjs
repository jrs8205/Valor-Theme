const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const os = require("node:os");
const { read } = require("./footer-fixture.cjs");
const { sectionPages, schemaLabel } = require("./section-render.cjs");
const { roles, key } = require("./product-sizes.cjs");
const { main, featured, names, schemas, all, longTitle, sample, section, pageHtml } = require("./product-fixture.cjs");

const open = sectionPages(5000, false);
const snapshot = process.env.VALOR_PRODUCT_SNAPSHOT;
test("product template, Featured preset and all blocks beside each gallery", async (t) => {
  const page = await open(t);
  const rows = {};
  const issues = [];
  for (const name of names) {
    for (const initial of [true, false]) {
      const body = [];
      for (const side of ["left", "right"]) {
        for (const size of ["large", "medium", "small"]) {
          for (const title of ["Wool coat", longTitle]) {
            for (const index of [0, 1]) {
              const id = [name, initial ? "preset" : "all", side, size, title === longTitle ? "long" : "short", index].join("-");
              const local = { media_width: size, media_position: side };
              body.push(section(name, { id, product: sample(index, title), local, initial }));
            }
          }
        }
      }
      await page.setContent(pageHtml(body.join("")));
      for (const width of [390, 750, 800, 990, 1280, 1440]) {
        await page.setViewportSize({ width, height: 900 });
        const result = await page.evaluate(() => {
          const rows = {};
          const bad = [];
          for (const root of document.querySelectorAll(".shopify-section")) {
            const id = root.id.replace("shopify-section-", "");
            const info = root.querySelector("product-info");
            const top = root.getBoundingClientRect().top;
            const boxes = {};
            const measure = (key, el) => {
              if (!el || !el.getClientRects().length) return;
              const r = el.getBoundingClientRect();
              const style = getComputedStyle(el);
              boxes[key] = [r.left, r.top - top, r.width, r.height, parseFloat(style.fontSize), style.lineHeight, style.color];
            };
            measure("section", root);
            measure("info", info);
            measure("media", root.querySelector(".valor-mp__media,.valor-fp__media"));
            for (const el of info.querySelectorAll("[data-test]")) measure(el.dataset.test, el);
            for (const role of ["price-current", "price-compare", "price-badge", "tax", "unit-price", "option-pill",
              "quantity-wrapper", "add", "share-btn", "rating-text", "rating-stars", "inventory", "description-link"]) {
              measure(role, info.querySelector('[class~="valor-mp__' + role + '"],[class~="valor-fp__' + role + '"]'));
            }
            measure("compare-label", info.querySelector("#ProductPrice-" + id + " > :nth-child(2)"));
            if (info.scrollWidth > info.clientWidth + 1) bad.push([id, info.scrollWidth, info.clientWidth]);
            rows[id] = boxes;
          }
          return { rows, bad };
        });
        assert.equal(Object.keys(result.rows).length, 24);
        rows[width] = { ...rows[width], ...result.rows };
        if (result.bad.length) issues.push([width, result.bad[0]]);
      }
    }
  }
  if (snapshot) {
    const file = "valor-products-" + process.env.VALOR_BROWSER + "-" + path.basename(snapshot) + ".json";
    fs.writeFileSync(path.join(os.tmpdir(), file), JSON.stringify(rows));
  }
  assert.deepEqual(issues, []);
  for (const [width, cases] of Object.entries(rows)) {
    for (const [key, boxes] of Object.entries(cases)) {
      const isMain = key.startsWith(main);
      if (+width >= 750) {
        const { options } = schemas[isMain ? main : featured].settings.find((s) => s.id === "media_width");
        const choice = options.find((o) => key.includes("-" + o.value + "-"));
        const label = schemaLabel(choice.label);
        const ratio = label.match(/\((\d+)(?:%|\/(\d+))\)/);
        assert.ok(ratio, label);
        const share = boxes.media[2] / (boxes.media[2] + boxes.info[2]);
        assert.ok(Math.abs(share - ratio[1] / (ratio[2] || 100)) < 0.001, key + " " + label + " drew " + share);
      }
      assert.equal(boxes.title[4], +width < 750 ? 25 : 32, key);
      assert.equal(boxes["price-current"][4], isMain ? 24 : 18);
      assert.equal(!!boxes["price-compare"], key.endsWith("-0"));
      if (key.endsWith("-0")) assert.equal(boxes["compare-label"][4], isMain ? 14 : 16);
    }
  }
});

const fieldsFor = (desktop, mobile, step = 0) => {
  const values = {};
  roles.forEach(([type, role], i) => {
    const field = values[type] ||= {};
    field[key(role)] = desktop + i * step;
    field[key(role) + "_mobile"] = mobile + i * step;
  });
  return values;
};

test("both sections keep their block types and saved controls and share the new settings", () => {
  const normalized = [];
  for (const name of names) {
    const schema = schemas[name];
    const byId = Object.fromEntries(schema.blocks.map((b) => [b.type, b.settings || []]));
    assert.deepEqual(Object.keys(byId).sort(), ["@app", ...all[name].split(" ")].sort());
    assert.ok(read("sections/" + name + ".liquid").includes("render 'product-block'"));
    const alignment = schema.settings.find((s) => s.id === "info_alignment");
    assert.equal(alignment.default, "left");
    assert.deepEqual(alignment.options.map((o) => o.value), ["left", "center", "right"]);
    const picker = name === main ? byId.variant_picker : schema.settings;
    for (const id of [name === main ? "picker_style" : "variant_style", "swatch_size", "swatch_shape", "size_option_style"])
      assert.ok(picker.some((s) => s.id === id), id);
    if (name === main) assert.ok(byId.quantity_selector.some((s) => s.id === "quantity_style"));
    for (const [type, role, , d, f = d, m] of roles) {
      if (!byId[type]) continue;
      for (const suffix of ["", "_mobile"]) {
        const id = key(role) + suffix;
        const field = byId[type].find((s) => s.id === id);
        assert.ok(field, name + "." + type + "." + id);
        const value = suffix && m ? m : name === main ? d : f;
        assert.deepEqual([field.type, field.min, field.max, field.step, field.unit, field.default], ["range", 8, 108, 1, "px", value]);
        assert.ok(schemaLabel(field.label).endsWith(suffix ? "(mobile)" : "(desktop)"));
        if (role === "compare_label") assert.match(field.visible_if, /settings.compare_at_price_label != blank/);
      }
    }
    const shared = schema.blocks.filter((b) => !["custom_text","complementary","disclosures","product_safety","legal_guarantee"].includes(b.type));
    normalized.push(shared.map((b) => {
      const type = b.type.replace("quantity_selector", "quantity");
      if (["variant_picker","quantity"].includes(type)) return type;
      const fields = (b.settings || []).filter((s) => !["truncate","truncate_words","show_view_more_link","view_more_text","view_more_px","view_more_px_mobile","show_view_more_arrow"].includes(s.id));
      return { ...b, settings: fields.map((s) => s.type === "range" ? { ...s, default: 0 } : s) };
    }));
  }
  assert.deepEqual(normalized[0], normalized[1]);
});

test("matching product controls use the same editor keys for the same English", () => {
  const controls = (name) => {
    const schema = schemas[name];
    const fields = new Map();
    const add = (items) => {
      for (const field of items) {
        if (field.id) fields.set(field.id === "variant_style" ? "picker_style" : field.id, field);
      }
    };
    add(schema.settings);
    const notes = (settings) => settings.filter((f) => !f.id).map((f) => [f.type, f.content]);
    const sections = notes(schema.settings).filter(([, key]) => ![
      "t:labels.sticky_bar_text_sizes", "t:labels.sticky_bar_top_line", "t:sections.main_product.media", "t:labels.variant_picker",
    ].includes(key));
    const blocks = schema.blocks.filter((b) => ["variant_picker", "quantity", "quantity_selector"].includes(b.type));
    for (const block of blocks) add(block.settings);
    return { fields, sections, blocks: blocks.map((b) => [b.name, notes(b.settings)]) };
  };
  const left = controls(main);
  const right = controls(featured);
  assert.equal(left.sections.length, 5);
  assert.deepEqual(left.sections, right.sections);
  for (const id of ["image_size_mobile", "enable_lightbox", "show_arrows", "picker_style", "size_option_style", "swatch_shape"]) {
    const help = left.fields.get(id).info;
    assert.ok(help, id);
    assert.equal(help, right.fields.get(id).info, id);
  }
  assert.equal(left.blocks.length, 2);
  assert.deepEqual(left.blocks, right.blocks);
  const shared = [...left.fields.keys()].filter((id) => right.fields.has(id));
  assert.equal(shared.length, 44);
  const check = (id, a, b) => {
    if (a && b && schemaLabel(a) === schemaLabel(b)) assert.equal(a, b, id);
  };
  for (const id of shared) {
    const field = left.fields.get(id);
    const match = right.fields.get(id);
    for (const key of ["label", "info"]) check(id + "." + key, field[key], match[key]);
    for (const option of field.options || []) {
      const peer = match.options.find((item) => item.value === option.value);
      assert.ok(peer, id + "." + option.value);
      check(id + "." + option.value, option.label, peer.label);
    }
  }
});

test("each product block owns its two sizes, independent of other instances and the root size", async (t) => {
  const page = await open(t);
  const fields = fieldsFor(33, 12, 1);
  const body = names.flatMap((name) => [false, true].map((custom) =>
    section(name, { id: name + custom, fields: custom ? fields : {} }))).join("");
  for (const reverse of [false, true]) {
    await page.setContent(pageHtml(body, reverse));
    await page.evaluate(() => document.querySelectorAll("[data-share-message]").forEach((el) => {
      el.hidden = false;
      el.textContent = "Copied";
    }));
    // A copy without inline values exercises every rem fallback in the asset.
    await page.evaluate(() => document.querySelectorAll("product-info").forEach((el, i) => {
      if (!(i % 2)) el.querySelectorAll('[style*="--valor-product-"]').forEach((node) => node.removeAttribute("style"));
    }));
    for (const width of [390, 749, 750, 1280]) {
      await page.setViewportSize({ width, height: 900 });
      if (width === 1280) await page.evaluate(() => { document.documentElement.style.fontSize = "20px"; });
      const scale = width === 1280 ? 1.25 : 1;
      const actual = await page.locator("product-info").evaluateAll((nodes, roles) => nodes.map((node) =>
        roles.map(([, , selector]) => {
          const el = node.querySelector(selector);
          return el?.getClientRects().length ? parseFloat(getComputedStyle(el).fontSize) : null;
        })), roles);
      for (const [i, sizes] of actual.entries()) {
        const expected = roles.map(([type, , , d, f = d, m], j) => {
          if (type === "custom_text" && i < 2) return null;
          const base = width < 750 && m ? m : i < 2 ? d : f;
          return scale * (i % 2 ? (width < 750 ? 12 : 33) + j : base);
        });
        assert.deepEqual(sizes, expected, [i, width, reverse].join(" "));
      }
    }
  }
});

test("logical alignment moves text, prices, controls and rating together in both directions", async (t) => {
  const page = await open(t);
  for (const align of ["left", "center", "right"]) {
    const local = { info_alignment: align };
    await page.setContent(pageHtml(names.map((name) => section(name, { local })).join("")));
    await page.locator("valor-pickup-availability").evaluateAll((nodes) => nodes.forEach((node) => {
      node.append(node.querySelector("template").content.cloneNode(true));
    }));
    for (const dir of ["ltr", "rtl"]) {
      await page.evaluate((dir) => { document.documentElement.dir = dir; }, dir);
      for (const width of [390, 1280]) {
        await page.setViewportSize({ width, height: 900 });
        const errors = await page.evaluate((align) => {
          const errors = [];
          const text = { left: "start", center: "center", right: "end" }[align];
          const side = text === "center" ? 0.5 : (text === "start") === (document.dir === "ltr") ? 0 : 1;
          const edge = (r) => r.left + side * r.width;
          for (const info of document.querySelectorAll("product-info")) {
            for (const el of info.querySelectorAll("h1,h2,[data-test=vendor],[data-test=sku],[data-test=text],.valor-mp__tax,.valor-mp__unit-price"))
              if (!el.closest("dialog, [role=dialog]") && getComputedStyle(el).textAlign !== text) errors.push(el.className);
            const preview = info.querySelector(".valor-pickup__preview");
            if (getComputedStyle(preview).justifyContent !== text) errors.push(preview.className);
            for (const heading of info.querySelectorAll(".valor-mp__collapsible-heading")) {
              const summary = heading.closest("summary");
              if (text === "center" && Math.abs(edge(heading.getBoundingClientRect()) - edge(summary.getBoundingClientRect())) > 1)
                errors.push(heading.className);
            }
            // A wrapped badge belongs to the next line. Check each line separately.
            const rows = [];
            for (const el of info.querySelector(".valor-mp__price").children) {
              const r = el.getBoundingClientRect();
              let row = rows.at(-1);
              if (!row || row.bottom <= r.top) {
                row = { left: r.left, right: r.right, bottom: r.bottom };
                rows.push(row);
              }
              row.left = Math.min(row.left, r.left);
              row.right = Math.max(row.right, r.right);
            }
            for (const row of rows) {
              if (Math.abs(edge({ ...row, width: row.right - row.left }) - edge(info.getBoundingClientRect())) > 1)
                errors.push(["price", row]);
            }
            for (const selectors of [
              [".valor-mp__option-pill"],
              [".valor-mp__quantity-wrapper"], [".valor-mp__rating-stars", ".valor-mp__rating-text"],
              [".valor-mp__inventory"], [".valor-mp__popup-trigger"], [".valor-mp__share-icon", "[data-share-button] > span:last-child"],
            ]) {
              const nodes = [...info.querySelectorAll(selectors.join(","))];
              const first = nodes[0].getBoundingClientRect();
              const last = nodes.at(-1).getBoundingClientRect();
              const group = { left: Math.min(first.left, last.left), width: Math.max(first.right, last.right) - Math.min(first.left, last.left) };
              if (Math.abs(edge(group) - edge(info.getBoundingClientRect())) > 1) errors.push(selectors[0]);
            }
          }
          return errors;
        }, align);
        assert.deepEqual(errors, [], [width, dir, align].join(" "));
      }
    }
  }
});

test("large and small type wraps in narrow columns without losing a role or widening the page", async (t) => {
  const page = await open(t);
  for (const n of [8, 40, 108]) {
    const fields = fieldsFor(n, n);
    fields.text.text = "ExtraLongUnbrokenTextWithoutSpaces";
    fields.share.share_label = "Share these winter coats";
    const local = { media_width: "large", info_alignment: "center" };
    await page.setContent(pageHtml(names.map((name) => section(name, {
      fields, local, product: sample(0, "ExtraLongUnbrokenTitleWithoutSpaces"),
    })).join("")));
    for (const dir of ["ltr", "rtl"]) {
      await page.evaluate((dir) => { document.documentElement.dir = dir; }, dir);
      for (const width of [320, 390, 750, 800, 990, 1280]) {
        await page.setViewportSize({ width, height: 900 });
        const errors = await page.evaluate(() => {
          const bad = [];
          for (const el of document.querySelectorAll("product-info,[data-test],.valor-mp__rating-stars,[data-share-button],.valor-mp__price-badge")) {
            if (el.scrollWidth > el.clientWidth + 1) bad.push([el.className, el.scrollWidth, el.clientWidth]);
          }
          return bad;
        });
        assert.deepEqual(errors, [], [n, width, dir].join(" "));
      }
    }
  }
});

test("the empty Featured product takes its example sizes from the blocks and works without them", async (t) => {
  const page = await open(t);
  for (const types of [["price", "description", "title"], []]) {
    const fields = fieldsFor(36, 20, 1);
    fields.description = { description_px: 26, description_px_mobile: 19 };
    const local = { info_alignment: "right" };
    await page.setContent(pageHtml(section(featured, { product: null, types, fields, local })));
    assert.equal(await page.locator(".valor-fp__content :is(a,form,button)").count(), 0);
    for (const width of [390, 800]) {
      await page.setViewportSize({ width, height: 900 });
      const sizes = await page.locator(".valor-fp__content :is(h2,.valor-mp__price-current,p)").evaluateAll((nodes) =>
        nodes.map((el) => parseFloat(getComputedStyle(el).fontSize)));
      const base = width < 750 ? 20 : 36;
      assert.deepEqual(sizes, types.length ? [base + 8, base + 1, width < 750 ? 19 : 26] : [width < 750 ? 25 : 32, 18, 16]);
    }
  }
});

for (const name of names) {
  test(name + " replaces only the selected variant's fragments, keeping sizes and open rows", async (t) => {
    const page = await open(t);
    const fields = fieldsFor(28, 12, 1);
    fields.product_safety = { show_identifiers: true, open_by_default: false };
    const types = ["title", "price", "sku", "inventory", "variant_picker", "payment_terms", "buy_buttons", "share"];
    if (name === main) types.push("product_safety");
    const html = [0, 1, 2].map((i) => {
      const product = sample(i);
      product.vendor = "";
      return section(name, { product, types, fields, local: { enable_sticky_add_to_cart: true } });
    });
    const readState = () => page.evaluate(() => {
      const info = document.querySelector("product-info");
      const state = {};
      for (const key of ["ProductPrice", "ProductSku", "ProductUnitPrice", "ProductInventory", "ProductSafetyIds", "StickyPrice"]) {
        const node = document.getElementById(key + "-" + info.dataset.sectionId);
        if (!node) continue;
        // A hidden descendant may keep its previous computed font until layout.
        // Check the stable root and its settings now, then its children on reveal.
        const children = node.hidden ? [] : [...node.querySelectorAll("*")];
        state[key] = [node.hidden, node.getAttribute("style"), node.textContent.trim(), ...[node, ...children].map((el) => {
          const s = getComputedStyle(el);
          return [el.className, s.fontSize, s.color];
        })];
      }
      state.safety = document.querySelector(".valor-product-safety")?.hidden;
      state.ids = [...info.querySelectorAll("[data-variant-id-input],[data-payment-terms-variant-id-input]")].map((el) => el.value);
      return state;
    });
    const expected = [];
    for (const width of [390, 1280]) {
      await page.setViewportSize({ width, height: 900 });
      const states = [];
      for (const content of html) {
        await page.setContent(pageHtml(content));
        states.push(await readState());
      }
      for (const key of ["ProductSku", "ProductInventory", "ProductUnitPrice"]) {
        assert.equal(states[0][key][0], false, key);
        assert.equal(states[1][key][0], true, key);
      }
      assert.equal(states[2].ProductUnitPrice[0], true);
      assert.match(states[2].ProductSku[2], /Coat-L/);
      if (name === main) assert.deepEqual(states.map((x) => x.safety), [false, true, false]);
      expected.push(states);
    }

    await page.setContent(pageHtml(html[0]));
    await page.evaluate((html) => {
      const safety = document.querySelector(".valor-product-safety");
      if (safety) safety.open = true;
      window.fetch = async (url) => {
        const params = new URL(url, "https://example.test/").searchParams;
        if (params.get("section_id") !== document.querySelector("product-info").dataset.sectionId) throw Error(url);
        const content = html[Number(params.get("variant")) - 101];
        // An older request may finish even after its controller was aborted.
        if (window.hold) {
          window.hold = false;
          return { text: () => new Promise((resolve) => { window.release = () => resolve(content); }) };
        }
        return { text: () => content };
      };
    }, html);
    await page.addScriptTag({ content: read("assets/product-info.js") });
    await page.waitForFunction(() => document.querySelector("product-info")._initialized);
    const choose = (i) => page.locator("input[data-option-position] + label").nth(i).click();
    const check = async (i) => {
      await page.waitForFunction((id) => {
        const info = document.querySelector("product-info");
        return info.currentVariant?.id === id && !info._fetchAbort;
      }, 101 + i);
      for (const [j, width] of [390, 1280].entries()) {
        await page.setViewportSize({ width, height: 900 });
        assert.deepEqual(await readState(), expected[j][i], [width, i].join(" "));
      }
      if (name === main) assert.equal(await page.locator(".valor-product-safety").evaluate((el) => el.open), true);
    };
    await check(0);
    for (const i of [1, 2, 1, 0]) {
      await choose(i);
      await check(i);
    }
    await page.evaluate(() => { window.hold = true; });
    await choose(2);
    await page.waitForFunction(() => window.release);
    await choose(1);
    await check(1);
    await page.evaluate(() => {
      window.release();
      return new Promise(requestAnimationFrame);
    });
    await check(1);
  });
}

test("the saved picker sources, inline guide and form association survive both layouts", async (t) => {
  const page = await open(t);
  for (const name of names) {
    for (const style of ["minimal", "boxed", "default"]) {
      const fields = {
        popup: { display_style: "inline_size" },
        custom_liquid: { custom_liquid: '<form action="/contact"><input name="name"></form>' },
        payment_terms: { payment_terms_px: 25 },
      };
      const local = {};
      if (name === main) fields.variant_picker = { size_option_style: style, picker_style: "dropdown" };
      else Object.assign(local, { size_option_style: style, variant_style: "dropdown" });
      const types = ["popup", "variant_picker", "popup", "custom_liquid", "buy_buttons", "payment_terms"];
      await page.setContent(pageHtml(section(name, { fields, local, types })));
      const inline = style !== "default";
      assert.equal(await page.locator(".valor-mp__popup-trigger").count(), 2);
      assert.equal(await page.locator(".valor-mp__option-size-guide .valor-mp__popup-trigger").count(), inline ? 1 : 0);
      assert.equal(await page.locator("select[data-option-position]").count(), inline ? 0 : 1);
      const option = page.locator("[data-option-position]").first();
      assert.equal(await option.evaluate((el) => el.form?.getAttribute("id") || ""), name === main ? "" : "fp-form-" + name, style);
      const terms = page.locator(".valor-product-payment-terms form");
      assert.equal(await terms.count(), 1);
      const prefix = name === main ? "" : "fp-";
      assert.equal(await terms.getAttribute("id"), prefix + "payment-terms-" + name + "-b5");
      assert.equal(await page.locator(".valor-product-payment-terms").evaluate((el) => getComputedStyle(el).fontSize), "25px");
    }
  }
});

test("vendor, SKU, merchant share text and translated fallback render as text once", async (t) => {
  const page = await open(t);
  const product = sample();
  product.vendor = "Coats & <wool>";
  product.variants[0].sku = "S<&>";
  const fields = { vendor: { show_as_link: true }, share: { share_label: "John's &amp; <coats>" } };
  const types = ["vendor", "title", "sku", "share"];
  const extra = { translations: { "product.share": "Jaa & lue" } };
  await page.setContent(pageHtml(names.map((name) => section(name, { fields, product, types })).join("") +
    section(featured, { types: ["share"], id: "fallback", fields: { share: { share_label: " " } }, extra }) +
    section(main, { types: ["share"], id: "sample", fields: { share: { share_label: "Share" } }, extra })));
  assert.equal(await page.locator("product-info h1").count(), 1);
  assert.equal(await page.locator("product-info h2 a").count(), 1);
  assert.deepEqual(await page.locator("[data-test=vendor] a").allTextContents(), [product.vendor, product.vendor]);
  for (const sku of await page.locator("[data-test=sku]").allTextContents()) assert.match(sku, /S<&>/);
  assert.deepEqual(await page.locator("[data-share-button] > span:last-child").allTextContents(), ["John's & <coats>", "John's & <coats>", "Jaa & lue", "Jaa & lue"]);
});

test("feedback, threshold, numeric rating and author styles use the real blocks", async (t) => {
  const page = await open(t);
  const fields = {
    inventory: { inventory_threshold: 4, show_inventory_quantity: false, inventory_px: 23 },
    custom_liquid: { custom_liquid_px: 30, custom_liquid: 'Copy <em style="font-size:17px">Style</em>' },
    rating: { rating_px: 26 },
    share: { share_message_px: 27 },
  };
  const types = ["inventory", "custom_liquid", "rating", "share"];
  const product = sample();
  delete product.metafields.reviews.rating_count;
  const body = names.map((name, i) => {
    fields.inventory.inventory_threshold = 4 - i;
    return section(name, { product, types, fields });
  }).join("");
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.setContent(pageHtml(body));
  assert.deepEqual(await page.locator(".valor-mp__inventory").allInnerTexts(), ["Low stock", "In stock"]);
  assert.deepEqual(await page.locator(".valor-mp__rating-text").allInnerTexts(), ["4.5", "4.5"]);
  const fonts = await page.locator("product-info").evaluateAll((nodes) => nodes.map((info) =>
    [".valor-mp__inventory", ".valor-mp__custom-liquid", ".valor-mp__custom-liquid em", ".valor-mp__rating-stars",
      ".valor-mp__rating-stars-filled"].map((selector) => getComputedStyle(info.querySelector(selector)).fontSize)));
  for (const sizes of fonts) assert.deepEqual(sizes, ["23px", "30px", "17px", "32px", "32px"]);
  await page.evaluate(() => {
    Object.defineProperty(navigator, "share", { value: undefined });
    Object.defineProperty(navigator, "clipboard", { value: { writeText: async () => {} } });
  });
  await page.addScriptTag({ content: read("assets/product-info.js") });
  await page.waitForFunction(() => [...document.querySelectorAll("product-info")].every((el) => el._initialized));
  await page.locator("[data-share-button]").evaluateAll((buttons) => buttons.forEach((b) => b.click()));
  await page.waitForFunction(() => document.querySelectorAll("[data-share-message]:not([hidden])").length === 2);
  assert.deepEqual(await page.locator("[data-share-message]").evaluateAll((messages) =>
    messages.map((el) => [el.textContent, getComputedStyle(el).fontSize])), [["Link copied", "27px"], ["Link copied", "27px"]]);
  await page.waitForFunction(() => document.querySelectorAll("[data-share-message][hidden]").length === 2);
});

test("the editor shows share feedback even without clipboard access, outside the live region", async (t) => {
  const page = await open(t);
  const fields = { share: { share_label: "", share_message_px: 24, share_message_px_mobile: 19 } };
  const msg = "It's copied & <ready>";
  const label = "Share Jane's <coat> & scarf";
  const extra = { request: { design_mode: true }, translations: { "product.share_link_copied": msg, "product.share": label } };
  await page.setContent(pageHtml(names.map((name) => section(name, { types: ["share"], fields, extra })).join("")));
  assert.deepEqual(await page.locator("[data-share-button] > span:last-child").allTextContents(), [label, label]);
  assert.equal(await page.locator("[data-share-message][role=status][hidden]").count(), 2);
  for (const width of [390, 750]) {
    await page.setViewportSize({ width, height: 900 });
    const font = width < 750 ? "19px" : "24px";
    const visible = await page.locator(".valor-mp__share-message:visible").evaluateAll((els) =>
      els.map((el) => [el.textContent, getComputedStyle(el).fontSize]));
    assert.deepEqual(visible, [[msg, font], [msg, font]]);
  }
  await page.locator("[data-share-message]").evaluateAll((els) => els.forEach((el) => {
    el.hidden = false;
    el.textContent = "Copied";
  }));
  assert.deepEqual(await page.locator(".valor-mp__share-message:visible").allTextContents(), ["Copied", "Copied"]);
});
