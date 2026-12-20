const test = require("node:test");
const assert = require("node:assert/strict");
const { writeFileSync } = require("node:fs");
const { tmpdir } = require("node:os");
const { join } = require("node:path");
const { read, stylesheetOf } = require("./footer-fixture.cjs");
const { sectionPages, render, markup, model, settings, themeSettings, schemaLabel } = require("./section-render.cjs");
const { main, sample, section, pageHtml } = require("./product-fixture.cjs");

const open = sectionPages(5000, false);
const positions = (width) => (width < 750 ? ["left", "center", "right"] : ["left", "right"]);
const theme = { button_background_color: "#112233", button_text_color: "#eeeeee", button_border_color: "#aa1122" };
const hover = { button_hover_background_color: "#113355", button_hover_text_color: "#cccccc", button_hover_border_color: "#ffee00" };

test("Back to top has its own colors, border and two round sizes after the positions", () => {
  const start = themeSettings.findIndex((s) => s.id === "back_to_top_position_mobile") + 1;
  const fields = themeSettings.slice(start, start + 6);
  assert.deepEqual(fields.map((f) => f.id), [
    "back_to_top_background_color", "back_to_top_text_color", "back_to_top_border_color",
    "back_to_top_border_width", "back_to_top_button_px", "back_to_top_button_px_mobile",
  ]);
  assert.deepEqual(fields.map((f) => schemaLabel(f.label)), [
    "Background color", "Arrow and text color", "Border color", "Border thickness", "Button size (desktop)", "Button size (mobile)",
  ]);
  for (const [i, f] of fields.entries()) {
    const condition = i === 2 ? " and settings.back_to_top_border_width > 0" :
      i === 5 ? " and settings.back_to_top_position_mobile != 'center'" : "";
    assert.equal(f.visible_if, "{{ settings.enable_back_to_top" + condition + " }}");
    if (i < 3) assert.deepEqual([f.type, f.default], ["color", undefined]);
    else assert.deepEqual([f.type, f.min, f.max, f.step, f.unit, f.default], i === 3 ?
      ["range", 0, 8, 0.5, "px", themeSettings.find((s) => s.id === "button_border_width").default] :
      ["range", 32, 88, 2, "px", 44]);
  }
  assert.match(schemaLabel(themeSettings.find((s) => s.id === "back_to_top_px_mobile").info), /center/i);
  assert.equal(render("snippets/back-to-top.liquid", { settings: { enable_back_to_top: false } }).trim(), "");
});

async function show(page, width, position, options = {}, scroll = false) {
  const ctx = { settings: {
    ...settings, color_schemes: [{ id: "page", settings: { text: "#101010", background: "#ffffff" } }],
    back_to_top_position_desktop: position, back_to_top_position_mobile: position, ...options,
  } };
  await page.setViewportSize({ width, height: 640 });
  await page.mouse.move(2, 2);
  await page.setContent("<!doctype html>" + render("snippets/css-variables.liquid", ctx) +
    "<style>" + read("assets/critical.css") + read("assets/back-to-top.css") +
    "body{height:2000px}button{transition:none!important}</style>" + render("snippets/back-to-top.liquid", ctx));
  const button = page.locator("button");
  if (scroll) {
    await page.addScriptTag({ content: read("assets/back-to-top.js") });
    await page.evaluate(() => window.scrollTo(0, 500));
    await page.waitForSelector(".is-visible");
  } else {
    await button.evaluate((b) => {
      b.hidden = false;
      b.classList.add("is-visible");
    });
  }
  return button;
}

function measure(button) {
  return button.evaluate((b) => {
    const box = (el) => {
      const { x, y, width, height } = el.getBoundingClientRect();
      return [x, y, width, height];
    };
    const s = getComputedStyle(b);
    const arrow = b.querySelector("svg");
    return {
      button: box(b), arrow: box(arrow), label: box(b.querySelector(".valor-back-to-top__label")),
      colors: [s.backgroundColor, s.color, s.borderTopColor], border: s.borderTopWidth, opacity: s.opacity,
      stroke: getComputedStyle(arrow).stroke, line: getComputedStyle(arrow).strokeWidth,
    };
  });
}

