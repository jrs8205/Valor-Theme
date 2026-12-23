const { test } = require("node:test");
const assert = require("node:assert/strict");
const { read } = require("./footer-fixture.cjs");
const { render, renderString, settings, markup, model, sectionPages } = require("./section-render.cjs");
const { goods, rich } = require("./card-fixture.cjs");
const { sources } = require("./theme-sources.cjs");
const { translate } = require("./storefront-filters.cjs");
const open = sectionPages(5000, false);
const results = "general.search.results_with_count";
const counts = [0, 1, 2, 3, 4, 5, 11, 12, 14, 21, 22, 25, 101, 102, 1000000, 1.5];

test("the countdown setup instruction is translated once and only drawn in the editor", async (t) => {
  const page = await open(t);
  const key = "sections.countdown_timer.editor_info";
  const custom = "Set Tom's <end> & start";
  for (const [design_mode, translations, expected] of [
    [false, {}, []],
    [true, {}, ["Set an end date to start the countdown."]],
    [true, { [key]: custom }, [custom]],
  ]) {
    await page.setContent(markup("countdown-timer", model("countdown-timer"), { request: { design_mode }, translations }));
    assert.deepEqual(await page.locator("[data-countdown-instruction]").allTextContents(), expected);
  }
});

test("group and child calls follow the observed store results, including the missing argument", () => {
  for (const n of [...counts, "1"]) {
    assert.equal(translate(results, { count: n }), n + (Number(n) === 1 ? " result available" : " results available"));
  }
  assert.equal(translate(results, { count: "[count]" }), "[count] results available");
  assert.equal(translate(results + ".one", { count: "[count]" }), "[count] result available");
  assert.equal(translate(results + ".other"), "{{ count }} results available");
  assert.equal(translate(results + ".one", { count: '<b>&"x' }), "&lt;b&gt;&amp;&quot;x result available");
  assert.equal(translate(results + ".few", { count: 3 }, {}, "fi"), "Translation missing: fi." + results + ".few");
  assert.equal(translate(results), "{&quot;one&quot;=&gt;&quot;{{ count }} result available&quot;, &quot;other&quot;=&gt;&quot;{{ count }} results available&quot;}");
  assert.equal(translate("collections.product_count", { count: 1234567 }), "1234567 products");
});

test("cards use independent count groups and a zero review count remains hidden", async (t) => {
  const page = await open(t);
  for (const count of [0, 1, 2, 21]) {
    const product = goods(1)[0];
    product.metafields.reviews.rating_count.value = count;
    const card = render("snippets/product-card.liquid", { settings: { ...settings, ...rich }, product });
    await page.setContent(card + markup("collections", { settings: {} }, { collections: [{ all_products_count: count }] }));
    assert.equal((await page.locator(".valor-collection-card__count").textContent()).trim(), count + (count === 1 ? " product" : " products"));
    const rating = await page.locator(".valor-card__rating-text").allTextContents();
    assert.equal(rating.length, Number(count > 0));
    if (count) assert.ok(rating[0].includes("(" + count + (count === 1 ? " review)" : " reviews)")), rating[0]);
  }
});

test("server counts pass the actual number to the group, including on both facets paths", () => {
  for (const [file, key, count] of [
    ["snippets/facets-bar", results, "results_count"], ["snippets/facets-bar", "collection.product_count", "results_count"],
    ["snippets/collection-card", "collections.product_count", "collection.all_products_count"],
    ["snippets/product-card", "product.review_count", "rating_count"], ["sections/predictive-search", results, "total_results"],
    ["snippets/article-meta", "blog.comments_count", "post.comments_count"], ["sections/article", "blog.comments_count", "article.comments_count"],
  ]) {
    const source = read(file + ".liquid");
    assert.ok(source.includes("'" + key + "' | t: count: " + count), file + " " + key);
    assert.doesNotMatch(source, /render 'count-forms'/, file);
    assert.ok(!source.includes(key + ".one") && !source.includes(key + "_singular"), file);
  }
});

