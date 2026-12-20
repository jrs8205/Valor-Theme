const { test, before, after } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const playwright = require("playwright");

// VALOR_BROWSER=webkit|firefox runs the same tests on another engine.
const engine = playwright[process.env.VALOR_BROWSER || "chromium"];

// The country and language picker (snippets/locale-picker.liquid,
// assets/locale-picker.js) with the picker's real stylesheet. The markup
// mirrors the snippet. Where the list opens (upward, as a sheet on phones) is
// in footer-bar.test.cjs and footer.test.cjs.
const root = path.resolve(__dirname, "..");
const read = (...p) => fs.readFileSync(path.join(root, ...p), "utf8");
const pickerCss = read("snippets", "locale-picker.liquid").match(
  /{%-?\s*stylesheet\s*-?%}([\s\S]*?){%-?\s*endstylesheet\s*-?%}/,
)[1];
const css = read("assets", "critical.css") + pickerCss;

let browser;
before(async () => {
  browser = await engine.launch({ headless: true });
});
after(async () => {
  await Promise.race([browser?.close(), new Promise((resolve) => setTimeout(resolve, 5000).unref())]);
});

const COUNTRIES = [
  ["AT", "Austria", "EUR €"],
  ["BE", "Belgium", "EUR €"],
  ["CI", "Côte d’Ivoire", "XOF Fr"],
  ["DK", "Denmark", "DKK kr."],
  ["EE", "Estonia", "EUR €"],
  ["FI", "Finland", "EUR €"],
  ["FR", "France", "EUR €"],
  ["DE", "Germany", "EUR €"],
  ["IS", "Iceland", "ISK kr"],
  ["SE", "Sweden", "SEK kr"],
  ["AX", "Åland Islands", "EUR €"],
];
const LANGUAGES = [
  ["en", "English"],
  ["fi", "Suomi"],
  ["sv", "Svenska"],
];
const option = (position, name, value, text, current) =>
  `<li class="valor-localization__item"><button type="submit" name="${name}" value="${value}" class="valor-localization__link" id="${position}-${value}"${current ? ' aria-current="true"' : ""}><span class="valor-localization__country-name">${text}</span></button></li>`;

function picker(kind, position, { filter = true } = {}) {
  const summary = kind === "country" ? "Finland (EUR €)" : "English";
  const list =
    kind === "country"
      ? `${
          filter
            ? `<div class="valor-localization__filter" data-locale-filter hidden>
                <label class="visually-hidden" for="${position}-filter">Search</label>
                <input class="valor-localization__filter-input" id="${position}-filter" type="search" placeholder="Search" autocomplete="off">
                <button type="button" class="valor-localization__filter-reset hidden" data-locale-filter-reset aria-label="Clear search term">x</button>
              </div>
              <div class="visually-hidden" role="status" data-locale-filter-status data-results-language="en" data-results-one="[count] result available" data-results-other="[count] results available"></div>`
            : ""
        }
        <div class="valor-localization__list-wrapper"><ul class="valor-localization__list valor-localization__list--countries">${COUNTRIES.map(
          ([code, name]) => option(position, "country_code", code, name, code === "FI"),
        ).join("")}</ul></div>`
      : `<ul class="valor-localization__list">${LANGUAGES.map(([code, name]) => option(position, "locale_code", code, name, code === "en")).join("")}</ul>`;
  return `<valor-locale-picker class="valor-localization">
    <form method="post" action="/localization" id="${position}Form" class="valor-localization__form">
      <input type="hidden" name="form_type" value="localization"><input type="hidden" name="_method" value="put">
      <h2 class="visually-hidden" id="${position}Label">${kind}</h2>
      <details class="valor-localization__disclosure">
        <summary class="valor-localization__select" aria-describedby="${position}Label"><span>${summary}</span></summary>
        <div class="valor-localization__panel valor-localization__panel--${kind}">${list}</div>
      </details>
    </form>
  </valor-locale-picker>`;
}

