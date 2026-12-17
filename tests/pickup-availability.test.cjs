const { test, before, after } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const playwright = require("playwright");

// VALOR_BROWSER=webkit|firefox runs the same tests on another engine.
const engine = playwright[process.env.VALOR_BROWSER || "chromium"];

// Pickup availability on the product page (<valor-pickup-availability>,
// assets/pickup-availability.js) with the real script and stylesheets. The
// host mirrors snippets/product-pickup-availability.liquid and the responses
// mirror sections/pickup-availability.liquid, which Shopify renders for one
// variant. Real locations and stock are checked on a store.
const root = path.resolve(__dirname, "..");
const read = (...p) => fs.readFileSync(path.join(root, ...p), "utf8");
const css = read("assets", "critical.css") + read("assets", "pickup-availability.css");

let browser;
before(async () => {
  browser = await engine.launch({ headless: true });
});
after(async () => {
  await Promise.race([browser?.close(), new Promise((resolve) => setTimeout(resolve, 5000).unref())]);
});

// What the section renders for a variant with these pickup locations.
function section(variant, locations) {
  if (!locations.length) return '<div id="shopify-section-pickup-availability" class="shopify-section"></div>';
  const first = locations.find((location) => location.available) || locations[0];
  return `<div id="shopify-section-pickup-availability" class="shopify-section">
    <div class="valor-pickup__preview" data-pickup-preview>
      <span class="valor-pickup__status-dot valor-pickup__status-dot--${first.available ? "available" : "unavailable"}" aria-hidden="true"></span>
      <span class="valor-pickup__preview-content">
        <span class="valor-pickup__preview-title">${first.available ? "Pickup available at" : "Pickup currently unavailable at"} <strong>${first.name}</strong></span>
        <button type="button" class="valor-pickup__button" aria-haspopup="dialog" data-pickup-open="${locations.length === 1 ? "storeInfo" : "otherStores"}">${locations.length === 1 ? "View store information" : "Check availability at other stores"}</button>
      </span>
    </div>
    <dialog class="valor-pickup-drawer" data-pickup-dialog scroll-lock aria-labelledby="ValorPickupTitle">
      <div class="valor-pickup-drawer__panel">
        <header class="valor-pickup-drawer__header">
          <div><h2 id="ValorPickupTitle" class="valor-pickup-drawer__title" data-pickup-title>Tee ${variant}</h2></div>
          <button type="button" class="valor-pickup-drawer__close" aria-label="Close" data-pickup-close>x</button>
        </header>
        <ul class="valor-pickup-drawer__list" role="list">${locations
          .map(
            (location) =>
              `<li class="valor-pickup-drawer__item"><h3 class="valor-pickup-drawer__location">${location.name}</h3><address class="valor-pickup-drawer__address">1 Street<br>City</address></li>`,
          )
          .join("")}</ul>
      </div>
    </dialog>
  </div>`;
}

function host(id, variant, available) {
  return `<valor-pickup-availability id="${id}" class="valor-pickup" data-root-url="/" data-variant-id="${variant}" data-pickup-id="${id}"${available ? " available" : ""}>
    <template>
      <div class="valor-pickup__preview" data-pickup-preview>
        <span class="valor-pickup__status-dot valor-pickup__status-dot--unavailable" aria-hidden="true"></span>
        <div class="valor-pickup__failure">
          <span class="valor-pickup__preview-text">Couldn't load pickup availability</span>
          <button type="button" class="valor-pickup__button" data-pickup-refresh>Refresh</button>
        </div>
      </div>
    </template>
  </valor-pickup-availability>`;
}

const HELSINKI = { name: "Helsinki", available: true };
const TAMPERE = { name: "Tampere", available: true };
const TURKU_OUT = { name: "Turku", available: false };

