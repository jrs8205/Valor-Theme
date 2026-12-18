const { test } = require("node:test");
const assert = require("node:assert/strict");
const { render, sectionPages } = require("./section-render.cjs");
const { read } = require("./footer-fixture.cjs");
const { main, featured, names, sample, schemas, section, pageHtml } = require("./product-fixture.cjs");
const { rowRoles } = require("./product-sizes.cjs");
const open = sectionPages(5000, false);
const widths = [390, 750, 800, 990, 1280, 1440];
const paragraph = "<p>Fine wool with a soft lining.</p>";
const levels = [1, 2, 3, 4, 5, 6];
const headings = levels.map((n) => "<h" + n + ">Fit</h" + n + ">").join("");
const cells = "<table><tbody><tr><td>12</td><td>15</td></tr></tbody></table>";
const rich = headings + paragraph + cells;
const wording = "L'été & l'hiver \"bleu\" <ici>";
const types = ["description", "collapsible_tab", "disclosures", "product_safety", "legal_guarantee"];

function warnings() {
  const product = sample();
  product.metafields.shopify.disclosure.value = ["Care", "Heat", "Cart only"].map((value, i) => ({
    title: { value }, content: "<div><h2>Safety</h2>" + paragraph + "</div>",
    display_preferences: { value: { surfaces: i === 2 ? ["cart"] : ["product_page"] } },
  }));
  return product;
}

function example(name, id, { copy = paragraph, fold = false, fields = {}, local = {}, longName } = {}) {
  const product = warnings();
  if (longName) {
    product.metafields.shopify.disclosure.value[0].title.value = longName;
    product.selected_or_first_available_variant.sku = longName;
  }
  product.description = copy;
  const settings = {
    description: { display_style: fold ? "collapsible" : "text", truncate: false },
    collapsible_tab: { content: copy },
    disclosures: { heading: "Warnings" },
    product_safety: { manufacturer: copy, responsible_person: copy, warnings: copy },
    legal_guarantee: { garan_label: { src: "/label.png" }, garan_description: "Guarantee" },
  };
  for (const [type, values] of Object.entries(fields)) Object.assign(settings[type], values);
  return section(name, { id, product, types: name === main ? types : types.slice(0, 2),
    fields: settings, local: { media_width: "large", ...local } });
}

async function show(page, html, reverse = false) {
  await page.setContent(pageHtml(html, reverse));
  await page.evaluate(() => document.querySelectorAll("details").forEach((el) => { el.open = true; }));
}

test("defaults in both sections, text and open rows, with all three gallery widths", async (t) => {
  const page = await open(t);
  const rows = {};
  const failures = [];
  for (const name of names) {
    const html = ["large", "medium", "small"].flatMap((media_width) => [false, true].flatMap((fold) =>
      [false, true].map((formatted) => example(name, [name, media_width, fold, formatted].join("-"), {
        local: { media_width }, fold, copy: formatted ? rich : paragraph,
      })))).join("");
    await show(page, html);
    for (const width of widths) {
      await page.setViewportSize({ width, height: 900 });
      const result = await page.evaluate((roles) => {
        const cases = {};
        const bad = [];
        for (const root of document.querySelectorAll("product-info")) {
          const id = root.dataset.sectionId;
          const origin = root.getBoundingClientRect();
          const boxes = cases[id] = {};
          const measure = (key, el) => {
            const r = el.getBoundingClientRect(), s = getComputedStyle(el);
            boxes[key] = [r.left - origin.left, r.top - origin.top, r.width, r.height, parseFloat(s.fontSize), s.lineHeight, s.color];
          };
          measure("column", root);
          for (const el of root.querySelectorAll("[data-test]")) measure(el.dataset.test, el);
          for (const [type, role, selector, size] of roles) {
            const el = root.querySelector(selector);
            if (!el) continue;
            const key = type + "." + role;
            measure(key, el);
            if (boxes[key][4] !== size) bad.push([id, key, boxes[key][4]]);
            for (const node of el.querySelectorAll("p,h1,h2,h3,h4,h5,h6,td:first-child")) measure(key + "." + node.tagName, node);
          }
          for (const cls of ["valor-mp__garan-text", "valor-disclosures__panel", "valor-disclosures__list"]) {
            const node = root.querySelector("." + cls);
            if (node) measure(cls, node);
          }
        }
        return { cases, bad };
      }, rowRoles);
      Object.assign(rows[width] ||= {}, result.cases);
      failures.push(...result.bad);
    }
  }
  const label = process.env.VALOR_ROWS_SNAPSHOT;
  if (label) {
    const file = "valor-rows-" + process.env.VALOR_BROWSER + "-" + require("node:path").basename(label) + ".json";
    require("node:fs").writeFileSync(require("node:path").join(require("node:os").tmpdir(), file), JSON.stringify(rows));
  }
  assert.deepEqual(failures.slice(0, 2), []);
});

