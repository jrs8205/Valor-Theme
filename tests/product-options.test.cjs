const { test } = require("node:test");
const { Liquid } = require("liquidjs");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const os = require("node:os");
const { read } = require("./footer-fixture.cjs");
const { sectionPages, settings, schemaLabel } = require("./section-render.cjs");
const { names, main, featured, schemas, sample, section, pageHtml } = require("./product-fixture.cjs");
const { optionRoles, key } = require("./product-sizes.cjs");

const open = sectionPages(5000, false);
const widths = [390, 750, 800, 990, 1280, 1440];
const qtyType = (name) => name === main ? "quantity_selector" : "quantity";
const cart = (selected, other) => ({ items: [
  { variant_id: 101, product_id: 1, quantity: selected },
  { variant_id: 102, product_id: 1, quantity: other },
  { variant_id: 999, product_id: 99, quantity: 3 },
] });
const copy = "<p>Use your usual size.</p><table><tbody><tr><th>Size</th><td>Small</td></tr></tbody></table>";
const choices = [
  ["pills", "default", "default"],
  ["dropdown", "default", "underline"],
  ["dropdown", "minimal", "pill"],
  ["swatches", "boxed", "fullwidth"],
  ["swatches", "default", "default"],
];

function sizes(name, d, m, step = 0) {
  const fields = {};
  optionRoles.forEach(([type, role], i) => {
    const field = fields[type === "quantity" ? qtyType(name) : type] ||= {};
    field[key(role)] = d + step * i;
    field[key(role) + "_mobile"] = m + step * i;
  });
  return fields;
}

function example(name, {
  id = name, choice = choices[0], media = "large", product = sample(), inherit = false,
  fields = {}, alignment = "left", extra = {}, popup = {}, types, paint = true,
} = {}) {
  const [picker, size, quantity] = choice;
  const theme = { ...settings, product_quantity_style: quantity };
  const local = { media_width: media, info_alignment: alignment };
  const options = { ...fields.variant_picker };
  if (inherit) Object.assign(theme, { product_picker_style: picker, product_size_option_style: size });
  else if (name === main) Object.assign(options, { picker_style: picker, size_option_style: size });
  else Object.assign(local, { variant_style: picker, size_option_style: size });
  const qty = qtyType(name);
  if (!inherit && name === main) theme.product_quantity_style = "default";
  if (product.options_with_values.length === 1 && product.options_with_values[0].name === "Size") {
    const colors = ["Blue", "Green", "Red"];
    product.options_with_values.push({ name: "Color", position: 2, values: colors, selected_value: colors[0] });
    product.variants.forEach((v, i) => {
      v.options.push(colors[i]);
      if (paint) v.featured_media = product.featured_media;
    });
  }
  return section(name, {
    product, id, local, types: types || ["variant_picker", qty, "popup"],
    fields: {
      ...fields, variant_picker: options,
      [qty]: { ...fields[qty], ...(name === main && !inherit ? { quantity_style: quantity } : {}) },
      popup: { display_style: "inline_size", content: copy, ...fields.popup, ...popup },
    },
    extra: { settings: theme, cart: cart(1, 2), ...extra },
  });
}