// variants: id → { locations, delay, status }
async function open(t, { variants, hosts = [["P1", "111", true]], dir = "ltr", width = 1200 } = {}) {
  const page = await browser.newPage({ viewport: { width, height: 800 } });
  const errors = [];
  const requests = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await page.route("http://valor.test/**", async (route) => {
    const url = new URL(route.request().url());
    if (url.pathname === "/assets/pickup-availability.js") {
      return route.fulfill({ contentType: "text/javascript", body: read("assets", "pickup-availability.js") });
    }
    const variant = url.pathname.match(/^\/variants\/(\d+)\/$/);
    if (variant) {
      requests.push(`${variant[1]}?${url.searchParams.get("section_id")}`);
      const reply = variants[variant[1]] || { locations: [] };
      if (reply.delay) await new Promise((resolve) => setTimeout(resolve, reply.delay));
      if (reply.status) return route.fulfill({ status: reply.status, body: "error" }).catch(() => {});
      return route
        .fulfill({ contentType: "text/html; charset=utf-8", body: section(variant[1], reply.locations) })
        .catch(() => {});
    }
    return route.fulfill({
      contentType: "text/html; charset=utf-8",
      body: `<!doctype html><html dir="${dir}"><head><meta charset="utf-8"><style>:root { --color-foreground: #111111; --color-background: #ffffff; --valor-border-default: #e5e5e5; } ${css} body { margin: 0; }</style></head><body>
        <main style="padding: 2rem; min-height: 200vh">${hosts.map(([id, variant, available]) => host(id, variant, available)).join("")}<button type="button" id="other">Other</button></main>
        <script src="/assets/pickup-availability.js"></script>
      </body></html>`,
    });
  });
  t.after(async () => {
    await page.close();
    assert.deepEqual(errors, [], "no script errors");
  });
  await page.goto("http://valor.test/");
  return { page, requests };
}

const rendered = (page, id = "P1") =>
  page.waitForFunction((id) => !document.getElementById(id).hasAttribute("aria-busy"), id);
const title = (page, id = "P1") => page.locator(`#${id} .valor-pickup__preview-title`).textContent();
const dialogOpen = (page, id = "P1") => page.locator(`#${id} dialog`).evaluate((el) => el.open && el.matches(":modal"));
// Escape closes a modal dialog a moment after the key press in some engines.
const closed = (page, id = "P1") => page.waitForFunction((id) => !document.querySelector(`#${id} dialog`).open, id);
const update = (page, variant, id = "P1") =>
  page.evaluate(({ id, variant }) => document.getElementById(id).update(variant), { id, variant });

test("an available variant asks for its section on load and shows the nearest stocked location", async (t) => {
  const { page, requests } = await open(t, { variants: { 111: { locations: [TURKU_OUT, HELSINKI] } } });
  await page.waitForSelector("#P1 [data-pickup-preview]");
  await rendered(page);
  assert.deepEqual(requests, ["111?pickup-availability"]);
  assert.match(await title(page), /Pickup available at\s+Helsinki/);
  assert.equal(await page.locator("#P1 dialog").evaluate((el) => el.open), false);
});

test("a host that is not marked available asks for nothing", async (t) => {
  const { page, requests } = await open(t, { variants: {}, hosts: [["P1", "111", false]] });
  await page.waitForTimeout(200);
  assert.deepEqual(requests, []);
  assert.equal(await page.locator("#P1 [data-pickup-preview]").count(), 0);
});

test("choosing another variant loads its availability; an unavailable variant clears the block; coming back restores it", async (t) => {
  const { page, requests } = await open(t, {
    variants: { 111: { locations: [HELSINKI] }, 222: { locations: [TAMPERE, HELSINKI] } },
  });
  await page.waitForSelector("#P1 [data-pickup-preview]");
  await update(page, { id: 222, available: true });
  await page.waitForFunction(() =>
    /Tampere/.test(document.querySelector("#P1 .valor-pickup__preview-title")?.textContent),
  );
  assert.equal(await page.locator("#P1 [data-pickup-open]").textContent(), "Check availability at other stores");
  await update(page, { id: 333, available: false });
  assert.equal(await page.locator("#P1").evaluate((el) => el.childElementCount), 0);
  await update(page, { id: 111, available: true });
  await page.waitForFunction(() =>
    /Helsinki/.test(document.querySelector("#P1 .valor-pickup__preview-title")?.textContent),
  );
  assert.deepEqual(requests, ["111?pickup-availability", "222?pickup-availability", "111?pickup-availability"]);
});

