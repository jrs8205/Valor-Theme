const test = require("node:test");
const assert = require("node:assert/strict");
const { writeFileSync } = require("node:fs");
const { tmpdir } = require("node:os");
const { join } = require("node:path");
const { read, schemaOf, stylesheetOf } = require("./footer-fixture.cjs");
const { sectionPages, model, markup, settings, defaults, render, groups, schemaLabel, checkFields } = require("./section-render.cjs");

const open = sectionPages(4000, false);
const routes = { search_url: "/en-fi/search", predictive_search_url: "/en-fi/search/suggest" };
const sale = { title: "Valor Hoodie", url: "/en-fi/products/hoodie?_pos=1&_psq=hood", price: 2000, compare_at_price: 3000 };
const page = { title: "Contact", url: "/en-fi/pages/contact?_pos=1&_psq=contact&_ss=e" };
const query = { text: "valor", styled_text: "<mark>val</mark><span>or</span>", url: "/en-fi/search?q=valor&type=product" };
const mixed = {
  queries: [query], products: [sale, { ...sale, price_varies: true, price_min: 1400 }, { ...sale, compare_at_price: null }],
  collections: [{ title: "Hoodies", url: "/en-fi/collections/hoodies" }],
  pages: [page], articles: [{ title: "Washing instructions", url: "/en-fi/blogs/news/washing" }],
};
const long = "Very long title ".repeat(9);
const many = Object.fromEntries(Object.entries(mixed).map(([key, rows]) =>
  [key, Array.from({ length: 4 }, () => ({ ...rows[0], title: long }))]));

function response(options = {}, resources = mixed, terms = "hood", translations = {}) {
  return markup("predictive-search", { id: "predictive-search", settings: {} }, {
    settings: { ...settings, ...options }, translations, cart: { currency: { symbol: "$" } },
    predictive_search: { performed: true, terms, resources: {
      queries: [], products: [], collections: [], pages: [], articles: [], ...resources,
    } },
  });
}

function documentHtml(options = {}, { header = true, reverse = false, variables = true, field = {} } = {}) {
  const extra = {
    settings: { ...settings, ...options }, routes, search: { performed: false, terms: null },
    collections: { all: { products: [] } }, request: { page_type: "search", locale: { iso_code: "en" } },
  };
  const top = model("header");
  Object.assign(top.settings, field);
  top.settings.enable_search = header;
  const body = markup("header", top, extra) + markup("search", {
    id: "search", settings: defaults(schemaOf("sections/search.liquid").settings),
  }, extra);
  const embedded = ["sections/header.liquid", "snippets/locale-picker.liquid"].map(stylesheetOf);
  if (reverse) embedded.reverse();
  const styles = [read("assets/critical.css"), read("assets/component-predictive-search.css"), ...embedded, read("assets/search.css")];
  const vars = render("snippets/css-variables.liquid");
  return "<!doctype html><html><head>" + (variables ? vars : vars.replace(/--valor-suggestion[^;]+;/g, "")) +
    "<style>" + styles.join("\n") + "</style></head><body>" + body + "</body></html>";
}

const selectors = {
  heading: "heading", text: "item--text", product: "product-title", price: "product-price",
  compare: "price-compare", empty: "empty", action: "view-all",
};
const sizes = { heading: 11, text: 15, product: 15, price: 14, compare: 13, empty: 15, action: 15 };
const controls = ["heading", "text", "empty", "action"];
const lines = ["top", "group", "action"];
const widths = [320, 390, 749, 750, 989, 990, 1280, 1440];

function draw({ html, dir = "ltr" }) {
  document.documentElement.dir = dir;
  const modal = document.querySelector("#ValorSearchModal");
  if (modal && !modal.open) modal.show();
  for (const host of document.querySelectorAll("valor-predictive-search")) {
    const template = document.createElement("template");
    template.innerHTML = html;
    host.querySelector("[data-suggestion-results]").replaceChildren(...(template.content.firstElementChild?.childNodes || []));
    host.dataset.state = !html ? "loading" : host.querySelector(".valor-psearch__empty") ? "empty" : "results";
  }
}