const groups = require("./count-forms.cjs");
const writer = read("snippets/count-forms.liquid");
const codes = Object.keys(groups).join(" ").split(" ");
const shipped = writer.match(/assign shipped = '([^']+)'/)[1].split(",");
const simulated = writer.replace(/assign shipped = '[^']+'/, "assign shipped = '" + codes.join(",").toLowerCase() + "'");
const context = (code) => ({ key: results, name: "results", request: { locale: { iso_code: code } } });

test("server selection follows the dictionary, including the measured Polish and Arabic forms", () => {
  const forms = Object.fromEntries("zero one two few many other".split(" ").map((form) => [form, form]));
  const children = Object.fromEntries(Object.keys(forms).map((form) => [results + "." + form, form]));
  for (const [numbers, pl, ar] of [
    [[0], "zero", "zero"], [[1], "one", "one"], [[2], "few", "two"], [[3, 4], "few", "few"],
    [[5, 10], "many", "few"], [[11, 12, 14, 21, 25, 99, 111], "many", "many"], [[22], "few", "many"],
    [[100, 101, 1000000], "many", "other"], [[102], "few", "other"], [[0.5, 1.5], "other", "other"],
    [["[count]"], "many", "zero"],
  ]) {
    for (const count of numbers) {
      for (const [code, expected] of [["pl", pl], ["ar", ar]]) {
        for (const dictionary of [{ [results]: forms }, children])
          assert.equal(translate(results, { count }, dictionary, code), expected, code + " " + count);
        for (const form of Object.keys(forms))
          assert.equal(translate(results + "." + form, { count: "[count]" }, { [results]: forms }, code), form);
      }
    }
  }
});

test("a missing file uses the English pair and English rules on the server and in the page", async (t) => {
  const page = await open(t);
  const numbers = [1, 0, 2, 21, 101];
  const expected = ["1 result available", "0 results available", "2 results available", "21 results available", "101 results available"];
  for (const code of "ja ko zh-CN zh-TW th vi id ru uk hr lt sl fr pt-BR pl ar fi bad_code".split(" ")) {
    if (shipped.includes(code.toLowerCase())) continue;
    const attrs = renderString(writer, context(code));
    await page.setContent('<html lang="' + code + '"><body><p ' + attrs + '></p></body></html>');
    await page.addScriptTag({ content: read("assets/count-phrase.js") });
    assert.deepEqual(await page.evaluate((values) => values.map((n) =>
      window.ValorCount(document.querySelector("p"), "results", n)), numbers), expected, code);
    assert.deepEqual(numbers.map((count) => translate(results, { count }, {}, code)), expected, code);
  }
  await page.evaluate(() => { Intl.PluralRules = undefined; });
  await page.addScriptTag({ content: read("assets/count-phrase.js") });
  assert.deepEqual(await page.evaluate((values) => values.map((n) =>
    window.ValorCount(document.querySelector("p"), "results", n)), numbers), expected);
});

const shopFiles = [
  ["pl", ["one", "few", "many", "other"], [[1, "one"], [2, "few"], [5, "many"], [21, "many"]]],
  ["ja", ["other"], [[1, "other"]]],
];