test("both pickers, quantities and open pop-ups beside all three gallery widths", async (t) => {
  const page = await open(t);
  const rows = {};
  const failures = [];
  for (const name of names) {
    const html = ["small", "medium", "large"].flatMap((media) => choices.map((choice, i) =>
      example(name, { choice, media, id: name + "-" + media + "-" + i })));
    await page.setContent(pageHtml(html.join("")));
    await page.evaluate(() => {
      document.querySelectorAll("input[name=quantity]").forEach((el) => { el.value = "123"; });
      document.querySelectorAll("dialog").forEach((d) => d.show());
    });
    for (const width of widths) {
      await page.setViewportSize({ width, height: 900 });
      const result = await page.evaluate(() => {
        const cases = {};
        const problems = [];
        for (const info of document.querySelectorAll("product-info")) {
          const id = info.dataset.sectionId;
          const root = info.getBoundingClientRect();
          const boxes = cases[id] = {};
          for (const el of [info, ...info.querySelectorAll("[class*=valor-mp__]")]) {
            if (!el.getClientRects().length || el.matches("input[type=radio]")) continue;
            const key = el === info ? "info" :
              [...el.classList].find((c) => c.startsWith("valor-mp__")).replace("valor-mp__", "");
            const r = el.getBoundingClientRect();
            const style = getComputedStyle(el);
            const dialog = el.closest("dialog");
            (boxes[key] ||= []).push([r.x - (dialog ? 0 : root.x), r.y - (dialog ? 0 : root.y),
              r.width, r.height, parseFloat(style.fontSize), style.fontWeight, style.color]);
            if (el.matches(".valor-mp__popup-trigger") && style.fontSize !== "14px") problems.push([id, style.fontSize]);
            if (el.matches("product-info,.valor-mp__quantity-wrapper,.valor-mp__option-values") &&
                el.scrollWidth > el.clientWidth + 1) problems.push([id, key, el.scrollWidth, el.clientWidth]);
          }
        }
        return { cases, problems };
      });
      assert.equal(Object.keys(result.cases).length, html.length);
      rows[width] = { ...rows[width], ...result.cases };
      if (result.problems.length) failures.push([width, result.problems[0]]);
    }
  }
  const snapshot = process.env.VALOR_OPTIONS_SNAPSHOT;
  if (snapshot) {
    const file = "valor-options-" + process.env.VALOR_BROWSER + "-" + path.basename(snapshot) + ".json";
    fs.writeFileSync(path.join(os.tmpdir(), file), JSON.stringify(rows));
  }
  assert.deepEqual(failures, []);
});

test("shared labels, paired controls, unconditional page and a removable line under the heading", () => {
  const labels = [];
  for (const name of names) {
    const find = (type) => schemas[name].blocks.find((b) => b.type === (type === "quantity" ? qtyType(name) : type)).settings || [];
    const fields = [];
    for (const [type, role] of optionRoles) {
      const pairs = find(type).filter((s) => [key(role), key(role) + "_mobile"].includes(s.id));
      assert.equal(pairs.length, 2, role);
      assert.equal(pairs[0].visible_if, pairs[1].visible_if, role);
      for (const [i, field] of pairs.entries()) {
        assert.match(field.label, /^t:labels\./);
        assert.ok(schemaLabel(field.label).endsWith(i ? "(mobile)" : "(desktop)"));
        fields.push(field.label);
      }
    }
    const popup = find("popup");
    assert.equal(popup.find((s) => s.id === "page").visible_if, undefined);
    const line = popup.find((s) => s.id === "heading_line_width");
    assert.deepEqual([line.min, line.max, line.default, line.step], [0, 10, 1, 1]);
    assert.match(popup.find((s) => s.id === "heading_line_color").visible_if, /block.settings.heading_line_width > 0/);
    labels.push(fields);
  }
  assert.deepEqual(...labels);
});

test("option button sizes follow the rendered picker across all overrides and theme defaults", () => {
  const liquid = new Liquid();
  const pickers = ["pills", "dropdown", "swatches"];
  const sizes = ["default", "minimal", "boxed"];
  const errors = [];
  for (const name of names) {
    const fields = schemas[name].blocks.find((b) => b.type === "variant_picker").settings;
    const conditions = ["option_button_px", "option_button_px_mobile"].map((id) => {
      const { visible_if } = fields.find((s) => s.id === id);
      return liquid.parse("{% if " + visible_if.slice(2, -2) + " %}yes{% endif %}");
    });
    for (const picker of ["", ...pickers]) for (const size of ["", ...sizes])
      for (const product_picker_style of pickers) for (const product_size_option_style of sizes) {
        const theme = { ...settings, product_picker_style, product_size_option_style };
        const block = { picker_style: picker, size_option_style: size };
        const local = { variant_style: picker, size_option_style: size };
        const html = section(name, {
          types: ["variant_picker"], extra: { settings: theme },
          ...(name === main ? { fields: { variant_picker: block } } : { local }),
        });
        const buttons = /valor-mp__option-(pill|size-text|size-box)\b/.test(html);
        const context = { settings: theme, block: { settings: block }, section: { settings: local } };
        const visible = conditions.map((condition) => !!liquid.renderSync(condition, context));
        if (visible.some((show) => show !== (buttons || size === "default")))
          errors.push({ name, picker, size, product_picker_style, product_size_option_style, buttons, visible });
      }
  }
  assert.deepEqual(errors, []);
});

