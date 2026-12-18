const test = require("node:test");
const assert = require("node:assert/strict");
const { writeFileSync } = require("node:fs");
const { tmpdir } = require("node:os");
const { join } = require("node:path");
const { read } = require("./footer-fixture.cjs");
const { sectionPages, renderString } = require("./section-render.cjs");
const { stock, price, sale, context, active, paths, queries, section, documentHtml } = require("./filter-fixture.cjs");

const open = sectionPages(3500, false);
const bar = "[data-facets-bar]";
const drawer = ".valor-collection__sidebar";
const opener = "[data-facets-open]";
const closer = "button[data-facets-close]";
const sort = "[data-collection-sort]";
const pills = 'a[class$="__pill"]';
const clear = 'a[class$="__clear"]';
const group = "[data-facets-bar-group]";
const minimum = "[data-facets-price-min]";
const maximum = "[data-facets-price-max]";
const check = 'input[value="1"]';

// Resolve body reads out of order even if the request was cancelled in the meantime.
async function start(t, name = "collection", width = 1280, query = "", options = {}) {
  const page = await open(t, { viewport: { width, height: 850 } });
  const initial = options.browse ? query : queries(name, query);
  const source = documentHtml(section(name, initial, options));
  await page.route("**/*", (route) => route.fulfill({ contentType: "text/html; charset=utf-8", body: source }));
  await page.goto("https://valor.test" + (options.market || "") + paths[name] + (initial ? "?" + initial : ""));
  await page.evaluate(() => {
    window.calls = [];
    window.log = [];
    window.fetch = (url) => new Promise((resolve, reject) => {
      calls.push({ url: String(url), send: (body) => resolve(new Response(body)), reject });
    });
    const operation = () => {
      const row = [];
      log.push(row);
      return { resolve: (n) => row.push(Number(n)), fail: () => row.push("failed") };
    };
    window.ValorEvents = { afterPageView: (fn) => fn(), searchUpdate: operation, collectionUpdate: operation };
    window.done = 0;
    document.addEventListener("valor:collection:refreshed", () => done++);
    window.layers = [];
    document.addEventListener("valor:overlay:open", (e) => layers.push([e.detail.overlay, !!document.querySelector("[data-drawer-open]")]));
  });
  for (const script of ["collection", "grid-view"]) await page.addScriptTag({ content: read("assets/" + script + ".js") });
  page.params = async (index = 0) => {
    const path = await page.evaluate((i) => calls[i]?.url, index);
    assert.ok(path, "missing request " + index);
    const url = new URL(path, page.url());
    assert.equal(url.searchParams.get("section_id"), "results");
    return url.searchParams;
  };
  page.send = async (i = 0, change = {}) => {
    const params = await page.params(i);
    const assets = '<link rel="stylesheet" href="/assets/collection.css"><script src="/assets/collection.js" defer></script>';
    const body = section(name, params, { ...options, ...change }).replace(/^<div[^>]*>/, (wrapper) => wrapper + assets);
    await page.evaluate(({ i, body }) => calls[i].send(body), { i, body });
    await page.evaluate(() => new Promise(requestAnimationFrame));
  };
  return page;
}

const focused = (p) => p.evaluate(() => document.activeElement.outerHTML.split(">")[0].replace(/\s+/g, " "));
async function focusIs(p, selector) {
  assert.ok(await p.locator(selector).evaluateAll((els) => els.some((el) => el === document.activeElement && el.getClientRects().length)),
    selector + " expected, got " + await focused(p));
}
const countCalls = (p) => p.evaluate(() => calls.length);
const show = (p, label = "Availability") => p.locator(group + " summary").filter({ hasText: label }).click();
const enter = async (el) => { await el.focus(); await el.press("Enter"); };

// Measure a fresh render at every width, before assertions about the new controls.
test("default Collection and Search layouts across the phone and desktop breakpoints", async (t) => {
  const page = await open(t);
  const snapshots = [];
  for (const name of Object.keys(paths)) {
    const cases = { none: { local: { enable_filtering: false, enable_sorting: false } }, closed: {}, group: {}, price: {},
      active: {}, sort: { local: { enable_filtering: false } }, zero: { count: 0 }, plain: { count: 0, noFilters: true } };
    const source = documentHtml(Object.entries(cases).map(([id, options]) =>
      section(name, queries(name, ["active", "price", "zero"].includes(id) ? active + "&" + sale : ""), { id, ...options })).join(""));
    for (const width of [390, 749, 750, 989, 990, 1280, 1440]) {
      await page.setViewportSize({ width, height: 900 });
      await page.setContent(source);
      const rows = await page.locator("valor-collection").evaluateAll((els, phone) => els.map((el) => {
        const id = el.dataset.collectionSectionId;
        if (phone && ["group", "price", "active", "sort", "zero"].includes(id)) el.setAttribute("data-drawer-open", "");
        if (!phone && ["group", "price"].includes(id)) el.querySelectorAll("[data-facets-bar-group]")[id === "price" ? 1 : 0].open = true;
        for (const animation of el.querySelector(".valor-collection__sidebar")?.getAnimations() || []) animation.finish();
        const top = el.getBoundingClientRect().top;
        const box = (e) => {
          if (!e?.getClientRects().length) return null;
          const b = e.getBoundingClientRect(), s = getComputedStyle(e);
          return [b.x, phone && e.closest(".valor-collection__sidebar") ? b.y : b.y - top, b.width, b.height,
            s.fontSize, s.color, s.backgroundColor, s.borderTop, s.borderBottom, e.value ?? e.textContent.trim().replace(/\s+/g, " ")];
        };
        const controls = el.querySelector(phone ? ".valor-collection__sidebar" : "[data-facets-bar]");
        return { id, height: el.offsetHeight, grid: box(el.querySelector(".valor-collection__grid")),
          empty: box(el.querySelector(".valor-collection__empty, .valor-search__status")),
          toolbar: box(el.querySelector(".valor-collection__toolbar--mobile")), opener: box(el.querySelector("[data-facets-open]")),
          view: [...el.querySelectorAll("[data-grid-view-toggle]")].map(box).filter(Boolean),
          controls: phone && !el.hasAttribute("data-drawer-open") ? null : box(controls),
          fields: [...(controls?.querySelectorAll('summary, label:not(.valor-facets__sort-wrap), .valor-facets__sort-label, select, [inputmode], a, button[data-facets-close], [class$="__count"]') || [])]
            .map(box).filter(Boolean) };
      }), width < 750);
      snapshots.push(...rows.map((r) => ({ name, width, ...r })));
    }
  }
  if (process.env.VALOR_FILTER_SNAPSHOT) writeFileSync(join(tmpdir(),
    "valor-filters-" + process.env.VALOR_BROWSER + "-" + process.env.VALOR_FILTER_SNAPSHOT + ".json"), JSON.stringify(snapshots));
  for (const { id, width, controls, opener, view, grid } of snapshots) {
    if (id === "plain") continue;
    assert.equal(!!grid, id !== "zero");
    assert.equal(!!opener, id !== "none" && width < 750);
    assert.equal(view.length, width >= 750 && id === "none" ? 0 : 2);
    if (width >= 750) assert.equal(!!controls, id !== "none");
  }
});