test("both real forms keep their default boxes, group spacing, price row and action", async (t) => {
  const p = await open(t);
  const records = [];
  const answers = { loading: "", one: response({}, { pages: [page] }, "contact"), mixed: response(),
    many: response({}, many), empty: response({}, {}, "zzzzqq") };
  await p.setContent(documentHtml());
  for (const width of widths) {
    await p.setViewportSize({ width, height: 800 });
    for (const [state, html] of Object.entries(answers)) {
      await p.evaluate(draw, { html });
      const boxes = await p.locator("valor-predictive-search").evaluateAll((els) => els.map((el) => {
        const entries = {};
        const nodes = el.querySelectorAll('form, input[type="search"], button, [class^="valor-psearch__"], [data-suggestion-term]');
        for (const node of nodes) {
          const key = node.classList[0] || node.tagName;
          const b = node.getBoundingClientRect(), s = getComputedStyle(node);
          if (!b.width || entries[key]) continue;
          entries[key] = [b.x, b.y, b.width, b.height, s.fontSize, s.lineHeight, s.color,
            node.childElementCount > 2 || node.scrollHeight > 160 ? "" : node.textContent.trim().replace(/\s+/g, " ")];
        }
        return entries;
      }));
      records.push({ width, state, boxes });
    }
  }
  if (process.env.VALOR_SUGGESTION_SNAPSHOT) writeFileSync(join(tmpdir(),
    "valor-suggestions-" + process.env.VALOR_BROWSER + "-" + process.env.VALOR_SUGGESTION_SNAPSHOT + ".json"), JSON.stringify(records));
  for (const { boxes, state } of records) {
    assert.equal(boxes.length, 2);
    for (const row of boxes) {
      assert.ok(row["valor-psearch__panel"]);
      if (state === "loading") assert.ok(row["valor-psearch__spinner"]);
      else assert.ok(row["valor-psearch__view-all"]);
      if (state === "mixed") assert.equal(row["valor-psearch__view-all"][7], "View all results for hood");
      assert.ok(!row["valor-psearch__view-all-arrow"]);
    }
  }
});

test("the header field owns its size, row and icons with suggestions on or off", async (t) => {
  const p = await open(t);
  const answer = response({}, many);
  const inputs = schemaOf("sections/header.liquid").settings.filter((s) => /^search_field_px/.test(s.id));
  assert.deepEqual(inputs.map((s) => s.visible_if), Array(2).fill("{{ section.settings.enable_search }}"));
  for (const predictive of [false, true]) {
    for (const [desktop, mobile] of [[null, null], [8, 108], [108, 8]]) {
      const field = { search_field_px: desktop, search_field_px_mobile: mobile };
      await p.setContent(documentHtml({ enable_predictive_search: predictive }, { field, reverse: mobile === 8 }));
      await p.evaluate(draw, { html: answer, dir: mobile === 8 ? "rtl" : "ltr" });
      await p.locator("#ValorSearchInput").fill("winter");
      for (const width of [320, 480, 749, 750, 990, 1280]) {
        await p.setViewportSize({ width, height: 360 });
        const size = (width < 750 ? mobile : desktop) ?? 18;
        const data = await p.evaluate(() => {
          const modal = document.querySelector("#ValorSearchModal");
          const find = (name) => modal.querySelector(".valor-search-modal__" + name);
          const box = (name) => find(name).getBoundingClientRect();
          const input = getComputedStyle(find("input"));
          const panel = modal.querySelector(".valor-psearch__panel")?.getBoundingClientRect();
          const reset = find("reset");
          reset.hidden = false;
          return {
            size: parseFloat(input.fontSize), line: parseFloat(input.lineHeight), row: box("input").height,
            icon: box("search-icon svg").width, close: box("close").height, form: box("form").width,
            room: box("input").width - parseFloat(input.paddingLeft) - parseFloat(input.paddingRight),
            reset: box("reset svg").width, closeIcon: box("close svg").width,
            fits: modal.scrollWidth <= modal.clientWidth && box("reset").width <= parseFloat(input.paddingInlineEnd) &&
              box("close").width >= box("close svg").width && box("search-icon svg").width <= parseFloat(input.paddingInlineStart),
            bottom: panel?.bottom, other: getComputedStyle(document.querySelector("#SearchInput")).fontSize,
          };
        });
        const msg = JSON.stringify({ width, size, data });
        assert.deepEqual([data.size, data.line, data.other], [size, size * 1.5, "16px"], msg);
        assert.ok(data.row > data.line && data.row === data.close && data.room >= size && data.fits, msg);
        if (predictive) assert.ok(data.bottom > data.row + 24 && data.bottom <= 360, msg);
        else assert.equal(data.bottom, undefined);
        if (size === 18) {
          assert.deepEqual([data.row, data.icon, data.reset, data.closeIcon], [56, 24, 20, 24]);
          if (width === 480) assert.ok(Math.abs(data.form - 442) < 1, msg);
        } else {
          for (const [actual, base] of [[data.row, 56], [data.icon, 24], [data.reset, 20], [data.closeIcon, 24]])
            assert.equal(Math.sign(actual - base), Math.sign(size - 18), msg);
        }
      }
    }
  }
});