function sizes(n, m = n, step = 0) {
  const fields = {};
  rowRoles.forEach(([type, role], i) => {
    const field = fields[type] ||= {};
    field[role + "_px"] = n + step * i;
    field[role + "_px_mobile"] = m + step * i;
  });
  return fields;
}

test("each role scales on its own, including prose, tables and uniform warnings, without reaching the label or the cart", async (t) => {
  const page = await open(t);
  const cart = render("snippets/product-disclosures.liquid", { product: warnings(), surface: "cart" });
  const html = names.flatMap((name) => [false, true].map((custom) => example(name, name + custom, {
    copy: rich, fold: true, fields: custom ? sizes(23, 9, 1) : {},
  }))).join("") + cart;
  for (const reverse of [false, true]) {
    await show(page, html, reverse);
    await page.evaluate(() => {
      for (const root of document.querySelectorAll("product-info")) {
        if (root.dataset.sectionId.endsWith("false")) root.querySelectorAll("[style]").forEach((el) => el.removeAttribute("style"));
      }
    });
    for (const width of [390, 749, 750, 800, 1280]) {
      await page.setViewportSize({ width, height: 800 });
      const bad = await page.evaluate((roles) => {
        const errors = [];
        const check = (node, px, key) => {
          const actual = node && parseFloat(getComputedStyle(node).fontSize);
          if (!node || !node.getClientRects().length || Math.abs(actual - px) > 0.02) errors.push([key, actual, px]);
        };
        for (const root of document.querySelectorAll("product-info")) {
          const id = root.dataset.sectionId, main = id.startsWith("main");
          roles.forEach(([type, role, selector, d], i) => {
            if (main ? role === "view_more" : !["description", "collapsible_tab"].includes(type)) return;
            const key = id + "." + type + "." + role;
            const node = root.querySelector(selector);
            const px = id.endsWith("true") ? (innerWidth < 750 ? 9 : 23) + i : d;
            check(node, px, key);
            if (node?.querySelector("h1")) {
              const levels = innerWidth < 750 ? [28, 24, 20, 18, 16, 15] : [36, 30, 24, 18, 16, 15];
              levels.forEach((v, j) => check(node.querySelector("h" + (j + 1)), px * v / d, key + j));
              check(node.querySelector("td"), px, key + " table");
            }
            if (type === "disclosures" && role === "content") check(root.querySelector(".valor-disclosures__text h2"), px, key);
            if (role === "identifiers") check(root.querySelector(".valor-product-safety__id dt"), px, key);
          });
          if (main) {
            const dot = root.querySelectorAll(".valor-disclosures__summary-title")[1];
            const summary = root.querySelector(".valor-disclosures__summary-label");
            if (getComputedStyle(dot, "::before").fontSize !== getComputedStyle(summary).fontSize) errors.push("dot");
            check(root.querySelector(".valor-mp__garan-text"), 13, id);
            check(root.querySelector(".valor-mp__garan-text a"), 13, id);
            if (root.innerText.includes("Cart only")) errors.push(id);
          }
        }
        const cart = document.querySelector(".valor-disclosures--cart");
        if (!cart.innerText.includes("Cart only") || cart.innerText.includes("Heat")) errors.push("surface");
        check(cart.querySelector(".valor-disclosures__text p"), 13, "cart");
        return errors;
      }, rowRoles);
      assert.deepEqual(bad.slice(0, 5), [], String(width));
    }
  }
});

