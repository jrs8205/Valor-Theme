// The cart sections own independent values even where their defaults match.
const roles = {
  item_title: [16, ".valor-cart-item__title", 15],
  vendor: [11, ".valor-cart-item__vendor"],
  item_details: [13, ".valor-cart-item__meta-item"],
  selling_plan: [13, ".valor-cart-item__selling-plan"],
  line_price: [16, ".valor-cart-item__price", 15],
  compare_price: [13, ".valor-cart-item__compare-price s"],
  unit_price: [12, "[data-unit-price]"],
  line_discount: [13, ".valor-cart-item__discount-amount", 12],
  quantity: [14, "input[type=number]"],
  remove: [13, "[data-line-remove]"],
  disclosure_summary: [13, ".valor-disclosures__summary-label"],
  disclosure_title: [13, ".valor-disclosures__item-title"],
  disclosure_text: [13, ".valor-disclosures__text p"],
};

function rowRoles(name) {
  const drawer = name === "cart-drawer";
  return Object.fromEntries(Object.entries(roles)
    .filter(([role]) => !drawer || role !== "vendor")
    .map(([role, [size, selector, narrow = size]]) => [role, [drawer ? narrow : size, selector]]));
}

module.exports = { rowRoles };
