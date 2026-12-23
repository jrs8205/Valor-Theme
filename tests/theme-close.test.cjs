const { test } = require("node:test");
const assert = require("node:assert/strict");
const { read, stylesheetOf } = require("./footer-fixture.cjs");
const { sectionPages, settings, themeSettings, render } = require("./section-render.cjs");
const { section, main, names, pageHtml } = require("./product-fixture.cjs");

const open = sectionPages(5000, false);
const words = {
  legal_show_whole_text: "show_whole",
  legal_show_readable_text: "show_readable",
  legal_info_link_text: "info_link",
  legal_full_size_link_text: "open_full_size",
  legal_text_version_text: "text_version",
  legal_garan_link_text: "garan_info_link",
};

function popups(theme = {}, popup = {}, translations = {}) {
  const values = { ...settings, ...theme, legal_guarantee_notice: "file" };
  const extra = { settings: values, translations };
  const products = names.map((name) => section(name, {
    types: name === main ? ["popup", "legal_guarantee"] : ["variant_picker", "popup"],
    local: { info_alignment: "right" }, extra,
    fields: {
      popup: name === main ? popup : { ...popup, display_style: "inline_size", content: "",
        page: { content: "<p>Table</p><table><tr><td>12</td></tr></table>" } },
      legal_guarantee: { garan_label: { src: "/label.png" }, garan_description: "Guarantee" },
    },
  }));
  return pageHtml(products.join("") + render("snippets/legal-guarantee-notice.liquid", { ...extra, mode: "dialog" }) +
    render("snippets/css-variables.liquid", extra));
}

test("all six guarantee labels follow their translation when blank and show custom words once", async (t) => {
  const entries = Object.entries(words);
  const translations = Object.fromEntries(entries.map(([, key]) => ["general.legal_guarantee." + key, "L'été & " + key]));
  for (const own of [false, true]) {
    const page = await open(t, { viewport: { width: 390, height: 900 } });
    const labels = entries.map(([, key]) => own ? 'A & "B" <i>\'s ' + key : translations["general.legal_guarantee." + key]);
    const theme = Object.fromEntries(entries.map(([id], i) => [id, own ? " " + labels[i] + " " : "   "]));
    await page.setContent(popups(theme, {}, translations));
    const fit = page.locator("[data-legal-fit]");
    assert.equal((await fit.textContent()).trim(), labels[0]);
    const result = await page.evaluate(() => {
      const first = (s) => Array.from(document.querySelectorAll(s), (a) => a.firstChild.textContent.trim());
      return [...first("#ValorLegalGuaranteeNotice .valor-legal-popover__links a"),
        ...first(".valor-legal-popover__text-version summary"),
        ...first(".valor-mp__garan-text a,.valor-legal-popover--label .valor-legal-popover__links a")];
    });
    assert.deepEqual(result, [...labels.slice(2), labels[5]]);
    await page.addScriptTag({ content: read("assets/legal-guarantee.js") });
    await page.locator("#ValorLegalGuaranteeNotice").evaluate((el) => el.showPopover());
    for (const i of [1, 0]) {
      await fit.click();
      assert.equal((await fit.textContent()).trim(), labels[i]);
    }
  }
});

test("notice-only fields follow the image and the label link stays available independently", () => {
  for (const id of Object.keys(words)) {
    const field = themeSettings.find((f) => f.id === id);
    assert.ok(field, id);
    assert.equal(field.visible_if, id === "legal_garan_link_text" ? undefined : "{{ settings.legal_guarantee_notice != blank }}");
    assert.equal(field.info, "t:labels.translated_text_info");
    assert.equal("default" in field, false);
  }
});