const colorNames = "Color,Colour,Väri,Färg,Farve,Farge,Farbe,Kleur,Couleur,Colore,Cor,Kolor,Barva,Farba,Цвет,Spalva,Boja,Culoare,Цвят,Χρώμα,ΧΡΩΜΑ,Szín,Szin,Renk,Warna,Màu,Màu sắc,สี,カラー,色,색,색상,컬러,색깔,颜色,顏色".split(",");
const sizeNames = "Size,Koko,Storlek,Størrelse,Storrelse,Größe,Grösse,Grosse,Maat,Taille,Talla,Tamaño,Tamano,Taglia,Misura,Tamanho,Rozmiar,Velikost,Veľkosť,Velkost,Размер,Dydis,Veličina,Velicina,Mărime,Marime,Dimensiune,Μέγεθος,ΜΕΓΕΘΟΣ,Méret,Meret,Beden,Boyut,Ebat,Ukuran,Kích thước,Kích cỡ,Cỡ,ขนาด,ไซส์,サイズ,大きさ,사이즈,크기,尺寸,尺码,尺碼,大小".split(",");

test("the card, picker and guide delegate option names to one vocabulary", () => {
  for (const [file, kind] of [["product-card", "color"], ["product-variant-picker", "color"], ["product-options", "size"]]) {
    const source = read("snippets/" + file + ".liquid");
    assert.ok(source.includes("render 'option-name'"), file);
    const local = source.replace(/render 'option-name'.*/g, "");
    for (const word of kind === "color" ? colorNames : sizeNames)
      assert.doesNotMatch(local, new RegExp("['\",|]" + word + "['\",|]", "i"), file + ": " + word);
  }
});