test("each visible run ends once, also across a safety shell on a variant change", async (t) => {
  const page = await open(t);
  const versions = [0, 1].map((i) => {
    const product = sample(i);
    product.vendor = "";
    return section(main, { product,
      types: ["variant_picker", "collapsible_tab", "product_safety", "description", "text", "collapsible_tab", "complementary", "disclosures"],
      local: { row_line_width: 5, row_line_color: "#135790" },
      fields: { description: { display_style: "collapsible" }, text: { text: "Gap" },
        disclosures: { open_by_default: true }, complementary: { top_line_width: 3 } },
    });
  });
  const ends = async () => page.locator(".valor-mp__collapsible:visible").evaluateAll((els) => els.map((el) => {
    const style = getComputedStyle(el);
    return [parseFloat(style.borderTopWidth), parseFloat(style.borderBottomWidth), style.borderTopColor];
  }));
  await page.setContent(pageHtml(versions[0]));
  await page.evaluate((versions) => {
    window.fetch = async (url) => ({ text: async () => versions[url.includes("variant=102") ? 1 : 0] });
  }, versions);
  await page.addScriptTag({ content: read("assets/product-info.js") });
  const row = [5, 0, "rgb(19, 87, 144)"], last = [5, 5, row[2]];
  const check = async (hidden) => {
    await page.waitForFunction((hidden) => document.querySelector(".valor-product-safety").hidden === hidden, hidden);
    assert.deepEqual(await ends(), hidden ? [row, last, last] : [row, row, last, last]);
  };
  await check(false);
  await page.locator(".valor-product-safety summary").click();
  for (const i of [1, 0]) {
    await page.locator(".valor-mp__option-pill").nth(i).click();
    await check(i === 1);
  }
  assert.equal(await page.locator(".valor-product-safety").evaluate((el) => el.open), true);
  const border = (selector) => page.locator(selector).evaluate((el) => {
    const style = getComputedStyle(el);
    return [style.borderTopWidth, style.borderTopColor];
  });
  assert.deepEqual(await border(".valor-disclosures__list"), ["5px", row[2]]);
  assert.equal((await border(".valor-disclosures__panel"))[0], "1px");
  assert.equal((await border(".valor-mp__complementary"))[0], "3px");
});

test("a hidden final safety row leaves the last edge and zero removes its space", async (t) => {
  const page = await open(t);
  let zero;
  for (const width of [0, 7]) {
    const product = sample(1);
    product.vendor = "";
    await show(page, section(main, { product, types: ["collapsible_tab", "product_safety", "disclosures"], local: { row_line_width: width } }) +
      example(featured, "second", { fold: true, local: { row_line_width: 2 }, fields: { description: { show_view_more_link: false } } }));
    const edges = await page.locator(".valor-mp__collapsible:visible").evaluateAll((els) => els.map((el) => {
      const style = getComputedStyle(el);
      return [parseFloat(style.borderTopWidth), parseFloat(style.borderBottomWidth)];
    }));
    assert.deepEqual(edges, [[width, width], [2, 0], [2, 2]]);
    assert.equal(await page.locator(".valor-disclosures__list").evaluate((el) => parseFloat(getComputedStyle(el).borderTopWidth)), width);
    const height = await page.locator("details").first().evaluate((el) => el.getBoundingClientRect().height);
    if (!width) zero = height;
    else assert.equal(height - zero, 14);
  }
});

