/* Country and language picker — <valor-locale-picker>
 *
 * snippets/locale-picker.liquid renders the picker so that it works on its
 * own: a <details> opens the list, and every option is a submit button of
 * Shopify's localization form. This element adds what markup cannot do:
 *
 *   - closes on Escape (focus back on the summary), on a press anywhere
 *     outside, and when keyboard focus leaves the picker
 *   - ArrowDown / ArrowUp move through the options and wrap
 *   - the country filter: unhidden here because it needs this script,
 *     matched without accents or case, with the number of matches announced
 */
(function () {
  "use strict";

  if (customElements.get("valor-locale-picker")) return;

  function plain(text) {
    return text
      .normalize("NFD")
      .replace(/\p{Diacritic}/gu, "")
      .toLowerCase()
      .trim();
  }

  class ValorLocalePicker extends HTMLElement {
    connectedCallback() {
      this.disclosure = this.querySelector("details");
      this.summary = this.disclosure && this.disclosure.querySelector("summary");
      if (!this.summary) return;

      this.filter = this.querySelector("[data-locale-filter]");
      this.filterInput = this.filter && this.filter.querySelector("input");
      this.filterReset = this.querySelector("[data-locale-filter-reset]");
      this.filterStatus = this.querySelector("[data-locale-filter-status]");
      if (this.filter) this.filter.hidden = false;

      this.onPagePress = this.onPagePress.bind(this);
      this.afterEscape = this.afterEscape.bind(this);
      this.listeners = new AbortController();
      const options = { signal: this.listeners.signal };
      this.disclosure.addEventListener("toggle", this.onToggle.bind(this), options);
      this.addEventListener("keydown", this.onKeydown.bind(this), options);
      this.addEventListener("focusout", this.onFocusOut.bind(this), options);
      if (this.filterInput) {
        this.filterInput.addEventListener("input", this.applyFilter.bind(this), options);
        if (!window.ValorCount) window.addEventListener("valor:count-ready", this.updateStatus.bind(this), { ...options, once: true });
      }
      if (this.filterReset) this.filterReset.addEventListener("click", this.clearFilter.bind(this), options);
    }

    disconnectedCallback() {
      if (this.listeners) this.listeners.abort();
      document.removeEventListener("pointerdown", this.onPagePress, true);
      this.forgetEscape();
    }

    close(returnFocus) {
      if (!this.disclosure.open) return;
      this.disclosure.open = false;
      if (returnFocus) this.summary.focus();
    }

    // Runs after the list opened or closed, however that happened.
    onToggle() {
      if (this.disclosure.open) {
        document.addEventListener("pointerdown", this.onPagePress, true);
        // The filter takes focus only from the summary: this runs a moment
        // after the list opened, and by then the shopper may have moved on.
        // On a phone the keyboard would cover the list it filters.
        const fromSummary = document.activeElement === this.summary || document.activeElement === document.body;
        if (this.filterInput && fromSummary && window.matchMedia("(min-width: 750px)").matches) {
          this.filterInput.focus();
        }
        return;
      }
      document.removeEventListener("pointerdown", this.onPagePress, true);
      if (this.filterInput && this.filterInput.value) {
        this.filterInput.value = "";
        this.applyFilter();
      }
    }

    onPagePress(event) {
      if (!this.contains(event.target)) this.close(false);
    }

    onFocusOut(event) {
      const next = event.relatedTarget;
      if (next && !this.contains(next)) this.close(false);
    }

    onKeydown(event) {
      if (event.key === "Escape") {
        if (!this.disclosure.open) return;
        event.preventDefault();
        event.stopPropagation();
        // The same key press must not close what is around the picker
        // either: the header's menu drawer closes on Escape's key up.
        document.addEventListener("keyup", this.afterEscape, true);
        document.addEventListener("keydown", this.afterEscape, true);
        window.addEventListener("blur", this.afterEscape);
        this.close(true);
        return;
      }
      // Enter in the filter would otherwise submit the form with its first button.
      if (event.key === "Enter" && event.target === this.filterInput) {
        event.preventDefault();
        return;
      }
      if (!this.disclosure.open || (event.key !== "ArrowDown" && event.key !== "ArrowUp")) return;
      const options = this.visibleOptions();
      if (!options.length) return;
      event.preventDefault();
      const at = options.indexOf(document.activeElement);
      const step = event.key === "ArrowDown" ? 1 : -1;
      const next = at === -1 ? (step > 0 ? 0 : options.length - 1) : (at + step + options.length) % options.length;
      options[next].focus();
    }

    // After an Escape this picker used to close itself: its key up is caught
    // at the document before anything else sees it, wherever focus is by
    // then. A key up can also never arrive (the window lost focus first); the
    // next key going down, or the window losing focus, ends the wait, so a
    // later Escape is never swallowed by mistake.
    afterEscape(event) {
      if (event.type === "keyup") {
        if (event.key !== "Escape") return;
        event.stopPropagation();
      } else if (event.type === "keydown" && event.repeat) {
        return; // Escape still held down
      }
      this.forgetEscape();
    }

    forgetEscape() {
      document.removeEventListener("keyup", this.afterEscape, true);
      document.removeEventListener("keydown", this.afterEscape, true);
      window.removeEventListener("blur", this.afterEscape);
    }

    visibleOptions() {
      return Array.from(this.querySelectorAll(".valor-localization__link")).filter(function (option) {
        return option.getClientRects().length > 0;
      });
    }

    applyFilter() {
      const needle = plain(this.filterInput.value);
      const popular = this.querySelector(".valor-localization__list--popular");
      if (popular) popular.classList.toggle("hidden", needle !== "");

      let shown = 0;
      this.querySelectorAll(".valor-localization__list--countries .valor-localization__item").forEach(function (item) {
        const name = item.querySelector(".valor-localization__country-name");
        const matches = needle === "" || (name !== null && plain(name.textContent).indexOf(needle) !== -1);
        item.classList.toggle("hidden", !matches);
        if (matches) shown += 1;
      });

      if (this.filterReset) this.filterReset.classList.toggle("hidden", needle === "");
      this.matchCount = needle === "" ? null : shown;
      this.updateStatus();
      const list = this.querySelector(".valor-localization__list-wrapper");
      if (list) list.scrollTop = 0;
    }

    updateStatus() {
      if (!this.filterStatus || !window.ValorCount) return;
      this.filterStatus.textContent = this.matchCount == null ? "" : window.ValorCount(this.filterStatus, "results", this.matchCount);
    }

    clearFilter() {
      this.filterInput.value = "";
      this.applyFilter();
      this.filterInput.focus();
    }
  }

  customElements.define("valor-locale-picker", ValorLocalePicker);
})();