test("picture fallback follows color words, compounds and joined names in both product sections", () => {
  const cases = [
    ...colorNames, "Frame COLOR", "cor (exterior)", "Frame-Colour", "Band / Color: main", "MÀU SẮC",
    "Rahmenfarbe", "Runkoväri", "Ramfärg", "Rahmenfarbe (matt)", "本体色", "สินค้า/สีเสื้อ", "鞋子颜色", "제품색상",
  ];
  for (const [i, label] of [...cases, "Corte", "Decoração", "Colorway", "Discoloration", "Colorful", "Finish"].entries()) {
    const product = sample();
    product.options_with_values[0].name = label;
    for (const v of product.variants) v.featured_media = product.featured_media;
    const rendered = example(names[i % 2], { product, choice: choices[4], types: ["variant_picker"] });
    const expected = cases.includes(label) ? 3 : 0;
    assert.equal(rendered.match(/data-option-color="true"/g)?.length || 0, expected, label);
    assert.equal(rendered.match(/--valor-swatch-image: url\(/g)?.length || 0, expected, label);
  }
});

test("translated size words and compounds bring the requested style and inline guide to the right option", () => {
  const cases = [
    ...sizeNames, "Shoe SIZE", "Shoe (size)", "Frame-size (cm)", "Kích thước giày",
    "Ringgröße", "Schuhgröße", "Konfektionsgröße", "Sormuskoko", "Ringstorlek", "Ringmaat", "Skostørrelse",
    "Größe (EU)", "Ring-Größe", "Ringgröße (EU)", "Oversize", "靴のサイズ", "ขนาดรองเท้า", "鞋子尺碼", "신발사이즈",
  ];
  for (const [i, label] of [...cases, "Sizes", "Größen", "Kokoelma", "Maatwerk", "Sizeless", "Kokoonpano", "Tagliatelle"].entries()) {
    for (const [choice, style] of [[choices[2], "size-text"], [choices[3], "size-boxed"]]) {
      const product = sample();
      product.options_with_values[0].name = label;
      const rendered = example(names[i % 2], { product, choice, types: ["variant_picker", "popup"] });
      assert.equal(rendered.includes("valor-mp__option-values--" + style), cases.includes(label), label + " " + style);
      assert.equal(rendered.includes("valor-mp__option-size-guide"), cases.includes(label), label);
    }
  }
});

test("the first populated guide alone moves, even when Size and the picker are inherited", async (t) => {
  const page = await open(t);
  for (const name of names) {
    for (const kind of ["Size", "Koko", "Length", "without picker", "default only"]) {
      const product = sample();
      product.has_only_default_variant = kind === "default only";
      product.options_with_values[0].name = kind;
      const types = ["popup", "popup", "popup"];
      if (kind !== "without picker") types.push("variant_picker");
      const fields = {
        b0: { text: "Empty", content: "" },
        b1: { text: "Second", content: "", page: { content: "<p>From page</p>" }, link_px: 25 },
        b2: { text: "Third", link_px: 35 },
      };
      // With no picker there is still a Size option on the product.
      if (kind === "without picker") product.options_with_values[0].name = "Size";
      await page.setViewportSize({ width: 990, height: 900 });
      await page.setContent(pageHtml(example(name, { product, types, fields, choice: choices[2], inherit: true,
        extra: { request: { design_mode: true } } })));
      const inline = ["Size", "Koko"].includes(kind);
      assert.equal(await page.locator(".valor-mp__popup-empty").count(), 1);
      const triggers = await page.locator("[data-popup-trigger]").evaluateAll((buttons) => buttons.map((el) =>
        [el.innerText.trim(), !!el.closest("legend"), parseFloat(getComputedStyle(el).fontSize),
          document.getElementById(el.getAttribute("aria-controls")).textContent.includes("From page")]));
      const second = ["Second", inline, 25, true];
      const third = ["Third", false, 35, false];
      assert.deepEqual(triggers, inline ? [third, second] : [second, third], kind);
    }
  }
});

test("each role follows its block at the breakpoint, including mixed menus, fallback pills and table cells", async (t) => {
  const page = await open(t);
  const fields = (name) => sizes(name, 22, 10, 1);
  const html = names.flatMap((name) => choices.map((choice, i) => example(name, {
    choice, id: name + i, fields: fields(name), inherit: i % 2 === 0, paint: i !== 4,
  }))).join("");
  for (const reverse of [false, true]) {
    await page.setContent(pageHtml(html, reverse));
    await page.evaluate(() => document.querySelectorAll("dialog").forEach((el) => el.show()));
    for (const width of [390, 749, 750, 1440]) {
      await page.setViewportSize({ width, height: 900 });
      const base = width < 750 ? 10 : 22;
      const errors = await page.evaluate(({ base, roles }) => {
        const issues = [];
        for (const info of document.querySelectorAll("product-info")) {
          const id = info.dataset.sectionId;
          const i = Number(id.slice(-1));
          const check = (selector, size, expected = true) => {
            const nodes = info.querySelectorAll(selector);
            if (!!nodes.length !== expected) issues.push([id, selector, nodes.length]);
            for (const el of nodes) {
              const actual = parseFloat(getComputedStyle(el).fontSize);
              if (Math.abs(actual - size) > 0.01) issues.push([id, selector, actual, size]);
            }
          };
          roles.forEach(([, , selector], j) => {
            const present = { 1: [0, 3, 4], 2: [0, 4], 3: [1, 2] }[j];
            check(selector, base + j, !present || present.includes(i));
          });
          check(".valor-mp__option-size-text", base + 2, i === 2);
          check(".valor-mp__option-size-box", base + 2, i === 3);
          check(".valor-mp__quantity-btn", (base + 5) * 1.2);
          check("dialog p,dialog td,dialog th", base + 9);
          check("option", base + 3, i === 1 || i === 2);
          if (info.querySelectorAll(".valor-mp__option-swatch").length !== (i === 3 ? 3 : 0)) issues.push([id, "swatches"]);
          if (info.querySelector("select") && getComputedStyle(info.querySelector("select")).textOverflow !== "ellipsis")
            issues.push([id, "ellipsis"]);
        }
        return issues;
      }, { base, roles: optionRoles });
      assert.deepEqual(errors.slice(0, 10), [], [width, reverse].join(" "));
    }
  }
});

test("three digits, both buttons and long choices fit across widths and directions", async (t) => {
  const page = await open(t);
  const word = "ExtraLongUnbrokenWinterCoat";
  for (const n of [8, 24, 40, 60, 108]) {
    const html = names.flatMap((name) => choices.slice(0, 4).map((choice, i) => {
      const product = sample();
      const option = product.options_with_values[0];
      option.values = ["XXL", word, "Dark orange"];
      option.selected_value = word;
      return example(name, { choice, id: name + i, fields: sizes(name, n, n), product,
        popup: { text: word }, alignment: ["left", "center", "right", "center"][i] });
    })).join("");
    await page.setContent(pageHtml(html));
    for (const dir of ["ltr", "rtl"]) {
      await page.evaluate((dir) => {
        document.documentElement.dir = dir;
        document.querySelectorAll("input[name=quantity]").forEach((el) => { el.value = "888"; });
      }, dir);
      for (const width of [320, ...widths]) {
        await page.setViewportSize({ width, height: 900 });
        const errors = await page.evaluate(() => {
          const errors = [];
          for (const info of document.querySelectorAll("product-info")) {
            const id = info.dataset.sectionId;
            const input = info.querySelector("input[name=quantity]");
            const style = getComputedStyle(input);
            const canvas = document.createElement("canvas").getContext("2d");
            canvas.font = style.fontWeight + " " + style.fontSize + " " + style.fontFamily;
            const inner = input.clientWidth - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight);
            if (inner < canvas.measureText(input.value).width - 0.5) errors.push([id, "digits", inner]);
            const root = info.getBoundingClientRect();
            const check = (el) => {
              const r = el.getBoundingClientRect();
              if (r.x < root.x - 1 || r.right > root.right + 1 || el.scrollWidth > el.clientWidth + 1 ||
                  el.scrollHeight > el.clientHeight + 1)
                errors.push([id, el.className, el.scrollWidth, el.clientWidth, el.scrollHeight, el.clientHeight]);
            };
            check(info);
            for (const el of info.querySelectorAll("fieldset,legend,.valor-mp__option-values,label,.valor-mp__quantity-wrapper,[data-qty-action],[data-popup-trigger]")) check(el);
          }
          return errors;
        });
        assert.deepEqual(errors.slice(0, 6), [], [n, width, dir].join(" "));
      }
    }
  }
});

