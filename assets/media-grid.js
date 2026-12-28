if (!customElements.get("valor-media-grid")) {
  customElements.define("valor-media-grid", class extends HTMLElement {
    constructor() {
      super();
      this.addEventListener("click", (event) => {
        const tile = event.target.closest("button[data-media-src]");
        if (!tile) return;

        // Keep the grid's displayed tiles in order for this opening, even across a resize.
        const tiles = Array.from(this.querySelectorAll("button[data-media-src]"))
          .filter((button) => button.getClientRects().length > 0);
        const items = tiles.map((button) => {
          const src = button.dataset.mediaSrc;
          const videoId = button.dataset.videoId;
          const { alt, srcset } = button.querySelector("img");
          if (videoId) return { src, alt, video: document.getElementById(videoId) };
          return { src, alt, srcset, sizes: "100vw" };
        });

        // A pointer click does not focus a button in every browser. Give the
        // native dialog a return target before it moves focus inside.
        tile.focus({ preventScroll: true });
        document.dispatchEvent(new CustomEvent("valor:lightbox:open", {
          detail: { items, index: tiles.indexOf(tile) },
        }));
      });
    }
  });
}