test("plain and folded descriptions share the optional details action, tab pages and authored copy stay distinct", async (t) => {
  const page = await open(t);
  for (const fold of [false, true]) {
    const html = section(featured, { types: ["description", "collapsible_tab", "collapsible_tab"],
      fields: {
        description: { display_style: fold ? "collapsible" : "text", description_px: 25, truncate: true, truncate_words: 2,
          view_more_text: wording, view_more_px: 28, show_view_more_arrow: true },
        b1: { content: "", heading: "", page: { title: wording, content: "<p>Use this page</p>" }, content_px: 21 },
        b2: { content: '<p style="font-size:17px">Authored</p>', page: { content: "<p>Skip this page</p>" }, content_px: 31 },
      } });
    await show(page, html);
    const link = page.getByRole("link", { name: wording, exact: true });
    assert.equal(await link.count(), 1);
    assert.equal(await link.locator(".valor-action-arrow").count(), 1);
    assert.deepEqual(await link.locator(".valor-action-label__text").evaluate((el) =>
      [getComputedStyle(el).fontSize, getComputedStyle(el).textDecorationLine]), ["28px", "underline"]);
    const description = page.locator("[data-test=description] .rte");
    assert.equal(await description.evaluate((el) => getComputedStyle(el).fontSize), "25px");
    assert.equal((await description.innerText()).includes("lining"), fold);
    const tabs = page.locator("[data-test=collapsible_tab]");
    assert.equal(await tabs.first().locator("summary").innerText(), wording);
    assert.deepEqual(await tabs.locator("p").evaluateAll((els) => els.map((el) => [el.innerText, getComputedStyle(el).fontSize])),
      [["Use this page", "21px"], ["Authored", "17px"]]);
  }
});

test("row controls follow their features and leave the page picker available", () => {
  for (const name of names) {
    const schema = schemas[name];
    const fields = (type) => Object.fromEntries(schema.blocks.find((b) => b.type === type).settings.map((s) => [s.id, s]));
    const lines = schema.settings.filter((s) => s.id?.startsWith("row_line_"));
    assert.deepEqual(lines.map((s) => s.id), ["row_line_width", "row_line_color"]);
    assert.deepEqual([lines[0].min, lines[0].default, lines[0].max, lines[0].step], [0, 1, 10, 1]);
    assert.match(lines[1].visible_if, /row_line_width > 0/);
    const desc = fields("description");
    assert.equal(fields("collapsible_tab").page.visible_if, undefined);
    for (const suffix of ["", "_mobile"]) {
      assert.equal(desc["heading_px" + suffix].visible_if, desc.collapsible_heading.visible_if);
      assert.equal(desc["description_px" + suffix].visible_if, undefined);
    }
    const ids = ["view_more_text", "view_more_px", "view_more_px_mobile", "show_view_more_arrow"];
    if (name === featured) {
      for (const id of ids) assert.match(desc[id].visible_if, /show_view_more_link/);
      assert.equal(desc.show_view_more_arrow.default, false);
    } else {
      for (const id of ids) assert.equal(desc[id], undefined);
      for (const suffix of ["", "_mobile"]) {
        assert.match(fields("disclosures")["heading_px" + suffix].visible_if, /heading != blank/);
        assert.match(fields("product_safety")["identifiers_px" + suffix].visible_if, /show_identifiers/);
        assert.match(fields("legal_guarantee")["link_px" + suffix].visible_if, /show_notice/);
      }
    }
  }
});

test("narrow columns wrap long names, warnings and identifiers, with wide tables kept inside", async (t) => {
  const page = await open(t);
  const word = "NoSpacesForAVeryLongProductName";
  const copy = "<p>" + word + "</p><ul><li>Coat</li></ul>" + cells;
  for (const n of [8, 40, 108]) {
    const fields = sizes(n);
    Object.assign(fields.description, { view_more_text: word, show_view_more_arrow: true });
    fields.collapsible_tab.heading = fields.disclosures.heading = fields.legal_guarantee.text = word;
    const html = names.flatMap((name) => ["left", "center", "right"].map((info_alignment) =>
      example(name, name + info_alignment, { fold: true, fields, copy, longName: word, local: { info_alignment } }))).join("");
    await show(page, html);
    for (const width of [320, 390, 750, 800, 990, 1280]) {
      await page.setViewportSize({ width, height: 900 });
      for (const dir of ["ltr", "rtl"]) {
        const bad = await page.evaluate((dir) => {
          document.documentElement.dir = dir;
          const bad = [];
          for (const el of document.querySelectorAll("product-info, [data-test], summary, .valor-disclosures__list, .valor-product-safety__id, .valor-mp__description-link")) {
            if (el.scrollWidth > el.clientWidth + 1) bad.push([el.className, el.scrollWidth, el.clientWidth]);
          }
          return bad;
        }, dir);
        assert.deepEqual(bad.slice(0, 4), [], [n, width, dir].join(" "));
      }
    }
  }
});

