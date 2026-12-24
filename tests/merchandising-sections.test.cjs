const { test } = require("node:test");
const assert = require("node:assert/strict");
const { engine, read } = require("./footer-fixture.cjs");
const { sectionPages, model, markup, schemas, screen, render, checkFields } = require("./section-render.cjs");
const open = sectionPages(4500);
const names = ["countdown-timer", "shop-the-look", "lookbook"];
const widths = [390, 749, 750, 800, 989, 990, 1280, 1440];
const editor = { request: { design_mode: true } };
const sentence = "Winter layers for the whole family";
const word = "Supercalifragilisticexpialidocious";
const prose = "<p>" + sentence + ".</p><ul><li>" + sentence + " for long days in the snow. " + word + "</li></ul>";
function resize(s, size) {
  if (size) for (const id of Object.keys(s.settings)) if (/_px(_mobile)?$/.test(id)) s.settings[id] = size;
  return s;
}

test("editor groups stay populated and hidden features take their sizes with them", () => {
  for (const name of names) {
    const { settings, blocks } = schemas[name];
    checkFields(name, settings);
    for (const b of blocks || []) checkFields(b.type, b.settings);
    const byId = Object.fromEntries(settings.filter((x) => x.id).map((x) => [x.id, x]));
    assert.ok(!byId.heading_size);
    assert.equal(byId.heading_alignment.default, "text");
    assert.equal(byId.heading_alignment.options[0].value, "text");
    for (const [id, f] of Object.entries(byId)) {
      if (id.startsWith("card_") || (name === "lookbook" && id.startsWith("button_")))
        assert.match(f.visible_if, /show_product_card/, id);
      if (id.startsWith("expired_message")) assert.match(f.visible_if, /expired_behavior == 'message'/);
      if (id.startsWith("expired_message_px")) assert.match(f.visible_if, /expired_message != blank/);
      if (id.startsWith("view_product_")) assert.match(f.visible_if, /show_view_product/);
    }
  }
  const fields = schemas.lookbook.blocks[0].settings;
  assert.equal(fields.find((f) => f.id === "product").visible_if, undefined);
  assert.match(
    fields.find((f) => f.id === "variant").visible_if,
    /show_product_card and block.settings.product != blank/,
  );
  const timer = model(names[0]);
  for (const off of [{ button_label: "" }, { button_link: "" }, { show_button: false }]) {
    assert.doesNotMatch(markup(names[0], { ...timer, settings: { ...timer.settings, ...off } }), /<a /);
  }
  const shop = model(names[1]);
  shop.settings.show_view_product = false;
  const html = markup(names[1], shop);
  assert.doesNotMatch(html, /valor-stl__popover-link/);
  assert.match(html, /popover-card[^>]+href=[^>]+>[\s\S]*?popover-title[\s\S]*?popover-price/);
});

test("the shopper sees the final height before a dateless countdown starts", async (t) => {
  const page = await open(t);
  const section = model(names[0]);
  Object.assign(section.settings, { end_date: "", expired_behavior: "message" });
  await screen(page, 604, markup(names[0], section, { request: { design_mode: false } }));
  const height = () => page.locator("valor-countdown-timer").evaluate((el) => el.getBoundingClientRect().height);
  const before = await height();
  await page.addScriptTag({ content: read("assets/countdown-timer.js") });
  assert.ok(before > 0);
  assert.equal(await height(), before);
  assert.equal(await page.locator(".valor-countdown__timer").evaluate((el) => el.hidden), true);
});

