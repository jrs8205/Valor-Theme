const { test, before, after } = require("node:test");
const assert = require("node:assert/strict");
const { engine, read } = require("./footer-fixture.cjs");
const { model, schemas, markup, screen, sampleImage } = require("./section-render.cjs");
const rich = "rich-text",
  image = "image-with-text",
  news = "newsletter",
  custom = "custom-liquid",
  text = "blocks/text",
  group = "blocks/group";
const names = [rich, image, news];
const opts = (s, type) => s.blocks.find((b) => b.type === type).settings;
const directions = ["left", "center", "right"];
let browser;
before(async () => {
  browser = await engine.launch();
});
after(async () => {
  await Promise.race([browser?.close(), new Promise((resolve) => setTimeout(resolve, 5000).unref())]);
});
async function open(t) {
  const page = await browser.newPage({ reducedMotion: "reduce" });
  page.setDefaultTimeout(3000);
  t.after(() => page.close());
  return page;
}

test("editor groups stay populated, preserve saved alignment values and put both sizes with the text", () => {
  const locale = JSON.parse(read("locales/en.default.schema.json"));
  for (const name of [...names, custom, text, group]) {
    const schema = schemas[name];
    assert.doesNotMatch(
      read((name.startsWith("blocks/") ? "" : "sections/") + name + ".liquid"),
      /\b(?:heading_size|text_size)\b/,
    );
    for (const owner of [schema, ...(schema.blocks || [])]) {
      if (owner.type === "@theme") continue;
      let header;
      const fields = owner.settings;
      assert.ok(fields?.length, name + " " + owner.type);
      for (const [i, s] of fields.entries()) {
        if (s.type === "header") {
          header = s.content;
          assert.ok(fields[i + 1]?.id && !fields[i + 1].visible_if, name + " " + header);
        }
        assert.ok(header, name + " " + s.id);
        for (const str of [s.content, s.label, s.info, ...(s.options || []).map((o) => o.label)])
          if (str?.startsWith("t:"))
            assert.ok(
              str
                .slice(2)
                .split(".")
                .reduce((o, k) => o?.[k], locale),
              str,
            );
        if (/^(heading|text|caption|button_label|button_label_2|button_text|custom_liquid)$/.test(s.id)) {
          const id =
            {
              button_label: owner.type === "buttons" ? "button_1" : "button",
              button_label_2: "button_2",
              button_text: "button",
              custom_liquid: "text",
            }[s.id] || s.id;
          assert.deepEqual(
            fields.slice(i + 1, i + 3).map((x) => x.id),
            [id + "_px", id + "_px_mobile"],
            name + " " + s.id,
          );
        }
        if (s.id?.endsWith("heading_alignment")) {
          assert.equal(s.default, "text");
          assert.deepEqual(
            s.options.map((o) => o.value),
            ["text", ...directions],
          );
          assert.equal(header, "t:labels.heading");
        }
        if (s.id?.endsWith("content_alignment"))
          assert.deepEqual(
            s.options.map((o) => o.value),
            directions,
          );
        if (["button", "buttons"].includes(owner.type) && s.id && !s.id.startsWith("show_")) {
          const which = owner.type === "button" ? "" : s.id.includes("_2") ? "_2" : "_1";
          assert.equal(s.visible_if, "{{ block.settings.show_button" + which + " }}");
          assert.equal(header, owner.type === "button" ? "t:labels.button" : "t:labels.button" + which);
        }
      }
    }
  }
  const font = schemas[text].settings.find((s) => s.id === "text_style");
  assert.deepEqual(
    font.options.map((o) => o.value),
    ["valor-text--title", "valor-text--normal"],
  );
  assert.equal(font.default, "valor-text--title");
  assert.equal(locale.labels.text_style, "Font");
  assert.equal(locale.options.text_style.normal, "Body");
});

