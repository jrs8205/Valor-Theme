// Keep the preview's open parts through section replacements in this document.
(() => {
  "use strict";

  const editor = window.ValorEditor;
  if (!editor || editor.receive) return;

  const visible = new Map();
  const mounts = new Map();
  const previousBlocks = new Map();
  let selected = null;
  let blockSeen = false;

  const identity = ({ sectionId, name }) => JSON.stringify([sectionId, name]);
  const wrapper = (id) => document.getElementById("shopify-section-" + id);
  const blocks = (root) => Array.from(root.querySelectorAll("[data-shopify-editor-block]"));
  const blockKey = (node) => node.dataset.shopifyEditorBlock ?? null;

  const phone = matchMedia("(max-width: 749px)");
  const isOpen = ({ node, column }) => column ? node.getAttribute("aria-expanded") === "true" : node.open;

  function quiet(node, apply) {
    node.classList.add("valor-editor-apply");
    apply();
    node.getBoundingClientRect();
    node.classList.remove("valor-editor-apply");
  }

  // Selection owns only the parts it actually opened. A hand-opened part
  // stays open on release. A hand-closed part ignores the next render echo.
  function remember(part) {
    const id = identity(part);
    if (!isOpen(part)) {
      if (visible.delete(id) && matches(part)) selected.dismissed = true;
      return;
    }
    // Only the cart retains manual openings through a replacement.
    if (!part.cart) return;
    const state = visible.get(id) || { sectionId: part.sectionId };
    if (part.scroller) state.top = part.scroller.scrollTop;
    if (part.row) state.line = part.cart.api.lineTarget(part.row);
    visible.set(id, state);
  }

  function matches(part) {
    return part.target !== undefined && selected?.sectionId === part.sectionId &&
      selected.block === part.target && (!part.column || phone.matches);
  }

  function apply(part) {
    const id = identity(part);
    const state = visible.get(id);
    if (state?.auto && !matches(part)) {
      visible.delete(id);
      if (isOpen(part)) quiet(part.host, () => part.set(false));
      return;
    }
    if (!state) {
      if (isOpen(part)) return remember(part);
      if (!matches(part) || selected.dismissed) return;
      visible.set(id, { sectionId: part.sectionId, auto: true });
    }
    if (!isOpen(part)) quiet(part.host, () => part.set(true));
    if (part.row) remember(part);
  }

  function cartParts(cart, sectionId) {
    const parts = [];
    if (cart.dialog) {
      parts.push({
        sectionId, cart, name: "drawer", target: null, host: cart, node: cart.dialog,
        scroller: cart.dialog.querySelector("aside"),
        set: (open) => open ? cart.showPanel(true) : cart.close(),
      });
    }
    for (const node of cart.querySelectorAll("details.valor-cart-note, details.valor-disclosures--cart")) {
      const row = node.closest("[data-cart-item]");
      const block = !row && !cart.dialog && blockKey(node);
      parts.push({
        sectionId, name: row ? "line:" + row.dataset.key : "note:" + (block || "drawer"),
        target: block || undefined, host: node, node, row, cart, set: (open) => { node.open = open; },
      });
    }
    return parts;
  }

  function blockParts(root, sectionId) {
    const parts = [];
    for (const host of blocks(root)) {
      const node = host.matches(".valor-mp__collapsible, .valor-collapsible-row") ? host :
        host.querySelector(".valor-mp__popup-dialog, .valor-footer__heading-button");
      if (!node) continue;
      const target = blockKey(host);
      const column = node.matches("button");
      parts.push({
        sectionId, name: target, target, host, node, column,
        set: column ? (open) => editor.setColumn(node, open) : (open) => { node.open = open; },
      });
    }
    return parts;
  }

  function reconcile(id) {
    const mount = mounts.get(id);
    if (!mount) return;
    if (!mount.cart) {
      mount.parts.forEach(apply);
      return;
    }
    if (!mount.cart.isConnected) return;
    mount.parts = cartParts(mount.cart, id);
    const current = new Set(mount.parts.map(identity));
    for (const [key, state] of visible) {
      if (state.sectionId !== id || current.has(key)) continue;
      visible.delete(key);
      const match = mount.cart.rowFor(state.line);
      const next = match && mount.parts.find((part) => part.row === match);
      if (next) visible.set(identity(next), state);
    }
    mount.parts.forEach(apply);
    // The bottom of the panel exists only after its folds have reopened.
    const panel = mount.parts.find((part) => part.scroller);
    const top = panel && visible.get(identity(panel))?.top;
    if (top) panel.scroller.scrollTop = top;
  }

  function mount(root, id) {
    const cart = root.querySelector("valor-cart-page, valor-cart-drawer");
    if (mounts.has(id)) return;
    if (cart && !cart.api) {
      customElements.whenDefined(cart.localName).then(() => {
        if (cart.isConnected && cart.api && wrapper(id) === root) mount(root, id);
      });
      return;
    }
    const current = { cart, parts: cart ? [] : blockParts(root, id) };
    if (!cart && !current.parts.length) return;
    const observer = new MutationObserver((changes) => {
      // Cart requests can replace the rows or the panel inside a live section.
      for (const change of changes) {
        if (change.type !== "attributes") continue;
        const part = current.parts.find((p) => p.node === change.target);
        if (part) remember(part);
      }
      if (cart && changes.some((change) => change.type === "childList" &&
        [...change.addedNodes, ...change.removedNodes].some((el) => el.nodeType === 1))) {
        reconcile(id);
      }
    });
    const onScroll = (event) => {
      const part = current.parts.find((p) => p.scroller === event.target);
      if (part) remember(part);
    };
    current.stop = () => {
      current.parts.forEach(remember);
      if (!cart) for (const part of current.parts) visible.delete(identity(part));
      observer.disconnect();
      cart?.removeEventListener("scroll", onScroll, true);
    };
    mounts.set(id, current);
    reconcile(id);
    observer.observe(cart || root, { subtree: true, childList: !!cart, attributeFilter: ["open", "aria-expanded"] });
    cart?.addEventListener("scroll", onScroll, true);
  }

  function forgetMissing(id) {
    if (wrapper(id)) return;
    for (const [key, part] of visible) if (part.sectionId === id) visible.delete(key);
    if (selected?.sectionId === id) selected = null;
    previousBlocks.delete(id);
  }

  function selectBlock(active) {
    if (!selected?.block) return;
    const root = wrapper(selected.sectionId);
    const target = root && blocks(root).find((node) => blockKey(node) === selected.block);
    if (!target) return;
    if (target.matches(".valor-header__menu-item--mega")) {
      quiet(target, () => target.classList.toggle("valor-editor-menu", active));
      return;
    }
    const look = target.closest("[data-look]");
    if (active && look) look.closest("valor-lookbook")?.goTo?.(look, { instant: true });
    const film = target.closest(".valor-video-slider__slide");
    if (active && film) film.closest("valor-video-slider")?.goTo?.(film);
    const slide = target.closest("[data-slide], .valor-announcement-bar__item");
    const host = slide?.closest("valor-slideshow, valor-announcements");
    const index = host?.slides?.indexOf(slide);
    if (!(index >= 0)) return;
    host.blockSelected = active;
    if (active) {
      host.stopAutoplay();
      quiet(host, () => host.show(index, true));
    } else host.startAutoplay();
  }

  function choose(next) {
    const previous = selected?.sectionId;
    selectBlock(false);
    selected = next;
    if (previous && previous !== next?.sectionId) reconcile(previous);
    if (next) {
      selectBlock(true);
      reconcile(next.sectionId);
    }
  }

  function receive(event) {
    const { sectionId, load } = event.detail;
    const root = wrapper(sectionId);
    if (!root?.contains(event.target)) return;
    // On startup the first block event can identify the held block or release it.
    const block = blockKey(event.target);
    const firstBlock = block && !blockSeen && selected?.sectionId === sectionId;
    if (block) blockSeen = true;
    switch (event.type) {
      case "shopify:section:unload": {
        previousBlocks.set(sectionId, new Set(blocks(root).map(blockKey)));
        const menu = root.querySelector("#MobileDrawer");
        if (menu) {
          menu.menuListeners?.abort();
          document.body.classList.remove("valor-drawer-open");
        }
        mounts.get(sectionId)?.stop();
        mounts.delete(sectionId);
        requestAnimationFrame(() => forgetMissing(sectionId));
        return;
      }
      case "shopify:section:load":
      case "shopify:section:reorder":
        mount(root, sectionId);
        if (root.querySelector(".valor-header__cart")) {
          const drawer = document.querySelector("valor-cart-drawer");
          if (drawer?.canOpen?.()) drawer.markCartIcon();
        }
        if (selected?.sectionId === sectionId) selectBlock(true);
        editor.measureHeader?.();
        break;
      case "shopify:block:select":
      case "shopify:section:select": {
        if (load && selected && selected.sectionId !== sectionId) return;
        const before = previousBlocks.get(sectionId);
        const added = block && before && !before.has(block);
        if (load && !added && !firstBlock) return;
        previousBlocks.delete(sectionId);
        choose({ sectionId, block });
        if (block && root.querySelector(".valor-header")) editor.measureHeader?.();
        break;
      }
      case "shopify:block:deselect":
      case "shopify:section:deselect":
        if (selected?.sectionId !== sectionId || (block && selected.block !== block)) return;
        choose(block ? { sectionId, block: null } : null);
        break;
    }
  }

  function dismissPanel(event) {
    const dialog = document.querySelector(":is(.valor-mp__popup-dialog, .valor-cart-drawer__dialog)[open]:not(:modal)");
    if (!dialog) return;
    const drawer = dialog.closest("valor-cart-drawer");
    if (drawer) {
      if (!event || !drawer.contains(event.target)) drawer.close();
    } else if (!event || !dialog.contains(event.target) || event.target.closest("[data-popup-close]")) {
      dialog.open = false;
    }
  }

  function start() {
    for (const root of document.querySelectorAll(".shopify-section")) {
      mount(root, root.id.slice("shopify-section-".length));
    }
    phone.addEventListener("change", () => {
      if (selected) reconcile(selected.sectionId);
    });
    document.addEventListener("click", dismissPanel, true);
    document.addEventListener("keydown", (event) => {
      if (event.key === "Escape" && !event.defaultPrevented && !document.querySelector(":modal")) dismissPanel();
    });
    editor.receive = receive;
    for (const event of editor.pending) receive(event);
    delete editor.pending;
  }

  if (document.readyState === "complete") start();
  else window.addEventListener("DOMContentLoaded", start, { once: true });
})();
