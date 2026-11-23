const { test, before, after } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const playwright = require("playwright");

// VALOR_BROWSER=webkit|firefox runs the same tests on another engine.
const engine = playwright[process.env.VALOR_BROWSER || "chromium"];

// Search suggestions (<valor-predictive-search>, assets/predictive-search.js)
// with the real script and stylesheet. The form mirrors
// snippets/header-search.liquid and the responses mirror what
// sections/predictive-search.liquid renders for Shopify's Predictive Search
// API. The layout of the panel is in header-search.test.cjs.
const root = path.resolve(__dirname, "..");
const read = (...p) => fs.readFileSync(path.join(root, ...p), "utf8");
const css = read("assets", "critical.css") + read("assets", "component-predictive-search.css");

let browser;
before(async () => {
  browser = await engine.launch({ headless: true });
});
after(async () => {
  await Promise.race([browser?.close(), new Promise((resolve) => setTimeout(resolve, 5000).unref())]);
});

// The section as Shopify returns it for ?section_id=predictive-search.
function section(term, titles) {
  const count = titles.length;
  const options = titles
    .map(
      (
        title,
        i,
      ) => `<li id="ValorSuggestion-product-${i + 1}" class="valor-psearch__item-wrap" role="option" aria-selected="false">
        <a href="/products/${title.toLowerCase().replace(/\s+/g, "-")}" class="valor-psearch__item valor-psearch__item--product" tabindex="-1"><span class="valor-psearch__product-title">${title}</span></a>
      </li>`,
    )
    .join("");
  return `<div id="shopify-section-predictive-search" class="shopify-section">
    <div class="valor-psearch__results" role="listbox" data-suggestion-count="${count}">
      ${
        count === 0
          ? `<p class="valor-psearch__empty">No results found for “${term}”.</p>`
          : `<div class="valor-psearch__group"><h3 class="valor-psearch__heading">Products</h3><ul class="valor-psearch__list" role="group">${options}</ul></div>`
      }
      <div class="valor-psearch__view-all-wrap">
        <button type="submit" id="ValorSuggestion-all" class="valor-psearch__view-all" tabindex="-1" role="option" aria-selected="false"><span>View all results for <strong><span data-suggestion-term>${term}</span></strong></span></button>
      </div>
    </div>
    <span class="visually-hidden" data-suggestion-summary>${count === 0 ? `No results found for “${term}”.` : `${count} results`}</span>
  </div>`;
}

function form(id) {
  return `<valor-predictive-search class="valor-psearch" id="${id}" data-suggest-url="/search/suggest" data-section-id="predictive-search" data-loading-text="Loading...">
    <form action="/search" method="get" role="search">
      <input id="${id}-input" type="search" name="q" value="" role="combobox" aria-expanded="false" aria-controls="${id}-input-suggestions" aria-haspopup="listbox" aria-autocomplete="list" autocomplete="off">
      <button type="reset" aria-label="Clear" hidden>x</button>
      <div class="valor-psearch__panel" data-suggestion-panel>
        <div class="valor-psearch__loading" aria-hidden="true"><span class="valor-psearch__spinner"></span></div>
        <div data-suggestion-results></div>
      </div>
      <span class="visually-hidden" data-suggestion-status role="status" aria-live="polite"></span>
    </form>
  </valor-predictive-search>`;
}

