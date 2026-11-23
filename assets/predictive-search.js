/* Search suggestions — <valor-predictive-search>
 *
 * Wraps the header's search form (snippets/header-search.liquid). While the
 * shopper types, it asks Shopify's Predictive Search API for the
 * `predictive-search` section rendered for the typed term and shows it in the
 * panel under the input.
 *
 * Three parts:
 *   suggestionSource  one request at a time, a small shared memory of
 *                     answered terms, and a ticket per question so a late
 *                     answer can never replace a newer one
 *   OptionCursor      which option is active; the input keeps focus and
 *                     points at the option with aria-activedescendant
 *   the element       a state machine. Its state is the data-state attribute
 *                     and nothing else: idle | loading | results | empty.
 *                     The stylesheet (component-predictive-search.css) shows
 *                     and hides by that attribute.
 *
 * Markup contract:
 *   <valor-predictive-search data-suggest-url data-section-id data-loading-text>
 *     input[type="search"], button[type="reset"]
 *     [data-suggestion-panel] > [data-suggestion-results]
 *     [data-suggestion-status]   (role="status")
 * The section's response carries [data-suggestion-count] on its listbox and
 * the sentence to announce in [data-suggestion-summary]. Its ids are prefixed
 * with the input's id when rendered; the input's aria-controls names
 * "<input id>-suggestions", the listbox.
 */
