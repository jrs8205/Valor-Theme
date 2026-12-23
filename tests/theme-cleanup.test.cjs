const { test } = require("node:test");
const assert = require("node:assert/strict");
const { read, schemaOf } = require("./footer-fixture.cjs");
const { render, schemaLabel } = require("./section-render.cjs");
const { sources, theme, schemas, groups, owners, styles, stylesheet, rules } = require("./theme-sources.cjs");

const templates = Object.keys(sources)
  .filter((f) => f.endsWith(".liquid"))
  .map(template)
  .join("\n");
const scoped = Object.keys(styles);

test("both search forms share the panel, live status and styles", () => {
  for (const file of ["snippets/header-search.liquid", "sections/search.liquid"]) {
    assert.equal(template(file).match(/render 'suggestion-panel'/g)?.length, 1, file);
    assert.equal(template(file).match(/<form\b/g)?.length, 1, file);
  }
  for (const attr of ["panel", "results", "status"]) assert.equal(templates.split("data-suggestion-" + attr).length, 2);
  assert.deepEqual(Object.keys(styles).filter((file) => /\.valor-psearch__/.test(styles[file])), ["assets/component-predictive-search.css"]);
  const vars = template("snippets/css-variables.liquid");
  const section = template("sections/predictive-search.liquid");
  const group = groups.find((g) => schemaLabel(g.name) === "Search");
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
  for (const file of scoped) {
    for (const [, indent, body] of stylesheet(file, true).matchAll(/^([ \t]*)\/\* ([\s\S]*?)\*\//gm)) {
      for (const line of body.split("\n").slice(1)) {
        if (line.trim() && line !== indent + "   " + line.trimStart()) misplaced.push(file + ": " + line);
      }
    }
  }
  assert.deepEqual(misplaced, []);
});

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

test("no dead snippets, custom property definitions or repeated declarations", () => {
  const calls = new Set([...templates.matchAll(/\brender\s+'([\w-]+)'/g)].map((m) => m[1]));
  const references = new Set([...theme.matchAll(/var\(\s*(--[\w-]+)|getPropertyValue\(['"](--[\w-]+)/g)]
    .map((m) => m[1] || m[2]));
  const issues = [];
  const defined = new Set();
  for (const [, name, args] of templates.matchAll(/render 'divider-line', name: '([\w-]+)'([^\n%]*)/g)) {
    for (const property of ["width", "color", "length"]) {
      if (!args.includes(property + ":")) continue;
      const variable = "--valor-" + name + "-" + property;
      assert.ok(template("snippets/divider-line.liquid").includes("--valor-{{ name }}-" + property + ":"), variable);
      defined.add(variable);
      if (!references.has(variable)) issues.push("unused " + variable);
    }
  }
  for (const [file, source] of Object.entries(sources)) {
    if (file.startsWith("snippets/") && !calls.has(file.slice(9, -7))) issues.push(file);
    const code = source.replace(/\/\*[\s\S]*?\*\//g, "");
    for (const [, name] of code.matchAll(/(?:^|[\s;}"']|setProperty\(['"])(--[\w-]+)(?=\s*:|['"],)/gm)) {
      defined.add(name);
      if (!name.startsWith("--shopify-account-") && !references.has(name)) issues.push(file + " " + name);
    }
    for (const { selector, body } of rules(styles[file] || "")) {
      const props = new Map();
      for (const [, prop, value] of body.matchAll(/(?:^|;)\s*([\w-]+)\s*:\s*([^;]+)/g)) {
        const pair = props.get(prop) + " → " + value.trim();
        // Ordered feature fallbacks for overflow, container units and dynamic viewport units.
        if (props.has(prop) && !["hidden → clip", "100% → 100cqi", "100vh → 100dvh"].includes(pair))
          issues.push([file, selector, prop, pair]);
        props.set(prop, value.trim());
      }
    }
  }
  for (const name of references) {
    if (!defined.has(name) && !/^--valor-.*-size(?:-mobile)?$/.test(name))
      issues.push("undefined " + name);
  }
  assert.deepEqual(issues, []);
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

test("every conditional field and sidebar entry uses a supported type and settings in its own scope", () => {
  const supported = new Set(["range", "select", "color", "text", "header", "checkbox", "url",
    "image_picker", "inline_richtext", "html", "paragraph"]);
  const globals = groups.flatMap((group) => group.settings || []);
  const invalid = [];
  let checked = 0;
  for (const [owner, fields, context] of owners()) {
    const ids = fields.filter((field) => field.id).map((field) => field.id);
    assert.equal(new Set(ids).size, ids.length, owner);
    for (const [index, field] of fields.entries()) {
      if (!("visible_if" in field)) continue;
      checked++;
      const label = owner + "." + (field.id || field.type + "[" + index + "]") + " " + field.visible_if;
      assert.ok(field.visible_if.length <= 250, label);
      const body = field.visible_if.match(/^{{\s*(.*?)\s*}}$/)?.[1];
      if (!supported.has(field.type) || !body) {
        invalid.push(label);
        continue;
      }
      for (const clause of body.split(/\s+(?:and|or)\s+/)) {
        const match = clause.match(/^(?:(section|block)\.)?settings\.(\w+)(?: (==|!=|>) (blank|true|false|\d+|'[^']*'))?$/);
        const [, scope, id, operator, value] = match || [];
        const target = (scope ? context[scope] : globals)?.find((item) => item.id === id);
        if (!match || !target || target === field ||
          ((!operator || value === "false" || value === "true") && target.type !== "checkbox") ||
          (operator === ">" && target.type !== "range") ||
          (value?.startsWith("'") && target.options && !target.options.some((o) => o.value === value.slice(1, -1))))
          invalid.push(label);
      }
    }
  }
  assert.deepEqual(invalid, []);
  assert.equal(checked, 753);
});

test("exactly the sections with sized blocks explain where to find their sizes", () => {
  const key = "t:labels.block_text_sizes_info";
  const more = "t:labels.more_block_text_sizes_info";
  const message = "Text sizes are in this section's blocks. Select a block to change them.";
  const owners = [],
    notes = [];
  const isSize = (s) => s.type === "range" && /(_px|^price_font_size)(_mobile)?$/.test(s.id);
  const after = {
    "sections/footer-bar.liquid": "t:sections.footer_bar.layout_info",
    "sections/footer.liquid": "Columns",
    "sections/slideshow.liquid": "t:general.layout",
    "sections/featured-product.liquid": "Layout",
    "sections/main-product.liquid": "Layout",
  };
  for (const file of Object.keys(sources).filter((f) => /^sections\/.*\.liquid$/.test(f))) {
    const { blocks = [], settings = [] } = schemaOf(file);
    if (blocks.some((b) => b.settings?.some(isSize))) owners.push(file);
    for (const [i, field] of settings.entries()) {
      if (field.content !== key && field.content !== more) continue;
      notes.push(file);
      assert.deepEqual(field, { type: "paragraph", content: settings.some(isSize) ? more : key }, file);
      if (file === "sections/header.liquid") assert.equal(settings[i + 1].id, "logo_position");
      else assert.equal(schemaLabel(settings[i - 1].content), schemaLabel(after[file] || "t:labels.text"), file);
    }
  }
  assert.ok(owners.length >= 12);
  assert.deepEqual(notes, owners);
  assert.equal(schemaLabel(key), message);
  assert.equal(schemaLabel(more), "More text sizes are in this section's blocks. Select a block to change them.");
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

function leaves(obj, prefix = "") {
  return Object.entries(obj).flatMap(([k, v]) =>
    typeof v === "object" ? leaves(v, prefix + k + ".") : [prefix + k]);
}

test("every storefront key has a translation call, including assembled sentences and plural leaves", () => {
  const actual = new Set(leaves(JSON.parse(read("locales/en.default.json"))));
  const used = new Set();
  for (const [, key, count] of templates.matchAll(/['"]([\w.-]+)['"]\s*\|\s*t\b(:\s*count:)?/g)) {
    if (!actual.has(key)) {
      assert.ok(count, "missing count for " + key);
      for (const form of ["one", "other"]) used.add(key + "." + form);
    } else used.add(key);
  }
  for (const [, key] of templates.matchAll(/assign (?:lead_key|label_key) = '([\w.]+)'/g)) used.add(key);
  for (const [, key] of templates.matchAll(/render '(?:product-button-text|default-text|collection-heading|section-buttons?)',[^%]*?\bkey: '([\w.]+)'/g))
    used.add(key);
  for (const [, key] of templates.matchAll(/render 'count-forms', name: '\w+', key: '([\w.]+)'/g))
    for (const form of ["one", "other"]) used.add(key + "." + form);
  const sentences = template("snippets/linked-sentence.liquid");
  const tax = template("snippets/cart-tax-note.liquid");
  const linked = (key, custom = key + "_link_html") => {
    used.add(key + "_html");
    used.add(custom);
  };
  for (const [, key, custom] of templates.matchAll(/render 'linked-sentence', key: '([\w.]+)'(?:, link_key: '([\w.]+)')?/g))
    linked(key, custom);
  assert.match(sentences, /key \| append: '_html'/);
  assert.match(sentences, /key \| append: '_link_html'/);
  const prefix = tax.match(/assign tail_key = '([\w.]+)'/)[1];
  const parts = [...tax.matchAll(/tail_key \| append: '(\w+)'/g)].map((m) => m[1]);
  const last = parts.pop();
  for (const stem of parts.reduce((keys, part) => keys.flatMap((s) => [s, s + part]), [prefix])) {
    used.add(stem + last);
    linked(stem + last);
  }
  assert.deepEqual({ unused: [...actual].filter((k) => !used.has(k)), missing: [...used].filter((k) => !actual.has(k)) },
    { unused: [], missing: [] });
});

test("schema labels have a consumer", () => {
  const used = new Set([...theme.matchAll(/"t:([\w.-]+)"/g)].map((m) => m[1]));
  const actual = new Set(leaves(JSON.parse(read("locales/en.default.schema.json"))));
  assert.deepEqual(used, actual);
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
  // Follow whole settings objects passed to snippets under a local name.
  const reads = templates + "\n" + [...templates.matchAll(/render '([\w-]+)', (\w+): settings(?=,|\s)/g)]
    .map(([, name, param]) => template("snippets/" + name + ".liquid").replaceAll(param + ".", "settings."))
    .join("\n");
  for (const { settings = [] } of groups)
    for (const { id } of settings) {
      if (id && !new RegExp("\\bsettings\\." + id + "\\b").test(reads) && !templates.includes("'" + id + "'"))
        unused.push("theme." + id);
    }
  for (const [name, schema] of Object.entries(schemas)) {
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
  for (const schema of Object.values(schemas)) if (schema.class) declared.add(schema.class);
  for (const cls of ["shopify-section", "additional-checkout-buttons", "shopify-model-viewer-ui", "shopify-payment-button",
    "shopify-payment-button__button", "shopify-payment-button__button--unbranded", "shopify-payment-button__more-options"])
    declared.add(cls);
  // A scheme id supplied by Liquid and the two branches of the availability dot.
  if (templates.includes("color-{{")) declared.add("color-VALUE");
  for (const state of ["available", "unavailable"]) {
    if (template("snippets/pickup-status-dot.liquid").includes("%}" + state + "{%"))
      declared.add("valor-pickup__status-dot--" + state);
  }
  // Layout choices supply the entire class. Sized actions compose it from the slot name.
  for (const [, name] of JSON.stringify(schemas).matchAll(/"value":"(valor-[\w-]+)"/g)) declared.add(name);
  for (const [, name] of templates.matchAll(/(?:first_size|second_size|size_name)(?::| \| default:) '([\w-]+)'/g))
    declared.add("valor-" + name);
  const dynamic = [...templates.matchAll(/\b((?:valor-|qty-style--)[\w-]*){{/g)].map((m) => m[1]).filter((x) => x !== "valor-");
  const used = new Set([...(css + scripts + templates).matchAll(/\.([a-zA-Z_][\w-]*)/g)].map((m) => m[1]));
  for (const [, name] of scripts.matchAll(/["']([\w-]+)["']/g)) used.add(name);
  for (const [, suffix] of scripts.matchAll(/this\.classPrefix \+ "(__[\w-]+)"/g))
    for (const prefix of ["valor-mp", "valor-fp"]) used.add(prefix + suffix);
  for (const file of scoped) {
    for (const [, name] of styles[file].matchAll(/\.([a-zA-Z_][\w-]*)/g)) {
      if (!declared.has(name) && !dynamic.some((prefix) => name.startsWith(prefix)) && !scripts.includes(name))
        unused.add("selector " + name);
    }
    if (!file.endsWith(".liquid")) continue;
    for (const [, double, single] of template(file).matchAll(/\bclass=(?:"([^"]+)"|'([^']+)')/g)) {
      for (const name of (double || single).replace(/\S*--{% if [^%]+%}\w+{% else %}\w+{% endif %}/g, " ").replace(/{[{%][\s\S]*?[%}]}/g, " ").split(/\s+/)) {
        if (/^[a-zA-Z_][\w-]*$/.test(name) && !name.endsWith("-") && !used.has(name)) unused.add("class " + name);
      }
    }
  }
  assert.deepEqual([...unused], []);
});

test("each data attribute in the markup has a storefront reader", () => {
  const script = [
    ...Object.entries(sources).filter(([f]) => f.endsWith(".js")).map(([, src]) => src),
    ...[...templates.matchAll(/<script\b[^>]*>([\s\S]*?)<\/script>/gi)].map((m) => m[1]),
  ].join("\n").replace(/\/\*[\s\S]*?\*\/|^\s*\/\/.*$/gm, "");
  const reads = script.replace(/\.(?:setAttribute|toggleAttribute|removeAttribute)\(["']data-[\w-]+["']/g, "");
  const readers = new Set([...(reads + "\n" + Object.values(styles).join("\n"))
    .matchAll(/\bdata-[\w-]+/g)].map((m) => m[0]));
  const attribute = (name) => "data-" + name.replace(/[A-Z]/g, (c) => "-" + c.toLowerCase());
  // Product information aliases its dataset as i18n. Pickup selects a label
  // with the opener's otherStores or storeInfo value.
  for (const [, field] of script.matchAll(/\b(?:dataset|i18n)\.(\w+)\b(?!\s*=(?!=))/g)) readers.add(attribute(field));
  if (script.includes("this.dataset[opener.dataset.pickupOpen]")) {
    for (const count of [1, 2]) {
      const preview = render("snippets/pickup-preview.liquid", { count, location: { available: true } });
      readers.add(attribute(preview.match(/data-pickup-open="(\w+)"/)[1]));
    }
  }
  for (const [, name] of templates.matchAll(/render 'count-forms', name: '(\w+)'/g)) {
    assert.ok(new RegExp('window\\.ValorCount\\([^,]+, "' + name + '"').test(script), name);
  }
  for (const [, name] of templates.matchAll(/(?:contains|split:|remove:|replace:)\s*['"](data-[\w-]+)/g)) readers.add(name);
  // The Shopify XR integration reads the model title on the launch button.
  readers.add("data-shopify-title");
  // Public theme marker for external scripts and stylesheets.
  readers.add("data-valor-theme");
  assert.match(template("layout/theme.liquid"), /<html\b[^>]*data-valor-theme="valor"/);
  const unused = [];
  for (const file of scoped.filter((f) => f.endsWith(".liquid"))) {
    const markup = template(file).replace(/<(script|style)\b([^>]*)>[\s\S]*?<\/\1>/gi, "<$1$2>");
    for (const [, name] of markup.matchAll(/(?:^|[\s}])(data-[\w-]+)(?=[\s=>{])/gm)) {
      if (!readers.has(name)) unused.push(file + " " + name);
    }
  }
  assert.deepEqual(unused, []);
});

test("header search variables have one scope and the drawer renders its list directly", () => {
  const header = sources["sections/header.liquid"];
  assert.doesNotMatch(header, /--(?:valor-)?search-(?:field|icon)-size/);
  assert.doesNotMatch(header.match(/\.valor-search-modal__input\s*{([^}]*)}/)[1], /min-width/);
  assert.doesNotMatch(template("sections/cart-drawer.liquid"), /<div>\s*{%- render 'cart-items'/);
});

test("each divider's empty color help matches all CSS fallbacks", () => {
  const full = "Leave empty to use the color scheme's text color.";
  const quiet = "Leave empty to use a translucent version of the color scheme's text color.";
  const tokens = new Map();
  function strength(value) {
    if (["var(--color-foreground)", "{{ scheme.settings.text }}", "currentColor"].includes(value)) return full;
    const token = value.match(/^var\((--valor-border-\w+)\)$/);
    if (token) return tokens.get(token[1]);
    assert.match(value, /^(?:color-mix\(in srgb, (?:var\(--color-foreground\)|{{ scheme.settings.text }}) [1-9]\d?%, transparent\)|rgba\(255, 255, 255, 0\.22\))$/);
    return quiet;
  }
  for (const [, token, value] of sources["snippets/css-variables.liquid"].matchAll(/(--valor-border-\w+):\s*([^;]+);/g)) {
    const text = strength(value);
    if (tokens.has(token)) assert.equal(text, tokens.get(token), token);
    tokens.set(token, text);
  }

  const fields = new Map();
  for (const [, name, path] of templates.matchAll(/render 'divider-line', name: '([\w-]+)'[^\n%]*?color: ([.\w]+)/g)) {
    const id = path.split(".").at(-1);
    if (fields.has(name)) assert.equal(fields.get(name), id, name);
    fields.set(name, id);
  }
  const uses = new Map([...fields.keys()].map((name) => [name, new Map()]));
  for (const css of Object.values(styles)) {
    for (const { selector, body } of rules(css)) {
      for (const match of body.matchAll(/var\(\s*--valor-([\w-]+)-color\b/g)) {
        const name = match[1];
        if (!uses.has(name)) continue;
        const tail = body.slice(match.index + match[0].length).trimStart();
        const fallback = tail.match(/^,\s*(currentColor|var\([^)]+\)|rgba\([^)]+\)|color-mix\(.+?\btransparent\))\)/);
        assert.ok(fallback, name + tail);
        const text = strength(fallback[1]);
        assert.ok(text, name);
        const colors = uses.get(name);
        if (!colors.has(text)) colors.set(text, new Set());
        colors.get(text).add(selector);
      }
    }
  }
  // The control describes the product rows. The line inside the disclosures panel is deliberately quieter.
  const mixed = { row: ".valor-disclosures--product .valor-disclosures__list" };
  const expected = new Map();
  for (const [name, colors] of uses) {
    assert.ok(colors.size, name);
    if (mixed[name]) {
      assert.deepEqual(colors.get(quiet), new Set([mixed[name]]));
      colors.delete(quiet);
      assert.ok(colors.has(full));
    }
    assert.equal(colors.size, 1, name);
    expected.set(name, colors.keys().next().value);
  }
  const seen = new Set();
  for (const [owner, settings] of owners()) {
    for (const { id, info, type } of settings) {
      if (type !== "color") continue;
      for (const [name, field] of fields) {
        if (field !== id) continue;
        if (id === "top_line_color" && (name === "complementary-top") !== owner.endsWith(".complementary")) continue;
        if (id === "row_line_color" && (name === "collapsible-row") !== (owner === "collapsible-content")) continue;
        const sentence = expected.get(name);
        if (name === "separator" || name === "header-border") {
          // Dedicated help for the inherited foreground and the transparent header.
          assert.equal(sentence, name === "separator" ? full : quiet);
        } else {
          assert.equal(schemaLabel(info), sentence, owner + "." + id);
        }
        seen.add(name);
      }
    }
  }
  assert.deepEqual(seen, new Set(fields.keys()));
});