for (const dir of ["ltr", "rtl"]) for (const width of [390, 1280]) {
  test("centered titles share the dialog midpoint and wrap clear of Close at " + width + " " + dir, async (t) => {
    const page = await open(t, { viewport: { width, height: 900 } });
    await page.setContent(popups({ legal_title_alignment: "center" }, { heading_alignment: "center" }));
    const rows = await page.evaluate((dir) => {
      document.documentElement.dir = dir;
      return Array.from(document.querySelectorAll("dialog,.valor-legal-popover"), (el) => {
        if (el.matches("dialog")) el.showModal();
        else el.showPopover();
        const title = el.querySelector("h2");
        const offsets = [];
        for (const text of ["Title", "A long heading ".repeat(70) + "W".repeat(90)]) {
          title.textContent = text;
          const range = document.createRange();
          range.selectNodeContents(title);
          if (el.matches("dialog")) title.scrollTop = title.scrollHeight;
          const lines = [...range.getClientRects()];
          const button = title.nextElementSibling.getBoundingClientRect();
          const box = el.getBoundingClientRect();
          offsets.push({
            delta: Math.max(...lines.map((r) => Math.abs(r.left + r.right - box.left - box.right) / 2)),
            clear: lines.every((r) => dir === "rtl" ? r.left >= button.right : r.right <= button.left),
            reachable: !el.matches("dialog") || lines.at(-1).bottom <= title.parentElement.getBoundingClientRect().bottom + 1,
            lines: lines.length,
          });
        }
        if (el.matches("dialog")) el.close();
        else el.hidePopover();
        return offsets;
      });
    }, dir);
    assert.equal(rows.length, 4);
    for (const [short, long] of rows) {
      assert.equal(short.lines, 1);
      assert.ok(long.lines > 1 && long.reachable, JSON.stringify(rows));
      assert.ok(short.clear && long.clear && short.delta <= 1 && long.delta <= 1, JSON.stringify(rows));
    }
  });

  test("dialog text edges, controls and dividers at " + width + " " + dir, async (t) => {
    const page = await open(t);
    await page.setViewportSize({ width, height: 900 });
    let controls;
    for (const [heading, content, line] of [[undefined, undefined, 1], ["center", "right", 5], ["right", "center", 0]]) {
      const theme = heading ? { legal_title_alignment: heading, legal_body_alignment: content,
        legal_line_width: line, legal_line_color: "#123456" } : {};
      await page.setContent(popups(theme, heading ? { heading_alignment: heading, content_alignment: content } : {}));
      const result = await page.evaluate((dir) => {
        document.documentElement.dir = dir;
        const styles = (s, prop) => Array.from(document.querySelectorAll(s), (el) => getComputedStyle(el)[prop]);
        const buttons = [];
        const offsets = [];
        const lines = [];
        for (const el of document.querySelectorAll("dialog,.valor-legal-popover")) {
          if (el.matches("dialog")) el.showModal();
          else el.showPopover();
          for (const node of el.querySelectorAll("[hidden]")) node.hidden = false;
          const header = el.firstElementChild.querySelector("header") || el.firstElementChild;
          const rect = header.getBoundingClientRect();
          const title = el.querySelector("h2");
          const range = document.createRange();
          range.selectNodeContents(title);
          const edge = dir === "rtl" ? "right" : "left";
          offsets.push(Math.round(Math.abs(range.getBoundingClientRect()[edge] - rect[edge])));
          for (const b of el.querySelectorAll("button")) {
            const box = b.getBoundingClientRect();
            const bar = b.parentElement.getBoundingClientRect();
            const end = b.parentElement === header;
            const x = end === (dir === "ltr") ? bar.right - box.right : box.left - bar.left;
            // A centered title can wrap onto another line. Close stays centered in the taller row.
            const y = box.y - bar.y - (end ? (b.parentElement.clientHeight - box.height) / 2 : 0);
            buttons.push([Math.round(x), y, box.width, box.height]);
          }
          for (const part of el.querySelectorAll(".valor-legal-popover__header,[data-legal-zoom],.valor-legal-popover__text-version")) {
            const side = part.matches("details") ? "borderTop" : "borderBottom";
            const css = getComputedStyle(part);
            lines.push([css[side + "Width"], css[side + "Color"]]);
          }
          if (el.matches("dialog")) el.close();
          else el.hidePopover();
        }
        return { buttons, offsets, lines,
          headings: styles(".valor-mp__popup-dialog-heading,.valor-legal-popover__title", "textAlign"),
          copy: styles(".valor-mp__popup-dialog-content :is(p,td),.valor-legal-popover__hint,.valor-legal-popover__caption," +
            ".valor-legal-popover__text-version summary,.valor-legal-popover__text li,.valor-legal-popover__links a", "textAlign"),
          links: styles(".valor-legal-popover__links", "justifyContent"),
        };
      }, dir);
      assert.equal(result.lines.length, 4);
      assert.equal(result.headings.length, 4);
      assert.equal(result.copy.length, 15);
      if (!heading) {
        controls = result.buttons;
        const inset = width === 390 ? 18 : 24;
        assert.deepEqual(result.offsets, [inset, 16, inset, 16]);
        // Close is measured from the end. Zoom controls are measured from the start.
        assert.deepEqual(result.buttons.map(([x]) => x), [inset - 8, 8, inset - 8, 8, 16, 68, 128]);
        assert.deepEqual(result.lines.map(([, color]) => color), Array(4).fill("color(srgb 0.2 0.2 0.2 / 0.16)"));
      } else {
        assert.deepEqual(result.buttons, controls);
        assert.ok(result.offsets.every((n, i) => n > (i % 2 ? 16 : width === 390 ? 18 : 24)), JSON.stringify(result.offsets));
        assert.deepEqual(result.links, Array(2).fill(content === "right" ? "end" : "center"));
      }
      for (const [px, color] of result.lines) {
        assert.equal(px, line + "px");
        if (line === 5) assert.equal(color, "rgb(18, 52, 86)");
      }
      for (const [values, choice] of [[result.headings, heading], [result.copy, content]]) {
        const expected = choice === "right" ? "end" : choice || "start";
        const start = dir === "rtl" ? "right" : "left";
        const logical = values.map((value) => value === start ? "start" : value === "left" || value === "right" ? "end" : value);
        assert.deepEqual([...new Set(logical)], [expected]);
      }
    }
  });
}

test("Read more, article share and minimal size underlines scale with the type", async (t) => {
  const page = await open(t);
  const styles = ["article", "blog"].map((name) => stylesheetOf("sections/" + name + ".liquid")).join("\n");
  await page.setContent(pageHtml("<style>" + styles + "</style>" +
    ["valor-article__share-link", "valor-blog-card__cta", "valor-mp__option-size-text"]
      .map((cls) => '<a class="' + cls + '">Test</a>').join("")));
  for (const px of [14, 108]) {
    const widths = await page.locator("a").evaluateAll((links, size) => links.map((el) => {
      el.style.fontSize = size + "px";
      return parseFloat(getComputedStyle(el).borderBottomWidth);
    }), px);
    assert.deepEqual(widths, Array(3).fill(px === 14 ? 1 : 7));
  }
});