(function () {
  "use strict";

  if (customElements.get("valor-predictive-search")) return;

  const TYPING_PAUSE_MS = 250;
  const REMEMBERED_TERMS = 30;
  const RESOURCES = {
    "resources[type]": "product,collection,page,article,query",
    "resources[limit]": "4",
    "resources[options][unavailable_products]": "hide",
    "resources[options][fields]": "title,product_type,variants.title,vendor",
  };

  // Answers by address, shared by every search form on the page. A Map keeps
  // insertion order, so the first key is the one asked longest ago.
  const remembered = new Map();

  function remember(address, markup) {
    remembered.delete(address);
    remembered.set(address, markup);
    if (remembered.size > REMEMBERED_TERMS) remembered.delete(remembered.keys().next().value);
  }

  // The section's own markup out of the response document.
  function sectionMarkup(responseText, sectionId) {
    const holder = document.createElement("template");
    holder.innerHTML = responseText;
    const section = holder.content.getElementById("shopify-section-" + sectionId);
    return section ? section.innerHTML : null;
  }

  function suggestionSource(baseUrl, sectionId) {
    let inFlight = null;
    let ticket = 0;

    return {
      // Resolves with { ticket, markup }. Asking again cancels the request
      // before it; isLatest(ticket) tells whether an answer is still wanted.
      ask(term) {
        const params = new URLSearchParams(Object.assign({ q: term, section_id: sectionId }, RESOURCES));
        const address = baseUrl + (baseUrl.indexOf("?") === -1 ? "?" : "&") + params.toString();
        const mine = ++ticket;
        if (inFlight) inFlight.abort();
        inFlight = null;

        if (remembered.has(address)) {
          return Promise.resolve({ ticket: mine, markup: remembered.get(address) });
        }

        const request = new AbortController();
        inFlight = request;
        return fetch(address, { signal: request.signal, headers: { Accept: "text/html" } })
          .then(function (response) {
            if (!response.ok) throw new Error("Search suggestions answered " + response.status);
            return response.text();
          })
          .then(function (text) {
            const markup = sectionMarkup(text, sectionId);
            if (markup === null) throw new Error("Search suggestions came back without the section");
            remember(address, markup);
            return { ticket: mine, markup: markup };
          })
          .finally(function () {
            if (inFlight === request) inFlight = null;
          });
      },
      isLatest(answerTicket) {
        return answerTicket === ticket;
      },
      // Drops the request on its way and makes every earlier answer stale.
      forget() {
        ticket += 1;
        if (inFlight) inFlight.abort();
        inFlight = null;
      },
    };
  }

  class OptionCursor {
    constructor(listRoot, input) {
      this.listRoot = listRoot;
      this.input = input;
    }

    options() {
      return Array.from(this.listRoot.querySelectorAll('[role="option"]')).filter(function (option) {
        return option.getClientRects().length > 0;
      });
    }

    current() {
      return this.listRoot.querySelector('[role="option"][aria-selected="true"]');
    }

    // step: +1 down, -1 up. From nothing, down lands on the first option and
    // up on the last; past either end it wraps.
    move(step) {
      const options = this.options();
      if (!options.length) return;
      const at = options.indexOf(this.current());
      const next = at === -1 ? (step > 0 ? 0 : options.length - 1) : (at + step + options.length) % options.length;
      this.select(options[next]);
    }

    select(option) {
      this.clear();
      option.setAttribute("aria-selected", "true");
      this.input.setAttribute("aria-activedescendant", option.id || "");
      option.scrollIntoView({ block: "nearest" });
    }

    clear() {
      const selected = this.current();
      if (selected) selected.setAttribute("aria-selected", "false");
      this.input.setAttribute("aria-activedescendant", "");
    }
  }

  class ValorPredictiveSearch extends HTMLElement {
    connectedCallback() {
      this.input = this.querySelector('input[type="search"]');
      this.form = this.input && this.input.form;
      this.resetButton = this.querySelector('button[type="reset"]');
      this.panel = this.querySelector("[data-suggestion-panel]");
      this.results = this.querySelector("[data-suggestion-results]");
      this.status = this.querySelector("[data-suggestion-status]");
      if (!this.input || !this.form || !this.panel || !this.results) return;

      this.source = suggestionSource(
        this.dataset.suggestUrl || "/search/suggest",
        this.dataset.sectionId || "predictive-search",
      );
      this.cursor = new OptionCursor(this.results, this.input);
      this.shownTerm = "";
      this.typingTimer = 0;
      this.searchEvent = null;
      this.enter("idle");

      this.listeners = new AbortController();
      const options = { signal: this.listeners.signal };
      this.input.addEventListener("input", this.onInput.bind(this), options);
      this.input.addEventListener("focus", this.onInputFocus.bind(this), options);
      this.input.addEventListener("keydown", this.onKeydown.bind(this), options);
      this.form.addEventListener("submit", this.onSubmit.bind(this), options);
      this.form.addEventListener("reset", this.onReset.bind(this), options);
      this.addEventListener("focusout", this.onFocusOut.bind(this), options);
      this.syncResetButton();
    }

    disconnectedCallback() {
      window.clearTimeout(this.typingTimer);
      if (this.source) this.source.forget();
      // The request above is dropped without a word, so the event it would
      // have settled is settled here: removing a focused element sends it no
      // focus event that would have closed the panel first.
      if (this.searchEvent) this.settleEvent("fail", new DOMException("The search form was removed", "AbortError"));
      if (this.listeners) this.listeners.abort();
    }

    get term() {
      return this.input.value.trim();
    }

    get state() {
      return this.dataset.state;
    }

    // Whether a list of suggestions is on screen to be used: after an answer,
    // and also while a newer answer loads over the list of the term before
    // (which stays on screen, and whose links can be clicked). The first
    // search, with only its spinner to show, has no list yet.
    listShown() {
      const state = this.state;
      return state === "results" || state === "empty" || (state === "loading" && this.results.childElementCount > 0);
    }

    // The one place the state changes. What the field tells a screen reader,
    // and whether the arrow keys walk the options (onKeydown), both follow
    // from the list being on screen.
    enter(state) {
      this.dataset.state = state;
      this.toggleAttribute("data-has-results", this.results.childElementCount > 0);
      this.input.setAttribute("aria-expanded", this.listShown() ? "true" : "false");
      if (state !== "results") this.cursor.clear();
    }

    // The "search for" option submits the form with what the field holds, so
    // that is the term it names, whatever term its list was made for: while
    // the shopper types on, while a newer answer loads, and when a list the
    // panel still holds is opened again.
    nameTerm() {
      const term = this.term;
      if (!term) return;
      this.results.querySelectorAll("[data-suggestion-term]").forEach(function (shown) {
        shown.textContent = term;
      });
    }

    announce(text) {
      if (this.status) this.status.textContent = text;
    }

    syncResetButton() {
      if (this.resetButton) this.resetButton.hidden = this.input.value.length === 0;
    }

    onInput() {
      this.syncResetButton();
      window.clearTimeout(this.typingTimer);
      if (!this.term) {
        this.close();
        return;
      }
      this.nameTerm();
      this.typingTimer = window.setTimeout(this.search.bind(this), TYPING_PAUSE_MS);
    }

    onInputFocus() {
      if (!this.term || this.state !== "idle") return;
      // The results for this very term are still in the panel: show them.
      if (this.term === this.shownTerm && this.results.childElementCount > 0) {
        this.nameTerm();
        this.enter(this.resultCount() > 0 ? "results" : "empty");
      } else {
        this.search();
      }
    }

    onFocusOut(event) {
      const next = event.relatedTarget;
      if (next && this.contains(next)) return;
      // relatedTarget is empty when focus leaves the page or lands on
      // something unfocusable; look where focus really is a moment later.
      window.setTimeout(
        function () {
          if (!this.contains(document.activeElement)) this.close({ keepResults: true });
        }.bind(this),
      );
    }

    onKeydown(event) {
      if (event.key === "ArrowDown" || event.key === "ArrowUp") {
        if (!this.listShown()) return;
        event.preventDefault();
        this.cursor.move(event.key === "ArrowDown" ? 1 : -1);
        return;
      }
      if (event.key !== "Enter") return;
      const option = this.cursor.current();
      if (!option) return; // nothing chosen: the form submits as a plain search
      const link = option.matches("a") ? option : option.querySelector("a");
      if (!link) return; // the "search for" option is the form's submit button
      event.preventDefault();
      link.click();
    }

    // A search for nothing, or for spaces only, goes nowhere: the shopper
    // stays on the page they are on.
    onSubmit(event) {
      if (!this.term) event.preventDefault();
    }

    onReset(event) {
      event.preventDefault();
      this.input.value = "";
      this.syncResetButton();
      this.close();
      this.input.focus();
    }

    // keepResults: the panel closes but its content stays, so coming back to
    // the same term shows it at once.
    close(options) {
      window.clearTimeout(this.typingTimer);
      this.source.forget();
      this.settleEvent("fail", new DOMException("Search suggestions closed", "AbortError"));
      if (!(options && options.keepResults)) {
        this.results.replaceChildren();
        this.shownTerm = "";
      }
      this.announce("");
      this.enter("idle");
    }

    search() {
      const term = this.term;
      if (!term) {
        this.close();
        return;
      }
      this.settleEvent("fail", new DOMException("A newer search replaced this one", "AbortError"));
      // The results of the term before stay on screen until the answer
      // comes; their "search for" option names this term from here on.
      this.nameTerm();
      this.searchEvent = this.startEvent(term);
      this.enter("loading");
      this.announce(this.dataset.loadingText || "");

      const source = this.source;
      source.ask(term).then(
        function (answer) {
          if (!source.isLatest(answer.ticket)) return;
          this.show(term, answer.markup);
        }.bind(this),
        function (error) {
          if (error && error.name === "AbortError") return; // a newer question took its place
          console.error("[Valor search suggestions]", error);
          this.settleEvent("fail", error);
          this.results.replaceChildren();
          this.shownTerm = "";
          this.announce("");
          this.enter("idle");
        }.bind(this),
      );
    }

    show(term, markup) {
      // An option chosen in the list that goes is chosen no more.
      this.cursor.clear();
      this.results.innerHTML = markup;
      this.claimIds();
      this.nameTerm();
      this.shownTerm = term;
      const count = this.resultCount();
      const summary = this.results.querySelector("[data-suggestion-summary]");
      this.announce(summary ? summary.textContent.trim() : "");
      this.enter(count > 0 ? "results" : "empty");
      this.settleEvent("resolve", count);
    }

    // A page can hold several search forms (the header's and the search
    // page's own), each showing the same section. Its ids become this form's:
    // prefixed with the input's id, and the listbox gets the id the input's
    // aria-controls names.
    claimIds() {
      if (!this.input.id) return;
      const prefix = this.input.id + "-";
      this.results.querySelectorAll("[id]").forEach(function (element) {
        element.id = prefix + element.id;
      });
      const listbox = this.results.querySelector('[role="listbox"]');
      if (listbox) listbox.id = prefix + "suggestions";
    }

    resultCount() {
      const list = this.results.querySelector("[data-suggestion-count]");
      return list ? parseInt(list.getAttribute("data-suggestion-count"), 10) || 0 : 0;
    }

    /* shopify:search:update (Shopify standard storefront event) for a typed
       term: resolved with the number of suggestions shown, rejected when the
       request fails or is replaced. */
    startEvent(term) {
      const events = window.ValorEvents;
      if (!events || typeof events.searchUpdate !== "function") return null;
      return events.searchUpdate(this, { query: term });
    }

    settleEvent(method, value) {
      const pending = this.searchEvent;
      if (!pending) return;
      this.searchEvent = null;
      pending[method](value);
    }
  }

  customElements.define("valor-predictive-search", ValorPredictiveSearch);
})();