// replies: term → { titles, status, body, hold }. Unlisted terms answer at
// once with one product named after the term. hold: the answer waits until
// the test calls release(term), so a test decides when a request ends instead
// of racing a timer; a busy machine cannot make it end early or late.
async function open(t, { replies = {}, forms = 1, events = false } = {}) {
  const held = {};
  const page = await browser.newPage({ viewport: { width: 900, height: 700 } });
  const errors = [];
  const requests = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await page.route("http://valor.test/**", async (route) => {
    const url = new URL(route.request().url());
    if (url.pathname === "/assets/predictive-search.js") {
      return route.fulfill({ contentType: "text/javascript", body: read("assets", "predictive-search.js") });
    }
    if (url.pathname === "/search/suggest") {
      const term = url.searchParams.get("q");
      requests.push(Object.fromEntries(url.searchParams));
      const reply = replies[term] || { titles: [`${term} tee`] };
      if (reply.hold) await new Promise((resolve) => (held[term] = held[term] || []).push(resolve));
      if (reply.status) return route.fulfill({ status: reply.status, body: "error" }).catch(() => {});
      if (reply.body !== undefined) {
        return route.fulfill({ contentType: "text/html; charset=utf-8", body: reply.body }).catch(() => {});
      }
      return route
        .fulfill({ contentType: "text/html; charset=utf-8", body: section(term, reply.titles) })
        .catch(() => {});
    }
    if (url.pathname.startsWith("/products/") || url.pathname === "/search") {
      return route.fulfill({ contentType: "text/html", body: `<title>${url.pathname}${url.search}</title>` });
    }
    return route.fulfill({
      contentType: "text/html; charset=utf-8",
      body: `<!doctype html><html><head><meta charset="utf-8"><style>${css}</style></head><body>
        <script>
          window.__log = []; window.__errors = [];
          const original = console.error; console.error = (...a) => { window.__errors.push(a.map(String).join(" ")); original(...a); };
          ${
            events
              ? `window.ValorEvents = { searchUpdate(el, detail) { const entry = { query: detail.query }; window.__log.push(entry);
                  return { resolve(count) { entry.resolved = count; }, fail(error) { if (entry.resolved === undefined && !entry.failed) entry.failed = String(error && error.name); } }; } };`
              : ""
          }
        </script>
        ${Array.from({ length: forms }, (_, i) => form(`s${i + 1}`)).join("")}
        <a href="#" id="elsewhere">Elsewhere</a>
        <script src="/assets/predictive-search.js"></script>
      </body></html>`,
    });
  });
  t.after(async () => {
    await page.close();
    assert.deepEqual(errors, [], "no script errors");
  });
  await page.goto("http://valor.test/");
  // Lets the held answer to a term go. Waits for its request first: typing is
  // debounced, so the request may not have left yet.
  const release = async (term) => {
    const deadline = Date.now() + 5000;
    while (!(held[term] && held[term].length)) {
      if (Date.now() > deadline) throw new Error(`no request for "${term}" is waiting`);
      await new Promise((resolve) => setTimeout(resolve, 10));
    }
    held[term].shift()();
  };
  return { page, requests, release };
}

const state = (page, id = "s1") => page.locator(`#${id}`).getAttribute("data-state");
const settled = (page, expected, id = "s1") =>
  page.waitForFunction(({ id, expected }) => document.getElementById(id).dataset.state === expected, { id, expected });
const titles = (page, id = "s1") => page.locator(`#${id} .valor-psearch__product-title`).allTextContents();
// Types text into a form's field: the field takes the focus and gets the
// letters one by one, each with its input event, all inside the page in one
// go. Keys sent from here one at a time would leave it to the machine how
// long the gap between two of them is, and a gap longer than the element's
// typing pause rightly sends a request of its own: with every test file
// running at once that happened now and then.
const type = (page, text, id = "s1") =>
  page.evaluate(
    ({ id, text }) => {
      const input = document.getElementById(`${id}-input`);
      input.focus();
      for (const letter of text) {
        input.value += letter;
        input.dispatchEvent(new InputEvent("input", { bubbles: true, data: letter, inputType: "insertText" }));
      }
    },
    { id, text },
  );

test("before any typing the panel is closed", async (t) => {
  const { page, requests } = await open(t);
  assert.equal(await state(page), "idle");
  assert.equal(await page.locator(".valor-psearch__panel").isVisible(), false);
  assert.equal(await page.locator("#s1-input").getAttribute("aria-expanded"), "false");
  assert.equal(requests.length, 0);
});

test("typing sends one request, after a pause, to the store's suggest address with the section and resource types", async (t) => {
  const { page, requests } = await open(t);
  await type(page, "shoe");
  await settled(page, "results");
  assert.equal(requests.length, 1, "four fast keystrokes, one request");
  assert.equal(requests[0].q, "shoe");
  assert.equal(requests[0].section_id, "predictive-search");
  assert.equal(requests[0]["resources[type]"], "product,collection,page,article,query");
  assert.equal(requests[0]["resources[limit]"], "4");
  assert.equal(requests[0]["resources[options][unavailable_products]"], "hide");
  assert.deepEqual(await titles(page), ["shoe tee"]);
  assert.equal(await page.locator(".valor-psearch__panel").isVisible(), true);
  assert.equal(await page.locator("#s1-input").getAttribute("aria-expanded"), "true");
});