test("saved alignments move the heading until overridden, including both phone choices and RTL", async (t) => {
  const page = await open(t);
  for (const width of [390, 750, 1440]) {
    const rows = [];
    for (const name of names)
      for (const body of directions)
        for (const heading of ["text", ...directions]) {
          const s = model(name);
          s.settings.full_width = true;
          s.settings.content_alignment = body;
          s.settings.desktop_content_alignment = width < 750 ? "right" : body;
          s.settings.mobile_content_alignment = width < 750 ? body : "left";
          const h = opts(s, "heading");
          Object.assign(h, {
            heading: "<em>Heading</em>",
            heading_alignment: heading,
            desktop_heading_alignment: width < 750 ? "right" : heading,
            mobile_heading_alignment: width < 750 ? heading : "left",
          });
          opts(s, name === news ? "paragraph" : "text").text = "<p>Short copy</p>";
          s.id = "row" + rows.length;
          rows.push({ html: markup(name, s), body, heading: heading === "text" ? body : heading, name });
        }
    await screen(page, width, rows.map((r) => r.html).join(""));
    const bad = await page.evaluate(
      (rows) => {
        const errors = [];
        for (const dir of ["ltr", "rtl"]) {
          document.documentElement.dir = dir;
          [...document.querySelectorAll(".shopify-section")].forEach((root, i) => {
            const { body, heading, name } = rows[i];
            const h = root.querySelector("h2"),
              parent = h.parentElement.getBoundingClientRect();
            function check(box, choice, label) {
              const edge =
                choice === "center"
                  ? (box.left + box.right - parent.left - parent.right) / 2
                  : (choice === "left") === (dir === "ltr")
                    ? box.left - parent.left
                    : box.right - parent.right;
              if (Math.abs(edge) > 1) errors.push({ dir, heading, body, name, label, edge });
            }
            function ink(e) {
              const r = document.createRange();
              r.selectNodeContents(e);
              return r.getBoundingClientRect();
            }
            check(ink(h), heading, "heading");
            check(ink(root.querySelector(".rte p")), body, "body");
            const actions = root.querySelector(
              ".valor-rich-text__buttons,.valor-iwt__button-wrap,.valor-newsletter__form",
            );
            check(actions.getBoundingClientRect(), body, "actions");
            const message = root.querySelector(".valor-newsletter__message");
            if (message) check(ink(message), body, "feedback");
          });
        }
        return errors;
      },
      rows.map(({ html, ...rest }) => rest),
    );
    assert.deepEqual(bad.slice(0, 3), [], String(width));
  }
});

test("only marked rich copy scales all six heading levels, links, lists and inline emphasis", async (t) => {
  const page = await open(t);
  const html =
    '<p>One <strong><a href="#link">link</a></strong></p><ul><li>Shipping</li></ul>' +
    [1, 2, 3, 4, 5, 6].map((i) => "<h" + i + ">Title</h" + i + ">").join("");
  for (const width of [390, 749, 750, 800, 1440])
    for (const size of [16, 32]) {
      const body = names
        .map((name) => {
          const s = model(name);
          Object.assign(opts(s, name === news ? "paragraph" : "text"), {
            text: html,
            text_px: size,
            text_px_mobile: size,
          });
          return markup(name, s);
        })
        .join("");
      await screen(page, width, body + '<div class="rte" id="control"><h2>Unrelated</h2></div>');
      const values = await page
        .locator(".shopify-section .rte")
        .evaluateAll((els) =>
          els.map((e) =>
            [...e.querySelectorAll("p,strong,a,li,h1,h2,h3,h4,h5,h6")].map((x) =>
              parseFloat(getComputedStyle(x).fontSize),
            ),
          ),
        );
      const expected = [16, 16, 16, 16, ...(width < 750 ? [28, 24, 20] : [36, 30, 24]), 18, 16, 15].map(
        (x) => (x * size) / 16,
      );
      assert.deepEqual(
        values,
        names.map(() => expected),
      );
      const control = await page.locator("#control h2").evaluate((e) => parseFloat(getComputedStyle(e).fontSize));
      assert.ok(Math.abs(control - Math.max(24, Math.min(30, width * 0.03))) < 0.01);
    }
});

test("button switches, labels and destinations work separately, without empty rows or inherited line height", async (t) => {
  const page = await open(t);
  for (const name of [rich, image]) {
    const s = model(name),
      b = opts(s, name === rich ? "buttons" : "button");
    const row = name === rich ? ".valor-rich-text__buttons" : ".valor-iwt__button-wrap";
    for (const width of [390, 800])
      for (const missing of ["switch", "label", "url", "none"]) {
        const on = missing === "none";
        Object.assign(b, {
          show_button: on || missing !== "switch",
          show_button_1: missing !== "switch",
          button_label: missing === "label" ? "" : 'Shop & "save"',
          button_link: missing === "url" ? "" : "#shop",
          button_style: "link",
          button_px: 8,
          button_px_mobile: 8,
          button_1_px: 8,
          button_1_px_mobile: 8,
        });
        for (const second of name === rich ? [false, true] : [false]) {
          b.show_button_2 = second;
          await screen(page, width, markup(name, s));
          const links = page.locator(row + " a");
          assert.deepEqual(await links.evaluateAll((els) => els.map((e) => e.hash)), [
            ...(on ? ["#shop"] : []),
            ...(second ? ["#story"] : []),
          ]);
          assert.equal(await page.locator(row).count(), Number(on || second));
          if (on && !second) {
            assert.equal(await page.getByRole("link", { name: 'Shop & "save"', exact: true }).count(), 1);
            const box = await page.locator(row).boundingBox();
            const a = await links.boundingBox();
            assert.equal(box.height, a.height);
            assert.ok(box.height < 26);
            assert.ok(
              Math.abs((await links.evaluate((e) => parseFloat(getComputedStyle(e).textDecorationThickness))) - 0.8) <
                0.05,
            );
          }
        }
      }
  }
});

