const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { tmpdir } = require("node:os");
const { read, schemaOf } = require("./footer-fixture.cjs");
const { renderString, sectionPages } = require("./section-render.cjs");
const { names, schemas, sample, section, pageHtml } = require("./product-fixture.cjs");

const open = sectionPages(4000);
const file = "sections/pickup-availability.liquid";
const roles = ["heading", "variant", "location", "stock", "address"];
const widths = [320, 390, 749, 750, 989, 990, 1280, 1440];
const word = "M".repeat(74);
function place(name, available, time = "", street = "North street", phone = "") {
  return { pick_up_enabled: true, available, pick_up_time: time,
    location: { name, address: { html: "<p>" + street + "<br>Helsinki</p>", phone } } };
}
const stores = [place("Near", false), place("Middle", true, "Ready Today", "Park road", "123"), place("Far", true)];
function answer(locations = stores, single = false, title = "Winter coat") {
  return renderString(read(file).replace("place_address | format_address", "place_address.html"), {
    product_variant: { store_availabilities: locations, title: "Green / M",
      product: { title, has_only_default_variant: single } },
    translations: { "accessibility.close": "Sulje" },
  });
}
function host(name, fields) {
  const product = sample();
  product.selected_or_first_available_variant.store_availabilities = stores;
  return section(name, { types: ["pickup_availability"], product, fields: { pickup_availability: fields } });
}
async function start(page, fields = [], dir = "ltr") {
  await page.setContent(pageHtml(names.map((name, i) => host(name, fields[i])).join("")));
  await page.evaluate(({ html, dir }) => {
    document.documentElement.dir = dir;
    window.pending = {};
    window.fetch = (url, { signal }) => {
      const id = url.match(/variants\/(\d+)/)[1];
      if (id === "101") return Promise.resolve(new Response(html));
      return new Promise((resolve, reject) => {
        pending[id] = { signal, finish: (body) => body ? resolve(new Response(body)) : reject(new Error("offline")) };
      });
    };
  }, { html: answer(), dir });
  await page.addScriptTag({ content: read("assets/pickup-availability.js") });
  const hosts = page.locator("valor-pickup-availability");
  await hosts.last().locator("[data-pickup-open]").waitFor();
  return hosts;
}

test("the sheet belongs to the two pickup blocks and the variant supplies only the locations", () => {
  const blocks = names.map((name) => schemas[name].blocks.find((b) => b.type === "pickup_availability").settings);
  assert.deepEqual(blocks[0], blocks[1]);
  assert.deepEqual(schemaOf(file).settings, []);
  assert.match(read(file), /place_address \| format_address/);
  const fields = Object.fromEntries(blocks[0].map((s) => [s.id, s]));
  assert.equal(fields.sheet_close_text, undefined);
  for (const key of ["heading", "location", "text"]) {
    const field = fields["sheet_" + key + "_alignment"];
    assert.ok(field, key);
    assert.equal(field.default, "left");
    assert.deepEqual(field.options.map((o) => o.value), ["left", "center", "right"]);
  }
  for (const key of ["sheet_header", "sheet_location"]) {
    const width = fields[key + "_line_width"];
    assert.deepEqual([width.min, width.max, width.default], [0, 10, 1]);
    assert.equal(fields[key + "_line_color"].visible_if, "{{ block.settings." + key + "_line_width > 0 }}");
  }
  assert.equal(answer([{ ...stores[0], pick_up_enabled: false }]).trim(), "");
});