test("two long warning titles share the column between the icons while their words fit", async (t) => {
  const page = await open(t);
  const product = warnings();
  const [first, second] = product.metafields.shopify.disclosure.value;
  first.title.value = "California Proposition 65";
  second.title.value = "Choking hazard for children";
  await show(page, [14, 28].map((size) => section(main, {
    product, id: "warning" + size, types: ["disclosures"], local: { media_width: "large" },
    fields: { disclosures: { summary_px: size } },
  })).join(""));
  for (const width of [390, 750, 800, 1280]) {
    await page.setViewportSize({ width, height: 900 });
    for (const dir of ["ltr", "rtl"]) {
      const result = await page.evaluate((dir) => {
        document.documentElement.dir = dir;
        const rtl = dir === "rtl";
        const start = (r) => rtl ? -r.right : r.left;
        const end = (r) => rtl ? -r.left : r.right;
        return [...document.querySelectorAll(".valor-disclosures__summary")].map((summary) => {
          const box = (el) => el.getBoundingClientRect();
          const icon = box(summary.querySelector(".valor-disclosures__warning-icon"));
          const arrow = box(summary.querySelector(".valor-disclosures__chevron"));
          const titles = [...summary.querySelectorAll(".valor-disclosures__summary-title")].map(box);
          const beside = titles.every((r) => start(r) >= end(icon) + 9 && end(r) <= start(arrow) - 9);
          const below = titles.every((r) => r.top >= icon.bottom);
          return [titles.length, beside, below, Math.abs(icon.top + icon.height / 2 - arrow.top - arrow.height / 2) < 1];
        });
      }, dir);
      assert.deepEqual(result[0], [2, true, false, true], width + dir);
      assert.deepEqual(result[1], [2, width !== 750 && width !== 800, width === 750 || width === 800, true], width + dir);
    }
  }
});

test("a warning uses the full line before breaking a word", async (t) => {
  const page = await open(t);
  await page.setViewportSize({ width: 800, height: 900 });
  const product = warnings();
  const [first, second] = product.metafields.shopify.disclosure.value;
  first.title.value = "California Proposition 65";
  second.title.value = "Choking hazard";
  second.content = "<p>Proposition</p>";
  const fields = { disclosures: { summary_px: 28, item_heading_px: 28, content_px: 28 } };
  await show(page, ["left", "center", "right"].map((info_alignment) =>
    section(main, { id: info_alignment, types: ["disclosures"], product, fields, local: { media_width: "large", info_alignment } })).join(""));
  assert.equal(await page.locator(".valor-disclosures__summary-title, .valor-disclosures__item-title, .valor-disclosures__text p").count(), 18);
  for (const dir of ["ltr", "rtl"]) {
    const broken = await page.evaluate((dir) => {
      document.documentElement.dir = dir;
      const errors = [];
      const range = document.createRange();
      for (const el of document.querySelectorAll(".valor-disclosures__summary-title, .valor-disclosures__item-title, .valor-disclosures__text p")) {
        const text = el.firstChild;
        for (const match of text.data.matchAll(/\w+/g)) {
          range.setStart(text, match.index);
          range.setEnd(text, match.index + match[0].length);
          if (new Set([...range.getClientRects()].map((r) => r.top)).size > 1) errors.push([el.className, match[0]]);
        }
      }
      return errors;
    }, dir);
    assert.deepEqual(broken, [], dir);
  }
});