test("all default positions follow scheme, button and hover colors at both sides of 750 px", async (t) => {
  const page = await open(t);
  const samples = [];
  for (const width of [390, 749, 750, 1280]) {
    const margin = width < 750 ? 16 : 24;
    for (const pos of positions(width)) {
      for (const base of [{}, theme]) {
        for (const over of [{}, hover]) {
          const b = await show(page, width, pos, { ...base, ...over });
          const normal = await measure(b);
          await b.hover();
          const pointed = await measure(b);
          samples.push({ width, pos, normal, pointed });
          if (pos === "center") {
            assert.equal(normal.button[3], 40);
            assert.ok(normal.label[2] > 0);
          } else {
            assert.deepEqual(normal.button, [pos === "left" ? margin : width - margin - 44, 576, 44, 44]);
            assert.deepEqual(normal.arrow.slice(2), [18, 18]);
          }
          assert.deepEqual(normal.colors, base === theme ?
            ["rgb(17, 34, 51)", "rgb(238, 238, 238)", "rgb(170, 17, 34)"] :
            ["rgba(0, 0, 0, 0)", "rgb(16, 16, 16)", "rgb(16, 16, 16)"]);
          assert.deepEqual(pointed.colors, over === hover ?
            ["rgb(17, 51, 85)", "rgb(204, 204, 204)", "rgb(255, 238, 0)"] : normal.colors);
          assert.equal(pointed.opacity, over === hover ? "1" : "0.85");
        }
      }
    }
  }
  if (process.env.VALOR_TOP_SNAPSHOT) {
    const file = "valor-top-" + process.env.VALOR_BROWSER + "-" + process.env.VALOR_TOP_SNAPSHOT + ".json";
    writeFileSync(join(tmpdir(), file), JSON.stringify(samples));
  }
});

test("corner and center honor local colors on hover, including the implicit border", async (t) => {
  const page = await open(t);
  for (const pos of positions(320)) {
    for (const border of ["", "#0000ff"]) {
      const b = await show(page, 320, pos, {
        ...theme, ...hover, back_to_top_background_color: "#008800",
        back_to_top_text_color: "#ffff00", back_to_top_border_color: border, back_to_top_border_width: 8,
        back_to_top_button_px_mobile: 88,
      });
      const normal = await measure(b);
      assert.deepEqual(normal.colors, ["rgb(0, 136, 0)", "rgb(255, 255, 0)", border ? "rgb(0, 0, 255)" : "rgb(0, 136, 0)"]);
      assert.equal(normal.stroke, normal.colors[1]);
      assert.equal(normal.border, "8px");
      await b.hover();
      const pointed = await measure(b);
      assert.deepEqual(pointed.colors, normal.colors);
      assert.equal(pointed.opacity, "0.85");
      if (pos === "center") {
        assert.equal(normal.button[3], 40);
        assert.ok(Math.abs(normal.arrow[2] - 18) < 0.02);
      }
    }
  }
});

test("the center pill grows with its label and can override just text or just border", async (t) => {
  const page = await open(t);
  for (const [setting, index] of [["back_to_top_text_color", 1], ["back_to_top_border_color", 2]]) {
    const b = await show(page, 320, "center", {
      ...theme, ...hover, [setting]: "#00ff00", back_to_top_px_mobile: 36, back_to_top_button_px_mobile: 32,
    });
    const normal = await measure(b);
    const colors = ["rgb(17, 34, 51)", "rgb(238, 238, 238)", "rgb(170, 17, 34)"];
    colors[index] = "rgb(0, 255, 0)";
    assert.deepEqual(normal.colors, colors);
    assert.ok(normal.button[3] > 40 && Math.abs(normal.arrow[2] - 36 * 1.385) < 0.02);
    await b.hover();
    assert.deepEqual((await measure(b)).colors, colors);
  }
});