test("one count and one implementation of the forms, values, removal links, price bounds and sort", () => {
  const sections = ["collection", "search"].map((n) => read("sections/" + n + ".liquid"));
  for (const s of sections) {
    assert.equal(s.match(/render 'active-filter-count'/g)?.length, 1);
    assert.equal(s.match(/render 'facets-bar'/g)?.length, 1);
    assert.doesNotMatch(s, /data-facets-open|data-collection-sort|filter\.active_values/);
  }
  const controls = ["facets-bar", "facets"].map((n) => read("snippets/" + n + ".liquid")).join("\n");
  for (const pattern of [/data-collection-sort/g, /type="checkbox"/g, /inputmode="decimal"/g, /render 'swatch-custom-background'/g,
    /data-facets-open/g, /value\.url_to_remove/g]) assert.equal(controls.match(pattern)?.length, 1, String(pattern));
});

for (const name of Object.keys(paths)) {
  test(name + " drawer opens from the keyboard, traps focus and returns it on Escape, overlay and Close", async (t) => {
    const p = await start(t, name, 390);
    await p.locator(drawer + " select").focus();
    assert.equal(await p.locator(drawer + " :focus").count(), 0);
    for (const how of ["Escape", "overlay", "Close"]) {
      await enter(p.locator(opener));
      const dialog = p.getByRole("dialog", { name: /Filter/ });
      assert.equal(await dialog.count(), 1);
      assert.equal(await dialog.evaluate((el) => el.localName), "div");
      assert.equal(await p.locator(opener).getAttribute("aria-expanded"), "true");
      assert.equal(await dialog.getAttribute("aria-modal"), "true");
      await focusIs(p, drawer + " :focus");
      const first = dialog.locator("select").first();
      await first.focus();
      await p.keyboard.press("Shift+Tab");
      await focusIs(p, drawer + " " + maximum);
      await p.keyboard.press("Tab");
      await focusIs(p, drawer + " select");
      if (how === "Escape") await p.keyboard.press("Escape");
      if (how === "Close") await p.locator(closer).click();
      if (how === "overlay") await p.mouse.click(10, 250);
      await focusIs(p, opener);
      assert.equal(await p.locator(opener).getAttribute("aria-expanded"), "false");
      assert.equal(await p.locator("body.valor-collection-drawer-open").count(), 0);
    }
    assert.deepEqual(await p.evaluate(() => layers), Array(3).fill(["filter-drawer", false]));
  });

  test(name + " sort-only drawer has a close button and closes after one successful sort", async (t) => {
    const p = await start(t, name, 390, "", { local: { enable_filtering: false } });
    await p.locator(opener).click();
    assert.equal(await p.locator(closer).count(), 1);
    await p.locator(closer).click();
    await focusIs(p, opener);
    await p.locator(opener).click();
    await p.locator(drawer + " select").selectOption("price-ascending");
    assert.equal(await countCalls(p), 1);
    assert.equal(await p.locator("[data-drawer-open]").count(), 1);
    await p.send();
    await focusIs(p, opener);
    assert.equal(await p.locator("[data-drawer-open]").count(), 0);
  });

  test(name + " sorts once, resets the page and keeps repeated values and query context", async (t) => {
    const p = await start(t, name, 1280, stock + "=1&" + stock + "=0&page=2");
    const selector = bar + " select";
    assert.equal(await p.locator(selector).inputValue(), name === "search" ? "relevance" : "title-ascending");
    await p.locator(selector).focus();
    await p.locator(selector).selectOption("price-ascending");
    const params = await p.params();
    assert.equal(await countCalls(p), 1);
    assert.equal(params.has("page"), false);
    assert.deepEqual(params.getAll(stock), ["1", "0"]);
    assert.equal(params.get("sort_by"), "price-ascending");
    if (name === "search") assert.equal(params.get("type"), "product,page,article");
    await p.send();
    await focusIs(p, selector);
    for (const field of await p.locator(sort).all()) {
      assert.equal(await field.inputValue(), "price-ascending");
      assert.equal(await field.evaluate((el) => el.labels.length), 1);
    }
  });

  test(name + " checks only the active form and restores the same value after reordering", async (t) => {
    const p = await start(t, name, 1280, sale + "&page=2&" + stock + "=0", { extra: true });
    await show(p);
    const field = bar + " input[name='" + stock + "'][value='1']";
    await p.locator(drawer + " " + minimum).evaluate((el) => el.value = "99");
    await p.locator(field).press("Space");
    const q = await p.params();
    assert.deepEqual(q.getAll(stock), ["1", "0"]);
    assert.equal(q.get("sort_by"), "price-ascending");
    assert.ok(!q.has(price + ".gte") && !q.has("page"));
    if (name === "search") assert.deepEqual([...new URLSearchParams(context)].map(([k]) => q.get(k)), ["valor", "product,page,article", "last"]);
    await p.send(0, { reverse: true });
    await focusIs(p, field);
    assert.equal(await p.locator(group + "[open]").count(), 1);
  });

  test(name + " active zero, single removal and filtered empty recovery keep the right destination", async (t) => {
    const p = await start(t, name, 1280, active + "&" + sale, { count: 0 });
    assert.equal(await p.locator(".valor-collection__filter-count").innerText(), "2");
    assert.equal(await p.locator(bar + " input:checked:enabled").count(), 1);
    assert.equal(await p.locator(bar + " input:disabled").count(), 1);
    const links = p.locator(bar + " " + pills);
    assert.equal(await links.count(), 2);
    const one = new URL(await links.first().getAttribute("href"), p.url());
    assert.equal(one.searchParams.get("sort_by"), "price-ascending");
    if (name === "search") assert.equal(one.searchParams.get("q"), "valor");
    assert.equal(one.searchParams.get(price + ".gte"), "0");
    assert.equal(one.searchParams.has(stock), false);
    const reset = new URL(await links.last().getAttribute("href"), p.url());
    assert.equal(reset.searchParams.get(stock), "1");
    assert.equal(reset.searchParams.get("sort_by"), "price-ascending");
    assert.ok(!reset.search.includes("price."));
    const recovery = p.locator(".valor-collection__empty a, .valor-search__status--filtered a");
    const dest = new URL(await recovery.getAttribute("href"), p.url());
    assert.equal(dest.pathname, paths[name]);
    assert.ok(!dest.search.includes("filter.") && !dest.search.includes("sort_by"));
    assert.equal(await p.locator(bar + " " + clear).getAttribute("href"), await recovery.getAttribute("href"));
    if (name === "search") {
      assert.ok(reset.search.includes("type=product%2Cpage%2Carticle"));
      assert.equal(dest.searchParams.get("q"), "valor");
      assert.equal(dest.searchParams.get("options[prefix]"), "last");
      assert.deepEqual(dest.searchParams.get("type")?.split(",").sort(), ["article", "page", "product"]);
    }
    await enter(recovery);
    assert.equal(await countCalls(p), 1);
    await p.send(0, { count: 12, noFilters: true, local: { enable_sorting: false } });
    await focusIs(p, "valor-collection h1");
  });
}