test("long dialog headings and tables scroll, the line follows its block and focus returns", async (t) => {
  const page = await open(t);
  const popup = { heading_line_width: 6, heading_line_color: "#135790", text: "Guide & sizes ".repeat(10),
    content: "<h2>Fit</h2>" + copy.repeat(8), page: { content: "Unused page" } };
  const fields = { ...sizes(main, 108, 108), b2: { heading_line_width: 0, text: "Other", content: copy } };
  await page.setContent(pageHtml(example(main, { choice: choices[3], fields, popup, types: ["popup", "variant_picker", "popup"] })));
  await page.addScriptTag({ content: read("assets/product-info.js") });
  await page.waitForFunction(() => document.querySelector("product-info")._initialized);
  for (const width of [390, 750, 800, 1440]) {
    await page.setViewportSize({ width, height: 500 });
    for (const [i, line] of ["6px", "0px"].entries()) {
      const opener = page.locator("[data-popup-trigger]").nth(i);
      const id = await opener.getAttribute("aria-controls");
      await opener.focus();
      await page.keyboard.press("Enter");
      const dialog = page.locator("#" + id + "[open]");
      // The page can still be scrolling to the opener when the body locks.
      await page.waitForFunction((id) => {
        const modal = document.getElementById(id);
        if (!modal.open) return false;
        const rect = modal.getBoundingClientRect();
        return rect.top === 0 && rect.bottom === innerHeight;
      }, id);
      const result = await dialog.evaluate((d) => {
        const header = d.querySelector("header");
        const close = header.querySelector("button");
        const end = d.querySelector("tr:last-child");
        const top = close.getBoundingClientRect();
        const first = header.querySelector("h2").getBoundingClientRect();
        header.scrollTop = header.scrollHeight;
        const after = close.getBoundingClientRect();
        const last = [...d.querySelectorAll("td")].at(-1);
        last.scrollIntoView({ block: "end", inline: "end" });
        const r = last.getBoundingClientRect();
        return [getComputedStyle(header).borderBottomWidth, getComputedStyle(header).borderBottomColor,
          first.left >= 0 && first.right <= innerWidth && header.scrollWidth <= header.clientWidth + 1,
          top.top >= 0 && top.right <= innerWidth && top.bottom <= innerHeight,
          after.top >= header.getBoundingClientRect().top && after.bottom <= header.getBoundingClientRect().bottom,
          r.bottom <= innerHeight && r.bottom > 0 && r.right <= innerWidth && r.right > 0,
          !d.textContent.includes("Unused page") && !!end];
      });
      assert.equal(result[0], line);
      if (!i) assert.equal(result[1], "rgb(19, 87, 144)");
      assert.deepEqual(result.slice(2), [true, true, true, true, true], [width, i].join(" "));
      if (i) await dialog.locator("[data-popup-close]").click();
      else await page.keyboard.press("Escape");
      // Native focus can return before the close handler unlocks the page and refocuses the opener.
      await page.waitForFunction((id) => document.activeElement?.dataset.popupTrigger === id &&
        !document.querySelector("dialog[open]") && !document.body.dataset.valorScrollLock, id);
    }
  }
});