test("the status region announces loading and then the result count", async (t) => {
  const { page, release } = await open(t, { replies: { shoe: { titles: ["Shoe A", "Shoe B"], hold: true } } });
  await type(page, "shoe");
  await settled(page, "loading");
  assert.equal(await page.locator("[data-suggestion-status]").textContent(), "Loading...");
  await release("shoe");
  await settled(page, "results");
  assert.equal(await page.locator("[data-suggestion-status]").textContent(), "2 results");
});

test("a slow answer to an earlier term never replaces the answer to the latest term", async (t) => {
  const { page, release } = await open(t, {
    replies: { sh: { titles: ["OLD"], hold: true }, shoe: { titles: ["NEW"] } },
  });
  await type(page, "sh");
  await settled(page, "loading");
  await type(page, "oe");
  await settled(page, "results");
  assert.deepEqual(await titles(page), ["NEW"]);
  // Only now does the answer to "sh" come back.
  await release("sh");
  await page.waitForTimeout(200);
  assert.deepEqual(await titles(page), ["NEW"], "the late answer for 'sh' is dropped");
  assert.equal(await state(page), "results");
  assert.deepEqual(await page.evaluate(() => window.__errors), [], "a cancelled request is not an error");
});

test("a term that was answered before is served from memory", async (t) => {
  const { page, requests } = await open(t);
  await type(page, "shoe");
  await settled(page, "results");
  await page.locator("#s1-input").fill("");
  await settled(page, "idle");
  await type(page, "shoe");
  await settled(page, "results");
  assert.equal(requests.filter((request) => request.q === "shoe").length, 1);
  assert.deepEqual(await titles(page), ["shoe tee"]);
});

test("two search forms on one page share what was already answered", async (t) => {
  const { page, requests } = await open(t, { forms: 2 });
  await type(page, "shoe", "s1");
  await settled(page, "results", "s1");
  await type(page, "shoe", "s2");
  await settled(page, "results", "s2");
  assert.equal(requests.length, 1);
  assert.deepEqual(await titles(page, "s2"), ["shoe tee"]);
});

test("a failed request closes the panel and leaves no old results behind", async (t) => {
  const { page } = await open(t, { replies: { shoes: { status: 500 } } });
  await type(page, "shoe");
  await settled(page, "results");
  await type(page, "s");
  await settled(page, "idle");
  assert.deepEqual(await titles(page), [], "the results for 'shoe' are gone");
  assert.equal(await page.locator(".valor-psearch__panel").isVisible(), false);
  assert.equal(await page.locator("#s1-input").inputValue(), "shoes", "the typed term stays");
  assert.equal((await page.evaluate(() => window.__errors)).length, 1, "the failure is logged once");
  // The plain search still works.
  await page.locator("#s1-input").press("Enter");
  await page.waitForURL("**/search?q=shoes");
});

test("a failed term is asked again the next time, not remembered as empty", async (t) => {
  const replies = { shoes: { status: 500, hold: true } };
  const { page, requests, release } = await open(t, { replies });
  await type(page, "shoes");
  await settled(page, "loading");
  await release("shoes");
  await settled(page, "idle");
  delete replies.shoes;
  await page.locator("#s1-input").fill("shoe");
  await settled(page, "results");
  await type(page, "s");
  await page.waitForFunction(
    () => document.querySelector(".valor-psearch__product-title")?.textContent === "shoes tee",
  );
  assert.equal(requests.filter((request) => request.q === "shoes").length, 2);
});

test("a term with no matches shows the no-results text and says so", async (t) => {
  const { page } = await open(t, { replies: { zzz: { titles: [] } } });
  await type(page, "zzz");
  await settled(page, "empty");
  assert.equal(await page.locator(".valor-psearch__empty").isVisible(), true);
  assert.match(await page.locator("[data-suggestion-status]").textContent(), /No results found/);
  assert.equal(await page.locator("#s1-input").getAttribute("aria-expanded"), "true");
});