test("breakpoint and removal release the drawer and its lock", async (t) => {
  const p = await start(t, "collection", 749);
  await p.locator(opener).click();
  await p.setViewportSize({ width: 750, height: 800 });
  await p.waitForFunction(() => matchMedia("(min-width:750px)").matches);
  await p.evaluate(() => new Promise(requestAnimationFrame));
  assert.equal(await p.locator(".valor-collection-drawer-open, [data-drawer-open]").count(), 0);
  await p.setViewportSize({ width: 390, height: 800 });
  await p.locator(opener).click();
  await p.locator("valor-collection").evaluate((el) => el.remove());
  assert.equal(await p.locator(".valor-collection-drawer-open, #outside[inert]").count(), 0);
  await p.focus("#outside");
  await focusIs(p, "#outside");
});

test("desktop closes siblings and outside clicks without taking focus, Escape returns to the summary", async (t) => {
  const p = await start(t);
  await show(p);
  await show(p, "Price");
  await p.waitForFunction(() => document.querySelectorAll("[data-facets-bar-group][open]").length === 1);
  await p.focus(bar + " " + minimum);
  await p.keyboard.press("Escape");
  assert.equal(await p.locator(group + "[open]").count(), 0);
  await focusIs(p, group + ":last-child summary");
  await show(p);
  await p.focus("#outside");
  await p.locator("#outside").evaluate((el) => el.click());
  await focusIs(p, "#outside");
  assert.equal(await p.locator(group + "[open]").count(), 0);
});

test("an open popover follows both viewport edges when the groups wrap or move", async (t) => {
  const p = await start(t, "collection", 1280, "", { many: 6 });
  const panel = p.locator(group + "[open] .valor-facets-bar__panel");
  for (const dir of ["ltr", "rtl"]) {
    await p.evaluate((dir) => document.documentElement.dir = dir, dir);
    await show(p);
    for (const pos of ["end", "start", "end"]) {
      await p.locator(".valor-facets-bar__filters").evaluate((el, pos) => {
        el.style.flexBasis = "100%";
        el.style.flexDirection = pos === "end" ? "row-reverse" : "row";
      }, pos);
      await p.setViewportSize({ width: pos === "end" ? 789 : 980, height: 800 });
      await p.evaluate(() => new Promise((ok) => requestAnimationFrame(() => requestAnimationFrame(ok))));
      const { x, width } = await panel.boundingBox();
      assert.ok(x >= 7 && x + width <= p.viewportSize().width - 7, [dir, pos, x, width].join(" "));
    }
    await p.keyboard.press("Escape");
  }
});

