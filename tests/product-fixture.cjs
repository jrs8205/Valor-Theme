const { read, schemaOf, stylesheetOf } = require("./footer-fixture.cjs");
const { defaults, markup, render, settings } = require("./section-render.cjs");
const { goods } = require("./card-fixture.cjs");

const main = "main-product";
const featured = "featured-product";
const names = [main, featured];
const schemas = Object.fromEntries(names.map((s) => [s, schemaOf("sections/" + s + ".liquid")]));
const template = JSON.parse(read("templates/product.json").replace(/^\s*\/\*[\s\S]*?\*\//, "")).sections.main;
const preset = schemas[featured].presets[0];
const theme = { compare_at_price_label: "Regular price" };
const longTitle = "Merino wool coat with detachable lining and a long wool scarf";
const all = {
  [main]: "vendor text title price payment_terms sku inventory variant_picker quantity_selector buy_buttons pickup_availability complementary description share rating collapsible_tab popup custom_liquid disclosures product_safety legal_guarantee",
  [featured]: "title vendor sku price payment_terms variant_picker quantity buy_buttons pickup_availability text inventory rating share collapsible_tab popup description custom_liquid custom_text",
};

function sample(index = 0, title = "Wool coat") {
  const product = goods(1)[0];
  const sizes = ["S", "M", "L"];
  product.title = title;
  product.has_only_default_variant = false;
  product.description = "<p>Fine wool with a soft lining.</p>";
  product.media = [product.featured_media];
  product.options_with_values = [{ name: "Size", position: 1, values: sizes, selected_value: sizes[index] }];
  product.variants = product.variants.map((v, i) => ({
    ...v, id: 101 + i, price: 2900 + i * 1000, compare_at_price: i === 1 ? 0 : i === 2 ? 7900 : 4900,
    sku: ["Coat-S", "", "Coat-L"][i], options: [sizes[i]], inventory_management: i === 1 ? null : "shopify",
    inventory_policy: "deny", inventory_quantity: i === 2 ? 0 : 4, available: i !== 2,
    quantity_rule: { min: 1, increment: 1 }, store_availabilities: [],
  }));
  product.selected_or_first_available_variant = product.variants[index];
  product.metafields.shopify = { disclosure: { value: [
    { title: { value: "Wool care" }, display_preferences: { value: { surfaces: ["product_page"] } } },
  ] } };
  return product;
}

function section(name, { id = name, product = sample(), types, initial = false, local = {}, fields = {}, extra = {}, attributes, editor } = {}) {
  const schema = schemas[name];
  const instance = name === main ? template : preset;
  const values = (fields, saved) => name === main
    ? defaults(fields, saved, { editor })
    : defaults(fields, {}, { editor, preset: saved });
  const defaultsOnly = instance.block_order?.map((key) => instance.blocks[key]) ?? instance.blocks;
  const source = initial ? defaultsOnly : (types || all[name].split(" ")).map((type) => ({ type }));
  const blocks = source.map(({ type, settings }, i) => {
    const def = schema.blocks.find((b) => b.type === type);
    const fill = initial ? {} : { content: "<p>Check the fit.</p>", custom_liquid: "Made in Finland" };
    return {
      type, id: "b" + i, shopify_attributes: attributes ? attributes(id, { type, id: "b" + i }) : 'data-test="' + type + '"',
      settings: { ...values(def.settings, settings), ...fill, ...fields[type], ...fields["b" + i] },
    };
  });
  const options = { ...values(schema.settings, initial ? instance.settings : undefined), ...local };
  if (name === featured) options.product = product;
  return markup(name, { id, settings: options, blocks }, {
    settings: { ...settings, ...theme }, product, product_form: {}, form: null, request: { design_mode: false },
    recommendations: { performed: true, products_count: 2, products: goods(2) },
    routes: { root_url: "/", product_recommendations_url: "/recommendations" }, cart: { taxes_included: true, items: [] },
    ...extra,
  });
}

const embedded = ["sections/main-product.liquid", "sections/featured-product.liquid", "snippets/action-label.liquid", "snippets/section-prose.liquid"].map(stylesheetOf);
const assets = ["product-media-gallery", "product-info", "product-card", "pickup-availability"].map((name) => read("assets/" + name + ".css"));
function pageHtml(body, reverse = false) {
  const vars = render("snippets/css-variables.liquid", { settings: { ...settings, ...theme } });
  const styles = [read("assets/critical.css"), ...(reverse ? [...embedded].reverse() : embedded), ...assets];
  return "<!doctype html><html><head>" + vars + "<style>" + styles.join("\n") +
    "</style></head><body>" + body + "</body></html>";
}

module.exports = { main, featured, names, schemas, all, longTitle, sample, section, pageHtml };