test("the border fits inside the diameter and the whole arrow scales, including its stroke", async (t) => {
  const page = await open(t);
  for (const width of [320, 750]) {
    for (const size of [32, 88]) {
      for (const border of [0, 8]) {
        const b = await show(page, width, "left", {
          back_to_top_button_px: width === 750 ? size : 44, back_to_top_button_px_mobile: width < 750 ? size : 44,
          back_to_top_border_width: border,
        });
        const m = await measure(b);
        assert.deepEqual(m.button.slice(2), [size, size]);
        assert.equal(m.border, border + "px");
        assert.ok(m.arrow.slice(2).every((n) => Math.abs(n - size * 18 / 44) < 0.02));
        assert.equal(m.line, "2px");
        assert.equal(await b.locator("svg").getAttribute("viewBox"), "0 0 24 24");
      }
    }
  }
  const b = await show(page, 750, "right", { button_border_width: 8 });
  assert.equal((await measure(b)).border, await b.evaluate(() => {
    const ref = document.createElement("div");
    ref.style.border = "1.5px solid";
    document.body.append(ref);
    return getComputedStyle(ref).borderTopWidth;
  }));
});

test("at 320 px the largest button has room for keyboard focus and scrolls to the top", async (t) => {
  for (const pos of positions(320)) {
    const page = await open(t);
    const b = await show(page, 320, pos, {
      back_to_top_button_px_mobile: 88, back_to_top_background_color: "#101010", back_to_top_border_width: 8,
    }, true);
    await page.keyboard.press("Tab");
    const ring = await b.evaluate((el) => {
      const s = getComputedStyle(el);
      return el.matches(":focus-visible") && s.outlineStyle === "solid" && s.boxShadow.startsWith("rgb(255, 255, 255)") &&
        s.outlineColor === "rgb(16, 16, 16)" && parseFloat(s.outlineOffset) + parseFloat(s.outlineWidth);
    });
    const [x, y, w, h] = (await measure(b)).button;
    assert.ok(ring >= 4 && x >= ring && x + w + ring <= 320 && y >= ring);
    assert.equal(y + h, 620);
    if (pos !== "center") assert.equal(w, 88);
    await page.keyboard.press("Enter");
    await page.waitForFunction(() => window.scrollY === 0 && !document.querySelector(".is-visible"));
  }
});

const sticky = "[data-sticky-atc]";
const topButton = ".valor-back-to-top";
const edge = 3400 - 700;
const waitForHiddenBar = (page) => page.waitForSelector(sticky + "[hidden]", { state: "attached" });

function footerSection(name) {
  const data = model(name);
  if (name === "footer-bar") data.blocks = data.blocks.filter((b) => b.type === "legal_guarantee");
  else data.blocks.find((b) => b.type === "text").settings.subtext = "<p>Store information</p>".repeat(32);
  return markup(name, data, { form: {} }).replace('class="shopify-section ', 'class="shopify-section shopify-section-group-footer-group ');
}

