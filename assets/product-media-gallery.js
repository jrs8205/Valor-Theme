/**
 * <valor-product-media>
 *
 * Handles the product gallery:
 *   - Thumbnail switching (when shown)
 *   - Swipe navigation on touch devices (always when >1 image)
 *   - Click navigation arrows on the main image (always when >1 image)
 *   - Lightbox opening on tap/click (when enabled, images only)
 *   - Variant image switching via 'valor:gallery:set-media' event
 *   - Video, external video and 3D model media (snippets/product-media.liquid)
 *
 * Video and 3D media: an item marked [data-media-rich] shows its preview
 * image and a control ([data-media-activate]). Activating it clones the
 * player from the item's <template data-media-template> onto its stage
 * ([data-media-stage]) and marks the item [data-media-live]. One item is live
 * at a time; leaving it stops the player and brings the preview back. A video
 * player is taken off the stage again. A 3D viewer is built once and kept,
 * paused and out of sight: Shopify's viewer controls keep every viewer they
 * were given and cannot be taken down, so a new viewer per visit would pile
 * them up. On a
 * computer, in the one-at-a-time layout, moving to such an item with the
 * gallery's own controls makes it live; on phones and tablets, and on page
 * load, the shopper starts it.
 *
 * Variant change protocol:
 *   gallery.dispatchEvent(new CustomEvent('valor:gallery:set-media', {
 *     detail: { mediaId: '...' }
 *   }));
 */
class ValorProductMedia extends HTMLElement {
  constructor() {
    super();
    this._handleThumbClick = this.onThumbClick.bind(this);
    this._handleProgressClick = this.onProgressClick.bind(this);
    this._handleGridClick = this.onGridClick.bind(this);
    this._handleMainClick = this.onMainClick.bind(this);
    this._handleSetMedia = this.onSetMedia.bind(this);
    this._handleTouchStart = this.onTouchStart.bind(this);
    this._handleTouchEnd = this.onTouchEnd.bind(this);
    this._handlePrevClick = this.onPrevClick.bind(this);
    this._handleNextClick = this.onNextClick.bind(this);
    this._handleThumbsScroll = this.onThumbsScroll.bind(this);
    this._handleThumbsPrev = this.onThumbsPrevClick.bind(this);
    this._handleThumbsNext = this.onThumbsNextClick.bind(this);
    this._handleResize = this.updateThumbsNavState.bind(this);
    this._handleActivate = this.onActivateClick.bind(this);
    this._handleLayout = this.stopHiddenMedia.bind(this);
    this._handleViewerOpen = this.stopAllMedia.bind(this);
  }