test("list zeros, boolean zeros, price values, swatch priority and escaped names in both forms", async (t) => {
  const p = await start(t, "collection", 1280, active + "&filter.v.color=word", { extra: true });
  for (const root of [bar, drawer]) {
    const form = p.locator(root);
    assert.deepEqual(await form.locator("[inputmode]").evaluateAll((els) => els.map((e) =>
      [e.name, e.value, e.inputMode, e.placeholder, e.parentElement.firstElementChild.textContent.trim()])), [
      [price + ".gte", "0.00", "decimal", "0", "$"], [price + ".lte", "50.50", "decimal", "140.00", "$"],
    ]);
    assert.equal(await form.locator('[data-max]').count(), 0);
    assert.ok(await form.locator('[value="two"]').isDisabled());
    assert.ok(await form.locator('[name="filter.v.sale"]').isEnabled());
    assert.equal(await form.locator('[name="filter.v.sale"]').evaluate((e) => e.labels[0].textContent.trim()), "Sale only");
    const swatches = await form.locator('[class$="__swatch"]').evaluateAll((els) => els.map((el) => el.getAttribute("style")));
    assert.match(swatches[0], /#fa0000/);
    assert.match(swatches[1], /gradient/);
    assert.match(swatches[2], /0 128 0/);
    assert.match(swatches[3], /blue/);
    const named = form.locator(pills).last();
    assert.equal((await named.textContent()).trim(), "Tom & Jo's: Tom & Jo's");
    assert.equal(await named.getAttribute("aria-label"), "Remove Tom & Jo's: Tom & Jo's");
  }
  await show(p, "Sale");
  await p.locator(bar + ' [name="filter.v.sale"]').press("Space");
  assert.equal((await p.params()).get("filter.v.sale"), "1");
  await p.send(0, { reverse: true });
  await focusIs(p, bar + ' [name="filter.v.sale"]');
});

test("pills are named links, neighbor survives removal and the last removal reaches the summary", async (t) => {
  const p = await start(t, "collection", 1280, active);
  const links = p.locator(bar + " " + pills);
  const names = await p.locator(bar).getByRole("link").all();
  assert.equal(names.length, 3);
  assert.equal(await p.getByRole("link", { name: /Remove.*Availability: In stock/ }).count(), 1);
  assert.equal(await p.getByRole("link", { name: /Remove.*Price:.*\$0.00.*\$50.50/ }).count(), 1);
  await enter(links.first());
  await p.send();
  await focusIs(p, bar + " " + pills);
  await p.keyboard.press("Enter");
  await p.send(1);
  await focusIs(p, group + ":last-child summary");
});

test("active zero bound alone keeps recovery and clear goes to the count", async (t) => {
  const p = await start(t, "search", 1280, price + ".gte=0", { count: 0 });
  assert.equal(await p.locator(".valor-collection__filter-count").innerText(), "1");
  assert.equal(await p.locator(".valor-search__status--filtered").count(), 1);
  await enter(p.locator(bar + " " + clear));
  await p.send(0, { count: 12 });
  await focusIs(p, ".valor-facets-bar__count");
});

for (const action of ["checkbox", "pill", "clear"]) {
  test("phone " + action + " keeps the drawer while pending and closes to its opener on success", async (t) => {
    const p = await start(t, "collection", 390, active, { count: 0 });
    await p.locator(opener).click();
    const el = p.locator(drawer + " " + { checkbox: check, pill: pills, clear }[action]).first();
    assert.ok(await el.isEnabled());
    await el.press(action === "checkbox" ? "Space" : "Enter");
    assert.equal(await countCalls(p), 1);
    assert.equal(await p.locator("[data-drawer-open]").count(), 1);
    await p.send(0, { count: 9 });
    assert.equal(await p.locator("[data-drawer-open], .valor-collection-drawer-open").count(), 0);
    await focusIs(p, opener);
  });
}

for (const width of [390, 1280]) {
  test(width + " price commit waits 350 ms, keeps scroll and the second field's live draft and selection", async (t) => {
    const phone = width === 390;
    const p = await start(t, "search", width, sale, { many: 9 });
    const root = phone ? drawer : bar;
    const panel = p.locator(phone ? drawer : group + "[open] .valor-facets-bar__panel");
    if (!phone) await p.addStyleTag({ content: ".valor-facets-bar__panel { max-height: 7rem; }" });
    if (phone) await p.locator(opener).click();
    else await show(p, "Price");
    const min = p.locator(root + " " + minimum), max = p.locator(root + " " + maximum);
    await p.clock.install();
    await p.clock.pauseAt(new Date(Date.now() + 2000));
    await min.fill("10");
    await min.press("Tab");
    await p.clock.runFor(349);
    assert.equal(await countCalls(p), 0);
    await p.clock.runFor(1);
    assert.equal((await p.params()).get(price + ".gte"), "10");
    await max.fill("50.");
    await max.evaluate((el) => el.setSelectionRange(1, 2));
    const scroll = await panel.evaluate((el) => {
      el.scrollTop = 90;
      return el.scrollTop;
    });
    assert.ok(scroll > 0);
    await p.clock.resume();
    await p.send();
    await focusIs(p, root + " " + maximum);
    assert.deepEqual(await max.evaluate((el) => [el.value, el.selectionStart, el.selectionEnd]), ["50.", 1, 2]);
    assert.equal(await panel.evaluate((el) => el.scrollTop), scroll);
    await max.press("Enter");
    assert.equal((await p.params(1)).get(price + ".lte"), "50.");
    await p.send(1);
    await focusIs(p, root + " " + maximum);
  });
}

test("Enter and blur commit once, and changing another control cancels the pending price timer", async (t) => {
  const p = await start(t);
  await show(p, "Price");
  const min = p.locator(bar + " " + minimum);
  await min.fill("10");
  await min.press("Enter");
  assert.equal(await countCalls(p), 1);
  await min.press("Tab");
  await p.waitForTimeout(430);
  assert.equal(await countCalls(p), 1);
  await p.send();
  if (!await min.isVisible()) await show(p, "Price");
  await min.fill("15");
  await min.press("Tab");
  await p.locator(bar + " select").selectOption("price-ascending");
  assert.equal((await p.params(1)).get(price + ".gte"), "15");
  await p.send(1);
  await p.waitForTimeout(430);
  assert.equal(await countCalls(p), 2);
});

test("a blurred price cannot fire from a replaced form", async (t) => {
  const p = await start(t);
  await show(p, "Price");
  await p.locator(bar + " " + minimum).fill("10");
  await p.focus(bar + " select");
  await p.locator(bar + " select").selectOption("price-ascending");
  assert.equal((await p.params()).get(price + ".gte"), "10");
  await p.send();
  await p.waitForTimeout(430);
  assert.equal(await countCalls(p), 1);
});

test("focus that moved to the search input keeps the same connected control and typed query", async (t) => {
  const p = await start(t, "search");
  await p.locator(bar + " select").selectOption("price-ascending");
  await p.fill("#SearchInput", "next query");
  await p.evaluate(() => window.original = document.querySelector("#SearchInput"));
  await p.send();
  assert.ok(await p.evaluate(() => original.isConnected && original === document.activeElement && original.value === "next query"));
  await p.locator(bar + " select").selectOption("price-descending");
  await p.focus("#outside");
  await p.send(1);
  await focusIs(p, "#outside");
});

test("number, direction, Back and Forward retain results focus, stored grids and history without filter events", async (t) => {
  const p = await start(t, "collection", 1280, "", { pageLinks: true });
  const button = (view) => '[data-grid-view-toggle="' + view + '"]';
  await p.locator(button("compact")).click();
  await p.setViewportSize({ width: 390, height: 900 });
  await p.locator(button("single")).click();
  const length = await p.evaluate(() => history.length);
  const number = '.valor-pagination__page';
  await enter(p.locator(number).nth(1));
  await p.send();
  await focusIs(p, ".valor-collection__count");
  await p.goBack();
  await p.send(1);
  await focusIs(p, ".valor-collection__count");
  await p.goForward();
  await p.send(2);
  await focusIs(p, ".valor-collection__count");
  await enter(p.locator("a.valor-pagination__link--prev"));
  await p.send(3);
  await focusIs(p, ".valor-collection__count");
  await enter(p.locator("a.valor-pagination__link--next"));
  await p.send(4);
  await focusIs(p, ".valor-collection__count");
  assert.deepEqual(await p.evaluate(() => [history.length, done, log]), [length + 3, 5, []]);
  assert.equal(await p.locator('[data-grid-view-desktop="compact"][data-grid-view-mobile="single"]').count(), 1);
  for (const view of ["compact", "single"]) assert.equal(await p.locator(button(view)).getAttribute("aria-pressed"), "true");
});

test("modified, middle, external and unrelated links stay native", async (t) => {
  const p = await start(t, "collection", 1280, active);
  const events = await p.locator(bar + " " + pills).first().evaluate((el) => {
    const seen = [];
    document.addEventListener("click", (e) => { seen.push(e.defaultPrevented); e.preventDefault(); });
    const click = (opts) => el.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true, ...opts }));
    for (const key of ["ctrlKey", "altKey", "metaKey", "shiftKey"]) click({ [key]: true });
    click({ button: 1 });
    el.href = "https://example.org/";
    click({});
    el.href = "/collections/all";
    el.className = "";
    click({});
    return seen;
  });
  assert.deepEqual(events, Array(7).fill(false));
  assert.equal(await countCalls(p), 0);
});

