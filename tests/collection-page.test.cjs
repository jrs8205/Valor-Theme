const test = require("node:test");
const assert = require("node:assert/strict");
const { writeFileSync } = require("node:fs");
const { tmpdir } = require("node:os");
const { join } = require("node:path");
const { read, schemaOf } = require("./footer-fixture.cjs");
const { schemaLabel, sectionPages, screen, sampleImage } = require("./section-render.cjs");
const { host, goods } = require("./card-fixture.cjs");

const open = sectionPages(4000, false);
const styles = read("assets/collection.css") + read("assets/facets-bar.css");
const fields = schemaOf("sections/collection.liquid").settings;
const field = (id) => fields.find((s) => s.id === id);
const widths = [390, 749, 750, 989, 990, 1280, 1440];
const alignments = ["left", "center", "right"];
const long = "Warm layers and winter essentials for long days outside in the northern mountains";
const copy = [1, 2, 3, 4, 5, 6].map((level) => "<h" + level + ">Wool</h" + level + ">").join("") +
  '<p>Read the <a href="#care">care guide</a>.</p><ul><li>Hand wash</li><li>Dry flat</li></ul>' +
  '<table id="care"><tbody><tr><th>Wash</th><td>Cold</td></tr></tbody></table>';
const url = "/fr/collections/hiver";
const color = { label: "Blue", value: "blue", active: true, param_name: "filter.v.option.color", url_to_remove: url };
const selected = [{ type: "list", label: "Color", active_values: [color], values: [color] }];
function body({ id = "winter", local, title = "Winter", description = copy, products = [], filters = [], translations } = {}) {
  const collection = { id: 1, url, title, description, products, products_count: products.length,
    all_products_count: filters.length ? 6 : products.length, filters };
  return host("collection", { id, local, items: products, extra: { collection, translations } });
}

test("the collection keeps its alignment choices and groups the description and empty controls", () => {
  for (const id of ["heading_alignment", "body_alignment", "empty_alignment"]) {
    assert.deepEqual(field(id)?.options.map((o) => o.value), alignments, id);
    assert.equal(field(id).default, "center");
  }
  for (const name of ["text_px", "text_px_mobile", "body_alignment"])
    assert.equal(field(name).visible_if, "{{ section.settings.show_description }}");
  for (const [prefix, label] of Object.entries({ heading: "Heading", text: "Description", empty_text: "Text", empty_button: "Button" })) {
    for (const device of ["desktop", "mobile"]) {
      const f = field(prefix + "_px" + (device === "mobile" ? "_mobile" : ""));
      assert.equal(schemaLabel(f.label), label + " size (" + device + ")");
      if (prefix !== "text") assert.ok(!f.visible_if);
    }
  }
  assert.equal(field("empty_button_text").type, "text");
  assert.ok(!field("empty_button_text").visible_if);
  assert.deepEqual(fields.filter((f) => f.id?.startsWith("empty_")).map((f) => f.id), [
    "empty_text_px", "empty_text_px_mobile", "empty_alignment", "empty_button_text", "empty_button_px", "empty_button_px_mobile",
  ]);
});

test("collection defaults at the page, type and toolbar breakpoints", async (t) => {
  const page = await open(t);
  const items = goods(1);
  const cases = [
    { id: "short", products: items }, { id: "long", title: long, products: items },
    { id: "plain", description: "", products: items }, { id: "empty", description: "" },
    { id: "filtered", filters: selected }, { id: "left", local: { body_alignment: "left" } },
    { id: "right", local: { body_alignment: "right" } },
  ];
  await screen(page, 390, cases.map(body).join(""), styles);
  const samples = [];
  for (const width of widths) {
    await page.setViewportSize({ width, height: 900 });
    const data = await page.locator("valor-collection").evaluateAll((pages) => pages.map((root) => {
      const top = root.getBoundingClientRect().top;
      const box = (el) => {
        if (!el) return null;
        const r = el.getBoundingClientRect();
        const s = getComputedStyle(el);
        return { x: r.x, y: r.top - top, w: r.width, h: r.height, size: parseFloat(s.fontSize),
          line: parseFloat(s.lineHeight), align: s.textAlign, color: s.color, weight: s.fontWeight,
          decoration: s.textDecorationLine, border: s.borderColor, background: s.backgroundColor };
      };
      const find = (selector) => root.querySelector(selector);
      const title = find("header > h1");
      const desc = find("header .rte");
      const range = document.createRange();
      range.selectNodeContents(title);
      return {
        id: root.dataset.collectionSectionId, title: box(title), lines: range.getClientRects().length,
        header: box(find("header")), desc: box(desc), headings: [...root.querySelectorAll("header .rte :is(h1,h2,h3,h4,h5,h6)")].map(box),
        link: box(find("header a")), list: box(find("header li")), marker: desc && getComputedStyle(find("header li")).listStylePosition,
        table: box(find("header table")), main: box(find(".valor-collection__main")),
        text: box(find(".valor-collection__empty p")), button: box(find(".valor-collection__empty a")),
      };
    }));
    samples.push(...data.map((r) => ({ width, ...r })));
  }
  if (process.env.VALOR_COLLECTION_SNAPSHOT) {
    const file = "valor-collection-" + process.env.VALOR_BROWSER + "-" + process.env.VALOR_COLLECTION_SNAPSHOT + ".json";
    writeFileSync(join(tmpdir(), file), JSON.stringify(samples));
  }
  assert.equal(samples.length, cases.length * widths.length);
  for (const row of samples) {
    const { width, id, header, title, desc, headings, main, text, button } = row;
    const mobile = width < 750;
    assert.equal(title.size, mobile ? 33 : 44, id + width);
    assert.equal(title.x, header.x);
    assert.equal(title.w, header.w);
    if (desc) {
      assert.deepEqual([desc.size, desc.line, desc.y - title.y - title.h], [15, 24, 8]);
      assert.deepEqual(headings.map((h) => h.size), mobile ? [28, 24, 20, 18, 16, 15] : [36, 30, 24, 18, 16, 15]);
      assert.equal(row.marker, id === "left" ? "outside" : "inside");
      assert.equal(row.link.decoration, "underline");
      assert.ok(Math.abs(desc.x - header.x - (header.w - desc.w) * (id === "left" ? 0 : id === "right" ? 1 : 0.5)) < 0.1);
    } else assert.equal(header.h, title.h);
    assert.equal(!!text, !["short", "long", "plain"].includes(id));
    assert.equal(!!button, id === "filtered");
    if (text) assert.deepEqual([text.size, text.align, text.y - main.y], [18, "center", 64]);
    if (button) assert.deepEqual([button.size, button.y - text.y - text.h], [15, 24]);
  }
});