test("warning symbols keep the panel's inner margin in both directions", async (t) => {
  const page = await open(t);
  await page.setViewportSize({ width: 390, height: 900 });
  for (const dir of ["ltr", "rtl"]) {
    await show(page, ["left", "center", "right"].map((info_alignment) =>
      example(main, info_alignment, { local: { info_alignment } })).join(""));
    const offsets = await page.evaluate((dir) => {
      document.documentElement.dir = dir;
      return [...document.querySelectorAll(".valor-disclosures__panel")].map((panel) => {
        const edge = dir === "rtl" ? "right" : "left";
        return Math.abs(panel.getBoundingClientRect()[edge] -
          panel.querySelector(".valor-disclosures__symbol").getBoundingClientRect()[edge]);
      });
    }, dir);
    assert.deepEqual(offsets, [17, 17, 17]);
  }
});

test("plain prose leaves focus rings visible and only a wide table needs a scroller", async (t) => {
  const page = await open(t);
  await page.setViewportSize({ width: 750, height: 900 });
  const link = '<a href="#fit">Fit</a>';
  await show(page, example(main, "plain", { copy: link }) +
    example(main, "wide", { copy: cells.replace("<table>", '<table style="width:1600px">') }));
  const result = await page.evaluate(() => {
    const [plain, wide] = document.querySelectorAll("product-info");
    plain.querySelector(".valor-mp__description-copy a").focus();
    const nodes = plain.querySelectorAll(".valor-mp__description-copy,.valor-mp__tab-copy,.valor-product-safety__value,.valor-disclosures__text");
    return [nodes.length > 3 && [...nodes].every((n) => getComputedStyle(n).overflow === "visible"),
      ...[...wide.querySelectorAll("table")].map((el) => {
        const box = el.closest(".rte, .valor-mp__tab-copy");
        return box && getComputedStyle(box).overflowX === "auto" && box.scrollWidth > box.clientWidth;
      }), plain.clientWidth === wide.clientWidth && wide.scrollWidth <= wide.clientWidth];
  });
  assert.ok(result.length >= 4 && result.every(Boolean), JSON.stringify(result));
});

test("a wrapped guarantee link follows the information column", async (t) => {
  const page = await open(t);
  await page.setViewportSize({ width: 750, height: 900 });
  await show(page, ["left", "center", "right"].map((info_alignment) => example(main, info_alignment, {
    local: { info_alignment }, fields: { legal_guarantee: { link_px: 30 } },
  })).join(""));
  const result = await page.locator(".valor-mp__legal-guarantee-link").evaluateAll((buttons) =>
    buttons.map((b) => [b.offsetHeight > 50, getComputedStyle(b).textAlign === getComputedStyle(b.closest("product-info")).textAlign]));
  assert.deepEqual(result, Array(3).fill([true, true]));
});

test("row, warning, share and size guide drawings follow the adjacent type", async (t) => {
  const page = await open(t);
  for (const scale of [1, 2]) {
    const fields = { disclosures: { summary_px: 14 * scale, item_heading_px: 14 * scale },
      collapsible_tab: { heading_px: 15 * scale }, share: { share_px: 14 * scale },
      popup: { icon: "ruler", link_px: 14 * scale } };
    await show(page, section(main, { product: warnings(), types: Object.keys(fields), fields, local: { media_width: "large" } }));
    const sizes = await page.evaluate(() => {
      const box = (name) => document.querySelector(".valor-" + name).getBoundingClientRect();
      const drawings = ["mp__collapsible-icon", "disclosures__warning-icon", "disclosures__chevron",
        "disclosures__symbol", "mp__share-icon svg", "mp__popup-icon"].map(box);
      const label = box("disclosures__summary-label");
      const first = label.top + parseFloat(getComputedStyle(document.querySelector(".valor-disclosures__summary")).lineHeight) / 2;
      return [Math.round(drawings[3].width), ...drawings.map((d) => Math.round(d.height)),
        ...drawings.slice(1, 3).map((d) => Math.abs(d.top + d.height / 2 - first) <= 0.51)];
    });
    assert.deepEqual(sizes, [24, 14, 16, 14, 24, 16, 16].map((v) => v * scale).concat(true, true));
  }
});
