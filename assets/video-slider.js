if (!customElements.get("valor-video-slider")) {
  const slideSelector = ".valor-video-slider__slide";
  const toggleSelector = ".valor-video-slider__toggle";

  class ValorVideoSlider extends HTMLElement {
    connectedCallback() {
      this.track = this.querySelector(".valor-video-slider__track");
      if (!this.track) return;
      this.viewport = this.track.parentElement;
      this.slides = Array.from(this.track.children);
      // Reordering a section reconnects its existing slides.
      this.index = this.position = this.target = this.slides.findIndex((slide) => slide.hasAttribute("aria-current"));
      this.motion = matchMedia("(prefers-reduced-motion: reduce)");
      this.wantsPlay ??= !this.motion.matches;
      this.visible = false;
      this.suppressClick = false;
      this.abort = new AbortController();
      const options = { signal: this.abort.signal };
      const listen = (node, type, fn) => node.addEventListener(type, fn.bind(this), options);
      listen(this, "click", this.clickSlide);
      listen(this.track, "focusin", this.focusSlide);
      listen(document, "visibilitychange", this.sync);
      listen(this.motion, "change", this.changeMotion);
      if (this.slides.length > 1) {
        listen(this.viewport, "pointerdown", this.startDrag);
        listen(this.viewport, "pointermove", this.drag);
        listen(this.viewport, "pointerup", this.endDrag);
        listen(this.viewport, "pointercancel", this.endDrag);
        listen(this.viewport, "wheel", this.wheel);
      }

      this.resize = new ResizeObserver(() => this.layout());
      this.resize.observe(this.viewport);
      this.intersection = new IntersectionObserver(([entry]) => {
        this.visible = entry.isIntersecting;
        this.sync();
      });
      this.intersection.observe(this.viewport);
      this.layout();
    }

    disconnectedCallback() {
      this.abort?.abort();
      this.resize?.disconnect();
      this.intersection?.disconnect();
      this.cancel();
      this.release();
      this.copies?.forEach((copy) => copy.remove());
      this.copies = null;
      this.pointer = null;
    }

    wrap(index) {
      const n = this.slides.length;
      return ((index % n) + n) % n;
    }

    layout() {
      const style = getComputedStyle(this.track);
      this.direction = style.direction === "rtl" ? -1 : 1;
      this.scale = parseFloat(style.getPropertyValue("--film-scale"));
      this.step = parseFloat(getComputedStyle(this.viewport, "::before").width) / this.scale + parseFloat(style.columnGap);
      if (!this.step) return;
      const side = this.slides.length === 1 ? 0 : Math.ceil(this.viewport.clientWidth / (2 * this.step)) + 1;
      if (!this.copies || side !== this.side) {
        this.side = side;
        this.copies?.forEach((copy) => copy.remove());
        this.copies = [];
        for (let i = 0; i < side; i++) {
          this.track.prepend(this.copy(-1 - i));
          this.track.append(this.copy(i));
        }
      }
      this.paint();
    }

    copy(index) {
      // Only the cover, product strip and decorative mark repeat.
      const source = this.slides[this.wrap(index)];
      const copy = document.createElement("div");
      copy.className = source.className;
      copy.setAttribute("aria-hidden", "true");
      copy.append(source.querySelector(".valor-video-slider__still").cloneNode(true));
      this.copies.push(copy);
      return copy;
    }

    paint() {
      // Keep exactly one enlargement in the track. During a glide its extra
      // width is shared by the two frames nearest the centre, preserving gaps.
      const offset = this.side + this.wrap(this.position);
      this.track.style.setProperty("--film-offset", offset);
      const left = Math.floor(offset);
      const fraction = offset - left;
      for (const node of this.zoomed || []) node.style.setProperty("--film-zoom", 1);
      const a = this.track.children[left];
      const b = this.track.children[left + 1];
      a.style.setProperty("--film-zoom", 1 + (1 - fraction) * (this.scale - 1));
      this.zoomed = [a];
      if (fraction && b) {
        b.style.setProperty("--film-zoom", 1 + fraction * (this.scale - 1));
        this.zoomed.push(b);
      }
    }

    cancel() {
      cancelAnimationFrame(this.frame);
      clearTimeout(this.settle);
      this.frame = this.settle = null;
    }

    move(target, instant = false) {
      this.cancel();
      this.target = target;
      const start = this.position;
      const distance = target - start;
      if (distance) this.release();
      if (instant || this.motion.matches || !distance) {
        this.finish();
        return;
      }
      const began = performance.now();
      const tick = (now) => {
        const progress = Math.min(1, Math.max(0, now - began) / 330);
        if (progress === 1) return this.finish();
        this.position = start + distance * (1 - (1 - progress) ** 3);
        this.paint();
        this.frame = requestAnimationFrame(tick);
      };
      this.frame = requestAnimationFrame(tick);
    }

    finish() {
      this.cancel();
      const focused = this.track.contains(document.activeElement);
      const index = this.wrap(this.target);
      if (this.index !== index) {
        this.slides[this.index].removeAttribute("aria-current");
        this.wantsPlay = !this.motion.matches;
        this.index = index;
      }
      this.position = this.target = index;
      const slide = this.slides[index];
      slide.setAttribute("aria-current", "true");
      this.paint();
      if (focused && (!slide.contains(document.activeElement) ||
          document.activeElement.matches(".valor-video-slider__select"))) {
        slide.querySelector("a, " + toggleSelector).focus({ preventScroll: true });
      }
      this.sync();
    }

    // The editor and keyboard use originals in merchant order, never copies.
    goTo(slide) {
      const index = this.slides.indexOf(slide);
      if (index >= 0) this.move(index, true);
    }

    focusSlide(event) {
      const slide = event.target.closest(slideSelector);
      const box = slide.getBoundingClientRect();
      const view = this.viewport.getBoundingClientRect();
      if (box.right <= view.left || box.left >= view.right) this.goTo(slide);
    }

    clickSlide(event) {
      const target = event.target;
      if (this.suppressClick && event.detail && this.viewport.contains(target)) {
        event.preventDefault();
        this.suppressClick = false;
        return;
      }
      if (target.closest(".valor-video-slider__prev")) return this.move(this.target - 1);
      if (target.closest(".valor-video-slider__next")) return this.move(this.target + 1);
      const slide = target.closest(slideSelector);
      if (!slide) return;
      if (target.closest(toggleSelector)) {
        this.wantsPlay = !this.wantsPlay;
        this.sync();
      } else if (slide !== this.slides[this.index]) {
        const slot = Array.prototype.indexOf.call(this.track.children, slide) - this.side;
        // A backward glide can be one turn below zero. Keep the clicked
        // frame in that same turn rather than traversing the whole row.
        const turn = Math.floor(this.position / this.slides.length);
        this.move(slot + turn * this.slides.length);
      }
    }

    startDrag(event) {
      this.suppressClick = false;
      if (event.button !== 0 || !event.isPrimary || event.target.closest(toggleSelector)) return;
      this.pointer = { id: event.pointerId, x: event.clientX, y: event.clientY };
    }

    drag(event) {
      const pointer = this.pointer;
      if (pointer?.id !== event.pointerId) return;
      const dx = event.clientX - pointer.x;
      if (pointer.start == null) {
        if (Math.abs(dx) < 6 || Math.abs(dx) < Math.abs(event.clientY - pointer.y)) return;
        this.cancel();
        this.release();
        this.suppressClick = true;
        pointer.start = this.position;
        if (event.isTrusted) this.viewport.setPointerCapture(event.pointerId);
      }
      this.position = pointer.start - this.direction * dx / this.step;
      if (!this.motion.matches) this.paint();
    }

    endDrag(event) {
      if (this.pointer?.id !== event.pointerId) return;
      const moved = this.pointer.start != null;
      this.pointer = null;
      if (moved) this.move(Math.round(this.position));
    }

    wheel(event) {
      if (event.ctrlKey || Math.abs(event.deltaX) <= Math.abs(event.deltaY)) return;
      event.preventDefault();
      this.cancel();
      this.release();
      const unit = event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? this.viewport.clientWidth : 1;
      this.position += this.direction * event.deltaX * unit / this.step;
      if (!this.motion.matches) this.paint();
      this.settle = setTimeout(() => this.move(Math.round(this.position)), 100);
    }

    changeMotion() {
      if (this.motion.matches) {
        this.wantsPlay = false;
        this.move(this.target, true);
      }
    }

    setPlaying(playing) {
      const button = this.slides[this.index].querySelector(toggleSelector);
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
      return this.isConnected && this.visible && !document.hidden && this.wantsPlay && !this.frame && !this.settle && this.pointer?.start == null;
    }

    sync() {
      if (!this.canPlay()) {
        this.pauseVideo();
        return;
      }
      if (!this.video) {
        const slide = this.slides[this.index];
        const video = slide.querySelector("template").content.querySelector("video").cloneNode(true);
        video.removeAttribute("poster");
        video.muted = true;
        video.disablePictureInPicture = true;
        video.setAttribute("aria-hidden", "true");
        video.addEventListener("volumechange", () => { if (!video.muted) video.muted = true; });
        // Wait just once per player. Once a frame has been presented it
        // stays on screen, even while the shopper or the viewport pauses it.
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
        slide.append(video);
      }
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
  }

  customElements.define("valor-video-slider", ValorVideoSlider);
}
