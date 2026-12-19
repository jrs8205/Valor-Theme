/* Pickup availability — <valor-pickup-availability>
 *
 * The host element (snippets/product-pickup-availability.liquid) asks Shopify
 * for the pickup-availability section rendered for one variant and shows its
 * two parts inside itself: the short preview and a <dialog> with every
 * location. The native dialog handles the backdrop, focus trap, Escape
 * and focus return. When a response replaces the focused control or an
 * open dialog, the script moves focus to the new opener or retry button.
 *
 * product-info.js calls update(variant) when the shopper picks a variant.
 *
 * In the section's markup:
 *   [data-pickup-preview]   the preview
 *   [data-pickup-dialog]    the <dialog>, titled by [data-pickup-title]
 *   [data-pickup-open], [data-pickup-close]
 * In the host's <template>: the message shown when the request fails, with a
 * [data-pickup-refresh] button.
 */
(function () {
  "use strict";

  if (customElements.get("valor-pickup-availability")) return;

  class ValorPickupAvailability extends HTMLElement {
    connectedCallback() {
      if (this.ready) return;
      this.ready = true;
      const template = this.querySelector("template");
      this.failureView = template ? template.content.firstElementChild : null;
      this.ticket = 0;
      this.request = null;
      this.addEventListener("click", this.onClick.bind(this));
      if (this.hasAttribute("available")) this.load(this.dataset.variantId);
    }

    disconnectedCallback() {
      this.cancelRequest();
      this.closeDialog();
    }

    cancelRequest() {
      this.ticket += 1;
      if (this.request) this.request.abort();
      this.removeAttribute("aria-busy");
    }

    get dialog() {
      return this.querySelector("[data-pickup-dialog]");
    }

    update(variant) {
      if (variant && variant.available && variant.id) {
        this.dataset.variantId = variant.id;
        this.load(variant.id);
      } else {
        this.clear();
      }
    }

    refresh() {
      if (this.dataset.variantId) this.load(this.dataset.variantId);
    }

    onClick(event) {
      const target = event.target;
      if (!target || !target.closest) return;
      const dialog = this.dialog;
      if (target.closest("[data-pickup-open]")) {
        if (dialog && !dialog.open && typeof dialog.showModal === "function") {
          // A layer that opens over the page says so first: a video or 3D
          // model playing under it stops (assets/product-media-gallery.js).
          document.dispatchEvent(new CustomEvent("valor:overlay:open", { detail: { overlay: "pickup-availability" } }));
          dialog.showModal();
        }
      } else if (target.closest("[data-pickup-close]")) {
        this.closeDialog();
      } else if (target.closest("[data-pickup-refresh]")) {
        this.refresh();
      } else if (target === dialog) {
        // The panel fills the dialog, so a press on the dialog element itself
        // landed on its backdrop.
        this.closeDialog();
      }
    }

    closeDialog() {
      const dialog = this.dialog;
      if (dialog && dialog.open) dialog.close();
    }

    load(variantId) {
      if (!variantId) {
        this.clear();
        return;
      }
      if (this.request) this.request.abort();
      const request = new AbortController();
      this.request = request;
      const mine = ++this.ticket;
      const isLatest = () => mine === this.ticket;
      this.setAttribute("aria-busy", "true");

      let base = this.dataset.rootUrl || "/";
      if (!base.endsWith("/")) base += "/";
      const address = base + "variants/" + encodeURIComponent(variantId) + "/?section_id=pickup-availability";

      fetch(address, { signal: request.signal, credentials: "same-origin" })
        .then(function (response) {
          if (!response.ok) throw new Error("Pickup availability answered " + response.status);
          return response.text();
        })
        .then((text) => {
          if (isLatest()) this.show(text);
        })
        .catch((error) => {
          if (error && error.name === "AbortError") return;
          if (isLatest()) this.showFailure();
        })
        .finally(() => {
          if (isLatest()) this.removeAttribute("aria-busy");
        });
    }

    show(responseText) {
      const holder = document.createElement("template");
      holder.innerHTML = responseText;
      const preview = holder.content.querySelector("[data-pickup-preview]");
      const dialog = holder.content.querySelector("[data-pickup-dialog]");
      if (!preview || !dialog) {
        this.clear();
        return;
      }
      const opener = preview.querySelector("[data-pickup-open]");
      if (opener) {
        const label = this.dataset[opener.dataset.pickupOpen];
        if (label) opener.textContent = label;
      }
      // A page can hold more than one product section; the dialog's title
      // takes an id of this host's own.
      const title = dialog.querySelector("[data-pickup-title]");
      if (title) {
        title.id = (this.id || "ValorPickup") + "-title";
        dialog.setAttribute("aria-labelledby", title.id);
      }
      this.replaceView(preview, dialog);
    }

    showFailure() {
      if (!this.failureView) {
        this.clear();
        return;
      }
      this.replaceView(this.failureView.cloneNode(true));
    }

    replaceView(...parts) {
      const dialog = this.dialog;
      const restore = this.contains(document.activeElement) || (dialog && dialog.open);
      this.closeDialog();
      this.replaceChildren(...parts);
      if (restore) {
        const button = this.querySelector("[data-pickup-open], [data-pickup-refresh]");
        if (button) button.focus();
      }
    }

    clear() {
      this.cancelRequest();
      this.closeDialog();
      this.replaceChildren();
      this.removeAttribute("available");
    }
  }

  customElements.define("valor-pickup-availability", ValorPickupAvailability);
})();