  connectedCallback() {
    this.mainItems = Array.from(this.querySelectorAll(".valor-product-media__main-item"));
    this.thumbs = Array.from(this.querySelectorAll(".valor-product-media__thumb"));
    this.mainEl = this.querySelector(".valor-product-media__main");
    this.prevBtn = this.querySelector("[data-gallery-prev]");
    this.nextBtn = this.querySelector("[data-gallery-next]");
    this.counterEl = this.querySelector("[data-gallery-counter]");
    this.progressEl = this.querySelector("[data-gallery-progress]");
    this.progressButtons = Array.from(this.querySelectorAll("[data-gallery-progress-button]"));
    this.gridItems = Array.from(this.querySelectorAll("[data-gallery-grid-item]"));
    this.thumbsTrack = this.querySelector("[data-thumbs-track]");
    this.thumbsPrev = this.querySelector("[data-thumbs-prev]");
    this.thumbsNext = this.querySelector("[data-thumbs-next]");
    this.lightboxEnabled = this.dataset.lightboxEnabled !== "false";
    this.richItems = Array.from(this.querySelectorAll("[data-media-rich]"));
    this.xrButton = this.querySelector("[data-shopify-xr]");
    this.addEventListener("click", this._handleActivate);
    window.addEventListener("resize", this._handleLayout);
    document.addEventListener("valor:lightbox:open", this._handleViewerOpen);
    document.addEventListener("valor:overlay:open", this._handleViewerOpen);

    this.thumbs.forEach((t) => t.addEventListener("click", this._handleThumbClick));
    this.progressButtons.forEach((button) => button.addEventListener("click", this._handleProgressClick));
    this.gridItems.forEach((button) => button.addEventListener("click", this._handleGridClick));
    this.mainItems.forEach((m) => m.addEventListener("click", this._handleMainClick));
    this.addEventListener("valor:gallery:set-media", this._handleSetMedia);

    if (this.prevBtn) this.prevBtn.addEventListener("click", this._handlePrevClick);
    if (this.nextBtn) this.nextBtn.addEventListener("click", this._handleNextClick);

    // Thumbnail scroll arrows: hidden by default, revealed only when the
    // track overflows. Update on scroll, on resize, and once on init.
    if (this.thumbsTrack) {
      this.thumbsTrack.addEventListener("scroll", this._handleThumbsScroll, { passive: true });
      window.addEventListener("resize", this._handleResize);
      if (this.thumbsPrev) this.thumbsPrev.addEventListener("click", this._handleThumbsPrev);
      if (this.thumbsNext) this.thumbsNext.addEventListener("click", this._handleThumbsNext);
      // Defer to next frame so layout is settled before measuring
      requestAnimationFrame(() => this.updateThumbsNavState());
    }

    // Swipe support on the main image area (touch devices)
    if (this.mainEl && this.mainItems.length > 1) {
      this.mainEl.addEventListener("touchstart", this._handleTouchStart, { passive: true });
      this.mainEl.addEventListener("touchend", this._handleTouchEnd, { passive: true });
    }

    this.updateNavState();
    this.setupXr();

    // Per-color image grouping (opt-in, product page only). Active only when
    // the root carries data-color-grouping; filters media to the selected color.
    this.colorGrouping = this.dataset.colorGrouping === "true";
    if (this.colorGrouping) this.initColorGrouping();
  }

  getActiveIndex() {
    return this.mainItems.findIndex((item) => item.classList.contains("is-active"));
  }

  onThumbClick(e) {
    const btn = e.currentTarget;
    const mediaId = btn.dataset.thumbFor;
    if (!mediaId) return;
    this.setActiveMedia(mediaId);
    this.activateOnArrival();
  }

  onProgressClick(e) {
    const btn = e.currentTarget;
    const mediaId = btn.dataset.mediaId;
    if (!mediaId) return;
    this.setActiveMedia(mediaId);
    this.activateOnArrival();
  }

  onGridClick(e) {
    const btn = e.currentTarget;
    if (!this.lightboxEnabled || !this.isImageItem(btn)) return;
    e.preventDefault();
    this.openLightbox(btn.dataset.mediaId);
  }

  // An item with no media type is an image: galleries rendered before video
  // and 3D support only had images.
  isImageItem(item) {
    return !item.dataset.mediaType || item.dataset.mediaType === "image";
  }

  onSetMedia(e) {
    const mediaId = e.detail && e.detail.mediaId;
    if (!mediaId) return;
    if (this.colorGrouping) {
      const target = this.mainItems.find((it) => String(it.dataset.mediaId) === String(mediaId));
      // The variant's featured image isn't in the active color group; let the
      // color filter pick the first visible image instead of blanking the main.
      if (target && target.classList.contains("is-color-hidden")) return;
    }
    this.setActiveMedia(mediaId);
  }

  setActiveMedia(mediaId) {
    this.mainItems.forEach((item) => {
      const match = String(item.dataset.mediaId) === String(mediaId);
      if (match) {
        item.classList.add("is-active");
        item.removeAttribute("hidden");
      } else {
        item.classList.remove("is-active");
        item.setAttribute("hidden", "");
      }
    });
    this.thumbs.forEach((thumb) => {
      thumb.classList.toggle("is-active", String(thumb.dataset.thumbFor) === String(mediaId));
    });
    this.progressButtons.forEach((button) => {
      button.setAttribute("aria-current", String(button.dataset.mediaId) === String(mediaId) ? "true" : "false");
    });
    this.gridItems.forEach((button) => {
      button.classList.toggle("is-active", String(button.dataset.mediaId) === String(mediaId));
    });
    // Only the media in view may be live.
    this.richItems.forEach((item) => {
      if (String(item.dataset.mediaId) !== String(mediaId)) this.deactivateMedia(item);
    });
    this.updateXrTarget(mediaId);
    const activeThumb = this.thumbs.find((t) => t.classList.contains("is-active"));
    if (activeThumb) {
      const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
      activeThumb.scrollIntoView({
        behavior: reduce ? "auto" : "smooth",
        block: "nearest",
        inline: "center",
      });
    }
    this.updateNavState();
    this.updateThumbsNavState();
  }