test("a missing or invalid date never announces expiry, a running clock expires in the selected mode", async (t) => {
  const page = await open(t);
  const timers = [];
  for (const design of [false, true])
    for (const behavior of ["hide", "message"])
      for (const date of ["", "not a date", "2030-02-30", "2000-01-01", "2030-07-01"]) {
        const s = model(names[0]);
        s.id = "timer-" + timers.length;
        Object.assign(s.settings, {
          end_date: date,
          end_time: "2:00",
          timezone_offset: "+2:00",
          expired_behavior: behavior,
          days_text: "Custom & days",
          seconds_text: "Ticks",
        });
        timers.push({
          design,
          behavior,
          future: date === "2030-07-01",
          invalid: !date || date === "not a date" || date === "2030-02-30",
          html: markup(names[0], s, design ? editor : { request: { design_mode: false } }),
        });
      }
  await screen(page, 390, timers.map((x) => x.html).join(""));
  await page.clock.install({ time: new Date("2030-06-30T23:59:00Z") });
  await page.clock.pauseAt(new Date("2030-06-30T23:59:57.500Z"));
  for (const file of ["count-phrase", "countdown-timer"]) await page.addScriptTag({ content: read("assets/" + file + ".js") });
  const readState = () =>
    page.locator("valor-countdown-timer").evaluateAll((all) =>
      all.map((e) => {
        const visible = (x) => !!x?.getClientRects().length;
        return [
          visible(e),
          ...["[data-countdown-values]", "[data-countdown-expired]", ".valor-countdown__editor-info"].map((q) =>
            visible(e.querySelector(q)),
          ),
        ];
      }),
    );
  const check = async (running) => {
    const actual = await readState();
    for (const [i, { design, behavior, future, invalid }] of timers.entries()) {
      const ticking = running && future,
        message = behavior === "message" && !ticking && !invalid,
        instruction = design && !ticking && (behavior === "hide" || invalid);
      assert.deepEqual(actual[i], [ticking || design || behavior === "message", ticking, message, instruction], "timer " + i);
    }
  };
  await check(true);
  for (const [i, { invalid, design }] of timers.entries()) {
    if (!invalid) continue;
    const clock = page.locator("valor-countdown-timer").nth(i);
    assert.equal(await clock.locator("[data-countdown-summary]").textContent(), "");
    const area = await clock.locator(".valor-countdown__timer").evaluate((el) => el.hidden);
    assert.equal(area, !design && timers[i].behavior === "message");
  }
  const timer = page.locator("valor-countdown-timer").nth(timers.findIndex((x) => x.future));
  assert.equal(await timer.locator("[data-countdown-seconds]").innerText(), "02");
  assert.match(await timer.locator("[data-countdown-summary]").textContent(), /minute/);
  assert.deepEqual(await timer.locator(".valor-countdown__label").allTextContents(), [
    "Custom & days",
    "Hours",
    "Minutes",
    "Ticks",
  ]);
  await page.clock.fastForward(3000);
  await check(false);
});

test("the clock keeps each label with its value and the spoken summary ignores visual labels", async (t) => {
  for (const size of [8, null, 108]) {
    const page = await open(t);
    const s = resize(model(names[0]), size);
    Object.assign(s.settings, { end_time: "00:00", days_text: "Winter days", minutes_text: word, button_label: word });
    await screen(page, 390, markup(names[0], s));
    await page.clock.setFixedTime(new Date("2030-03-02T23:59:01Z"));
    for (const file of ["count-phrase", "countdown-timer"]) await page.addScriptTag({ content: read("assets/" + file + ".js") });
    const timer = page.locator("valor-countdown-timer");
    assert.match(await timer.locator("[data-countdown-summary]").textContent(), /120 days/);
    for (const width of widths) {
      await page.setViewportSize({ width, height: 900 });
      const errors = await timer.evaluate((host) => {
        const boxes = () =>
          [...host.querySelectorAll(".valor-countdown__unit")].map((e) => {
            const unit = e.getBoundingClientRect(),
              [n, l] = [...e.children].map((c) => c.getBoundingClientRect());
            return [
              unit.left,
              unit.top,
              n.left,
              n.top,
              l.left,
              l.top,
              Math.min(n.left, l.left) >= unit.left && Math.max(n.right, l.right) <= unit.right && n.bottom <= l.top,
            ];
          });
        const before = boxes();
        host.secondsEl.textContent = "11";
        const after = boxes();
        host.secondsEl.textContent = "59";
        return before.filter((r, i) => !r[6] || r.some((v, j) => v !== after[i][j]));
      });
      assert.deepEqual(errors, [], [size, width].join("/"));
    }
  }
});

test("product links follow the browser tab order and placeholders add no stop", () => {
  const shop = model("shop-the-look");
  shop.blocks[1].settings.product = "";
  const html = markup("shop-the-look", shop);
  for (const selector of ["popover-card", "mobile-product"]) {
    assert.match(html, new RegExp('<a class="valor-stl__' + selector + '"[^>]+href='));
  }
  assert.match(html, /<div class="valor-stl__popover-card"/);
  assert.doesNotMatch(html, /<(?:a|div) class="valor-stl__(?:popover-card|mobile-product)"[^>]*tabindex/);
});