test("global controls and both pointers, including saved values behind the action switch", () => {
  const fields = groups.find((g) => schemaLabel(g.name) === "Search").settings;
  const [toggle, ...options] = fields;
  assert.equal(toggle.id, "enable_predictive_search");
  checkFields("Suggestions", options);
  for (const f of options) {
    assert.match(f.visible_if, /settings\.enable_predictive_search/);
    const action = f.id === "show_suggestion_arrow" || f.content === "t:labels.suggestion_terms_info" ||
      f.content === "t:labels.suggestions_action_line" || /^suggestions?_action_/.test(f.id);
    assert.equal(f.visible_if.includes("settings.show_suggestion_action"), action, f.id || f.content);
    if (f.type === "color") assert.ok(f.visible_if.includes("settings." + f.id.replace("_color", "_width") + " > 0"));
  }
  const values = defaults(fields);
  assert.equal(values.show_suggestion_action, true);
  assert.equal(values.show_suggestion_arrow, false);
  for (const [role, size] of Object.entries(sizes)) {
    for (const end of ["", "_mobile"]) assert.equal(values["suggestion_" + role + "_px" + end], size);
  }
  for (const key of controls) assert.equal(values["suggestion_" + key + "_alignment"], key === "empty" ? "center" : "left");
  for (const key of lines) {
    const field = fields.find((f) => f.id === "suggestions_" + key + "_line_width");
    assert.deepEqual([field.min, field.default, field.max], [0, 1, 10]);
  }
  for (const name of ["header", "search"]) assert.equal(schemaOf("sections/" + name + ".liquid").settings
    .filter((f) => f.content === "t:labels.suggestions_info").length, 1);
  assert.doesNotMatch(documentHtml({ enable_predictive_search: false }), /<valor-predictive-search|data-suggestion-panel|--valor-suggestion-heading-size:/);
});

function sizeOptions(mobile, desktop) {
  return Object.fromEntries(Object.keys(sizes).flatMap((key, index) => [
    ["suggestion_" + key + "_px_mobile", typeof mobile === "function" ? mobile(index) : mobile],
    ["suggestion_" + key + "_px", typeof desktop === "function" ? desktop(index) : desktop],
  ]));
}

test("seven roles follow their own ranges on both screens, wrap, scroll and leave room for the end arrow", async (t) => {
  const p = await open(t);
  for (const [mobile, desktop] of [[8, 108], [108, 8], [(i) => 40 + i, (i) => 30 - i], [null, null]]) {
    const options = { ...sizeOptions(mobile, desktop), show_suggestion_arrow: true, arrow_style: "long" };
    await p.setContent(documentHtml(options, { variables: !!mobile, reverse: mobile === 108 }));
    for (const width of [320, 750]) {
      await p.setViewportSize({ width, height: 360 });
      for (const data of [mixed, {}]) {
        await p.evaluate(draw, { html: response(options, data, "Hoodies"), dir: mobile === 108 ? "rtl" : "ltr" });
        const rows = await p.locator("valor-predictive-search").evaluateAll((els, selectors) => els.map((el) => {
          const panel = el.querySelector("[data-suggestion-panel]");
          const find = (key) => el.querySelector(".valor-psearch__" + key);
          const fonts = {};
          for (const [key, name] of Object.entries(selectors)) {
            const node = find(name);
            if (node) fonts[key] = parseFloat(getComputedStyle(node).fontSize);
          }
          const arrow = find("view-all-arrow")?.querySelector("svg")?.getBoundingClientRect();
          const label = find("view-all").firstElementChild.getBoundingClientRect();
          const image = find("image")?.getBoundingClientRect();
          const info = find("product-info")?.getBoundingClientRect();
          const overlap = image && info.top < image.bottom && info.left < image.right && info.right > image.left;
          panel.scrollTop = panel.scrollHeight;
          const overflow = [panel, ...el.querySelectorAll(".valor-psearch__product-title,.valor-psearch__product-price,.valor-psearch__view-all")]
            .filter((node) => node.scrollWidth > node.clientWidth + 1).map((node) => node.className);
          return { fonts, overflow, overlap, scroll: panel.scrollTop,
            arrow: arrow?.width > 0 && (arrow.left >= label.right || arrow.right <= label.left),
            stacked: image && info.top >= image.bottom };
        }), selectors);
        assert.equal(rows.length, 2);
        for (const row of rows) {
          const keys = data === mixed ? ["heading", "text", "product", "price", "compare", "action"] : ["empty", "action"];
          for (const key of keys) {
            const id = "suggestion_" + key + "_px" + (width < 750 ? "_mobile" : "");
            assert.equal(row.fonts[key], options[id] ?? sizes[key], id);
          }
          assert.deepEqual(row.overflow, [], JSON.stringify(row));
          assert.ok(!row.overlap && row.arrow, JSON.stringify(row));
          if (data === mixed) assert.ok(row.scroll > 0);
          if (width === 320 && row.fonts.product === 108) assert.ok(row.stacked);
        }
      }
    }
  }
});

