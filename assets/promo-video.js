if (!customElements.get("valor-promo-video")) {
  customElements.define("valor-promo-video", class extends window.ValorVideoPlayback {
    connectedCallback() {
      // When already registered, the element can connect before its sibling button is parsed.
      const connect = () => {
        if (!this.isConnected || (this.abort && !this.abort.signal.aborted)) return;
        const card = this.closest(".valor-promo-card");
        this.videoHost = this;
        this.watchPlayback(card);
        this.playbackButton = card.querySelector(".valor-promo-card__toggle");
        if (!this.playbackButton) return;
        this.playbackButton.hidden = false;
        this.playbackButton.addEventListener("click", () => this.togglePlayback(), { signal: this.abort.signal });
      };
      if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", connect, { once: true });
      else connect();
    }
  });
}