test("the arrow keys walk the options, wrap at both ends and tell the input which option is active", async (t) => {
  const { page } = await open(t, { replies: { shoe: { titles: ["Shoe A", "Shoe B"] } } });
  await type(page, "shoe");
  await settled(page, "results");
  const active = () =>
    page.evaluate(() => ({
      selected: [...document.querySelectorAll('[role="option"][aria-selected="true"]')].map((el) => el.id),
      descendant: document.getElementById("s1-input").getAttribute("aria-activedescendant"),
    }));
  assert.deepEqual(await active(), { selected: [], descendant: "" });
  const walk = [];
  for (const key of ["ArrowDown", "ArrowDown", "ArrowDown", "ArrowDown", "ArrowUp", "ArrowUp"]) {
    await page.keyboard.press(key);
    const now = await active();
    assert.deepEqual(now.selected, [now.descendant], "exactly one option is selected, and it is the active descendant");
    walk.push(now.descendant);
  }
  assert.deepEqual(walk, [
    "s1-input-ValorSuggestion-product-1",
    "s1-input-ValorSuggestion-product-2",
    "s1-input-ValorSuggestion-all",
    "s1-input-ValorSuggestion-product-1",
    "s1-input-ValorSuggestion-all",
    "s1-input-ValorSuggestion-product-2",
  ]);
  assert.equal(await page.evaluate(() => document.activeElement.id), "s1-input", "focus stays in the input");
});

test("ArrowUp with nothing selected starts from the last option", async (t) => {
  const { page } = await open(t, { replies: { shoe: { titles: ["Shoe A", "Shoe B"] } } });
  await type(page, "shoe");
  await settled(page, "results");
  await page.keyboard.press("ArrowUp");
  assert.equal(await page.locator("#s1-input").getAttribute("aria-activedescendant"), "s1-input-ValorSuggestion-all");
});

test("Enter on a product option opens that product", async (t) => {
  const { page } = await open(t, { replies: { shoe: { titles: ["Shoe A", "Shoe B"] } } });
  await type(page, "shoe");
  await settled(page, "results");
  await page.keyboard.press("ArrowDown");
  await page.keyboard.press("ArrowDown");
  await page.keyboard.press("Enter");
  await page.waitForURL("**/products/shoe-b");
});

test("Enter with no option selected, and on the search-for option, both run the search", async (t) => {
  for (const keys of [[], ["ArrowUp"]]) {
    const { page } = await open(t, { replies: { shoe: { titles: ["Shoe A"] } } });
    await type(page, "shoe");
    await settled(page, "results");
    for (const key of keys) await page.keyboard.press(key);
    await page.keyboard.press("Enter");
    await page.waitForURL("**/search?q=shoe");
  }
});

for (const [name, typed] of [
  ["an empty field", ""],
  ["a field with spaces only", "   "],
]) {
  test(`Enter in ${name} sends no search and stays on the page; a term typed after it still searches`, async (t) => {
    const { page, requests } = await open(t);
    await page.evaluate(() => {
      window.__submits = [];
      document.querySelector("#s1 form").addEventListener("submit", (event) => {
        window.__submits.push(event.defaultPrevented);
      });
    });
    await page.locator("#s1-input").focus();
    if (typed) await type(page, typed);
    await page.keyboard.press("Enter");
    assert.deepEqual(await page.evaluate(() => window.__submits), [true], "the form's submit was stopped");
    assert.equal(page.url(), "http://valor.test/", "the shopper is still on the page");
    assert.equal(requests.length, 0, "and no suggestions were asked for");
    assert.equal(await page.evaluate(() => document.activeElement.id), "s1-input", "with the focus in the field");
    await type(page, "shoe");
    await settled(page, "results");
    await page.keyboard.press("Enter");
    await page.waitForURL(/\/search\?q=(\+|%20)*shoe$/);
  });
}

