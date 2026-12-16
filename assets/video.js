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
    this._handleProviderMessage = this.onProviderMessage.bind(this);
    this._syncNative = () => {
      const playing = !this.native.paused && !this.native.ended;
      if (playing && !this.native.seeking) this._pendingReplay = false;
      this.setPlaying(this._pendingReplay || playing);
    };
  }

  connectedCallback() {
    this.coverEl = this.querySelector("[data-video-cover]");
    this.mediaEl = this.querySelector("[data-video-media]");
    this.playBtn = this.querySelector("[data-video-play]");
    this.toggleBtn = this.querySelector("[data-video-toggle]");
    this.mute = this.dataset.mute === "true";
    this.native = this.querySelector("video");
    if (this.native && this.dataset.showPlayButton === "true") {
      for (const event of ["play", "playing", "pause", "ended", "emptied"]) this.native.addEventListener(event, this._syncNative);
      this._syncNative();
    }
    const iframe = this.querySelector("iframe");
    if (iframe && this.coverEl?.hidden && this.hasAttribute("data-playing")) this.watchPlayer(iframe);

    if (this.playBtn) this.playBtn.addEventListener("click", this._handlePlayClick);
    if (this.toggleBtn) this.toggleBtn.addEventListener("click", this._handleToggleClick);
    document.addEventListener("valor:overlay:open", this._handleLayerOpen);
    document.addEventListener("valor:lightbox:open", this._handleLayerOpen);
  }

  disconnectedCallback() {
    this.cancelNativePlay();
    this.stopWatchingPlayer();
    if (this.native) {
      for (const event of ["play", "playing", "pause", "ended", "emptied"]) this.native.removeEventListener(event, this._syncNative);
    }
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

  // Every start gets its own frame. A delayed message from a previous
  // navigation then has a different source window, even at the same origin.
  watchPlayer(iframe) {
    this.stopWatchingPlayer();
    this._player = iframe;
    const url = new URL(iframe.src);
    this._playerOrigin = url.origin;
    this._youtube = url.hostname === "www.youtube.com";
    const message = this._youtube ? { event: "listening", id: 1, channel: "widget" } : { method: "ping" };
    let delay = 200;
    const probe = () => {
      iframe.contentWindow?.postMessage(JSON.stringify(message), url.origin);
      this._probeTimer = setTimeout(probe, delay);
      delay = Math.min(delay * 2, 3000);
    };
    window.addEventListener("message", this._handleProviderMessage);
    probe();
  }

  stopWatchingPlayer() {
    clearTimeout(this._probeTimer);
    window.removeEventListener("message", this._handleProviderMessage);
    this._player = null;
    this._playerReady = false;
  }

  onProviderMessage(event) {
    if (!this._player || event.source !== this._player.contentWindow || event.origin !== this._playerOrigin) return;
    let data = event.data;
    if (typeof data === "string") {
      try { data = JSON.parse(data); } catch { return; }
    }
    const ready = this._youtube ? data?.event === "onReady" : data?.event === "ready" || data?.method === "ping";
    if (ready) {
      this._playerReady = true;
      clearTimeout(this._probeTimer);
      window.removeEventListener("message", this._handleProviderMessage);
    }
  }

  cancelNativePlay() {
    this._playRequest?.abort();
    this._playRequest = null;
    this._pendingReplay = false;
  }

  playNative() {
    this.cancelNativePlay();
    const native = this.native;
    const request = new AbortController();
    this._playRequest = request;
    // The next press already cancels this request, even if the seek ends
    // immediately and the first play event is still on its way.
    this._pendingReplay = native.ended || native.seeking;
    if (this._pendingReplay) this.setPlaying(true);
    if (native.ended) native.currentTime = 0;
    if (native.seeking) {
      // WebKit can abort play() during the seek, even on a quick restart.
      const options = { once: true, signal: request.signal };
      native.addEventListener("seeked", () => this.startNativePlayback(native, request), options);
      const cancel = () => {
        this.cancelNativePlay();
        this.setPlaying(false);
      };
      native.addEventListener("emptied", cancel, options);
      native.addEventListener("error", cancel, options);
      return;
    }
    this.startNativePlayback(native, request);
  }

  async startNativePlayback(native, request) {
    if (!this.mute) native.muted = false;
    try {
      try {
        await native.play();
      } catch (error) {
        if (this._playRequest !== request || error.name !== "NotAllowedError" || native.muted) return;
        native.muted = true;
        await native.play();
      }
    } catch {
      // A failed muted attempt leaves the play control available.
    } finally {
      if (this._playRequest === request) {
        this.cancelNativePlay();
        this._syncNative();
        if (native.paused && !native.controls && !this.toggleBtn) this.showCover();
      }
    }
  }

  onLayerOpen() {
    // The play button is off: the video plays by itself, muted.
    if (this.dataset.showPlayButton !== "true") return;
    const native = this.querySelector("video");
    const iframe = this.querySelector("iframe");

    if (native) {
      if (native.paused && !this._playRequest) return;
      this.cancelNativePlay();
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
      if (!this._playerReady) {
        this.stopWatchingPlayer();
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
      this.playNative();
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
        const player = iframe.cloneNode(false);
        player.src = url.toString();
        iframe.replaceWith(player);
        this.setPlaying(true);
        this.watchPlayer(player);
      } catch (e) {
        // If src isn't a valid URL for some reason, leave as-is
      }
    }

    // The cover took the button that had the focus with it: the focus goes on
    // to the play/pause button, where the keyboard can pause the video.
    if (hadFocus && this.toggleBtn) this.toggleBtn.focus({ preventScroll: true });
  }

  onToggleClick() {
    const native = this.querySelector("video");
    if (!native) return;

    if ((native.ended && !native.seeking && !this._pendingReplay) || (native.paused && !this._playRequest)) {
      // An ended player can still have a pending play promise in WebKit.
      this.playNative();
    } else {
      this.cancelNativePlay();
      native.pause();
      this.setPlaying(false);
    }
  }
}

if (!customElements.get("valor-video")) {
  customElements.define("valor-video", ValorVideo);
}
