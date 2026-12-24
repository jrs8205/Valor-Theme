/* Valor Cart Drawer
 *
 * Native Shopify Cart API:
 *   POST /cart/add.js        — add an item (used by product forms)
 *   POST /cart/change.js     — change quantity by line item
 *   GET  /cart.js            — current cart state
 *   GET  /?section_id=cart-drawer  — re-render the drawer markup (fallback)
 *
 * Both the add-to-cart path and the per-line quantity-change path
 * use Shopify's "bundled section rendering" — the request includes a
 * sections=cart-drawer parameter, so the response carries the updated
 * drawer HTML in a single round trip. Renders are atomic; there's no
 * window in which the drawer markup, header bubble, and cart contents
 * can disagree.
 *
 * Cart-state broadcast: every mutation ends with one canonical
 * dispatch of the valor:cart:updated event whose detail is the full
 * cart object. Listeners (product-info in-cart label, etc.) read the
 * detail and don't fetch /cart.js themselves. /cart/change.js returns
 * the cart object inline, so the change path doesn't fetch /cart.js
 * at all; /cart/add.js doesn't, so the add path fetches /cart.js
 * exactly once on everyone's behalf.
 *
 * All cart endpoints are constructed with Shopify.routes.root via
 * cartUrl() so the theme works correctly across multilingual /
 * multi-market setups.
 *
 * Shopify standard storefront events (see storefront-events.js): every
 * cart change this file makes dispatches the matching shopify:cart:*
 * event through window.ValorEvents: lines-update for add / quantity /
 * remove, note-update, discount-update, and cart:view when the drawer
 * opens. refreshCartUI() is the single "the cart changed somewhere else"
 * entry point: Shopify.actions.updateCart and the back/forward-cache
 * restore both call it to re-render the drawer, the header count and
 * the cart page.
 *
 * Ordering: every cart request the theme makes (add, change, discount,
 * note, section refreshes and the /cart.js reads used for publishing, from
 * the drawer AND the cart page) goes through ONE serial queue,
 * cartRequest(). A request starts only after the previous one has
 * finished, so responses arrive in the order the server processed them and
 * a response can never be older than one that arrived before it. Each
 * queued request is tagged with a cart generation assigned inside the
 * queue (a mutation calls ValorEvents.cartMutated() when its response
 * arrives; a read takes the current generation when it starts), so
 * generation order equals server order.
 *
 * Freshness: every cart surface (header bubble, drawer markup, cart page
 * markup, the valor:cart:updated notification) remembers the generation it
 * shows and never moves back to an older one. With the queue this guards
 * against the remaining unordered sources: changes made outside the queue
 * (Shopify.actions.updateCart writes through the Storefront API, then
 * queues a refresh) and reads shared with the standard-events helper.
 * Reads for publishing go through one coalesced loop that reads again if
 * the generation moved during a read, so the latest state is always
 * published even when the newest change publishes nothing itself (a note).
 *
 * Line identity: a quantity change names its line by the AJAX key, and
 * Shopify can re-key lines when the cart changes (a discount that starts or
 * stops applying). The key is therefore settled when the request's turn in
 * the queue comes, against the newest cart state (changeLineRequest), never
 * by position; a key change is followed only for a line without an
 * identical twin on screen, and a removed line stays removed.
 */

