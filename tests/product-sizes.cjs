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

const optionRoles = [
  ["variant_picker", "option_name", ".valor-mp__option-label", 13],
  ["variant_picker", "selected_value", ".valor-mp__option-selected", 13],
  ["variant_picker", "option_button", ".valor-mp__option-pill", 14],
  ["variant_picker", "option_menu", ".valor-mp__option-select", 15],
  ["quantity", "quantity_label", ".valor-mp__quantity-label", 14],
  ["quantity", "quantity", ".valor-mp__quantity-input", 15],
  ["quantity", "in_cart", ".valor-mp__quantity-in-cart", 14],
  ["popup", "link", ".valor-mp__popup-trigger", 14],
  ["popup", "heading", ".valor-mp__popup-dialog-heading", 18],
  ["popup", "content", ".valor-mp__popup-dialog-content", 15],
];

module.exports = { roles, optionRoles, key };