test("native hotspot links and their focus rings stay in the picture without script", async (t) => {
  const page = await open(t, { javaScriptEnabled: false });
  const tab = engine.name() === "webkit" ? "Alt+Tab" : "Tab";
  // Some WebKit builds skip even an ordinary link with Option+Tab.
  await page.setContent('<button>Start</button><a href="#product">Product</a><button>End</button>');
  await page.locator("button").first().focus();
  await page.keyboard.press(tab);
  const tabsToLinks = await page.locator("a").evaluate((e) => e === document.activeElement);
  if (!tabsToLinks) assert.equal(engine.name(), "webkit");
  for (const size of [8, null, 108]) {
    const s = resize(model(names[1]), size);
    s.settings.layout = "side_by_side";
    s.blocks = s.blocks.slice(0, 2);
    s.blocks[0].settings.product.title = word + " " + sentence;
    await screen(page, 990, markup(names[1], s));
    for (const width of [990, 1280, 1440]) {
      await page.setViewportSize({ width, height: 900 });
      const failures = await page.evaluate(() => {
        const errors = [];
        for (const d of document.querySelectorAll("details")) {
          d.open = true;
          for (const dir of ["ltr", "rtl"])
            for (const x of [0, 5, 50, 95, 100])
              for (const y of [0, 5, 49, 50, 51, 95, 100]) {
                document.documentElement.dir = dir;
                const frame = document.querySelector(".valor-stl__image-wrap").getBoundingClientRect();
                d.style.setProperty("--valor-hotspot-x", x + "%");
                d.style.setProperty("--valor-hotspot-y", y + "%");
                d.classList.toggle("valor-stl__hotspot--above", y > 50);
                const pop = d.querySelector(".valor-stl__popover");
                const [a, b] = [d.querySelector("summary"), pop].map((e) => e.getBoundingClientRect());
                if (
                  [a, b].some(
                    (r) =>
                      r.left < frame.left ||
                      r.right > frame.right ||
                      r.top < frame.top ||
                      r.bottom > frame.bottom ||
                      !r.height,
                  ) ||
                  !(a.bottom < b.top || a.top > b.bottom) ||
                  pop.scrollWidth > pop.clientWidth + 1
                )
                  errors.push([x, y, dir]);
              }
          d.open = false;
        }
        return errors;
      });
      assert.deepEqual(failures.slice(0, 2), [], [width, size].join("/"));
    }
    const summary = page.locator("summary").first();
    await page.keyboard.press("Tab");
    await summary.focus();
    await page.keyboard.press("Enter");
    const focus = () =>
      page.evaluate(() => [document.activeElement.localName, getComputedStyle(document.activeElement).outlineStyle]);
    assert.deepEqual(await focus(), ["summary", "solid"]);
    const link = page.locator("details[open] a");
    await page.keyboard.press(tab);
    assert.equal(await link.evaluate((e) => e === document.activeElement), tabsToLinks);
    if (!tabsToLinks) await link.focus();
    assert.deepEqual(await focus(), ["a", "solid"]);
    await page.keyboard.press("Shift+" + tab);
    assert.deepEqual(await focus(), ["summary", "solid"]);
    await page.keyboard.press("Space");
    assert.equal(await page.locator("details[open]").count(), 0);
  }
});

