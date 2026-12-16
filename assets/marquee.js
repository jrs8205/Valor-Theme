// A cycle always covers one original list. Repeat only enough of the
// non-tabbable copy to cover the viewport at the end of that cycle.
(() => {
  if (customElements.get("valor-marquee")) return;

  class ValorMarquee extends HTMLElement {
    connectedCallback() {
      // Another instance may have defined the element before its list was parsed.
      if (document.readyState === "loading") {
        document.addEventListener("DOMContentLoaded", this.start, { once: true });
      } else {
        this.start();
      }
    }

    start = () => {
      this.belt = this.querySelector(".valor-marquee__belt");
      if (!this.belt?.querySelector(".valor-marquee__item") || !window.ResizeObserver) return;

      // Links already provide a keyboard stop for native scrolling.
      if (this.belt.querySelector("a")) this.removeAttribute("tabindex");
      this.reduced = matchMedia("(prefers-reduced-motion: reduce)");
      this.reduced.addEventListener("change", this.update);
      this.addEventListener("focusin", this.update);
      this.addEventListener("focusout", this.update);
      this.observer = new ResizeObserver(this.fill);
      this.observer.observe(this);
      this.observer.observe(this.belt);
      this.update();
    };

    disconnectedCallback() {
      document.removeEventListener("DOMContentLoaded", this.start);
      this.observer?.disconnect();
      this.reduced?.removeEventListener("change", this.update);
      this.removeEventListener("focusin", this.update);
      this.removeEventListener("focusout", this.update);
    }

    update = (event) => {
      // Keyboard users get a single stationary, scrollable list. Pointer
      // clicks on a repeated link must not move its target on mousedown.
      if (event?.type === "focusout" && this.contains(event.relatedTarget)) return;
      const focused = this.matches(":focus-visible") ? this : this.querySelector("a:focus-visible");
      const moving = !this.reduced.matches && !focused;
      this.toggleAttribute("data-moving", moving);
      if (moving) {
        this.scrollLeft = 0;
        this.fill();
      } else {
        this.trim(2);
        focused?.scrollIntoView({ block: "nearest", inline: "nearest" });
      }
    };

    trim(count) {
      while (this.belt.childElementCount > count) this.belt.lastElementChild.remove();
    }

    fill = () => {
      if (!this.hasAttribute("data-moving")) return;
      const pitch = this.belt.getBoundingClientRect().width;
      if (!pitch) return;
      const count = 1 + Math.ceil(this.getBoundingClientRect().width / pitch);
      this.trim(Math.max(2, count));
      const copy = this.belt.children[1];
      while (this.belt.childElementCount < count) {
        const track = copy.cloneNode(true);
        track.style.setProperty("--copy", this.belt.childElementCount);
        this.belt.append(track);
      }
    };
  }
  customElements.define("valor-marquee", ValorMarquee);
})();