for (const name of Object.keys(paths)) {
  test(name + " late first response cannot replace newer choices, history, counts or operations", async (t) => {
    const p = await start(t, name);
    const length = await p.evaluate(() => history.length);
    await show(p);
    for (const value of ["1", "0"]) await p.locator(bar + ' input[value="' + value + '"]').press("Space");
    assert.equal(await countCalls(p), 2);
    assert.deepEqual((await p.params(1)).getAll(stock), ["1", "0"]);
    await p.send(1, { count: 8 });
    await p.send(0, { count: 3 });
    assert.deepEqual(await p.evaluate(() => [done, history.length, new URL(location).searchParams.getAll("filter.v.availability"),
      document.querySelector("valor-collection").dataset.resultsCount, log]),
    [1, length + 1, ["1", "0"], "8", [...(name === "search" ? [[12]] : []), ["failed"], [8]]]);
  });
}

test("a superseded failure leaves the newest request loading and never navigates", async (t) => {
  const p = await start(t);
  const initial = p.url();
  for (const value of ["price-ascending", "price-descending"]) await p.locator(bar + " select").selectOption(value);
  await p.evaluate(() => calls[0].reject(new Error("late")));
  await p.waitForTimeout(100);
  assert.equal(p.url(), initial);
  assert.equal(await p.locator(".valor-collection--loading").count(), 1);
  await p.send(1);
  assert.deepEqual(await p.evaluate(() => log), [["failed"], [12]]);
});

test("the latest failed request falls back to its own page without section plumbing", async (t) => {
  const p = await start(t, "search");
  await p.locator(bar + " select").selectOption("price-ascending");
  await p.evaluate(() => calls[0].reject(new Error("offline")));
  await p.waitForURL(/sort_by=price-ascending/);
  const q = new URL(p.url()).searchParams;
  assert.equal(q.get("q"), "valor");
  assert.ok(!q.has("section_id"));
});

test("removal cancels price and in-flight work, reconnect installs document and history handlers once", async (t) => {
  const p = await start(t, "search");
  await p.locator(bar + " select").selectOption("price-ascending");
  await show(p, "Price");
  await p.locator(bar + " " + minimum).fill("12");
  await p.focus("#outside");
  await p.evaluate(() => {
    window.host = document.querySelector("valor-collection");
    host.remove();
    dispatchEvent(new PopStateEvent("popstate"));
  });
  await p.waitForTimeout(430);
  assert.equal(await countCalls(p), 1);
  await p.evaluate(() => document.body.append(host));
  await p.send();
  assert.deepEqual(await p.evaluate(() => [done, log, host.classList.contains("valor-collection--loading")]), [0, [[12], ["failed"]], false]);
  await show(p);
  await p.keyboard.press("Escape");
  assert.equal(await p.locator(group + "[open]").count(), 0);
  await p.evaluate(() => dispatchEvent(new PopStateEvent("popstate")));
  assert.equal(await countCalls(p), 2);
  await p.send(1);
  assert.deepEqual(await p.evaluate(() => [done, log]), [1, [[12], ["failed"]]]);
});

test("a second price edited across the response still commits on blur, once", async (t) => {
  const p = await start(t);
  await show(p, "Price");
  const min = p.locator(bar + " " + minimum), max = p.locator(bar + " " + maximum);
  await min.fill("10");
  await min.press("Enter");
  await max.fill("50.5");
  await p.send();
  await focusIs(p, bar + " " + maximum);
  await p.waitForTimeout(430);
  assert.deepEqual(await p.evaluate(() => [calls.length, done, log]), [1, 1, [[12]]]);
  await max.press("Shift+Tab");
  await p.waitForTimeout(430);
  assert.equal(await countCalls(p), 2);
  assert.equal((await p.params(1)).get(price + ".lte"), "50.5");
  await p.send(1);
  await focusIs(p, bar + " " + minimum);
  await min.press("Tab");
  await p.waitForTimeout(430);
  assert.equal(await countCalls(p), 2);
});

test("quick changes between a group and sort preserve both choices in either order", async (t) => {
  const p = await start(t, "search");
  await show(p);
  await p.locator(bar + " " + check).press("Space");
  await p.locator(bar + " select").selectOption("price-ascending");
  assert.equal((await p.params(1)).get(stock), "1");
  await p.send(1);
  await p.locator(bar + " select").selectOption("price-descending");
  if (!await p.locator(group + "[open]").count()) await show(p);
  await p.locator(bar + ' input[value="0"]').press("Space");
  const params = await p.params(3);
  assert.equal(params.get("sort_by"), "price-descending");
  assert.deepEqual(params.getAll(stock), ["1", "0"]);
  await p.send(3);
  await p.send(0);
  await p.send(2);
  assert.equal(await p.locator(bar + " select").inputValue(), "price-descending");
  assert.equal(await p.locator(bar + " " + pills).count(), 2);
});

test("a shopper who closes the group or moves to Clear while waiting keeps that choice", async (t) => {
  const p = await start(t, "collection", 1280, price + ".gte=0");
  await show(p);
  await p.locator(bar + " " + check).press("Space");
  const summary = p.locator(group + " summary").first();
  await enter(summary);
  await p.send();
  await focusIs(p, group + " summary");
  assert.equal(await p.locator(group + "[open]").count(), 0);
  await enter(p.locator(bar + " " + pills).first());
  await p.focus(bar + " " + clear);
  await p.send(1);
  await focusIs(p, bar + " " + clear);
});

test("a late result cannot reopen a manually dismissed drawer or steal external focus", async (t) => {
  const p = await start(t, "search", 390);
  await enter(p.locator(opener));
  await p.locator(drawer + " " + check).press("Space");
  await p.keyboard.press("Escape");
  await p.focus("#outside");
  await p.send();
  await focusIs(p, "#outside");
  assert.equal(await p.locator("[data-drawer-open], .valor-collection-drawer-open").count(), 0);
});