test("typing more keeps the old results on screen, dimmed, until the new ones arrive", async (t) => {
  const { page, release } = await open(t, { replies: { shoes: { titles: ["Shoes X"], hold: true } } });
  await type(page, "shoe");
  await settled(page, "results");
  await type(page, "s");
  await settled(page, "loading");
  assert.deepEqual(await titles(page), ["shoe tee"]);
  assert.equal(await page.locator(".valor-psearch__loading").isVisible(), false, "no spinner jumps in above results");
  assert.equal(
    await page.evaluate(() => document.querySelector('[role="option"][aria-selected="true"]')),
    null,
    "no option stays selected in results that are about to change",
  );
  await release("shoes");
  await settled(page, "results");
  assert.deepEqual(await titles(page), ["Shoes X"]);
});

test("the first search shows the spinner while it loads", async (t) => {
  const { page, release } = await open(t, { replies: { shoe: { titles: ["Shoe A"], hold: true } } });
  await type(page, "shoe");
  await settled(page, "loading");
  assert.equal(await page.locator(".valor-psearch__loading").isVisible(), true);
  await release("shoe");
  await settled(page, "results");
  assert.equal(await page.locator(".valor-psearch__loading").isVisible(), false);
});

test("emptying the input closes the panel and hides the reset button; the reset button clears and refocuses", async (t) => {
  const { page } = await open(t);
  const reset = page.locator('#s1 button[type="reset"]');
  assert.equal(await reset.isHidden(), true);
  await type(page, "shoe");
  await settled(page, "results");
  assert.equal(await reset.isVisible(), true);
  await reset.click();
  await settled(page, "idle");
  assert.equal(await page.locator("#s1-input").inputValue(), "");
  assert.equal(await reset.isHidden(), true);
  assert.equal(await page.evaluate(() => document.activeElement.id), "s1-input");
  assert.deepEqual(await titles(page), []);
  // Round trip: typing again works after a reset.
  await type(page, "shoe");
  await settled(page, "results");
  assert.equal(await reset.isVisible(), true);
});

test("a reset while a request is on its way leaves the panel closed", async (t) => {
  const { page, release } = await open(t, { replies: { shoe: { titles: ["Shoe A"], hold: true } } });
  await type(page, "shoe");
  await settled(page, "loading");
  await page.locator('#s1 button[type="reset"]').click();
  await settled(page, "idle");
  await release("shoe");
  await page.waitForTimeout(200);
  assert.equal(await state(page), "idle", "the answer that arrives later does not reopen it");
  assert.deepEqual(await titles(page), []);
});

test("moving focus away closes the panel; coming back shows the same results without asking again", async (t) => {
  const { page, requests } = await open(t);
  await type(page, "shoe");
  await settled(page, "results");
  await page.locator("#elsewhere").focus();
  await settled(page, "idle");
  assert.equal(await page.locator("#s1-input").inputValue(), "shoe");
  await page.locator("#s1-input").focus();
  await settled(page, "results");
  assert.deepEqual(await titles(page), ["shoe tee"]);
  assert.equal(requests.length, 1);
});

test("the storefront search event resolves with the result count and fails when the request fails", async (t) => {
  const { page, release } = await open(t, {
    events: true,
    replies: { shoe: { titles: ["A", "B", "C"] }, boom: { status: 500, hold: true } },
  });
  await type(page, "shoe");
  await settled(page, "results");
  await page.locator("#s1-input").fill("boom");
  await settled(page, "loading");
  await release("boom");
  await settled(page, "idle");
  const log = await page.evaluate(() => window.__log);
  assert.deepEqual(log[0], { query: "shoe", resolved: 3 });
  assert.equal(log[1].query, "boom");
  assert.equal(log[1].resolved, undefined);
  assert.ok(log[1].failed, "the failed request rejects its event");
});

test("a response without the section's markup is treated as a failure", async (t) => {
  const { page, release } = await open(t, { replies: { shoe: { body: "<p>maintenance</p>", hold: true } } });
  await type(page, "shoe");
  await settled(page, "loading");
  await release("shoe");
  await settled(page, "idle");
  assert.deepEqual(await titles(page), []);
});

