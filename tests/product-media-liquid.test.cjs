const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

// Video, external video and 3D model media in the product gallery: what the
// Liquid must render, read from the source. The behaviour is in
// product-media-rich.test.cjs, whose fixture mirrors this markup; what only
// Shopify can render (the video, iframe and model-viewer tags themselves) is
// checked on a store.
const root = path.resolve(__dirname, "..");
const read = (...p) => fs.readFileSync(path.join(root, ...p), "utf8");
const player = read("snippets", "product-media.liquid");
const gallery = read("snippets", "product-media-gallery.liquid");
const locale = JSON.parse(read("locales", "en.default.json"));

test("the player of each media type sits inside the template, so nothing loads before activation", () => {
  const template = player.match(/<template data-media-template>([\s\S]*?)<\/template>/);
  assert.ok(template, "a <template data-media-template> exists");
  const body = template[1];
  assert.match(body, /{%-?\s*case media\.media_type\s*-?%}/);
  assert.match(body, /when 'video'[\s\S]*?media \| video_tag:[^}]*controls: true/, "hosted video with controls");
  assert.match(
    body,
    /when 'external_video'[\s\S]*?media \| external_video_url:[^}]*\| external_video_tag/,
    "YouTube and Vimeo through the external video filters",
  );
  assert.match(body, /when 'model'[\s\S]*?media \| model_viewer_tag/, "3D model through the model viewer filter");
  const outside = player.replace(template[0], "");
  assert.doesNotMatch(
    outside,
    /video_tag|external_video_tag|model_viewer_tag|media_tag/,
    "no player outside the template",
  );
  assert.doesNotMatch(body, /autoplay: true/, "a hosted video does not carry the autoplay attribute");
});

test("the preview is a named button over the media's preview image, with an empty hidden stage", () => {
  assert.match(player, /<button[^>]*class="valor-product-media__poster"[^>]*data-media-activate/s);
  assert.match(player, /aria-label="{{ control_label }}: {{ media_name \| escape }}"/);
  assert.match(player, /assign control_label = 'accessibility\.load_model' \| t/);
  assert.match(player, /assign control_label = 'accessibility\.play_video' \| t/);
  assert.match(player, /assign preview = media\.preview_image/);
  assert.match(player, /<div class="valor-product-media__stage" data-media-stage hidden><\/div>/);
  assert.match(player, /class="valor-product-media__control" aria-hidden="true"/);
});

test("the gallery renders non-image media as activatable items in the carousel and in the stacked grid", () => {
  const renders = gallery.match(/render 'product-media',/g) || [];
  assert.equal(renders.length, 2, "once in the main loop, once in the desktop grid");
  assert.match(
    gallery,
    /class="valor-product-media__main-item valor-product-media__main-item--rich[^"]*"\s+data-media-rich\s+data-media-id="{{ media\.id }}"\s+data-media-index="{{ forloop\.index0 }}"\s+data-media-type="{{ media\.media_type }}"/,
  );
  assert.match(
    gallery,
    /class="valor-product-media__desktop-grid-item valor-product-media__desktop-grid-item--rich[^"]*"\s+data-gallery-grid-item\s+data-media-rich\s+data-media-id="{{ media\.id }}"/,
  );
  // An image keeps its lightbox button and says what it is.
  const imageButtons = gallery.match(/<button[^>]*data-media-type="image"/gs) || [];
  assert.equal(imageButtons.length, 2, "image items in both loops are marked as images");
  // Both loops branch on the media type before the image markup.
  assert.equal((gallery.match(/{%-?\s*unless media\.media_type == 'image'\s*-?%}/g) || []).length, 2);
});

test("thumbnails say which media they show and carry the play or 3D badge", () => {
  assert.match(gallery, /data-thumb-for="{{ media\.id }}"\s+data-media-type="{{ media\.media_type }}"/);
  assert.match(gallery, /when 'model'\s+assign thumb_label = 'accessibility\.show_model' \| t/);
  assert.match(gallery, /when 'video', 'external_video'\s+assign thumb_label = 'accessibility\.show_video' \| t/);
  assert.match(
    gallery,
    /{%-?\s*if thumb_icon\s*-?%}\s*<span class="valor-product-media__thumb-badge" aria-hidden="true">/,
  );
});

test("a product with a 3D model gets the AR button below the featured media, with Shopify's attributes", () => {
  const block = gallery.match(/{%-?\s*if product_models\.size > 0\s*-?%}([\s\S]*?){%-?\s*endif\s*-?%}/);
  assert.ok(block, "the AR parts render only when the product has a model");
  const action = gallery.slice(block.index, gallery.indexOf('class="valor-product-media__desktop-grid"'));
  const button = action.match(/<button[\s\S]*?>/)[0];
  for (const attribute of [
    "data-shopify-xr",
    'data-shopify-model3d-id="{{ xr_model.id }}"',
    'data-default-model-id="{{ product_models.first.id }}"',
    'data-shopify-title="{{ product.title | escape }}"',
    "data-shopify-xr-hidden",
  ]) {
    assert.ok(button.includes(attribute), `the button has ${attribute}`);
  }
  assert.match(action, /assign space_label = 'accessibility\.view_in_space' \| t/);
  assert.match(action, /view_in_space_text \| strip \| default: space_label \| escape_once/);
  assert.match(
    block[1],
    /<script type="application\/json" data-media-models>\s*{{ product_models \| json }}\s*<\/script>/,
    "the models the AR script registers",
  );
  assert.match(block[1], /model-viewer-ui\.css/, "the viewer controls' styles load only for such a product");
  // Below the featured media: after the main area, before the grid and the thumbnails.
  const at = (needle) => gallery.indexOf(needle);
  assert.ok(at('class="valor-product-media__main"') < at('class="valor-product-media__xr"'));
  assert.ok(at('class="valor-product-media__xr"') < at('class="valor-product-media__thumbs-wrap"'));
  assert.ok(at('class="valor-product-media__xr"') < at('class="valor-product-media__desktop-grid"'));
});