test("product and featured sheets keep the preview, ordered locations, phone, timing and last rule", async (t) => {
  const page = await open(t);
  const hosts = await start(page);
  const cases = { many: answer(), single: answer([stores[0]], true),
    long: answer([place("Long shop", true, "In One Day", word, "1".repeat(70)), ...stores]),
    title: answer(stores, false, word) };
  const boxes = {};
  const overflows = [];
  for (const [name, html] of Object.entries(cases)) {
    for (const [index, owner] of names.entries()) {
      const target = hosts.nth(index);
      await target.evaluate((el, html) => {
        el.show(html);
        el.querySelector("[data-pickup-open]").click();
      }, html);
      assert.equal(await target.locator("li").last().evaluate((li) => getComputedStyle(li).borderBottomWidth), "1px");
      if (name === "many") {
        assert.equal(await target.locator("strong").textContent(), "Middle");
        assert.deepEqual(await target.locator("h3").allTextContents(), ["Near", "Middle", "Far"]);
        assert.deepEqual((await target.locator(".valor-pickup-drawer__stock").allTextContents()).map((s) => s.trim()),
          ["Pickup currently unavailable", "Pickup available, ready today", "Pickup available"]);
        assert.equal(await target.locator("address p").count(), 3);
        assert.equal(await target.locator("address br").count(), 4);
        assert.equal(await target.locator("[data-pickup-close]").getAttribute("aria-label"), "Sulje");
      }
      if (name === "single") {
        assert.equal(await target.locator(".valor-pickup-drawer__variant").count(), 0);
        assert.match(await target.locator("[data-pickup-preview]").textContent(), /unavailable at Near/);
      }
      for (const width of widths) {
        await page.setViewportSize({ width, height: 360 });
        const key = [owner, name, width].join("/");
        boxes[key] = await target.evaluate((el) => {
          const dialog = el.querySelector("dialog");
          const rect = dialog.getBoundingClientRect();
          return [dialog.scrollWidth - dialog.clientWidth, ...Array.from(el.querySelectorAll(
            "[data-pickup-preview], dialog, header, h2, header p, header button, li, h3, li > p, address, address p"
          ), (node) => {
            const r = node.getBoundingClientRect(), s = getComputedStyle(node);
            return [node.tagName, r.x - rect.x, r.y - rect.y, r.width, r.height, s.fontSize, s.lineHeight,
              s.color, s.borderBottomWidth, s.borderBottomColor];
          })];
        });
        if (boxes[key][0]) overflows.push(key);
      }
      await target.locator("dialog").evaluate((el) => el.close());
    }
  }
  const tag = process.env.VALOR_PICKUP_SNAPSHOT;
  if (tag) fs.writeFileSync(path.join(tmpdir(), "pickup-" + process.env.VALOR_BROWSER + "-" + tag + ".json"), JSON.stringify(boxes));
  assert.deepEqual(overflows, []);
});

function sizes(n) {
  return Object.fromEntries(roles.flatMap((role, i) =>
    [["sheet_" + role + "_px", n + i], ["sheet_" + role + "_px_mobile", n - i]]));
}
test("a replacement inherits each block's five pairs, three alignments and two rules independently", async (t) => {
  const page = await open(t);
  const hosts = await start(page, [{ ...sizes(26), sheet_heading_alignment: "right", sheet_location_alignment: "center",
    sheet_text_alignment: "left", sheet_header_line_width: 4, sheet_header_line_color: "#112233",
    sheet_location_line_width: 6, sheet_location_line_color: "#abcdef" },
  { ...sizes(19), sheet_heading_alignment: "center", sheet_location_alignment: "left",
    sheet_text_alignment: "right", sheet_header_line_width: 0, sheet_location_line_width: 0 }], "rtl");
  for (const i of [0, 1]) {
    const target = hosts.nth(i);
    for (const width of [749, 750]) {
      await page.setViewportSize({ width, height: 360 });
      await target.evaluate((el, html) => el.show(html), answer());
      await target.locator("[data-pickup-open]").click();
      const values = await target.locator("dialog").evaluate((el) => {
        const style = (s) => getComputedStyle(el.querySelector(s));
        const roles = ["h2", "header p", "h3", "li > p", "address p"].map(style);
        const align = (s) => ({ right: "start", left: "end" })[s.textAlign] ?? s.textAlign;
        return [roles.map((x) => parseFloat(x.fontSize)), roles.map(align),
          style("li > p").justifyContent, style("header").borderBottomWidth, style("li:last-child").borderBottomWidth,
          style("header").borderBottomColor, style("li:last-child").borderBottomColor];
      });
      assert.deepEqual(values[0], roles.map((_, n) => (i ? 19 : 26) + (width < 750 ? -n : n)));
      assert.deepEqual(values[1], i ? ["center", "end", "start", "end", "end"] : ["end", "start", "center", "start", "start"]);
      assert.deepEqual(values.slice(2, 5), i ? ["end", "0px", "0px"] : ["start", "4px", "6px"]);
      if (!i) assert.deepEqual(values.slice(5), ["rgb(17, 34, 51)", "rgb(171, 205, 239)"]);
      await page.keyboard.press("Escape");
      await target.locator("dialog").waitFor({ state: "hidden" });
    }
  }
});

