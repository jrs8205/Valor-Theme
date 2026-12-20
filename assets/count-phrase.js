// The dictionary may be English even on a translated market path.
window.ValorCount = (function () {
  const rules = new Map();

  function category(language, count) {
    if (language === "en") return Number(count) === 1 ? "one" : "other";
    if (!rules.has(language)) {
      let rule;
      try {
        if (Intl.PluralRules.supportedLocalesOf(language).length) rule = new Intl.PluralRules(language);
      } catch {
        // An invalid language or unavailable API leaves the translated Other.
      }
      rules.set(language, rule);
    }
    const rule = rules.get(language);
    return rule ? rule.select(count) : "other";
  }

  return function (element, name, count) {
    const prefix = "data-" + name + "-";
    const read = (field) => element.getAttribute(prefix + field);
    const form = category(read("language"), count);
    return (read(form) ?? read("other") ?? "").replaceAll("[count]", String(count));
  };
})();
window.dispatchEvent(new Event("valor:count-ready"));