async function productPage(t, width, { size = 44, group = ["footer-bar", "footer"], motion = "reduce", sold = false, short = false } = {}) {
  const page = await open(t, { viewport: { width, height: 700 }, reducedMotion: motion });
  const product = section(main, {
    types: ["title", "price", "buy_buttons"], local: { enable_sticky_add_to_cart: true }, product: sample(sold ? 2 : 0),
  });
  const top = render("snippets/back-to-top.liquid", { settings: {
    ...settings, back_to_top_position_mobile: "right", back_to_top_position_desktop: "right",
    back_to_top_button_px: size, back_to_top_button_px_mobile: size,
  } });
  const space = short ? "" : "height:3400px;padding-top:800px";
  await page.setContent(pageHtml(
    '<main id="MainContent" tabindex="-1" style="' + space + '">' + product + '</main>' +
    '<footer class="valor-footer-group">' + group.map(footerSection).join("") + '</footer>' +
    '<button style="position:fixed;top:0" id="before">Before</button>' + top +
    '<button style="position:fixed;top:0" id="after">After</button>',
  ));
  await page.addStyleTag({ content: [
    stylesheetOf("sections/footer.liquid"), stylesheetOf("snippets/locale-picker.liquid"),
    read("assets/footer-bar.css"), read("assets/back-to-top.css"),
  ].join("\n") });
  await page.addScriptTag({ content: read("assets/product-info.js") });
  await page.addScriptTag({ content: read("assets/back-to-top.js") });
  await page.evaluate(() => new Promise(requestAnimationFrame));
  return page;
}

async function showBar(page, y = edge) {
  await page.evaluate((y) => scrollTo(0, y), y);
  await page.waitForSelector(sticky + ".is-visible");
  await page.waitForFunction((s) => Math.abs(document.querySelector(s).getBoundingClientRect().bottom - innerHeight) < 0.1, sticky);
}

async function checkTop(page, box, shown) {
  await page.locator("#before").focus();
  await page.keyboard.press("Tab");
  assert.deepEqual(await page.locator(topButton).evaluate((el, box) => [
    el.getClientRects().length > 0,
    el.contains(document.elementFromPoint(box.x + box.width / 2, box.y + 5)),
    document.activeElement === el,
  ], box), [shown, shown, shown]);
}