  // No media is in view (a colour without any). An item left marked active
  // while out of sight could still be acted on: an arrow would start its
  // video again, and the AR button would open its model. With none active
  // the gallery's controls have nothing to act on, and the AR button points
  // at the product's first model, as it was rendered.
  clearActiveMedia() {
    this.mainItems.forEach((item) => {
      item.classList.remove("is-active");
      item.setAttribute("hidden", "");
    });
    this.thumbs.forEach((thumb) => thumb.classList.remove("is-active"));
    this.progressButtons.forEach((button) => button.setAttribute("aria-current", "false"));
    this.gridItems.forEach((button) => button.classList.remove("is-active"));
    this.updateXrTarget(null);
  }

  setActiveByIndex(index) {
    const total = this.mainItems.length;
    if (total === 0) return;
    // Wrap around for continuous swipe feel
    if (index < 0) index = total - 1;
    if (index >= total) index = 0;
    const item = this.mainItems[index];
    if (item) this.setActiveMedia(item.dataset.mediaId);
  }

  // Step within the currently visible items. With color grouping off, the
  // visible set is every main item, so behavior is unchanged.
  step(direction) {
    const visible = this.colorGrouping ? this.getVisibleMainItems() : this.mainItems;
    if (!visible.length) return;
    const active = this.mainItems[this.getActiveIndex()];
    let pos = visible.indexOf(active);
    if (pos === -1) pos = 0;
    let nextPos = pos + direction;
    if (nextPos < 0) nextPos = visible.length - 1;
    if (nextPos >= visible.length) nextPos = 0;
    const target = visible[nextPos];
    if (target) this.setActiveMedia(target.dataset.mediaId);
  }

  next() {
    this.step(1);
  }
  prev() {
    this.step(-1);
  }

  onPrevClick(e) {
    e.preventDefault();
    e.stopPropagation();
    this.prev();
    this.activateOnArrival();
    this.keepFocusFrom(e.currentTarget);
  }

  onNextClick(e) {
    e.preventDefault();
    e.stopPropagation();
    this.next();
    this.activateOnArrival();
    this.keepFocusFrom(e.currentTarget);
  }

  // With the arrows setting off, an arrow can show on one media (a live
  // player) and be hidden on the media it leads to. The focus it had goes to
  // that media, so the keyboard is not left on a button that is gone.
  keepFocusFrom(arrow) {
    if (document.activeElement !== arrow || arrow.getClientRects().length > 0) return;
    const active = this.mainItems[this.getActiveIndex()];
    if (!active) return;
    const target = active.hasAttribute("data-media-rich")
      ? active.querySelector("[data-media-activate]:not([hidden])")
      : active;
    if (target) target.focus({ preventScroll: true });
  }

  updateNavState() {
    // Count within the visible set so the counter/progress reflect the
    // selected color when filtering; identical to before when grouping is off.
    const items = this.colorGrouping ? this.getVisibleMainItems() : this.mainItems;
    const activeItem = this.mainItems[this.getActiveIndex()];
    const i = activeItem ? items.indexOf(activeItem) : -1;
    const total = items.length;
    // With one media in view, or none (a colour with one image, or with no
    // media at all), there is nowhere to step: the arrows go, as the counter
    // does below.
    if (this.prevBtn) this.prevBtn.hidden = total <= 1;
    if (this.nextBtn) this.nextBtn.hidden = total <= 1;
    if (this.counterEl) {
      if (i >= 0 && total > 1) {
        this.counterEl.textContent = i + 1 + " / " + total;
        this.counterEl.removeAttribute("hidden");
      } else {
        this.counterEl.setAttribute("hidden", "");
      }
    }

    if (this.progressEl && i >= 0 && total > 1) {
      const width = 100 / total;
      this.progressEl.dataset.activeIndex = String(i);
      this.progressEl.style.setProperty("--gallery-progress-width", width + "%");
      this.progressEl.style.setProperty("--gallery-progress-left", i * width + "%");
    }
  }

