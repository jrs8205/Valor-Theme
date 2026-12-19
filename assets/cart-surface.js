/* Cart controls that survive section replacement. The page and the dialog
   supply their own section ids and rendering paths. */
(function () {
  "use strict";

  const ROW = "[data-cart-item]";
  const NOTE = "[data-cart-note]";
  const CODE = "[data-discount-input]";
  const REMOVE_CODE = "[data-discount-remove]";
  const QUANTITY = "[data-quantity-field], [data-qty-input]";
  const controls = [
    QUANTITY, "[data-line-remove]", "[data-quantity-minus], [data-direction='-1']",
    "[data-quantity-plus], [data-direction='1']", ".valor-cart-item__title", "summary",
    NOTE, CODE, "[data-discount-apply]", "[name=checkout]", ".valor-cart-drawer__ctas a",
    ".valor-cart-drawer__close", ".valor-cart__continue-shopping", ".valor-cart-empty a",
    ".valor-cart-login a", ".valor-cart-tax a", ".valor-cart-drawer__login-inline a",
  ];

  function errorText(el, message) {
    if (!el) return;
    el.querySelector("small").textContent = message;
    if (message) el.dataset.hasError = "true";
    else el.removeAttribute("data-has-error");
  }

  function buttonKey(button) {
    return ValorCartSurface.discountKey(button.dataset.discountCode);
  }

  function hasDraft(field) {
    return field && field.value !== field.defaultValue;
  }

  function selection(field) {
    return field && [field.value, field.selectionStart, field.selectionEnd, field.selectionDirection];
  }

  function restore(field, saved) {
    if (!field || !saved) return;
    field.value = saved[0];
    if (saved[1] != null) field.setSelectionRange(saved[1], saved[2], saved[3]);
  }

  window.ValorCartSurface = class extends HTMLElement {
    static discountKey(code) {
      return code.trim().toLowerCase();
    }

    connectCart(api) {
      this.api = api;
      this._repeat = null;
      this.dialog = this.querySelector("dialog.valor-cart-drawer__dialog");
      this.liveRegion = this.querySelector("[data-cart-live-region]");
      if (this._cartBound) return;
      this._cartBound = true;
      // Shipping-only codes may be present only in the initial cart JSON.
      if (api.discounts) {
        api.cartRequest(api.cartUrl("cart.js"), { credentials: "same-origin" })
          .then((response) => {
            if (!response.ok) throw new Error("Cart read failed (" + response.status + ")");
            api.discounts.sync(this, response.body, response.generation);
          })
          .catch((error) => console.error("[Valor cart] discount sync failed:", error));
      }
      this.addEventListener("change", (event) => {
        if (this._rendering) return;
        if (this._restoredDraft === event.target) this._restoredDraft = null;
        if (event.target.matches(NOTE) && hasDraft(event.target)) this.updateNote(event.target.value);
      });
      // A restored value set by script gets no native change on blur
      // unless the buyer edits it again.
      this.addEventListener("focusout", (event) => {
        if (!this._rendering && this._restoredDraft === event.target)
          event.target.dispatchEvent(new Event("change", { bubbles: true }));
      });
    }

    // Only the section owns these attributes. Open state, busy state and
    // external attributes belong to the live host.
    beforeRender(fresh, generation) {
      this._rendering = true;
      this._restoredDraft = null;
      this._renderedGeneration = generation;
      for (const attr of fresh.attributes) {
        if (attr.name.startsWith("data-strings-") || ["class", "style", "data-cart-item-count"].includes(attr.name))
          this.setAttribute(attr.name, attr.value);
      }
      if (!fresh.hasAttribute("style")) this.removeAttribute("style");
      const active = document.activeElement;
      const note = this.querySelector(NOTE);
      // A shipping pill may return only when the JSON supplements the new section.
      const buttons = Array.from(this.querySelectorAll(REMOVE_CODE));
      const keys = buttons.map(buttonKey);
      this._codesBeforeRender = new Set(keys);
      const state = {
        noteOpen: note?.closest("details")?.open,
        note: selection(note),
        draft: hasDraft(note),
        code: selection(this.querySelector(CODE)),
      };
      if (!this.contains(active) || active.closest("[data-cart-block]")) return state;
      const row = active.closest(ROW);
      if (row) {
        state.line = this.api.lineTarget(row);
        state.expanded = active.closest("details")?.open;
        state.neighbors = [row.nextElementSibling, row.previousElementSibling].map(this.api.lineTarget);
        if (!this.dialog && active.matches(QUANTITY) && active.value !== active.defaultValue && !active.readOnly)
          state.quantity = active.value;
      }
      if (active.matches(REMOVE_CODE)) {
        const i = buttons.indexOf(active);
        state.codes = [keys[i], keys[i + 1], keys[i - 1]].filter(Boolean);
      }
      state.selector = controls.find((selector) => active.matches(selector));
      if (row && !state.selector && active.matches("a[href]"))
        state.selector = 'a[href="' + CSS.escape(active.getAttribute("href")) + '"]';
      return state;
    }

    rowFor(target) {
      if (!target) return null;
      const rows = Array.from(this.querySelectorAll(ROW));
      return this.api.matchRow(rows, target);
    }

    clearNewCode(key) {
      if (this._codesBeforeRender?.has(key)) return;
      const field = this.querySelector(CODE);
      if (field?.value && ValorCartSurface.discountKey(field.value) === key) field.value = "";
    }

    afterRender(state) {
      this._rendering = false;
      this.setBusy(this._busy);
      this.renderChangeErrors();
      const note = this.querySelector(NOTE);
      const fold = note?.closest("details");
      if (fold && (state.noteOpen || state.selector === NOTE)) fold.open = true;
      if (state.draft) restore(note, state.note);
      else if (note && state.note && state.selector === NOTE)
        note.setSelectionRange(state.note[1], state.note[2], state.note[3]);
      restore(this.querySelector(CODE), state.code);
      const buttons = Array.from(this.querySelectorAll(REMOVE_CODE));
      for (const button of buttons) this.clearNewCode(buttonKey(button));
      if (!state.selector && !state.codes) return;
      const active = document.activeElement;
      if (active !== document.body && active !== this.dialog && active !== this) return;
      let next;
      if (state.line) {
        const row = this.rowFor(state.line);
        if (row) {
          next = row.querySelector(state.selector);
          if (state.expanded) next?.closest("details")?.setAttribute("open", "");
          if (next && state.quantity !== undefined) next.value = state.quantity;
        } else {
          const neighbor = state.neighbors.map((target) => this.rowFor(target)).find(Boolean);
          next = neighbor?.querySelector("[data-line-remove]");
        }
      } else if (state.codes) {
        next = state.codes.map((key) => buttons.find((button) => buttonKey(button) === key)).find(Boolean)
          || this.querySelector(CODE);
      } else {
        next = this.querySelector(state.selector);
        if (state.selector === "summary") next = fold?.querySelector("summary") || note;
      }
      if (next && ((next === note && state.draft) || (next.matches(QUANTITY) && state.quantity !== undefined)))
        this._restoredDraft = next;
      next ||= this.querySelector(".valor-cart-empty .valor-button") || this.querySelector(".valor-cart-drawer__close, .valor-cart__heading");
      if (next?.matches(".valor-cart__heading")) next.tabIndex = -1;
      next?.focus({ preventScroll: true });
    }

    setBusy(busy) {
      this._busy = !!busy;
      this.querySelector("valor-cart-items")?.setAttribute("aria-busy", String(this._busy));
    }

    announce(message) {
      const region = this.liveRegion;
      if (!message || !region || !this.isConnected) return;
      if (this._repeat?.message === message) {
        this._repeat.count++;
        return;
      }
      this._repeat = null;
      if (region.textContent !== message) {
        region.textContent = message;
        return;
      }
      // Separate equal outcomes even if another arrives during the empty interval.
      const repeat = { message, count: 1 };
      this._repeat = repeat;
      const step = () => {
        if (this._repeat !== repeat || !region.isConnected) return;
        if (region.textContent) {
          region.textContent = "";
        } else {
          region.textContent = message;
          if (--repeat.count === 0) {
            this._repeat = null;
            return;
          }
        }
        setTimeout(step, 50);
      };
      step();
    }

    showChangeError(key, message) {
      if (!this._changeErrors) this._changeErrors = new Map();
      this._changeErrors.set(key, message);
      this.renderChangeErrors();
      this.announce(message);
    }

    clearChangeErrors() {
      if (!this._changeErrors) return;
      this._changeErrors.clear();
      this.renderChangeErrors();
    }

    renderChangeErrors() {
      const remaining = new Map(this._changeErrors);
      this.querySelectorAll(ROW).forEach((row) => {
        const error = row.querySelector("[data-line-error]");
        if (!error) return;
        const message = remaining.get(row.dataset.key);
        remaining.delete(row.dataset.key);
        errorText(error, message || "");
        const input = row.querySelector(QUANTITY);
        if (input && error.id) {
          if (message) input.setAttribute("aria-describedby", error.id);
          else input.removeAttribute("aria-describedby");
        }
      });
      errorText(this.querySelector("[data-cart-notice]"), Array.from(new Set(remaining.values())).join(" "));
    }

    refreshCart() {
      return this.dialog ? this.refresh() : this.refreshSection({ strict: true });
    }

    async renderCart(cart, generation) {
      if (!this.applyCartResponse(cart, generation)) await this.refreshCart();
      return this.isConnected && !(generation < this._renderedGeneration);
    }

    async changeLine(line, quantity, source) {
      const { lineTarget, changeLineRequest } = this.api;
      const row = this.querySelector('[data-cart-item][data-line="' + line + '"]');
      const target = this.dialog && source ? source : lineTarget(row);
      if (!target) return this.refreshCart();
      this.clearChangeErrors();
      this.setBusy(true);
      const input = row?.querySelector(QUANTITY);
      if (!this.dialog && row) {
        row.dataset.lineBusy = "true";
        if (input) input.readOnly = true;
      }
      const operation = window.ValorEvents?.cartLinesUpdate(this, {
        action: quantity === 0 ? "remove" : "update",
        context: this.dialog ? "dialog" : "cart",
        lines: [{ id: target.key, quantity }],
      });
      let result;
      try {
        result = await changeLineRequest(target, quantity, this.getSectionsToRender());
        if (result.skipped) {
          if (!result.failed) return operation?.resolveFromServer();
          operation?.decline(this.dataset.stringsLineChanged);
          this.showChangeError(null, this.dataset.stringsLineChanged);
          await this.refreshCart();
          return;
        }
        operation?.settle(result.status, result.body);
        if (result.generation < this._renderedGeneration) return;
        if (!result.ok || !ValorCartSurface.isCart(result.body)) {
          const body = result.body;
          const message = !result.ok && (body?.description || body?.message);
          this.showChangeError(result.key || target.key, message || this.dataset.stringsErrorGeneric);
          if (this.dialog || source) await this.refreshCart();
          return;
        }
        if (await this.renderCart(result.body, result.generation))
          this.announce(quantity === 0 ? this.dataset.stringsItemRemoved : this.dataset.stringsItemUpdated);
      } catch (error) {
        console.error("[Valor cart] change failed:", error);
        if (!result) {
          operation?.fail(error);
          this.showChangeError(error.lineKey || target.key, this.dataset.stringsErrorGeneric);
          if (this.dialog) {
            await this.refresh().catch((failure) => console.error("[Valor cart] drawer refresh failed:", failure));
          } else if (source) {
            await this.refreshSection();
          }
        } else if (result.ok) {
          this.showChangeError(null, this.dataset.stringsErrorGeneric);
        }
      } finally {
        if (row) delete row.dataset.lineBusy;
        if (input) input.readOnly = false;
        this.setBusy(false);
      }
    }

    static isCart(body) {
      return Array.isArray(body?.items) && typeof body.item_count === "number";
    }

    static settle(operation, response) {
      operation?.settle(response.status, response.body);
      if (!response.ok || !ValorCartSurface.isCart(response.body)) {
        const error = new Error("Cart response rejected (" + response.status + ")");
        error.cartResponseHandled = true;
        throw error;
      }
      return response.body;
    }

    async updateNote(note) {
      this.clearChangeErrors();
      const { cartRequest, cartUrl } = this.api;
      const operation = window.ValorEvents?.cartNoteUpdate(this, { context: this.dialog ? "dialog" : "cart", note });
      const body = { note };
      if (!this.dialog) {
        body.sections = this.getSectionsToRender();
        body.sections_url = window.location.pathname;
      }
      try {
        const result = await cartRequest(cartUrl("cart/update.js"), {
          method: "POST",
          headers: { "Content-Type": "application/json", Accept: "application/json" },
          body: JSON.stringify(body),
        }, { mutation: true });
        const cart = ValorCartSurface.settle(operation, result);
        if (result.generation < this._renderedGeneration) return;
        const saved = (cart.note ?? "").replace(/\r\n?/g, "\n");
        if (saved !== note) {
          this.showChangeError(null, this.dataset.stringsErrorGeneric);
          return;
        }
        document.querySelectorAll("valor-cart-page, valor-cart-drawer").forEach((owner) => {
          const field = owner.querySelector(NOTE);
          if (!field || result.generation < (owner._renderedGeneration || 0)) return;
          if (!hasDraft(field)) field.value = saved;
          field.defaultValue = saved;
        });
        if (!this.dialog && cart.sections) this.applyCartResponse(cart, result.generation);
        this.announce(this.dataset.stringsNoteUpdated);
      } catch (error) {
        console.error("[Valor cart] note update failed:", error);
        if (!error.cartResponseHandled) operation?.fail(error);
        this.showChangeError(null, this.dataset.stringsErrorGeneric);
      }
    }
  };
})();