test("the collection title stays an h1 and blank or disabled descriptions leave no space", async (t) => {
  const page = await open(t);
  const variants = [{ description: "" }, { description: "   " }, { local: { show_description: false } }];
  await screen(page, 390, variants.map((v, i) => body({ ...v, id: "v" + i })).join(""), styles);
  for (const width of [390, 1440]) {
    await page.setViewportSize({ width, height: 900 });
    const rows = await page.locator("valor-collection header").evaluateAll((headers) => headers.map((header) => [
      header.childElementCount, header.firstElementChild.tagName, header.firstElementChild.textContent.trim(),
      header.offsetHeight - header.firstElementChild.offsetHeight, getComputedStyle(header).marginBottom,
    ]));
    assert.deepEqual(rows, variants.map(() => [1, "H1", "Winter", 0, "24px"]));
  }
});

test("independent logical alignments move the measure, list and reset action together", async (t) => {
  const page = await open(t);
  const cases = alignments.flatMap((heading_alignment, i) => alignments.map((body_alignment, j) =>
    ({ heading_alignment, body_alignment, empty_alignment: alignments[(i + j) % 3] })));
  await screen(page, 1440, cases.map((local, i) => body({ id: "a" + i, local, filters: selected })).join(""), styles);
  for (const dir of ["ltr", "rtl"]) {
    await page.evaluate((dir) => { document.documentElement.dir = dir; }, dir);
    const rows = await page.locator("valor-collection").evaluateAll((pages) => pages.map((root) => {
      const find = (selector) => root.querySelector(selector);
      const side = (selector) => {
        const align = getComputedStyle(find(selector)).textAlign;
        if (align === "left" || align === "right") return (align === "left") === (document.dir === "ltr") ? "start" : "end";
        return align;
      };
      const edge = (outer, inner) => {
        const a = find(outer).getBoundingClientRect();
        const b = find(inner).getBoundingClientRect();
        const offset = (b.left - a.left) / (a.width - b.width);
        if (Math.abs(offset - 0.5) < 0.01) return "center";
        if (offset > 0.05 && offset < 0.95) return "off edge";
        return (offset < 0.05) === (document.dir === "ltr") ? "left" : "right";
      };
      return [side("header > h1"), side("header li"), edge("header", ".rte"), side(".valor-collection__empty p"),
        edge(".valor-collection__empty", ".valor-collection__empty a")];
    }));
    const align = { left: "start", center: "center", right: "end" };
    assert.deepEqual(rows, cases.map(({ heading_alignment: h, body_alignment: d, empty_alignment: e }) =>
      [align[h], align[d], d, align[e], e]), dir);
  }
});