test("Newsletter has a translated or custom submit name, field-derived feedback and working form associations", async (t) => {
  const page = await open(t),
    s = model(news),
    b = opts(s, "email_form");
  const email = "person@example.com";
  for (const width of [390, 800])
    for (const size of [8, 15, 40, 108]) {
      Object.assign(b, {
        field_px: size,
        field_px_mobile: size,
        button_text: size === 15 ? "  " : 'Join & "save" <now>',
      });
      const label = size === 15 ? "Sign up for updates" : b.button_text;
      for (const success of [true, false]) {
        const form = { email, "posted_successfully?": success };
        if (!success) form.errors = { translated_fields: { email: "email" }, messages: { email: "is invalid" } };
        await screen(
          page,
          width,
          markup(news, s, {
            form,
            translations: {
              "newsletter.button_label": "Sign up for updates",
              "newsletter.label": 'Your "email"',
              "newsletter.success": "Welcome!",
            },
          }),
        );
        const input = page.getByRole("textbox", { name: 'Your "email"', exact: true });
        assert.equal(await input.count(), 1);
        assert.equal(await input.inputValue(), email);
        assert.equal(await input.getAttribute("placeholder"), 'Your "email"');
        assert.equal(await page.getByRole("button", { name: label, exact: true }).count(), 1);
        const result = await input.evaluate((e) => {
          const msg = document.getElementById(e.getAttribute("aria-describedby"));
          return [
            e.form.className,
            e.required,
            e.getAttribute("aria-invalid"),
            msg.innerText.trim().replace(/\s+/g, " "),
            parseFloat(getComputedStyle(msg).fontSize),
            getComputedStyle(e, "::placeholder").fontSize,
            document.documentElement.scrollWidth,
          ];
        });
        assert.deepEqual(result.slice(0, 4), [
          "valor-newsletter__form",
          true,
          success ? null : "true",
          success ? "Welcome!" : "Email is invalid",
        ]);
        assert.ok(Math.abs(result[4] - Math.max(8, (13 * size) / 15)) < 0.01);
        assert.equal(result[5], size + "px");
        assert.equal(result[6], width);
      }
    }
  await screen(page, 390, markup(news, s, { form: {} }));
  await page.locator("input[type=email]").focus();
  await page.keyboard.press("Tab");
  assert.equal(await page.locator("button").evaluate((e) => e === document.activeElement), true);
  assert.equal(await page.locator(".valor-newsletter__message").count(), 0);
});

test("Newsletter submit gains vertical padding only above its own 14 px default", async (t) => {
  const page = await open(t);
  const s = model(news);
  for (const width of [390, 1440]) {
    for (const px of [8, 14, 15, 40, 108]) {
      Object.assign(opts(s, "email_form"), { button_px: px, button_px_mobile: px, button_text: "Join" });
      await screen(page, width, markup(news, s));
      const [top, bottom, height] = await page.locator("button").evaluate((el) => {
        const style = getComputedStyle(el);
        return [parseFloat(style.paddingTop), parseFloat(style.paddingBottom), el.getBoundingClientRect().height];
      });
      assert.equal(top, bottom);
      if (px <= 14) assert.equal(top, 0);
      else assert.ok(top > 0 && height >= px * 1.6, JSON.stringify({ width, px, top, height }));
    }
  }
});

