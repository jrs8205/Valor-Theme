const { read, schemaOf, stylesheetOf } = require("./footer-fixture.cjs");
const { products, settings, defaults, markup, render } = require("./section-render.cjs");

const hosts = ["featured-collection", "related-products", "recently-viewed-products", "collection", "search", "main-cart"];
const files = hosts.map((name) => "sections/" + name + ".liquid");
const models = Object.fromEntries(hosts.map((name, i) => [name, defaults(schemaOf(files[i]).settings)]));
const critical = read("assets/critical.css");
const embedded = [...files, "sections/main-product.liquid", "snippets/section-copy.liquid", "snippets/collection-heading.liquid"]
  .map(stylesheetOf);
const assets = ["product-media-gallery", "product-info", "cart-page", "product-card", "featured-collection", "collection", "facets-bar", "search"]
  .map((name) => read("assets/" + name + ".css"));
const sizes = { badge: 11, vendor: 12, title: 15, subtitle: 13, rating: 13, price: 15, compare_price: 14, unit_price: 12, button: 13 };
const controls = (desktop, mobile) => Object.fromEntries(Object.keys(sizes).flatMap((key, i) => [
  ["card_" + key + "_px", desktop + i], ["card_" + key + "_px_mobile", mobile + i],
]));
const rich = {
  show_product_card_rating: true, show_product_card_subtitle: true, show_color_swatches: true, show_quick_add: true,
};

function goods(count = 5, details = true) {
  return structuredClone(products.slice(0, count)).map((product, i) => {
    Object.assign(product, { id: i + 1, object_type: "product", handle: "coat-" + i, title: i ? "Wool coat" : "Hat" });
    if (i === 1) product.available = false;
    if (details) {
      product.metafields = {
        descriptors: { subtitle: { value: "Wool" } },
        reviews: { rating: { value: { rating: 4.5, scale_max: 5 } }, rating_count: { value: 14 } },
      };
      Object.assign(product.variants[0], { unit_price: 1200, unit_price_measurement: { reference_unit: "kg" } });
    }
    return product;
  });
}

function host(name, { items = goods(), theme = {}, local = {}, id = name, extra = {} } = {}) {
  const section = {
    id, blocks: [],
    settings: { ...models[name], collection: "all", show_empty_recommendations: true, empty_recommendations_collection: "all", ...local },
  };
  const collection = { id: 1, products: items, products_count: items.length, all_products_count: items.length, url: "/all", filters: [] };
  const context = {
    settings: { ...settings, ...theme }, collection, collections: { all: collection },
    product: items[0], recommendations: { performed: true, products_count: items.length, products: items },
    search: { performed: true, terms: "Coat", results: items, results_count: items.length, filters: [] },
    cart: { item_count: 0, items: [], cart_level_discount_applications: [], discount_codes: [] },
    routes: { cart_add_url: "/cart/add", product_recommendations_url: "/recommendations", root_url: "/" },
    ...extra,
  };
  return markup(name, section, context);
}

function html(body, theme = {}, reverse = false) {
  const vars = render("snippets/css-variables.liquid", { settings: { ...settings, ...theme } });
  // Only the styles embedded in Liquid can arrive in either order.
  const styles = [critical, ...(reverse ? [...embedded].reverse() : embedded), ...assets];
  return "<!doctype html><html><head>" + vars + "<style>" + styles.join("\n") +
    "</style></head><body>" + body + "</body></html>";
}

module.exports = { hosts, host, sizes, controls, rich, goods, html };
