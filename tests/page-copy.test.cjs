const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { read, schemaOf, stylesheetOf } = require("./footer-fixture.cjs");
const { sectionPages, defaults, render, markup, settings, groups, schemaLabel } = require("./section-render.cjs");

const open = sectionPages(4000);
const widths = [390, 749, 750, 989, 990, 1280, 1440];
const route = "/en-fi/collections/all?sort=title&view=grid";
const title = 'Our "store" & <details>';
const levels = [1, 2, 3, 4, 5, 6].map((n) => `<h${n}>Level ${n}</h${n}>`).join("");
const picture = (width) => `<img alt="Mountain" width="${width}" height="60"
  src="data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='${width}' height='60'/%3E">`;
const rich = `<p>First paragraph.</p>${levels}
  <ul><li>Outer<ol><li>Inner</li></ol></li></ul>
  <blockquote><p>Quote</p></blockquote>
  <table style="width: 1600px"><caption>Sizes</caption><thead><tr><th>Title</th></tr></thead>
  <tbody><tr><td>Cell</td></tr></tbody></table>
  <pre><code>${"const value = 12; ".repeat(20)}</code></pre>
  ${picture(2000)}${picture(72)}
  <p><a href="#more">https://example.test/${"long".repeat(40)}</a></p>
  <p><a class="valor-button valor-button--primary" href="#buy">Buy</a></p>
  <h2 style="font-size: 19px; text-align: center">Custom</h2>`;
const css = read("assets/critical.css");
const layouts = [read("assets/page-layout.css"), ...["sections/404", "sections/article", "snippets/action-label", "snippets/section-prose"]
  .map((file) => stylesheetOf(file + ".liquid"))].join("\n");
// A policy has only the layout styles and the platform's own wrapper.
const policyCss = `.shopify-policy__container {max-width:65ch;margin:0 auto;padding-left:20px;padding-right:20px}
  .shopify-policy__title {text-align:center}`;
