/**
 * <valor-video> — autonomous custom element (was <div is="valor-video">).
 *
 * Autonomous (not a customized built-in) so it upgrades in Safari/WebKit,
 * which never shipped `is=` elements — otherwise the play button would do
 * nothing there.
 *
 * Handles two play modes:
 *  1. Cover image visible → click play hides cover, reveals video, starts playback.
 *  2. No cover (Shopify-hosted video, play button on) → toggle button pauses/plays.
 *
 * For YouTube and Vimeo iframes, click on the cover swaps the iframe src
 * with autoplay=1 so the video starts immediately (avoids needing the
 * full provider SDK just to trigger play).
 *
 * A layer that opens over the page (the cart drawer, the menu drawer, the
 * search panel, a product popup, the image viewer: each says so on the
 * document before it opens) pauses a video the viewer started: left going,
 * it would be heard under the layer and could not be reached. A video that
 * plays by itself (play button off) is muted, and goes on.
 */
class ValorVideo extends HTMLElement {
  constructor() {
    super();
    this._handlePlayClick = this.onPlayClick.bind(this);
    this._handleToggleClick = this.onToggleClick.bind(this);
    this._handleLayerOpen = this.onLayerOpen.bind(this);
  }

  connectedCallback() {
    this.coverEl = this.querySelector("[data-video-cover]");
    this.mediaEl = this.querySelector("[data-video-media]");
    this.playBtn = this.querySelector("[data-video-play]");
    this.toggleBtn = this.querySelector("[data-video-toggle]");
    this.mute = this.dataset.mute === "true";

    if (this.playBtn) this.playBtn.addEventListener("click", this._handlePlayClick);
    if (this.toggleBtn) this.toggleBtn.addEventListener("click", this._handleToggleClick);
    document.addEventListener("valor:overlay:open", this._handleLayerOpen);
    document.addEventListener("valor:lightbox:open", this._handleLayerOpen);
  }

  disconnectedCallback() {
    if (this.playBtn) this.playBtn.removeEventListener("click", this._handlePlayClick);
    if (this.toggleBtn) this.toggleBtn.removeEventListener("click", this._handleToggleClick);
    document.removeEventListener("valor:overlay:open", this._handleLayerOpen);
    document.removeEventListener("valor:lightbox:open", this._handleLayerOpen);
  }

  // Back to the cover, whose button starts the video (again).
  showCover() {
    if (!this.coverEl) return;
    this.coverEl.removeAttribute("hidden");
    if (this.mediaEl) this.mediaEl.setAttribute("hidden", "");
  }

  onLayerOpen() {
    // The play button is off: the video plays by itself, muted.
    if (this.dataset.showPlayButton !== "true") return;
    const native = this.querySelector("video");
    const iframe = this.querySelector("iframe");

    if (native) {
      if (native.paused) return;
      native.pause();
      this.removeAttribute("data-playing");
      // A video with neither the browser's controls nor the play/pause button
      // has only its cover's button to be started with: it goes on from where
      // it was paused.
      if (!native.controls && !this.toggleBtn) this.showCover();
      return;
    }
    if (!iframe) return;

    if (this.coverEl) {
      // A YouTube or Vimeo player the viewer started from the cover. Without
      // the provider's script it cannot be told apart whether it still plays,
      // so the player goes back to what it was before the viewer started it,
      // behind its cover: the video starts from its beginning next time.
      if (!this.hasAttribute("data-playing")) return;
      if (this._iframeSrc) iframe.src = this._iframeSrc;
      this.removeAttribute("data-playing");
      this.showCover();
      return;
    }
    // No cover: the viewer starts and stops the video in the provider's own
    // player. Both providers' players take a pause command as a message, with
    // no script of theirs on the page; one that is not playing ignores it.
    try {
      const url = new URL(iframe.src);
      let command = null;
      if (url.hostname.indexOf("youtube") !== -1) command = { event: "command", func: "pauseVideo", args: "" };
      else if (url.hostname.indexOf("vimeo") !== -1) command = { method: "pause" };
      if (command && iframe.contentWindow) iframe.contentWindow.postMessage(JSON.stringify(command), url.origin);
    } catch (e) {
      // No address to send to: nothing to pause.
    }
  }

  onPlayClick() {
    // Hide cover, show media
    if (this.coverEl) this.coverEl.setAttribute("hidden", "");
    if (this.mediaEl) this.mediaEl.removeAttribute("hidden");

    // Trigger playback based on what's inside .valor-video__media
    const native = this.querySelector("video");
    const iframe = this.querySelector("iframe");

    if (native) {
      if (!this.mute) native.muted = false;
      native.play().catch(() => {
        // Autoplay with sound was blocked → fall back to muted
        native.muted = true;
        native.play().catch(() => {
          /* user gesture required */
        });
      });
    } else if (iframe) {
      // Add autoplay=1 (and mute=1 if needed) to the iframe URL to start playback
      try {
        const url = new URL(iframe.src);
        // Kept, so the player can be put back as it was (onLayerOpen).
        if (!this._iframeSrc) this._iframeSrc = iframe.src;
        url.searchParams.set("autoplay", "1");
        if (this.mute) {
          // YouTube uses mute=1, Vimeo uses muted=1
          if (url.hostname.indexOf("youtube") !== -1) url.searchParams.set("mute", "1");
          if (url.hostname.indexOf("vimeo") !== -1) url.searchParams.set("muted", "1");
        }
        iframe.src = url.toString();
      } catch (e) {
        // If src isn't a valid URL for some reason, leave as-is
      }
    }

    this.setAttribute("data-playing", "true");
  }

  onToggleClick() {
    const native = this.querySelector("video");
    if (!native) return;

    if (native.paused) {
      if (!this.mute) native.muted = false;
      native
        .play()
        .then(() => {
          this.setAttribute("data-playing", "true");
        })
        .catch(() => {
          // Sound blocked — retry muted
          native.muted = true;
          native.play();
          this.setAttribute("data-playing", "true");
        });
    } else {
      native.pause();
      this.removeAttribute("data-playing");
    }
  }
}

if (!customElements.get("valor-video")) {
  customElements.define("valor-video", ValorVideo);
}