test("real copy, timers, product lists and equal cards fit all breakpoints in either direction", async (t) => {
  const page = await open(t);
  for (const size of [8, null, 108])
    for (const alignment of ["left", "center", "right"]) {
      const body = names
        .map((name) => {
          const s = resize(model(name), size);
          Object.assign(s.settings, {
            alignment,
            content_alignment: alignment,
            text: prose,
            subheading: prose,
            product_title_alignment: alignment,
            product_text_alignment: alignment,
            card_title_alignment: alignment,
            card_text_alignment: alignment,
            desktop_layout: "6",
          });
          if (size)
            Object.assign(s.settings, {
              title: word,
              heading: word,
              eyebrow: word,
              button_label: word,
              badge: word,
              days_text: word,
            });
          if (name === "lookbook") {
            s.blocks[0].settings.product.title = word;
            s.blocks[3].settings.product = "";
          }
          return markup(name, s, editor);
        })
        .join("");
      await screen(page, 390, body);
      for (const width of widths) {
        await page.setViewportSize({ width, height: 900 });
        for (const dir of ["ltr", "rtl"]) {
          const errors = await page.evaluate(
            ({ align, dir }) => {
              document.documentElement.dir = dir;
              const errors = [];
              const all = (q) => [...document.querySelectorAll(q)];
              const cards = all(".valor-lookbook__card");
              const fail = (e, why) => errors.push([e.className, why]);
              if (new Set(cards.map((e) => e.offsetHeight)).size !== 1) errors.push("unequal");
              for (const e of all(
                ".valor-prose,.valor-copy-heading,.valor-intro__heading,.valor-countdown__unit,.valor-stl__mobile-product,.valor-lookbook__card,.valor-button,.valor-lookbook__card-info,.valor-lookbook__price",
              )) {
                if (e.scrollWidth > e.clientWidth + 1) fail(e, "overflow");
              }
              for (const e of all(".valor-prose ul")) {
                if (getComputedStyle(e).listStylePosition !== (align === "start" ? "outside" : "inside"))
                  fail(e, "marker");
              }
              for (const e of all(
                ".valor-copy-heading,.valor-intro__heading,.valor-lookbook__card-title,.valor-lookbook__card-info,.valor-stl__mobile-product-title,.valor-stl__mobile-product-price,.valor-prose",
              )) {
                if (getComputedStyle(e).textAlign !== align) fail(e, "alignment");
              }
              const list = document.querySelector(".valor-stl__mobile-products");
              if (!!list.offsetHeight !== innerWidth < 990) errors.push("wrong list");
              if (document.documentElement.scrollWidth > document.documentElement.clientWidth) errors.push("page");
              return errors;
            },
            { dir, align: { left: "start", right: "end", center: "center" }[alignment] },
          );
          assert.deepEqual(errors.slice(0, 4), [], [size, alignment, width, dir].join("/"));
        }
      }
    }
});

test("a server card inherits the row settings on arrival, keeps focus and submits the new variant", async (t) => {
  for (const size of [8, 108]) {
    const page = await open(t);
    const s = resize(model("lookbook"), size);
    Object.assign(s.settings, { card_title_alignment: "right", card_text_alignment: "center" });
    const product = s.blocks[0].settings.product;
    const variant = { ...product.variants[0], id: 777, url: "/products/coat?variant=777", product };
    product.variants = Array(250).fill(product.variants[0]);
    s.blocks[0].settings.variant = "777";
    const html = markup("lookbook", s, { routes: { root_url: "/", cart_add_url: "/cart/add" } });
    const card = render("sections/lookbook-variant.liquid", { product_variant: variant });
    await page.route("https://valor.test/cart", (route) => route.fulfill({ contentType: "text/html", body: "Cart" }));
    await screen(page, 390, '<base href="https://valor.test/">' + html);
    await page.evaluate((response) => {
      window.adds = [];
      window.fetch = async (url, options) => {
        if (url.includes("variants/")) return new Response(response);
        if (url.includes("cart/add.js")) {
          adds.push(options.body.get("id"));
          if (adds.length === 2 && adds[1] === "777") return new Response(JSON.stringify({ id: 777 }), { status: 200 });
          return new Response(JSON.stringify({ description: "No more of this size in stock" }), { status: 422 });
        }
        return new Response(JSON.stringify({ items: [], item_count: 0 }));
      };
    }, card);
    const slot = page.locator("[data-lookbook-product]");
    const title = slot.locator(".valor-lookbook__card-title");
    await title.focus();
    const left = await slot.evaluate((e) => e.getBoundingClientRect().left);
    await page.addScriptTag({ content: read("assets/lookbook.js") });
    await slot.locator('a[href*="variant=777"].valor-lookbook__card-title').waitFor();
    await slot.locator(".valor-lookbook__card-variant").waitFor();
    const result = await title.evaluate((e) => [
      getComputedStyle(e).fontSize,
      getComputedStyle(e).textAlign,
      getComputedStyle(e.parentElement).textAlign,
      document.activeElement === e,
    ]);
    assert.deepEqual(result, [size + "px", "end", "center", true]);
    await page.addScriptTag({ content: read("assets/cart-drawer.js") });
    await slot.locator("button").click();
    const error = slot.locator("[data-cart-error]");
    await error.waitFor();
    assert.equal(await error.innerText(), "No more of this size in stock");
    assert.deepEqual(await page.evaluate(() => adds), ["777"]);
    assert.deepEqual(
      await error.evaluate((e) => [
        getComputedStyle(e).fontSize,
        getComputedStyle(e).textAlign,
        e.scrollWidth <= e.clientWidth + 1,
      ]),
      [size + "px", "center", true],
    );
    assert.ok(Math.abs((await slot.evaluate((e) => e.getBoundingClientRect().left)) - left) <= 1);
    await Promise.all([page.waitForURL("https://valor.test/cart"), slot.locator("button").click()]);
  }
});

