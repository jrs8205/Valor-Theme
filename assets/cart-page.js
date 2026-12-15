/* Valor Cart Page
 *
 * Native Shopify Cart API:
 *   POST /cart/change.js  — change quantity by line (or remove with quantity=0)
 *   POST /cart/update.js  — apply/remove discount code, update cart note
 *   GET  /?section_id=main-cart  — re-render the cart page section (fallback)
 *
 * All cart mutations use Shopify's bundled section rendering. The request
 * includes a sections=<section-id> parameter so the response carries the
 * freshly rendered cart-page HTML in a single round trip. Renders are
 * atomic; the items list, summary totals, and applied discounts never
 * disagree with the server's view of the cart.
 *
 * Cart-state broadcast: every mutation ends with one canonical
 * dispatch of the valor:cart:updated event whose detail is the full
 * cart object. This is the same event the cart drawer dispatches, so
 * any listener (header bubble fallback, in-cart product label, etc.)
 * stays in sync regardless of which surface initiated the change.
 *
 * Discount apply/remove uses cart/update.js with a JSON body, not a
 * query string. Shopify's discount parameter replaces the full code
 * list every time, so apply sends existing codes plus the new one,
 * and remove sends all remaining codes except the one being removed.
 * The comma-separated list is built in handleDiscountSubmit() and
 * handleDiscountRemove() further down in this file.
 *
 * Cart note updates fire on the textarea's change event, which
 * triggers on blur after a value change. No debounce: the user has
 * already moved focus away, and one POST per actual edit is fine.
 *
 * Active discount codes are rendered exclusively by Liquid in
 * main-cart.liquid, both on initial page load and on AJAX-driven
 * bundled section renders. The Liquid loop unions three sources:
 * cart.cart_level_discount_applications, cart.items[].line_level_
 * discount_allocations (both filtered to type == 'discount_code'),
 * and cart.discount_codes (which catches free-shipping codes that
 * don't show up in either of the first two). When a shipping code
 * is present, an "applied at checkout" notice renders below the
 * list, since shipping codes don't affect the cart subtotal —
 * their effect is computed at checkout once an address is known.
 * getApplicableDiscountCodes() in this file mirrors the same union
 * for AJAX cart objects (used by _cartHasCode() to detect invalid
 * codes after apply). Apply and remove operations send the full
 * comma-separated list of codes (existing ± the change) to
 * cart/update.js, because Shopify's discount parameter replaces
 * the entire set every time.
 *
 * All cart endpoints are constructed with Shopify.routes.root via
 * cartUrl() so the theme works correctly across multilingual /
 * multi-market setups.
 *
 * Shopify standard storefront events (see storefront-events.js): quantity
 * changes and removals dispatch shopify:cart:lines-update (context
 * "cart"), note edits shopify:cart:note-update and discount apply/remove
 * shopify:cart:discount-update, all from <valor-cart-page>. The cart page
 * view event (shopify:cart:view, context "page") is dispatched from Liquid
 * by a <valor-view-event> rendered just before this element.
 *
 * Freshness (shared with cart-drawer.js): renders of this section are
 * tagged with the cart generation they belong to and never move the page
 * back to an older one; the header bubble and valor:cart:updated go
 * through cart-drawer.js's generation-guarded helpers. This element
 * recognises its own notifications by event.valorSource instead of a
 * "skip the next event" flag, so no state can leak into a later event.
 */