const fields = (name) => schemaOf("sections/" + name + ".liquid").settings;
const template = (name) => JSON.parse(read("templates/" + name + ".json").replace(/^\/\*[\s\S]*?\*\//, ""));

function content(kind, local = {}, body = rich, heading = title, translations = {}, global = {}) {
  if (kind === "policy") return `<div class="shopify-policy__container">
    <div class="shopify-policy__title"><h1>${heading.replaceAll("&", "&amp;").replaceAll("<", "&lt;")}</h1></div>
    <div class="shopify-policy__body"><div class="rte"><div>${body}</div></div></div></div>`;
  const { type, settings: saved } = template(kind).sections.main;
  const section = { id: kind, settings: { ...defaults(fields(type), saved), ...local } };
  return markup(type, section, { page: { title: heading, content: body }, translations, settings: { ...settings, ...global },
    routes: { all_products_collection_url: route } });
}

async function draw(page, width, html, { policy = false, global = {}, dir = "ltr", style = "" } = {}) {
  await page.setViewportSize({ width, height: 900 });
  const variables = render("snippets/css-variables.liquid", { settings: { ...settings, ...global } });
  await page.setContent(`<!doctype html><html dir="${dir}"><head>${variables}
    <style>${css}\n${policy ? policyCss : layouts}\n${style}</style></head>
    <body><main id="MainContent">${html}</main></body></html>`);
}

test("About starts with just the default Page section and shows the page's own title and rich text", async (t) => {
  assert.deepEqual(template("page.about"), { sections: { main: { type: "page", settings: {} } }, order: ["main"] });
  const page = await open(t);
  const body = "<p>Our <strong>story</strong> &amp; values.</p>";
  await draw(page, 390, content("page", {}, body) + content("page.about", {}, body));
  assert.deepEqual(await page.locator("h1").allTextContents(), [title, title]);
  assert.deepEqual(await page.locator(".valor-page__content").evaluateAll((els) => els.map((e) => e.innerHTML)), [body, body]);
});

test("Page, About, contact, hosted policy and 404 geometry at default settings", async (t) => {
  const page = await open(t);
  const snapshots = {}, problems = [];
  for (const kind of ["page", "page.about", "page.contact", "policy", "404"]) for (const long of [false, true]) {
    const heading = long ? "Opening times and delivery information ".repeat(5).trim() : "Our shop";
    const words = long ? { "404.title": heading, "404.not_found": heading, "404.back_to_shopping": heading } : {};
    const html = content(kind, {}, long ? rich : "<p>Open today.</p>", heading, words);
    await draw(page, widths[0], html, { policy: kind === "policy" });
    for (const width of widths) {
      await page.setViewportSize({ width, height: 900 });
      const key = [kind, long ? "long" : "short", width].join("-");
      const boxes = await page.evaluate(() => {
        const nodes = document.querySelectorAll("main, .valor-page, .valor-page__inner, .shopify-policy__container, header, h1,h2,h3,h4,h5,h6, .rte, p, ul, ol, li, blockquote, table, caption, th, td, pre, img, a");
        return [...nodes].map((e) => {
          const s = getComputedStyle(e), { x, y, width, height } = e.getBoundingClientRect();
          return [e.localName, x, y, width, height, s.fontSize, s.lineHeight, s.fontFamily, s.fontWeight,
            s.textAlign, s.color, s.marginBottom, s.listStylePosition, e.scrollWidth, e.clientWidth];
        });
      });
      snapshots[key] = boxes;
      const size = boxes.find(([tag]) => tag === "h1")[5];
      if (size !== (kind === "policy" ? "32px" : width < 750 ? "33px" : "44px")) problems.push(key + " " + size);
      if (boxes[0][13] > boxes[0][14] + 1) problems.push(key + " overflow");
      if (long && kind !== "404") {
        const sizes = boxes.filter(([tag]) => /^h[1-6]$/.test(tag)).slice(1, 7).map((box) => parseFloat(box[5]));
        const expected = width < 750 ? [28, 24, 20, 18, 16, 15] : [36, 30, 24, 18, 16, 15];
        if (expected.some((value, i) => Math.abs(value - sizes[i]) > 0.02)) problems.push(key + " " + sizes);
      }
    }
  }
  if (process.env.VALOR_PAGE_SNAPSHOT) {
    const name = "pages-" + process.env.VALOR_BROWSER + "-" + path.basename(process.env.VALOR_PAGE_SNAPSHOT) + ".json";
    fs.writeFileSync(path.join(require("node:os").tmpdir(), name), JSON.stringify(snapshots));
  }
  assert.deepEqual(problems, []);
});

test("alignment choices and conditions preserve title visibility, widths and the 404 exit", () => {
  const policy = groups.find((group) => schemaLabel(group.name) === "Policy");
  assert.ok(policy);
  for (const name of ["page", "404", "policy"]) {
    const options = name === "policy" ? policy.settings : fields(name);
    const get = (id) => options.find((s) => s.id === id);
    for (const role of ["heading", "body"]) {
      const field = get(name === "policy" ? (role === "heading" ? "policy_heading_alignment" : "policy_text_alignment") : role + "_alignment");
      assert.deepEqual(field.options.map((o) => o.value), ["left", "center", "right"]);
      assert.equal(field.default, name === "404" || (name === "policy" && role === "heading") ? "center" : "left");
    }
    if (name !== "policy") assert.deepEqual(get("container_width").options.map((o) => o.value), ["narrow", "medium", "wide"]);
    if (name === "page") for (const id of ["heading_alignment", "heading_px", "heading_px_mobile"])
      assert.equal(get(id).visible_if, "{{ section.settings.show_title }}");
    if (name === "404") {
      assert.equal(get("button_text").default, undefined);
      assert.equal(get("button_text").info, "t:labels.translated_text_info");
      assert.equal(get("show_arrow").default, false);
    }
  }
});

test("nested lists without a table leave room for their text at 108 px", async (t) => {
  const page = await open(t);
  const items = "<ul><li>Outer<ol><li>WWWW</li></ol></li></ul>";
  const html = content("page", { text_px_mobile: 108 }, items) + content("policy", {}, items);
  for (const dir of ["ltr", "rtl"]) {
    await draw(page, 320, html, { dir, global: { policy_text_px_mobile: 108 }, style: policyCss });
    const outside = await page.locator("ol li").evaluateAll((els) => els.map((e) => {
      const area = e.closest(".rte").getBoundingClientRect();
      const range = document.createRange();
      range.selectNodeContents(e);
      const text = range.getBoundingClientRect();
      return Math.max(0, area.left - text.left, text.right - area.right);
    }));
    assert.deepEqual(outside, [0, 0], dir);
  }
});

test("the Page title is plain, optional and independent of all three widths and the Article body", async (t) => {
  const page = await open(t);
  const article = markup("article", { id: "post", settings: defaults(fields("article")), blocks: [{ type: "content" }] },
    { article: { content: "<p>Post</p>" }, blog: {} });
  const html = ["narrow", "medium", "wide"].map((container_width, i) =>
    content("page", { container_width, show_title: i !== 0, heading_px: 55, text_px: 29 }, "<p>Page</p>")).join("");
  await draw(page, 1440, html + article);
  assert.deepEqual(await page.locator("h1").allTextContents(), [title, title]);
  assert.deepEqual(await page.locator(".valor-page__inner").evaluateAll((els) => els.map((e) => e.clientWidth)), [704, 896, 1152, 704]);
  assert.deepEqual(await page.locator(".rte p").evaluateAll((els) => els.map((e) => getComputedStyle(e).fontSize)),
    ["29px", "29px", "29px", "16px"]);
  assert.equal(await page.locator("article p").evaluate((e) => getComputedStyle(e).textAlign), "start");
});

for (const kind of ["page", "policy"]) {
  const policy = kind === "policy";
  test(kind + " scales every rich heading with the copy and respects authored sizes", async (t) => {
    const page = await open(t);
    const prefix = policy ? "policy_" : "";
    const options = { [prefix + "text_px"]: 40, [prefix + "text_px_mobile"]: 8,
      [prefix + "heading_px"]: 27, [prefix + "heading_px_mobile"]: 35 };
    await draw(page, 390, content(kind, options), { policy, global: policy ? options : {} });
    for (const width of widths) {
      await page.setViewportSize({ width, height: 900 });
      const sizes = await page.locator("h1,h2,h3,h4,h5,h6,.rte p:first-child").evaluateAll((els) =>
        els.map((e) => parseFloat(getComputedStyle(e).fontSize)));
      const mobile = width < 750, base = mobile ? 8 : 40;
      assert.deepEqual(sizes, [mobile ? 35 : 27, base,
        ...(mobile ? [28, 24, 20] : [36, 30, 24]).concat(18, 16, 15).map((n) => n * base / 16), base, 19], String(width));
    }
  });

  test(kind + " keeps scroll inside the copy and aligns markers, pictures and cells in either direction", async (t) => {
    const page = await open(t);
    for (const dir of ["ltr", "rtl"]) for (const align of ["left", "center", "right"]) {
      const options = policy ? { policy_text_alignment: align, policy_heading_alignment: "right" } :
        { body_alignment: align, heading_alignment: "right" };
      await draw(page, 390, content(kind, options), { policy, global: policy ? options : {}, dir });
      const data = await page.evaluate(() => {
        const $ = (s) => document.querySelector(s);
        const box = (s) => $(s).getBoundingClientRect();
        const style = (s) => getComputedStyle($(s));
        const copy = box(".rte"), image = box(".rte img:last-of-type");
        const scroll = (e) => e.scrollWidth > e.clientWidth && getComputedStyle(e).overflowX === "auto";
        return {
          align: ["h1", "p", "th", "td", "li", "h2[style]"].map((s) => {
            const { textAlign, direction } = style(s);
            if (!["left", "right"].includes(textAlign)) return textAlign;
            return (direction === "ltr") === (textAlign === "left") ? "start" : "end";
          }),
          position: ["ul", "ol"].map((s) => style(s).listStylePosition),
          ratio: (image.left - copy.left) / (copy.width - image.width),
          table: scroll($(".rte")), pre: scroll($("pre")), wide: box("img").width, width: copy.width,
          overflow: $("main").scrollWidth - $("main").clientWidth,
          link: style("a").textDecorationLine, button: style(".valor-button").textDecorationLine,
        };
      });
      assert.ok(data.table && data.pre && data.wide === data.width && data.overflow <= 1, JSON.stringify(data));
      const value = { left: "start", center: "center", right: "end" }[align];
      assert.deepEqual(data.align, ["end", value, value, value, value, "center"]);
      assert.deepEqual(data.position, Array(2).fill(align === "left" ? "outside" : "inside"));
      assert.ok(Math.abs(data.ratio - (align === "center" ? 0.5 : (align === "left") === (dir === "ltr") ? 0 : 1)) < 0.01);
      assert.deepEqual([data.link, data.button], ["underline", "none"]);
      assert.equal(await page.getByRole("table", { name: "Sizes" }).count(), 1);
      const link = page.getByRole("link").first();
      await page.keyboard.press("Tab");
      await link.focus();
      assert.ok(await link.evaluate((a) => a.matches(":focus-visible") && getComputedStyle(a).outlineStyle !== "none"));
    }
  });
}

test("404 uses the translated or custom label once, a real destination, optional arrow and keyboard focus", async (t) => {
  const page = await open(t);
  const translated = 'Back & "home" <now>';
  for (const own of ["", "   ", 'A &amp; B <i> "C"']) {
    const arrow = !!own.trim();
    const html = content("404", { button_text: own, show_arrow: arrow, body_alignment: "right", heading_alignment: "left" },
      "", "", { "404.back_to_shopping": translated });
    await draw(page, 390, html, { dir: "rtl" });
    const link = page.getByRole("link", { name: arrow ? 'A & B <i> "C"' : translated, exact: true });
    assert.equal(await link.getAttribute("href"), route);
    assert.equal(await link.locator('svg[aria-hidden="true"]').count(), Number(arrow));
    assert.deepEqual(await page.locator("h1,p").evaluateAll((els) => els.map((e) => getComputedStyle(e).textAlign)), ["start", "end", "end"]);
    await page.keyboard.press("Tab");
    await link.focus();
    assert.ok(await link.evaluate((e) => e.matches(":focus-visible") && getComputedStyle(e).outlineStyle !== "none"));
  }
});

test("8, 40 and 108 px fit in a narrow window with long words and both arrow directions", async (t) => {
  const page = await open(t);
  const word = "W".repeat(32);
  for (const dir of ["ltr", "rtl"]) for (const size of [8, 40, 108]) {
    const local = { heading_px_mobile: size, text_px_mobile: size, button_px_mobile: size, show_arrow: true, button_text: word };
    const global = { policy_text_px_mobile: size, policy_heading_px_mobile: size, arrow_style: "long" };
    const words = { "404.title": word, "404.not_found": word };
    const html = content("404", local, "", "", words, global) + content("page", local, rich, word) + content("policy", {}, rich, word);
    await draw(page, 320, html, { dir, global, style: policyCss });
    const data = await page.evaluate(() => {
      const main = document.querySelector("main");
      const button = document.querySelector("a");
      const arrow = button.querySelector(".valor-action-arrow--long").getBoundingClientRect();
      const bounds = button.getBoundingClientRect();
      return [main.scrollWidth - main.clientWidth, button.scrollWidth - button.clientWidth,
        arrow.left >= bounds.left && arrow.right <= bounds.right,
        ...[...document.querySelectorAll("header h1,.shopify-policy__title h1,.rte,.valor-404__cta-wrap a")]
          .map((e) => parseFloat(getComputedStyle(e).fontSize))];
    });
    assert.deepEqual(data, [0, 0, true, ...Array(6).fill(size)], dir + size);
  }
});

test("each policy range works alone across 750, including missing values and larger browser text", async (t) => {
  const page = await open(t);
  const html = content("policy", {}, "<p>Policy</p>") + '<div class="rte"><p>Outside</p></div>';
  for (const role of ["heading", "text"]) for (const mobile of [true, false]) {
    const id = "policy_" + role + "_px" + (mobile ? "_mobile" : "");
    for (const value of [null, 37]) {
      await draw(page, 390, html, { global: { [id]: value }, policy: true, style: "html {font-size:125%}" });
      for (const width of [390, 749, 750, 1440]) {
        await page.setViewportSize({ width, height: 900 });
        const sizes = await page.locator("h1,p").evaluateAll((els) => els.map((e) => parseFloat(getComputedStyle(e).fontSize)));
        const active = value && mobile === (width < 750);
        assert.deepEqual(sizes, [active && role === "heading" ? 46.25 : 40, active && role === "text" ? 46.25 : 20, 20], id);
      }
    }
  }
});