test("initial and changed counts agree, and the same three-digit input submits in every style", async (t) => {
  const page = await open(t);
  const items = [[0, 0, ""], [1, 0, "(1 in cart)"], [1, 1, "(1 of 2 in cart)"], [0, 1, "(1 total in cart)"]];
  const html = names.flatMap((name) => items.map(([a, b], i) => example(name, {
    id: name + i, choice: choices[i], fields: sizes(name, 40, 26, 1),
    types: [qtyType(name), "buy_buttons"], extra: { cart: cart(a, b) },
  }))).join("");
  await page.setContent(pageHtml(html));
  await page.addScriptTag({ content: read("assets/product-info.js") });
  await page.waitForFunction(() => [...document.querySelectorAll("product-info")].every((el) => el._initialized));
  const counts = page.locator("[data-mp-cart-qty]");
  const labels = () => counts.evaluateAll((els) => els.map((el) => el.hidden ? "" : el.textContent.trim()));
  const initial = items.map((item) => item[2]);
  assert.deepEqual(await labels(), [...initial, ...initial]);
  for (const [a, b, text] of [...items, [2, 3, "(2 of 5 in cart)"], [2, 0, "(2 in cart)"], [0, 2, "(2 total in cart)"], items[0]]) {
    await page.evaluate((cart) => document.dispatchEvent(new CustomEvent("valor:cart:updated", { detail: cart })), cart(a, b));
    assert.deepEqual(await labels(), Array(8).fill(text));
    if (text) assert.deepEqual(await counts.evaluateAll((els) => els.map((el) => getComputedStyle(el).fontSize)), Array(8).fill("46px"));
  }
  await page.setViewportSize({ width: 750, height: 900 });
  for (const node of await page.locator("product-info").all()) {
    const input = node.locator("input[name=quantity]");
    await input.fill("998");
    await node.locator('[data-qty-action="increase"]').click();
    assert.equal(await input.evaluate((el) => new FormData(el.form).get("quantity")), "999");
    await node.locator('[data-qty-action="decrease"]').click();
    assert.equal(await input.inputValue(), "998");
  }
});