for (const width of [390, 1280]) {
  test("Back to top yields to the sticky action only after the buy group passes at " + width, async (t) => {
    const page = await productPage(t, width);
    const snapshots = [];
    const record = () => page.evaluate(() => {
      const box = (s) => {
        const el = document.querySelector(s);
        const { x, y, width, height } = el.getBoundingClientRect();
        const style = getComputedStyle(el);
        return [x, y, width, height, style.display, style.fontSize, style.color, style.backgroundColor, el.innerText];
      };
      return [scrollY, ...["[data-add-button]", "[data-sticky-atc]", "[data-sticky-add-button]", ".valor-mp__sticky-atc-price",
        ".valor-back-to-top"].map(box)];
    });
    assert.ok((await page.locator("[data-add-button]").boundingBox()).y > 700);
    assert.equal(await page.locator(sticky).isVisible(), false);
    snapshots.push(await record());
    await page.evaluate(() => scrollTo(0, 500));
    const button = await page.waitForSelector(topButton + ".is-visible");
    const box = await button.boundingBox();
    await checkTop(page, box, true);
    snapshots.push(await record());
    await showBar(page);
    assert.equal((await page.locator("footer").boundingBox()).y, 700);
    await checkTop(page, box, false);
    snapshots.push(await record());
    await page.evaluate(() => scrollTo(0, 500));
    await waitForHiddenBar(page);
    await checkTop(page, box, true);
    snapshots.push(await record());
    if (process.env.VALOR_TOP_SNAPSHOT) {
      const file = "valor-sticky-" + width + "-" + process.env.VALOR_BROWSER + "-" + process.env.VALOR_TOP_SNAPSHOT + ".json";
      writeFileSync(join(tmpdir(), file), JSON.stringify(snapshots));
    }
  });

  test("the first footer pixel releases focus and Back to top immediately with reduced motion at " + width, async (t) => {
    const page = await productPage(t, width);
    await showBar(page);
    await page.locator("[data-sticky-add-button]").focus();
    assert.deepEqual(await page.locator(sticky).evaluate((bar) => {
      scrollBy(0, 1);
      dispatchEvent(new Event("scroll"));
      const footer = document.querySelector("footer");
      return [footer.getBoundingClientRect().top, bar.hidden, document.activeElement === footer, scrollY,
        document.querySelector(".valor-back-to-top").offsetWidth];
    }), [699, true, true, edge + 1, 44]);
    await page.keyboard.press("Tab");
    assert.equal(await page.locator(".valor-footer-bar__legal:focus").count(), 1);
    assert.equal(await page.locator("footer").getAttribute("tabindex"), null);
    await showBar(page, edge - 1);
    assert.equal(await page.locator(".valor-footer-bar__legal:focus").count(), 1);
  });

  test("focus goes to the returning buy button, the visible group or the main landmark at " + width, async (t) => {
    const page = await productPage(t, width);
    await showBar(page);
    await page.locator("[data-sticky-add-button]").focus();
    await page.locator("[data-add-button]").evaluate((el) => el.scrollIntoView({ block: "center" }));
    await waitForHiddenBar(page);
    assert.equal(await page.locator("[data-add-button]:focus").count(), 1);
    await showBar(page);
    await page.locator("[data-sticky-add-button]").focus();
    await page.locator("[data-add-button]").evaluate((el) => {
      el.disabled = true;
      el.scrollIntoView({ block: "center" });
    });
    await waitForHiddenBar(page);
    assert.equal(await page.locator(".valor-mp__buy:focus").count(), 1);
    await showBar(page);
    await page.locator("[data-sticky-add-button]").focus();
    await page.evaluate(() => scrollTo(0, 0));
    await waitForHiddenBar(page);
    assert.equal(await page.locator("#MainContent:focus").count(), 1);
    assert.equal(await page.locator(".valor-mp__buy").getAttribute("tabindex"), null);
  });

  for (const size of [44, 88]) {
    test("payment, copyright and Back to top are reachable at the end of a tall footer at " + width + " / " + size, async (t) => {
      const page = await productPage(t, width, { size });
      await page.evaluate(() => scrollTo(0, 500));
      const box = await (await page.waitForSelector(topButton + ".is-visible")).boundingBox();
      assert.equal(box.width, size);
      await checkTop(page, box, true);
      await showBar(page);
      await checkTop(page, box, false);
      await page.evaluate(() => scrollTo(0, document.documentElement.scrollHeight));
      await waitForHiddenBar(page);
      assert.ok((await page.locator("footer").boundingBox()).y < 0);
      for (const selector of [".valor-footer__payment-item:last-child svg", ".valor-footer__copyright-text"]) {
        assert.equal(await page.locator(selector).evaluate((el) => {
          const r = el.getBoundingClientRect();
          const target = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2);
          return r.top >= 0 && r.bottom <= innerHeight && r.width > 0 && r.height > 0 && el.contains(target);
        }), true, selector);
      }
      await checkTop(page, box, true);
      await showBar(page, edge - 1);
      assert.equal(await page.locator(topButton + ":focus, [data-sticky-add-button]:focus").count(), 0);
      await checkTop(page, box, false);
    });
  }
}

test("returning to the form before the next frame cancels a pending show", async (t) => {
  const page = await productPage(t, 390, { motion: "no-preference" });
  assert.equal(await page.locator(sticky).evaluate(async (bar, y) => {
    scrollTo(0, y);
    dispatchEvent(new Event("scroll"));
    scrollTo(0, 500);
    dispatchEvent(new Event("scroll"));
    await new Promise(requestAnimationFrame);
    return bar.classList.contains("is-visible");
  }, edge - 10), false);
});

async function pauseTimers(page) {
  await page.clock.install({ time: new Date("2026-01-01T10:00:00Z") });
  await page.clock.pauseAt(new Date("2026-01-01T10:01:00Z"));
}

test("scrolling continuously through the form cannot postpone the end of the slide", async (t) => {
  const page = await productPage(t, 1280, { motion: "no-preference" });
  await showBar(page);
  await pauseTimers(page);
  for (const y of [500, 510, 520]) {
    await page.evaluate((y) => {
      scrollTo(0, y);
      dispatchEvent(new Event("scroll"));
    }, y);
    await page.clock.runFor(80);
  }
  assert.equal(await page.evaluate(() => document.querySelector("[data-sticky-atc]").hidden), false);
  await page.clock.runFor(20);
  assert.equal(await page.evaluate(() => document.querySelector("[data-sticky-atc]").hidden), true);
});