test("independent alignments and dividers follow direction without changing the two dialog frames", async (t) => {
  const p = await open(t);
  const choices = ["left", "center", "right"];
  for (const i of [0, 1, 2]) {
    const options = {};
    controls.forEach((key, j) => { options["suggestion_" + key + "_alignment"] = choices[(i + j) % 3]; });
    const widths = lines.map((key, j) => {
      options["suggestions_" + key + "_line_color"] = "#1574ac";
      return options["suggestions_" + key + "_line_width"] = [0, 1, 10][(i + j) % 3];
    });
    await p.setContent(documentHtml(options));
    for (const dir of ["ltr", "rtl"]) {
      await p.setViewportSize({ width: dir === "ltr" ? 390 : 1280, height: 660 });
      for (const data of [mixed, {}]) {
        await p.evaluate(draw, { html: response(options, data), dir });
        const result = await p.locator("valor-predictive-search").evaluateAll((els) => els.map((el) => {
          const modal = el.closest("dialog");
          const style = (name) => getComputedStyle(el.querySelector(".valor-psearch__" + name));
          const groups = el.querySelector(".valor-psearch__group") ? ["group", "group + .valor-psearch__group"] : [];
          const lines = ["panel", ...groups, "view-all-wrap"];
          const roles = lines.length === 4 ? ["heading", "item--text", "product-title", "view-all"] : ["empty", "view-all"];
          return { frames: modal && [getComputedStyle(modal.querySelector(".valor-search-modal__inner")).borderBottomWidth,
            getComputedStyle(el.querySelector(".valor-search-modal__input")).borderBottomWidth],
            borders: lines.map((s) => [parseFloat(style(s).borderTopWidth), style(s).borderTopColor]),
            align: roles.map((s) => style(s).textAlign) };
        }));
        for (const row of result) {
          if (row.frames) assert.deepEqual(row.frames, ["1px", "1px"]);
          assert.deepEqual(row.borders.map(([w]) => w), [row.frames ? 0 : widths[0], ...(data === mixed ? [0, widths[1]] : []), widths[2]]);
          for (const [w, color] of row.borders) if (w) assert.equal(color, "rgb(21, 116, 172)");
          const keys = data === mixed ? ["heading", "text", "text", "action"] : ["empty", "action"];
          const logical = { left: dir === "rtl" ? "end" : "start", right: dir === "rtl" ? "start" : "end" };
          assert.deepEqual(row.align.map((a) => logical[a] || a), keys.map((k) =>
            ({ left: "start", center: "center", right: "end" })[options["suggestion_" + k + "_alignment"]]));
        }
      }
    }
  }
});