  onMainClick(e) {
    if (!this.isImageItem(e.currentTarget)) return;
    if (!this.lightboxEnabled) return;
    if (this._suppressClick) {
      this._suppressClick = false;
      return;
    }
    e.preventDefault();
    this.openLightbox(e.currentTarget.dataset.mediaId);
  }

  openLightbox(mediaId) {
    // Show the currently visible images — the selected color's when grouping
    // is on, otherwise every image. Video and 3D media play in the gallery,
    // not in the image viewer. Index is resolved from the clicked media id.
    const visible = this.colorGrouping ? this.getVisibleMainItems() : this.mainItems;
    const source = visible.filter((item) => this.isImageItem(item));
    if (!source.some((item) => String(item.dataset.mediaId) === String(mediaId))) return;
    const images = source.map((item) => ({
      src: item.dataset.mediaSrc,
      srcset: item.dataset.mediaSrcset,
      sizes: "100vw",
      alt: item.dataset.mediaAlt || "",
    }));
    const index = source.findIndex((item) => String(item.dataset.mediaId) === String(mediaId));

    // Before the viewer opens, not after: a player that had the keyboard
    // focus hands it to its control, and the viewer returns the focus there
    // when it closes.
    this.stopAllMedia();
    document.dispatchEvent(
      new CustomEvent("valor:lightbox:open", {
        detail: { images: images, index: index },
      }),
    );
  }

  onTouchStart(e) {
    // A gesture inside a live player belongs to the player: scrubbing a
    // video, rotating a model.
    if (e.target && e.target.closest && e.target.closest("[data-media-live]")) {
      this._touchStartX = null;
      return;
    }
    if (!e.touches || !e.touches.length) return;
    this._touchStartX = e.touches[0].clientX;
    this._touchStartY = e.touches[0].clientY;
    this._touchStartT = Date.now();
  }

  onTouchEnd(e) {
    if (this._touchStartX == null) return;
    const t = e.changedTouches && e.changedTouches[0];
    if (!t) return;
    const dx = t.clientX - this._touchStartX;
    const dy = t.clientY - this._touchStartY;
    const dt = Date.now() - this._touchStartT;
    this._touchStartX = null;
    this._touchStartY = null;

    // Treat as swipe if horizontal motion dominates and crosses threshold,
    // OR if it was a fast flick (>0.3 px/ms with at least 25px).
    const fastFlick = Math.abs(dx) / Math.max(dt, 1) > 0.3 && Math.abs(dx) > 25;
    const longSwipe = Math.abs(dx) > 40 && Math.abs(dx) > Math.abs(dy) * 1.4;

    if (fastFlick || longSwipe) {
      // The click that follows a swipe on an image must not open the image
      // viewer. A swipe on a video or 3D preview is followed by no such click
      // on an image, so nothing is left to swallow.
      this._suppressClick = !(e.target && e.target.closest && e.target.closest("[data-media-rich]"));
      // In right-to-left stores a swipe to the right moves forward.
      const towardPrevious = this._isRtl() ? dx < 0 : dx > 0;
      if (towardPrevious) this.prev();
      else this.next();
    }
  }

  _isRtl() {
    return getComputedStyle(this).direction === "rtl";
  }

  /* Thumbnail strip nav buttons. They appear only when the track has
     more content than visible width, and individually disappear when
     the user has scrolled all the way to that edge. We expose a fixed
     scroll step (~80% of visible width) so each click feels deliberate
     without overshooting. */
  onThumbsScroll() {
    this.updateThumbsNavState();
  }

  onThumbsPrevClick() {
    if (!this.thumbsTrack) return;
    const step = Math.max(this.thumbsTrack.clientWidth * 0.8, 80);
    // Toward the start: left in LTR, right (positive) in RTL.
    this.thumbsTrack.scrollBy({ left: this._isRtl() ? step : -step, behavior: "smooth" });
  }