test("two forms showing suggestions at once have no duplicate ids, and each input names its own listbox", async (t) => {
  const { page } = await open(t, { forms: 2, replies: { shoe: { titles: ["Shoe A", "Shoe B"] } } });
  await type(page, "shoe", "s1");
  await settled(page, "results", "s1");
  await type(page, "shoe", "s2");
  await settled(page, "results", "s2");
  const ids = await page.evaluate(() => [...document.querySelectorAll("[id]")].map((el) => el.id));
  assert.equal(new Set(ids).size, ids.length, `duplicate ids in ${ids.join(", ")}`);
  for (const form of ["s1", "s2"]) {
    const owned = await page.evaluate((form) => {
      const input = document.getElementById(`${form}-input`);
      const listbox = document.getElementById(input.getAttribute("aria-controls"));
      return listbox && listbox.getAttribute("role") === "listbox" && document.getElementById(form).contains(listbox);
    }, form);
    assert.equal(owned, true, `${form}: aria-controls resolves to the form's own listbox`);
  }
  // Coming back to the first form re-shows its results: the ids are not prefixed twice.
  await page.locator("#s1-input").focus();
  await settled(page, "results", "s1");
  await page.keyboard.press("ArrowDown");
  assert.equal(
    await page.locator("#s1-input").getAttribute("aria-activedescendant"),
    "s1-input-ValorSuggestion-product-1",
  );
});

test("removing the search form while a request is on its way rejects the storefront search event", async (t) => {
  const { page, release } = await open(t, { events: true, replies: { shoe: { titles: ["A"], hold: true } } });
  await type(page, "shoe");
  await settled(page, "loading");
  // The search page re-renders its form while the shopper is still typing in
  // it. Removing a focused element sends it no focus event in every engine,
  // so nothing but the element's own removal can settle the event.
  await page.evaluate(() => document.getElementById("s1").remove());
  await release("shoe");
  await page.waitForTimeout(200);
  const log = await page.evaluate(() => window.__log);
  assert.equal(log.length, 1);
  assert.equal(log[0].resolved, undefined);
  assert.equal(log[0].failed, "AbortError", "the event is settled, not left waiting");
});

// --- Review round 7 -------------------------------------------------------------

const searchFor = (page) => page.locator("#s1 .valor-psearch__view-all");

test("while a new answer is on its way the search-for option names the term the field holds, which is the term it sends", async (t) => {
  const { page, release } = await open(t, {
    replies: { shirt: { titles: ["Shirt A"] }, boots: { titles: ["Boots B"], hold: true } },
  });
  await type(page, "shirt");
  await settled(page, "results");
  assert.equal((await searchFor(page).textContent()).trim(), "View all results for shirt");
  await page.locator("#s1-input").fill("boots");
  await settled(page, "loading");
  assert.deepEqual(await titles(page), ["Shirt A"], "the old results are still on screen");
  assert.equal((await searchFor(page).textContent()).trim(), "View all results for boots", "the option names boots");
  await searchFor(page).click();
  await page.waitForURL("**/search?q=boots");
  await release("boots").catch(() => {});
});

test("when the new answer arrives the search-for option is the answer's own", async (t) => {
  const { page, release } = await open(t, {
    replies: { shirt: { titles: ["Shirt A"] }, boots: { titles: ["Boots B"], hold: true } },
  });
  await type(page, "shirt");
  await settled(page, "results");
  await page.locator("#s1-input").fill("boots");
  await settled(page, "loading");
  await release("boots");
  await settled(page, "results");
  assert.deepEqual(await titles(page), ["Boots B"]);
  assert.equal((await searchFor(page).textContent()).trim(), "View all results for boots");
});

// --- Review round 8 ---------------------------------------------------------------

const expanded = (page) => page.locator("#s1-input").getAttribute("aria-expanded");
const activeOption = (page) =>
  page.evaluate(() => {
    const selected = [...document.querySelectorAll('#s1 [role="option"][aria-selected="true"]')].map((option) => option.id);
    return { selected, named: document.getElementById("s1-input").getAttribute("aria-activedescendant") };
  });