test("a variant without pickup locations leaves the block empty", async (t) => {
  const { page } = await open(t, { variants: { 111: { locations: [] } } });
  await rendered(page);
  await page.waitForTimeout(100);
  assert.equal(await page.locator("#P1").evaluate((el) => el.childElementCount), 0);
});

test("a slow answer for an earlier variant never replaces the answer for the latest", async (t) => {
  const { page } = await open(t, {
    variants: { 111: { locations: [HELSINKI], delay: 700 }, 222: { locations: [TAMPERE], delay: 50 } },
  });
  await update(page, { id: 222, available: true });
  await page.waitForFunction(() =>
    /Tampere/.test(document.querySelector("#P1 .valor-pickup__preview-title")?.textContent),
  );
  await page.waitForTimeout(900);
  assert.match(await title(page), /Tampere/);
  assert.equal(await page.locator("#P1").getAttribute("aria-busy"), null);
});

test("the button opens a modal dialog with the locations; Escape closes it with focus back on the button", async (t) => {
  const { page } = await open(t, { variants: { 111: { locations: [HELSINKI, TURKU_OUT] } } });
  await page.waitForSelector("#P1 [data-pickup-open]");
  await page.locator("#P1 [data-pickup-open]").focus();
  await page.keyboard.press("Enter");
  assert.equal(await dialogOpen(page), true);
  assert.deepEqual(await page.locator("#P1 .valor-pickup-drawer__location").allTextContents(), ["Helsinki", "Turku"]);
  assert.equal(
    await page.evaluate(() => document.querySelector("#P1 dialog").contains(document.activeElement)),
    true,
    "focus is inside the dialog",
  );
  await page.keyboard.press("Escape");
  await closed(page);
  assert.equal(await page.evaluate(() => document.activeElement.hasAttribute("data-pickup-open")), true);
  // Round trip.
  await page.keyboard.press("Enter");
  assert.equal(await dialogOpen(page), true);
});

test("the close button and a press on the backdrop close the dialog; a press inside does not", async (t) => {
  const { page } = await open(t, { variants: { 111: { locations: [HELSINKI] } } });
  await page.waitForSelector("#P1 [data-pickup-open]");
  await page.click("#P1 [data-pickup-open]");
  await page.click("#P1 .valor-pickup-drawer__location");
  assert.equal(await dialogOpen(page), true);
  await page.click("#P1 [data-pickup-close]");
  assert.equal(await dialogOpen(page), false);
  await page.click("#P1 [data-pickup-open]");
  await page.mouse.click(40, 400);
  assert.equal(await dialogOpen(page), false, "the backdrop is everything beside the panel");
});

for (const dir of ["ltr", "rtl"]) {
  test(`${dir}: the dialog is a full-height panel on the end edge, at most 28rem wide, and the page behind does not scroll`, async (t) => {
    const { page } = await open(t, { dir, variants: { 111: { locations: [HELSINKI] } } });
    await page.waitForSelector("#P1 [data-pickup-open]");
    await page.click("#P1 [data-pickup-open]");
    const box = await page.locator("#P1 dialog").boundingBox();
    assert.equal(Math.round(box.height), 800);
    assert.equal(Math.round(box.width), 448);
    assert.equal(Math.round(dir === "ltr" ? box.x + box.width : box.x), dir === "ltr" ? 1200 : 0);
    assert.equal(await page.evaluate(() => getComputedStyle(document.documentElement).overflow), "hidden");
    await page.keyboard.press("Escape");
    await closed(page);
    assert.notEqual(await page.evaluate(() => getComputedStyle(document.documentElement).overflow), "hidden");
  });
}

test("on a phone the panel fills the screen width", async (t) => {
  const { page } = await open(t, { width: 390, variants: { 111: { locations: [HELSINKI] } } });
  await page.waitForSelector("#P1 [data-pickup-open]");
  await page.click("#P1 [data-pickup-open]");
  const box = await page.locator("#P1 dialog").boundingBox();
  assert.deepEqual([Math.round(box.x), Math.round(box.width)], [0, 390]);
});