// Leave pending requests answerable after abort, including a late failure.
async function interactive(t, options) {
  const p = await open(t);
  await p.setContent(documentHtml(options));
  await p.evaluate(() => {
    window.calls = [];
    window.submissions = [];
    window.visits = [];
    window.fetch = (url) => new Promise((resolve) => calls.push({ url, resolve }));
    document.addEventListener("submit", (event) => {
      event.preventDefault();
      submissions.push(new FormData(event.target).get("q"));
    });
    document.addEventListener("click", (event) => {
      const link = event.target.closest("a");
      if (link) {
        event.preventDefault();
        visits.push(link.getAttribute("href"));
      }
    });
  });
  await p.addScriptTag({ content: read("assets/predictive-search.js") });
  const modal = read("sections/header.liquid").match(/    if \(searchModal\) \{[\s\S]*?\n    \}/)[0];
  await p.addScriptTag({ content: 'var drawer, searchModal = document.getElementById("ValorSearchModal");\n' + modal });
  return p;
}
async function answer(p, n, html) {
  await p.waitForFunction((i) => calls.length >= i, n);
  await p.evaluate(([i, html]) => calls[i - 1].resolve({ ok: !!html, status: html ? 200 : 503, text: () => html }), [n, html]);
}

const typed = 'Tops & Tee\'s "Blue" <small> &amp;';
const label = "Voir & l'été <tout>";
const panel = "valor-predictive-search";
const input = "input[type=search]";
const status = "[data-suggestion-status]";
const selected = '[aria-selected="true"]';

test("without the action there is no divider or phantom choice and both forms still submit", async (t) => {
  const options = { show_suggestion_action: false, show_suggestion_arrow: true };
  const p = await interactive(t, options);
  for (const [i, id] of ["SearchInput", "ValorSearchInput"].entries()) {
    if (i) await p.locator("[data-search-modal-open]").first().evaluate((btn) => btn.click());
    const host = p.locator(panel).filter({ has: p.locator("#" + id) });
    const field = host.locator(input);
    await field.fill(typed);
    if (!i) await answer(p, 1, response(options, {}, typed));
    await host.locator(".valor-psearch__empty").waitFor();
    assert.equal(await host.locator(".valor-psearch__view-all-wrap,[role=option]").count(), 0);
    assert.equal(await host.locator(status).textContent(), 'No results found for "' + typed + '".');
    await field.press("ArrowDown");
    assert.ok(!(await field.getAttribute("aria-activedescendant")));
    assert.equal(await host.locator("small").count(), 0);
    await field.press("Enter");
    if (!i) await host.locator(".valor-search__submit").click();
  }
  assert.deepEqual(await p.evaluate(() => submissions), [typed, typed, typed]);
  assert.equal(await p.evaluate(() => calls.length), 1);
  assert.doesNotMatch(response(options), /view-all|ValorSuggestion-all/);
});