test("at 320 by 300 the last address and Close remain reachable at 108 px in both directions", async (t) => {
  const page = await open(t, { viewport: { width: 320, height: 300 } });
  const big = Object.fromEntries(Object.keys(sizes(16)).map((k) => [k, 108]));
  const hosts = await start(page, [big, big]);
  for (const dir of ["ltr", "rtl"]) {
    await page.evaluate((dir) => { document.documentElement.dir = dir; }, dir);
    for (const target of [hosts.first(), hosts.last()]) {
      await target.evaluate((el, html) => el.show(html), answer(stores, false, word));
      const opener = target.locator("[data-pickup-open]");
      await opener.focus();
      await page.keyboard.press("Enter");
      const dialog = target.locator("dialog");
      const close = dialog.locator("button");
      assert.deepEqual(await dialog.evaluate((el) => [el.matches(":modal"), getComputedStyle(document.documentElement).overflowY,
        el.querySelector("button").offsetWidth]), [true, "hidden", 40]);
      const overflow = await dialog.evaluate((el) => [el, ...el.querySelectorAll("*")]
        .filter((node) => node.scrollWidth > node.clientWidth + 1)
        .map((node) => [node.tagName, node.className, node.clientWidth, node.scrollWidth]));
      assert.deepEqual(overflow, [], dir);
      await dialog.evaluate((el) => { el.scrollTop = el.scrollHeight; });
      assert.ok((await dialog.locator("address").last().boundingBox()).y < 300);
      await close.click();
      assert.equal(await opener.evaluate((el) => el === document.activeElement), true);
    }
  }
});

test("a switch while open returns focus to the new opener or retry and ignores stale replies", async (t) => {
  const page = await open(t);
  await start(page);
  const begin = (target, id) => target.evaluate((el, id) => el.update({ id, available: true }), id);
  const finish = (id, html) => page.evaluate(({ id, html }) => pending[id].finish(html), { id, html });
  for (const name of names) {
    const target = page.locator("#PickupAvailability-" + name);
    const opener = target.locator("[data-pickup-open]");
    await opener.focus();
    await page.keyboard.press("Enter");
    await begin(target, 201);
    await begin(target, 202);
    await begin(target, 203);
    await finish(203, answer([stores[1]]));
    await finish(201, answer());
    await finish(202, null);
    await page.waitForFunction(() => !document.querySelector("valor-pickup-availability[aria-busy]"));
    assert.equal(await target.locator(":modal").count(), 0);
    assert.equal(await target.locator("li").count(), 1);
    assert.equal(await opener.evaluate((el) => el === document.activeElement), true);
    await page.keyboard.press("Enter");
    await begin(target, 204);
    await finish(204, null);
    const retry = target.locator("[data-pickup-refresh]");
    assert.equal(await retry.evaluate((el) => el === document.activeElement), true);
    await retry.click();
    await finish(204, answer());
    await opener.waitFor();
    assert.equal(await target.locator("li").count(), 3);
    await begin(target, 205);
    await target.evaluate((el) => el.update(null));
    await finish(205, answer());
    assert.equal(await target.locator("dialog").count(), 0);
    await begin(target, 206);
    assert.deepEqual(await target.evaluate(async (el) => {
      el.remove();
      pending[206].finish(null);
      await new Promise((resolve) => setTimeout(resolve, 0));
      return [pending[206].signal.aborted, el.children.length, el.hasAttribute("aria-busy")];
    }), [true, 0, false]);
  }
});
