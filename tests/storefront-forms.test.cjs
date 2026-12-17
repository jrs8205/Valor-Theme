const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

// Shopify's own forms in the theme, read from the source: the contact form,
// the product form's buy buttons and the pickup availability section. What a
// script reads from them, and what Shopify needs to process them, must stay
// in place. Submitting them is checked on a store.
const root = path.resolve(__dirname, "..");
const read = (...p) => fs.readFileSync(path.join(root, ...p), "utf8");
const markupOf = (source) => source.replace(/{%-?\s*schema\s*-?%}[\s\S]*?{%-?\s*endschema\s*-?%}/, "");

// --- Contact form -----------------------------------------------------------

const contact = markupOf(read("sections", "contact-form.liquid"));
const field = read("snippets", "contact-field.liquid");

test("contact form: every id carries the section's id, so two forms on a page do not clash", () => {
  assert.match(contact, /assign form_id = 'ContactForm-' \| append: section\.id/);
  assert.match(contact, /{%- form 'contact', id: form_id, class: 'valor-contact-form__form' -%}/);
  assert.doesNotMatch(contact, /id="ContactForm/, "no fixed id in the section");
  assert.match(field, /assign control_id = form_id \| append: '-' \| append: field/);
  assert.match(contact, /<a href="#{{ form_id }}-{{ field }}">/, "the error summary links to the field");
});

test("contact form: name, email, phone and message, each through the field snippet", () => {
  const calls = contact.match(/{%- render 'contact-field',[\s\S]*?-%}/g) || [];
  const fields = calls.map((call) => call.match(/field: '(\w+)'/)[1]);
  assert.deepEqual(fields, ["name", "email", "phone", "body"]);
  for (const call of calls) {
    assert.match(call, /form: form,\s+form_id: form_id,/, "each field gets the form and its id");
  }
  const email = calls[1];
  assert.match(email, /type: 'email'/);
  assert.match(email, /name: 'contact\[email\]'/, "the one name Shopify requires");
  assert.match(email, /required: true/);
  assert.match(calls[2], /type: 'tel'/);
  assert.match(calls[3], /type: 'textarea'/);
  assert.match(calls[3], /value: form\.body/);
});

test("contact form field: the label names its control, and an error is tied to the control", () => {
  assert.match(field, /<label class="valor-contact-form__label" for="{{ control_id }}">/);
  assert.equal((field.match(/id="{{ control_id }}"/g) || []).length, 2, "the input and the textarea");
  assert.match(field, /if form\.errors contains field\s+assign has_error = true/);
  assert.equal(
    (field.match(/aria-invalid="true" aria-describedby="{{ error_id }}"/g) || []).length,
    2,
    "both controls point at the error",
  );
  assert.match(field, /<small class="valor-contact-form__field-error" id="{{ error_id }}">/);
  assert.match(field, /form\.errors\.translated_fields\[field\] \| capitalize }}\s+{{ form\.errors\.messages\[field\]/);
  assert.match(field, /value="{{ value \| escape }}"/, "what the shopper typed is escaped");
  assert.match(field, />{{ value \| escape }}<\/textarea>/);
});

test("contact form: a sent form and a failed one each say so to assistive technology", () => {
  assert.match(
    contact,
    /if form\.posted_successfully\?[\s\S]*?role="status"[\s\S]*?templates\.contact\.form\.post_success/,
  );
  assert.match(contact, /elsif form\.errors[\s\S]*?role="alert"[\s\S]*?templates\.contact\.form\.error_heading/);
  assert.match(contact, /<button type="submit" class="valor-button valor-button--primary">/);
});

// --- Buy buttons --------------------------------------------------------------

const buy = read("snippets", "product-buy-buttons.liquid") + read("snippets", "product-submit.liquid");

test("buy buttons: Shopify's product form with the hooks the product script reads", () => {
  assert.match(buy, /{%- form 'product', product, id: form_id, class: 'valor-mp__form', novalidate: 'novalidate' -%}/);
  assert.match(buy, /<input\s+type="hidden"\s+name="id"\s+value="{{ variant\.id }}"\s+data-variant-id-input\s*>/);
  const add = buy.match(/<button\s+type="submit"\s+name="add"[\s\S]*?>/)[0];
  assert.match(add, /data-add-button/);
  assert.match(add, /{% unless variant\.available %}\s+disabled\s+data-sold-out\s+{% endunless %}/);
  assert.match(buy, /<span data-add-button-text>/);
  assert.match(buy, /<div class="valor-mp__add-error" data-cart-error role="alert" hidden><\/div>/);
});

test("buy buttons: accelerated checkout follows its setting, and is off for a gift card with a recipient form", () => {
  assert.match(buy, /assign show_dynamic_checkout = block\.settings\.show_dynamic_checkout/);
  assert.match(buy, /if gift_card_recipient_enabled\s+assign show_dynamic_checkout = false/);
  assert.match(buy, /{%- if show_dynamic_checkout -%}\s+{{ form \| payment_button }}\s+{%- endif -%}/);
  const schema = JSON.parse(
    read("sections", "main-product.liquid").match(/{%\s*schema\s*%}([\s\S]*?){%\s*endschema\s*%}/)[1],
  );
  const setting = schema.blocks
    .find((block) => block.type === "buy_buttons")
    .settings.find((candidate) => candidate.id === "show_dynamic_checkout");
  assert.equal(setting.default, true, "accelerated checkout is on by default");
});

// --- Pickup availability -------------------------------------------------------

const pickup = markupOf(read("sections", "pickup-availability.liquid"));
const preview = markupOf(read("snippets", "pickup-preview.liquid"));
const pickupHost = read("snippets", "product-pickup-availability.liquid");

test("pickup availability: only locations that offer pickup, the nearest stocked one first", () => {
  assert.match(
    pickup,
    /assign pickup_locations = product_variant\.store_availabilities \| where: 'pick_up_enabled', true/,
  );
  assert.match(pickup, /assign stocked_locations = pickup_locations \| where: 'available', true/);
  assert.match(pickup, /assign featured_location = stocked_locations\.first \| default: pickup_locations\.first/);
  assert.match(pickup, /{%- if pickup_locations\.size > 0 -%}/, "nothing renders without a pickup location");
});

test("pickup availability: the three states of the preview", () => {
  assert.match(pickup, /render 'pickup-preview', location: featured_location, count: pickup_locations\.size/);
  assert.match(preview, /if available -%}\s+{{ 'pickup_availability\.available_at_html' \| t:/);
  assert.match(preview, /else -%}\s+{{ 'pickup_availability\.unavailable_at_html' \| t:/);
  assert.match(preview, /assign other_label = 'pickup_availability\.check_other_stores' \| t/);
  assert.match(preview, /assign info_label = 'pickup_availability\.view_store_info' \| t/);
  assert.match(preview, /if count > 1 -%}{{ other_label }}{%- else -%}{{ info_label }}/);
});

test("pickup availability: the parts the script looks for", () => {
  assert.match(preview, /data-pickup-preview/);
  assert.match(preview, /aria-haspopup="dialog"\s+data-pickup-open="{% if count > 1 %}otherStores{% else %}storeInfo{% endif %}"/);
  assert.match(
    pickup,
    /<dialog class="valor-pickup-drawer" data-pickup-dialog scroll-lock aria-labelledby="ValorPickupTitle">/,
  );
  assert.match(pickup, /id="ValorPickupTitle" class="valor-pickup-drawer__title" data-pickup-title/);
  assert.match(pickup, /aria-label="{{ 'accessibility\.close' \| t }}"\s+data-pickup-close/);
  assert.match(pickup, /place_address \| format_address/);
  // The host's failure message uses the same preview hook and a refresh button.
  assert.match(pickupHost, /<template>\s*{%- render 'pickup-preview', failure: true, block: block -%}/);
  assert.match(preview, /data-pickup-refresh/);
  assert.match(pickupHost, /data-root-url="{{ routes\.root_url }}"/);
});