test("choosing another variant while the dialog is open closes it and shows the new variant", async (t) => {
  const { page } = await open(t, {
    variants: { 111: { locations: [HELSINKI] }, 222: { locations: [TAMPERE] } },
  });
  await page.waitForSelector("#P1 [data-pickup-open]");
  await page.click("#P1 [data-pickup-open]");
  await update(page, { id: 222, available: true });
  await page.waitForFunction(() =>
    /Tampere/.test(document.querySelector("#P1 .valor-pickup__preview-title")?.textContent),
  );
  assert.equal(await page.locator("dialog[open]").count(), 0, "no dialog is left open or orphaned");
  assert.equal(await page.locator("dialog").count(), 1);
  assert.notEqual(await page.evaluate(() => getComputedStyle(document.documentElement).overflow), "hidden");
});

test("a failed request shows the retry message; Refresh asks again and recovers", async (t) => {
  const variants = { 111: { status: 500 } };
  const { page, requests } = await open(t, { variants });
  await page.waitForSelector("#P1 [data-pickup-refresh]");
  assert.match(await page.locator("#P1 .valor-pickup__preview-text").textContent(), /Couldn't load/);
  assert.equal(await page.locator("#P1").getAttribute("aria-busy"), null);
  variants[111] = { status: 500 };
  await page.click("#P1 [data-pickup-refresh]");
  await page.waitForFunction(
    () => window.performance.getEntriesByType("resource").filter((e) => /variants\/111/.test(e.name)).length >= 2,
  );
  await page.waitForSelector("#P1 [data-pickup-refresh]");
  variants[111] = { locations: [HELSINKI] };
  await page.click("#P1 [data-pickup-refresh]");
  await page.waitForSelector("#P1 [data-pickup-open]");
  assert.match(await title(page), /Helsinki/);
  assert.equal(requests.length, 3);
});

test("two product sections on one page each get their own dialog and title", async (t) => {
  const { page } = await open(t, {
    variants: { 111: { locations: [HELSINKI] }, 222: { locations: [TAMPERE] } },
    hosts: [
      ["P1", "111", true],
      ["P2", "222", true],
    ],
  });
  await page.waitForSelector("#P1 [data-pickup-open]");
  await page.waitForSelector("#P2 [data-pickup-open]");
  const ids = await page.evaluate(() => [...document.querySelectorAll("[id]")].map((el) => el.id));
  assert.equal(new Set(ids).size, ids.length, `duplicate ids in ${ids.join(", ")}`);
  for (const id of ["P1", "P2"]) {
    const named = await page.evaluate((id) => {
      const dialog = document.querySelector(`#${id} dialog`);
      const title = document.getElementById(dialog.getAttribute("aria-labelledby"));
      return title && dialog.contains(title) ? title.textContent : null;
    }, id);
    assert.equal(named, id === "P1" ? "Tee 111" : "Tee 222");
  }
  await page.click("#P2 [data-pickup-open]");
  assert.deepEqual([await dialogOpen(page, "P1"), await dialogOpen(page, "P2")], [false, true]);
});

test("the pickup dialog says that it opens before it is open: what plays on the page can stop first", async (t) => {
  const { page } = await open(t, { variants: { 111: { locations: [HELSINKI, TAMPERE] } } });
  await page.waitForSelector("#P1 [data-pickup-open]");
  await page.evaluate(() => {
    window.__overlays = [];
    document.addEventListener("valor:overlay:open", (event) => {
      window.__overlays.push({
        overlay: event.detail && event.detail.overlay,
        openAlready: document.querySelector("#P1 dialog").open,
      });
    });
  });
  await page.click("#P1 [data-pickup-open]");
  assert.deepEqual(await page.evaluate(() => window.__overlays), [
    { overlay: "pickup-availability", openAlready: false },
  ]);
  assert.equal(await dialogOpen(page), true, "and then it is open");
});
