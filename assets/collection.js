/* Collection and Search share one section refresh. Controls are delegated
   to the retained host. Only its current request can commit a result. */
(function () {
  if (typeof customElements === "undefined") return;
  if (customElements.get("valor-collection")) return;

  const SECTION_DATA_ATTR = "data-collection-section-id";

  const DRAWER = ".valor-collection__sidebar";
  const OPENER = "[data-facets-open]";
  const GROUP = "[data-facets-bar-group]";
  const PANEL = ".valor-facets-bar__panel";
  const COUNT = ".valor-facets-bar__count, .valor-collection__count, .valor-search__count";
  const START = COUNT + ", .valor-facets-bar__heading, .valor-search__list-heading";
  const PRICE = "[data-facets-price-min], [data-facets-price-max]";
  const SORT = "[data-collection-sort]";
  const PILL = ".valor-facets__pill";
  const CLEAR = ".valor-facets__clear, .valor-collection__empty a, .valor-search__status--filtered a";
  const visible = (el) => el && !el.disabled && !el.closest("[inert]") && el.getClientRects().length;

  class ValorCollection extends HTMLElement {
    connectedCallback() {
      this._sectionId = this.getAttribute(SECTION_DATA_ATTR);
      if (!this._sectionId || this._listeners) return;
      this._listeners = new AbortController();
      const { signal } = this._listeners;
      this._desktop = matchMedia("(min-width: 750px)");
      this._lastFilterKey = this._filterKey(location.search);
      this.addEventListener("change", (e) => this._change(e.target), { signal });
      this.addEventListener("input", (e) => {
        if (e.target.matches(PRICE)) this._editing = e.target;
      }, { signal });
      this.addEventListener("focusout", (e) => {
        if (e.target === this._editing) this._commitPrice(e.target, false);
      }, { signal });
      this.addEventListener("keydown", (e) => this._keydown(e), { signal });
      this.addEventListener("click", (e) => this._click(e), { signal });
      this.addEventListener("submit", (e) => {
        if (e.target.matches("[data-facets]")) e.preventDefault();
      }, { signal });
      this.addEventListener("toggle", (e) => this._toggle(e.target), { signal, capture: true });
      document.addEventListener("click", (e) => {
        const inside = e.target.closest(GROUP);
        if (!inside?.open || !this.contains(inside)) this._closeGroups();
      }, { signal });
      document.addEventListener("keydown", (e) => {
        if (e.key !== "Escape") return;
        if (this.hasAttribute("data-drawer-open")) this._closeDrawer();
        else {
          this.querySelector(GROUP + "[open] summary")?.focus();
          this._closeGroups();
        }
      }, { signal });
      this._desktop.addEventListener("change", () => {
        this._closeGroups();
        if (this._desktop.matches) this._closeDrawer();
      }, { signal });
      window.addEventListener("resize", () => this._positionPanel(), { signal });
      window.addEventListener("pagehide", () => this._releaseScroll(), { signal });
      window.addEventListener("popstate", () => this._fetchAndReplace(location.search, false), { signal });

      if (!this._initialSearch && window.ValorEvents?.afterPageView) {
        window.ValorEvents.afterPageView(() => {
          if (signal.aborted) return;
          this._initialSearch = true;
          this._dispatchInitialSearch();
        });
      }
    }

    disconnectedCallback() {
      this._listeners?.abort();
      this._listeners = null;
      this._releaseScroll();
      this._editing = null;
      this._clearPriceWait();
      this._cancelRequest();
      this.classList.remove("valor-collection--loading");
      this._closeGroups();
      this._closeDrawer(false);
    }

    /* Normalised filter + sort + query state of a query string, ignoring
       the page number and the section_id plumbing. */
    _filterKey(search) {
      const params = new URLSearchParams(search);
      params.delete("page");
      params.delete("section_id");
      return JSON.stringify([...params].sort());
    }

    /* shopify:search:update for the search the buyer submitted to reach
       this results page (a full page load, so no fetch is involved). */
    _dispatchInitialSearch() {
      const ev = window.ValorEvents;
      if (!ev || this.getAttribute("data-template") !== "search") return;
      const query = this.getAttribute("data-search-query") || "";
      if (!query) return;
      const operation = ev.searchUpdate(this, { query: query, params: window.location.search });
      operation.resolve(this.getAttribute("data-results-count"));
    }

    /* Start shopify:collection:update / shopify:search:update for a fetch
       to `search`. Returns an operation with resolve(count) / fail(error);
       inert when nothing about the filters or sort order changes. */
    _startUpdateEvent(search) {
      const ev = window.ValorEvents;
      if (!ev) return null;
      const key = this._filterKey(search);
      if (key === this._lastFilterKey) return null;

      if (this.getAttribute("data-template") === "search") {
        const params = new URLSearchParams(search);
        return ev.searchUpdate(this, {
          query: params.get("q") || this.getAttribute("data-search-query") || "",
          params: params,
        });
      }
      return ev.collectionUpdate(this, {
        collection: {
          id: this.getAttribute("data-collection-id") || null,
          handle: this.getAttribute("data-collection-handle") || "",
          productsCount: this.getAttribute("data-products-count"),
        },
        params: search,
      });
    }

    _change(field) {
      if (field.matches(SORT) || field.matches('[data-facets] input[type="checkbox"]')) {
        this._fetchAndReplace(this._formQuery(field));
      }
    }

    _formQuery(field) {
      // A quick sort and a checkbox change can belong to the same pending selection.
      const params = new URLSearchParams(this._priceWait?.search ?? this._pending?.search ?? location.search);
      params.delete("page");
      if (field.matches(SORT)) {
        params.set("sort_by", field.value);
        return params.toString();
      }
      for (const key of [...params.keys()]) {
        if (key.startsWith("filter.")) params.delete(key);
      }
      for (const [key, value] of new FormData(field.form)) {
        if (value !== "") params.append(key, value);
      }
      return params.toString();
    }

    _commitPrice(field, immediate) {
      this._editing = null;
      if (!immediate && !this._pending && !this._priceWait && field.value === field.defaultValue) return;
      const search = this._formQuery(field);
      if (immediate) return this._fetchAndReplace(search, true, "price");

      this._clearPriceWait();
      this._cancelRequest();
      this.classList.remove("valor-collection--loading");
      const group = field.closest("details");
      this._priceWait = {
        search,
        filter: group.dataset.filter,
        bounds: [...group.querySelectorAll(PRICE)].map((input) => [input.name, input.value]),
        timer: setTimeout(() => this._fetchAndReplace(search, true, "price"), 350),
      };
    }

    _clearPriceWait() {
      if (!this._priceWait) return;
      clearTimeout(this._priceWait.timer);
      this._priceWait = null;
    }

    _keydown(e) {
      if (e.key === "Enter" && e.target.matches(PRICE)) {
        e.preventDefault();
        this._commitPrice(e.target, true);
      }
      if (e.key !== "Tab") return;
      if (!e.shiftKey && e.target.matches(".valor-facets-bar__count, .valor-facets-bar__heading")) {
        const first = e.target.matches(".valor-facets-bar__heading")
          ? this.querySelector('.valor-collection__grid a[href]:not([tabindex="-1"])')
          : this.querySelector(GROUP + " summary");
        if (first) {
          e.preventDefault();
          first.focus();
        }
      }
      if (!this.hasAttribute("data-drawer-open")) return;
      const fields = [...this.querySelector(DRAWER).querySelectorAll("button, a[href], summary, input, select")].filter(visible);
      const first = fields[0];
      const last = fields[fields.length - 1];
      if (e.target === (e.shiftKey ? first : last)) {
        e.preventDefault();
        (e.shiftKey ? last : first).focus();
      }
    }

    _click(e) {
      if (e.target.closest(OPENER)) return this._openDrawer();
      if (e.target.closest("[data-facets-close]")) return this._closeDrawer();
      if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
      const link = e.target.closest(PILL + ", " + CLEAR + ", .valor-pagination a[href]");
      if (!link || !link.getAttribute("href") || link.origin !== location.origin) return;
      e.preventDefault();
      const waiting = this._priceWait;
      if (!waiting || link.matches(CLEAR) || link.dataset.filter === waiting.filter) {
        return this._fetchAndReplace(link.search, true, link.closest(".valor-pagination") ? "page" : undefined);
      }

      // Keep the link's other choices, including repeated values and single removals.
      const params = new URLSearchParams(link.search);
      params.delete("page");
      for (const [name, value] of waiting.bounds) {
        if (value === "") params.delete(name);
        else params.set(name, value);
      }
      this._fetchAndReplace(params.toString());
    }

    _openDrawer() {
      if (this._desktop.matches || this.hasAttribute("data-drawer-open")) return;
      const drawer = this.querySelector(DRAWER);
      if (!drawer) return;
      document.dispatchEvent(new CustomEvent("valor:overlay:open", { detail: { overlay: "filter-drawer" } }));
      this.setAttribute("data-drawer-open", "");
      document.body.classList.add("valor-collection-drawer-open");
      this._isolateDrawer(drawer);
      drawer.querySelector("button[data-facets-close]").focus({ preventScroll: true });
    }

    _isolateDrawer(drawer) {
      this.querySelector(OPENER).setAttribute("aria-expanded", "true");
      drawer.inert = false;
      this._background = [];
      for (let node = drawer; node !== document.body; node = node.parentElement) {
        for (const sibling of node.parentElement.children) {
          if (sibling === node || sibling.inert || sibling.matches(".valor-collection__overlay, script, style, link")) continue;
          sibling.inert = true;
          this._background.push(sibling);
        }
      }
    }

    _releaseBackground() {
      for (const el of this._background) el.inert = false;
      this._background = null;
    }

    _closeDrawer(restore = true) {
      if (!this.hasAttribute("data-drawer-open")) return;
      this.removeAttribute("data-drawer-open");
      document.body.classList.remove("valor-collection-drawer-open");
      this._releaseBackground();
      this.querySelector(DRAWER).inert = true;
      const opener = this.querySelector(OPENER);
      opener.setAttribute("aria-expanded", "false");
      if (restore && visible(opener)) opener.focus({ preventScroll: true });
    }

    _closeGroups(except) {
      for (const group of this.querySelectorAll(GROUP + "[open]")) {
        if (group !== except) group.open = false;
      }
      this._observer?.disconnect();
    }

    _toggle(group) {
      if (!group.matches(GROUP)) return;
      if (!group.open) {
        if (!this.querySelector(GROUP + "[open]")) this._observer?.disconnect();
        return;
      }
      this._closeGroups(group);
      this._observer ??= new ResizeObserver(() => this._positionPanel());
      for (const el of group.parentElement.children) this._observer.observe(el);
      this._observer.observe(group.parentElement);
      this._observer.observe(group.querySelector(PANEL));
      this._positionPanel();
    }

    _positionPanel() {
      const group = this.querySelector(GROUP + "[open]");
      if (!group) return;
      const panel = group.querySelector(PANEL);
      panel.style.removeProperty("--panel-shift");
      const { left, right } = panel.getBoundingClientRect();
      const end = document.documentElement.clientWidth - 8;
      if (left >= 8 && right <= end) return;
      const anchor = group.getBoundingClientRect();
      const flip = left < 8 ? anchor.left - left : anchor.right - right;
      const shift = Math.max(8 - left, Math.min(flip, end - right));
      if (shift) panel.style.setProperty("--panel-shift", shift + "px");
    }

    // Read the live target at swap time. The shopper may already be editing
    // another bound, using a different control or working outside the host.
    _rememberFocus() {
      const field = document.activeElement;
      if (!this.contains(field)) return null;
      const section = field.closest("details[data-filter]");
      const state = { field, group: section?.dataset.filter, name: field.name, value: field.value };
      if (field.matches("summary")) state.open = section?.open;
      if (field.matches(PRICE)) {
        state.selection = [field.selectionStart, field.selectionEnd];
        state.draft = this._editing === field;
        state.panelScroll = section?.querySelector(PANEL)?.scrollTop;
      }
      if (field.matches(PILL)) {
        state.index = [...field.closest("form").querySelectorAll(PILL)].indexOf(field);
        state.group = field.dataset.filter;
      }
      return state;
    }

    _restoreFocus(state, drawerClosed, price) {
      if (state?.field.isConnected || (!state && !drawerClosed)) return;
      const field = state?.field;
      const drawer = this.hasAttribute("data-drawer-open");
      const scope = this.querySelector(drawer ? DRAWER : "[data-facets-bar]");
      const find = (selector) => [...this.querySelectorAll(selector)].find(visible);
      const group = [...(scope?.querySelectorAll("details") || [])].find((g) => g.dataset.filter === state?.group);
      let target;
      if (drawerClosed || field.matches(OPENER)) {
        target = find(OPENER);
      } else if (field.matches(SORT)) {
        target = find(SORT);
      } else if (field.matches(CLEAR)) {
        target = find(CLEAR);
      } else if (field.matches(PILL)) {
        const links = [...(scope?.querySelectorAll(PILL) || [])];
        target = links.find((a) => a.dataset.filter === state.group && a.dataset.value === field.dataset.value)
          || links[Math.min(state.index, links.length - 1)];
      } else if (group) {
        group.open = state.open ?? true;
        target = [...group.querySelectorAll("input")].find((input) =>
          input.name === state.name && input.type === field.type && (state.selection || input.value === state.value));
        if (price && state.panelScroll) group.querySelector(PANEL)?.scrollTo(0, state.panelScroll);
        if (target && price && state.draft) {
          this._editing = target;
          target.value = state.value;
          target.setSelectionRange(...state.selection);
        }
      } else if (field.matches(START)) {
        target = find(START);
      } else if (field.matches("[data-grid-view-toggle]")) {
        target = find('[data-grid-view-toggle="' + field.dataset.gridViewToggle + '"]');
      }
      if (!visible(target)) target = group?.querySelector("summary");
      if (!visible(target)) target = find(drawer ? "button[data-facets-close]" : OPENER);
      if (!target) target = find(COUNT) || find("h1");
      if (!target) return;
      if (target.tabIndex < 0) target.tabIndex = -1;
      target.focus({ preventScroll: true });
    }

    _releaseScroll() {
      if (!this._manualScroll) return;
      history.scrollRestoration = "auto";
      this._manualScroll = false;
    }

    _startResults() {
      const target = [...this.querySelectorAll(START)].find(visible);
      if (!target) return;
      const row = target.matches(".valor-facets-bar__heading")
        ? this.querySelector(".valor-collection__layout")
        : target.closest("[data-facets-bar], .valor-collection__toolbar--mobile") || target;
      target.tabIndex = -1;
      target.focus({ preventScroll: true });
      row.scrollIntoView({ block: "start", behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "instant" : "smooth" });
    }

    _replaceResults(fresh, response) {
      const banner = this.querySelector(":scope > [data-banner-key]");
      const newBanner = fresh.querySelector(":scope > [data-banner-key]");
      let keep;
      if (banner && newBanner && banner.dataset.bannerKey === newBanner.dataset.bannerKey) {
        keep = banner;
        newBanner.remove();
      } else if (this.dataset.template === "search" && this.dataset.searchQuery === fresh.dataset.searchQuery) {
        const header = this.querySelector(".valor-search__header");
        const next = fresh.querySelector(".valor-search__header");
        if (header && next) {
          keep = header;
          const status = ".valor-search__status, .valor-search__list-heading";
          header.querySelectorAll(status).forEach((el) => el.remove());
          header.append(...next.querySelectorAll(status));
          next.remove();
        }
      }
      if (keep) {
        while (this.lastChild !== keep) this.lastChild.remove();
        this.append(...fresh.childNodes);
        return;
      }

      this.replaceChildren(...fresh.childNodes);
      // A collection that started with a picture can gain its first video on refresh.
      const player = newBanner && response.querySelector("script[data-banner-player][src]");
      if (player && !customElements.get("valor-banner-video") && !document.querySelector("script[data-banner-player]")) {
        const script = document.createElement("script");
        script.dataset.bannerPlayer = "";
        script.src = player.getAttribute("src");
        document.head.append(script);
      }
    }

    _swap(fresh, response, action) {
      const price = action === "price";
      const focus = this._rememberFocus();
      this._editing = null;
      const drawer = this.hasAttribute("data-drawer-open") && this.querySelector(DRAWER);
      const keepDrawer = drawer && price && fresh.querySelector(DRAWER);
      const scroll = drawer && drawer.scrollTop;
      const collapsed = keepDrawer && [...drawer.querySelectorAll("details:not([open])")].map((el) => el.dataset.filter);
      if (keepDrawer) this._releaseBackground();
      else if (drawer) this._closeDrawer(false);
      this._closeGroups();
      this._replaceResults(fresh, response);
      if (keepDrawer) {
        const next = this.querySelector(DRAWER);
        this._isolateDrawer(next);
        for (const group of next.querySelectorAll("details")) group.open = !collapsed.includes(group.dataset.filter);
        next.scrollTop = scroll;
      }
      if (action !== "page") this._restoreFocus(focus, drawer && !keepDrawer, price);
    }

    _cancelRequest() {
      const previous = this._pending;
      if (!previous) return;
      this._pending = null;
      previous.controller.abort();
      previous.operation?.fail(new DOMException("Section refresh cancelled", "AbortError"));
    }

    async _fetchAndReplace(search, updateHistory = true, action) {
      if (!this.isConnected) return;
      this._clearPriceWait();
      this._cancelRequest();
      const url = new URL(location.pathname, location.origin);
      url.search = search;
      if (url.searchParams.has("section_id")) url.searchParams.delete("section_id");
      const fetchUrl = new URL(url);
      fetchUrl.search += (url.search ? "&" : "") + "section_id=" + encodeURIComponent(this._sectionId);
      this.classList.add("valor-collection--loading");
      const request = { controller: new AbortController(), search: url.search };
      this._pending = request;
      request.operation = this._startUpdateEvent(url.search);
      try {
        const result = await fetch(fetchUrl.href, { signal: request.controller.signal });
        if (!result.ok) throw new Error("Section fetch failed");
        const html = await result.text();
        if (this._pending !== request) return;
        const template = document.createElement("template");
        template.innerHTML = html;
        const response = template.content;
        const fresh = response.querySelector("[" + SECTION_DATA_ATTR + "]");
        if (!fresh || fresh.getAttribute(SECTION_DATA_ATTR) !== this._sectionId) throw new Error("Section markup missing");

        this._swap(fresh, response, action);
        if (this._pending !== request) return;
        const count = fresh.getAttribute("data-results-count");
        if (count != null) this.setAttribute("data-results-count", count);
        if (updateHistory) {
          // Both entries belong to this list. Traversing them must leave the viewport in place.
          if (history.scrollRestoration === "auto") {
            history.scrollRestoration = "manual";
            this._manualScroll = true;
          }
          history.pushState({}, "", url);
        }
        this._lastFilterKey = this._filterKey(url.search);
        this._pending = null;
        this.classList.remove("valor-collection--loading");
        request.operation?.resolve(count);
        this.dispatchEvent(new CustomEvent("valor:collection:refreshed", { bubbles: true }));
        if (action === "page") this._startResults();
      } catch (error) {
        if (this._pending !== request) return;
        this._pending = null;
        this.classList.remove("valor-collection--loading");
        request.operation?.fail(error);
        location.href = url.href;
      }
    }
  }

  customElements.define("valor-collection", ValorCollection);
})();