test("Custom Liquid only supplies inherited defaults and preserves styled descendants and empty output", async (t) => {
  const page = await open(t),
    s = model(custom);
  s.settings.custom_liquid = "";
  assert.doesNotMatch(markup(custom, s), /<section/);
  s.settings.custom_liquid = '<p>Plain</p><h2>Relative</h2><p style="font-size:19px;text-align:left">Styled</p>';
  for (const width of [390, 1440])
    for (const px of [16, 30]) {
      Object.assign(s.settings, { text_px: px, text_px_mobile: px, text_alignment: "right" });
      await screen(page, width, markup(custom, s));
      assert.deepEqual(
        await page
          .locator(".valor-custom-liquid__inner > *")
          .evaluateAll((nodes) =>
            nodes.map((e) => [parseFloat(getComputedStyle(e).fontSize), getComputedStyle(e).textAlign]),
          ),
        [
          [px, "end"],
          [1.5 * px, "end"],
          [19, "left"],
        ],
      );
    }
});

test("Text retains saved font choices, independent sizes and logical alignment in nested groups", async (t) => {
  const page = await open(t);
  const outer = model(group),
    inner = model(group);
  outer.settings.layout_direction = "valor-group--horizontal";
  outer.settings.padding = 200;
  outer.blocks = [model(text), inner];
  inner.settings.alignment = "flex-end";
  inner.blocks = [model(text), model(text)];
  const items = [outer.blocks[0], ...inner.blocks];
  ["title", "subtitle", "normal"].forEach((font, i) =>
    Object.assign(items[i].settings, {
      text_style: "valor-text--" + font,
      text: "WinterAccessories",
      text_px: 32 + i,
      text_px_mobile: 40 + i,
      alignment: directions[i],
    }),
  );
  for (const width of [390, 1440]) {
    await screen(page, width, markup(group, outer), "body{--font-heading--family:Georgia;--font-body--family:Arial}");
    const result = await page
      .locator(".valor-text")
      .evaluateAll((nodes) =>
        nodes.map((e) => [
          getComputedStyle(e).fontFamily,
          parseFloat(getComputedStyle(e).fontSize),
          getComputedStyle(e).textAlign,
          e.scrollWidth <= e.clientWidth + 1,
        ]),
      );
    assert.deepEqual(
      result,
      ["start", "center", "end"].map((a, i) => [i ? "Arial" : "Georgia", (width < 750 ? 40 : 32) + i, a, true]),
    );
    assert.equal(
      await page
        .locator(".valor-group")
        .first()
        .evaluate((e) => getComputedStyle(e).overflow),
      "visible",
    );
  }
});

test("one-step changes at a larger root keep stacked actions and nested child ink aligned", async (t) => {
  const page = await open(t);
  const section = model(rich),
    buttons = opts(section, "buttons");
  Object.assign(buttons, {
    button_label: "Buy",
    button_label_2: "Explore the winter collection",
    button_1_px: 20,
    button_1_px_mobile: 16,
  });
  const column = model(group),
    child = model(text);
  column.blocks = [child];
  column.settings.alignment = "flex-end";
  Object.assign(child.settings, { text: "Left", alignment: "left" });
  for (const width of [749, 750, 989, 990]) {
    const body = [39, 40, 41]
      .map((px) => {
        Object.assign(buttons, { button_2_px: px, button_2_px_mobile: px });
        section.id = "buttons" + px;
        return markup(rich, section);
      })
      .join("");
    await screen(
      page,
      width,
      body + markup(group, column),
      "html{font-size:20px}.valor-group{text-align:end}.valor-text{width:12rem}",
    );
    for (const dir of ["ltr", "rtl"]) {
      const positions = await page.evaluate((dir) => {
        document.documentElement.dir = dir;
        const rect = (e) => e.getBoundingClientRect();
        const center = (e) => (rect(e).left + rect(e).right) / 2;
        const child = document.querySelector(".valor-text"),
          range = document.createRange();
        range.selectNodeContents(child);
        const start = dir === "ltr" ? "left" : "right",
          end = dir === "ltr" ? "right" : "left";
        const errors = [rect(range)[start] - rect(child)[start], rect(child)[end] - rect(child.parentElement)[end]];
        const sizes = [...document.querySelectorAll(".valor-rich-text__content")].map((e) => {
          const [a, b] = e.querySelectorAll(".valor-button");
          errors.push(center(a) - center(e), center(b) - center(e), Math.max(0, rect(a).bottom - rect(b).top));
          return [a, b].map((el) => parseFloat(getComputedStyle(el).fontSize));
        });
        return { errors, sizes };
      }, dir);
      assert.ok(
        positions.errors.every((n) => Math.abs(n) <= 1),
        JSON.stringify({ width, dir, positions }),
      );
      assert.deepEqual(
        positions.sizes,
        [39, 40, 41].map((px) => [width < 750 ? 20 : 25, px * 1.25]),
      );
    }
  }
});