(function () {
  if (window.ValorCartDrawer && window.ValorCartDrawer._initialized) return;

  var SECTION_ID = "cart-drawer";
  var CART_ICON_BUBBLE_SELECTOR = ".valor-header__cart";
  var CART_COUNT_SELECTOR = ".valor-cart-count";
  var addError = document.currentScript && document.currentScript.dataset.cartAddError;

  /* Locale-aware URL root. Falls back to '/' if Shopify global isn't
     loaded yet, which is fine for single-locale stores. */
  function routeRoot() {
    return (window.Shopify && window.Shopify.routes && window.Shopify.routes.root) || "/";
  }
  function cartUrl(path) {
    var root = routeRoot();
    if (root.charAt(root.length - 1) !== "/") root += "/";
    return root + path.replace(/^\//, "");
  }

  /* Standard-events helper (assets/storefront-events.js). Absent only if
     that script failed to load; every call site tolerates null. */
  function events() {
    return window.ValorEvents || null;
  }

  /* One /cart.js read shared with the standard-events helper, so a cart
     event resolving after an add and the drawer's own cart-state broadcast
     don't each fetch the cart. The helper scopes sharing to a cart
     "generation" (see cartMutated), so a read that started before a later
     mutation completed is never reused for it. */
  function fetchCartState() {
    var ev = events();
    if (ev && typeof ev.fetchCart === "function") return ev.fetchCart();
    return fetch(cartUrl("cart.js"), { credentials: "same-origin" }).then(function (r) {
      if (!r.ok) throw new Error("Cart request failed (" + r.status + ")");
      return r.json();
    });
  }

  /* Record that a cart mutation has completed (new cart generation).
     Returns the new generation. */
  function cartMutated() {
    var ev = events();
    if (ev && typeof ev.cartMutated === "function") return ev.cartMutated();
    return 0;
  }

  function cartGeneration() {
    var ev = events();
    return ev && typeof ev.cartGeneration === "function" ? ev.cartGeneration() : 0;
  }

  /* ----- Line identity across re-keying -----
     Shopify can give a line a new key when the cart changes: a discount that
     starts or stops applying re-keys the lines it touches. A quantity change
     is aimed at the line the buyer saw, so the key read from its row is
     checked against the newest cart state right before the request is sent,
     inside the queue (changeLineRequest): the line still has that key, or it
     was re-keyed, i.e. exactly one line with the same variant, selling plan
     and properties is in the cart now. A key change is followed only for a
     line that had no identical twin on screen: between identical lines (a
     discount split one variant) the next response may re-key the twin too,
     and new keys can't be told apart, so such a change is not sent and
     fails visibly, as before. A line this page removed stays removed. Never
     a position, and never a guess. */

  // Newest full cart a queued request returned: { items, generation }.
  var latestCart = null;
  // Keys of lines removed through changeLineRequest (the key the buyer saw
  // and the key sent for it), with the generation of the response that
  // confirmed the removal.
  var removedLines = Object.create(null);

  function rememberCart(cart, generation) {
    if (!cart || !Array.isArray(cart.items) || typeof cart.item_count !== "number") return;
    if (latestCart && latestCart.generation > generation) return;
    latestCart = { items: cart.items, generation: generation };
  }

  var HTML_ENTITIES = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'" };

  function decodeEntities(text) {
    if (typeof text !== "string" || text.indexOf("&") === -1) return text;
    return text.replace(/&(#x[0-9a-f]+|#\d+|amp|lt|gt|quot|apos);/gi, function (match, entity) {
      if (entity.charAt(0) !== "#") return HTML_ENTITIES[entity.toLowerCase()];
      var code = entity.charAt(1).toLowerCase() === "x" ? parseInt(entity.slice(2), 16) : parseInt(entity.slice(1), 10);
      return code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : match;
    });
  }

  /* The row's line item properties as { name: value }, matching the AJAX
     cart, or null when they can't be read. Liquid renders
     `item.properties | json` as [[name, value], …] with names and values
     already HTML-escaped; the AJAX cart has an object of raw strings. */
  function readLineProperties(row) {
    var parsed;
    try {
      parsed = JSON.parse(row.getAttribute("data-properties") || "null");
    } catch (e) {
      return null;
    }
    if (!parsed || typeof parsed !== "object") return null;
    var pairs = Array.isArray(parsed)
      ? parsed
      : Object.keys(parsed).map(function (name) {
          return [name, parsed[name]];
        });
    var properties = Object.create(null);
    for (var i = 0; i < pairs.length; i++) {
      if (!Array.isArray(pairs[i]) || pairs[i].length !== 2) return null;
      properties[decodeEntities(String(pairs[i][0]))] = decodeEntities(pairs[i][1]);
    }
    return properties;
  }

  function rowIdentity(row) {
    var plan = row.dataset.sellingPlanId;
    return {
      key: row.dataset.key,
      variant_id: row.dataset.variantId,
      properties: readLineProperties(row),
      selling_plan_allocation: plan ? { selling_plan: { id: plan } } : null,
    };
  }

  function lineTarget(row) {
    if (!row || !row.dataset.key) return null;
    var target = {
      key: row.dataset.key,
      variantId: row.dataset.variantId || "",
      sellingPlanId: row.dataset.sellingPlanId || "",
      properties: readLineProperties(row),
      generation: cartGeneration(),
    };
    var scope = row.closest("valor-cart-drawer, valor-cart-page") || row.parentNode;
    target.hasTwin = Array.from(scope.querySelectorAll("[data-cart-item]")).some(function (other) {
      return other !== row && isSameLine(rowIdentity(other), target);
    });
    return target;
  }

  function matchRow(rows, target) {
    var match = findLine(rows.map(rowIdentity), target);
    return match.key && rows.find(function (row) { return row.dataset.key === match.key; });
  }

  function propertyValue(value) {
    return typeof value === "string" ? value : JSON.stringify(value);
  }

  function isSameLine(item, target) {
    if (String(item.variant_id) !== target.variantId) return false;
    var allocation = item.selling_plan_allocation;
    var plan = allocation && allocation.selling_plan ? String(allocation.selling_plan.id) : "";
    if (plan !== target.sellingPlanId) return false;
    // A new key requires a complete identity, including readable properties.
    if (!target.properties) return false;
    var own = target.properties;
    var other = item.properties || {};
    var names = Object.keys(own);
    if (names.length !== Object.keys(other).length) return false;
    return names.every(function (name) {
      return (
        Object.prototype.hasOwnProperty.call(other, name) && propertyValue(own[name]) === propertyValue(other[name])
      );
    });
  }

  function hasLineKey(items, key) {
    return items.some(function (item) {
      return item.key === key;
    });
  }

  /* Where target's line is in items: { key } when found; { key: null,
     gone: true } when it no longer exists (removed by this page since the
     buyer saw it, or no line has its identity); { key: null, gone: false }
     when that can't be told (an identical twin was on screen, the row has no
     identity, or several lines match). */
  function findLine(items, target) {
    var removedAt = removedLines[target.key];
    if (removedAt !== undefined && removedAt > target.generation) return { key: null, gone: true };
    if (hasLineKey(items, target.key)) return { key: target.key, gone: false };
    if (!target.variantId || !target.properties || target.hasTwin) return { key: null, gone: false };
    var matches = items.filter(function (item) {
      return isSameLine(item, target);
    });
    if (matches.length === 1) return { key: matches[0].key, gone: false };
    return { key: null, gone: matches.length === 0 };
  }

  /* Resolves with findLine's answer for target against the newest cart.
     Call it inside a queued task (cartRequest's init function): every
     earlier change has then completed. Reads /cart.js only when the cart
     changed since the buyer saw the row and no newer full cart is known. */
  function resolveLine(target) {
    var now = cartGeneration();
    var known = latestCart && latestCart.generation === now ? latestCart.items : null;
    // The newest cart is known and either newer than the row or consistent with it.
    if (known && (target.generation < now || hasLineKey(known, target.key))) {
      return Promise.resolve(findLine(known, target));
    }
    // Nothing changed since the buyer saw the row.
    if (!known && target.generation === now) return Promise.resolve({ key: target.key, gone: false });
    return fetchCartState().then(function (cart) {
      rememberCart(cart, now);
      return findLine((cart && cart.items) || [], target);
    });
  }

  function isDeclineStatus(status) {
    var ev = events();
    if (ev && typeof ev.isDeclineStatus === "function") return ev.isDeclineStatus(status);
    status = Number(status) || 0;
    return status >= 400 && status < 500 && status !== 408 && status !== 429;
  }

  /* ----- Serial cart request queue (see "Ordering" above) -----
     enqueueCartRequest(task): task() runs after every previously queued
     task has settled; returns task()'s promise. A task must contain only
     the network request and its parsing, never await another queued
     request (that would deadlock); post-processing belongs in the caller's
     .then(). */
  var cartRequestTail = Promise.resolve();
  var inFlightCartRequests = 0;
  function enqueueCartRequest(task) {
    inFlightCartRequests += 1;
    var run = cartRequestTail.then(task, task);
    var settled = function () {
      inFlightCartRequests -= 1;
    };
    cartRequestTail = run.then(settled, settled);
    return run;
  }

  /* ----- Checkout waits for pending quantity saves -----
     A quantity edit saves through Ajax (immediately on the cart page, after
     a short debounce in the drawer). A checkout form post at the same time
     can cancel that save (iOS Safari), and a rejected quantity would then
     fail silently. So a Check out submit made while a cart request is
     queued or a debounced quantity edit is waiting is held: pending edits
     are flushed, the queue is awaited, and the submit is replayed only when
     every mutation in between succeeded. A rejected change keeps the buyer
     on the cart with its line error. */
  var failedCartMutations = 0;
  var pendingQuantityCommits = [];
  var IDLE_SETTLE_MS = 50;
  var IDLE_MAX_WAIT_MS = 15000;

  function addPendingQuantityCommit(commit) {
    if (pendingQuantityCommits.indexOf(commit) === -1) pendingQuantityCommits.push(commit);
  }

  function removePendingQuantityCommit(commit) {
    var index = pendingQuantityCommits.indexOf(commit);
    if (index !== -1) pendingQuantityCommits.splice(index, 1);
  }

  function flushPendingQuantityCommits() {
    var commits = pendingQuantityCommits.slice();
    pendingQuantityCommits.length = 0;
    commits.forEach(function (commit) {
      commit();
    });
  }

  function cartIsBusy() {
    return inFlightCartRequests > 0 || pendingQuantityCommits.length > 0;
  }

  /* Resolves with { failed, timedOut } once no cart request is queued and no
     quantity edit is waiting. failed counts mutations that did not succeed
     since the call. Post-processing may queue follow-up requests (a fallback
     section refresh), so idle must hold for IDLE_SETTLE_MS before resolving. */
  function whenCartIdle() {
    var startFailed = failedCartMutations;
    flushPendingQuantityCommits();
    return new Promise(function (resolve) {
      var done = false;
      var capTimer = null;
      var finish = function (timedOut) {
        if (done) return;
        done = true;
        clearTimeout(capTimer);
        resolve({ failed: failedCartMutations - startFailed, timedOut: timedOut });
      };
      // The cap runs on its own timer: a request that never settles must not
      // keep the buyer waiting, even though the queue below never resolves.
      capTimer = setTimeout(function () {
        finish(true);
      }, IDLE_MAX_WAIT_MS);
      (function check() {
        if (done) return;
        if (cartIsBusy()) {
          flushPendingQuantityCommits();
          cartRequestTail.then(function () {
            setTimeout(check, 0);
          });
          return;
        }
        setTimeout(function () {
          if (done) return;
          if (cartIsBusy()) {
            check();
            return;
          }
          finish(false);
        }, IDLE_SETTLE_MS);
      })();
    });
  }

  var checkoutWaiting = false;
  // Set for the one replayed submit, so it is not held again when the cart is
  // still busy (a save that never settled before the cap).
  var bypassCheckoutGate = false;
  function findCheckoutButton(form, submitter) {
    if (submitter && submitter.isConnected && submitter.form === form) return submitter;
    if (submitter && submitter.id) {
      var byId = document.getElementById(submitter.id);
      if (byId && byId.form === form) return byId;
    }
    var inside = form.querySelector('[type="submit"][name="checkout"]');
    if (inside) return inside;
    return form.id ? document.querySelector('[type="submit"][name="checkout"][form="' + form.id + '"]') : null;
  }

  document.addEventListener(
    "submit",
    function (event) {
      var submitter = event.submitter;
      if (event.defaultPrevented || !submitter || submitter.name !== "checkout") return;
      if (bypassCheckoutGate) {
        bypassCheckoutGate = false;
        return;
      }
      if (!checkoutWaiting && !cartIsBusy()) return;
      event.preventDefault();
      if (checkoutWaiting) return;
      checkoutWaiting = true;
      var form = event.target;
      var formId = form.id;
      submitter.setAttribute("aria-disabled", "true");
      whenCartIdle().then(function (result) {
        checkoutWaiting = false;
        submitter.removeAttribute("aria-disabled");
        if (result.failed > 0) return;
        // A save re-renders the cart, so the form and button may be new nodes.
        var liveForm = form.isConnected ? form : formId ? document.getElementById(formId) : null;
        if (!liveForm) return;
        var button = findCheckoutButton(liveForm, submitter);
        if (!button) return;
        bypassCheckoutGate = true;
        try {
          if (typeof liveForm.requestSubmit === "function") liveForm.requestSubmit(button);
          else button.click();
        } finally {
          // requestSubmit dispatches submit synchronously; never let the
          // bypass outlive this replay (e.g. when validation stops it).
          bypassCheckoutGate = false;
        }
      });
    },
    true,
  );

  var discounts = window.ValorCartDiscounts && window.ValorCartDiscounts(cartRequest, cartUrl);

  /* A JSON cart request through the queue. Resolves with
     { ok, status, body, generation }. options.mutation: the request changes
     the cart, so a 2xx or a decline (a 422 may still have changed it, e.g. a
     partial add) starts a new generation when the response arrives, inside
     the queue; otherwise the generation current at the start is used.
     init may be a function, called when the request's turn comes, that
     returns the init (or a promise of it). It may instead give null (the
     change can't be sent: a mutation counts as failed) or NOTHING_TO_SEND
     (the change already holds); then nothing is sent and the result is
     { ok: false, skipped: true, failed }. options.onResponse(result), if
     given, runs inside the queue as soon as a response is parsed. Rejects
     on a network error or a non-JSON body. */
  var NOTHING_TO_SEND = {};

  function cartRequest(url, init, options) {
    var mutation = !!(options && options.mutation);
    return enqueueCartRequest(function () {
      var startGeneration = cartGeneration();
      // A failed mutation is counted only once the whole response is in (or
      // the request/body read failed), so a Check out tap that lands between
      // the headers and the body still sees the failure (whenCartIdle).
      var countFailure = function (error) {
        if (mutation) failedCartMutations += 1;
        throw error;
      };
      var send = function (requestInit) {
        if (!requestInit || requestInit === NOTHING_TO_SEND) {
          var failed = requestInit !== NOTHING_TO_SEND;
          if (mutation && failed) failedCartMutations += 1;
          return { ok: false, status: 0, body: null, skipped: true, failed: failed, generation: startGeneration };
        }
        return fetch(url, requestInit).then(function (r) {
          return r.json().then(function (body) {
            if (mutation && !r.ok) failedCartMutations += 1;
            var changed = mutation && (r.ok || isDeclineStatus(r.status));
            var generation = changed ? cartMutated() : startGeneration;
            if (r.ok) rememberCart(body, generation);
            var result = { ok: r.ok, status: r.status, body: body, generation: generation };
            if (options && typeof options.onResponse === "function") options.onResponse(result);
            return result;
          }, countFailure);
        }, countFailure);
      };
      if (typeof init !== "function") return send(init);
      return Promise.resolve().then(init).then(send, countFailure);
    });
  }

  /* POST /cart/change.js setting target's line (lineTarget) to quantity,
     with the key settled when the request's turn in the queue comes
     (resolveLine). Resolves like cartRequest; when nothing was sent,
     result.skipped is set and result.failed says whether the change was
     lost (false for a removal whose line is already gone). result.key (or
     error.lineKey on a rejection) is the key the request was sent with,
     which differs from target.key when the line was re-keyed. sections: the
     section ids to render into the response. */
  function changeLineRequest(target, quantity, sections) {
    var sentKey = null;
    var request = cartRequest(
      cartUrl("cart/change.js"),
      function () {
        return resolveLine(target).then(function (line) {
          if (!line.key) return quantity === 0 && line.gone ? NOTHING_TO_SEND : null;
          sentKey = line.key;
          return {
            method: "POST",
            headers: { "Content-Type": "application/json", Accept: "application/json" },
            body: JSON.stringify({
              id: line.key,
              quantity: quantity,
              sections: sections,
              sections_url: window.location.pathname,
            }),
          };
        });
      },
      {
        mutation: true,
        // Recorded inside the queue, so the next request already knows,
        // under the key the buyer saw as well as the key that was sent.
        onResponse: function (result) {
          if (!result.ok || quantity !== 0 || !sentKey) return;
          removedLines[target.key] = result.generation;
          removedLines[sentKey] = result.generation;
        },
      },
    );
    return request.then(
      function (result) {
        result.key = sentKey;
        return result;
      },
      function (error) {
        if (error && typeof error === "object") error.lineKey = sentKey;
        throw error;
      },
    );
  }

  /* A section-rendering request through the queue. Resolves with
     { ok, status, html, generation } (generation = the one current when the
     request started, i.e. after every earlier queued change). onStart, if
     given, is called with that generation the moment the request starts. */
  function cartSectionRequest(url, onStart) {
    return enqueueCartRequest(function () {
      var startGeneration = cartGeneration();
      if (typeof onStart === "function") onStart(startGeneration);
      return fetch(url).then(function (r) {
        return r.text().then(function (html) {
          return { ok: r.ok, status: r.status, html: html, generation: startGeneration };
        });
      });
    });
  }

  /* Highest cart generation each surface currently shows. */
  var shownGeneration = { bubble: -1, published: -1 };

  function generationOf(generation) {
    return typeof generation === "number" ? generation : cartGeneration();
  }

  /* Header cart icon bubble + screen-reader label. Module-level so the
     drawer, the cart page, the no-drawer refresh path and the bfcache
     restore share it. Ignores data older than what the bubble shows. */
  function updateCartBubble(cart, generation) {
    if (!cart) return false;
    var gen = generationOf(generation);
    if (gen < shownGeneration.bubble) return false;
    shownGeneration.bubble = gen;
    var cartLink = document.querySelector(CART_ICON_BUBBLE_SELECTOR);
    if (!cartLink) return true;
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

    // Keep the screen-reader cart label ("Cart (N)") in sync with the
    // visible bubble after drawer mutations.
    if (hiddenText) {
      var template = hiddenText.dataset.template;
      if (template) {
        hiddenText.textContent = template.replaceAll("[count]", count);
      }
    }
    return true;
  }

  /* The single place valor:cart:updated is dispatched (the cart page
     publishes through it too). Drops a cart older than the last published
     one, so listeners (product-info, the cart page) never see the cart go
     backwards. `source` is attached to the event as event.valorSource so a
     component can recognise, and skip, its own notification. */
  function publishCartState(cart, generation, source) {
    if (!cart) return false;
    var gen = generationOf(generation);
    if (gen < shownGeneration.published) return false;
    shownGeneration.published = gen;
    updateCartBubble(cart, gen);
    var event = new CustomEvent("valor:cart:updated", { detail: cart });
    if (source) event.valorSource = source;
    document.dispatchEvent(event);
    return true;
  }

  /* Read /cart.js and publish it, coalesced: concurrent callers share one
     loop. Each pass records the generation before its read and publishes
     the snapshot under it (so it is dropped if something newer was already
     published); if a mutation completed during the read, the snapshot may
     not include it and that mutation may publish nothing itself, so the
     loop reads again. It ends once a read saw no newer mutation, i.e. it
     only continues while mutations keep completing. Resolves with the last
     snapshot; rejects if a read fails. */
  var serverPublish = null;
  function publishFromServer() {
    if (serverPublish) return serverPublish;
    var pass = function () {
      var gen;
      return enqueueCartRequest(function () {
        gen = cartGeneration();
        return fetchCartState();
      }).then(function (cart) {
        publishCartState(cart, gen);
        if (gen !== cartGeneration()) return pass();
        return cart;
      });
    };
    var run = pass();
    serverPublish = run;
    var clear = function () {
      if (serverPublish === run) serverPublish = null;
    };
    run.then(clear, clear);
    return run;
  }

  /* Re-sync every cart surface after a change that happened outside the
     theme's own request/response (Shopify.actions.updateCart, a partially
     applied add, a back/forward-cache restore). Starts a new cart
     generation, then: with the drawer on the page, its refresh() re-renders
     the drawer, updates the bubble and broadcasts valor:cart:updated (which
     the cart page and product-info react to); without the drawer, it reads
     the cart and does the bubble + broadcast directly.
     options.strict: reject when any part of the refresh fails, instead of
     tolerating a failed cart-state read (used by the updateCart action so
     it can fall back to a reload rather than report a stale UI). */
  function refreshCartUI(options) {
    var strict = !!(options && options.strict);
    cartMutated();

    // On /cart the visible cart-page section is refreshed and AWAITED here.
    // Its own valor:cart:updated listener may already have started a
    // refresh for this generation; refreshSection() coalesces onto it, and
    // every render is generation-guarded, so overlapping refreshes can't
    // leave older markup on screen.
    var page = document.querySelector("valor-cart-page");
    var hasPage = !!(page && typeof page.refreshSection === "function");

    var drawer = document.querySelector("valor-cart-drawer");
    var surfaces =
      drawer && typeof drawer.refresh === "function" ? drawer.refresh({ strict: strict }) : publishFromServer();

    return surfaces
      .then(
        function (cart) {
          return { cart: cart };
        },
        function (error) {
          // Strict: stop and report. Otherwise still bring the page up to date.
          if (strict) throw error;
          return { error: error };
        },
      )
      .then(function (state) {
        if (!hasPage) return state;
        return page.refreshSection({ strict: strict }).then(function () {
          return state;
        });
      })
      .then(function (state) {
        if (state.error) throw state.error;
        return state.cart;
      });
  }

  /* ----- <valor-cart-drawer> custom element ----- */
  if (window.ValorCartSurface && !customElements.get("valor-cart-drawer")) {
    customElements.define(
      "valor-cart-drawer",
      class ValorCartDrawer extends window.ValorCartSurface {
        connectedCallback() {
          this.connectCart({ cartRequest, cartUrl, lineTarget, matchRow, changeLineRequest, discounts });
          if (!this._drafts) {
            this._drafts = new Set();
            this._bindControls();
            this.bindQuantityControls();
          }
          this._listeners = new AbortController();
          if (!this.canOpen()) return;
          var options = { signal: this._listeners.signal };
          this.markCartIcon();
          var self = this;
          document.addEventListener("click", function (event) {
            var link = event.target.closest(CART_ICON_BUBBLE_SELECTOR);
            if (!link || !self.canOpen()) return;
            event.preventDefault();
            self.open(link);
          }, options);
          document.addEventListener("keydown", function (event) {
            if (event.key === " " && event.target.matches(CART_ICON_BUBBLE_SELECTOR) && self.canOpen()) {
              event.preventDefault();
              self.open(event.target);
            }
          }, options);
          document.addEventListener("valor:cart:added", function (event) {
            var opener = event.valorOpener || document.activeElement;
            if (self.renderFromSections(event.detail && event.detail.sections, cartGeneration())) {
              self.open(opener);
              self._broadcastCartState();
              return;
            }
            self.refresh().then(function () {
              if (!options.signal.aborted) self.open(opener);
            }).catch(function (error) {
              console.error("[Valor cart] drawer refresh failed:", error);
              if (!options.signal.aborted) {
                self.open(opener);
                self.showChangeError(null, self.dataset.stringsErrorGeneric);
              }
            });
          }, options);
        }

        markCartIcon() {
          var icon = document.querySelector(CART_ICON_BUBBLE_SELECTOR);
          if (icon) {
            icon.setAttribute("role", "button");
            icon.setAttribute("aria-haspopup", "dialog");
            icon.setAttribute("aria-controls", this.id);
          }
        }

        disconnectedCallback() {
          this._listeners.abort();
          clearTimeout(this._hide);
          if (this.hasAttribute("data-open")) this.close(!!window.ValorEditor);
          this.hidden = true;
        }

        _bindControls() {
          var self = this;
          this.addEventListener("click", function (event) {
            if (event.target.closest("[data-cart-drawer-close]")) {
              event.preventDefault();
              self.close();
              return;
            }
            var button = event.target.closest("[data-discount-remove]");
            if (button) self.removeDiscount(button.dataset.discountCode);
            if (event.target.closest("[data-discount-apply]")) self.applyDiscount();
          });
          this.dialog.addEventListener("cancel", function (event) {
            event.preventDefault();
            self.close();
          });
          this.addEventListener("keydown", function (event) {
            if (event.key === "Escape" && self.dialog.open) {
              event.preventDefault();
              self.close();
              return;
            }
            if (event.key === "Enter" && event.target.matches("[data-discount-input]")) {
              event.preventDefault();
              self.applyDiscount();
            }
            if (event.key !== "Tab" || !self.dialog.open || self._passive) return;
            var stops = Array.from(self.dialog.querySelectorAll("a[href], button, input, textarea, select, summary, [tabindex]"))
              .filter(function (el) {
                return el.tabIndex >= 0 && !el.disabled && !el.closest("[inert]") && el.getClientRects().length;
              });
            var first = stops[0];
            var last = stops[stops.length - 1];
            if (first && (event.target === self.dialog || event.target === (event.shiftKey ? first : last))) {
              event.preventDefault();
              (event.shiftKey ? last : first).focus();
            }
          });
        }

        canOpen() {
          return this.isConnected && this.dialog && typeof this.dialog.showModal === "function";
        }

        open(opener) {
          if (!this.canOpen() || this.dialog.open) return;
          var mobile = document.getElementById("MobileDrawer");
          if (mobile && mobile.hasAttribute("data-open")) {
            var toggle = document.querySelector("[data-drawer-toggle]");
            if (toggle) toggle.click();
          }
          this._opener = opener || document.activeElement;
          document.dispatchEvent(new CustomEvent("valor:overlay:open", { detail: { overlay: "cart-drawer" } }));
          this.showPanel(false);
          document.body.classList.add("valor-cart-drawer-open");
          var close = this.querySelector(".valor-cart-drawer__close");
          if (close) close.focus({ preventScroll: true });
          var view = this.querySelector("valor-view-event[data-cart-view]");
          try {
            if (view && view.dispatchViewEvent) view.dispatchViewEvent();
          } catch (error) {
            console.error("[Valor cart] view event failed:", error);
          }
        }

        showPanel(passive) {
          clearTimeout(this._hide);
          this.hidden = false;
          this.inert = false;
          this._passive = passive;
          if (passive) {
            this.dialog.open = true;
          } else {
            this.dialog.showModal();
            // Reset here so WebKit lays out the closed position before the slide starts.
            this.dialog.querySelector("aside").scrollTop = 0;
          }
          this.setAttribute("data-open", "");
        }

        close(quiet) {
          if (!quiet && !this.hasAttribute("data-open")) return;
          this.removeAttribute("data-open");
          document.body.classList.remove("valor-cart-drawer-open");
          var opener = this._opener;
          this._opener = null;
          if (this._passive || quiet) {
            this.hidden = true;
            this.inert = true;
            // Detaching releases the modal without close() focusing the old opener.
            if (this.dialog.open && !this._passive) {
              this.dialog.remove();
              this.append(this.dialog);
            }
            this.dialog.open = false;
            return;
          }
          this.dialog.close();
          this.inert = true;
          if (opener && opener.isConnected && opener !== document.body && !opener.disabled && opener.getClientRects().length)
            opener.focus({ preventScroll: true });
          if (!opener || opener === document.body || document.activeElement !== opener) {
            var icon = document.querySelector(CART_ICON_BUBBLE_SELECTOR);
            if (icon) icon.focus({ preventScroll: true });
          }
          if (!this.isConnected || matchMedia("(prefers-reduced-motion: reduce)").matches) this.hidden = true;
          else {
            var self = this;
            this._hide = setTimeout(function () { self.hidden = true; }, 250);
          }
        }

        /* Clamp a desired quantity to the line's quantity rule (min / max /
           increment), read from data-min/data-max/data-step on the input.
           A desired value of 0 (or less) means "remove" and is preserved so
           the customer can always empty a line. Mirrors the enforcement the
           cart page already does via quantity-input.js, so case-pack /
           wholesale products (e.g. min 6, step 6) behave the same in the
           drawer as on the cart page. */
        clampQuantity(input, desired) {
          if (!desired || desired <= 0) return 0;
          var min = parseInt(input.dataset.min, 10);
          if (isNaN(min) || min < 1) min = 1;
          var step = parseInt(input.dataset.step, 10);
          if (isNaN(step) || step < 1) step = 1;
          var max = parseInt(input.dataset.max, 10);
          var hasMax = !isNaN(max) && max > 0;
          if (desired < min) desired = min;
          var steps = Math.round((desired - min) / step);
          desired = min + steps * step;
          if (desired < min) desired = min;
          if (hasMax && desired > max) {
            desired = min + Math.floor((max - min) / step) * step;
          }
          return desired;
        }

        bindQuantityControls() {
          var self = this;

          // +/- buttons — step by the variant's increment and respect min/max.
          this.querySelectorAll("[data-qty-change]").forEach(function (btn) {
            btn.addEventListener("click", function () {
              var line = parseInt(btn.dataset.line, 10);
              var direction = parseInt(btn.dataset.direction, 10);
              var input = self.querySelector('[data-qty-input][data-line="' + line + '"]');
              if (!input) return;
              if (input._draft) input._draft.cancel();
              var step = parseInt(input.dataset.step, 10);
              if (isNaN(step) || step < 1) step = 1;
              var min = parseInt(input.dataset.min, 10);
              if (isNaN(min) || min < 1) min = 1;
              var raw = parseInt(input.value, 10);
              if (isNaN(raw)) raw = 0;
              var desired = raw + direction * step;
              // Stepping below the rule minimum removes the line.
              if (direction < 0 && desired < min) desired = 0;
              self.changeLine(line, self.clampQuantity(input, desired));
            });
          });

          // The edit belongs to the original target even if a redraw supplies
          // a new input before its timer fires.
          this.querySelectorAll("[data-qty-input]").forEach(function (input) {
            input.addEventListener("input", function () {
              if (input._draft) input._draft.cancel();
              var draft = { input: input, target: lineTarget(input.closest("[data-cart-item]")) };
              draft.cancel = function () {
                clearTimeout(draft.timer);
                removePendingQuantityCommit(draft.commit);
                self._drafts.delete(draft);
                delete draft.input._draft;
              };
              draft.commit = function () {
                if (!self._drafts.has(draft)) return;
                draft.cancel();
                var field = draft.input;
                self.changeLine(Number(field.dataset.line), self.clampQuantity(field, parseInt(field.value, 10)), draft.target);
              };
              input._draft = draft;
              self._drafts.add(draft);
              draft.timer = setTimeout(draft.commit, 500);
              addPendingQuantityCommit(draft.commit);
            });
            input.addEventListener("keydown", function (event) {
              if (event.key !== "Enter") return;
              event.preventDefault();
              if (input._draft) input._draft.commit();
            });
          });

          // Remove button
          this.querySelectorAll("[data-line-remove]").forEach(function (btn) {
            btn.addEventListener("click", function () {
              var line = parseInt(btn.dataset.line, 10);
              var input = btn.closest("[data-cart-item]").querySelector("[data-qty-input]");
              if (input && input._draft) input._draft.cancel();
              self.changeLine(line, 0);
            });
          });
        }

        getSectionsToRender() {
          return SECTION_ID;
        }

        applyCartResponse(cart, gen) {
          if (!cart || !cart.sections || !this.renderFromSections(cart.sections, gen)) return false;
          if (discounts) discounts.sync(this, cart, gen);
          this.updateCartCount(cart, gen);
          this._broadcastCartState(cart, false, gen);
          this.setBusy(false);
          return true;
        }

        applyDiscount() {
          var input = this.querySelector("[data-discount-input]");
          if (input && discounts) return discounts.change(this, input.value.trim(), false, SECTION_ID);
        }

        removeDiscount(code) {
          if (discounts) return discounts.change(this, code, true, SECTION_ID);
        }

        // Bundled and individually fetched sections use the same guard.
        // Keep the modal, its return target and its live region connected.
        renderFromSections(sections, generation) {
          var html = sections && sections[SECTION_ID];
          if (typeof html !== "string" || !this.isConnected) return false;
          var fresh = new DOMParser().parseFromString(html, "text/html").getElementById(this.id);
          var incoming = fresh && fresh.querySelector("dialog > aside");
          if (!incoming) return false;
          var gen = generationOf(generation);
          if (gen < this._renderedGeneration) return true;
          var state = this.beforeRender(fresh, gen);
          var panel = this.dialog.querySelector("aside");
          var scroll = panel.scrollTop;
          panel.replaceWith(incoming);
          this.bindQuantityControls();
          var self = this;
          this._drafts.forEach(function (draft) {
            var row = self.rowFor(draft.target);
            var field = row && row.querySelector("[data-qty-input]");
            if (field) {
              field.value = draft.input.value;
              field._draft = draft;
              draft.input = field;
            }
          });
          this.afterRender(state);
          incoming.scrollTop = scroll;
          if (this.dialog.open && incoming.contains(document.activeElement))
            document.activeElement.scrollIntoView({ block: "nearest" });
          var count = fresh.dataset.cartItemCount;
          if (count != null) this.updateCartCount({ item_count: Number(count) || 0 }, gen);
          return true;
        }

        /* Single canonical cart-state broadcast point.

           When a fresh cart object is already in hand — e.g. /cart/change.js
           returns the cart inline — pass it directly and we just dispatch.
           When it isn't (the /cart/add.js response only carries the added
           item), call this with no argument and we fetch /cart.js once
           on behalf of every listener.

           The result reaches product-info, featured-product, etc. via
           the valor:cart:updated event detail, so individual components
           don't need their own /cart.js fetch after a cart mutation. */
        _broadcastCartState(cart, strict, generation) {
          if (cart) {
            publishCartState(cart, generation);
            return Promise.resolve(cart);
          }
          // No cart in hand: read and publish through the coalesced,
          // generation-guarded loop (see publishFromServer).
          var read = publishFromServer();
          if (strict) return read;
          return read.catch(function (error) {
            console.error("[Valor cart] drawer cart read failed:", error);
          });
        }

        // A missing drawer in a page response needs just its markup.
        // The page already publishes the accepted cart.
        loadSection() {
          var self = this;
          return cartSectionRequest(cartUrl("?section_id=" + SECTION_ID)).then(function (res) {
            if (!res.ok) throw new Error("Cart drawer section request failed (" + res.status + ")");
            if (!self.renderFromSections({ [SECTION_ID]: res.html }, res.generation))
              throw new Error("Cart drawer markup missing from section response");
          });
        }

        refresh(options) {
          var self = this;
          return this.loadSection()
            .then(function () {
              return self._broadcastCartState(undefined, options && options.strict);
            })
            .finally(function () {
              self.setBusy(false);
            });
        }

        updateCartCount(cart, generation) {
          updateCartBubble(cart, generation);
        }
      },
    );
  }

  /* ----- Product form interception -----
     Catch any submit on a form whose action posts to /cart/add and
     route it through the AJAX cart-add endpoint with bundled section
     rendering. Shopify returns the freshly rendered drawer HTML in
     the same response, which the cart drawer applies atomically.

     For known errors (out of stock, sold out, etc.) we show the
     server-supplied message inline below the buy button rather than
     falling back to the native form submit — that would dump the
     customer on the error page and lose context. Network errors
     still fall back, since the AJAX path can't reach the server. */
  document.addEventListener("submit", function (event) {
    var form = event.target;
    if (!form.matches || !form.matches('form[action*="/cart/add"]')) return;
    if (form.hasAttribute("data-no-ajax")) return;

    event.preventDefault();

    var submitBtn = event.submitter || form.querySelector('[type="submit"]');
    var stickyAtc = submitBtn && submitBtn.closest ? submitBtn.closest("[data-sticky-atc]") : null;
    var stickyErrorEl = stickyAtc ? stickyAtc.querySelector("[data-sticky-cart-error]") : null;

    // Clear any previous error from a prior submit
    var errorEl = form.querySelector("[data-cart-error]");
    if (errorEl) {
      errorEl.textContent = "";
      errorEl.hidden = true;
    }
    if (stickyErrorEl) {
      stickyErrorEl.textContent = "";
      stickyErrorEl.hidden = true;
    }

    var formData = new FormData(form);

    // shopify:cart:lines-update (action "add"), dispatched from the form so
    // it bubbles through the product element the buyer is using.
    var ev = events();
    var addVariantId = formData.get("id");
    var addQuantity = parseInt(formData.get("quantity"), 10);
    var linesOp = ev
      ? ev.cartLinesUpdate(form, {
          action: "add",
          context: "product",
          lines: addVariantId
            ? [{ merchandiseId: String(addVariantId), quantity: addQuantity > 0 ? addQuantity : 1 }]
            : [],
        })
      : null;

    // Bundled section rendering: ask Shopify to include the rendered
    // cart-drawer HTML in the response so we don't need a follow-up fetch.
    formData.append("sections", SECTION_ID);
    formData.append("sections_url", window.location.pathname);

    if (submitBtn) submitBtn.setAttribute("aria-busy", "true");

    cartRequest(
      cartUrl("cart/add.js"),
      {
        method: "POST",
        headers: { Accept: "application/json", "X-Requested-With": "XMLHttpRequest" },
        body: formData,
      },
      { mutation: true },
    )
      .then(function (res) {
        if (submitBtn) submitBtn.removeAttribute("aria-busy");
        if (!res.ok) {
          // Shopify returns { status, message, description } on error.
          var msg = (res.body && (res.body.description || res.body.message)) || addError;
          var declined = isDeclineStatus(res.status);
          if (declined) {
            // The cart declined the add (sold out, quantity rule, …). It
            // may still have changed: "Only 50 items were added to your
            // cart due to availability" is a 422 after a PARTIAL add. Start
            // a new cart generation (refreshCartUI does) and re-sync the
            // drawer, the header count and product-info without opening
            // the drawer.
            refreshCartUI().catch(function (err) {
              console.error("[Valor cart] refresh after declined add failed:", err);
            });
          }
          // Declined → resolve the event with userErrors (not a
          // shopify:cart:error); server/throttling failure → reject + error.
          if (linesOp) linesOp.settle(res.status, res.body);
          document.dispatchEvent(
            new CustomEvent("valor:product-form:error", {
              detail: { form: form, body: res.body },
            }),
          );
          if (errorEl) {
            // The sticky and main controls display the same failure.
            // Only the control that submitted the form announces it.
            if (stickyErrorEl) errorEl.removeAttribute("role");
            else errorEl.setAttribute("role", "alert");
            errorEl.textContent = msg;
            errorEl.hidden = false;
          }
          if (stickyErrorEl) {
            stickyErrorEl.textContent = msg;
            stickyErrorEl.hidden = false;
          }
          if (!errorEl && !stickyErrorEl) {
            // No inline target — log only. The customer stays on the
            // page with no visible change, which is unfortunate but
            // better than reloading into Shopify's default error page.
            console.error("[Valor cart] add failed:", msg);
          }
          return;
        }
        // (The new cart generation was started inside the queue when the
        // response arrived; see cartRequest.)
        var added = new CustomEvent("valor:cart:added", { detail: res.body });
        added.valorOpener = submitBtn;
        document.dispatchEvent(added);
        // /cart/add.js returns the added item, not the cart; resolve from
        // /cart.js (shared with the drawer's cart-state broadcast above,
        // which belongs to the same cart generation).
        if (linesOp) linesOp.resolveFromServer();
        document.dispatchEvent(
          new CustomEvent("valor:product-form:success", {
            detail: { form: form, body: res.body },
          }),
        );

        // Use the ordinary cart destination when there is no usable dialog.
        var drawer = document.querySelector("valor-cart-drawer");
        if (!drawer || !drawer.canOpen || !drawer.canOpen()) {
          window.location = cartUrl("cart");
        }
      })
      .catch(function (err) {
        if (submitBtn) submitBtn.removeAttribute("aria-busy");
        console.error("[Valor cart] add network error:", err);
        if (linesOp) linesOp.fail(err);
        // Network failures degrade gracefully to a normal form submit
        // so the customer can still complete the purchase even if the
        // AJAX path is broken (proxy issue, lost connection, etc.).
        form.setAttribute("data-no-ajax", "");
        form.submit();
      });
  });

  /* ----- Back / forward cache restore -----
     A page restored with the Back button replays a frozen DOM, so the
     drawer, the header count and the cart page would keep showing the
     cart as it was before the buyer navigated away. Two channels:
       - event.persisted: a true bfcache restore (Safari, Firefox, Chrome
         when the page is eligible);
       - navigation type "back_forward": Chrome rebuilt the document from
         the HTTP disk cache instead (persisted is false, markup is stale).
     Ordinary page views match neither, so no extra request is made. */
  window.addEventListener("pageshow", function (event) {
    var navigationType;
    try {
      var entry =
        window.performance && typeof window.performance.getEntriesByType === "function"
          ? window.performance.getEntriesByType("navigation")[0]
          : null;
      navigationType = entry && entry.type;
    } catch (e) {
      navigationType = undefined;
    }
    if (!event.persisted && navigationType !== "back_forward") return;
    // Keep the drawer visible until navigation commits. Dismiss it quietly on return.
    var drawer = document.querySelector("valor-cart-drawer");
    if (drawer && drawer.close) drawer.close(true);
    refreshCartUI().catch(function (err) {
      console.error("[Valor cart] back/forward refresh failed:", err);
    });
  });

  window.ValorCartDrawer = {
    _initialized: true,
    refreshCartUI: refreshCartUI,
    updateCartBubble: updateCartBubble,
    publishCartState: publishCartState,
    cartRequest: cartRequest,
    lineTarget: lineTarget,
    matchRow: matchRow,
    changeLineRequest: changeLineRequest,
    cartSectionRequest: cartSectionRequest,
    whenCartIdle: whenCartIdle,
  };
})();