test("a cached response belongs to each input, with live terms, highlighted choices, dismissal and reset", async (t) => {
  const options = { suggestion_action_text: label + " [terms] / [terms]", show_suggestion_arrow: true };
  const p = await interactive(t, options);
  const own = p.locator(".valor-search__predictive");
  const modal = p.locator("dialog " + panel);
  const field = own.locator(input);
  const name = (term) => label + " " + term + " / " + term;
  await field.fill("hood");
  await answer(p, 1, response(options));
  const button = own.getByRole("option", { name: name("hood"), exact: true });
  await own.locator("[role=option]").first().waitFor();
  assert.equal(await button.count(), 1);
  assert.equal(await own.locator(status).textContent(), "7 results available");
  assert.equal(await own.locator("[role=group]").count(), 4);
  const prices = own.locator(".valor-psearch__product-price");
  assert.deepEqual(await prices.first().locator(".visually-hidden").allTextContents(), ["Sale price", "Regular price"]);
  assert.deepEqual(await prices.evaluateAll((els) => els.map((el) => el.innerText.replace(/Sale price|Regular price|\s/g, ""))),
    ["$20.00$30.00", "From$14.00", "$20.00"]);
  assert.equal(await own.locator("valor-view-event").first().getAttribute("view-event-payload"),
    JSON.stringify({ action: "view", context: "search" }));
  assert.match(await p.evaluate(() => calls[0].url), /^\/en-fi\/search\/suggest\?q=hood&section_id=predictive-search/);
  await field.press("ArrowDown");
  await field.press("Enter");
  assert.deepEqual(await p.evaluate(() => visits), [query.url]);
  await field.press("ArrowUp");
  assert.equal(await button.getAttribute("aria-selected"), "true");
  assert.notEqual(await button.evaluate((el) => getComputedStyle(el).backgroundColor), "rgba(0, 0, 0, 0)");
  await field.press("Enter");
  await field.fill(typed);
  assert.equal(await own.locator(selected).count(), 0);
  assert.deepEqual(await own.locator("[data-suggestion-term]").allTextContents(), [typed, typed]);
  await p.waitForFunction(() => calls.length === 2);
  assert.equal(await own.getByRole("option", { name: name(typed) }).count(), 1);
  await field.press("Enter");
  assert.deepEqual(await p.evaluate(() => submissions), ["hood", typed]);
  await field.fill("hood");
  await p.waitForFunction(() => document.querySelector(".valor-search__predictive").dataset.state === "results");
  await p.locator("[data-search-modal-open]").first().evaluate((btn) => btn.click());
  const other = modal.locator(input);
  await other.fill("hood");
  await modal.getByRole("option", { name: name("hood") }).waitFor();
  assert.equal(await own.getAttribute("data-state"), "idle");
  const ids = await p.locator(panel + " [role=option]").evaluateAll((els) => els.map((el) => el.id));
  assert.equal(new Set(ids).size, 16);
  for (const host of [own, modal]) {
    assert.equal(await host.locator(input).getAttribute("aria-controls"), await host.locator("[role=listbox]").getAttribute("id"));
  }
  await modal.locator("button[type=reset]").click();
  assert.equal(await other.inputValue(), "");
  await other.fill("hood");
  await modal.locator("[role=listbox]").waitFor();
  await p.locator("[data-search-modal-close]").click();
  await modal.locator("[role=listbox]").waitFor({ state: "detached" });
  await field.focus();
  assert.equal(await button.count(), 1);
  assert.equal(await own.locator(status).textContent(), "7 results available");
  assert.equal(await p.evaluate(() => calls.length), 2);
});

test("editing immediately releases the old choice, even before the next request", async (t) => {
  const p = await interactive(t, {});
  const host = p.locator(".valor-search__predictive");
  const field = host.locator(input);
  await field.fill("hood");
  await answer(p, 1, response());
  await host.locator("[role=option]").first().waitFor();
  await field.press("ArrowUp");
  assert.notEqual(await host.locator(selected).evaluate((el) => getComputedStyle(el).backgroundColor), "rgba(0, 0, 0, 0)");
  await field.fill("tee");
  assert.equal(await host.locator(selected).count(), 0);
});

test("a failed request cannot clear a newer list or a reattached form", async (t) => {
  const p = await interactive(t, { suggestion_action_text: label });
  const host = p.locator(".valor-search__predictive");
  const field = host.locator(input);
  await field.fill("late");
  await p.waitForFunction(() => calls.length === 1);
  await field.fill("contact");
  await answer(p, 2, response({ suggestion_action_text: label }, { pages: [page] }, "contact"));
  await host.locator("[role=listbox]").waitFor();
  await answer(p, 1, null);
  assert.equal(await host.getAttribute("data-state"), "results");
  assert.equal(await host.getByRole("option", { name: label, exact: true }).count(), 1);
  assert.equal(await host.locator("[data-suggestion-term]").count(), 0);
  await field.press("ArrowDown");
  await host.evaluate((node) => node.parentElement.append(node));
  assert.equal(await host.locator("[role=option]").count(), 0);
  await field.focus();
  await host.locator("[role=listbox]").waitFor();
  await field.fill("outage");
  assert.equal(await host.getByRole("option", { name: label, exact: true }).count(), 1);
  await answer(p, 3, null);
  await host.locator("[role=listbox]").waitFor({ state: "detached" });
  assert.equal(await host.getAttribute("data-state"), "idle");
  assert.equal(await host.locator(status).textContent(), "");
});

test("an earlier success during the typing pause cannot be shown or cached", async (t) => {
  const p = await interactive(t, {});
  const host = p.locator(".valor-search__predictive");
  const field = host.locator(input);
  await field.fill("old");
  await p.waitForFunction(() => calls.length === 1);
  const old = response({}, { pages: [page] }, "old");
  await field.evaluate((el, html) => {
    el.value = "new";
    el.dispatchEvent(new Event("input"));
    calls[0].resolve({ ok: true, text: () => html });
  }, old);
  assert.equal(await host.locator("[role=option]").count(), 0);
  await answer(p, 2, response({}, {}, "new"));
  await host.locator(".valor-psearch__empty").waitFor();
  await field.fill("old");
  await answer(p, 3, old);
  await host.locator(".valor-psearch__group").waitFor();
  assert.equal(await host.locator(status).textContent(), "1 result available");
});