// Opens a page with a country and a language picker. Posts to /localization
// are answered by a page that says what was sent.
async function open(t, { script = true, width = 1200, filter = true } = {}) {
  const context = await browser.newContext({ viewport: { width, height: 800 }, javaScriptEnabled: script });
  const page = await context.newPage();
  const errors = [];
  const posts = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await page.route("http://valor.test/**", async (route) => {
    const request = route.request();
    const url = new URL(request.url());
    if (url.pathname === "/assets/locale-picker.js") {
      return route.fulfill({ contentType: "text/javascript", body: read("assets", "locale-picker.js") });
    }
    if (url.pathname === "/localization") {
      posts.push(Object.fromEntries(new URLSearchParams(request.postData() || "")));
      return route.fulfill({ contentType: "text/html", body: "<title>sent</title>" });
    }
    return route.fulfill({
      contentType: "text/html; charset=utf-8",
      body: `<!doctype html><html lang="en"><head><meta charset="utf-8"><style>:root { --color-foreground: #111111; --color-background: #ffffff; --valor-border-default: #e5e5e5; --valor-border-strong: #111111; --font-body--weight-bold: 700; --style-border-radius-inputs: 4px; } ${css} body { margin: 0; padding: 6rem 2rem; }</style></head><body>
        <a href="#" id="before">Before</a>
        <div style="display: flex; gap: 2rem; justify-content: flex-end">${picker("country", "C", { filter })}${picker("language", "L")}</div>
        <p id="elsewhere" style="margin-top: 30rem">Elsewhere on the page</p>
        <button type="button" id="after">After</button>
        <script>${read("assets", "count-phrase.js")}</script>
        <script src="/assets/locale-picker.js"></script>
      </body></html>`,
    });
  });
  t.after(async () => {
    await context.close();
    assert.deepEqual(errors, [], "no script errors");
  });
  await page.goto("http://valor.test/");
  return { page, posts };
}

const summary = (position) => `#${position}Form summary`;
const isOpen = (page, position) => page.locator(`#${position}Form details`).evaluate((el) => el.open);
const focused = (page) => page.evaluate(() => document.activeElement.id || document.activeElement.tagName);
const shown = (page) =>
  page.evaluate(() =>
    [...document.querySelectorAll("#CForm .valor-localization__link")]
      .filter((el) => el.getClientRects().length > 0)
      .map((el) => el.value),
  );

test("without JavaScript the list opens, an option submits its own value, and the filter stays hidden", async (t) => {
  const { page, posts } = await open(t, { script: false });
  assert.equal(await page.locator("#CForm .valor-localization__panel").isVisible(), false);
  await page.click(summary("C"));
  assert.equal(await page.locator("#C-SE").isVisible(), true);
  assert.equal(
    await page.locator("#CForm [data-locale-filter]").isVisible(),
    false,
    "a filter that cannot filter is not shown",
  );
  await page.click("#C-SE");
  await page.waitForURL("**/localization");
  assert.equal(posts.length, 1);
  assert.equal(posts[0].country_code, "SE");
  assert.equal(posts[0].form_type, "localization");
  assert.equal(posts[0].locale_code, undefined, "only the chosen option's value is sent");
});

test("without JavaScript a language is chosen the same way", async (t) => {
  const { page, posts } = await open(t, { script: false });
  await page.click(summary("L"));
  await page.click("#L-fi");
  await page.waitForURL("**/localization");
  assert.equal(posts[0].locale_code, "fi");
  assert.equal(posts[0].country_code, undefined);
});

test("with the script an option still submits the form itself, by click and by keyboard", async (t) => {
  for (const choose of [
    (page) => page.click("#C-DK"),
    async (page) => {
      await page.locator("#C-DK").focus();
      await page.keyboard.press("Enter");
    },
  ]) {
    const { page, posts } = await open(t);
    await page.click(summary("C"));
    await choose(page);
    await page.waitForURL("**/localization");
    assert.equal(posts[0].country_code, "DK");
  }
});

test("the summary is a keyboard control: Enter opens, Escape closes with focus back on it", async (t) => {
  const { page } = await open(t, { filter: false });
  await page.locator(summary("L")).focus();
  await page.keyboard.press("Enter");
  assert.equal(await isOpen(page, "L"), true);
  await page.keyboard.press("ArrowDown");
  assert.equal(await focused(page), "L-en");
  await page.keyboard.press("Escape");
  assert.equal(await isOpen(page, "L"), false);
  assert.equal(await page.evaluate(() => document.activeElement.tagName), "SUMMARY");
  // Round trip: it opens again.
  await page.keyboard.press("Enter");
  assert.equal(await isOpen(page, "L"), true);
});

test("Escape on a closed picker is left alone, so a dialog around it can still close", async (t) => {
  const { page } = await open(t);
  await page.evaluate(() => {
    window.escapes = 0;
    document.addEventListener("keydown", (event) => {
      if (event.key === "Escape" && !event.defaultPrevented) window.escapes += 1;
    });
  });
  await page.locator(summary("L")).focus();
  await page.keyboard.press("Escape");
  assert.equal(await page.evaluate(() => window.escapes), 1, "the closed picker did not swallow it");
  await page.keyboard.press("Enter");
  await page.keyboard.press("Escape");
  assert.equal(await page.evaluate(() => window.escapes), 1, "the open picker used it to close");
});