test("while a newer answer loads, the suggestions still on screen are a list the keyboard uses too", async (t) => {
  const { page, release } = await open(t, {
    replies: { shoe: { titles: ["Shoe A", "Shoe B"] }, shoes: { titles: ["Shoes X"], hold: true } },
  });
  await type(page, "shoe");
  await settled(page, "results");
  await type(page, "s");
  await settled(page, "loading");
  assert.deepEqual(await titles(page), ["Shoe A", "Shoe B"], "the list is on screen");
  assert.equal(await expanded(page), "true", "and the field says so");
  await page.keyboard.press("ArrowDown");
  assert.deepEqual(await activeOption(page), {
    selected: ["s1-input-ValorSuggestion-product-1"],
    named: "s1-input-ValorSuggestion-product-1",
  });
  await page.keyboard.press("ArrowUp");
  await page.keyboard.press("ArrowUp");
  assert.deepEqual((await activeOption(page)).selected, ["s1-input-ValorSuggestion-product-2"], "the arrows wrap as ever");
  await page.keyboard.press("Enter");
  await page.waitForURL("**/products/shoe-b");
  await release("shoes").catch(() => {});
});

test("an option chosen in the old list is let go of when the new list takes its place", async (t) => {
  const { page, release } = await open(t, {
    replies: { shoe: { titles: ["Shoe A", "Shoe B"] }, shoes: { titles: ["Shoes X"], hold: true } },
  });
  await type(page, "shoe");
  await settled(page, "results");
  await type(page, "s");
  await settled(page, "loading");
  await page.keyboard.press("ArrowDown");
  await page.keyboard.press("ArrowDown");
  assert.equal((await activeOption(page)).named, "s1-input-ValorSuggestion-product-2");
  await release("shoes");
  await settled(page, "results");
  assert.deepEqual(await titles(page), ["Shoes X"]);
  assert.deepEqual(await activeOption(page), { selected: [], named: "" }, "the field names no option that is gone");
  await page.keyboard.press("ArrowDown");
  assert.deepEqual((await activeOption(page)).selected, ["s1-input-ValorSuggestion-product-1"], "and the arrows start from the top");
});

test("the first search, with no list on screen yet, is not announced as an open list and takes no arrows", async (t) => {
  const { page, release } = await open(t, { replies: { shoe: { titles: ["Shoe A"], hold: true } } });
  await type(page, "shoe");
  await settled(page, "loading");
  assert.equal(await expanded(page), "false");
  await page.keyboard.press("ArrowDown");
  assert.deepEqual(await activeOption(page), { selected: [], named: "" });
  await release("shoe");
  await settled(page, "results");
  assert.equal(await expanded(page), "true");
});

test("a list opened again from what the panel still holds names the term the field holds in its search-for option", async (t) => {
  const { page, requests, release } = await open(t, {
    replies: { hat: { titles: ["Hat A"] }, coat: { titles: ["Coat B"], hold: true } },
  });
  await type(page, "hat");
  await settled(page, "results");
  await page.locator("#s1-input").fill("coat");
  await settled(page, "loading");
  assert.equal((await searchFor(page).textContent()).trim(), "View all results for coat");
  // Back to the first term, and away from the field before the typing pause is over.
  await page.evaluate(() => {
    const input = document.getElementById("s1-input");
    input.value = "hat";
    input.dispatchEvent(new InputEvent("input", { bubbles: true, inputType: "insertText" }));
    document.getElementById("elsewhere").focus();
  });
  await settled(page, "idle");
  await page.locator("#s1-input").focus();
  await settled(page, "results");
  assert.deepEqual(await titles(page), ["Hat A"], "the list for hat, from what the panel held");
  assert.equal(requests.filter((request) => request.q === "hat").length, 1, "without asking again");
  assert.equal((await searchFor(page).textContent()).trim(), "View all results for hat", "and its option names hat");
  await searchFor(page).click();
  await page.waitForURL("**/search?q=hat");
  await release("coat").catch(() => {});
});

test("the search-for option names what the field holds from the first letter typed, before the typing pause is over", async (t) => {
  const { page } = await open(t, { replies: { shoe: { titles: ["Shoe A"] } } });
  await type(page, "shoe");
  await settled(page, "results");
  const shown = await page.evaluate(() => {
    const input = document.getElementById("s1-input");
    input.value = "shoes";
    input.dispatchEvent(new InputEvent("input", { bubbles: true, data: "s", inputType: "insertText" }));
    return document.querySelector("#s1 [data-suggestion-term]").textContent;
  });
  assert.equal(shown, "shoes", "pressed at once, the option would send shoes");
});
