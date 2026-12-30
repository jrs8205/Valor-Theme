// Muted inline films share playback, but each owner chooses its frame and control.
window.ValorVideoPlayback ??= class extends HTMLElement {
  watchPlayback(target) {
    this.motion = matchMedia("(prefers-reduced-motion: reduce)");
    this.wantsPlay ??= !this.motion.matches;
    this.visible = false;
    this.abort = new AbortController();
    const { signal } = this.abort;
    document.addEventListener("visibilitychange", () => this.sync(), { signal });
    this.motion.addEventListener("change", () => {
      if (this.motion.matches) {
        this.wantsPlay = false;
        this.reduceMotion();
      }
    }, { signal });
    // Touching the viewport boundary alone should not start a download.
    this.intersection = new IntersectionObserver((entries) => {
      if (signal.aborted) return;
      this.visible = entries.at(-1).intersectionRatio > 0;
      this.sync();
    }, { threshold: [0, Number.EPSILON] });
    this.intersection.observe(target);
  }

  disconnectedCallback() {
    this.abort?.abort();
    this.intersection?.disconnect();
    this.release();
  }

  reduceMotion() {
    this.sync();
  }

  togglePlayback() {
    this.wantsPlay = !this.wantsPlay;
    this.sync();
  }

  setPlaying(playing) {
    const button = this.playbackButton;
    if (!button) return;
    button.classList.toggle("is-playing", playing);
    button.setAttribute("aria-label", playing ? this.dataset.pause : this.dataset.play);
  }

  release() {
    if (!this.video) return;
    this.pauseVideo();
    this.video.remove();
    this.video = null;
  }

  pauseVideo() {
    this.video?.pause();
    this.setPlaying(false);
  }

  canPlay() {
    return this.isConnected && this.visible && !document.hidden && this.wantsPlay;
  }

  activate() {
    const host = this.videoHost;
    const source = host.querySelector("template").content.querySelector("video");
    // Discard both generated previews while inert. Only the responsive cover paints.
    source.removeAttribute("poster");
    source.querySelectorAll("img").forEach((img) => img.remove());
    const video = document.importNode(source, true);
    video.muted = true;
    video.disablePictureInPicture = true;
    video.setAttribute("aria-hidden", "true");
    video.addEventListener("volumechange", () => { if (!video.muted) video.muted = true; });
    // Keep the presented frame through every pause, including a trip off screen.
    if (video.requestVideoFrameCallback) {
      video.requestVideoFrameCallback(() => video.classList.add("is-ready"));
    }
    video.addEventListener("playing", () => {
      if (video !== this.video || !this.canPlay()) return video.pause();
      if (video.paused || video.readyState < video.HAVE_CURRENT_DATA) return;
      if (!video.requestVideoFrameCallback) video.classList.add("is-ready");
      this.setPlaying(true);
    });
    this.video = video;
    host.append(video);
  }

  sync() {
    if (!this.canPlay()) return this.pauseVideo();
    if (!this.video) this.activate();
    const video = this.video;
    if (!video.paused) return;
    // Buffered playback can resume without a new playing event.
    if (video.classList.contains("is-ready")) this.setPlaying(true);
    video.play().catch(() => {
      if (this.video !== video || !this.canPlay() || !video.paused) return;
      this.wantsPlay = false;
      this.pauseVideo();
    });
  }
};