  onThumbsNextClick() {
    if (!this.thumbsTrack) return;
    const step = Math.max(this.thumbsTrack.clientWidth * 0.8, 80);
    this.thumbsTrack.scrollBy({ left: this._isRtl() ? -step : step, behavior: "smooth" });
  }

  updateThumbsNavState() {
    if (!this.thumbsTrack) return;
    const track = this.thumbsTrack;
    const overflowing = track.scrollWidth > track.clientWidth + 1;

    if (!overflowing) {
      if (this.thumbsPrev) this.thumbsPrev.hidden = true;
      if (this.thumbsNext) this.thumbsNext.hidden = true;
      return;
    }

    // 2px tolerance for sub-pixel rounding at scroll extremes
    // scrollLeft is 0 at the start and negative toward the end in RTL.
    const offset = Math.abs(track.scrollLeft);
    const atStart = offset <= 2;
    const atEnd = offset + track.clientWidth >= track.scrollWidth - 2;

    if (this.thumbsPrev) this.thumbsPrev.hidden = atStart;
    if (this.thumbsNext) this.thumbsNext.hidden = atEnd;
  }

  /* --- Per-color image grouping (opt-in) ----------------------------------
     Groups media by the color found at the START of each image's alt text,
     then shows only the selected color's images (plus "shared" images whose
     alt doesn't start with a color). Self-wires to the color option control
     in the same section, so it works with any picker style. Falls back to
     showing everything when there's no color option or no tagged alts. */
  initColorGrouping() {
    const scope = this.closest(".valor-mp") || this.closest(".shopify-section") || document;
    this.colorRadios = Array.from(scope.querySelectorAll("input[data-option-color]"));
    this.colorSelect = scope.querySelector("select[data-option-color]");

    let colorValues = [];
    if (this.colorRadios.length) {
      colorValues = this.colorRadios.map((r) => r.value);
    } else if (this.colorSelect) {
      colorValues = Array.from(this.colorSelect.options).map((o) => o.value);
    }
    if (!colorValues.length) {
      this.colorGrouping = false;
      return;
    }

    // Longest-first so e.g. "Sky Blue" wins over "Blue" on a prefix match.
    this._colorList = colorValues
      .map((v) => this._normColor(v))
      .filter(Boolean)
      .sort((a, b) => b.length - a.length);

    this._colorByMediaId = {};
    let matchedAny = false;
    this.mainItems.forEach((item) => {
      const alt = this._normColor(item.dataset.mediaAlt || "");
      let color = null;
      for (let i = 0; i < this._colorList.length; i++) {
        const c = this._colorList[i];
        if (alt === c || alt.indexOf(c + " ") === 0) {
          color = c;
          matchedAny = true;
          break;
        }
      }
      this._colorByMediaId[String(item.dataset.mediaId)] = color;
    });

    if (!matchedAny) {
      // No image alt starts with a color → don't filter, never blank the gallery.
      this.colorGrouping = false;
      return;
    }

    this._handleColorChange = () => {
      // On an explicit color change, jump to that color's first own image.
      window.requestAnimationFrame(() => this.filterByColor(true));
    };
    this.colorRadios.forEach((r) => r.addEventListener("change", this._handleColorChange));
    if (this.colorSelect) this.colorSelect.addEventListener("change", this._handleColorChange);

    // Initial filter, deferred so it runs after product-info's own init.
    // Keep the variant's featured image if it's already in the starting color.
    window.requestAnimationFrame(() => this.filterByColor(false));
  }

  _normColor(value) {
    // Canonicalize separators so multi-word / two-tone colors match no matter
    // how the option value and the image alt are written: hyphen, underscore,
    // slash and runs of whitespace all collapse to a single space. So a
    // "Navy-White" option matches an alt that begins "Navy White", "Navy/White"
    // or "Navy-White" — and vice versa. Matching still uses the FULL color name
    // (longest-first, word-boundary), never just the first word.
    return String(value || "")
      .toLowerCase()
      .replace(/[\s\/_-]+/g, " ")
      .trim();
  }