test("a lone Footer bar starts the slide, blocks focus during exit and lets a reversal win", async (t) => {
  const page = await productPage(t, 390, { group: ["footer-bar"], motion: "no-preference" });
  await showBar(page);
  await page.locator("[data-sticky-add-button]").focus();
  await pauseTimers(page);
  assert.deepEqual(await page.locator(sticky).evaluate((bar) => {
    scrollBy(0, 1);
    dispatchEvent(new Event("scroll"));
    bar.querySelector("button").focus({ preventScroll: true });
    return [bar.classList.contains("is-visible"), bar.hidden, document.activeElement.matches("footer"),
      document.querySelector(".valor-back-to-top").offsetWidth];
  }), [false, false, true, 0]);
  await page.keyboard.press("Tab");
  assert.equal(await page.locator(".valor-footer-bar__legal:focus").count(), 1);
  await page.evaluate((y) => {
    scrollTo(0, y);
    dispatchEvent(new Event("scroll"));
  }, edge - 1);
  await page.clock.runFor(300);
  assert.equal(await page.locator(sticky + ".is-visible").isVisible(), true);
  await page.clock.resume();
  await page.locator("#before").focus();
  await page.evaluate((y) => scrollTo(0, y), edge + 1);
  await waitForHiddenBar(page);
  assert.equal(await page.locator("#before:focus").count(), 1);
  assert.equal(await page.locator(topButton).isVisible(), true);
});

test("a resize, an empty or hidden group, section replacement and product reconnect use the current boxes", async (t) => {
  const page = await productPage(t, 1280, { group: [] });
  // Keep the scroll offset fixed as sections disappear and return.
  await page.evaluate(() => { document.body.style.paddingBottom = "800px"; });
  await showBar(page, edge + 1);
  const group = page.locator("footer");
  assert.equal((await group.boundingBox()).height, 0);
  await group.evaluate((el, html) => { el.innerHTML = html; }, footerSection("footer-bar"));
  await waitForHiddenBar(page);
  await group.evaluate((el) => { el.hidden = true; });
  await showBar(page, edge + 1);
  await group.evaluate((el) => { el.hidden = false; });
  await waitForHiddenBar(page);
  await group.evaluate((el) => { el.style.visibility = "hidden"; });
  await showBar(page, edge + 2);
  await group.evaluate((el) => { el.style.visibility = ""; });
  await page.evaluate(() => scrollBy(0, -1));
  await waitForHiddenBar(page);
  await page.setViewportSize({ width: 1280, height: 698 });
  await page.waitForSelector(sticky + ".is-visible");
  await page.locator(".valor-mp").evaluate((el) => el.parentNode.append(el));
  await page.setViewportSize({ width: 1280, height: 700 });
  await waitForHiddenBar(page);
  await group.evaluate((el) => el.remove());
  await page.waitForSelector(sticky + ".is-visible");
});

test("short pages stay clear and a sold-out action still gives way to the footer", async (t) => {
  const short = await productPage(t, 1280, { short: true, group: ["footer-bar"] });
  await short.evaluate(() => scrollTo(0, document.documentElement.scrollHeight));
  assert.ok((await short.locator("footer").boundingBox()).y < 700);
  assert.equal(await short.locator(sticky).isVisible(), false);
  assert.equal(await short.locator(topButton + ".is-visible").count(), 0);
  const page = await productPage(t, 390, { sold: true });
  await showBar(page);
  assert.equal(await page.locator("[data-sticky-add-button]").isDisabled(), true);
  await page.evaluate(() => scrollBy(0, 1));
  await waitForHiddenBar(page);
});