test("the product page and the featured product section both use the gallery", () => {
  for (const file of ["main-product.liquid", "featured-product.liquid"]) {
    assert.match(read("sections", file), /render 'product-media-gallery',/, file);
  }
});

test("every new text comes from the locale file", () => {
  for (const key of ["show_video", "show_model", "play_video", "load_model", "view_in_space"]) {
    assert.equal(typeof locale.accessibility[key], "string", `accessibility.${key}`);
  }
  assert.equal(locale.accessibility.view_in_space, "View in your space");
});

test("every gallery with more than one media has the arrows in its markup; the arrows setting only marks them", () => {
  assert.match(gallery, /unless show_arrows\s+assign nav_modifier = ' valor-product-media__nav--if-needed'/);
  assert.equal(
    (gallery.match(/class="valor-product-media__nav valor-product-media__nav--(prev|next){{ nav_modifier }}"/g) || [])
      .length,
    2,
  );
  // The counter can occupy a row below the image. Both controls and
  // counter still depend only on the number of media.
  const groups = [...gallery.matchAll(/{%- if product\.media\.size > 1 -%}([\s\S]*?){%- endif -%}/g)].map((m) => m[1]);
  const arrows = groups.find((body) => body.includes("data-gallery-prev"));
  assert.match(arrows, /data-gallery-prev[\s\S]*data-gallery-next/);
  assert.doesNotMatch(arrows, /{%-?\s*(if|unless|case|for)\b/);
  assert.ok(groups.some((body) => /^\s*<div [^>]+data-gallery-counter[^>]*><\/div>\s*$/.test(body)));
  assert.doesNotMatch(gallery, /has_rich_media/, "the stylesheet finds video and 3D media itself");
});

test("the gallery tells the stylesheet which of the other ways to a media are turned off", () => {
  const root = gallery.match(/<valor-product-media\s+class="([^"]*)"/);
  assert.ok(root);
  assert.match(root[1], /{% unless enable_lightbox %} valor-product-media--no-lightbox{% endunless %}/);
  assert.match(root[1], /{% unless show_thumbnails %} valor-product-media--no-thumbnails{% endunless %}/);
  assert.match(root[1], /valor-product-media--desktop-layout-{{ desktop_layout }}/);
  // The thumbnails are rendered on the same condition the class is the opposite of.
  assert.match(
    gallery,
    /{%-\s*if product\.media\.size > 1 and show_thumbnails\s*-%}\s*<div class="valor-product-media__thumbs-wrap">/,
  );
  // Video and 3D items carry the mark the stylesheet looks for.
  assert.match(gallery, /valor-product-media__main-item--rich[^"]*"\s+data-media-rich/);
});

test("hidden arrows come back only where one media shows at a time: while a player is live, and when neither thumbnails nor the image viewer lead to every media", () => {
  const css = read("assets", "product-media-gallery.css");
  assert.match(css, /\.valor-product-media__nav--if-needed \{\s*display: none;/);
  const show = [...css.matchAll(/([^{}]*\.valor-product-media__nav--if-needed[^{}]*)\{\s*display: inline-flex;\s*\}/g)];
  assert.equal(show.length, 2, "one rule for the single desktop layout, one below 990px");
  const selectors = (rule) =>
    rule[1]
      .split(",")
      .map((s) => s.replace(/\s+/g, " ").trim())
      .sort();
  const live = ".valor-product-media__main:has([data-media-live]:not([hidden]))";
  const noThumbs = ".valor-product-media--no-thumbnails";
  const arrows = ".valor-product-media__nav--if-needed:not([hidden])";
  const single = ".valor-product-media--desktop-layout-single";
  assert.deepEqual(
    selectors(show[0]),
    [
      `${single} ${live} ${arrows}`,
      `${single}${noThumbs}:has([data-media-rich]) ${arrows}`,
      `${single}${noThumbs}.valor-product-media--no-lightbox ${arrows}`,
    ].sort(),
  );
  assert.deepEqual(
    selectors(show[1]),
    [
      `${live} ${arrows}`,
      `${noThumbs}:has([data-media-rich]) ${arrows}`,
      `${noThumbs}.valor-product-media--no-lightbox ${arrows}`,
    ].sort(),
  );
  const before = css.slice(0, show[1].index);
  assert.match(before, /@media \(max-width: 989px\) \{\s*$/, "the second rule sits in the below-990px block");
  assert.doesNotMatch(css, /nav--live-only/, "the old name is gone");
});
