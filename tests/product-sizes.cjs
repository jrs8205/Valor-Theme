// The IDs are independent of CSS names. The first six defaults differ by section.
const roles = [
  ["vendor", "vendor", "[data-test=vendor]", 13, 12],
  ["price", "price_font_size", ".valor-mp__price-current", 24, 18],
  ["price", "compare_price", ".valor-mp__price-compare", 18, 14],
  ["price", "compare_label", ".valor-mp__compare-label", 14, 16],
  ["price", "sale_badge", ".valor-mp__price-badge", 12, 11],
  ["custom_liquid", "custom_liquid", "[data-test=custom_liquid]", 16, 15],
  ["price", "tax", ".valor-mp__tax", 13],
  ["price", "unit_price", ".valor-mp__unit-price", 13],
  ["title", "title", "[data-test=title]", 32, 32, 25],
  ["text", "text", "[data-test=text]", 15],
  ["sku", "sku", "[data-test=sku]", 13],
  ["inventory", "inventory", ".valor-mp__inventory", 14],
  ["payment_terms", "payment_terms", "[data-test=payment_terms]", 14],
  ["rating", "rating", ".valor-mp__rating-text", 13],
  ["share", "share", "[data-share-button]", 14],
  ["share", "share_message", "[data-share-message]", 13],
  ["custom_text", "text", "[data-test=custom_text] p", 14],
];
const key = (role) => role === "price_font_size" ? role : role + "_px";

module.exports = { roles, key };
