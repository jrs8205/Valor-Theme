const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { read, schemaOf } = require("./footer-fixture.cjs");
const { sections, themeBlocks, schemas, schemaLabel } = require("./section-render.cjs");

const files = [...sections.map((s) => "sections/" + s + ".liquid"), ...themeBlocks.map((s) => s + ".liquid")];
const sources = {};
for (const dir of ["blocks", "sections", "layout", "assets", "config", "snippets", "templates"]) {
  for (const name of fs.readdirSync(path.join(__dirname, "..", dir), { recursive: true })) {
    if (/\.(liquid|css|js|json)$/.test(name)) sources[dir + "/" + name.replaceAll("\\", "/")] = read(dir, name);
  }
}
const theme = Object.values(sources).join("\n");
const templates = Object.keys(sources)
  .filter((f) => f.endsWith(".liquid"))
  .map(template)
  .join("\n");
function stylesheet(file, keepComments = false) {
  const source = sources[file];
  const css = file.endsWith(".css")
    ? source
    : [...source.matchAll(/^\s*{%-?\s*(stylesheet|style)\s*-?%}([\s\S]*?){%-?\s*end\1\s*-?%}/gm)]
        .map(([, , body]) => body.replace(/{{[\s\S]*?}}/g, "VALUE").replace(/{%[\s\S]*?%}/g, ""))
        .join("\n");
  return keepComments ? css : css.replace(/\/\*[\s\S]*?\*\//g, "");
}
const styles = Object.fromEntries(
  Object.keys(sources)
    .filter((f) => /\.(liquid|css)$/.test(f))
    .map((f) => [f, stylesheet(f)]),
);

const scoped = [
  "snippets/cart-items.liquid",
  "snippets/cart-empty.liquid",
  "snippets/cart-login.liquid",
  "snippets/cart-summary-sizes.liquid",
  "snippets/cart-discount.liquid",
  "snippets/cart-note.liquid",
  "snippets/cart-line-item.liquid",
  "snippets/quantity-input.liquid",
  "sections/page.liquid",
  "sections/404.liquid",
  "sections/contact-form.liquid",
  "sections/password.liquid",
  "sections/blog.liquid",
  "sections/article.liquid",
  "snippets/article-meta.liquid",
  "snippets/editorial-copy.liquid",
  "snippets/contact-field.liquid",
  "assets/contact-form.css",
  "snippets/page-content.liquid",
  "assets/page-layout.css",
  "assets/critical.css",
  "sections/collection.liquid",
  "snippets/facets-bar.liquid",
  "snippets/facets.liquid",
  "snippets/filter-styles.liquid",
  "assets/facets-bar.css",
  "assets/search.css",
  "assets/component-predictive-search.css",
  "sections/predictive-search.liquid",
  "snippets/header-search.liquid",
  "snippets/suggestion-panel.liquid",
  "snippets/search-grid.liquid",
  "sections/collections.liquid",
  "snippets/collection-card.liquid",
  "assets/collection.css",
  "assets/lookbook.css",
  "snippets/lookbook-card.liquid",
  "snippets/pagination.liquid",
  ...files,
  ...Object.keys(styles).filter((f) =>
    /^snippets\/(section-|action-label|collection-heading|header-menu|back-to-top|locale-picker|menu-view-all)|^assets\/(footer-bar|back-to-top)\.css/.test(
      f,
    ),
  ),
];

test("both search forms share the panel, live status and styles", () => {
  for (const file of ["snippets/header-search.liquid", "sections/search.liquid"]) {
    assert.equal(template(file).match(/render 'suggestion-panel'/g)?.length, 1, file);
    assert.equal(template(file).match(/<form\b/g)?.length, 1, file);
  }
  for (const attr of ["panel", "results", "status"]) assert.equal(templates.split("data-suggestion-" + attr).length, 2);
  assert.deepEqual(Object.keys(styles).filter((file) => /\.valor-psearch__/.test(styles[file])), ["assets/component-predictive-search.css"]);
  const vars = template("snippets/css-variables.liquid");
  const section = template("sections/predictive-search.liquid");
  const group = JSON.parse(sources["config/settings_schema.json"]).find((g) => g.name === "Search");
  for (const { id } of group.settings.slice(1)) {
    if (id) assert.ok((vars + section).includes("settings." + id), id);
  }
  assert.equal(section.match(/render 'action-arrow'/g)?.length, 1);
});

test("the two collection grids use one card with a single image, placeholder, link and zoom", () => {
  const card = "snippets/collection-card.liquid";
  for (const file of ["sections/collections.liquid", "sections/collection-list.liquid"]) {
    assert.equal(template(file).match(/render 'collection-card'/g)?.length, 1, file);
    assert.doesNotMatch(styles[file], /\.valor-collection(?:-list)?-card__image/);
  }
  for (const pattern of [/<img\b/g, /<a\b/g, /placeholder_svg_tag/g, /render 'focal-point'/g])
    assert.equal(template(card).match(pattern)?.length, 1, String(pattern));
  assert.equal(styles[card].match(/scale\(1\.04\)/g)?.length, 1);
});

test("search shares its resource body and fallback list without a sidebar layout", () => {
  const page = template("sections/search.liquid");
  const source = page + template("snippets/search-grid.liquid") + template("snippets/editorial-copy.liquid");
  assert.doesNotMatch(page, /valor-collection__layout--no-sidebar/);
  for (const role of ["resource-body", "resource-title", "resource-badge", "resource-excerpt", "empty-toolbar", "grid-item"])
    assert.equal(source.split("valor-search__" + role).length, 2, role);
  assert.equal(source.match(/render 'product-card'/g)?.length, 1);
});

test("the six pagination calls share one stylesheet and one set of controls", () => {
  assert.deepEqual(Object.keys(styles).filter((file) => /\.valor-pagination\b/.test(styles[file])), ["snippets/pagination.liquid"]);
  const calls = Object.keys(sources).filter((file) => file.startsWith("sections/")).flatMap((file) =>
    [...template(file).matchAll(/render 'pagination'/g)].map(() => file));
  assert.deepEqual(calls.sort(), ["article", "blog", "collection", "collections", "search", "search"].map((n) => "sections/" + n + ".liquid"));
  for (const file of new Set(calls)) {
    const fields = schemaOf(file).settings.filter((f) => f.id?.startsWith("pagination_"));
    for (const call of template(file).matchAll(/render 'pagination'[^%]*/g))
      assert.match(call[0], /options: section\.settings/, file);
    assert.equal(fields.length, 4, file);
    for (const field of fields) assert.ok(template("snippets/pagination.liquid").includes("." + field.id), field.id);
  }
});

test("continuations line up with the first word of a style comment", () => {
  const misplaced = [];
  for (const file of [...scoped, "assets/cart-page.css", "assets/featured-collection.css"]) {
    for (const [, indent, body] of stylesheet(file, true).matchAll(/^([ \t]*)\/\* ([\s\S]*?)\*\//gm)) {
      for (const line of body.split("\n").slice(1)) {
        if (line.trim() && line !== indent + "   " + line.trimStart()) misplaced.push(file + ": " + line);
      }
    }
  }
  assert.deepEqual(misplaced, []);
});

// Read flat rules at any depth inside at-rules. Keep selector lists together.
function* rules(css) {
  const stack = [];
  for (const [, part, brace] of css.matchAll(/([^{}]*)([{}])/g)) {
    if (brace === "{") {
      stack.push(
        part
          .trim()
          .replace(/\s+/g, " ")
          .replace(/\s*,\s*/g, ","),
      );
      continue;
    }
    const selector = stack.pop();
    if (selector && !selector.startsWith("@")) yield { selector, conditions: stack.slice(), body: part };
  }
}

test("width rules do not repeat a base declaration on the same selector", () => {
  const repeats = [];
  for (const file of scoped) {
    const base = new Set(),
      responsive = [];
    for (const { selector, conditions, body } of rules(styles[file])) {
      if (conditions.length && !(conditions.length === 1 && /^@media .*width/.test(conditions[0]))) continue;
      for (const decl of body.split(";")) {
        if (!decl.includes(":")) continue;
        const key = selector + " " + decl.trim().replace(/\s+/g, " ");
        if (conditions.length) responsive.push(key);
        else base.add(key);
      }
    }
    for (const key of responsive) if (base.has(key)) repeats.push(file + " " + key);
  }
  assert.deepEqual(repeats, []);
});

test("the cart and its live region share the theme's hidden-text utility", () => {
  assert.deepEqual(Object.keys(styles).filter((file) => /^\s*\.visually-hidden\s*\{/m.test(styles[file])), ["assets/critical.css"]);
});

test("one style rule per selector list and condition", () => {
  const repeats = [];
  for (const [file, css] of Object.entries(styles)) {
    const seen = new Set();
    for (const { selector, conditions } of rules(css)) {
      const key = [...conditions, selector].join(" ");
      if (seen.has(key)) repeats.push(file + " " + key);
      seen.add(key);
    }
  }
  assert.deepEqual(repeats, []);
});

test("visible_if stays off resource pickers in all section, block and theme settings", () => {
  const invalid = [];
  function check(owner, { settings = [], blocks = [] }) {
    for (const field of settings) {
      if ("visible_if" in field && /^(product|collection|page|blog|article|metaobject)(_list)?$/.test(field.type))
        invalid.push(owner + "." + field.id);
    }
    for (const block of blocks) check(owner + "." + block.type, block);
  }
  for (const group of JSON.parse(sources["config/settings_schema.json"])) check(group.name, group);
  for (const file of Object.keys(sources)) {
    if (/^(sections|blocks)\/.*\.liquid$/.test(file)) check(file, schemaOf(file));
  }
  assert.deepEqual(invalid, []);
});

test("exactly the sections with sized blocks explain where to find their sizes", () => {
  const key = "t:labels.block_text_sizes_info";
  const message = "Text sizes are in this section's blocks. Select a block to change them.";
  const owners = [],
    notes = [];
  const isSize = (s) => s.type === "range" && /(_px|^price_font_size)(_mobile)?$/.test(s.id);
  const after = {
    "sections/footer-bar.liquid": "t:sections.footer_bar.settings.layout_info.content",
    "sections/footer.liquid": "Columns",
    "sections/slideshow.liquid": "t:general.layout",
    "sections/featured-product.liquid": "Layout",
    "sections/main-product.liquid": "Layout",
  };
  for (const file of Object.keys(sources).filter((f) => /^sections\/.*\.liquid$/.test(f))) {
    const { blocks = [], settings = [] } = schemaOf(file);
    if (blocks.some((b) => b.settings?.some(isSize))) owners.push(file);
    for (const [i, field] of settings.entries()) {
      if (field.content !== key && schemaLabel(field.content) !== message) continue;
      notes.push(file);
      assert.deepEqual(field, { type: "paragraph", content: key }, file);
      if (file === "sections/header.liquid") assert.equal(settings[i + 1].id, "logo_position");
      else assert.equal(settings[i - 1].content, after[file] || "t:labels.text", file);
    }
  }
  assert.ok(owners.length >= 12);
  assert.deepEqual(notes, owners);
  assert.equal(schemaLabel(key), message);
});

test("only the shared drawing reads the arrow style and no storefront code prints a right arrow", () => {
  const readers = [],
    glyphs = [];
  const storefront = { ...sources, "locales/en.default.json": read("locales/en.default.json") };
  for (const [file, source] of Object.entries(storefront)) {
    const code = file.endsWith(".liquid") ? template(file) + styles[file] : source;
    if (/\barrow_style\b/.test(code) && file !== "config/settings_schema.json") readers.push(file);
    const visible = code.replace(/\/\*[\s\S]*?\*\/|^\s*\/\/.*$/gm, "");
    if (/→|&(?:rarr|rightarrow|srarr|#0*8594|#x0*2192);|\\(?:u|0{0,2})2192/i.test(visible)) glyphs.push(file);
  }
  assert.deepEqual(glyphs, []);
  assert.deepEqual(readers, ["snippets/action-arrow.liquid"]);
  for (const file of [
    "snippets/action-label.liquid",
    "snippets/header-menu-promo.liquid",
    "snippets/menu-view-all.liquid",
    "snippets/product-description.liquid",
    "sections/main-cart.liquid",
    "sections/blog.liquid",
    "sections/article.liquid",
    "sections/predictive-search.liquid",
  ])
    assert.match(withSnippets(file), /settings\.arrow_style/, file);
});

test("schema labels have a consumer", () => {
  const used = new Set([...theme.matchAll(/"t:([\w.-]+)"/g)].map((m) => m[1]));
  const unused = [],
    missing = new Set(used);
  function visit(o, prefix = "") {
    for (const [k, v] of Object.entries(o)) {
      const key = prefix + k;
      if (typeof v === "object") visit(v, key + ".");
      else if (!missing.delete(key)) unused.push(key);
    }
  }
  visit(JSON.parse(read("locales/en.default.schema.json")));
  assert.deepEqual({ unused, missing: [...missing] }, { unused: [], missing: [] });
});

function template(file) {
  return (sources[file] || "")
    .split("{% schema %}")[0]
    .replace(
      /{% stylesheet %}[\s\S]*?{% endstylesheet %}|{%-? (?:comment|doc) -?%}[\s\S]*?{%-? end(?:comment|doc) -?%}/g,
      "",
    );
}
function withSnippets(file, seen = new Set()) {
  if (seen.has(file)) return "";
  seen.add(file);
  const source = template(file);
  return (
    source +
    "\n" +
    [...source.matchAll(/\brender\s+'([\w-]+)'/g)]
      .map(([, name]) => withSnippets("snippets/" + name + ".liquid", seen))
      .join("\n")
  );
}
test("settings are read by their section or one of its snippets", () => {
  const unused = [];
  const config = JSON.parse(sources["config/settings_schema.json"]);
  // Follow whole settings objects passed to snippets under a local name.
  const reads = templates + "\n" + [...templates.matchAll(/render '([\w-]+)', (\w+): settings(?=,|\s)/g)]
    .map(([, name, param]) => template("snippets/" + name + ".liquid").replaceAll(param + ".", "settings."))
    .join("\n");
  for (const { settings = [] } of config)
    for (const { id } of settings) {
      if (id && !new RegExp("\\bsettings\\." + id + "\\b").test(reads) && !templates.includes("'" + id + "'"))
        unused.push("theme." + id);
    }
  const pages = { search: schemaOf("sections/search.liquid"), collection: schemaOf("sections/collection.liquid"), collections: schemaOf("sections/collections.liquid") };
  for (const name of ["main-cart", "cart-drawer", "page", "404", "contact-form", "password", "blog", "article"])
    pages[name] = schemaOf("sections/" + name + ".liquid");
  for (const [name, schema] of Object.entries({ ...schemas, ...pages })) {
    const liquid = withSnippets((name.startsWith("blocks/") ? "" : "sections/") + name + ".liquid");
    const prefixed = new Set();
    for (const [, prefix] of liquid.matchAll(/render 'collection-heading',\s*options: section.settings,\s*prefix: '(\w+)'/g)) {
      for (const [, variable, suffix] of liquid.matchAll(/assign (\w+) = '(\w+)' \| prepend: (?:size_)?prefix/g))
        if (liquid.includes("options[" + variable + "]")) prefixed.add(prefix + suffix);
    }
    for (const owner of [schema, ...(schema.blocks || [])]) {
      for (const { id } of owner.settings || []) {
        if (id && !prefixed.has(id) && !new RegExp("[.\\[\"']" + id + "\\b").test(liquid)) unused.push(name + "." + id);
      }
    }
  }
  assert.deepEqual(unused, []);
});

test("section classes connect markup and styles or scripts", () => {
  const scripts = Object.keys(sources)
    .filter((f) => f.endsWith(".js"))
    .map((f) => sources[f])
    .join("\n");
  const css = Object.values(styles).join("\n");
  const unused = new Set();
  // Shopify supplies the outer section. Template expressions, script selectors
  // and snippet arguments can supply classes outside a literal class attribute.
  const declared = new Set(templates.match(/[\w-]+/g));
  declared.add("shopify-section");
  // Layout choices supply the entire class. Sized actions compose it from the slot name.
  for (const [, name] of JSON.stringify(schemas).matchAll(/"value":"(valor-[\w-]+)"/g)) declared.add(name);
  for (const [, name] of templates.matchAll(/(?:first_size|second_size|size_name)(?::| \| default:) '([\w-]+)'/g))
    declared.add("valor-" + name);
  const dynamic = [...templates.matchAll(/\b(valor-[\w-]+){{/g)].map((m) => m[1]).filter((x) => x !== "valor-");
  const used = new Set([...(css + scripts + templates).matchAll(/\.([a-zA-Z_][\w-]*)/g)].map((m) => m[1]));
  for (const [, name] of scripts.matchAll(/["']([\w-]+)["']/g)) used.add(name);
  for (const file of scoped) {
    for (const [, name] of styles[file].matchAll(/\.([a-zA-Z_][\w-]*)/g)) {
      if (
        file === "assets/critical.css" &&
        !/^valor-(clamp|page-heading|align-|stack-|self-|list$|scaled-link|media-(heading|subheading))/.test(name)
      )
        continue;
      if (!declared.has(name) && !dynamic.some((prefix) => name.startsWith(prefix)) && !scripts.includes(name))
        unused.add("selector " + name);
    }
    if (!file.endsWith(".liquid")) continue;
    for (const [, double, single] of template(file).matchAll(/\bclass=(?:"([^"]+)"|'([^']+)')/g)) {
      for (const name of (double || single).replace(/{[{%][\s\S]*?[%}]}/g, " ").split(/\s+/)) {
        if (/^[a-zA-Z_][\w-]*$/.test(name) && !name.endsWith("-") && !used.has(name)) unused.add("class " + name);
      }
    }
  }
  assert.deepEqual([...unused], []);
});