test("a zero with suggestions keeps both grid switches and the connected search box", async (t) => {
  const p = await start(t, "search", 1280, active, { count: 0, suggestions: true });
  await p.evaluate(() => window.box = document.querySelector("#SearchInput"));
  await enter(p.locator(".valor-search__status--filtered a"));
  await p.send(0, { noFilters: true });
  assert.equal(await p.locator(".valor-search__empty-toolbar [data-grid-view-toggle]").count(), 4);
  assert.equal(await p.locator(".valor-search__list-heading").count(), 1);
  assert.ok(await p.evaluate(() => box.isConnected));
  await focusIs(p, "valor-collection h1");
  await p.goBack();
  await p.send(1);
  assert.equal(await p.locator(".valor-search__list-heading, .valor-search__empty-toolbar").count(), 0);
  assert.equal(await p.locator(".valor-search__status--filtered a").count(), 1);
  assert.ok(await p.evaluate(() => box.isConnected));
});

test("a long selected sort stays inside each layout and keeps its complete name and value", async (t) => {
  const p = await start(t, "collection", 750, sale);
  const title = "A deliberately long sort name ".repeat(20).trim();
  await p.locator(sort).evaluateAll((els, label) => {
    for (const el of els) el.selectedOptions[0].textContent = label;
  }, title);
  for (const width of [750, 390]) {
    const phone = width === 390;
    if (phone) {
      await p.setViewportSize({ width, height: 800 });
      await p.locator(opener).click();
      await p.locator(drawer).evaluate((el) => el.getAnimations().forEach((a) => a.finish()));
    }
    const el = p.locator((phone ? drawer : bar) + " select");
    assert.deepEqual(await el.evaluate((select) => [select.value, select.selectedOptions[0].text]), ["price-ascending", title]);
    const box = await el.boundingBox();
    assert.ok(box.width > 0 && box.x >= 0 && box.x + box.width <= width);
  }
});

test("store whitespace between Liquid tokens keeps one character only after an untrimmed end", () => {
  const values = { label: "Availability", count: 1, cart: { currency: { symbol: "$" } } };
  const heading = `{{ label }}
    {%- if count -%}
      <span class="valor-facets-bar__summary-count">({{ count }})</span>
    {%- endif -%}`;
  assert.equal(renderString(heading, values), 'Availability\n<span class="valor-facets-bar__summary-count">(1)</span>');
  const range = `Price:
    {%- if count -%}
      {{ 3000 | money }}
    {%- else -%}
      {{ 0 | money }}
    {%- endif -%}
    –
    {%- if count -%}
      {{ 10000 | money }}
    {%- endif -%}`;
  assert.equal(renderString(range, values), "Price:$30.00\n–$100.00\n");
  assert.equal(renderString("{% assign n = 1 %}  \n {{- n -}}  {{- n }}"), " 11");
});

const range = price + ".gte=30&" + price + ".lte=100";
const collapsed = async (el) => (await el.textContent()).replace(/\s+/g, " ").trim();

test("an active desktop heading keeps the space before the selected count", async (t) => {
  const p = await start(t, "collection", 1280, stock + "=1");
  assert.equal(await collapsed(p.locator(group + " summary").first()), "Availability (1)");
});

for (const width of [390, 1280]) {
  const root = width === 390 ? drawer : bar;
  test(width + " price pill has the store's exact colon, space and dash", async (t) => {
    const p = await start(t, "collection", width, range);
    if (width === 390) await p.locator(opener).click();
    const pill = p.locator(root + " " + pills);
    assert.equal(await collapsed(pill), "Price: $30.00–$100.00");
    assert.equal(await pill.getAttribute("aria-label"), "Remove Price: $30.00–$100.00");
  });

  test(width + " formatted money stays markup in the price pill and plain text in its name", async (t) => {
    const p = await start(t, "search", width, range, { formatted: true });
    if (width === 390) await p.locator(opener).click();
    const pill = p.locator(root + " " + pills);
    assert.doesNotMatch(await collapsed(pill), /[<>]/);
    assert.doesNotMatch(await pill.getAttribute("aria-label"), /[<>]/);
    assert.equal(await collapsed(pill), "Price & tax: $30.00–$100.00");
    assert.equal(await pill.getAttribute("aria-label"), "Remove Price & tax: $30.00–$100.00");
    assert.deepEqual(await pill.locator("span.money").allTextContents(), ["$30.00", "$100.00"]);
  });
}

// Keep the clock inside the 350 ms window through the release of the mouse.
async function editPrice(p, value) {
  await show(p, "Price");
  await p.locator(bar + " " + minimum).fill(value);
  await p.clock.install();
  await p.clock.pauseAt(new Date(Date.now() + 2000));
}

async function pressAndRelease(p, link) {
  const { x, y, width, height } = await link.boundingBox();
  await p.mouse.move(x + width / 2, y + height / 2);
  assert.ok(await link.evaluate((el) => el.matches(":hover")), "the link must be reachable by mouse");
  await p.mouse.down();
  await p.clock.runFor(100);
  await p.mouse.up();
}