test("every width from 300 to 2600 in half pixels keeps rows inside their columns", async (t) => {
  const page = await open(t),
    row = model(group),
    column = model(group);
  row.settings.layout_direction = "valor-group--horizontal";
  row.settings.padding = 200;
  row.blocks = [model(text), model(text)];
  column.settings.alignment = "center";
  column.blocks = [row];
  for (const item of row.blocks)
    Object.assign(item.settings, { text: "WinterAccessories", text_px: 40, text_px_mobile: 40 });
  const body = [markup(group, column), markup(rich), markup(news, model(news), { form: {} })];
  const long = model(news);
  long.id = "translated";
  long.settings.content_alignment = "right";
  long.settings.full_width = true;
  opts(long, "email_form").button_text = "Subscribe to our newsletter";
  body.push(markup(news, long, { form: {} }));
  for (const layout of ["text_first", "image_first"]) {
    const s = model(image);
    Object.assign(s.settings, { layout, desktop_image_width: "large", image: sampleImage(0) });
    s.id = layout;
    body.push(markup(image, s));
  }
  await screen(page, 1440, body.join(""));
  const result = await page.evaluate(async () => {
    const f = document.createElement("iframe");
    const ready = new Promise((r) => (f.onload = r));
    f.srcdoc = document.documentElement.outerHTML;
    f.style.cssText = "height:6000px;border:none;position:absolute;top:0";
    document.body.replaceChildren(f);
    await ready;
    const d = f.contentDocument;
    await d.fonts.ready;
    const all = (s) => [...d.querySelectorAll(s)];
    const fields = all(".valor-newsletter__field");
    const pairs = [
      ...fields.map((el) => [el.querySelector("input"), el.querySelector("button")]),
      all(".valor-group--horizontal > .valor-text"),
      all(".valor-rich-text__buttons a"),
    ];
    const states = pairs.map(() => []);
    const check = all(
      ".valor-group,.valor-text,.valor-newsletter__field,.valor-newsletter__button,.valor-rich-text__content,.valor-rich-text__buttons,.valor-iwt__inner,.valor-iwt__content,.valor-button",
    );
    const grids = all(".valor-iwt__inner");
    const rect = (e) => e.getBoundingClientRect();
    for (let width = 300; width <= 2600; width += 0.5) {
      // Frame viewports round to whole pixels. Give the containing block
      // the half step too, keeping 749.5 on the phone side of the query.
      f.style.width = Math.floor(width) + "px";
      d.body.style.width = width + "px";
      for (const e of check)
        if (e.scrollWidth > e.clientWidth + 1)
          return { width, element: e.className, w: e.clientWidth, scroll: e.scrollWidth };
      for (const [i, pair] of pairs.entries()) {
        const [a, b] = pair.map(rect);
        const stacked = b.top >= a.bottom - 0.1;
        if (!stacked && b.left < a.right - 0.1) return { width, i, overlap: true };
        if (i < 2 && a.width < 119.9) return { width, i, input: a.width };
        if (stacked !== states[i].at(-1)?.stacked) states[i].push({ width, stacked });
      }
      for (const grid of grids) {
        const [pic, copy] = [...grid.children].map(rect);
        if (
          width < 750
            ? copy.top < pic.bottom - 0.1
            : Math.min(pic.right, copy.right) > Math.max(pic.left, copy.left) + 0.1
        )
          return { width, grid: grid.parentElement.className };
      }
    }
    return { states };
  });
  assert.ok(result.states, JSON.stringify(result));
  for (const series of result.states)
    assert.deepEqual(
      series.map((x) => x.stacked),
      [true, false],
      JSON.stringify(result),
    );
});

test("extremes wrap long text and labels in the narrow image column, form, rich copy and group", async (t) => {
  const page = await open(t);
  const word = "WWWinterAccessories";
  for (const width of [320, 390, 750, 800, 1440])
    for (const px of [8, 40, 108]) {
      const body = names.map((name) => {
        const s = model(name);
        s.settings.desktop_image_width = "large";
        for (const { settings: b } of s.blocks) {
          for (const key of Object.keys(b)) if (key.includes("_px")) b[key] = px;
          Object.assign(b, {
            heading: word,
            caption: word,
            text: "<h1>" + word + "</h1><p>" + word + "</p><ul><li>" + word + "</li></ul>",
            button_label: word,
            button_label_2: word,
            button_text: word,
          });
        }
        return markup(name, s);
      });
      const row = model(group);
      row.settings.layout_direction = "valor-group--horizontal";
      row.settings.padding = 200;
      row.blocks = [model(text), model(text)];
      for (const child of row.blocks) Object.assign(child.settings, { text: word, text_px: px, text_px_mobile: px });
      await screen(page, width, body.join("") + markup(group, row));
      const bad = await page.evaluate(() =>
        [...document.querySelectorAll(".shopify-section *:not(input,svg,.visually-hidden),.valor-text,.valor-group")]
          .filter((e) => e.clientWidth && e.scrollWidth > e.clientWidth + 1)
          .map((e) => [e.className || e.tagName, e.clientWidth, e.scrollWidth]),
      );
      assert.deepEqual(bad, [], JSON.stringify({ width, px, bad }));
    }
});