test("wrapping clocks, hotspots and narrow cards stay inside at every width from 300 to 2600", async (t) => {
  const page = await open(t);
  const html = names
    .map((name) => {
      const s = resize(model(name), 108);
      Object.assign(s.settings, {
        desktop_layout: "6",
        layout: "side_by_side",
        minutes_text: word,
        button_label: word,
      });
      if (name === "shop-the-look") {
        s.blocks = s.blocks.slice(1, 2);
        s.blocks[0].settings.product.title = word;
      }
      if (name === "lookbook") s.blocks = s.blocks.slice(0, 2);
      return markup(name, s);
    })
    .join("");
  await screen(page, 1440, html);
  const error = await page.evaluate(async () => {
    const frame = document.createElement("iframe");
    const ready = new Promise((r) => (frame.onload = r));
    frame.style.cssText = "height:30000px;position:absolute;inset:0 auto auto 0;border:none";
    frame.srcdoc = document.documentElement.outerHTML;
    document.body.replaceChildren(frame);
    await ready;
    const d = frame.contentDocument;
    const one = (q) => d.querySelector(q);
    one("details").open = true;
    one("[data-countdown-days]").textContent = "120";
    await d.fonts.ready;
    const image = one(".valor-stl__image-wrap"),
      pop = one(".valor-stl__popover");
    const boxes = [
      ...d.querySelectorAll(
        ".valor-countdown__unit,.valor-stl__mobile-product,.valor-lookbook__card,.valor-lookbook__card-info,.valor-lookbook__price,.valor-countdown-button,.valor-stl__popover",
      ),
    ];
    for (let w = 300; w <= 2600; w++) {
      frame.style.width = w + "px";
      if (d.documentElement.scrollWidth > d.documentElement.clientWidth + 1)
        return { w, page: d.documentElement.scrollWidth };
      const large = boxes.find((e) => e.scrollWidth > e.clientWidth + 1);
      if (large) return { w, box: large.className, width: large.clientWidth, scroll: large.scrollWidth };
      if (w >= 990) {
        const a = image.getBoundingClientRect(),
          b = pop.getBoundingClientRect();
        if (b.left < a.left || b.right > a.right || b.top < a.top || b.bottom > a.bottom) return { w, edge: true };
      }
    }
    return null;
  });
  assert.equal(error, null, JSON.stringify(error));
});

test("timer rows use four cells when they fit, then two or one, with or without copy beside them", async (t) => {
  const page = await open(t);
  const timers = [];
  for (const alignment of ["left", "center"]) {
    for (const size of [26, 36, 44, 60, 80, 108]) {
      const timer = model("countdown-timer");
      timer.id = alignment + size;
      Object.assign(timer.settings, { alignment, number_px: size });
      timers.push(markup("countdown-timer", timer));
    }
  }
  await screen(page, 750, timers.join(""));
  const errors = [];
  for (const width of [750, 990, 1280, 1440]) {
    await page.setViewportSize({ width, height: 900 });
    const results = await page.locator("valor-countdown-timer").evaluateAll((timers) =>
      timers.map((timer) => {
        const inner = timer.querySelector(".valor-countdown__inner");
        const style = getComputedStyle(inner);
        const area = inner.clientWidth - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight);
        const centered = timer.classList.contains("valor-align-center");
        const room = centered ? area : Math.max(400, area * 0.55);
        const units = [...timer.querySelectorAll(".valor-countdown__unit")];
        const size = parseFloat(getComputedStyle(units[0]).fontSize);
        const cell = 2 * size + 26; // Three digits with the cell padding and borders.
        const expected = room >= 4 * cell + 24 ? [4] : room >= 2 * cell + 8 ? [2, 2] : [1, 1, 1, 1];
        const rows = new Map();
        for (const e of units) rows.set(e.offsetTop, (rows.get(e.offsetTop) || 0) + 1);
        return { centered, size, expected, actual: [...rows.values()] };
      }),
    );
    for (const result of results) {
      if (String(result.actual) !== String(result.expected)) errors.push({ width, ...result });
    }
  }
  assert.deepEqual(errors, []);
});