for (const name of Object.keys(paths)) {
  for (const action of ["other pill", "sort", "page", "clear", "recovery", "price pill"]) {
    test(name + " " + action + " during the price delay sends just the intended query", async (t) => {
      const own = action === "price pill";
      const reset = action === "clear" || action === "recovery";
      const laterPage = action === "page" || action === "sort";
      const query = [stock + "=1", sale, own && range, action === "page" && price + ".lte=50", laterPage && "page=2"].filter(Boolean).join("&");
      const p = await start(t, name, 1280, query, { pageLinks: laterPage, count: reset ? 0 : 9 });
      const links = p.locator(bar + " " + pills);
      const target = {
        "other pill": links.first(), "price pill": links.last(), clear: p.locator(bar + " " + clear),
        recovery: p.locator(".valor-collection__empty a, .valor-search__status--filtered a"),
        page: p.locator("a.valor-pagination__link--next"),
      }[action];
      await editPrice(p, own ? "40" : "30");
      if (action === "page") await p.locator(bar + " " + maximum).fill("");
      if (action === "sort") {
        await p.locator(bar + " " + maximum).fill("100");
        await p.focus(bar + " select");
        await p.clock.runFor(100);
        await p.locator(bar + " select").selectOption("price-descending");
      } else {
        if (action === "clear" || own) await p.keyboard.press("Escape");
        await pressAndRelease(p, target);
      }
      assert.equal(await countCalls(p), 1);
      const params = await p.params();
      assert.deepEqual(params.getAll(price + ".gte"), reset || own ? [] : ["30"]);
      assert.deepEqual(params.getAll(price + ".lte"), action === "sort" ? ["100"] : []);
      assert.equal(params.has("page"), false);
      assert.deepEqual(params.getAll(stock), reset || action === "other pill" ? [] : ["1"]);
      assert.equal(params.get("sort_by"), reset ? null : action === "sort" ? "price-descending" : "price-ascending");
      if (name === "search") {
        assert.equal(params.get("q"), "valor");
        assert.equal(params.get("options[prefix]"), "last");
        assert.equal(params.get("type"), reset ? "article,page,product" : "product,page,article");
      }
      await p.clock.runFor(500);
      await p.clock.resume();
      assert.equal(await countCalls(p), 1);
      await p.send(0, { count: 12 });
      assert.equal(await p.locator(bar + " " + minimum).inputValue(), own || reset ? "" : "30.00");
    });
  }

  test(name + " restoring a bound before the delay ends supersedes the first edit", async (t) => {
    const p = await start(t, name, 1280, price + ".gte=10");
    await editPrice(p, "30");
    const min = p.locator(bar + " " + minimum);
    await min.press("Tab");
    await p.clock.runFor(100);
    await min.fill("10.00");
    await p.focus(bar + " select");
    await p.locator(bar + " select").selectOption("price-ascending");
    await p.clock.runFor(500);
    assert.equal(await countCalls(p), 1);
    assert.deepEqual((await p.params()).getAll(price + ".gte"), ["10.00"]);
  });

  test(name + " Back and Forward discard a waiting price and use the exact history query", async (t) => {
    const p = await start(t, name, 1280, stock + "=1");
    await p.evaluate(() => history.pushState({}, "", location.href + "&sort_by=price-ascending"));
    await editPrice(p, "30");
    for (const [i, method] of ["goBack", "goForward"].entries()) {
      if (i) {
        await show(p, "Price");
        await p.locator(bar + " " + minimum).fill("40");
      }
      await p.focus("#outside");
      await p.clock.runFor(100);
      await p[method]();
      await p.clock.runFor(500);
      assert.equal(await countCalls(p), i + 1);
      const params = await p.params(i);
      params.delete("section_id");
      assert.deepEqual([...params], [...new URL(p.url()).searchParams]);
      await p.clock.resume();
      await p.send(i);
      if (!i) await p.clock.pauseAt(new Date(Date.now() + 10000));
    }
  });
}

const countSelector = ".valor-collection__count, .valor-search__count, .valor-facets-bar__count";
const scrollYOf = (p) => p.evaluate(() => scrollY);
async function longPage(p) {
  await p.addStyleTag({ content: `
    html { --valor-sticky-header-height: 72px }
    body::before { content:""; position:fixed; inset:0 0 auto; height:72px; background:white; z-index:5 }
    #outside { margin-top:1000px }
    .valor-collection__grid { min-height:1800px; align-content:start }
    body::after { content:""; display:block; height:900px }
  ` });
}

for (const name of Object.keys(paths)) {
  for (const width of [390, 1280]) {
    const phone = width < 750;
    const scope = phone ? drawer : bar;
    const row = phone ? ".valor-collection__toolbar--mobile" : bar;
    const local = {
      filter_group_px: 25, filter_group_px_mobile: 22, filter_bar_border_width: 7, filter_heading_line_width: 6,
      filter_group_line_width: 4, filter_sort_line_width: 3, filter_price_px: 23, filter_price_px_mobile: 19,
    };

    test(name + " " + width + " page links land below the sticky header, focus the count and keep the first control next", async (t) => {
      const p = await start(t, name, width, "", { pageLinks: true, local });
      await longPage(p);
      let i = 0;
      for (const selector of ['a.valor-pagination__page[href*="page=2"]', "a.valor-pagination__link--prev", "a.valor-pagination__link--next"]) {
        await p.locator(selector).click();
        const y = await scrollYOf(p);
        assert.ok(y > 1800);
        await p.send(i++);
        await focusIs(p, countSelector);
        const box = await p.locator(row).boundingBox();
        assert.ok(Math.abs(box.y - 72) < 1, "instant scroll to " + box.y);
        const first = await p.locator(".valor-collection__grid > :first-child").boundingBox();
        assert.ok(first.y >= box.y + box.height && first.y < 850, "first product at " + first.y);
        await checkStyles(p);
        await p.keyboard.press("Tab");
        await focusIs(p, phone ? opener : group + ":first-of-type summary");
      }
    });

    async function checkStyles(p) {
      const values = await p.locator(scope).evaluate((form) => {
        const css = (selector) => getComputedStyle(form.querySelector(selector));
        const lines = form.matches("[data-facets-bar]") ? [css(".valor-divider").height] :
          [".valor-facets__header", "details", ".valor-facets__sort-wrap"].map((s) => css(s).borderBottomWidth);
        return [css("summary").fontSize, css("[inputmode]").fontSize, ...lines];
      });
      assert.deepEqual(values, phone ? ["22px", "19px", "6px", "4px", "3px"] : ["25px", "23px", "7px"]);
    }

    test(name + " " + width + " selection, sort, price, removal, clear and history preserve scroll and control styles", async (t) => {
      const p = await start(t, name, width, "", { local });
      await longPage(p);
      let i = 0;
      for (const action of ["value", "sort", "price", "remove", "clear", "Back", "Forward"]) {
        const history = ["Back", "Forward"].includes(action);
        if (!history && phone && !await p.locator("[data-drawer-open]").count()) await p.click(opener);
        if (!phone && ["value", "price"].includes(action)) await show(p, action === "value" ? "Availability" : "Price");
        const current = p.locator(scope);
        if (action === "value") await current.locator(check).press("Space");
        if (action === "sort") await current.locator(sort).selectOption("price-ascending");
        if (action === "price") {
          await current.locator(minimum).fill("30");
          await current.locator(minimum).press("Enter");
        }
        if (action === "remove") await enter(current.locator(pills).first());
        if (action === "clear") await enter(current.locator(clear));
        await p.evaluate((y) => scrollTo(0, y), 600 + i * 40);
        const y = await scrollYOf(p);
        if (action === "Back") await p.goBack();
        if (action === "Forward") await p.goForward();
        await p.send(i++);
        assert.equal(await scrollYOf(p), y, action);
        await checkStyles(p);
        if (action === "price" || (!phone && action === "value")) await focusIs(p, scope + " " + (action === "price" ? minimum : check));
        const active = !["clear", "Forward"].includes(action);
        assert.equal(await p.locator(bar + " .valor-divider").count(), active ? 3 : 2);
        assert.equal(await p.locator(scope + " " + clear).count(), +active);
      }
    });
  }
}

