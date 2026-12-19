// Exact exceptions to a direct or aliased text-size binding.
// Each row identifies the file, enclosing conditions, selector, property and value.
module.exports = [
  // Reset native and action fonts to their owning text before applying the role.
  ["assets/back-to-top.css", "", ".valor-back-to-top", "font", "inherit"],
  ["assets/component-predictive-search.css", "", ".valor-psearch__view-all", "font", "inherit"],
  ["assets/contact-form.css", "", ".valor-form__control", "font", "inherit"],
  ["assets/critical.css", "", "input,textarea,select", "font", "inherit"],
  ["assets/critical.css", "", ".valor-legal-guarantee-trigger", "font", "inherit"],
  ["assets/critical.css", "", ".valor-legal-popover__zoom-button", "font", "inherit"],
  ["assets/critical.css", "", ".valor-legal-popover__fit", "font", "inherit"],
  ["assets/facets-bar.css", "@media (min-width: 750px)", ".valor-facets__sort", "font", "inherit"],
  ["assets/pickup-availability.css", "", ".valor-pickup__button", "font", "inherit"],
  ["assets/product-info.css", "", ".valor-mp__option-select", "font", "inherit"],
  ["assets/product-info.css", "", ".valor-mp__popup-trigger", "font", "inherit"],
  ["assets/product-media-gallery.css", "", ".valor-product-media__xr", "font", "inherit"],
  ["assets/recipient-form.css", "", ".valor-recipient-form__input,.valor-recipient-form__textarea", "font", "inherit"],
  ["assets/search.css", "", ".valor-search__input", "font", "inherit"],
  ["assets/search.css", "", ".valor-search__submit,.valor-search__reset", "font", "inherit"],
  ["sections/footer.liquid", "", ".valor-footer__newsletter-input", "font", "inherit"],
  ["sections/footer.liquid", "@media (max-width: 749px)", ".valor-footer__heading-button", "font", "inherit"],
  ["sections/header.liquid", "", ".valor-search-modal__input", "font", "inherit"],
  ["sections/newsletter.liquid", "", ".valor-newsletter__input", "font", "inherit"],
  ["sections/newsletter.liquid", "", ".valor-newsletter__button", "font", "inherit"],
  ["snippets/cart-discount.liquid", "", ".valor-cart-discount__input", "font", "inherit"],
  ["snippets/cart-discount.liquid", "", ".valor-cart-discount__apply", "font", "inherit"],
  ["snippets/cart-items.liquid", "", ".valor-cart-item__remove", "font", "inherit"],
  ["snippets/cart-items.liquid", "", ".valor-quantity__input", "font", "inherit"],
  ["snippets/cart-note.liquid", "", ".valor-cart-note__input", "font", "inherit"],
  ["snippets/locale-picker.liquid", "", ".valor-localization__select", "font", "inherit"],
  ["snippets/locale-picker.liquid", "", ".valor-localization__filter-input", "font", "inherit"],

  // Field, price or action companion in proportion to its owner.
  ["assets/collection.css", "", ".valor-collection__filter-count", "font-size", "max(0.5rem, calc(12em / 14))"],
  ["assets/collection.css", "", ".valor-facets__price-label", "font-size", "max(0.5rem, calc(12em / 14))"],
  ["assets/contact-form.css", "", ".valor-form__label,.valor-password__form-label", "font-size", "0.875em"],
  ["assets/contact-form.css", "", ".valor-form__field-error", "font-size", "0.8125em"],
  ["assets/contact-form.css", "", ".valor-form__message", "font-size", "var(--message-size, 0.875em)"],
  ["assets/contact-form.css", "", ".valor-password__error", "font-size", "0.875em"],
  ["assets/contact-form.css", "", ".valor-article__comment-moderation", "font-size", "0.875em"],
  ["assets/critical.css", "", ".valor-price-compare-label", "font-size", "0.875em"],
  ["assets/facets-bar.css", "@media (min-width: 750px)", ".valor-facets__price-label", "font-size", "max(0.5rem, calc(12em / 15))"],
  ["assets/facets-bar.css", "@media (min-width: 750px)", ".valor-facets__price-currency", "font-size", "max(0.5rem, calc(14em / 15))"],
  ["assets/product-card.css", "", ".valor-card__quick-add-error", "font-size", "max(0.5rem, calc(12em / 13))"],
  ["assets/product-info.css", "", ".valor-mp__add-error", "font-size", "max(0.5rem, calc(var(--product-add-size) * 14 / 15))"],
  ["assets/recipient-form.css", "", ".valor-recipient-form__hint", "font-size", "max(0.5rem, 0.8em)"],
  ["assets/recipient-form.css", "", ".valor-recipient-form__errors", "font-size", "calc(16em / 15)"],
  ["assets/recipient-form.css", "", ".valor-recipient-form__field-error", "font-size", "max(0.5rem, calc(13em / 15))"],
  ["sections/footer.liquid", "", ".valor-footer__newsletter-message", "font-size", "max(0.5rem, calc(13em / 15))"],
  ["sections/main-product.liquid", "", ".valor-mp__sticky-atc-error", "font-size", "max(0.5rem, calc(var(--sticky-action-size) * 14 / 15))"],
  ["sections/newsletter.liquid", "", ".valor-newsletter__message", "font-size", "max(0.5rem, calc(13em / 15))"],
  ["snippets/cart-summary-sizes.liquid", "", ".valor-cart-item__error,.valor-cart__notice", "font-size", "max(0.5rem, calc(var(--valor-cart-quantity-size-mobile, 0.875rem) * 13 / 14))"],
  ["snippets/cart-summary-sizes.liquid", "@media (min-width: 750px)", ".valor-cart-item__error,.valor-cart__notice", "font-size", "max(0.5rem, calc(var(--valor-cart-quantity-size, 0.875rem) * 13 / 14))"],
  ["snippets/locale-picker.liquid", "", ".valor-localization__currency", "font-size", "calc(13em / 14)"],

  // Follow the sized parent, including nested markup.
  ["assets/collection.css", "", ".valor-facets__price-input", "font-size", "inherit"],
  ["assets/critical.css", "", ".valor-disclosures__text :is(p,ul,ol,li,h1,h2,h3,h4,h5,h6),.valor-disclosures .rte.valor-disclosures__text :is(h1,h2,h3,h4,h5,h6)", "font-size", "inherit"],
  ["assets/product-info.css", "", ".valor-mp__quantity-input", "font-size", "inherit"],
  ["sections/image-with-text.liquid", "", ".valor-iwt__button-wrap .valor-button", "font-size", "inherit"],
  ["snippets/cart-summary-sizes.liquid", "", ".valor-cart-item__error small,.valor-cart__notice small", "font-size", "inherit"],

  // Respect the browser root size.
  ["assets/critical.css", "", "html", "font-size", "100%"],

  // Body baseline and inherited utility text including the focus-only skip link.
  ["assets/critical.css", "", "body", "font-size", "1rem"],

  // Base action fallback. A visible text button takes the size of its role.
  ["assets/critical.css", "", ".valor-button", "font-size", "0.9375rem"],

  // Rich copy baseline before the section or block applies its own size.
  ["assets/critical.css", "", ".rte", "font-size", "1rem"],

  // Prose proportions with native policy defaults when no multiplier is supplied.
  ["assets/critical.css", "", ".rte h1", "font-size", "var(--prose-h1, clamp(1.75rem, 3.5vw, 2.25rem))"],
  ["assets/critical.css", "", ".rte h2", "font-size", "var(--prose-h2, clamp(1.5rem, 3vw, 1.875rem))"],
  ["assets/critical.css", "", ".rte h3", "font-size", "var(--prose-h3, clamp(1.25rem, 2.5vw, 1.5rem))"],
  ["assets/critical.css", "", ".rte h4", "font-size", "var(--prose-h4, 1.125rem)"],
  ["assets/critical.css", "", ".rte h5", "font-size", "var(--prose-h5, 1rem)"],
  ["assets/critical.css", "", ".rte h6", "font-size", "var(--prose-h6, 0.9375rem)"],

  // Copy follows the parent size.
  ["assets/critical.css", "", ".rte code", "font-size", "0.9em"],
  ["assets/product-card.css", "", ".valor-card__quick-add-button", "font-size", "1em"],

  // Panel baseline. Summary, item headings and content each have their own sizes.
  ["assets/critical.css", "", ".valor-disclosures__panel", "font-size", "0.875rem"],

  // Official notice, zoom controls and GARAN artwork. The product link has its own pair.
  ["assets/critical.css", "", ".valor-legal-popover__title", "font-size", "1rem"],
  ["assets/critical.css", "", ".valor-legal-popover__body", "font-size", "0.875rem"],
  ["assets/critical.css", "", ".valor-legal-popover__hint", "font-size", "0.8125rem"],
  ["assets/critical.css", "", ".valor-legal-popover__zoom-button", "font-size", "1.375rem"],
  ["assets/critical.css", "", ".valor-legal-popover__text :is(h3,p,ul,ol)", "font-size", "inherit"],
  ["assets/critical.css", "", ".valor-mp__legal-guarantee", "font-size", "0.875rem"],
  ["assets/critical.css", "", ".valor-mp__garan-text", "font-size", "0.8125rem"],

  // Editor-only guidance for missing content.
  ["assets/lookbook.css", "", ".valor-lookbook__card-note", "font-size", "0.8125rem"],
  ["assets/product-info.css", "", ".valor-mp__collapsible-empty-heading,.valor-mp__popup-empty-heading", "font-size", "0.9375rem"],
  ["assets/product-info.css", "", ".valor-mp__collapsible-empty-text,.valor-mp__popup-empty-text", "font-size", "0.8125rem"],
  ["assets/product-info.css", "", ".valor-mp__complementary-editor", "font-size", "0.8125rem"],
  ["sections/recently-viewed-products.liquid", "", ".valor-recently-viewed-products__editor-info p", "font-size", "0.9375rem"],
  ["sections/related-products.liquid", "", ".valor-related-products__editor-info p", "font-size", "0.9375rem"],

  // Bound badge capped by image width.
  ["assets/product-card.css", "", ".valor-card__badge", "font-size", "min(var(--valor-card-badge-size, 0.6875rem), 20cqi)"],
  ["assets/product-card.css", "@media not all and (min-width: 750px)", ".valor-card__badge", "font-size", "min(var(--valor-card-badge-size-mobile, 0.6875rem), 20cqi)"],

  // Symbols and stars scale with adjacent text within the available space.
  ["assets/product-card.css", "", ".valor-card__rating-stars", "font-size", "min(1em, 18cqi)"],
  ["assets/product-info.css", "", ".valor-mp__quantity-btn", "font-size", "1.2em"],
  ["assets/product-info.css", "", ".valor-mp__rating-stars", "font-size", "min(calc(16em / 13), 16cqi)"],
  ["snippets/cart-discount.liquid", "", ".valor-cart-discount__remove", "font-size", "clamp(1rem, calc(16em / 14), 2rem)"],
  ["snippets/cart-items.liquid", "", ".valor-cart-item__discount-icon", "font-size", "var(--row-sign, 1em)"],
  ["snippets/cart-items.liquid", "", ".valor-quantity__button", "font-size", "calc(16em / 14)"],
  ["snippets/cart-summary-sizes.liquid", "", ".valor-cart-discount__icon", "font-size", "min(calc(12em / 14), 1.5rem)"],

  // Platform checkout controls.
  ["assets/product-info.css", "", ":is(.valor-mp__form,.valor-fp__form) .shopify-payment-button__button", "font-size", "0.9375rem !important"],
  ["assets/product-info.css", "", ":is(.valor-mp__form,.valor-fp__form) .shopify-payment-button__more-options", "font-size", "0.8125rem"],

  // Count inside the fixed cart icon.
  ["sections/header.liquid", "", ".valor-cart-count", "font-size", "0.6875rem"],

  // Paper values are independent of screen settings.
  ["templates/gift_card.liquid", "@media print", "body", "font-size", "14px"],
  ["templates/gift_card.liquid", "@media print", ".valor-gift-card__balance", "font-size", "32px"],
  ["templates/gift_card.liquid", "@media print", ".valor-gift-card__code", "font-size", "20px"],
];