test("wrapped lists keep the start indent and move markers inside only for centered or end-aligned copy", async (t) => {
  const page = await open(t);
  const item = "Choose soft wool layers for cooler days and add a lightweight jacket for the journey home";
  const lists = ["ul", "ol"].map((tag) => `<${tag}><li>${item} ${item} ${item}</li></${tag}>`).join("");
  const rows = [];
  for (const name of [...names, custom]) {
    for (const desktop of directions) {
      for (const mobile of name === image ? directions : [desktop]) {
        const s = model(name);
        s.id = [name, desktop, mobile].join("-");
        if (name === custom) {
          s.settings.text_alignment = desktop;
          s.settings.custom_liquid = lists + '<div class="rte">' + lists + "</div>";
        } else {
          if (name === image) {
            s.settings.desktop_content_alignment = desktop;
            s.settings.mobile_content_alignment = mobile;
          } else s.settings.content_alignment = desktop;
          opts(s, name === news ? "paragraph" : "text").text = lists;
        }
        rows.push({ html: markup(name, s), desktop, mobile, managed: name !== custom });
      }
    }
  }
  rows.push({
    html: '<div class="shopify-section" id="control"><div class="rte">' + lists + "</div></div>",
    desktop: "left",
    mobile: "left",
    managed: false,
  });
  await screen(page, 390, rows.map((r) => r.html).join("") + '<ul id="plain"><li>Plain</li></ul>');
  for (const width of [390, 749, 750, 1440]) {
    await page.setViewportSize({ width, height: 900 });
    const errors = await page.evaluate(
      (rows) => {
        const bad = [];
        for (const dir of ["ltr", "rtl"]) {
          document.documentElement.dir = dir;
          const plain = parseFloat(getComputedStyle(document.querySelector("#plain")).paddingInlineStart);
          const sections = document.querySelectorAll(".shopify-section");
          if (sections.length !== rows.length) return ["Missing list sample"];
          sections.forEach((root, i) => {
            const { alignment, managed } = rows[i];
            const inside = managed && alignment !== "left";
            const items = root.querySelectorAll("li");
            if (items.length !== (root.querySelector(".valor-custom-liquid") ? 4 : 2)) bad.push(root.id);
            for (const li of items) {
              const list = li.parentElement;
              const copy = li.closest(".rte");
              const indent = inside ? 0 : managed || copy ? 24 : plain;
              const box = (copy || list).getBoundingClientRect();
              const range = document.createRange();
              range.selectNodeContents(li);
              const lines = [...range.getClientRects()].filter((line) => line.width > 0);
              const starts = lines.map((line) => (dir === "ltr" ? line.left - box.left : box.right - line.right));
              const ends = lines.map((line) => (dir === "ltr" ? box.right - line.right : line.left - box.left));
              // An inside marker contributes to the first line but is outside the text range.
              const misaligned = starts.some((start, j) => {
                if (alignment === "left") return Math.abs(start - indent) > 1;
                if (alignment === "right") return Math.abs(ends[j]) > 1;
                if (inside && j === 0) return start <= ends[j];
                return Math.abs(start - indent - ends[j]) > 1;
              });
              const position = getComputedStyle(li).listStylePosition;
              const padding = parseFloat(getComputedStyle(list).paddingInlineStart);
              if (lines.length < 2 || misaligned || position !== (inside ? "inside" : "outside") || padding !== indent)
                bad.push({ id: root.id, dir, tag: list.tagName, position, padding, starts, ends });
            }
          });
        }
        return bad;
      },
      rows.map((r) => ({ alignment: width < 750 ? r.mobile : r.desktop, managed: r.managed })),
    );
    assert.deepEqual(errors.slice(0, 2), [], String(width));
  }
});
