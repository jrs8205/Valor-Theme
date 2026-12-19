const { stylesheetOf } = require("./footer-fixture.cjs");
const { host, goods, html } = require("./card-fixture.cjs");
const { pagination } = require("./section-render.cjs");

const stock = "filter.v.availability";
const price = "filter.v.price";
const sale = "sort_by=price-ascending";
const context = "q=valor&type=product%2Cpage%2Carticle&options%5Bprefix%5D=last";
const active = stock + "=1&" + price + ".gte=0&" + price + ".lte=50.5";
const paths = { collection: "/collections/all", search: "/search" };
const queries = (name, query) => [name === "search" && context, query].filter(Boolean).join("&");
const theme = { enable_predictive_search: true };

// Model the two measured filters, with synthetic options only for the unmeasured presentations.
function section(name, query, {
  local, translations = {}, hits, count, reverse, extra, formatted, many, browse, market = "", suggestions, fallback, noFilters, pageLinks, id = "results",
} = {}) {
  const path = market + paths[name];
  const params = new URLSearchParams(query);
  params.delete("section_id");
  const url = (fn) => {
    const next = new URLSearchParams(params);
    fn(next);
    next.sort();
    return path + (next.size ? "?" + next : "");
  };
  const total = browse ? 0 : count ?? hits?.length ?? (params.has(stock) ? 9 : 12);
  function list(key, label, entries, type = "list", presentation = "text") {
    const values = entries.map(([value, title, n, swatch = null]) => ({
      param_name: key, value, label: title, count: total ? n : 0, active: params.getAll(key).includes(value), swatch,
      url_to_add: url((p) => p.append(key, value)), url_to_remove: url((p) => p.delete(key, value)),
    }));
    if (reverse) values.reverse();
    return { type, label, param_name: key, presentation, values, active_values: values.filter((v) => v.active),
      url_to_remove: url((p) => p.delete(key)) };
  }
  const bound = (key) => ({ param_name: key, value: params.has(key) ? Math.round(Number(params.get(key)) * 100) : null,
    url_to_remove: null });
  const filters = [
    list(stock, "Availability", [["1", "In stock", 9], ["0", "Out of stock", 3]]),
    { type: "price_range", param_name: price, label: formatted ? "Price & tax" : "Price", range_max: 14000, active_values: null, presentation: null,
      min_value: bound(price + ".gte"), max_value: bound(price + ".lte"),
      url_to_remove: url((p) => { p.delete(price + ".gte"); p.delete(price + ".lte"); }) },
  ];
  if (extra) {
    filters.push(list("filter.v.sale", "Sale", [["1", "Sale only", 0]], "boolean"),
      list("filter.v.color", "Tom & Jo's", [
        ["red", "Red", 1, { color: { rgb: "1 2 3" } }], ["two", "Split", 0, { image: { src: "/unused" } }],
        ["green", "Green", 2, { color: { rgb: "0 128 0" } }], ["blue", "Blue", 1, { image: { src: "/blue" } }],
        ["word", "Tom & Jo's", 1],
      ], "list", "swatch"));
  }
  for (let i = 0; i < (many || 0); i++) filters.push(list("filter.v." + i, "Winter accessories " + i, [["y", "Yes", 2]]));
  if (reverse) filters.reverse();
  const search = name === "search";
  const items = hits ?? (total ? goods(1, false) : []);
  const first = search ? "relevance" : "title-ascending";
  const drop = {
    filters: browse || noFilters ? [] : filters, sort_by: params.get("sort_by") || (search ? first : ""), default_sort_by: first,
    sort_options: [{ value: first, name: search ? "Relevance" : "Alphabetically, A-Z" },
      { value: "price-ascending", name: "Price, low to high" }, { value: "price-descending", name: "Price, high to low" }],
  };
  const current = Number(params.get("page") || 1);
  const paginate = pageLinks ? pagination(current, [1, 2, 3], { pages: 3, url: (n) => url((p) => p.set("page", n)) }) : null;
  const data = search ?
    { ...drop, terms: browse ? null : params.get("q"), url: null, types: browse ? ["product"] : ["article", "page", "product"],
      performed: !browse, results: items, results_count: total } :
    { ...drop, title: "Winter", handle: "all", id: 1, url: paths.collection, products: items, products_count: total, all_products_count: 12 };
  return host(name, { id, local, items, theme: extra ? { ...theme, swatch_custom_colors: "Red: #fa0000\nSplit: black, white" } : theme,
    extra: { translations, [name]: data, paginate, current_page: current, request: { path, page_type: name },
      collections: { all: { products: fallback ?? (suggestions || browse ? goods(1) : []) } },
      shop: { money_format: formatted ? '<span class="money">${{amount}}</span>' : "${{amount}}" },
      routes: { search_url: market + paths.search }, cart: { currency: { symbol: "$" } } } });
}

function documentHtml(content) {
  return html('<button id="outside">Outside</button>' + content, theme)
    .replace("<head>", '<head><meta charset="utf-8">')
    .replace("</head>", "<style>" + stylesheetOf("snippets/pagination.liquid") + stylesheetOf("snippets/editorial-copy.liquid") + "</style></head>");
}

const filterRoles = {
  results_count: [14, "[class$=\"__count\"]", 14],
  filter_button: [null, "[data-facets-open]", 14],
  filter_heading: [14, ".valor-facets-bar__label, .valor-facets__heading", 16],
  sort_label: [14, ".valor-facets__sort-label", 13],
  sort_value: [14, "[data-collection-sort]", 14],
  filter_group: [14, "summary", 15],
  filter_value: [15, ".valor-facets__value-label", 14],
  filter_value_count: [13, ".valor-facets__value-count", 13],
  filter_price: [15, "[inputmode]", 14],
  selected_filter: [13, ".valor-facets__pill", 13],
  filter_clear: [13, ".valor-facets__clear", 13],
};

module.exports = { filterRoles, stock, price, sale, context, active, paths, queries, section, documentHtml };