  getSelectedColor() {
    if (this.colorRadios && this.colorRadios.length) {
      const checked = this.colorRadios.find((r) => r.checked);
      if (checked) return this._normColor(checked.value);
    }
    if (this.colorSelect) return this._normColor(this.colorSelect.value);
    return null;
  }

  getVisibleMainItems() {
    return this.mainItems.filter((item) => !item.classList.contains("is-color-hidden"));
  }

  filterByColor(forceColorFirst) {
    if (!this.colorGrouping) return;
    const selected = this.getSelectedColor();
    if (selected == null) return;
    const self = this;
    const shouldShow = function (mediaId) {
      const color = self._colorByMediaId[String(mediaId)];
      return color == null || color === selected; // shared (null) shows for every color
    };

    this.mainItems.forEach((item) => {
      item.classList.toggle("is-color-hidden", !shouldShow(item.dataset.mediaId));
    });
    this.thumbs.forEach((thumb) => {
      thumb.classList.toggle("is-color-hidden", !shouldShow(thumb.dataset.thumbFor));
    });
    this.gridItems.forEach((grid) => {
      grid.classList.toggle("is-color-hidden", !shouldShow(grid.dataset.mediaId));
    });
    this.progressButtons.forEach((button) => {
      button.classList.toggle("is-color-hidden", !shouldShow(button.dataset.mediaId));
    });
    // A video or model that the colour has just taken out of sight stops,
    // whether or not another media takes its place: a colour can be left
    // with no media at all.
    this.richItems.forEach((item) => {
      if (item.classList.contains("is-color-hidden")) this.deactivateMedia(item);
    });

    // Decide the active image. On an explicit color change jump to that color's
    // first OWN image; on load keep the variant's featured image if still visible.
    const activeItem = this.mainItems[this.getActiveIndex()];
    const needsRepoint = forceColorFirst || !activeItem || activeItem.classList.contains("is-color-hidden");
    if (needsRepoint) {
      const firstOwn = this.mainItems.find(
        (it) =>
          !it.classList.contains("is-color-hidden") && this._colorByMediaId[String(it.dataset.mediaId)] === selected,
      );
      const target = firstOwn || this.getVisibleMainItems()[0];
      if (target) {
        this.setActiveMedia(target.dataset.mediaId);
        return;
      }
      // The colour has no media of its own and none is shared: nothing is
      // in view, so nothing is the active media.
      this.clearActiveMedia();
    }
    this.updateNavState();
    this.updateThumbsNavState();
  }

  /* --- Video, external video and 3D model media --------------------------- */

  onActivateClick(e) {
    const control = e.target.closest && e.target.closest("[data-media-activate]");
    if (!control || !this.contains(control)) return;
    e.preventDefault();
    this.activateMedia(control.closest("[data-media-rich]"));
  }

  activateMedia(item) {
    if (!item || item.hasAttribute("data-media-live")) return;
    const template = item.querySelector("template[data-media-template]");
    const stage = item.querySelector("[data-media-stage]");
    const control = item.querySelector("[data-media-activate]");
    if (!template || !stage) return;

    this.richItems.forEach((other) => {
      if (other !== item) this.deactivateMedia(other);
    });

    // A 3D viewer from an earlier visit is still on the stage: use it again.
    const kept = stage.querySelector("model-viewer");
    if (!kept) stage.replaceChildren(template.content.cloneNode(true));
    stage.hidden = false;
    if (control) control.hidden = true;
    item.setAttribute("data-media-live", "");
    // In the layouts that show several media at once the shopper can start
    // one that is not the active item; the AR button follows what they chose.
    this.updateXrTarget(item.dataset.mediaId);

    const player = stage.querySelector("video, iframe, model-viewer");
    if (!player) return;
    // The control that had focus is hidden now; hand focus to the player.
    if (player.tagName !== "IFRAME" && !player.hasAttribute("tabindex")) player.setAttribute("tabindex", "0");
    player.focus({ preventScroll: true });

    if (player.tagName === "VIDEO") {
      const playing = player.play();
      if (playing && playing.catch) playing.catch(function () {});
    } else if (player.tagName === "MODEL-VIEWER") {
      if (item._modelControls) {
        if (typeof item._modelControls.play === "function") item._modelControls.play();
      } else if (!item._modelControlsLoading) {
        // No controls yet and none on their way: the first visit, or a visit
        // after a load that failed. A kept viewer can still get its controls.
        this.loadModelControls(item, player);
      }
    }
  }

