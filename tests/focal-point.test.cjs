const { test, before, after } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const playwright = require("playwright");

// VALOR_BROWSER=webkit|firefox runs the same tests on another engine.
const engine = playwright[process.env.VALOR_BROWSER || "chromium"];

// Image focal points. A merchant sets a focal point on an image in the theme
// editor or on the Files page; every image the theme crops with
// object-fit: cover keeps that point in view. Hand-written <img> elements get
// it from snippets/focal-point.liquid and the .valor-focal rule in
// assets/critical.css; images output with the image_tag filter get it from
// the filter itself.
const root = path.resolve(__dirname, "..");
const read = (...p) => fs.readFileSync(path.join(root, ...p), "utf8");
const markupOf = (source) =>
  source
    .replace(/{%-?\s*schema\s*-?%}[\s\S]*?{%-?\s*endschema\s*-?%}/, "")
    .replace(/{%-?\s*stylesheet\s*-?%}[\s\S]*?{%-?\s*endstylesheet\s*-?%}/, "");
const imgTags = (markup) => markup.match(/<img\b[\s\S]*?(?<![-%])>/g) || [];

// file → the render arguments of each cropped <img>, in source order.
const HAND_WRITTEN = {
  "sections/image-banner.liquid": ["image: desktop_image, mobile_image: mobile_image", "image: mobile_image"],
  "sections/slideshow.liquid": ["image: desktop_image, mobile_image: mobile_image", "image: mobile_image"],
  "sections/image-with-text.liquid": ["image: img"],
  "sections/promo-grid.liquid": ["image: promo_image"],
  "sections/media-grid.liquid": ["image: still"],
  "sections/video-slider.liquid": ["image: cover", "image: thumbnail"],
  "sections/shop-the-look.liquid": ["image: section_image, mobile_image: section_mobile_image"],
  "sections/collapsible-content.liquid": ["image: img"],
  "sections/collection.liquid": ["image: desktop_still, mobile_image: mobile_still"],
  "snippets/collection-card.liquid": ["image: card_image"],
  "snippets/product-card.liquid": ["image: card_image", "image: hover_image"],
  "snippets/product-card-horizontal.liquid": ["image: card_image"],
};

for (const [file, expected] of Object.entries(HAND_WRITTEN)) {
  test(`${file}: every cropped image carries its focal point`, () => {
    const source = read(...file.split("/"));
    const focal = imgTags(markupOf(source)).filter((tag) => /class="[^"]*\bvalor-focal\b/.test(tag));
    const args = focal.map((tag) => {
      const style = tag.match(/style="{% render 'focal-point', ([^%]*?) %}"/);
      assert.ok(style, `a .valor-focal image renders the focal-point snippet in its style: ${tag.slice(0, 120)}`);
      return style[1];
    });
    assert.deepEqual(args, expected);
    assert.doesNotMatch(source, /object-position:\s*center/, "no rule pins the image to the center");
  });
}

for (const file of [
  "sections/blog.liquid",
  "sections/article.liquid",
  "sections/video.liquid",
  "snippets/header-menu-promo.liquid",
]) {
  test(`${file}: images come from image_tag, which applies the focal point itself`, () => {
    const source = read(...file.split("/"));
    assert.match(source, /\|\s*image_tag\b/);
    assert.doesNotMatch(source, /object-position[^;]*!important/, "nothing overrides the filter's inline style");
    // image_tag writes its own style attribute; a style argument would replace it.
    const calls = source.match(/\|\s*image_tag:[\s\S]*?}}/g) || [];
    for (const call of calls) assert.doesNotMatch(call, /\bstyle:/, "image_tag is not given a style of its own");
  });
}

test("the focal-point snippet outputs custom properties only when a focal point exists", () => {
  const snippet = read("snippets", "focal-point.liquid");
  assert.match(
    snippet,
    /{%-?\s*if image\.presentation\.focal_point != blank\s*-?%}\s*--valor-focal: {{ image\.presentation\.focal_point }};/,
  );
  assert.match(
    snippet,
    /{%-?\s*if mobile_image\.presentation\.focal_point != blank\s*-?%}\s*--valor-focal-mobile: {{ mobile_image\.presentation\.focal_point }};/,
  );
});

let browser;
before(async () => {
  browser = await engine.launch({ headless: true });
});
after(async () => {
  await Promise.race([browser?.close(), new Promise((resolve) => setTimeout(resolve, 5000).unref())]);
});

const css = read("assets", "critical.css");
const pixel = `data:image/svg+xml,${encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="1600" height="900"><rect width="1600" height="900" fill="#ccc"/></svg>')}`;

async function position(t, width, style) {
  const page = await browser.newPage({ viewport: { width, height: 800 } });
  t.after(() => page.close());
  await page.setContent(
    `<!doctype html><html><head><style>${css} img { width: 300px; height: 300px; object-fit: cover; }</style></head><body>
      <img class="valor-focal" ${style ? `style="${style}"` : ""} src="${pixel}" width="1600" height="900" alt="">
    </body></html>`,
  );
  return page.evaluate(() => getComputedStyle(document.querySelector("img")).objectPosition);
}

test("a desktop and a mobile focal point each apply at their own width", async (t) => {
  const style = "--valor-focal: 20% 80%;--valor-focal-mobile: 70% 10%;";
  assert.equal(await position(t, 1200, style), "20% 80%");
  assert.equal(await position(t, 750, style), "20% 80%", "from 750px the desktop image shows");
  assert.equal(await position(t, 749, style), "70% 10%");
  assert.equal(await position(t, 390, style), "70% 10%");
});

test("with no mobile image the one focal point applies at every width", async (t) => {
  assert.equal(await position(t, 1200, "--valor-focal: 20% 80%;"), "20% 80%");
  assert.equal(await position(t, 390, "--valor-focal: 20% 80%;"), "20% 80%");
});

test("an image with no focal point stays centered", async (t) => {
  assert.equal(await position(t, 1200, ""), "50% 50%");
  assert.equal(await position(t, 390, ""), "50% 50%");
});