for (const name of Object.keys(paths)) {
  test(name + " with controls off focuses the results heading and tabs to the first product", async (t) => {
    const local = { enable_filtering: false, enable_sorting: false };
    const p = await start(t, name, 1280, "", { local, pageLinks: true });
    await longPage(p);
    await p.locator("a.valor-pagination__link--next").click();
    await p.send();
    await focusIs(p, "h2.valor-facets-bar__heading");
    const box = await p.locator(".valor-collection__grid").boundingBox();
    assert.ok(Math.abs(box.y - 72) < 1, "grid at " + box.y);
    await p.keyboard.press("Tab");
    await focusIs(p, ".valor-collection__grid > :first-child a");
  });
}

for (const market of ["", "/en-fi"]) {
  for (const chosen of [false, true]) {
    const path = market + "/search";
    test(path + " pages through " + (chosen ? "a chosen collection" : "all products") + " and focuses the list heading", async (t) => {
      const products = Array.from({ length: 12 }, (_, i) => ({ id: i + 1, title: "Coat " + i, url: "/products/" + i, price: 2000 }));
      const local = { products_per_page: 8 };
      if (chosen) local.empty_state_collection = { title: "Coats", products };
      const p = await start(t, "search", market ? 1280 : 390, "", { browse: true, market, local, fallback: chosen ? [] : products });
      await longPage(p);
      const verify = async (n) => {
        assert.doesNotMatch(await p.locator("body").innerText(), /Liquid error|not paginateable/);
        assert.equal(await p.locator('[aria-current="page"]').textContent(), String(n));
        assert.equal(await p.locator(".valor-search__list-heading").textContent(), chosen ? "Coats" : "Browse our products");
        const cards = p.locator(".valor-card");
        assert.equal(await cards.count(), n === 1 ? 8 : 4);
        assert.match(await cards.first().innerText(), n === 1 ? /Coat 0/ : /Coat 8/);
        const destination = path + "?page=" + (3 - n);
        assert.equal(await p.locator("a.valor-pagination__page").getAttribute("href"), destination);
        assert.equal(await p.locator("a.valor-pagination__link").getAttribute("href"), destination);
      };
      await verify(1);
      await p.locator("a.valor-pagination__link--next").click();
      assert.equal((await p.params()).get("page"), "2");
      await p.send();
      await p.waitForURL("https://valor.test" + path + "?page=2");
      await verify(2);
      await focusIs(p, ".valor-search__list-heading");
      const box = await p.locator(".valor-search__list-heading").boundingBox();
      assert.ok(Math.abs(box.y - 72) < 1, "heading at " + box.y);
      await p.keyboard.press("Tab");
      await focusIs(p, ".valor-search__empty-toolbar button");
    });
  }
}

for (const width of [390, 1280]) {
  test("Search " + width + " keeps the query node, custom recovery and text settings across results and history", async (t) => {
    const phone = width < 750;
    const local = {
      search_field_px: 25, search_field_px_mobile: 19, heading_px: 50, heading_px_mobile: 41,
      resource_title_px: 35, resource_title_px_mobile: 23, resource_title_alignment: "right",
      status_px: 27, status_px_mobile: 20, empty_alignment: "center",
      empty_link_px: 29, empty_link_px_mobile: 18, empty_link_text: "Clear & Jo's <all>",
    };
    const hits = [{ object_type: "page", title: "Contact", url: "/pages/contact" }];
    const p = await start(t, "search", width, active, { local, count: 0, pageLinks: true });
    const recovery = p.locator(".valor-search__status--filtered a");
    const scope = p.locator(phone ? drawer : bar);
    await p.evaluate(() => window.original = document.querySelector("#SearchInput"));
    const verify = async (zero) => {
      assert.ok(await p.evaluate(() => original.isConnected && original === document.querySelector("#SearchInput")));
      const type = (selector) => p.locator(selector).evaluate((el) => getComputedStyle(el).fontSize);
      assert.equal(await type("#SearchInput"), phone ? "19px" : "25px");
      assert.equal(await type("h1"), phone ? "41px" : "50px");
      if (zero) {
        assert.equal(await recovery.textContent(), local.empty_link_text);
        assert.equal(await type(".valor-search__status"), phone ? "20px" : "27px");
        assert.deepEqual(await recovery.evaluate((el) => [getComputedStyle(el).fontSize, getComputedStyle(el).textAlign]),
          [phone ? "18px" : "29px", "center"]);
      } else {
        const title = p.locator(".valor-search__resource-title");
        assert.deepEqual(await title.evaluate((el) => [getComputedStyle(el).fontSize, getComputedStyle(el).textAlign]),
          [phone ? "23px" : "35px", "end"]);
      }
    };
    await verify(true);
    let i = 0;
    for (const action of ["recover", "value", "sort", "price", "remove", "page", "Back", "Forward"]) {
      if (action === "recover") await enter(recovery);
      if (action === "Back") await p.goBack();
      if (action === "Forward") await p.goForward();
      if (action === "page") await p.click("a.valor-pagination__link--next");
      if (["value", "sort", "price", "remove"].includes(action)) {
        if (phone && !await p.locator("[data-drawer-open]").count()) await p.click(opener);
        if (!phone && ["value", "price"].includes(action)) await show(p, action === "value" ? "Availability" : "Price");
        if (action === "value") await scope.locator(check).press("Space");
        if (action === "sort") await scope.locator(sort).selectOption("price-ascending");
        if (action === "price") {
          await scope.locator(minimum).fill("30");
          await scope.locator(minimum).press("Enter");
        }
        if (action === "remove") await enter(scope.locator(pills).last());
      }
      const params = await p.params(i);
      if (action === "recover") {
        assert.equal(params.get("type"), "article,page,product");
        assert.equal(params.get("options[prefix]"), "last");
        assert.equal(params.get("q"), "valor");
        assert.ok(!params.has(stock));
      }
      const zero = action === "price";
      await p.send(i++, zero ? {} : { hits, count: 1 });
      await verify(zero);
    }
    assert.equal(await countCalls(p), i);
  });
}