  deactivateMedia(item) {
    if (!item || !item.hasAttribute("data-media-live")) return;
    const stage = item.querySelector("[data-media-stage]");
    const control = item.querySelector("[data-media-activate]");
    const hadFocus = stage && stage.contains(document.activeElement);

    if (stage && stage.querySelector("model-viewer")) {
      // Kept for the next visit: paused, and hidden with its stage.
      if (item._modelControls && typeof item._modelControls.pause === "function") item._modelControls.pause();
      stage.hidden = true;
    } else if (stage) {
      const video = stage.querySelector("video");
      if (video) video.pause();
      // Removing the player is the one way that stops both kinds of video:
      // a hosted one and a YouTube or Vimeo iframe.
      stage.replaceChildren();
      stage.hidden = true;
    }
    if (control) {
      control.hidden = false;
      // Where the item is still on screen: the layouts that show several
      // media at once render the items that are not the active one too.
      if (hadFocus && item.getClientRects().length > 0) control.focus({ preventScroll: true });
    }
    item.removeAttribute("data-media-live");
  }

  // The stacked layout swaps the carousel for the grid at its breakpoint, and
  // back: a player in the part that is no longer rendered must not go on
  // playing where nobody can see or stop it.
  stopHiddenMedia() {
    this.richItems.forEach((item) => {
      if (item.hasAttribute("data-media-live") && item.getClientRects().length === 0) this.deactivateMedia(item);
    });
    this.releaseXrTarget();
  }

  // The AR button follows a model the shopper opened in the grid, which need
  // not be the active media. When the layout no longer renders that model
  // (whether it was still going or a layer had stopped it), the button goes
  // back to the media the gallery shows now: its model, or the product's
  // first model.
  releaseXrTarget() {
    if (!this.xrButton) return;
    const target = String(this.xrButton.getAttribute("data-shopify-model3d-id"));
    const inView = this.mainItems
      .concat(this.richItems)
      .some((item) => String(item.dataset.mediaId) === target && item.getClientRects().length > 0);
    if (inView) return;
    const active = this.mainItems[this.getActiveIndex()];
    this.updateXrTarget(active ? active.dataset.mediaId : null);
  }

  // A layer that covers the page: a video or model left going under it could
  // be heard but not reached. The image viewer is one ("valor:lightbox:open",
  // whichever gallery asks for it). The others say "valor:overlay:open" on
  // the document before they open: the cart drawer, the menu drawer, the
  // search panel, the filter drawer, a product popup and the pickup dialog.
  // The players of every gallery on the page stop.
  stopAllMedia() {
    this.richItems.forEach((item) => this.deactivateMedia(item));
  }

  // Shopify's viewer controls (zoom, fullscreen) for a 3D model.
  loadModelControls(item, viewer) {
    if (!window.Shopify || typeof window.Shopify.loadFeatures !== "function") return;
    // One request at a time per model. The mark comes off when the request
    // ends, whichever way, so a failed one can be tried again on a later visit.
    item._modelControlsLoading = true;
    window.Shopify.loadFeatures([
      {
        name: "model-viewer-ui",
        version: "1.0",
        onLoad: function (errors) {
          if (errors) {
            item._modelControlsLoading = false;
            return;
          }
          // The constructor can arrive a moment after the feature reports
          // loaded, so look for it a few times before giving up. The model
          // itself works without the controls.
          let tries = 0;
          const attach = function () {
            if (!viewer.isConnected) {
              item._modelControlsLoading = false;
              return;
            }
            if (window.Shopify.ModelViewerUI) {
              item._modelControlsLoading = false;
              // New controls start paused, behind a control of their own,
              // and building them moves the viewer into a container, which
              // drops keyboard focus to the page. The shopper has already
              // pressed Valor's control, so the model is set going at once:
              // play() also puts the focus on the viewer. If the shopper had
              // moved the focus elsewhere in the meantime, it goes back there.
              const elsewhere =
                document.activeElement !== viewer && document.activeElement !== document.body
                  ? document.activeElement
                  : null;
              const controls = new window.Shopify.ModelViewerUI(viewer);
              item._modelControls = controls;
              if (item.hasAttribute("data-media-live")) {
                // play() focuses the viewer the plain way, which scrolls it
                // into view: the shopper may have scrolled on while the
                // controls loaded, so the page goes back to where they are.
                const left = window.scrollX;
                const top = window.scrollY;
                if (typeof controls.play === "function") controls.play();
                else viewer.focus({ preventScroll: true });
                if (elsewhere && elsewhere.isConnected) elsewhere.focus({ preventScroll: true });
                if (window.scrollX !== left || window.scrollY !== top) window.scrollTo(left, top);
              } else if (typeof controls.pause === "function") {
                // The shopper left while the controls loaded.
                controls.pause();
              }
            } else if (tries < 20) {
              tries += 1;
              window.setTimeout(attach, 100);
            } else {
              item._modelControlsLoading = false;
            }
          };
          attach();
        },
      },
    ]);
  }