test("all server counts let the store choose from its own dictionary", () => {
  for (const [code, categories, examples] of shopFiles) {
    const keys = [results, "collection.product_count", "collections.product_count", "product.review_count", "blog.comments_count"];
    const translations = Object.fromEntries(keys.map((key) => [key, Object.fromEntries(
      categories.map((form) => [form, key + " " + form + " {{ count }}"]),
    )]));
    const extra = { request: { locale: { iso_code: code } }, translations };
    for (const [n, form] of examples) {
      const article = { comments_count: n, comments: [] };
      const product = goods(1)[0];
      product.metafields.reviews.rating_count.value = n;
      const resources = { queries: Array(n).fill({ text: "Coats" }), products: [], collections: [], articles: [], pages: [] };
      const facets = { ...extra, results_count: n, options: {}, results: { filters: [], sort_options: [] } };
      for (const [key, html] of [
        ["blog.comments_count", markup("article", { id: "post", settings: {}, blocks: [] },
          { ...extra, blog: { "comments_enabled?": true }, article, form: {} })],
        ["blog.comments_count", render("snippets/article-meta.liquid", { ...extra, post: article, comments_enabled: true })],
        [results, render("snippets/facets-bar.liquid", { ...facets, is_search: true })],
        ["collection.product_count", render("snippets/facets-bar.liquid", { ...facets, is_search: false })],
        ["collections.product_count", render("snippets/collection-card.liquid", { ...extra, collection: { all_products_count: n } })],
        ["product.review_count", render("snippets/product-card.liquid", { ...extra, settings: { ...settings, ...rich }, product })],
        [results, render("sections/predictive-search.liquid", { ...extra, predictive_search: { performed: true, resources } })],
      ]) {
        const expected = key + " " + form + " " + n;
        assert.ok(html.includes(expected), code + " " + expected);
        assert.doesNotMatch(html, /Translation missing/);
      }
    }
  }
});

test("unregistered dictionaries keep the English rule only on live components", async (t) => {
  const page = await open(t);
  for (const [code, categories] of shopFiles) {
    if (shipped.includes(code)) continue;
    const forms = Object.fromEntries(categories.map((form) => [form, form + " {{ count }}"]));
    const attrs = renderString(writer, { ...context(code), translations: { [results]: forms } });
    await page.setContent('<html lang="' + code + '"><body><p ' + attrs + '></p></body></html>');
    await page.addScriptTag({ content: read("assets/count-phrase.js") });
    const data = await page.evaluate(() => {
      const node = document.querySelector("p");
      return { names: node.getAttributeNames().sort(), language: node.dataset.resultsLanguage,
        answers: [1, 2, 5, 21].map((n) => window.ValorCount(node, "results", n)) };
    });
    assert.deepEqual(data.names, ["data-results-language", "data-results-one", "data-results-other"]);
    assert.equal(data.language, "en");
    assert.deepEqual(data.answers, [code === "pl" ? "one 1" : "1 result available", "other 2", "other 5", "other 21"]);
  }
});

test("the live writer uses each shipped dictionary's language and results", () => {
  for (const language of shipped) {
    const code = codes.find((name) => name.toLowerCase() === language);
    const file = (code === "en" ? "en.default" : code) + ".json";
    const dictionary = JSON.parse(read("locales/" + file));
    const attrs = renderString(writer, { ...context(code), translations: { [results]: dictionary.general.search.results_with_count } });
    assert.doesNotMatch(attrs, /Translation missing/);
    assert.match(attrs, new RegExp('data-results-language="' + code.toLowerCase() + '"'));
  }
});

test("the planned files expose their exact forms and preserve slots and literal text", async (t) => {
  const page = await open(t);
  const examples = {
    pl: [[0, "many"], [1, "one"], [2, "few"], [11, "many"], [22, "few"], [101, "many"], [102, "few"], [1.5, "other"]],
    sl: [[2, "two"], [101, "one"], [3, "few"]], "pt-BR": [[0, "one"]], "pt-PT": [[0, "other"]],
    hr: [[2, "few"]], lt: [[2, "few"]], ro: [[0, "few"]], sk: [[2, "few"]],
    ru: [[21, "one"]], fr: [[0, "one"]], ja: [[1, "other"]],
  };
  for (const [languages, list] of Object.entries(groups)) {
    const categories = list.split(" ");
    for (const code of languages.split(" ")) {
      const ctx = context(code);
      const translations = Object.fromEntries(categories.map((form) =>
        [results + "." + form, form + ' & "2" <x> 1 {{ count }}!']));
      const attrs = renderString(simulated, { ...ctx, translations });
      assert.doesNotMatch(attrs, /Translation missing/);
      assert.ok(attrs.includes('data-results-language="' + code.toLowerCase() + '"'), code);
      await page.setContent('<html lang="en"><body><p ' + attrs + '></p></body></html>');
      await page.addScriptTag({ content: read("assets/count-phrase.js") });
      const answers = await page.evaluate((counts) => {
        const node = document.querySelector("p");
        return [node.getAttributeNames(), counts.map((n) => window.ValorCount(node, "results", n))];
      }, counts);
      assert.deepEqual(answers[0].sort(), [...categories, "language"].map((v) => "data-results-" + v).sort(), code);
      for (const [n, category] of examples[code] || []) {
        assert.equal(answers[1][counts.indexOf(n)], category + ' & "2" <x> 1 ' + n + "!", code + " " + n);
      }
      for (const [i, n] of counts.entries()) {
        const phrase = answers[1][i];
        assert.ok(categories.includes(phrase.split(" ")[0]) && phrase.endsWith(' & "2" <x> 1 ' + n + "!"), phrase);
      }
    }
  }
});