test("the arrow keys move through the options and wrap at both ends", async (t) => {
  const { page } = await open(t);
  await page.click(summary("L"));
  const walk = [];
  for (const key of ["ArrowDown", "ArrowDown", "ArrowDown", "ArrowDown", "ArrowUp", "ArrowUp"]) {
    await page.keyboard.press(key);
    walk.push(await focused(page));
  }
  assert.deepEqual(walk, ["L-en", "L-fi", "L-sv", "L-en", "L-sv", "L-fi"]);
});

test("a press elsewhere on the page closes the list; a press inside does not", async (t) => {
  const { page } = await open(t);
  await page.click(summary("C"));
  await page.click("#C-filter");
  assert.equal(await isOpen(page, "C"), true);
  await page.click("#elsewhere");
  assert.equal(await isOpen(page, "C"), false);
});

test("opening one picker closes the other", async (t) => {
  const { page } = await open(t);
  await page.click(summary("C"));
  assert.deepEqual([await isOpen(page, "C"), await isOpen(page, "L")], [true, false]);
  await page.click(summary("L"));
  assert.deepEqual([await isOpen(page, "C"), await isOpen(page, "L")], [false, true]);
  await page.click(summary("C"));
  assert.deepEqual([await isOpen(page, "C"), await isOpen(page, "L")], [true, false]);
});

test("tabbing out of an open picker closes it", async (t) => {
  const { page } = await open(t, { filter: false });
  await page.locator(summary("L")).focus();
  await page.keyboard.press("Enter");
  await page.locator("#L-sv").focus();
  await page.keyboard.press("Tab");
  assert.equal(await focused(page), "after");
  assert.equal(await isOpen(page, "L"), false);
});

test("on a computer the filter takes focus when the list opens; on a phone it does not", async (t) => {
  for (const [width, expected] of [
    [1200, "C-filter"],
    [390, "SUMMARY"],
  ]) {
    const { page } = await open(t, { width });
    await page.click(summary("C"));
    await page.waitForFunction(() => !document.querySelector("#CForm [data-locale-filter]").hidden);
    if (expected === "C-filter") {
      await page.waitForFunction(() => document.activeElement.id === "C-filter");
    } else {
      // Nothing is to happen here: give the opening its time, then look.
      await page.waitForTimeout(300);
    }
    assert.equal(await focused(page), expected, `width ${width}`);
  }
});

test("the filter narrows the countries without caring about accents or case, and says how many match", async (t) => {
  const { page } = await open(t);
  await page.click(summary("C"));
  assert.equal(await page.locator("#CForm [data-locale-filter]").isVisible(), true, "the script shows the filter");
  assert.equal((await shown(page)).length, COUNTRIES.length);
  const status = page.locator("#CForm [data-locale-filter-status]");
  const reset = page.locator("#CForm [data-locale-filter-reset]");
  assert.equal(await reset.isVisible(), false);

  await page.fill("#C-filter", "LAND");
  assert.deepEqual(await shown(page), ["FI", "IS", "AX"]);
  assert.equal(await status.textContent(), "3 results available");
  assert.equal(await reset.isVisible(), true);

  await page.fill("#C-filter", "cote");
  assert.deepEqual(await shown(page), ["CI"], "typed without the accent");
  assert.equal(await status.textContent(), "1 result available");

  await page.fill("#C-filter", "aland");
  assert.deepEqual(await shown(page), ["AX"], "Å is found with a");

  await page.fill("#C-filter", "zzz");
  assert.deepEqual(await shown(page), []);
  assert.equal(await status.textContent(), "0 results available");

  await reset.click();
  assert.equal((await shown(page)).length, COUNTRIES.length);
  assert.equal(await page.inputValue("#C-filter"), "");
  assert.equal(await status.textContent(), "");
  assert.equal(await focused(page), "C-filter");
  assert.equal(await reset.isVisible(), false);
});

test("the arrow keys skip the countries the filter hides", async (t) => {
  const { page } = await open(t);
  await page.click(summary("C"));
  await page.fill("#C-filter", "land");
  const walk = [];
  for (const key of ["ArrowDown", "ArrowDown", "ArrowDown", "ArrowDown"]) {
    await page.keyboard.press(key);
    walk.push(await focused(page));
  }
  assert.deepEqual(walk, ["C-FI", "C-IS", "C-AX", "C-FI"]);
});