(function () {
  if (window.ValorCartPage && window.ValorCartPage._initialized) return;

  var CART_ICON_BUBBLE_SELECTOR = ".valor-header__cart";
  var CART_COUNT_SELECTOR = ".valor-cart-count";
  var CART_DRAWER_SECTION_ID = "cart-drawer";

  function routeRoot() {
    return (window.Shopify && window.Shopify.routes && window.Shopify.routes.root) || "/";
  }
  function cartUrl(path) {
    var root = routeRoot();
    if (root.charAt(root.length - 1) !== "/") root += "/";
    return root + path.replace(/^\//, "");
  }

  /* Standard-events helper (assets/storefront-events.js); null only if that
     script failed to load. */
  function events() {
    return window.ValorEvents || null;
  }

  /* Record that a cart mutation completed (new cart generation), so shared
     /cart.js reads never hand out a snapshot from before it. */
  function cartMutated() {
    var ev = events();
    if (ev && typeof ev.cartMutated === "function") return ev.cartMutated();
    return 0;
  }

  function cartGeneration() {
    var ev = events();
    return ev && typeof ev.cartGeneration === "function" ? ev.cartGeneration() : 0;
  }

  /* cart-drawer.js (always loaded by the layout) owns the serial cart
     request queue, the generation-guarded bubble and the single
     valor:cart:updated publisher. These wrappers fall back to local,
     unqueued versions if it isn't available. */
  function sharedCartApi() {
    return window.ValorCartDrawer || null;
  }

  // An error response is not a cart. Preserve its event classification while
  // sending the UI through its error/recovery path instead of publishing it.
  function settleCartResponse(operation, response) {
    if (operation) operation.settle(response.status, response.body);
    if (!response.ok) {
      var body = response.body;
      var error = new Error(
        (body && (body.description || body.message)) || "Cart request failed (" + response.status + ")",
      );
      error.cartResponseHandled = true;
      throw error;
    }
    return response.body;
  }

  // Match the drawer's pending intent handling when its script is unavailable.
  var pendingDiscountChanges = 0;
  var intendedDiscountCodes = [];
  function beginDiscountChange(existing, code, remove) {
    var api = sharedCartApi();
    if (api && typeof api.beginDiscountChange === "function") return api.beginDiscountChange(existing, code, remove);
    if (!pendingDiscountChanges) intendedDiscountCodes = existing.slice();
    var needle = String(code).toLowerCase();
    var seen = Object.create(null);
    intendedDiscountCodes = intendedDiscountCodes.filter(function (value) {
      var key = String(value).toLowerCase();
      if (key === needle || seen[key]) return false;
      seen[key] = true;
      return true;
    });
    if (!remove) intendedDiscountCodes.push(code);
    pendingDiscountChanges += 1;
    var finished = false;
    return {
      codes: intendedDiscountCodes.slice(),
      finish: function () {
        if (finished) return;
        finished = true;
        pendingDiscountChanges -= 1;
        if (!pendingDiscountChanges) intendedDiscountCodes = [];
      },
    };
  }

  /* JSON cart request through the shared serial queue; resolves with
     { ok, status, body, generation } (see cart-drawer.js cartRequest). */
  function cartRequest(url, init, options) {
    var api = sharedCartApi();
    if (api && typeof api.cartRequest === "function") return api.cartRequest(url, init, options);
    var mutation = !!(options && options.mutation);
    var startGeneration = cartGeneration();
    return fetch(url, init).then(function (r) {
      return r.json().then(function (body) {
        var ev = events();
        var declined = ev && ev.isDeclineStatus ? ev.isDeclineStatus(r.status) : false;
        var changed = mutation && (r.ok || declined);
        return { ok: r.ok, status: r.status, body: body, generation: changed ? cartMutated() : startGeneration };
      });
    });
  }

  /* The line a cart row shows, and the request that sets its quantity with
     the key settled when the request's turn comes: an earlier change may
     have re-keyed or removed the line (cart-drawer.js lineTarget,
     changeLineRequest). Without the drawer's queue the row's key is current
     when sent. */
  function lineTarget(row) {
    var api = sharedCartApi();
    if (api && typeof api.lineTarget === "function") return api.lineTarget(row);
    var key = row && row.getAttribute("data-key");
    return key ? { key: key } : null;
  }

  function changeLineRequest(target, quantity, sections) {
    var api = sharedCartApi();
    if (api && typeof api.changeLineRequest === "function") return api.changeLineRequest(target, quantity, sections);
    return cartRequest(
      cartUrl("cart/change.js"),
      {
        method: "POST",
        headers: { "Content-Type": "application/json", Accept: "application/json" },
        body: JSON.stringify({
          id: target.key,
          quantity: quantity,
          sections: sections,
          sections_url: window.location.pathname,
        }),
      },
      { mutation: true },
    );
  }

  /* Section request through the shared serial queue; resolves with
     { ok, status, html, generation }. */
  function cartSectionRequest(url, onStart) {
    var api = sharedCartApi();
    if (api && typeof api.cartSectionRequest === "function") return api.cartSectionRequest(url, onStart);
    var startGeneration = cartGeneration();
    if (typeof onStart === "function") onStart(startGeneration);
    return fetch(url).then(function (r) {
      return r.text().then(function (html) {
        return { ok: r.ok, status: r.status, html: html, generation: startGeneration };
      });
    });
  }

  /* Update the header cart icon bubble manually. The cart-icon-bubble
     isn't its own Shopify section in Valor, so we mutate the DOM
     directly instead of pulling a section render. Mirrors the same
     logic the drawer uses, intentionally — both surfaces should
     update the bubble identically.

     Updates two elements:
       - .valor-cart-count: visible bubble (created/removed as count changes)
       - [data-cart-count-text]: screen-reader text, always present, count
         interpolated into a data-template string. */
  function updateCartIconBubble(cart, generation) {
    var api = sharedCartApi();
    if (api && typeof api.updateCartBubble === "function") {
      api.updateCartBubble(cart, generation);
      return;
    }
    var cartLink = document.querySelector(CART_ICON_BUBBLE_SELECTOR);
    if (!cartLink) return;
    var bubble = cartLink.querySelector(CART_COUNT_SELECTOR);
    var hiddenText = cartLink.querySelector("[data-cart-count-text]");
    var count = cart.item_count;

    if (count > 0) {
      if (!bubble) {
        bubble = document.createElement("span");
        bubble.className = "valor-cart-count";
        bubble.setAttribute("aria-hidden", "true");
        if (hiddenText) {
          cartLink.insertBefore(bubble, hiddenText);
        } else {
          cartLink.appendChild(bubble);
        }
      }
      bubble.textContent = count < 100 ? String(count) : "";
    } else if (bubble) {
      bubble.remove();
    }

    if (hiddenText) {
      var template = hiddenText.dataset.template;
      if (template) {
        hiddenText.textContent = template.replace("%count%", count);
      }
    }
  }

  /* Publish cart state as coming from `source` (this element), so its own
     listener can recognise and skip it via event.valorSource. */
  function broadcastCartState(cart, generation, source) {
    var api = sharedCartApi();
    if (api && typeof api.publishCartState === "function") {
      api.publishCartState(cart, generation, source);
      return;
    }
    var event = new CustomEvent("valor:cart:updated", { detail: cart });
    if (source) event.valorSource = source;
    document.dispatchEvent(event);
  }

  /* Collect customer-applied discount code titles for the active-codes
     list. Three sources mirror the Liquid logic at the top of
     main-cart.liquid (and cart-drawer.liquid):

       1. cart.cart_level_discount_applications  (subtotal codes)
       2. cart.items[].line_level_discount_allocations  (per-product codes)
       3. cart.discount_codes  (shipping codes that don't change subtotal)

     1+2 catch codes whose effect is visible immediately as money in the
     totals; 3 catches shipping-only codes whose effect is deferred to
     checkout. Adding all three (de-duped) means _cartHasCode() recognises
     a freshly-applied code regardless of which type it is, and the
     active-codes list always stays consistent with what Liquid renders.

     Automatic discounts and product compare-at sale prices are excluded
     — they don't have type 'discount_code' / aren't in cart.discount_codes. */
  function getApplicableDiscountCodes(cart) {
    if (!cart) return [];
    var seen = Object.create(null);
    var codes = [];

    function add(title) {
      if (!title) return;
      var t = String(title).trim();
      if (!t) return;
      var key = t.toLowerCase();
      if (seen[key]) return;
      seen[key] = true;
      codes.push(t);
    }

    if (Array.isArray(cart.cart_level_discount_applications)) {
      cart.cart_level_discount_applications.forEach(function (app) {
        if (app && app.type === "discount_code") add(app.title);
      });
    }

    if (Array.isArray(cart.items)) {
      cart.items.forEach(function (item) {
        if (!item || !Array.isArray(item.line_level_discount_allocations)) return;
        item.line_level_discount_allocations.forEach(function (alloc) {
          if (alloc && alloc.discount_application && alloc.discount_application.type === "discount_code") {
            add(alloc.discount_application.title);
          }
        });
      });
    }

    // Shopify keeps a code the cart rejected in cart.discount_codes with
    // applicable: false. Only accepted codes count as applied.
    if (Array.isArray(cart.discount_codes)) {
      cart.discount_codes.forEach(function (entry) {
        if (entry && entry.code && entry.applicable !== false) add(entry.code);
      });
    }

    return codes;
  }

  /* Codes that exist in cart.discount_codes but NOT in either
     cart_level_discount_applications or line_level_discount_allocations.
     These are typically shipping discounts whose effect is deferred
     to checkout (they don't change subtotal, so Shopify doesn't
     attach them to a cart-level or line-level application until an
     address is provided). They are real, applied codes — we just
     can't render them via Liquid because cart.discount_codes is not
     reliably populated server-side for manual codes. We render their
     pills with JS instead, both on page load (via GET /cart.js) and
     after each AJAX cart mutation. */
  function getShippingDiscountCodes(cart) {
    if (!cart || !Array.isArray(cart.discount_codes)) return [];

    var visibleSet = Object.create(null);
    if (Array.isArray(cart.cart_level_discount_applications)) {
      cart.cart_level_discount_applications.forEach(function (app) {
        if (app && app.type === "discount_code" && app.title) {
          visibleSet[String(app.title).toLowerCase()] = true;
        }
      });
    }
    if (Array.isArray(cart.items)) {
      cart.items.forEach(function (item) {
        if (!item || !Array.isArray(item.line_level_discount_allocations)) return;
        item.line_level_discount_allocations.forEach(function (alloc) {
          if (alloc && alloc.discount_application && alloc.discount_application.type === "discount_code") {
            visibleSet[String(alloc.discount_application.title).toLowerCase()] = true;
          }
        });
      });
    }

    var shippingCodes = [];
    var seen = Object.create(null);
    cart.discount_codes.forEach(function (entry) {
      // Rejected codes (applicable: false) are not shipping discounts.
      if (!entry || !entry.code || entry.applicable === false) return;
      var code = String(entry.code).trim();
      if (!code) return;
      var key = code.toLowerCase();
      if (visibleSet[key] || seen[key]) return;
      seen[key] = true;
      shippingCodes.push(code);
    });
    return shippingCodes;
  }

  /* Insert / update / remove shipping discount pills (and the
     companion notice) so the rendered DOM matches the cart object.
     Pills are JS-only because Liquid can't render them — see
     getShippingDiscountCodes() comment for why. Click handlers are
     attached directly to each injected button (not delegated)
     because the cart drawer also uses direct binding for its other
     controls; using a host-level delegate only on cart page would
     create surface-specific behaviour we'd have to remember. */
  function syncShippingPills(host, cart) {
    if (!host || !cart) return;
    var list = host.querySelector("[data-active-discounts]");
    if (!list) return;

    var isDrawer = host.tagName.toLowerCase() === "valor-cart-drawer";
    var base = isDrawer ? "valor-cart-drawer" : "valor-cart";
    var shippingCodes = getShippingDiscountCodes(cart);
    var shippingSet = Object.create(null);
    shippingCodes.forEach(function (c) {
      shippingSet[c.toLowerCase()] = c;
    });

    // Drop any JS-injected shipping pills that no longer match the cart
    list.querySelectorAll("[data-shipping-pill]").forEach(function (pill) {
      var code = pill.getAttribute("data-discount-code") || "";
      if (!shippingSet[code.toLowerCase()]) pill.parentNode && pill.parentNode.removeChild(pill);
    });

    // Inject any missing shipping pills
    shippingCodes.forEach(function (code) {
      var existing = list.querySelector('[data-discount-code="' + cssEscape(code) + '"]');
      if (existing) return;
      list.appendChild(buildShippingPill(host, list, code, base));
    });

    // Visibility: hide list if empty, show if any pills present
    if (list.querySelector("[data-discount-code]")) {
      list.removeAttribute("hidden");
    } else {
      list.setAttribute("hidden", "");
    }

    // Notice: present iff at least one shipping pill is present
    var notice = list.parentNode ? list.parentNode.querySelector("[data-shipping-discount-notice]") : null;
    if (shippingCodes.length > 0) {
      if (!notice) {
        notice = document.createElement("p");
        notice.className = base + "__shipping-discount-notice";
        notice.setAttribute("data-shipping-discount-notice", "");
        notice.textContent = host.dataset.stringsShippingNotice || "Shipping discount will be applied at checkout.";
        if (list.nextSibling) {
          list.parentNode.insertBefore(notice, list.nextSibling);
        } else {
          list.parentNode.appendChild(notice);
        }
      }
    } else if (notice) {
      notice.parentNode.removeChild(notice);
    }
  }

  function buildShippingPill(host, list, code, base) {
    var li = document.createElement("li");
    li.className = base + "__active-discount";
    li.setAttribute("data-discount-code", code);
    li.setAttribute("data-shipping-pill", "");

    var label = document.createElement("span");
    label.className = base + "__discount-label";

    var icon = document.createElement("span");
    icon.className = base + "__discount-icon";
    icon.setAttribute("aria-hidden", "true");
    icon.textContent = "\u2212";

    var title = document.createElement("span");
    title.className = base + "__discount-title";
    title.textContent = code;

    var btn = document.createElement("button");
    btn.type = "button";
    btn.className = base + "__discount-remove";
    btn.setAttribute("data-discount-remove", "");
    btn.setAttribute("data-discount-code", code);
    var removeLabel = host.dataset.stringsRemoveDiscount || list.dataset.removeLabel || "Remove discount";
    btn.setAttribute("aria-label", removeLabel + ": " + code);
    btn.innerHTML = '<span aria-hidden="true">\u00d7</span>';
    btn.addEventListener("click", function (e) {
      e.preventDefault();
      if (typeof host.removeDiscount === "function") host.removeDiscount(code);
    });

    label.appendChild(icon);
    label.appendChild(title);
    li.appendChild(label);
    li.appendChild(btn);
    return li;
  }

  /* Minimal CSS.escape polyfill for attribute selectors. Discount codes
     can contain unusual characters (rare but allowed). */
  function cssEscape(value) {
    if (window.CSS && typeof window.CSS.escape === "function") return window.CSS.escape(value);
    return String(value).replace(/[^a-zA-Z0-9_-]/g, function (c) {
      return "\\" + c.charCodeAt(0).toString(16) + " ";
    });
  }

  /* Shows message in an error element (its <small> holds the text), or
     hides the element when message is empty. */
  function setErrorMessage(el, message) {
    if (!el) return;
    var small = el.querySelector("small");
    if (small) small.textContent = message;
    if (message) {
      el.setAttribute("data-has-error", "true");
    } else {
      el.removeAttribute("data-has-error");
    }
  }

  /* Runs the scripts inside markup that was set as HTML, which the browser
     does not run by itself: each is replaced by a script element made here,
     with the same attributes and text.

     They run in the order a page load runs them. A script that is fetched
     (src, not marked async) is waited for before the next one runs, so a
     script can use the library that the script before it brings; one that
     fails to load does not hold the rest. Deferred scripts (defer with src,
     and modules) come after the others, in their own order. What is not a
     script to run (JSON, a template) is left as it is. */
  var RUNNABLE_SCRIPT = /^(?:|module|(?:text|application)\/(?:x-)?(?:java|ecma)script)$/i;

  function runScripts(candidates) {
    var isModule = function (script) {
      return (script.getAttribute("type") || "").trim().toLowerCase() === "module";
    };
    var isDeferred = function (script) {
      if (script.hasAttribute("async")) return false;
      return isModule(script) || (script.hasAttribute("defer") && script.hasAttribute("src"));
    };
    var scripts = candidates.filter(function (script) {
      return RUNNABLE_SCRIPT.test((script.getAttribute("type") || "").trim());
    });
    var waiting = scripts
      .filter(function (script) {
        return !isDeferred(script);
      })
      .concat(scripts.filter(isDeferred));

    (function next() {
      var inert = waiting.shift();
      if (!inert) return;
      // Its markup was rendered again in the meantime: not this one's turn any more.
      if (!inert.isConnected) return next();
      var script = document.createElement("script");
      Array.prototype.forEach.call(inert.attributes, function (attribute) {
        script.setAttribute(attribute.name, attribute.value);
      });
      script.textContent = inert.textContent;
      // A script the browser will fetch and run tells when it is done, either
      // way. One it will not run (nomodule) tells nothing, and is not waited for.
      // Dynamically inserted modules are async by default. Put modules and
      // external deferred scripts in the browser's ordered execution queue:
      // an inline module has imports to wait for but fires no load event.
      if (isDeferred(script)) script.async = false;
      var waitForLoad = script.hasAttribute("src") && !script.hasAttribute("async") &&
        (isModule(script) || !script.hasAttribute("nomodule"));
      if (waitForLoad) {
        script.addEventListener("load", next, { once: true });
        script.addEventListener("error", next, { once: true });
      }
      inert.replaceWith(script);
      if (!waitForLoad) next();
    })();
  }

  /* ----- A block of the summary that is rendered again -----
     Its fields are new elements. What the shopper had put in the old ones is
     carried over to the fields that are still there. */

  // Hidden input.value also changes its value attribute. Keep the initial
  // server value of cart attributes separately, before a pickup widget runs.
  var hiddenDefaults = new WeakMap();

  function rememberHiddenDefaults(root) {
    root.querySelectorAll('input[type="hidden"][name^="attributes["]').forEach(function (field) {
      if (field.form && field.form.getAttribute("id") === "cart" && /^attributes\[.+\]$/.test(field.name) && !hiddenDefaults.has(field)) {
        hiddenDefaults.set(field, field.value);
      }
    });
  }

  // Only an unambiguous match in both renderings may carry shopper data.
  // Line keys and form ids scope equal names; an explicit field id also
  // distinguishes controls. A position in the list is never an identity.
  function blockFields(block) {
    var unique = new Map();
    var anonymous = new Map();
    var formKeys = new Map();
    block.querySelectorAll("form:not([id]), form[id='']").forEach(function (form) {
      var key = ["name", "action", "method", "enctype"].map(function (attribute) {
        return form.getAttribute(attribute);
      });
      var signature = JSON.stringify(key);
      anonymous.set(signature, anonymous.has(signature) ? null : form);
      formKeys.set(form, signature);
    });
    block.querySelectorAll("input, select, textarea").forEach(function (field) {
      var type = field.type;
      if (/^(?:submit|image|button|reset)$/.test(type) || (!field.name && !field.id)) return;
      if (type === "hidden" && !hiddenDefaults.has(field)) return;
      var owner = field.form;
      var formId = owner ? owner.getAttribute("id") : null;
      if (owner && !formId) {
        var signature = formKeys.get(owner);
        if (anonymous.get(signature) !== owner) return;
        formId = ["anonymous", signature];
      } else if (!owner && field.hasAttribute("form")) {
        return;
      }
      var row = field.closest("[data-line-key], [data-key]");
      var lineKey = row && (row.getAttribute("data-line-key") || row.getAttribute("data-key"));
      var choice = type === "checkbox" || type === "radio" ? field.value : null;
      var key = JSON.stringify([formId, lineKey, field.id, field.name, type, choice]);
      unique.set(key, unique.has(key) ? null : field);
    });
    return unique;
  }

  function radioDefault(field) {
    if (!field.name) return field.defaultChecked ? field.value : null;
    var controls = field.ownerDocument.getElementsByName(field.name);
    var value = null;
    for (var other of controls) {
      if (other.type === "radio" && other.name === field.name && other.form === field.form && other.defaultChecked) {
        value = other.value;
      }
    }
    return value;
  }

  function fieldState(field) {
    if (field.type === "file") {
      return { given: JSON.stringify([field.multiple, field.accept]), files: field.files };
    }
    if (field.type === "radio") {
      return { given: radioDefault(field), checked: field.checked };
    }
    if (field.type === "checkbox") {
      return { given: field.defaultChecked, checked: field.checked };
    }
    if (field.localName === "select") {
      var options = Array.from(field.options);
      var defaults = options.filter(function (option) { return option.defaultSelected; });
      if (!defaults.length && !field.multiple) defaults = options.slice(0, 1);
      return {
        given: JSON.stringify(defaults.map(function (option) { return option.value; })),
        chosen: Array.from(field.selectedOptions, function (option) { return option.value; }),
      };
    }
    return { given: field.type === "hidden" ? hiddenDefaults.get(field) : field.defaultValue, now: field.value };
  }

  function rememberBlock(block, focused) {
    var memory = { fields: new Map(), focusKey: null, focusId: null, selection: null };
    blockFields(block).forEach(function (field, key) {
      if (!field) return;
      memory.fields.set(key, fieldState(field));
      if (field === focused) memory.focusKey = key;
    });
    if (focused && block.contains(focused)) {
      // An ambiguous field must not receive another line's caret either.
      if (!focused.matches("input, select, textarea")) memory.focusId = focused.id || null;
      try {
        if (typeof focused.selectionStart === "number") {
          memory.selection = [focused.selectionStart, focused.selectionEnd, focused.selectionDirection];
        }
      } catch (error) {
        // A field of a kind that has no selection.
      }
    }
    return memory;
  }

  function restoreBlock(block, memory) {
    var toFocus = null;
    blockFields(block).forEach(function (field, key) {
      if (!field) return;
      var before = memory.fields.get(key);
      if (memory.focusKey === key) toFocus = field;
      if (!before || fieldState(field).given !== before.given) return;
      if (field.type === "file") {
        if (before.files.length) field.files = before.files;
      } else if (field.type === "radio") {
        // Checking the surviving choice also unchecks its siblings. If it
        // disappeared, the new group's default stays checked.
        if (before.checked && before.given !== field.value) field.checked = true;
      } else if (field.type === "checkbox") {
        if (before.checked !== before.given) field.checked = before.checked;
      } else if (field.localName === "select") {
        if (JSON.stringify(before.chosen) === before.given) return;
        var options = Array.from(field.options);
        var available = new Set(options.map(function (option) { return option.value; }));
        if (!before.chosen.every(function (value) { return available.has(value); })) return;
        options.forEach(function (option) { option.selected = before.chosen.includes(option.value); });
      } else if (before.now !== before.given) {
        field.value = before.now;
      }
    });
    if (!toFocus && memory.focusId) {
      var byId = document.getElementById(memory.focusId);
      if (byId && block.contains(byId)) toFocus = byId;
    }
    if (!toFocus) return;
    toFocus.focus({ preventScroll: true });
    if (memory.selection) {
      try {
        toFocus.setSelectionRange(memory.selection[0], memory.selection[1], memory.selection[2] || "none");
      } catch (error) {
        // As above.
      }
    }
  }

  /* Makes onPage's attributes those of incoming. */
  function takeAttributes(onPage, incoming) {
    Array.prototype.slice.call(onPage.attributes).forEach(function (attribute) {
      if (!incoming.hasAttribute(attribute.name)) onPage.removeAttribute(attribute.name);
    });
    Array.prototype.forEach.call(incoming.attributes, function (attribute) {
      if (onPage.getAttribute(attribute.name) !== attribute.value) onPage.setAttribute(attribute.name, attribute.value);
    });
  }

  /* ----- <valor-cart-page> custom element ----- */
  if (!customElements.get("valor-cart-page")) {
    customElements.define(
      "valor-cart-page",
      class ValorCartPage extends HTMLElement {
        connectedCallback() {
          this.sectionId = this.dataset.sectionId;
          this.liveRegion = this.querySelector("[data-cart-live-region]");

          if (!this._bound) {
            this._bindDelegatedEvents();
            this._bound = true;
          }
          this.adoptBlockFields();
          rememberHiddenDefaults(this);

          if (!this._broadcastBound) {
            this._onExternalCartUpdate = this._onExternalCartUpdate.bind(this);
            document.addEventListener("valor:cart:updated", this._onExternalCartUpdate);
            this._broadcastBound = true;
          }

          // Page-load shipping pill sync: GET /cart.js to find any
          // shipping codes that Liquid couldn't render server-side.
          // One-shot per element instance; subsequent cart mutations
          // already include the cart object in their AJAX response.
          if (!this._shippingSynced) {
            this._shippingSynced = true;
            var self = this;
            // Through the serial cart queue, so this snapshot can't land
            // after (and undo) a newer cart render.
            cartRequest(cartUrl("cart.js"), { credentials: "same-origin" })
              .then(function (res) {
                if (res.ok) syncShippingPills(self, res.body);
              })
              .catch(function () {});
          }
        }

        disconnectedCallback() {
          if (this._broadcastBound) {
            document.removeEventListener("valor:cart:updated", this._onExternalCartUpdate);
            this._broadcastBound = false;
          }
        }

        /* The cart form wraps the summary, so a named field or a submit
           button that an app block or a Custom Liquid block puts there goes
           with the cart (a cart attribute, for one). When a block has a form
           of its own, the cart form ends before the summary instead
           (sections/main-cart.liquid): HTML allows no form inside a form.
           A named field or a button that then belongs to no form is given to
           the cart form here. One inside a block's own form, or one that
           already names a form, is left alone. */
        adoptBlockFields() {
          var controls = ':is(input, select, textarea)[name], button, input:is([type="submit"], [type="image"])';
          this.querySelectorAll(
            ".valor-cart__block--app :is(" + controls + "), .valor-cart__block--custom-liquid :is(" + controls + ")",
          ).forEach(function (control) {
            if (!control.form && !control.hasAttribute("form")) control.setAttribute("form", "cart");
          });
        }

        /* External cart mutations (e.g. drawer remove) trigger a section
           refresh so our markup re-syncs. We skip the event we dispatched
           ourselves to avoid an infinite loop. */
        /* Another surface changed the cart: re-render this section. Our
           own notifications carry event.valorSource === this and are
           skipped (the section was already rendered from the response).
           refreshSection() coalesces with a refresh already in flight for
           the same generation and never applies older markup. */
        _onExternalCartUpdate(event) {
          if (event && event.valorSource === this) return;
          this.refreshSection();
        }

        _bindDelegatedEvents() {
          var self = this;

          /* All change events: quantity inputs (from <quantity-input>) and
             cart note textareas (which fire change on blur after value
             changes). One handler routes by data attribute. */
          this.addEventListener("change", function (event) {
            var target = event.target;
            if (!target.matches) return;

            if (target.matches("[data-quantity-field]")) {
              var line = parseInt(target.dataset.line, 10);
              var quantity = parseInt(target.value, 10);
              if (isNaN(line) || isNaN(quantity)) return;
              self.changeLine(line, quantity, target);
              return;
            }

            if (target.matches("[data-cart-note]")) {
              self.updateNote(target.value);
              return;
            }
          });

          /* Click delegation: line remove buttons, discount remove buttons,
             and discount apply buttons. The discount UI intentionally uses
             a non-form wrapper because the cart checkout form already wraps
             the page layout; nested forms are invalid HTML. */
          this.addEventListener("click", function (event) {
            // Before the cart form is sent: a field or a button that a
            // block's script added since the page was rendered goes with it
            // too. A click in a block may be on such a button.
            if (event.target.closest("[data-cart-checkout], .valor-cart__block--app, .valor-cart__block--custom-liquid")) {
              self.adoptBlockFields();
            }

            var discountApply = event.target.closest("[data-discount-apply]");
            if (discountApply) {
              event.preventDefault();
              var discountForm = discountApply.closest("[data-discount-form]");
              self.submitDiscount(discountForm);
              return;
            }

            var discountRemove = event.target.closest("[data-discount-remove]");
            if (discountRemove) {
              event.preventDefault();
              var code = discountRemove.getAttribute("data-discount-code");
              if (code) self.removeDiscount(code);
              return;
            }

            var lineRemove = event.target.closest("[data-line-remove]");
            if (lineRemove) {
              event.preventDefault();
              var line = parseInt(lineRemove.dataset.line, 10);
              if (!isNaN(line)) self.changeLine(line, 0, null);
              return;
            }
          });

          /* Pressing Enter in the discount input applies the code without
             relying on a nested form submit. */
          this.addEventListener("keydown", function (event) {
            if (event.key !== "Enter") return;
            /* Enter in a quantity field saves the quantity instead of
               submitting the cart form (whose only submit is Check out).
               Blurring commits the edit through the change event. */
            var quantityField = event.target.closest("[data-quantity-field]");
            if (quantityField) {
              event.preventDefault();
              quantityField.blur();
              if (quantityField.isConnected) quantityField.focus();
              return;
            }
            var input = event.target.closest("[data-discount-input]");
            if (!input) return;
            event.preventDefault();
            self.submitDiscount(input.closest("[data-discount-form]"));
          });
        }

        /* ----- Cart mutations ----- */

        /* Per-line quantity change. quantity=0 removes the line.
           Bundled section render: one POST returns cart object + freshly
           rendered cart-page HTML. */
        changeLine(line, quantity, sourceInput) {
          var self = this;
          if (!this.sectionId) return;
          this.clearChangeErrors();

          var target = lineTarget(this.querySelector('[data-cart-item][data-line="' + line + '"]'));
          if (!target) return this.refreshSection();

          this.setBusy(true);
          this.setLineBusy(line, true);

          // shopify:cart:lines-update. The row carries the AJAX line key.
          var ev = events();
          var linesOp = ev
            ? ev.cartLinesUpdate(this, {
                action: quantity === 0 ? "remove" : "update",
                context: "cart",
                lines: [{ id: target.key, quantity: quantity }],
              })
            : null;

          // The key the change was sent with (the line may have been
          // re-keyed while it waited), so an error lands on the right row.
          var sentKey = target.key;
          return changeLineRequest(target, quantity, this.getSectionsToRender())
            .then(function (res) {
              if (res.key) sentKey = res.key;
              return {
                ok: res.ok,
                status: res.status,
                data: res.body,
                generation: res.generation,
                skipped: !!res.skipped,
                failed: !!res.failed,
              };
            })
            .then(function (result) {
              var gen = result.generation;
              if (result.skipped && !result.failed) {
                // A removal whose line is already gone: nothing to do.
                if (linesOp) linesOp.resolveFromServer();
                self.setLineBusy(line, false);
                self.setBusy(false);
                return;
              }
              if (result.skipped) {
                // The line is gone, or can't be told apart from another line
                // any more: nothing was sent. Say so above the lines (there is
                // no line to point at) and show the cart as it stands.
                if (linesOp) linesOp.decline("The cart line changed before the update was sent.");
                self.showChangeError(
                  null,
                  self._getString("line_changed") ||
                    "Your cart changed before this update was saved. Please check your cart and try again.",
                );
                self.setLineBusy(line, false);
                self.setBusy(false);
                return self.refreshSection();
              }
              if (linesOp) linesOp.settle(result.status, result.data);
              if (!result.ok) {
                self.handleLineError(sentKey, result.data, sourceInput);
                self.setLineBusy(line, false);
                self.setBusy(false);
                return;
              }

              var cart = result.data;
              if (self.applyCartResponse(cart, gen)) {
                self.announce(self.formatUpdateMessage(cart, line, quantity));
                return;
              }
              return self.refreshSection();
            })
            .catch(function (err) {
              console.error("[Valor cart] change failed:", err);
              if (linesOp) linesOp.fail(err);
              self.handleLineError((err && err.lineKey) || sentKey, null, sourceInput);
              self.setLineBusy(line, false);
              self.setBusy(false);
            });
        }

        submitDiscount(form) {
          if (!form) return;
          var input = form.querySelector("[data-discount-input]");
          var code = input ? input.value.trim() : "";
          if (!code) return;
          this.applyDiscount(code, form);
        }

        /* Read currently-applied discount code titles from the rendered
           DOM. Each active-discount <li> carries the title in its
           data-discount-code attribute; this lets us send the canonical
           comma-separated list to cart/update.js without depending on
           cart.discount_codes (which is unreliable for line-level codes). */
        getExistingDiscountsFromDom() {
          var nodes = this.querySelectorAll("[data-active-discounts] [data-discount-code]");
          var codes = [];
          for (var i = 0; i < nodes.length; i++) {
            var c = nodes[i].getAttribute("data-discount-code");
            if (c) codes.push(c);
          }
          return codes;
        }

        /* Apply a discount code via cart/update.js with bundled section
           render. Shopify's discount parameter takes a comma-separated
           list of codes; sending one code by itself would silently
           remove any others, so we always include the existing codes
           plus the new one. If the new code is invalid, Shopify
           accepts the request but the code does not appear among the
           applicable discounts in the response — we detect that via
           _cartHasCode() and show an inline error. */
        applyDiscount(code, form) {
          var self = this;
          if (!this.sectionId) return;

          var messageEl = form ? form.querySelector("[data-discount-message]") : null;
          var applyBtn = form ? form.querySelector("[data-discount-apply]") : null;
          this.setDiscountMessage(messageEl, "", null);
          if (applyBtn) applyBtn.disabled = true;
          this.setBusy(true);

          this.clearChangeErrors();
          var intent = beginDiscountChange(this.getExistingDiscountsFromDom(), code, false);
          var combined = intent.codes;

          var ev = events();
          var discountOp = ev ? ev.cartDiscountUpdate(this, { codes: combined }) : null;
          var gen = cartGeneration();

          return cartRequest(
            cartUrl("cart/update.js"),
            {
              method: "POST",
              headers: {
                "Content-Type": "application/json",
                Accept: "application/json",
              },
              body: JSON.stringify({
                discount: combined.join(","),
                sections: this.getSectionsToRender(),
                sections_url: window.location.pathname,
              }),
            },
            { mutation: true },
          )
            .then(function (res) {
              gen = res.generation;
              return settleCartResponse(discountOp, res);
            })
            .then(function (cart) {
              var applied = self._cartHasCode(cart, code) && !self._cartRejectedCode(cart, code);

              if (applied) {
                // applyCartResponse() replaces the section's innerHTML
                // via bundled section render, so the messageEl from
                // before the fetch is now detached. Re-query AFTER the
                // render to write the success message into the fresh
                // DOM. announce() also fires for screen readers.
                var rendered = self.applyCartResponse(cart, gen);
                if (!rendered) self.refreshSection();

                // For shipping codes the pill + the "Shipping discount
                // will be applied at checkout" notice already make the
                // status clear and stay visible across reloads, so we
                // skip the JS-only success message to avoid three
                // near-identical confirmations in a row. Visible codes
                // (cart-level / line-level) don't get a notice, so they
                // still need the inline success message.
                var shippingCodes = getShippingDiscountCodes(cart);
                var lcCode = String(code).toLowerCase();
                var isShippingCode = shippingCodes.some(function (c) {
                  return String(c).toLowerCase() === lcCode;
                });

                if (!isShippingCode) {
                  var freshMsg = self.querySelector("[data-discount-message]");
                  if (freshMsg) {
                    var tpl = self._getString("discount_applied") || "{{ code }} applied";
                    freshMsg.textContent = tpl.replace("{{ code }}", code);
                    freshMsg.setAttribute("data-state", "success");
                  }
                }

                self.announce(self._getString("discount_added"));
              } else {
                // Code didn't take. Cart hasn't actually changed in a way
                // we need to render, but we still need to clear our busy
                // state and show the inline error.
                var invalidMsg =
                  self._getString("discount_invalid") || "This discount code can’t be applied to your cart.";
                self.setDiscountMessage(messageEl, invalidMsg, "error");
                self.announce(invalidMsg);
                self.setBusy(false);
                if (applyBtn) applyBtn.disabled = false;
              }
            })
            .catch(function (err) {
              console.error("[Valor cart] discount apply failed:", err);
              if (discountOp && !err.cartResponseHandled) discountOp.fail(err);
              var errMsg = self._getString("error_generic") || "Something went wrong. Please try again.";
              self.setDiscountMessage(messageEl, errMsg, "error");
              self.setBusy(false);
              if (applyBtn) applyBtn.disabled = false;
            })
            .then(intent.finish, intent.finish);
        }

        /* Remove a single applied discount code. Shopify's discount
           parameter replaces all codes with the supplied list, so to
           remove one specific code we send all the OTHERS, comma-
           separated. (Sending an empty string would remove every
           code, which is wrong when the cart has multiple applied.) */
        removeDiscount(codeToRemove) {
          var self = this;
          if (!this.sectionId || !codeToRemove) return;

          this.clearChangeErrors();
          var intent = beginDiscountChange(this.getExistingDiscountsFromDom(), codeToRemove, true);
          var remaining = intent.codes;

          this.setBusy(true);

          var ev = events();
          var discountOp = ev ? ev.cartDiscountUpdate(this, { codes: remaining }) : null;
          var gen = cartGeneration();

          return cartRequest(
            cartUrl("cart/update.js"),
            {
              method: "POST",
              headers: {
                "Content-Type": "application/json",
                Accept: "application/json",
              },
              body: JSON.stringify({
                discount: remaining.join(","),
                sections: this.getSectionsToRender(),
                sections_url: window.location.pathname,
              }),
            },
            { mutation: true },
          )
            .then(function (res) {
              gen = res.generation;
              return settleCartResponse(discountOp, res);
            })
            .then(function (cart) {
              if (self.applyCartResponse(cart, gen)) {
                self.announce(self._getString("discount_removed"));
              } else {
                return self.refreshSection();
              }
            })
            .catch(function (err) {
              console.error("[Valor cart] discount remove failed:", err);
              if (discountOp && !err.cartResponseHandled) discountOp.fail(err);
              return self.refreshSection();
            })
            .then(intent.finish, intent.finish);
        }

        /* Update the cart note. Triggered on textarea change (which fires
           on blur if the value has changed). No bundled section render
           needed because no visible totals depend on the note value —
           keeps the request light. */
        updateNote(note) {
          var self = this;

          var ev = events();
          var noteOp = ev ? ev.cartNoteUpdate(this, { context: "cart", note: note }) : null;
          var gen = cartGeneration();

          cartRequest(
            cartUrl("cart/update.js"),
            {
              method: "POST",
              headers: {
                "Content-Type": "application/json",
                Accept: "application/json",
              },
              body: JSON.stringify({
                note: note,
                sections: this.getSectionsToRender(),
                sections_url: window.location.pathname,
              }),
            },
            { mutation: true },
          )
            .then(function (res) {
              gen = res.generation;
              return settleCartResponse(noteOp, res);
            })
            .then(function (cart) {
              // applyCartResponse() publishes the cart state either way
              // (with or without section markup in the response).
              self.applyCartResponse(cart, gen);
              self.announce(self._getString("note_updated"));
            })
            .catch(function (err) {
              console.error("[Valor cart] note update failed:", err);
              if (noteOp && !err.cartResponseHandled) noteOp.fail(err);
            });
        }

        /* ----- Section render helpers ----- */

        getSectionsToRender() {
          var sections = [];
          if (this.sectionId) sections.push(this.sectionId);
          if (document.getElementById("ValorCartDrawer")) {
            sections.push(CART_DRAWER_SECTION_ID);
          }
          return sections;
        }

        renderExternalSections(sections, generation) {
          if (!sections || !sections[CART_DRAWER_SECTION_ID]) return;
          var drawer = document.getElementById("ValorCartDrawer");
          if (drawer && typeof drawer.renderFromSections === "function") {
            drawer.renderFromSections(sections, generation);
          }
        }

        /* Apply a cart response: render the freshly rendered section if
           the bundled response carried it, update the icon bubble, broadcast
           cart state. Returns true on success. */
        /* generation: the cart generation this response belongs to (from
           cartMutated() when the response arrived). */
        applyCartResponse(cart, generation) {
          if (!cart) return false;
          var gen = typeof generation === "number" ? generation : cartGeneration();
          this.renderExternalSections(cart.sections, gen);
          var newSectionHtml = cart.sections && cart.sections[this.sectionId];
          if (!newSectionHtml) {
            updateCartIconBubble(cart, gen);
            broadcastCartState(cart, gen, this);
            return false;
          }

          this.renderSection(newSectionHtml, { generation: gen });
          updateCartIconBubble(cart, gen);
          // Re-inject any shipping pills the new Liquid render didn't include
          syncShippingPills(this, cart);
          broadcastCartState(cart, gen, this);
          this.setBusy(false);
          return true;
        }

        /* Returns true when the markup was replaced. options.noFallback:
           return false instead of starting a section re-fetch when the HTML
           doesn't contain the cart page (refreshSection uses it, so a
           persistent error page can't turn into a refresh loop). */
        renderSection(html, options) {
          var doc = new DOMParser().parseFromString(html, "text/html");
          var fresh = doc.querySelector("valor-cart-page");
          if (!fresh) {
            if (options && options.noFallback) return false;
            this.refreshSection();
            return false;
          }
          // Never move the page back to markup older than what it shows
          // (options.generation: the cart generation the HTML belongs to).
          var gen = options && typeof options.generation === "number" ? options.generation : cartGeneration();
          if (typeof this._renderedGeneration === "number" && gen < this._renderedGeneration) return true;
          this._renderedGeneration = gen;

          // The summary's blocks (data-cart-block). An app block stays as it
          // is: its markup is the app's to update, as in Shopify's reference
          // theme. A Custom Liquid block carries a fingerprint of its output
          // (data-cart-block-version) and stays while that is what it was.
          //
          // A block that stays is never taken out of the page: a frame in it
          // would load again, and a script's state in it would be lost. So
          // the elements around it stay too, and what lies between them is
          // replaced. Everything else is replaced as a whole. A Custom Liquid
          // block whose output changed with the cart is replaced like the
          // rest: its fields keep what the shopper put in them, and its
          // scripts run again (markup set as HTML runs none).
          var self = this;
          var focused = document.activeElement;
          var outermost = function (block) {
            return !block.parentNode.closest("[data-cart-block]");
          };
          var standing = {};
          Array.prototype.filter.call(this.querySelectorAll("[data-cart-block]"), outermost).forEach(function (block) {
            standing[block.getAttribute("data-cart-block")] = block;
          });

          var stays = new Map(); // an element of the new markup -> the element of the page that stands for it
          var claimed = new Map(); // and the other way round
          var kept = new Set(); // the blocks of the page that stay
          var moved = {}; // block id -> a block that stays, but not where it stood
          var remembered = {}; // block id -> the fields of a block that is rendered again
          // The same block in the same place: the elements around it pair
          // up, level by level, up to the cart page itself.
          var pairUp = function (block, before) {
            var chain = [[block, before]];
            var incoming = block.parentNode;
            var onPage = before.parentNode;
            while (onPage !== self && incoming !== fresh) {
              if (!onPage || !incoming || onPage.localName !== incoming.localName) return false;
              chain.push([incoming, onPage]);
              incoming = incoming.parentNode;
              onPage = onPage.parentNode;
            }
            if (onPage !== self || incoming !== fresh) return false;
            var free = chain.every(function (pair) {
              return (
                (!stays.has(pair[0]) || stays.get(pair[0]) === pair[1]) &&
                (!claimed.has(pair[1]) || claimed.get(pair[1]) === pair[0])
              );
            });
            if (!free) return false;
            chain.forEach(function (pair) {
              stays.set(pair[0], pair[1]);
              claimed.set(pair[1], pair[0]);
            });
            return true;
          };
          Array.prototype.filter.call(fresh.querySelectorAll("[data-cart-block]"), outermost).forEach(function (block) {
            var id = block.getAttribute("data-cart-block");
            var before = standing[id];
            if (!before || kept.has(before)) return;
            var same = before.getAttribute("data-cart-block-version") === block.getAttribute("data-cart-block-version");
            if (same && pairUp(block, before)) kept.add(before);
            // The elements around it are no longer what they were (the
            // summary moved out of the cart form, or back in): it stays the
            // element it was, with its listeners and its state, but has to be
            // put in its new place. Only a frame in it loads again.
            else if (same) moved[id] = before;
            else remembered[id] = rememberBlock(before, focused);
          });

          // onPage's children become incoming's: an element that stays is
          // left where it is (and what is inside it is settled the same way,
          // unless it is a block that stays), the rest is replaced.
          var settle = function (onPage, incoming) {
            Array.prototype.slice.call(onPage.childNodes).forEach(function (node) {
              if (!claimed.has(node)) onPage.removeChild(node);
            });
            var cursor = onPage.firstChild;
            var run = [];
            var flush = function () {
              if (!run.length) return;
              var box = doc.createElement("div");
              run.forEach(function (node) {
                box.appendChild(node);
              });
              run = [];
              if (cursor) cursor.insertAdjacentHTML("beforebegin", box.innerHTML);
              else onPage.insertAdjacentHTML("beforeend", box.innerHTML);
            };
            Array.prototype.slice.call(incoming.childNodes).forEach(function (node) {
              var mine = stays.get(node);
              if (!mine) {
                run.push(node);
                return;
              }
              flush();
              if (mine === cursor) cursor = cursor.nextSibling;
              else onPage.insertBefore(mine, cursor);
              if (kept.has(mine)) return;
              takeAttributes(mine, node);
              settle(mine, node);
            });
            flush();
          };
          settle(this, fresh);

          var changedBlocks = [];
          Array.prototype.filter.call(this.querySelectorAll("[data-cart-block]"), outermost).forEach(function (block) {
            if (kept.has(block)) return;
            var id = block.getAttribute("data-cart-block");
            if (moved[id]) {
              block.replaceWith(moved[id]);
              // Taking the element out of the page and putting it back
              // dropped the focus it held.
              if (focused && moved[id].contains(focused)) focused.focus({ preventScroll: true });
              return;
            }
            changedBlocks.push(block);
          });
          this.adoptBlockFields();
          var scripts = [];
          changedBlocks.forEach(function (block) {
            rememberHiddenDefaults(block);
            var memory = remembered[block.getAttribute("data-cart-block")];
            if (memory) restoreBlock(block, memory);
            block.querySelectorAll("script").forEach(function (script) { scripts.push(script); });
          });
          runScripts(scripts);

          this.liveRegion = this.querySelector("[data-cart-live-region]");
          this.renderChangeErrors();

          // The empty-cart recommendations block is rendered as a SIBLING
          // of <valor-cart-page>, not a child, so it would otherwise be
          // ignored when we swap our own innerHTML. Sync it manually:
          //   - fresh recs + current recs  → replace
          //   - fresh recs + no current    → insert after this element
          //   - no fresh   + current recs  → remove (cart no longer empty)
          //   - neither                    → no-op
          // This keeps the page state consistent across cart mutations
          // (e.g. removing the last item should reveal recommendations
          // immediately; adding the first item back should hide them).
          var parent = this.parentNode;
          if (parent) {
            var freshRecs = doc.querySelector(".valor-cart__recommendations");
            var currentRecs = parent.querySelector(":scope > .valor-cart__recommendations");
            if (freshRecs && currentRecs) {
              currentRecs.replaceWith(freshRecs);
            } else if (freshRecs && !currentRecs) {
              if (this.nextSibling) {
                parent.insertBefore(freshRecs, this.nextSibling);
              } else {
                parent.appendChild(freshRecs);
              }
            } else if (!freshRecs && currentRecs) {
              currentRecs.remove();
            }
          }
          return true;
        }

        /* Re-fetch and re-render this section. Returns a promise.
           options.strict: reject when the request fails, returns a non-2xx
           status or the response has no cart-page markup (refreshCartUI uses
           this so Shopify.actions.updateCart can fall back to a reload).
           Otherwise failures are logged and the promise resolves, as before. */
        refreshSection(options) {
          var self = this;
          var strict = !!(options && options.strict);
          if (!this.sectionId) return Promise.resolve();

          // Coalesce: join a refresh that hasn't started yet (it is queued and
          // will read the latest state) or that started at the current
          // generation or later; otherwise queue a new one. The request runs
          // in the shared serial queue and is tagged with the generation
          // current when it starts, so it is dropped if a newer render (own
          // mutation, newer refresh) already landed.
          var inFlight = this._refreshInFlight;
          var joinable =
            inFlight &&
            (this._refreshInFlightGeneration === null || this._refreshInFlightGeneration >= cartGeneration());
          if (!joinable) {
            this.setBusy(true);
            var startedGeneration = null;
            var request = cartSectionRequest(
              window.location.pathname + "?section_id=" + encodeURIComponent(this.sectionId),
              function (startGeneration) {
                startedGeneration = startGeneration;
                if (self._refreshInFlight === request) self._refreshInFlightGeneration = startGeneration;
              },
            ).then(function (res) {
              if (!res.ok) throw new Error("Cart page section request failed (" + res.status + ")");
              if (!self.renderSection(res.html, { noFallback: true, generation: res.generation })) {
                throw new Error("Cart page markup missing from section response");
              }
            });
            var settle = function () {
              if (self._refreshInFlight === request) {
                self._refreshInFlight = null;
                self.setBusy(false);
              }
            };
            request.then(settle, settle);
            this._refreshInFlight = request;
            // null while queued (it will read the latest state when it
            // starts); set to the start generation by onStart above.
            // The local fallback invokes onStart synchronously, before
            // request is assigned. Preserve that generation as well.
            this._refreshInFlightGeneration = startedGeneration;
          }

          return this._refreshInFlight.catch(function (err) {
            console.error("[Valor cart] section refresh failed:", err);
            if (strict) throw err;
          });
        }

        /* ----- Loading state ----- */

        setBusy(isBusy) {
          var items = this.querySelector("valor-cart-items");
          if (items) items.setAttribute("aria-busy", isBusy ? "true" : "false");
        }

        setLineBusy(line, isBusy) {
          var item = this.querySelector('[data-cart-item][data-line="' + line + '"]');
          if (!item) return;
          var input = item.querySelector("[data-quantity-field]");
          if (isBusy) {
            item.setAttribute("data-line-busy", "true");
            if (input) input.disabled = true;
          } else {
            item.removeAttribute("data-line-busy");
            if (input) input.disabled = false;
          }
        }

        /* ----- Error & message handling ----- */

        /* key: the AJAX key of the line the failed change was for. */
        handleLineError(key, errorData, sourceInput) {
          var message =
            (errorData && (errorData.description || errorData.message)) ||
            this._getString("error_generic") ||
            "Something went wrong. Please try again.";

          this.showChangeError(key, message);

          // Re-fetch section so the quantity input value reflects the cart's
          // authoritative state (Shopify doesn't roll back our optimistic
          // value). The message is shown again on the re-rendered line.
          if (sourceInput) {
            this.refreshSection();
          }
        }

        /* Messages of the buyer's changes that did not go through, by line
           key ("" for a change whose line can't be pointed at any more).
           Each is shown on the row with its key (never by position, which
           shifts); one whose line isn't on screen (key "", a key that changed
           since, a line that is gone) is shown above the lines instead.
           Drawn again after every re-render (a refresh must not take away why
           a change didn't happen); all are cleared when the buyer next changes
           the cart here. */
        showChangeError(key, message) {
          if (!this._changeErrors) this._changeErrors = Object.create(null);
          this._changeErrors[key || ""] = message;
          this.renderChangeErrors();
          this.announce(message);
        }

        clearChangeErrors() {
          if (!this._changeErrors) return;
          this._changeErrors = null;
          this.renderChangeErrors();
        }

        renderChangeErrors() {
          var errors = this._changeErrors || Object.create(null);
          var placed = Object.create(null);
          this.querySelectorAll("[data-cart-item]").forEach(function (row) {
            var key = row.getAttribute("data-key");
            var el = row.querySelector("[data-line-error]");
            var message = (key && errors[key]) || "";
            if (message && el) placed[key] = true;
            setErrorMessage(el, message);
          });
          var notice = [];
          Object.keys(errors).forEach(function (key) {
            if (!placed[key] && notice.indexOf(errors[key]) === -1) notice.push(errors[key]);
          });
          setErrorMessage(this.querySelector("[data-cart-notice]"), notice.join(" "));
        }

        setDiscountMessage(messageEl, text, state) {
          if (!messageEl) return;
          messageEl.textContent = text || "";
          if (state) {
            messageEl.setAttribute("data-state", state);
          } else {
            messageEl.removeAttribute("data-state");
          }
        }

        /* ----- Live region ----- */

        announce(message) {
          if (!this.liveRegion || !message) return;
          this.liveRegion.textContent = "";
          var self = this;
          setTimeout(function () {
            if (self.liveRegion) self.liveRegion.textContent = message;
          }, 50);
        }

        formatUpdateMessage(cart, line, quantity) {
          if (quantity === 0) {
            return this._getString("item_removed") || "Item removed.";
          }
          var subtotalStr = this._formatMoney(cart.items_subtotal_price || cart.total_price);
          var tpl = this._getString("item_updated") || "Cart updated. Subtotal: {{ subtotal }}.";
          return tpl.replace("{{ subtotal }}", subtotalStr).replace("{{subtotal}}", subtotalStr);
        }

        /* Read a string from the data-strings-* attribute on the host,
           falling back to undefined. Liquid populates these attributes
           from the locale file so messages stay translatable. */
        _getString(key) {
          var camel = key.replace(/_([a-z])/g, function (_, c) {
            return c.toUpperCase();
          });
          return this.dataset["strings" + camel.charAt(0).toUpperCase() + camel.slice(1)];
        }

        _formatMoney(cents) {
          if (typeof window.Shopify === "object" && typeof window.Shopify.formatMoney === "function") {
            return window.Shopify.formatMoney(cents);
          }
          var amount = (cents / 100).toFixed(2);
          var currency = (window.Shopify && window.Shopify.currency && window.Shopify.currency.active) || "";
          return currency ? currency + " " + amount : amount;
        }

        /* Check whether a cart object's discount_codes array contains the
           given code (case-insensitive, applicable === true). Used to
           detect whether an apply attempt actually took. */
        /* Check if the cart contains the given code as an applicable
           customer-applied discount. Mirrors getApplicableDiscountCodes()
           — both cart-level and line-level sources count, so codes
           that target specific products are recognized. */
        /* True when the cart kept the code but reports it as not
           applicable (unknown, expired, or its conditions aren't met). */
        _cartRejectedCode(cart, code) {
          if (!cart || !code || !Array.isArray(cart.discount_codes)) return false;
          var needle = String(code).trim().toLowerCase();
          return cart.discount_codes.some(function (entry) {
            return entry && entry.applicable === false && String(entry.code).trim().toLowerCase() === needle;
          });
        }

        _cartHasCode(cart, code) {
          if (!cart || !code) return false;
          var needle = String(code).trim().toLowerCase();
          if (!needle) return false;
          var titles = getApplicableDiscountCodes(cart);
          for (var i = 0; i < titles.length; i++) {
            if (String(titles[i]).toLowerCase() === needle) return true;
          }
          return false;
        }
      },
    );
  }

  window.ValorCartPage = { _initialized: true };
})();