test("the supplied description keeps author markup and wide tables scroll locally", async (t) => {
  const page = await open(t);
  const description = '<h2 style="font-size:21px;text-align:right">Sizes</h2><p><strong>Fine</strong> <em>wool</em></p>' +
    '<p><a href="#sizes">More</a></p><ol><li>Coats</li></ol><img alt="Fit" src="' + sampleImage(0).src + '">' +
    '<pre><code>' + "W".repeat(90) + '</code></pre><table style="width:1600px"><tbody><tr><td>XS</td></tr></tbody></table>';
  const html = body({ description, local: { text_px: 40, text_px_mobile: 40 } });
  assert.ok(html.includes(description));
  await screen(page, 320, html, styles);
  for (const width of [320, 750, 1440]) {
    await page.setViewportSize({ width, height: 900 });
    const actual = await page.locator("header .rte").evaluate((el) => {
      const style = (selector) => getComputedStyle(el.querySelector(selector));
      el.scrollLeft = 100;
      return [style("h2").fontSize, style("h2").textAlign, style("a").fontSize, style("li").listStyleType,
        style("code").fontSize, style("pre").overflowX, el.scrollLeft, el.querySelector("img").width <= el.clientWidth,
        document.documentElement.scrollWidth <= innerWidth];
    });
    assert.deepEqual(actual, ["21px", "right", "40px", "decimal", "36px", "auto", 100, true, true]);
  }
});

test("only filtered zero offers the translated or custom secondary action, including without scripts", async (t) => {
  const page = await open(t, { javaScriptEnabled: false });
  const translated = 'Tout & "l’hiver" <effacer>';
  const custom = "Effacer l'été & <b>bleu</b>";
  const translations = { "collection.no_products": "Vide & l'été", "collection.filters.clear_all": translated };
  const labels = [undefined, "", "   ", "  " + custom + "  "];
  const html = labels.map((value, i) => body({ id: "t" + i, translations, filters: selected, description: "",
    local: value === undefined ? {} : { empty_button_text: value } })).join("") +
    body({ id: "none", translations, description: "", local: { empty_button_text: custom } }) +
    body({ id: "full", products: goods(1), filters: selected, description: "" });
  await screen(page, 390, html, styles);
  const empty = page.locator(".valor-collection__empty");
  assert.deepEqual(await empty.locator("p").allTextContents(), Array(5).fill(translations["collection.no_products"]));
  assert.equal(await empty.locator("a").count(), 4);
  for (const [i, name] of [translated, translated, translated, custom].entries()) {
    const link = empty.nth(i).getByRole("link", { name, exact: true });
    assert.equal(await link.getAttribute("href"), url);
    assert.ok(await link.evaluate((a) => a.matches(".valor-button.valor-button--secondary") &&
      a.querySelector(".valor-action-label__text") && !a.querySelector("b,svg")));
  }
  assert.equal(await empty.last().locator("a,button").count(), 0);
  await page.keyboard.press("Tab");
  const link = empty.first().locator("a");
  await link.focus();
  assert.ok(await link.evaluate((a) => a.matches(":focus-visible") && getComputedStyle(a).outlineStyle !== "none"));
});

test("collection copy scales with the reader and long words wrap inside the narrow page", async (t) => {
  const page = await open(t);
  const word = "W".repeat(15);
  for (const size of [8, 40, 108]) {
    const ranges = Object.fromEntries(["heading", "text", "empty_text", "empty_button"].flatMap((key) =>
      ["_px", "_px_mobile"].map((suffix) => [key + suffix, size])));
    const html = alignments.map((side) => body({ id: side, title: word, filters: selected,
      translations: { "collection.no_products": word }, description: "<h1>" + word + "</h1><p>" + word + "</p><ul><li>" + word + "</li></ul>",
      local: { ...ranges, body_alignment: side, heading_alignment: side, empty_alignment: side, empty_button_text: word },
    })).join("");
    await screen(page, 320, html, styles);
    for (const [width, root, dir] of [[320, 16, "ltr"], [320, 20, "rtl"], [750, 16, "rtl"], [1440, 20, "ltr"]]) {
      await page.setViewportSize({ width, height: 900 });
      const rows = await page.locator("valor-collection").evaluateAll((pages, { root, dir }) => {
        document.documentElement.dir = dir;
        document.documentElement.style.fontSize = root + "px";
        return pages.map((page) => {
          const nodes = [...page.querySelectorAll("header > h1, header .rte h1, header p, header li, .valor-collection__empty :is(p,a)")];
          const bounds = page.getBoundingClientRect();
          const boxes = nodes.map((node) => node.getBoundingClientRect());
          return {
            sizes: nodes.map((n) => Math.round(parseFloat(getComputedStyle(n).fontSize) * 100) / 100),
            clipped: nodes.filter((n, i) => n.scrollWidth > n.clientWidth + 1 || boxes[i].left < bounds.left - 1 ||
              boxes[i].right > bounds.right + 1 || (i && boxes[i].top < boxes[i - 1].bottom - 1)).map((n) => n.tagName),
          };
        });
      }, { root, dir });
      const px = size * root / 16;
      for (const row of rows) {
        assert.deepEqual(row.sizes, [px, Math.round(px * (width < 750 ? 28 : 36) / 15 * 100) / 100, px, px, px, px]);
        assert.deepEqual(row.clipped, [], [size, width, root, dir].join(" "));
      }
    }
  }
});