test("Enter in the filter does not send the form", async (t) => {
  const { page, posts } = await open(t);
  await page.click(summary("C"));
  await page.fill("#C-filter", "swe");
  await page.keyboard.press("Enter");
  await page.waitForTimeout(200);
  assert.equal(posts.length, 0);
  assert.equal(await isOpen(page, "C"), true);
});

test("closing the list clears the filter, so it opens complete the next time", async (t) => {
  const { page } = await open(t);
  await page.click(summary("C"));
  await page.fill("#C-filter", "swe");
  assert.deepEqual(await shown(page), ["SE"]);
  await page.keyboard.press("Escape");
  await page.click(summary("C"));
  await page.waitForFunction(
    (count) => document.querySelectorAll("#CForm .valor-localization__item:not(.hidden)").length === count,
    COUNTRIES.length,
  );
  assert.equal(await page.inputValue("#C-filter"), "");
  assert.equal((await shown(page)).length, COUNTRIES.length);
});

test("an option is a full-width, left-read row in the theme's text, not a browser button", async (t) => {
  const { page } = await open(t);
  await page.click(summary("L"));
  const style = await page.evaluate(() => {
    const option = document.getElementById("L-fi");
    const panel = option.closest(".valor-localization__panel");
    const s = getComputedStyle(option);
    return {
      fills: Math.round(option.getBoundingClientRect().width) === Math.round(panel.clientWidth),
      border: s.borderTopWidth,
      background: s.backgroundColor,
      align: s.textAlign,
      family: s.fontFamily === getComputedStyle(document.body).fontFamily,
      current: getComputedStyle(document.getElementById("L-en")).fontWeight !== s.fontWeight,
    };
  });
  assert.deepEqual(style, {
    fills: true,
    border: "0px",
    background: "rgba(0, 0, 0, 0)",
    align: "start",
    family: true,
    current: true,
  });
});

test("the summary shows no disclosure triangle", async (t) => {
  const { page } = await open(t);
  assert.equal(await page.locator(summary("C")).evaluate((el) => getComputedStyle(el).listStyleType), "none");
});

test("Escape on an open picker is used up entirely: nothing around it sees the key go down or come up", async (t) => {
  const { page } = await open(t);
  // The header's menu drawer closes on Escape's keyup at the document.
  await page.evaluate(() => {
    window.keys = [];
    for (const type of ["keydown", "keyup"]) {
      document.addEventListener(type, (event) => {
        if (event.key === "Escape") window.keys.push(type);
      });
    }
  });
  await page.locator(summary("L")).focus();
  await page.keyboard.press("Enter");
  assert.equal(await isOpen(page, "L"), true);
  await page.keyboard.press("Escape");
  assert.equal(await isOpen(page, "L"), false);
  assert.deepEqual(await page.evaluate(() => window.keys), [], "the picker closed; the drawer around it stays");
  assert.equal(await page.evaluate(() => document.activeElement.tagName), "SUMMARY");
  // The picker is closed now: the next Escape belongs to whatever is around it.
  await page.keyboard.press("Escape");
  assert.deepEqual(await page.evaluate(() => window.keys), ["keydown", "keyup"]);
});

test("Escape pressed in the picker and released after focus has left it is still not passed on", async (t) => {
  const { page } = await open(t);
  await page.evaluate(() => {
    window.keys = [];
    document.addEventListener("keyup", (event) => {
      if (event.key === "Escape") window.keys.push("keyup");
    });
  });
  await page.click(summary("C"));
  await page.locator("#C-SE").focus();
  await page.keyboard.down("Escape");
  assert.equal(await isOpen(page, "C"), false);
  await page.keyboard.up("Escape");
  assert.deepEqual(await page.evaluate(() => window.keys), []);
});

test("an Escape whose key up never arrives does not cost the next Escape its key up", async (t) => {
  const { page } = await open(t);
  await page.evaluate(() => {
    window.keys = [];
    document.addEventListener("keyup", (event) => {
      if (event.key === "Escape") window.keys.push("keyup");
    });
  });
  await page.click(summary("C"));
  await page.locator("#C-SE").focus();
  // Key down closes the picker; then the window loses focus before key up.
  await page.evaluate(() => {
    document.activeElement.dispatchEvent(
      new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true }),
    );
    window.dispatchEvent(new Event("blur"));
  });
  assert.equal(await isOpen(page, "C"), false);
  await page.keyboard.press("Escape");
  assert.deepEqual(await page.evaluate(() => window.keys), ["keyup"], "the later Escape reaches the page");
});