  // On a computer, in the layout that shows one media at a time, the media
  // the shopper moves to with the gallery's controls goes live. Phones and
  // tablets, and the layouts that show several media at once, wait for the
  // control.
  activateOnArrival() {
    if (this.dataset.desktopLayout && this.dataset.desktopLayout !== "single") return;
    if (!window.matchMedia("(min-width: 990px) and (hover: hover) and (pointer: fine)").matches) return;
    const active = this.mainItems[this.getActiveIndex()];
    // Only a media that is in view goes live: the step may have led nowhere.
    if (!active || active.classList.contains("is-color-hidden")) return;
    if (active.hasAttribute("data-media-rich")) this.activateMedia(active);
  }

  /* --- Augmented reality ("View in your space") ---------------------------- */

  setupXr() {
    const data = this.querySelector("script[data-media-models]");
    if (!data || !window.Shopify || typeof window.Shopify.loadFeatures !== "function") return;
    let models;
    try {
      models = JSON.parse(data.textContent);
    } catch (error) {
      return;
    }
    if (!models || !models.length) return;
    const register = function () {
      window.ShopifyXR.addModels(models);
      window.ShopifyXR.setupXRElements();
    };
    window.Shopify.loadFeatures([
      {
        name: "shopify-xr",
        version: "1.0",
        onLoad: function (errors) {
          if (errors) return;
          if (window.ShopifyXR) register();
          else document.addEventListener("shopify_xr_initialized", register, { once: true });
        },
      },
    ]);
  }

  // The button opens the model in view, or the product's first model.
  updateXrTarget(mediaId) {
    if (!this.xrButton) return;
    const active = this.mainItems.find((item) => String(item.dataset.mediaId) === String(mediaId));
    const isModel = active && active.dataset.mediaType === "model";
    this.xrButton.setAttribute(
      "data-shopify-model3d-id",
      isModel ? active.dataset.mediaId : this.xrButton.dataset.defaultModelId,
    );
  }

  disconnectedCallback() {
    this.removeEventListener("click", this._handleActivate);
    window.removeEventListener("resize", this._handleLayout);
    document.removeEventListener("valor:lightbox:open", this._handleViewerOpen);
    document.removeEventListener("valor:overlay:open", this._handleViewerOpen);
    if (this.richItems) this.stopAllMedia();
    if (this.thumbsTrack) {
      this.thumbsTrack.removeEventListener("scroll", this._handleThumbsScroll);
      window.removeEventListener("resize", this._handleResize);
      if (this.thumbsPrev) this.thumbsPrev.removeEventListener("click", this._handleThumbsPrev);
      if (this.thumbsNext) this.thumbsNext.removeEventListener("click", this._handleThumbsNext);
    }
    if (this._handleColorChange) {
      if (this.colorRadios) {
        this.colorRadios.forEach((r) => r.removeEventListener("change", this._handleColorChange));
      }
      if (this.colorSelect) this.colorSelect.removeEventListener("change", this._handleColorChange);
    }
  }
}

if (!customElements.get("valor-product-media")) {
  customElements.define("valor-product-media", ValorProductMedia);
}
