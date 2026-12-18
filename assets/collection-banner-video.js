/* The responsive picture stays behind the active film, including while play is pending. */
(function () {
  "use strict";

  if (!window.customElements || customElements.get("valor-banner-video")) return;

  const desktop = window.matchMedia("(min-width: 750px)");
  const reduced = window.matchMedia("(prefers-reduced-motion: reduce)");

  class ValorBannerVideo extends HTMLElement {
    constructor() {
      super();
      this.update = this.update.bind(this);
      this.onToggle = this.onToggle.bind(this);
      this.paused = reduced.matches;
      this.attempt = 0;
      this.movies = new Map();
    }

    connectedCallback() {
      this.toggle = this.querySelector("[data-banner-video-toggle]");
      this.toggle.addEventListener("click", this.onToggle);
      desktop.addEventListener("change", this.update);
      this.update();
    }

    disconnectedCallback() {
      this.toggle.removeEventListener("click", this.onToggle);
      desktop.removeEventListener("change", this.update);
      this.stop();
      this.source = null;
    }

    update() {
      const source = this.querySelector(desktop.matches ? "template[data-desktop]" : "template[data-mobile]");
      if (source && source === this.source) return;
      this.stop();
      this.source = source;
      this.toggle.hidden = !source;
      if (source && !this.paused) this.play();
      else this.render(false);
    }

    stop() {
      this.attempt++;
      if (this.video) {
        this.video.pause();
        this.video.hidden = true;
        this.video.removeAttribute("data-frame");
        this.video = null;
      }
    }

    activate() {
      const film = this.source.content.querySelector("video");
      // Strip both preview requests while inert. A fresh player leaves any pending
      // source selection and queued errors on the template's own nodes.
      film.removeAttribute("poster");
      film.querySelectorAll("img").forEach((img) => img.remove());
      const video = document.importNode(film, true);
      video.setAttribute("aria-hidden", "true");
      video.muted = true;
      video.addEventListener("error", () => this.failed(video), true);
      video.addEventListener("pause", () => {
        if (this.video === video && video.paused && !this.paused) this.pause();
      });
      this.movies.set(this.source, video);
      this.insertBefore(video, this.toggle);
      return video;
    }

    async play() {
      const attempt = ++this.attempt;
      const existing = this.movies.get(this.source);
      const video = existing || this.activate();
      this.video = video;
      video.hidden = false;
      // The control can cancel a pending start. Only a successful start reveals the film.
      this.render(true);
      try {
        if (existing && (video.error || video.networkState === video.NETWORK_NO_SOURCE)) video.load();
        await video.play();
        if (this.attempt !== attempt) return;
        video.setAttribute("data-frame", "");
      } catch {
        if (this.attempt === attempt) this.failed(video);
      }
    }

    failed(video) {
      video.removeAttribute("data-frame");
      if (this.video === video) this.pause();
    }

    pause() {
      this.attempt++;
      this.paused = true;
      this.video.pause();
      this.render(false);
    }

    render(playing) {
      this.toggle.dataset.playing = String(playing);
      this.toggle.setAttribute("aria-label", playing ? this.toggle.dataset.labelPause : this.toggle.dataset.labelPlay);
    }

    onToggle() {
      if (this.paused) {
        this.paused = false;
        this.play();
      } else {
        this.pause();
      }
    }
  }

  customElements.define("valor-banner-video", ValorBannerVideo);
})();
