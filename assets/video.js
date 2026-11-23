/**
 * <valor-video> — autonomous custom element (was <div is="valor-video">).
 *
 * Autonomous (not a customized built-in) so it upgrades in Safari/WebKit,
 * which never shipped `is=` elements — otherwise the play button would do
 * nothing there.
 *
 * With the section's play button on:
 *  - A cover image, when there is one, carries the button that starts the
 *    video: it hides the cover, reveals the video and starts playback.
 *  - A Shopify-hosted video, which has no controls of its own, has the
 *    section's play/pause button, with a cover or without. Behind a cover it
 *    waits until the video was started.
 *
 * For YouTube and Vimeo iframes, click on the cover swaps the iframe src
 * with autoplay=1 so the video starts immediately (avoids needing the
 * full provider SDK just to trigger play).
 *
 * A layer that opens over the page (the cart drawer, the menu drawer, the
 * search panel, a product popup, the image viewer: each says so on the
 * document before it opens) pauses a video the viewer started: left going,
 * it would be heard under the layer and could not be reached. It is paused
 * where it is, and the viewer goes on with the control the video has. A video
 * that plays by itself (play button off) is muted, and goes on.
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

  // The frame's mark, which its stylesheet reads, and the play/pause button's
  // name: the button is named for what it does next.
  setPlaying(playing) {
    if (playing) this.setAttribute("data-playing", "true");
    else this.removeAttribute("data-playing");
    if (!this.toggleBtn) return;
    const label = playing ? this.toggleBtn.dataset.labelPause : this.toggleBtn.dataset.labelPlay;
    if (label) this.toggleBtn.setAttribute("aria-label", label);
  }

  // Back to the cover, whose button starts the video (again).
  showCover() {
    if (!this.coverEl) return;
    this.coverEl.removeAttribute("hidden");
    if (this.mediaEl) this.mediaEl.setAttribute("hidden", "");
  }

  // A YouTube or Vimeo player takes a pause command as a message, with no
  // script of the provider on the page; one that is not playing ignores it.
  pauseProvider(iframe) {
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

  onLayerOpen() {
    // The play button is off: the video plays by itself, muted.
    if (this.dataset.showPlayButton !== "true") return;
    const native = this.querySelector("video");
    const iframe = this.querySelector("iframe");

    if (native) {
      if (native.paused) return;
      native.pause();
      this.setPlaying(false);
      // The viewer goes on with the play/pause button or the browser's
      // controls. Markup that has neither (a section rendered by an older
      // version of the theme) has only its cover's button.
      if (!native.controls && !this.toggleBtn) this.showCover();
      return;
    }
    if (!iframe) return;

    if (this.coverEl) {
      // Behind its cover: the viewer has not started it.
      if (!this.hasAttribute("data-playing")) return;
      // Set going less than ten seconds ago: its player may not take a
      // command yet, and would then start under the layer. It is put back as it was before
      // the viewer started it, behind its cover; nothing of the video is lost.
      const STARTING_MS = 10000;
      if (Date.now() - (this._startedAt || 0) < STARTING_MS) {
        if (this._iframeSrc) iframe.src = this._iframeSrc;
        this.setPlaying(false);
        this.showCover();
        return;
      }
    }
    // Paused where it is: the viewer goes on in the provider's own player.
    this.pauseProvider(iframe);
  }

  onPlayClick() {
    const hadFocus = !!this.playBtn && document.activeElement === this.playBtn;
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
        this._startedAt = Date.now();
      } catch (e) {
        // If src isn't a valid URL for some reason, leave as-is
      }
    }

    this.setPlaying(true);
    // The cover took the button that had the focus with it: the focus goes on
    // to the play/pause button, where the keyboard can pause the video.
    if (hadFocus && this.toggleBtn) this.toggleBtn.focus({ preventScroll: true });
  }

  onToggleClick() {
    const native = this.querySelector("video");
    if (!native) return;

    if (native.paused) {
      if (!this.mute) native.muted = false;
      native
        .play()
        .then(() => {
          this.setPlaying(true);
        })
        .catch(() => {
          // Sound blocked — retry muted
          native.muted = true;
          native.play();
          this.setPlaying(true);
        });
    } else {
      native.pause();
      this.setPlaying(false);
    }
  }
}

if (!customElements.get("valor-video")) {
  customElements.define("valor-video", ValorVideo);
}
