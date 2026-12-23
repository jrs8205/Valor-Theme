class ValorCountdownTimer extends HTMLElement {
  connectedCallback() {
    this.daysEl = this.querySelector("[data-countdown-days]");
    this.hoursEl = this.querySelector("[data-countdown-hours]");
    this.minutesEl = this.querySelector("[data-countdown-minutes]");
    this.secondsEl = this.querySelector("[data-countdown-seconds]");
    this.expiredEl = this.querySelector("[data-countdown-expired]");
    this.timerEl = this.querySelector("[data-countdown-values]");
    this.summaryEl = this.querySelector("[data-countdown-summary]");
    this.instruction = this.querySelector("[data-countdown-instruction]");
    this.lastSummaryText = "";
    this.unitList = null;
    const language = this.dataset.dayLanguage;
    if (language && language !== "en" && Intl.ListFormat) {
      try {
        if (Intl.ListFormat.supportedLocalesOf(language).length) this.unitList = new Intl.ListFormat(language);
      } catch {
        // Keep the comma for an invalid language tag.
      }
    }
    this.targetDate = this.parseTargetDate();

    if (!this.targetDate) {
      this.showStoppedState();
      return;
    }

    this.tick = () => this.update();
    if (!window.ValorCount) window.addEventListener("valor:count-ready", this.tick, { once: true });
    this.interval = window.setInterval(this.tick, 1000);
    this.update();
  }

  disconnectedCallback() {
    this.stop();
  }

  stop() {
    window.clearInterval(this.interval);
    window.removeEventListener("valor:count-ready", this.tick);
  }

  parseTargetDate() {
    const date = (this.dataset.endDate || "").trim();
    let time = (this.dataset.endTime || "23:59").trim();
    let offset = (this.dataset.timezoneOffset || "+00:00").trim();
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return null;
    // Date normalizes February 30 and other impossible days into the next month.
    const day = new Date(date);
    if (Number.isNaN(day.getTime()) || day.toISOString().slice(0, 10) !== date) return null;
    // Pad single-digit hours in both the time and the offset for the Date constructor.
    const timeMatch = time.match(/^(\d{1,2}):(\d{2})$/);
    if (!timeMatch) return null;
    time = timeMatch[1].padStart(2, "0") + ":" + timeMatch[2];
    const offsetMatch = offset.match(/^([+-])(\d{1,2}):(\d{2})$/);
    if (!offsetMatch) return null;
    offset = offsetMatch[1] + offsetMatch[2].padStart(2, "0") + ":" + offsetMatch[3];

    const target = new Date(`${date}T${time}:00${offset}`);
    return Number.isNaN(target.getTime()) ? null : target;
  }

  update() {
    const diff = this.targetDate.getTime() - Date.now();
    if (diff <= 0) {
      this.showStoppedState();
      return;
    }

    const totalSeconds = Math.floor(diff / 1000);
    const days = Math.floor(totalSeconds / 86400);
    const hours = Math.floor((totalSeconds % 86400) / 3600);
    const minutes = Math.floor((totalSeconds % 3600) / 60);
    const seconds = totalSeconds % 60;

    this.setValue(this.daysEl, days);
    this.setValue(this.hoursEl, hours);
    this.setValue(this.minutesEl, minutes);
    this.setValue(this.secondsEl, seconds);
    this.updateSummary(days, hours, minutes);
  }

  setValue(element, value) {
    if (!element) return;
    element.textContent = String(value).padStart(2, "0");
  }

  updateSummary(days, hours, minutes) {
    if (!this.summaryEl || !window.ValorCount) return;

    const parts = [];
    if (days > 0) parts.push(window.ValorCount(this, "day", days));
    if (hours > 0) parts.push(window.ValorCount(this, "hour", hours));
    if (days === 0 && minutes > 0) parts.push(window.ValorCount(this, "minute", minutes));

    const timeText = parts.length === 2 && this.unitList
      ? this.unitList.format(parts)
      : parts.join(", ") || this.dataset.summaryUnderMinute;
    const text = this.dataset.summaryTemplate.replaceAll("[time]", () => timeText);

    if (text === this.lastSummaryText) return;
    this.lastSummaryText = text;
    this.summaryEl.textContent = text;
  }

  showStoppedState() {
    this.stop();

    if (this.timerEl) this.timerEl.hidden = true;
    if (this.summaryEl) this.summaryEl.textContent = "";
    const hide = this.dataset.expiredBehavior === "hide";
    const message = !hide && !!this.targetDate;
    if (this.instruction) this.instruction.hidden = message;
    else if (hide) this.hidden = true;
    else if (!message) this.querySelector(".valor-countdown__timer").hidden = true;
    if (this.expiredEl) this.expiredEl.hidden = !message;
  }
}

if (typeof customElements !== "undefined" && !customElements.get("valor-countdown-timer")) {
  customElements.define("valor-countdown-timer", ValorCountdownTimer);
}