test("short default labels stay whole in two rows on phones and one above", async (t) => {
  const page = await open(t);
  const s = model("countdown-timer");
  await screen(page, 390, markup("countdown-timer", s));
  for (const width of widths) {
    await page.setViewportSize({ width, height: 900 });
    const rows = await page.locator(".valor-countdown__unit").evaluateAll((units) =>
      units.map((e) => {
        const r = document.createRange();
        r.selectNodeContents(e.lastElementChild);
        return [e.offsetTop, r.getClientRects().length];
      }),
    );
    assert.equal(new Set(rows.map((r) => r[0])).size, width < 750 ? 2 : 1, JSON.stringify(rows));
    assert.deepEqual(
      rows.map((r) => r[1]),
      [1, 1, 1, 1],
      String(width),
    );
  }
});

test("saved copy and independent headings, the example and the list on both sides of 750", async (t) => {
  const page = await open(t);
  const book = model("lookbook"),
    shop = model("shop-the-look"),
    timer = model("countdown-timer");
  for (const s of [book, shop, timer])
    Object.assign(s.settings, { heading_alignment: "right", alignment: "left", content_alignment: "left" });
  Object.assign(book.settings, {
    card_title_px: 28,
    card_price_px: 21,
    card_title_alignment: "center",
    card_text_alignment: "right",
  });
  book.blocks[0].settings.product = "";
  Object.assign(shop.settings, {
    list_title_px: 30,
    list_title_px_mobile: 11,
    list_price_px: 21,
    list_price_px_mobile: 9,
    product_title_alignment: "center",
    product_text_alignment: "right",
    view_product_text: "See & choose",
  });
  const html = markup("countdown-timer", timer) + markup("shop-the-look", shop) + markup("lookbook", book, editor);
  assert.ok(html.includes("See &amp; choose"));
  assert.equal((markup("lookbook", book).match(/class="valor-lookbook__card-title/g) || []).length, 7);
  assert.match(html, /<span class="valor-lookbook__card-title">/);
  await screen(page, 749, html);
  for (const width of widths) {
    await page.setViewportSize({ width, height: 900 });
    const result = await page.evaluate(() => {
      const all = (q) => [...document.querySelectorAll(q)];
      const size = (q) => getComputedStyle(document.querySelector(q)).fontSize;
      const align = (q) => all(q).map((e) => getComputedStyle(e).textAlign);
      document.querySelector("details").open = true;
      return {
        headers: align("h2"),
        copy: align(".valor-prose"),
        list: [size(".valor-stl__mobile-product-title"), size(".valor-stl__mobile-product-price")],
        names: align(".valor-stl__mobile-product-title,.valor-stl__popover-title"),
        prices: align(".valor-stl__mobile-product-price,.valor-stl__popover-price"),
        example: [
          size(".valor-lookbook__card-title"),
          size(".valor-lookbook__price-current"),
          align(".valor-lookbook__card-title")[0],
          getComputedStyle(document.querySelector(".valor-lookbook__price")).justifyContent,
        ],
      };
    });
    assert.deepEqual(result.headers, ["end", "end", "end"]);
    assert.deepEqual([...new Set(result.copy)], ["start"]);
    assert.deepEqual(result.list, width < 750 ? ["11px", "9px"] : ["30px", "21px"]);
    assert.deepEqual([...new Set(result.names)], ["center"]);
    assert.deepEqual([...new Set(result.prices)], ["end"]);
    if (width >= 750) assert.deepEqual(result.example, ["28px", "21px", "center", "end"]);
  }
});

test("empty, square and panoramic pictures keep a centered product and keyboard target inside", async (t) => {
  const page = await open(t, { javaScriptEnabled: false });
  const failures = [];
  for (const image of ["", 1, 2, 8]) {
    const s = model("shop-the-look");
    s.settings.layout = "side_by_side";
    s.blocks[0].settings.y_position = 50;
    s.settings.image = image
      ? {
          src:
            "data:image/svg+xml," +
            encodeURIComponent(
              '<svg xmlns="http://www.w3.org/2000/svg" width="' + 600 * image + '" height="600"></svg>',
            ),
          width: 600 * image,
          height: 600,
        }
      : "";
    await screen(page, 990, markup("shop-the-look", s));
    const checks = await page.locator("details").evaluateAll((items) =>
      items.map((d) => {
        d.open = true;
        const e = d.querySelector(".valor-stl__popover");
        const a = d.parentElement.getBoundingClientRect(),
          b = e.getBoundingClientRect();
        return [
          b.width > 0 &&
            b.height > 0 &&
            b.left >= a.left &&
            b.top >= a.top &&
            b.right <= a.right &&
            b.bottom <= a.bottom,
          e.scrollHeight <= e.clientHeight + 1,
        ];
      }),
    );
    if (!checks.every(([fits, readable]) => fits && readable)) failures.push([image, checks]);
    if (image === 8) {
      await screen(page, 990, markup("shop-the-look", resize(s, 108)));
      await page.keyboard.press("Tab");
      await page.locator("summary").first().focus();
      await page.keyboard.press("Enter");
      const height = await page.locator("details[open] .valor-stl__popover").evaluate((e) => e.clientHeight);
      if (height < 108) failures.push(["no room for a line of the product", height]);
    }
  }
  assert.deepEqual(failures, []);
});

test("each role at maximum while its neighbors stay small, including a larger browser default", async (t) => {
  const page = await open(t);
  const items = [];
  for (const name of names) {
    const roles = schemas[name].settings.map((f) => f.id).filter((k) => k?.endsWith("_px"));
    for (const role of roles) {
      const s = resize(model(name), 8);
      s.settings[role] = s.settings[role + "_mobile"] = 108;
      s.id = role + "-" + name;
      if (name === "countdown-timer") {
        Object.assign(s.settings, { days_text: "WWW", button_label: word });
      } else if (name === "shop-the-look") {
        s.blocks = s.blocks.slice(0, 1);
        s.settings.layout = "side_by_side";
        s.blocks[0].settings.product.title = word;
      } else {
        s.blocks = s.blocks.slice(0, 3);
        s.settings.desktop_layout = "6";
      }
      items.push(markup(name, s, editor));
    }
  }
  await screen(page, 390, items.join(""), "html {font-size: 125%}");
  await page.evaluate(() => {
    document.querySelectorAll("details").forEach((d) => (d.open = true));
    document.querySelectorAll("[data-cart-error], [data-countdown-expired]").forEach((e) => {
      e.hidden = false;
      e.textContent = "Some very long error message";
    });
  });
  for (const width of [390, 750, 990, 1440]) {
    await page.setViewportSize({ width, height: 900 });
    const broken = await page.evaluate(() => {
      const all = [
        ...document.querySelectorAll(
          ".valor-countdown__unit,.valor-countdown__copy,.valor-stl__popover,.valor-stl__mobile-product,.valor-lookbook__card,.valor-lookbook__card-info,.valor-intro,.valor-lookbook__card-error",
        ),
      ];
      return all
        .filter((e) => e.scrollWidth > e.clientWidth + 1)
        .map((e) => [e.closest(".shopify-section").id, e.className, e.scrollWidth, e.clientWidth]);
    });
    assert.deepEqual(broken.slice(0, 5), [], String(width));
  }
});

test("only Lookbook supplies a size class to the visible compare label", () => {
  const label = "snippets/price-compare-label.liquid";
  const settings = { compare_at_price_label: "Last month" };
  assert.match(render(label, { settings }), /class="valor-price-compare-label">Last month</);
  assert.match(render(label, { settings, visually_hidden: true }), /class="visually-hidden">Last month</);
  const card = markup("lookbook", model("lookbook"));
  assert.match(card, /class="valor-lookbook__compare-label">Regular price</);
  assert.doesNotMatch(card, /class="valor-price-compare-label"/);
  const hidden = render(label, {
    settings: { compare_at_price_label: "" },
    class_name: "valor-lookbook__compare-label",
  });
  assert.match(hidden, /class="visually-hidden">Regular price</);
});
