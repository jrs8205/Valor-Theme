/* Discount changes replace the full code set. Both carts share one set
   while requests wait for their turn in the cart queue. */
(function () {
  "use strict";

  var pending = 0;
  var codes;

  function key(code) {
    return code.trim().toLowerCase();
  }

  function collect(cart) {
    var active = new Map();
    function allocation(app) {
      if (app && app.type === "discount_code" && app.title && !active.has(key(app.title))) {
        active.set(key(app.title), { code: app.title, shipping: false });
      }
    }
    (cart.cart_level_discount_applications || []).forEach(allocation);
    (cart.items || []).forEach(function (item) {
      (item.line_level_discount_allocations || []).forEach(function (line) {
        allocation(line.discount_application);
      });
    });
    (cart.discount_codes || []).forEach(function (entry) {
      if (!entry || !entry.code) return;
      var id = key(entry.code);
      if (entry.applicable && !active.has(id)) active.set(id, { code: entry.code, shipping: true });
    });
    (cart.discount_codes || []).forEach(function (entry) {
      if (entry && entry.code && entry.applicable === false) active.delete(key(entry.code));
    });
    return active;
  }

  // The cart JSON can include shipping codes missing from the rendered section.
  function sync(host, cart, generation) {
    if (!cart || !Array.isArray(cart.discount_codes) || generation < host._renderedGeneration) return;
    var list = host.querySelector("[data-active-discounts]");
    var template = host.querySelector("[data-discount-template]");
    if (!list || !template) return;

    var active = collect(cart);
    var present = new Set();
    list.querySelectorAll("li[data-discount-code]").forEach(function (pill) {
      var id = key(pill.dataset.discountCode);
      var entry = active.get(id);
      if (pill.hasAttribute("data-shipping-pill") && (!entry || !entry.shipping)) pill.remove();
      else present.add(id);
    });
    var shipping = false;
    active.forEach(function (entry, id) {
      if (!entry.shipping) return;
      shipping = true;
      if (present.has(id)) return;
      var pill = template.content.querySelector("li").cloneNode(true);
      var button = pill.querySelector("[data-discount-remove]");
      pill.dataset.discountCode = button.dataset.discountCode = entry.code;
      pill.querySelector("[data-code-title]").textContent = entry.code;
      button.setAttribute("aria-label", button.getAttribute("aria-label") + entry.code);
      list.appendChild(pill);
    });
    list.hidden = !list.childElementCount;
    var notice = host.querySelector("[data-shipping-discount-notice]");
    if (notice && !shipping) notice.remove();
    if (!notice && shipping) list.after(template.content.querySelector("[data-shipping-discount-notice]").cloneNode(true));
  }

  function feedback(host, state, text) {
    var message = host.querySelector("[data-discount-message]");
    if (!message) return;
    message.textContent = text || "";
    if (state) message.dataset.state = state;
    else delete message.dataset.state;
  }

  window.ValorCartDiscounts = function (cartRequest, cartUrl, settleCartResponse) {
    function change(host, code, remove, sections) {
      if (!code || !code.trim()) return;
      var id = key(code);
      var form = host.querySelector("[data-discount-form]");
      var button = host.querySelector("[data-discount-apply]");
      if (button) button.disabled = true;
      feedback(host);
      host.setBusy(true);
      if (host.clearChangeErrors) host.clearChangeErrors();

      if (!pending) {
        codes = new Map();
        host.querySelectorAll("[data-active-discounts] li[data-discount-code]").forEach(function (pill) {
          var value = pill.dataset.discountCode;
          codes.set(key(value), value);
        });
      }
      pending += 1;
      var operation;
      var result;
      function request() {
        var next = new Map(codes);
        if (remove) next.delete(id);
        else if (!next.has(id)) next.set(id, code);
        var values = Array.from(next.values());
        if (window.ValorEvents) operation = window.ValorEvents.cartDiscountUpdate(host, { codes: values });
        return {
          method: "POST",
          headers: { "Content-Type": "application/json", Accept: "application/json" },
          body: JSON.stringify({ discount: values.join(","), sections: sections, sections_url: window.location.pathname }),
        };
      }
      function onResponse(response) {
        if (!response.ok) return;
        // Settle before the next request builds its body. A refusal must
        // never be retried implicitly by the next apply or removal.
        var active = collect(response.body);
        result = active.get(id);
        codes = new Map();
        active.forEach(function (entry, name) {
          codes.set(name, entry.code);
        });
      }
      return cartRequest(cartUrl("cart/update.js"), request, { mutation: true, onResponse: onResponse })
        .then(function (response) {
          var cart = settleCartResponse(operation, response);
          var gen = response.generation;
          if (gen < host._renderedGeneration) return;
          if (!remove && !result) {
            var invalid = form.dataset.discountInvalid;
            feedback(host, "error", invalid);
            if (host.announce) host.announce(invalid);
            return;
          }
          if (!host.applyCartResponse(cart, gen)) {
            return host.refreshSection ? host.refreshSection() : host.refresh();
          }
          if (!remove) {
            var input = host.querySelector("[data-discount-input]");
            if (input) input.value = "";
            if (!result.shipping) {
              var applied = form.dataset.discountApplied || "";
              feedback(host, "success", applied.split("__VALOR_CODE__").join(code));
            }
          }
          if (host.announce) host.announce(remove ? host.dataset.stringsDiscountRemoved : host.dataset.stringsDiscountAdded);
        })
        .catch(function (err) {
          if (operation && !err.cartResponseHandled) operation.fail(err);
          console.error("[Valor cart] discount update failed:", err);
          feedback(host, "error", form.dataset.discountError);
        })
        .finally(function () {
          pending -= 1;
          if (!pending) codes = null;
          if (button) button.disabled = false;
          host.setBusy(false);
        });
    }
    return { change: change, sync: sync };
  };
})();