test("unsupported non-English rules and missing forms keep the translated Other", async (t) => {
  const page = await open(t);
  await page.setContent('<p data-results-one="one" data-results-other="n=[count]"></p>');
  await page.addScriptTag({ content: read("assets/count-phrase.js") });
  assert.deepEqual(await page.evaluate(() => {
    function run(code, count) {
      const p = document.querySelector("p");
      p.dataset.resultsLanguage = code;
      return window.ValorCount(p, "results", count);
    }
    const a = [run("pl", 2), run("bad_code", 1), run("zz", 1)];
    Intl.PluralRules = undefined;
    return a.concat(run("fi", 1));
  }), ["n=2", "n=1", "n=1", "n=1"]);
});

test("each component calling the selector loads it wherever its host renders", () => {
  const files = Object.entries(sources);
  const liquid = files.filter(([file]) => file.endsWith(".liquid"))
    .map(([file, source]) => [file, source.replace(/{%-? comment -?%}[\s\S]*?{%-? endcomment -?%}/g, "")]);
  const hosts = new Set();
  for (const [file, js] of files) {
    if (!file.endsWith(".js") || !/\bValorCount\s*\(/.test(js)) continue;
    const tag = js.match(/customElements\.define\(["']([^"']+)/)?.[1];
    assert.ok(tag, file);
    const templates = liquid.filter(([, text]) => new RegExp("<" + tag + "[\\s>]").test(text));
    assert.ok(templates.length, tag);
    for (const [host, text] of templates) {
      hosts.add(host);
      assert.match(text, /render 'count-forms'/, host);
      assert.match(text, /render 'count-script'/, host);
    }
  }
  assert.ok(hosts.size);
  for (const [file, source] of liquid) {
    if (file.startsWith("layout/")) assert.match(source, /{{ content_for_layout }}/, file);
    if (file === "snippets/count-script.liquid") assert.match(source, /type="module".*'count-phrase\.js'/);
    else assert.doesNotMatch(source, /count-phrase\.js/, file);
    if (!hosts.has(file)) assert.doesNotMatch(source, /render 'count-script'/, file);
  }
});

// Keep module tags through the fixture's removal of executable scripts.
function withModules(file, ctx) {
  const source = read(file).replace(/{%-? render 'count-script' -?%}/g, () => read("snippets/count-script.liquid"));
  return renderString(source.replaceAll("<script ", "<fixture-module "), ctx).replaceAll("<fixture-module ", "<script ");
}

test("a page with no timer loads the selector only for a searchable country list", () => {
  for (const [kind, size, expected] of [["language", 10, 0], ["country", 9, 0], ["country", 10, 1]]) {
    const countries = Array.from({ length: size }, (_, i) => ({ name: "Country " + i, currency: { iso_code: "EUR" } }));
    const html = withModules("snippets/locale-picker.liquid", { kind, localization: { available_countries: countries } });
    assert.match(html, /<valor-locale-picker/);
    assert.equal(html.split("count-phrase.js").length - 1, expected);
    assert.equal(html.split("data-locale-filter-status").length - 1, expected);
  }
});

test("the password layout and two timers load the selector once and announce after a tick", async (t) => {
  const page = await open(t);
  const timer = model("countdown-timer");
  Object.assign(timer.settings, { end_date: "2030-07-01", end_time: "00:00", timezone_offset: "+00:00" });
  const section = withModules("sections/countdown-timer.liquid", { section: timer, request: { locale: { iso_code: "en" } } });
  const body = read("layout/password.liquid").split("<body>")[1];
  const html = '<html lang="en"><body>' + renderString(body, { content_for_layout: section.repeat(2) });
  await page.clock.install({ time: new Date("2030-06-30T22:59:59Z") });
  let requests = 0;
  await page.route("https://clock.test/**", (route) => {
    const name = new URL(route.request().url()).pathname.slice(1);
    if (!name) return route.fulfill({ contentType: "text/html", body: html });
    if (!["count-phrase.js", "countdown-timer.js"].includes(name)) return route.abort();
    if (name === "count-phrase.js") requests++;
    const prefix = name === "count-phrase.js" ? "window.loads = (window.loads || 0) + 1;\n" : "";
    return route.fulfill({ contentType: "text/javascript", body: prefix + read("assets/" + name) });
  });
  await page.goto("https://clock.test/");
  await page.clock.runFor(2000);
  assert.deepEqual(await page.locator("[data-countdown-summary]").allTextContents(), Array(2).fill("Promotion ends in 59 minutes."));
  assert.equal(await page.evaluate(() => window.loads), 1);
  assert.equal(requests, 1);
});

for (const state of ["connected", "removed", "expired", "moved", "two timers"]) {
  test("timer before the selector, " + state, async (t) => {
    const page = await open(t);
    const timer = model("countdown-timer");
    Object.assign(timer.settings, { end_date: "2030-07-01", end_time: "00:00", timezone_offset: "+00:00" });
    await page.clock.install({ time: new Date("2030-06-30T22:59:58Z") });
    await page.clock.pauseAt(new Date("2030-06-30T22:59:59Z"));
    const copies = state === "two timers" ? 2 : 1;
    await page.setContent(markup("countdown-timer", timer).repeat(copies) + "<main></main>");
    const loadModule = (asset) => page.addScriptTag({ type: "module",
      url: "data:text/javascript;charset=utf-8," + encodeURIComponent(read("assets/" + asset + ".js")) });
    await loadModule("countdown-timer");
    const first = await page.locator("valor-countdown-timer").first().elementHandle();
    if (state === "removed") await first.evaluate((node) => node.remove());
    if (state === "moved") await first.evaluate((node) => document.querySelector("main").append(node));
    if (state === "expired") await page.clock.fastForward(3601000);
    else await page.clock.runFor(2000);
    const stopped = state === "removed" || state === "expired";
    if (!stopped) assert.deepEqual(await page.locator("[data-countdown-seconds]").allTextContents(), Array(copies).fill("59"));
    await first.evaluate((node) => {
      const update = node.update.bind(node);
      node.updates = 0;
      node.update = () => {
        node.updates++;
        update();
      };
    });
    await loadModule("count-phrase");
    assert.equal(await first.evaluate((node) => node.updates), stopped ? 0 : 1);
    if (stopped) {
      assert.equal(await first.evaluate((node) => node.querySelector("[data-countdown-summary]").textContent), "");
    } else {
      assert.deepEqual(await page.locator("[data-countdown-summary]").allTextContents(), Array(copies).fill("Promotion ends in 59 minutes."));
    }
  });
}

test("two spoken units use the dictionary language, with a comma for English and fallback", async (t) => {
  const page = await open(t);
  const copy = require("../locales/fi.json").sections.countdown_timer;
  const translations = Object.fromEntries(Object.entries(copy).map(([k, v]) => ["sections.countdown_timer." + k, v]));
  await page.setContent(markup("countdown-timer", model("countdown-timer"), { request: { locale: { iso_code: "fi" } }, translations }));
  for (const asset of ["count-phrase", "countdown-timer"]) await page.addScriptTag({ content: read("assets/" + asset + ".js") });
  const summaries = await page.locator("valor-countdown-timer").evaluate((timer) => {
    const read = (language, days = 1, hours = 2) => {
      const copy = timer.cloneNode(true);
      if (language) copy.dataset.dayLanguage = language;
      document.body.append(copy);
      copy.stop();
      copy.updateSummary(days, hours, 0);
      return copy.summaryEl.textContent;
    };
    const texts = [read(), read(null, 0, 0), read("en"), read("bad_code", 2)];
    Intl.ListFormat = undefined;
    return [...texts, read()];
  });
  const comma = "Kampanjaa on jäljellä 1 päivä, 2 tuntia.";
  assert.deepEqual(summaries, ["Kampanjaa on jäljellä 1 päivä ja 2 tuntia.", "Kampanjaa on jäljellä alle minuutti.",
    comma, "Kampanjaa on jäljellä 2 päivää, 2 tuntia.", comma]);
});

test("spoken units keep the count slot, slotless wording, boundaries and unchanged-summary suppression", async (t) => {
  const page = await open(t);
  const timer = model("countdown-timer");
  Object.assign(timer.settings, { days_text: "Dates", end_date: "2030-07-01", end_time: "00:00", timezone_offset: "+00:00" });
  await page.setContent('<html lang="en">' + markup("countdown-timer", timer, { translations: {
    "sections.countdown_timer.day.one": "un jour",
    "sections.countdown_timer.day.other": "jours",
    "sections.countdown_timer.hour.one": "heure {{ count }} $&",
    "sections.countdown_timer.summary": "Fin <&> {{ time }}",
  } }) + "</html>");
  await page.clock.setFixedTime(new Date("2030-06-30T00:00:00Z"));
  for (const asset of ["count-phrase", "countdown-timer"]) await page.addScriptTag({ content: read("assets/" + asset + ".js") });
  const el = page.locator("valor-countdown-timer");
  assert.equal((await el.locator(".valor-countdown__label").first().textContent()).trim(), "Dates");
  const status = el.locator("[data-countdown-summary]");
  for (const [seconds, text] of [[86400, "un jour"], [176460, "jours, heure 1 $&"], [3600, "heure 1 $&"],
    [3599, "59 minutes"], [60, "1 minute"], [59, "under 1 minute"], [0, ""]]) {
    await page.clock.setFixedTime(new Date(Date.parse("2030-07-01T00:00:00Z") - seconds * 1000));
    await el.evaluate((host) => host.update());
    assert.equal(await status.textContent(), text ? "Fin <&> " + text : "");
    if (seconds) assert.equal(await el.evaluate((host) => {
      const observer = new MutationObserver(() => {});
      observer.observe(host.querySelector("[data-countdown-summary]"), { childList: true });
      host.update();
      return observer.takeRecords().length;
    }), 0);
  }
});

for (const query of ["", "country", "country 1"]) {
  test("a late selector updates only the country status for " + JSON.stringify(query), async (t) => {
    const page = await open(t);
    await page.setContent(markup("footer", model("footer")));
    await page.addScriptTag({ content: read("assets/locale-picker.js") });
    const picker = page.locator("valor-locale-picker:has([data-locale-filter-status])");
    await picker.locator("summary").click();
    await picker.locator("input[type=search]").fill(query);
    const list = picker.locator(".valor-localization__list-wrapper");
    const top = await list.evaluate((node) => {
      node.style.cssText = "height:12px;overflow:auto";
      node.scrollTop = 20;
      return node.scrollTop;
    });
    assert.ok(top > 0);
    await page.addScriptTag({ content: read("assets/count-phrase.js") });
    assert.equal(await list.evaluate((node) => node.scrollTop), top);
    const expected = query === "country 1" ? "1 result available" : query ? "10 results available" : "";
    assert.equal(await picker.locator("[data-locale-filter-status]").textContent(), expected);
  });
}

test("each country picker uses its own translated count slot and clears its status", async (t) => {
  const page = await open(t);
  const pickers = ["header", "footer", "footer-bar"].map((name) => markup(name, model(name), {
    translations: {
      [results + ".one"]: name + ' "1" & <ok> {{ count }}',
      [results + ".other"]: name + " {{ count }} of 12",
    },
  }));
  await page.setContent('<html lang="en">' + pickers.join("") + "</html>");
  for (const asset of ["count-phrase", "locale-picker"]) await page.addScriptTag({ content: read("assets/" + asset + ".js") });
  const country = page.locator("valor-locale-picker:has([data-locale-filter-status])");
  assert.equal(await country.count(), 4);
  for (const [i, name] of ["header", "header", "footer", "footer-bar"].entries()) {
    const picker = country.nth(i);
    const status = picker.locator("[data-locale-filter-status]");
    for (const [input, text] of [["zzz", " 0 of 12"], ["country 1", ' "1" & <ok> 1'], ["country", " 10 of 12"], [" ", ""]]) {
      await picker.locator("[data-locale-filter] input").evaluate((node, value) => {
        node.value = value;
        node.dispatchEvent(new Event("input"));
      }, input);
      assert.equal(await status.textContent(), text ? name + text : "");
    }
  }
});

test("script substitutions use bracketed slots in the templates and their readers", () => {
  const scripts = Object.entries(sources).filter(([file]) => file.endsWith(".js")).map(([, js]) => js).join("\n");
  const slots = new Set();
  for (const [file, source] of Object.entries(sources)) {
    if (!file.endsWith(".liquid")) continue;
    for (const [, args] of source.matchAll(/\|\s*t\s*:\s*((?:'[^']*'|"[^"]*"|[^|}%'"\n])+)/g)) {
      for (const [, name, , literal] of args.matchAll(/(\w+)\s*:\s*(['"])(.*?)\2/g)) {
        // These two placeholders are replaced in Liquid before the HTML reaches the browser.
        if (name === "terms" && file === "sections/predictive-search.liquid" ||
            name === "network" && file === "snippets/product-share.liquid") {
          assert.ok(source.includes("replace: '" + literal + "'"), file);
          continue;
        }
        assert.equal(literal, "[" + name + "]", file + " " + name);
        assert.ok(scripts.includes(literal), file + " " + literal);
        slots.add(name);
      }
    }
  }
  assert.deepEqual([...slots].sort(), ["code", "count", "selected", "time", "total"]);
  for (const file of ["assets/cart-page.js", "assets/cart-drawer.js", "assets/product-info.js", "sections/header.liquid"]) {
    assert.doesNotMatch(read(file), /%count%|{{ (?:selected|total|count) }}/);
    assert.ok(read(file).includes("[count]"), file);
  }
});

test("stock and cart numbers stay neutral, including the silent three-digit bubble", async (t) => {
  const page = await open(t);
  const inventory = render("snippets/product-inventory.liquid", {
    variant: { inventory_management: "shopify", inventory_policy: "deny", inventory_quantity: 1 },
    block: { settings: { inventory_threshold: 5, show_inventory_quantity: true } },
  });
  assert.match(inventory, />1 left in stock</);
  for (const count of [0, 1, 99, 100]) {
    await page.setContent('<html dir="rtl">' + markup("header", model("header"), { cart: { item_count: count } }) + "</html>");
    assert.equal((await page.locator("[data-cart-count-text]").textContent()).trim(), "Cart (" + count + ")");
    assert.deepEqual(await page.locator(".valor-cart-count[aria-hidden=true]").allTextContents(),
      count ? [count < 100 ? String(count) : ""] : []);
  }
});
