const test = require("node:test");
const assert = require("node:assert/strict");
const { schemaOf, read, pixel } = require("./footer-fixture.cjs");
const { sectionPages, checkFields } = require("./section-render.cjs");
const { section, queries, active, documentHtml, filterRoles } = require("./filter-fixture.cjs");

const open = sectionPages(4000, false);
const lines = ["filter_bar_border", "filter_group_line", "filter_heading_line", "filter_sort_line"];
const phone = ".valor-collection__sidebar";
const desktop = "[data-facets-bar]";
function roleSelector(name, small, role, target) {
  if (role === "filter_button") return target;
  if (role === "results_count") return small ? ".valor-" + name + "__count" : ".valor-facets-bar__count";
  return (small ? phone : desktop) + " :is(" + target + ")";
}
const controls = (name, local, query = active, options = {}) =>
  section(name, queries(name, query), { local, ...options });

for (const name of ["collection", "search"]) {
  test(name + " editor offers the count always, opener with either feature and only relevant drawer settings", () => {
    const { settings } = schemaOf("sections/" + name + ".liquid");
    const field = (id) => settings.find((f) => f.id === id);
    const start = settings.indexOf(field("enable_sorting")) + 1;
    const finish = settings.indexOf(field("filter_sort_line_color"));
    assert.ok(finish > start);
    checkFields(name, settings.slice(start, finish + 1));
    for (const f of settings.slice(start, finish + 1)) {
      if (!f.id) continue;
      const id = f.id;
      const gates = [];
      if (id.startsWith("filter_button")) gates.push("section.settings.enable_filtering or section.settings.enable_sorting");
      else if (/^(sort_|filter_sort_)/.test(id)) gates.push("section.settings.enable_sorting");
      else if (!/^(results_count|filter_bar)/.test(id)) gates.push("section.settings.enable_filtering");
      if (id.endsWith("_color") || id.endsWith("_length"))
        gates.push("section.settings." + (id.endsWith("_length") ? lines[0] : id.slice(0, -6)) + "_width > 0");
      assert.equal(f.visible_if, gates.length ? "{{ " + gates.join(" and ") + " }}" : undefined, id);
    }
    for (const key of lines) {
      const w = field(key + "_width"), color = field(key + "_color");
      assert.deepEqual([w.type, w.min, w.max, w.step, w.unit, w.default], ["range", 0, 10, 1, "px", 1]);
      assert.deepEqual([color.type, color.default], ["color", undefined]);
    }
    const length = field("filter_bar_line_length");
    assert.equal(length.default, "page");
    assert.deepEqual(length.options.map((o) => o.value), ["content", "page", "full"]);
  });

  for (const width of [320, 390, 750, 1280]) {
    const small = width < 750;
    const scope = small ? phone : desktop;
    test(name + " " + width + " sized controls wrap and fit the drawer, value list and popovers", async (t) => {
      for (const size of [8, 108]) {
        const p = await open(t, { viewport: { width, height: 900 } });
        const local = { filter_button_text: "Unbrokenwordforfilters & sort", filter_clear_text: "Remove everything" };
        for (const role in filterRoles) {
          local[role + "_px_mobile"] = small ? size : 35;
          if (role !== "filter_button") local[role + "_px"] = small ? 36 : size;
        }
        await p.setContent(documentHtml(controls(name, local, active, { extra: true })));
        await p.addScriptTag({ content: read("assets/collection.js") });
        if (small) {
          await p.click("[data-facets-open]");
          await p.locator(phone).evaluate((el) => el.getAnimations().forEach((a) => a.finish()));
        }
        const css = (selector) => p.locator(selector).first().evaluate((el) => parseFloat(getComputedStyle(el).fontSize));
        for (const [role, [d, target]] of Object.entries(filterRoles)) {
          if (!small && d === null) continue;
          assert.equal(await css(roleSelector(name, small, role, target)), size, role);
        }
        const derived = Math.max(8, size * 12 / (small ? 14 : 15));
        assert.ok(Math.abs(await css(scope + " .valor-facets__price-label") - derived) < 0.01);
        assert.ok(Math.abs(await css(scope + " .valor-facets__price-currency") - Math.max(8, size * (small ? 1 : 14 / 15))) < 0.01);
        if (small) {
          assert.ok(Math.abs(await css(".valor-collection__filter-count") - derived) < 0.01);
          assert.equal((await p.locator("[data-facets-open] svg").boundingBox()).width, size);
        } else assert.equal(await css(".valor-facets-bar__summary-count"), size);
        const groups = p.locator(scope + " details");
        for (const i of small ? [0] : [0, 1, 2, 3]) {
          if (!small) await groups.nth(i).locator("summary").click();
          await p.evaluate(() => new Promise((ok) => requestAnimationFrame(() => requestAnimationFrame(ok))));
          const errors = await p.locator(scope).evaluate((form) => {
            const issues = [];
            if (document.documentElement.scrollWidth > innerWidth) issues.push("page");
            // A positioned panel may use the page margin. The viewport is its outside edge.
            const panel = form.querySelector("details[open] .valor-facets-bar__panel")?.getBoundingClientRect();
            if (panel && (panel.left < 7 || panel.right > innerWidth - 7)) issues.push("panel edge");
            const fields = ".valor-facets__group, summary, label, select, ul, a, .valor-facets-bar__panel, .valor-facets__price-input-wrap";
            for (const el of [form, ...form.querySelectorAll(fields)]) {
              if (!el.getClientRects().length || (!el.matches("summary") && el.closest("details:not([open])"))) continue;
              const b = el.getBoundingClientRect();
              // A native select can ellipsize its closed label. Its box and the form still have to fit.
              const nativeText = el.matches("select") && getComputedStyle(el).textOverflow === "ellipsis"
                && el.value && el.selectedOptions[0].text;
              const available = el === form && panel ? Math.max(el.clientWidth, panel.right - b.left) : el.clientWidth;
              if ((!nativeText && el.scrollWidth > available + 1) || b.left < -1 || b.right > innerWidth + 1)
                issues.push([el.className, el.scrollWidth, el.clientWidth, b.left, b.right, el.closest("details")?.dataset.filter]);
            }
            return issues;
          });
          if (!small) {
            assert.ok(await groups.nth(i).evaluate((el) => el.open));
            await p.keyboard.press("Escape");
          }
          assert.deepEqual(errors, [], size + "px group " + i + " " + JSON.stringify(errors));
        }
        if (small) await p.keyboard.press("Escape");
      }
    });
  }

  test(name + " size defaults, fallbacks and one independent value per role and screen", async (t) => {
    const p = await open(t);
    const local = {};
    let other = 18;
    for (const [role, [d]] of Object.entries(filterRoles)) {
      if (d) local[role + "_px"] = other++;
      local[role + "_px_mobile"] = other++;
    }
    const source = ["configured", "default", "fallback"].map((id) =>
      controls(name, id === "configured" ? local : {}, active, { id })).join("");
    await p.setContent(documentHtml(source));
    await p.locator("valor-collection").last().evaluate((el) => el.removeAttribute("style"));
    for (const width of [390, 1280]) {
      await p.setViewportSize({ width, height: 900 });
      const small = width < 750;
      const expected = {}, custom = {}, selectors = {};
      for (const [role, [d, target, m]] of Object.entries(filterRoles)) {
        if (!small && d === null) continue;
        selectors[role] = roleSelector(name, small, role, target);
        expected[role] = small ? m : d;
        custom[role] = local[role + (small ? "_px_mobile" : "_px")];
      }
      const sizes = await p.locator("valor-collection").evaluateAll((els, selectors) => els.map((el) =>
        Object.fromEntries(Object.entries(selectors).map(([role, selector]) =>
          [role, parseFloat(getComputedStyle(el.querySelector(selector)).fontSize)]))), selectors);
      assert.deepEqual(sizes, [custom, expected, expected]);
    }
  });

  test(name + " bar paint reaches only the chosen edges and follows forced colors", async (t) => {
    const p = await open(t, { viewport: { width: 1280, height: 850 } });
    for (const length of ["content", "page", "full"]) {
      const local = { filter_bar_line_length: length, filter_bar_border_width: 10, filter_bar_border_color: "#227799" };
      await p.setContent(documentHtml(controls(name, local)));
      await p.addStyleTag({ content: ":root { --page-width:900px; --page-margin:32px }" });
      const slot = p.locator(desktop + " .valor-divider").first();
      const y = Math.floor((await slot.boundingBox()).y + 5);
      const ink = "rgb(34, 119, 153)";
      assert.equal(await pixel(p, 640, y), ink);
      for (const x of [1, 1278]) assert.equal(await pixel(p, x, y) === ink, length === "full");
      if (process.env.VALOR_BROWSER === "chromium") {
        await p.emulateMedia({ forcedColors: "active" });
        assert.notEqual(await pixel(p, 640, y), ink);
        await p.emulateMedia({ forcedColors: "none" });
      }
    }
  });

  test(name + " four lines follow the row, width, color and available space in both directions", async (t) => {
    const p = await open(t);
    const cases = [];
    for (const width of [0, 1, 10]) {
      for (const color of ["", "#227799", "rgba(0, 0, 0, 0)"]) {
        for (const length of ["content", "page", "full"]) {
          const local = { filter_bar_line_length: length };
          lines.forEach((key, i) => {
            local[key + "_width"] = [0, 1, 10][([0, 1, 10].indexOf(width) + i) % 3];
            local[key + "_color"] = color;
          });
          cases.push({ local, length, color, width });
        }
      }
    }
    const source = documentHtml(cases.map(({ local }, i) => controls(name, local, active, { id: "line" + i })).join(""));
    await p.setContent(source);
    for (const width of [390, 1280]) {
      await p.setViewportSize({ width, height: 900 });
      for (const dir of ["ltr", "rtl"]) {
        const small = width < 750;
        const measurements = await p.locator("valor-collection").evaluateAll((els, dir) => {
          document.documentElement.dir = dir;
          document.documentElement.style.setProperty("--page-width", dir === "rtl" ? "100%" : "900px");
          document.documentElement.style.setProperty("--page-margin", "32px");
          return els.map((el) => {
            el.style.setProperty("--valor-border-default", "rgb(100, 100, 100)");
            el.style.setProperty("--valor-border-strong", "rgb(20, 20, 20)");
            const rows = [...el.querySelectorAll(".valor-divider")].filter((s) => s.getClientRects().length);
            const edges = [".valor-facets__group", ".valor-facets__header", ".valor-facets__sort-wrap", ".valor-facets__group:last-child"];
            return {
              bars: rows.map((s) => {
                const c = getComputedStyle(s, "::before");
                return [s.offsetHeight, parseFloat(c.height), parseFloat(c.width), c.backgroundColor];
              }),
              drawer: edges.map((selector) => {
                const c = getComputedStyle(el.querySelector(".valor-collection__sidebar " + selector));
                return [parseFloat(c.borderBottomWidth), c.borderBottomColor];
              }),
            };
          });
        }, dir);
        for (const [i, { bars, drawer }] of measurements.entries()) {
          const { length, width: w, color, local } = cases[i];
          const custom = color === "#227799" && "rgb(34, 119, 153)";
          const stroke = custom || "rgb(100, 100, 100)";
          const extent = length === "full" ? width : Math.min(width, dir === "rtl" ? width : 900) - 64;
          assert.deepEqual(bars, Array(small ? name === "search" ? 0 : 2 : 3).fill([w, w, extent, stroke]), dir + " case " + i);
          if (small) {
            assert.deepEqual(drawer.slice(0, 3), lines.slice(1).map((key, j) =>
              [local[key + "_width"], j === 0 && !custom ? "rgb(20, 20, 20)" : stroke]));
            assert.equal(drawer[3][0], 0);
          }
        }
      }
    }
  });

  test(name + " no divider for absent pills, missing controls or sort-only close row", async (t) => {
    const p = await open(t);
    for (const enable_sorting of [true, false]) {
      await p.setContent(documentHtml(controls(name, { enable_sorting, enable_filtering: false }, "")));
      assert.equal(await p.locator(desktop + " .valor-divider").count(), enable_sorting ? 2 : 0);
      if (enable_sorting) {
        await p.setViewportSize({ width: 390, height: 900 });
        assert.equal(await p.locator(".valor-facets__header").evaluate((el) => getComputedStyle(el).borderBottomWidth), "0px");
      }
    }
  });
}

for (const name of ["collection", "search"]) {
  test(name + " opener names include the visible tally only while a filter is active", async (t) => {
    const p = await open(t, { viewport: { width: 390, height: 800 } });
    for (const title of ["", "Pick & sort's"]) {
      for (const query of ["", active]) {
        await p.setContent(documentHtml(controls(name, { filter_button_text: title }, query)));
        const expected = (title || "Filter and sort") + (query ? " 2" : "");
        assert.equal(await p.getByRole("button", { name: expected, exact: true }).count(), 1, expected);
      }
    }
  });
}

test("Search uses result words for the visible count and the heading without controls", async (t) => {
  const p = await open(t);
  for (const count of [1, 14, 0]) {
    const expected = count === 1 ? "1 result available" : count + " results available";
    for (const enabled of [false, true]) {
      const local = { enable_filtering: enabled, enable_sorting: enabled };
      await p.setContent(documentHtml(controls("search", local, active, { count })));
      assert.equal(await p.locator(".valor-search__count").textContent(), expected);
      assert.equal(await p.locator(enabled ? ".valor-facets-bar__count" : ".valor-facets-bar__heading").textContent(), expected);
    }
  }
});