test("native menu truncates in place and the selected name changes only in a visible legend", async (t) => {
  const page = await open(t);
  const product = sample();
  const long = "Wide & long <winter> coat";
  product.options_with_values[0].name = "Style & fit";
  product.options_with_values[0].values[1] = product.variants[1].options[0] = long;
  const html = names.map((name, i) => example(name, {
    product, choice: choices[i], fields: sizes(name, 32, 24, 1), inherit: true, types: ["variant_picker"],
  })).join("");
  await page.setViewportSize({ width: 750, height: 900 });
  await page.setContent(pageHtml(html));
  await page.evaluate(() => { window.fetch = () => Promise.reject(new Error("offline")); });
  await page.addScriptTag({ content: read("assets/product-info.js") });
  await page.waitForFunction(() => [...document.querySelectorAll("product-info")].every((el) => el._initialized));
  const menu = page.getByRole("combobox", { name: "Style & fit" });
  await menu.focus();
  await menu.selectOption({ index: 1 });
  assert.equal(await menu.inputValue(), long);
  assert.equal(await menu.evaluate((el) => getComputedStyle(el).textOverflow), "ellipsis");
  assert.equal(await page.locator(".valor-fp [data-selected-for]").count(), 0);
  const label = page.locator(".valor-mp .valor-mp__option-pill").nth(1);
  assert.equal(await label.innerText(), long);
  await label.click();
  const selected = page.locator(".valor-mp .valor-mp__option-selected");
  assert.equal(await selected.innerText(), long);
  assert.equal(await selected.evaluate((el) => getComputedStyle(el).fontSize), "33px");
});

test("each quantity setting from 8 to 108 leaves three digits and two whole buttons in the narrowest column", async (t) => {
  const page = await open(t);
  await page.setViewportSize({ width: 750, height: 900 });
  await page.setContent(pageHtml(choices.slice(0, 4).map((choice, i) =>
    example(featured, { id: "number-" + i, choice, types: ["quantity"] })).join("")));
  const issues = await page.evaluate(() => {
    const canvas = document.createElement("canvas").getContext("2d");
    const errors = [];
    for (const input of document.querySelectorAll("input[name=quantity]")) {
      input.value = "888";
      const field = input.closest(".valor-mp__quantity");
      const wrapper = input.parentElement;
      const column = field.getBoundingClientRect();
      for (let n = 8; n <= 108; n++) {
        field.style.setProperty("--valor-product-quantity-size", n + "px");
        const style = getComputedStyle(input);
        canvas.font = style.fontWeight + " " + style.fontSize + " " + style.fontFamily;
        const inner = input.clientWidth - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight);
        if (style.fontSize !== n + "px" || inner < canvas.measureText(input.value).width - 0.5)
          errors.push([field.className, n, "digits", inner]);
        if (wrapper.scrollWidth > wrapper.clientWidth + 1 || wrapper.scrollHeight > wrapper.clientHeight + 1)
          errors.push([field.className, n, "clipped"]);
        for (const el of wrapper.children) {
          const box = el.getBoundingClientRect();
          if (box.left < column.left - 1 || box.right > column.right + 1 || box.height < n)
            errors.push([field.className, n, el.tagName, box.width, box.height]);
        }
      }
    }
    return errors;
  });
  assert.deepEqual(issues.slice(0, 8), []);
});

test("pop-up labels escape once and page headings scale with the body in both placements", async (t) => {
  const page = await open(t);
  const title = "Guide d'été & <winter>";
  const headings = [1, 2, 3, 4, 5, 6].map((i) => "<h" + i + ">Size</h" + i + ">").join("");
  const html = names.map((name, i) => example(name, {
    choice: choices[i + 1], extra: { translations: { "product.size_guide": title } },
    popup: { text: i ? "" : title, content: "", page: { content: headings }, content_px: 30, content_px_mobile: 15 },
  })).join("");
  await page.setContent(pageHtml(html));
  await page.evaluate(() => document.querySelectorAll("dialog").forEach((el) => el.show()));
  const labels = page.locator(".valor-mp__popup-trigger > span, .valor-mp__popup-dialog-heading");
  assert.deepEqual((await labels.allTextContents()).map((s) => s.trim()), Array(4).fill(title));
  for (const width of [390, 750]) {
    await page.setViewportSize({ width, height: 900 });
    const pixels = await page.locator(".valor-mp__popup-dialog-content > *").evaluateAll((els) =>
      els.map((el) => Math.round(parseFloat(getComputedStyle(el).fontSize))));
    const row = width < 750 ? [28, 24, 20, 18, 16, 15] : [72, 60, 48, 36, 32, 30];
    assert.deepEqual(pixels, [...row, ...row]);
  }
});