test("a clamped suggestion keeps its ellipsis, including on narrow screens with larger browser text", async (t) => {
  const p = await open(t);
  const clipped = [];
  for (const alignment of ["left", "center", "right"]) {
    const options = { ...sizeOptions(40, 24), suggestion_text_alignment: alignment,
      show_suggestion_arrow: true, suggestion_action_text: "View [terms]", arrow_style: "long" };
    await p.setContent(documentHtml(options));
    await p.addStyleTag({ content: ":root {font-size: 125%}" });
    for (const dir of ["ltr", "rtl"]) {
      await p.evaluate(draw, { html: response(options, { products: [
        { ...sale, title: "Your Privacy Choices and everything else ".repeat(6) }, { ...sale, title: "Top" },
      ] }, "W".repeat(18)), dir });
      for (const width of [320, 390, 750, 1280]) {
        await p.setViewportSize({ width, height: 480 });
        const rows = await p.locator(panel).evaluateAll((els) => els.map((el) => {
          const [name, short] = el.querySelectorAll(".valor-psearch__product-title");
          const line = parseFloat(getComputedStyle(name).lineHeight);
          const root = el.querySelector("[data-suggestion-panel]");
          const label = el.querySelector(".valor-psearch__view-all");
          return [name.scrollWidth - name.clientWidth, root.scrollWidth - root.clientWidth,
            label.scrollWidth - label.clientWidth, Math.round(name.clientHeight / line), Math.round(short.clientHeight / line)];
        }));
        for (const row of rows) if (row.join() !== "0,0,0,2,1") clipped.push({ alignment, dir, width, row });
      }
    }
  }
  assert.deepEqual(clipped, []);
});

test("plain search works without script, and the standalone page can show a custom action", async (t) => {
  const p = await open(t);
  const options = { suggestion_action_text: "Chercher [terms]" };
  await p.setContent(documentHtml(options));
  await p.evaluate(() => document.getElementById("ValorSearchModal").show());
  const forms = await p.locator(panel + " form").evaluateAll((forms) => forms.map((form) => {
    form.elements.q.value = "tee's & co";
    return [form.getAttribute("action"), new FormData(form).get("q"), form.querySelector("[data-suggestion-panel]").offsetHeight];
  }));
  assert.deepEqual(forms, Array(2).fill([routes.search_url, "tee's & co", 0]));
  await p.setContent(documentHtml(options, { header: false }));
  await p.evaluate(draw, { html: response(options) });
  assert.equal(await p.locator(panel).count(), 1);
  assert.equal(await p.getByRole("option", { name: "Chercher hood", exact: true }).count(), 1);
});

test("each global range changes just its own text in both forms at its own breakpoint", async (t) => {
  const p = await open(t);
  const populated = response(), empty = response({}, {});
  for (const key of Object.keys(sizes)) {
    for (const mobile of [false, true]) {
      const field = "suggestion_" + key + "_px" + (mobile ? "_mobile" : "");
      await p.setContent(documentHtml({ [field]: 40 }));
      for (const width of [390, 1440]) {
        await p.setViewportSize({ width, height: 900 });
        for (const html of [populated, empty]) {
          await p.evaluate(draw, { html });
          const measured = await p.locator(panel).evaluateAll((els, names) => els.map((el) => {
            const values = {};
            for (const [role, name] of Object.entries(names)) {
              const nodes = [...el.querySelectorAll(".valor-psearch__" + name)];
              if (nodes.length) values[role] = nodes.map((node) => node.offsetHeight && parseFloat(getComputedStyle(node).fontSize));
            }
            return values;
          }), selectors);
          assert.equal(measured.length, 2);
          for (const fonts of measured) {
            assert.equal(Object.keys(fonts).length, html === empty ? 2 : 6);
            for (const [role, values] of Object.entries(fonts)) {
              const expected = role === key && mobile === (width < 750) ? 40 : sizes[role];
              assert.deepEqual(values, Array(values.length).fill(expected), [field, width, role].join(" "));
            }
          }
        }
      }
    }
  }
});
