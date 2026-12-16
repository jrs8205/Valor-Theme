const { test, before, after } = require("node:test");
const assert = require("node:assert/strict");
const { engine, read, pixel } = require("./footer-fixture.cjs");
const { model, schemas, markup, screen, sampleImage } = require("./section-render.cjs");
const icons = "icon-columns",
  reviews = "testimonials",
  logos = "logo-list",
  marquee = "marquee",
  faq = "collapsible-content";
const directions = ["left", "center", "right"];
const listItem = "Choose soft wool layers for cooler days and add a lightweight jacket for the journey home";
let browser;
before(async () => {
  browser = await engine.launch({ ignoreDefaultArgs: ["--hide-scrollbars"] });
});
after(async () => {
  await Promise.race([browser?.close(), new Promise((resolve) => setTimeout(resolve, 5000).unref())]);
});
async function open(t, motion = "reduce") {
  const page = await browser.newPage({ reducedMotion: motion });
  page.setDefaultTimeout(4000);
  t.after(() => page.close());
  return page;
}

test("editor groups follow the visible roles, retain saved alignments and hide only dependent fields", () => {
  const locale = JSON.parse(read("locales/en.default.schema.json"));
  const groups = {
    [icons]: ["Colors", "Image", "Heading", "Column heading", "Column text", "Link", "Layout", "Spacing"],
    [reviews]: ["Colors", "Heading", "Caption", "Quote", "Author", "Role or location", "Layout", "Spacing"],
    [logos]: ["Colors", "Image", "Heading", "Caption", "Layout", "Spacing"],
    [marquee]: ["Colors", "Text", "Separator", "Layout", "Spacing"],
    [faq]: ["Colors", "Image", "Heading", "Caption", "Row heading", "Row content", "Row dividers", "Layout", "Spacing"],
  };
  const label = (s) =>
    s?.startsWith("t:")
      ? s
          .slice(2)
          .split(".")
          .reduce((o, k) => o?.[k], locale)
      : s;
  for (const [name, headers] of Object.entries(groups)) {
    const schema = schemas[name];
    assert.doesNotMatch(read("sections/" + name + ".liquid"), /\b(?:heading_size|font_size|text_size)\b/);
    for (const owner of [schema, ...schema.blocks]) {
      const fields = owner.settings;
      assert.equal(fields[0].type, "header");
      for (const [i, s] of fields.entries()) {
        if (s.type === "header") assert.ok(fields[i + 1]?.id && !fields[i + 1].visible_if, name + " " + s.content);
        for (const str of [s.content, s.label, s.info, ...(s.options || []).map((o) => o.label)])
          if (str) assert.ok(label(str), str);
        if (s.id?.endsWith("_alignment")) {
          const follow =
            s.id === "caption_alignment"
              ? "heading"
              : s.id === "column_heading_alignment" || (name === reviews && s.id === "heading_alignment")
                ? "text"
                : null;
          assert.equal(s.default, follow || (s.id.startsWith("row_") ? "left" : "center"));
          assert.deepEqual(
            s.options.map((o) => o.value),
            follow ? [follow, ...directions] : directions,
          );
          if (follow) assert.equal(label(s.options[0].label), "Same as " + follow);
        }
        if (["heading", "caption", "title", "separator"].includes(s.id) && owner === schema) {
          const role = s.id === "title" ? "heading" : s.id;
          assert.deepEqual(
            fields.slice(i + 1, i + 3).map((x) => x.id),
            [role + "_px", role + "_px_mobile"],
          );
        }
      }
    }
    assert.deepEqual(
      schema.settings.filter((f) => f.type === "header").map((f) => label(f.content)),
      headers,
    );
  }
  const get = (name, id) => schemas[name].settings.find((s) => s.id === id);
  assert.equal(get(icons, "show_link_arrow").default, false);
  const fields = schemas[icons].blocks[0].settings;
  assert.equal(fields.find((s) => s.id === "show_link").default, true);
  for (const id of ["link", "link_label"])
    assert.equal(fields.find((s) => s.id === id).visible_if, "{{ block.settings.show_link }}");
  assert.equal(get(faq, "row_line_color").visible_if, "{{ section.settings.row_line_width > 0 }}");
});

test("saved and overridden headings, captions, columns, stars and attribution align to their own edges", async (t) => {
  const page = await open(t);
  const rows = [];
  for (const name of [icons, reviews, logos, faq])
    for (const base of directions)
      for (const override of ["same", ...directions]) {
        const s = model(name);
        s.id = "row" + rows.length;
        s.blocks.length = 1;
        s.settings.columns_desktop = 2;
        Object.assign(s.settings, {
          title: "Intro",
          heading: "Intro",
          content_alignment: base,
          column_alignment: base,
          heading_alignment: base,
          caption: "Today",
          swipe_on_mobile: false,
        });
        if (override !== "same")
          s.settings[
            name === icons ? "column_heading_alignment" : name === reviews ? "heading_alignment" : "caption_alignment"
          ] = override;
        Object.assign(s.blocks[0].settings, {
          title: "Title",
          text: "<p>Text</p>",
          link_label: "Link",
          author: "Name",
          role: "Buyer",
          quote: "<p>Quote</p>",
        });
        rows.push({ html: markup(name, s), base, own: override === "same" ? base : override, name });
      }
  for (const w of [390, 1440]) {
    await screen(page, w, rows.map((r) => r.html).join(""), "body{text-align:end}");
    const bad = await page.evaluate(
      (rows) => {
        const errors = [];
        for (const dir of ["ltr", "rtl"]) {
          document.documentElement.dir = dir;
          document.querySelectorAll(".shopify-section").forEach((root, i) => {
            const { base, own, name } = rows[i];
            function check(parent, selector, align, box = false) {
              const p = root.querySelector(parent),
                e = root.querySelector(selector);
              const range = document.createRange();
              range.selectNodeContents(e);
              const a = (box ? e : range).getBoundingClientRect(),
                b = p.getBoundingClientRect(),
                css = getComputedStyle(p);
              const l = a.left - b.left - parseFloat(css.paddingLeft),
                r = b.right - a.right - parseFloat(css.paddingRight);
              if (Math.abs(align === "center" ? (l - r) / 2 : (dir === "ltr") === (align === "left") ? l : r) > 1)
                errors.push({ dir, base, own, name, selector, l, r });
            }
            check("header", "h2", name === "testimonials" ? own : base);
            if (name === "icon-columns") {
              check(".valor-icon-column", "h3", own);
              check(".valor-icon-column", "p", base);
              for (const sel of ["a", ".valor-icon-column__icon"]) check(".valor-icon-column", sel, base, true);
            } else check("header", "header div", name === "testimonials" ? base : own);
            if (name === "testimonials") {
              check("figure", ".valor-testimonial__stars", base, true);
              for (const sel of ["blockquote p", ".valor-testimonial__author", ".valor-testimonial__role"])
                check("figure", sel, base);
            }
          });
        }
        return errors;
      },
      rows.map(({ html, ...rest }) => rest),
    );
    assert.deepEqual(bad.slice(0, 3), []);
  }
});

test("blank introductions leave no gap, linked logos and ratings keep their accessible names", async (t) => {
  const page = await open(t);
  const body = [icons, reviews, logos, faq]
    .map((name) => {
      const s = model(name);
      for (const id of ["title", "heading", "caption"]) if (id in s.settings) s.settings[id] = "";
      if (name === reviews) {
        Object.assign(s.blocks[0].settings, { rating: 4, author: "", role: "" });
        s.blocks[1].settings.rating = 0;
      }
      if (name === logos) s.blocks[0].settings.image.alt = 'Wool & "Silk"';
      return markup(name, s);
    })
    .join("");
  await screen(page, 390, body);
  assert.equal(await page.locator("header").count(), 0);
  const cards = page.locator("figure");
  assert.equal(await cards.first().getByRole("img", { name: "4 out of 5 stars" }).count(), 1);
  assert.equal(await cards.first().locator("figcaption").count(), 0);
  assert.equal(await cards.nth(1).locator("svg").count(), 0);
  const grid = page.locator(".valor-logo-list__grid");
  assert.equal(await grid.getByRole("link").count(), 5);
  assert.equal(await grid.getByRole("link", { name: 'Wool & "Silk"' }).getAttribute("href"), "#b0");
  const s = model(reviews);
  Object.assign(s.settings, { show_stars: false, heading: "" });
  await screen(page, 990, markup(reviews, s));
  assert.equal(await page.locator("figure svg,header h2").count(), 0);
  assert.equal(await page.locator("header").innerText(), s.settings.caption.toUpperCase());
});

test("column link switches preserve artwork, wrap labels and scale the optional mirrored arrow", async (t) => {
  const page = await open(t),
    s = model(icons);
  const [a, b, c, d] = s.blocks.map((b) => b.settings);
  Object.assign(a, {
    title: "<em>Delivery</em> &amp; returns",
    link_label: 'Delivery & "returns" for winter orders',
    link: "#delivery",
  });
  Object.assign(b, { icon: "none", image: sampleImage(0), show_link: false });
  Object.assign(c, { icon: "none", icon_svg: "<svg></svg>", link: "" });
  d.link_label = "";
  for (const width of [390, 990])
    for (const px of [8, 14, 40])
      for (const arrow of [false, true]) {
        Object.assign(s.settings, {
          link_px: px,
          link_px_mobile: px,
          show_link_arrow: arrow,
          column_alignment: "right",
        });
        await screen(page, width, markup(icons, s));
        assert.equal(await page.locator("h3").first().innerText(), "Delivery & returns");
        assert.equal(await page.locator("a").count(), 1);
        const link = page.getByRole("link", { name: a.link_label, exact: true });
        assert.equal(await link.getAttribute("href"), "#delivery");
        assert.equal(await page.locator(".valor-icon-column__icon svg,.valor-icon-column__image img").count(), 4);
        assert.equal(await link.locator("[aria-hidden=true]").count(), Number(arrow));
        for (const dir of ["ltr", "rtl"]) {
          const result = await link.evaluate((a, dir) => {
            document.documentElement.dir = dir;
            const css = getComputedStyle(a.querySelector(".valor-action-label__text"));
            const icon = a.querySelector("[aria-hidden=true]");

            return [
              parseFloat(css.textDecorationThickness),
              icon && getComputedStyle(icon).textDecorationLine,
              icon && getComputedStyle(icon).transform,
              a.scrollWidth - a.clientWidth,
              getComputedStyle(a).textDecorationLine,
              css.textDecorationLine,
            ];
          }, dir);
          assert.ok(Math.abs(result[0] - 0.1 * px) < 0.05);
          if (arrow) {
            assert.equal(result[1], "none");
            assert.equal(result[2] !== "none", dir === "rtl");
          }
          assert.ok(result[3] <= 1);
          assert.deepEqual(result.slice(4), ["none", "underline"]);
        }
      }
});

test("swipe grids reach both ends and adjacent label sizes leave their tracks alone", async (t) => {
  const page = await open(t);
  const columns = model(icons),
    cards = model(reviews);
  columns.settings.swipe_on_mobile = cards.settings.swipe_on_mobile = true;
  columns.settings.show_link_arrow = true;
  for (const width of [390, 749, 750, 989, 990]) {
    let before;
    for (const size of [39, 40, 41]) {
      columns.settings.link_px = columns.settings.link_px_mobile = size;
      cards.settings.author_px = cards.settings.author_px_mobile = size;
      await screen(page, width, markup(icons, columns) + markup(reviews, cards), "html {font-size:20px}");
      const state = await page.evaluate(() => {
        const rect = (e) => e.getBoundingClientRect();
        const widths = [];
        for (const dir of ["ltr", "rtl"]) {
          document.documentElement.dir = dir;
          for (const row of document.querySelectorAll(".valor-icon-columns__grid,.valor-testimonials__grid")) {
            const first = row.firstElementChild,
              last = row.lastElementChild;
            const fits = (e) => rect(e).left >= rect(row).left - 1 && rect(e).right <= rect(row).right + 1;
            row.scrollLeft = 0;
            const start = fits(first);
            row.scrollLeft = (dir === "ltr" ? 1 : -1) * row.scrollWidth;
            widths.push([rect(first).width, rect(last).width, start, fits(last), row.scrollWidth > row.clientWidth]);
          }
        }
        return {
          widths,
          sizes: [...document.querySelectorAll(".valor-icon-column__link,.valor-testimonial__author")].map((e) =>
            parseFloat(getComputedStyle(e).fontSize),
          ),
        };
      });
      for (const [, , start, end, scrollable] of state.widths) {
        assert.ok(start && end, JSON.stringify({ width, size, state }));
        assert.equal(scrollable, width < 750);
      }
      assert.ok(state.sizes.every((n) => n === size * 1.25));
      if (before) assert.deepEqual(state.widths, before);
      before = state.widths;
    }
  }
});

test("rich headings and long lists follow column, testimonial, row and fallback page only", async (t) => {
  const page = await open(t);
  const copy =
    [1, 2, 3, 4, 5, 6].map((i) => "<h" + i + ">Title</h" + i + ">").join("") +
    "<p><strong><a href='#details'>Details</a></strong></p><ul><li>" +
    listItem +
    " " +
    listItem +
    "</li></ul><ol><li>" +
    listItem +
    " " +
    listItem +
    "</li></ol>";
  for (const width of [390, 1440])
    for (const align of directions)
      for (const scale of [1, 2]) {
        const body = [icons, reviews, faq]
          .map((name) => {
            const s = model(name);
            Object.assign(s.settings, {
              column_alignment: align,
              content_alignment: align,
              row_content_alignment: align,
            });
            for (const [role, size] of [
              ["column_text", 15],
              ["quote", 15],
              ["row_content", 16],
            ])
              s.settings[role + "_px"] = s.settings[role + "_px_mobile"] = size * scale;
            Object.assign(s.blocks[0].settings, { text: copy, quote: copy, row_content: copy });
            if (name === faq) s.blocks[1].settings.page.content = copy;
            return markup(name, s);
          })
          .join("");
        await screen(page, width, body);
        for (const dir of ["ltr", "rtl"]) {
          const result = await page.evaluate((dir) => {
            document.documentElement.dir = dir;
            document.querySelectorAll("details").forEach((d) => (d.open = true));
            return [...document.querySelectorAll("h1")].map((h) => {
              const p = h.parentElement,
                css = (e) => getComputedStyle(e);
              const sizes = [...p.querySelectorAll("h1,h2,h3,h4,h5,h6,a,li")].map((e) => parseFloat(css(e).fontSize));
              const lists = [...p.querySelectorAll("li")].map((li) => {
                const range = document.createRange();
                range.selectNodeContents(li);
                const b = li.parentElement.getBoundingClientRect();
                const starts = [...range.getClientRects()]
                  .filter((r) => r.width)
                  .map((r) => (dir === "ltr" ? r.left - b.left : b.right - r.right));
                return {
                  starts,
                  padding: parseFloat(css(li.parentElement).paddingInlineStart),
                  position: css(li).listStylePosition,
                };
              });
              return { sizes, lists, alignment: css(p).textAlign, leading: parseFloat(css(p).lineHeight) };
            });
          }, dir);
          assert.equal(result.length, 4);
          for (const [i, r] of result.entries()) {
            const base = i >= 2 ? 16 : 15;
            const headings =
              i === 1
                ? [2, 1.5, 1.17, 1, 0.83, 0.67].map((x) => 15 * x)
                : [...(width < 750 ? [28, 24, 20] : [36, 30, 24]), 18, 16, 15];
            const expected = [...headings, base, base, base].map((x) => x * scale);
            assert.ok(
              expected.every((x, j) => Math.abs(r.sizes[j] - x) < 0.05),
              JSON.stringify({ i, expected, r }),
            );
            assert.equal(r.alignment, { left: "start", center: "center", right: "end" }[align]);
            if (i >= 2) assert.ok(Math.abs(r.leading - 26.4 * scale) < 0.1);
            for (const list of r.lists) {
              assert.equal(list.position, align === "left" ? "outside" : "inside");
              assert.equal(list.padding, align === "left" ? (i === 1 ? 40 : 1.5 * base * scale) : 0);
              assert.ok(list.starts.length >= 2);
              if (align === "left") assert.ok(list.starts.every((x) => Math.abs(x - list.padding) < 1));
            }
          }
        }
      }
});

test("accordion draws one divider per edge and join without moving image, title or open summary", async (t) => {
  const page = await open(t);
  const css = ".valor-collapsible{--valor-border-strong:#125703;--color-background:white;--color-foreground:black}";
  const s = model(faq);
  s.blocks.length = 3;
  const rows = ".valor-collapsible__rows";
  for (const image of [null, sampleImage(0)])
    for (const mode of ["scheme", "custom", "forced"]) {
      const forced = mode === "forced";
      if (engine.name() === "chromium") await page.emulateMedia({ forcedColors: forced ? "active" : "none" });
      let base;
      for (const width of [0, 1, 10]) {
        Object.assign(s.settings, {
          image: image || "",
          row_line_width: width,
          row_line_color: mode === "scheme" ? "" : "#ad2468",
        });
        await screen(page, 990, markup(faq, s), css);
        await page.evaluate(async () => {
          for (const img of document.images) {
            img.loading = "eager";
            await img.decode();
          }
        });
        if (forced && engine.name() !== "chromium")
          await page.evaluate(() => {
            for (const style of document.querySelectorAll("style"))
              style.textContent = style.textContent.replaceAll("(forced-colors: active)", "(min-width:0px)");
          });
        const measure = () =>
          page.evaluate(() => {
            const rect = (e) => {
              const b = e.getBoundingClientRect();
              return [b.left, b.top, b.width, b.height];
            };
            const boxes = (sel) => [...document.querySelectorAll(sel)].map(rect);
            document.body.style.color = "CanvasText";
            return {
              fixed: boxes("header,.valor-collapsible__media,img"),
              summary: boxes("summary"),
              rows: boxes("details"),
              box: boxes(".valor-collapsible__rows")[0],
              canvas: getComputedStyle(document.body).color,
              borders: [...document.querySelectorAll("details")].map((e) => {
                const c = getComputedStyle(e);
                return [
                  parseFloat(c.borderTopWidth),
                  parseFloat(c.borderBottomWidth),
                  c.borderTopColor,
                  c.borderBottomColor,
                ];
              }),
            };
          });
        const before = await measure();
        await page.locator("summary").nth(1).click();
        const after = await measure();
        assert.equal(await page.locator("details[open]").count(), 1);
        assert.equal(await page.locator("details[open] p").innerText(), "Returns within thirty days.");
        assert.deepEqual(before.fixed, after.fixed);
        assert.deepEqual(before.summary.slice(0, 2), after.summary.slice(0, 2));
        assert.ok(after.summary[2][1] > before.summary[2][1]);
        await page.keyboard.press("Enter");
        assert.deepEqual(await measure(), before);
        if (!width) base = [before, after];
        for (const [idx, r] of [before, after].entries()) {
          assert.equal(r.box[3], base[idx].box[3] + 4 * width);
          const color = forced ? r.canvas : mode === "scheme" ? "rgb(18, 87, 3)" : "rgb(173, 36, 104)";
          for (const [i, [top, bottom, a, b]] of r.borders.entries()) {
            assert.deepEqual([top, bottom], [width, i === 2 ? width : 0]);
            if (width) assert.equal(a, color);
            if (bottom) assert.equal(b, color);
          }
          if (idx) await page.locator("summary").nth(1).click();
          // Measure the divider without the keyboard focus outline over it.
          await page.evaluate(() => document.activeElement.blur());
          const [x, y, w, h] = r.box;
          for (const at of [y, ...r.rows.slice(1).map((a) => a[1]), y + h - width]) {
            const ink = await pixel(page, Math.round(x + w - 4), Math.round(at));
            if (width) assert.equal(ink, color, JSON.stringify({ at, width, idx, mode, ink }));
            else assert.notEqual(ink, color);
          }
        }
      }
    }
  for (const count of [1, 0]) {
    s.blocks.length = count;
    await screen(page, 390, markup(faq, s));
    assert.equal(await page.locator("details").count(), count);
    if (!count) assert.equal((await page.locator(rows).boundingBox()).height, 0);
    else assert.equal(await page.locator("details").evaluate((e) => getComputedStyle(e).borderBottomWidth), "10px");
  }
});

test("accordion centers actual text with or without an icon and scales both ends", async (t) => {
  const page = await open(t),
    s = model(faq);
  s.blocks.length = 2;
  for (const b of s.blocks) b.settings.heading = "Delivery";
  s.settings.open_first = true;
  for (const width of [390, 749, 750, 990, 1440])
    for (const px of [8, 16, 40, 108]) {
      Object.assign(s.settings, { row_heading_alignment: "center", row_heading_px: px, row_heading_px_mobile: px });
      await screen(page, width, markup(faq, s));
      assert.equal(await page.locator("details:first-child[open]").count(), 1);
      for (const dir of ["ltr", "rtl"]) {
        const data = await page.evaluate((dir) => {
          document.documentElement.dir = dir;
          return [...document.querySelectorAll("summary")].map((e) => {
            const box = e.getBoundingClientRect(),
              h = e.querySelector(".valor-collapsible-row__heading"),
              range = document.createRange();
            range.selectNodeContents(h);
            const r = range.getBoundingClientRect(),
              icon = e.querySelector(".valor-collapsible-row__icon")?.getBoundingClientRect();
            const c = e.lastElementChild.getBoundingClientRect();
            return {
              offset: (r.left + r.right - box.left - box.right) / 2,
              icon: icon?.width,
              chevron: c.width,
              gap:
                icon &&
                (dir === "ltr"
                  ? h.getBoundingClientRect().left - icon.right
                  : icon.left - h.getBoundingClientRect().right),
              w: box.width,
            };
          });
        }, dir);
        for (const b of data) {
          assert.ok(Math.abs(b.offset) <= 1, JSON.stringify({ dir, width, px, b }));
          if (b.w >= px * 5.6) {
            assert.ok(Math.abs(b.chevron - (18 * px) / 16) < 0.1);
            if (b.icon) {
              assert.ok(Math.abs(b.icon - (22 * px) / 16) < 0.1);
              assert.ok(Math.abs(b.gap - (14 * px) / 16) < 1, JSON.stringify(b));
            }
          }
        }
      }
    }
});

async function startMarquee(page) {
  if (read("sections/marquee.liquid").includes("marquee.js"))
    await page.addScriptTag({ content: read("assets/marquee.js") });
  await page.evaluate(async () => {
    await document.fonts.ready;
    await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
  });
}

test("marquee stays filled through the seam, mirrors direction, preserves duration and pauses on hover", async (t) => {
  const page = await open(t, "no-preference");
  for (const count of [1, 2, 5])
    for (const size of [8, 15, 40, 108]) {
      const s = model(marquee);
      s.blocks.length = count;
      if (count < 5) for (const b of s.blocks) Object.assign(b.settings, { icon: "none", text: "Go" });
      Object.assign(s.settings, {
        text_px: size,
        text_px_mobile: size,
        separator_px: size,
        separator_px_mobile: size,
        scroll_speed: size === 40 ? 10 : 30,
      });
      await screen(page, 2560, markup(marquee, s), "body{--page-width:100%}");
      await startMarquee(page);
      for (const w of [2560, 390, 1440]) {
        await page.setViewportSize({ width: w, height: 900 });
        for (const dir of ["ltr", "rtl"]) {
          const result = await page.evaluate(async (dir) => {
            document.documentElement.dir = dir;
            await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
            const viewport = document.querySelector(".valor-marquee__viewport");
            const tracks = [...viewport.querySelectorAll(".valor-marquee__track")];
            const anim = viewport.getAnimations({ subtree: true })[0];
            const { duration, easing } = anim.effect.getTiming();
            const frame = (p) => {
              anim.currentTime = p * duration;
              const boxes = tracks.map((e) => e.getBoundingClientRect()),
                v = viewport.getBoundingClientRect();
              const start = (b) => (dir === "ltr" ? b.left - v.left : v.right - b.right);
              return {
                first: start(boxes[0]),
                second: start(boxes[1]),
                end: start(boxes.at(-1)) + boxes.at(-1).width - v.width,
              };
            };
            const begin = frame(0),
              last = frame(0.99999),
              half = frame(0.5);
            return {
              begin,
              half,
              last,
              duration,
              easing,
              count: tracks.length,
              duplicates: tracks
                .slice(1)
                .every((e) => e.ariaHidden === "true" && [...e.querySelectorAll("a")].every((a) => a.tabIndex === -1)),
              equal: tracks.every((e) => e.innerText === tracks[0].innerText),
            };
          }, dir);
          const { begin, half, last } = result;
          assert.ok(last.end >= -1, JSON.stringify({ count, size, w, dir, result }));
          assert.ok(Math.abs(last.second - begin.first) < 1);
          assert.ok(Math.abs(half.first + begin.second / 2) < 1);
          assert.equal(result.duration, s.settings.scroll_speed * 1000);
          assert.equal(result.easing, "linear");
          assert.ok(result.duplicates && result.equal);
        }
      }
      await page.locator(".valor-marquee").hover();
      assert.equal(
        await page.evaluate(() => document.querySelector(".valor-marquee__belt").getAnimations()[0].playState),
        "paused",
      );
      await page.mouse.move(0, 800);
      assert.equal(
        await page.evaluate(() => document.querySelector(".valor-marquee__belt").getAnimations()[0].playState),
        "running",
      );
    }
});

const shipping = "Free shipping on all orders over €50 within Finland, Sweden, Norway and Estonia";

function scrollbarHeight(page) {
  return page.evaluate(() => {
    const sample = document.createElement("div");
    sample.style.cssText = "position:absolute;width:60px;height:60px;overflow:scroll";
    document.body.append(sample);
    const px = sample.offsetHeight - sample.clientHeight;
    sample.remove();
    return px;
  });
}

test("marquee keeps one line and the full cycle for messages wider than the phone", async (t) => {
  const page = await open(t, "no-preference");
  for (const size of [15, 8, 40, 108]) {
    const s = model(marquee);
    s.blocks.length = 2;
    for (const block of s.blocks) block.settings.text = shipping;
    s.settings.text_px_mobile = size;
    await screen(page, 390, markup(marquee, s));
    await startMarquee(page);
    const measure = () =>
      page.evaluate(() => {
        const row = document.querySelector(".valor-marquee__track");
        const items = [...row.querySelectorAll(".valor-marquee__item")];
        const rect = (e) => e.getBoundingClientRect();
        // The old layout used unconstrained messages, a separator after
        // each message and a 2.5rem gap between successive children.
        const copy = row.cloneNode(true);
        copy.style.cssText = "position:absolute;visibility:hidden;width:max-content";
        for (const item of copy.children) item.style.cssText = "max-width:none;white-space:nowrap;display:flex";
        row.closest("section").append(copy);
        const cycle = [...copy.children].reduce((n, e) => n + rect(e).width + 40, 0);
        copy.remove();
        const range = document.createRange();
        return {
          lines: items.map((e) => {
            range.selectNodeContents(e.lastElementChild);
            return range.getClientRects().length;
          }),
          heights: items.map((e) => rect(e).height),
          step: items[1].offsetLeft - items[0].offsetLeft,
          expectedCycle: cycle,
          pitch: row.parentElement.parentElement.hasAttribute("data-moving") ? rect(row).width : null,
          height: rect(row.closest("section")).height,
        };
      });
    const moving = await measure();
    assert.deepEqual(moving.lines, [1, 1], JSON.stringify(moving));
    assert.ok(Math.abs(moving.pitch - moving.expectedCycle) < 0.1, JSON.stringify(moving));
    assert.ok(moving.heights.every((h) => Math.abs(h - size * 1.5) < 0.1));
    if (size === 15) assert.equal(moving.height, 70.5);
    await page.locator(".valor-marquee__link").first().focus();
    const focused = await measure();
    assert.deepEqual(focused, { ...moving, pitch: null });
    await page.emulateMedia({ reducedMotion: "reduce" });
    await page.evaluate(() => document.activeElement.blur());
    await page.waitForFunction(() => !document.querySelector("[data-moving]"));
    assert.deepEqual(await measure(), { ...focused, height: focused.height + (await scrollbarHeight(page)) });
    await page.emulateMedia({ reducedMotion: "no-preference" });
  }
});

test("marquee height and following content stay fixed with real scrollbars before script, moving and focused", async (t) => {
  for (const width of [390, 1440, 2560]) {
    const page = await open(t, "no-preference");
    const s = model(marquee);
    s.blocks.at(-1).settings.link = "#last";
    const single = model(marquee);
    single.id = "single";
    single.blocks.length = 1;
    single.settings.separator_px = single.settings.separator_px_mobile = 108;
    await screen(page, width, markup(marquee, s) + '<div id="next">Next</div>' + markup(marquee, single));
    const heights = () =>
      page.evaluate(() =>
        [...document.querySelectorAll(".valor-marquee,#next")].map((e) => {
          const r = e.getBoundingClientRect();
          return [r.y, r.height];
        }),
      );
    const gutter = await scrollbarHeight(page);
    if (engine.name() === "chromium") assert.ok(gutter > 0, "this check requires space-taking scrollbars");
    const before = await heights();
    const reach = async () => {
      const state = await page
        .locator("valor-marquee")
        .first()
        .evaluate((v) => {
          v.scrollLeft = v.scrollWidth;
          const end = v.querySelector("ul").getBoundingClientRect().right - v.getBoundingClientRect().right;
          v.scrollLeft = 0;
          return [getComputedStyle(v).overflowX, end];
        });
      assert.equal(state[0], "auto");
      assert.ok(state[1] < 1, JSON.stringify(state));
    };
    await reach();
    await startMarquee(page);
    const moving = await heights();
    assert.deepEqual(before, moving, JSON.stringify({ width, gutter, before, moving }));
    assert.equal(moving[0][1], 70.5);
    if (engine.name() === "webkit") await page.locator("a").first().focus();
    else await page.keyboard.press("Tab");
    assert.equal(await page.locator("a:focus").getAttribute("href"), "#delivery");
    assert.equal(await page.locator("valor-marquee").first().getAttribute("data-moving"), null);
    assert.deepEqual(await heights(), moving);
    await page.evaluate(() => document.activeElement.blur());
    await page.emulateMedia({ reducedMotion: "reduce" });
    await page.waitForFunction(() => !document.querySelector("[data-moving]"));
    const overflows = await page
      .locator("valor-marquee")
      .first()
      .evaluate((v) => v.scrollWidth > v.clientWidth);
    const extra = overflows ? gutter : 0;
    assert.deepEqual(
      await heights(),
      moving.map(([y, h], i) => (i ? [y + extra, h] : [y, h + extra])),
    );
    await reach();
    await page.close();
  }
});

test("marquee link focus fits inside the scroller without moving the text or the next section", async (t) => {
  const page = await open(t);
  for (const motion of ["no-preference", "reduce"]) {
    await page.emulateMedia({ reducedMotion: motion });
    const s = model(marquee);
    s.blocks[0].settings.icon = "none";
    await screen(page, 390, markup(marquee, s) + "<p>Next</p>");
    await startMarquee(page);
    const measure = () =>
      page
        .locator(".valor-marquee__link")
        .first()
        .evaluate((a) => {
          const v = a.closest("valor-marquee"),
            box = v.getBoundingClientRect(),
            r = a.getBoundingClientRect(),
            css = getComputedStyle(a);
          const range = document.createRange();
          range.selectNodeContents(a);
          const edge = parseFloat(css.outlineOffset) + parseFloat(css.outlineWidth);
          return {
            ring: parseFloat(css.outlineWidth),
            top: r.top - box.top - edge,
            bottom: box.top + v.clientHeight - r.bottom - edge,
            text: range.getBoundingClientRect().top,
            next: document.querySelector("p").getBoundingClientRect().y,
          };
        });
    const before = await measure();
    if (engine.name() === "webkit") await page.locator("a").first().focus();
    else await page.keyboard.press("Tab");
    const after = await measure();
    assert.ok(after.ring >= 2 && after.top >= -0.5 && after.bottom >= -0.5, JSON.stringify(after));
    assert.equal(after.next, before.next);
    assert.equal(after.text, before.text);
  }
});
test("marquee without links is keyboard scrollable without script and with reduced motion", async (t) => {
  const page = await open(t);
  const s = model(marquee);
  s.blocks[0].settings.link = "";
  await screen(page, 390, markup(marquee, s));
  for (const script of [false, true]) {
    if (script) await startMarquee(page);
    const viewport = page.locator("valor-marquee");
    await viewport.focus();
    await page.keyboard.press("ArrowRight");
    await page.waitForFunction(() => document.querySelector("valor-marquee").scrollLeft > 0);
    await viewport.evaluate((el) => {
      el.blur();
      el.scrollLeft = 0;
    });
  }
});

test("marquee starts at the leading edge, skips blank separators and preserves keyboard access and reduced motion", async (t) => {
  const page = await open(t);
  for (const size of [8, 15, 40, 108]) {
    const s = model(marquee);
    s.blocks.length = 1;
    s.blocks[0].settings.text = "Go";
    Object.assign(s.settings, { text_px: size, separator: "" });
    await screen(page, 1440, markup(marquee, s));
    await startMarquee(page);
    assert.equal(await page.locator(".valor-marquee__sep").count(), 0);
    for (const dir of ["ltr", "rtl"]) {
      const result = await page.evaluate((dir) => {
        document.documentElement.dir = dir;
        const item = document.querySelector(".valor-marquee__item"),
          i = item.firstElementChild.getBoundingClientRect();
        const v = document.querySelector(".valor-marquee__viewport").getBoundingClientRect(),
          r = item.getBoundingClientRect();
        return [
          r.left - v.left,
          v.right - r.right,
          i.width,
          parseFloat(getComputedStyle(item).gap),
          document.getAnimations().length,
        ];
      }, dir);
      const [l, r, icon, gap, animations] = result;
      assert.equal(animations, 0);
      assert.ok(Math.abs(dir === "ltr" ? l : r) < 1);
      assert.ok(Math.abs(icon - (22 * size) / 15) < 0.1 && Math.abs(gap - (10 * size) / 15) < 0.1);
    }
  }
  for (const motion of ["reduce", "no-preference"]) {
    await page.emulateMedia({ reducedMotion: motion });
    const s = model(marquee);
    s.blocks.at(-1).settings.link = "#last";
    await screen(page, 390, markup(marquee, s) + '<a href="#after">Next</a>');
    await startMarquee(page);
    const stops = await page
      .locator("a")
      .evaluateAll((links) => links.filter((a) => a.tabIndex >= 0).map((a) => a.hash));
    assert.deepEqual(stops, ["#delivery", "#last", "#after"]);
    for (const hash of ["#delivery", "#last", "#after"]) {
      // This WebKit build skips anchors with Tab. Exercise real focus on
      // each of the verified stops there, and keyboard navigation in Chromium.
      if (engine.name() === "webkit")
        await page
          .locator('a[href="' + hash + '"]')
          .first()
          .focus();
      else await page.keyboard.press("Tab");
      const [href, visible] = await page.evaluate(() => {
        const e = document.activeElement,
          r = e.getBoundingClientRect(),
          v = e.closest(".valor-marquee__viewport")?.getBoundingClientRect();
        return [e.hash, !v || (r.left >= v.left - 1 && r.right <= v.right + 1)];
      });
      assert.deepEqual([href, visible], [hash, true]);
    }
    assert.equal(await page.locator("[data-moving]").count(), Number(motion === "no-preference"));
  }
});

test("extreme sizes keep text inside the column, card, disclosure or scrolling viewport", async (t) => {
  const page = await open(t);
  const word = "WWWinterAccessories";
  for (const width of [320, 390, 750, 990, 1440])
    for (const size of [8, 40, 108])
      for (const align of directions) {
        const body = [icons, reviews, logos, marquee, faq]
          .map((name) => {
            const s = model(name);
            for (const field of schemas[name].settings) if (field.id?.includes("_px")) s.settings[field.id] = size;
            Object.assign(s.settings, {
              title: word,
              caption: word,
              heading: word,
              swipe_on_mobile: false,
              column_alignment: align,
              content_alignment: align,
              row_heading_alignment: align,
              row_content_alignment: align,
              columns_desktop: name === reviews ? 4 : 6,
              show_link_arrow: true,
              image: sampleImage(0),
              open_first: true,
            });
            const copy = "<p>" + word + "</p><ul><li>" + word + "</li></ul><h1>" + word + "</h1>";
            Object.assign(s.blocks[0].settings, {
              title: word,
              link_label: word,
              heading: word,
              text: name === marquee ? word : copy,
              quote: copy,
              author: word,
              role: word,
              row_content: copy,
            });
            return markup(name, s);
          })
          .join("");
        await screen(page, width, body);
        const bad = await page.evaluate(() =>
          [...document.querySelectorAll(".shopify-section *:not(svg,.valor-marquee__viewport,.valor-marquee__belt)")]
            .filter((e) => e.clientWidth && e.scrollWidth > e.clientWidth + 1)
            .map((e) => [e.className || e.tagName, e.clientWidth, e.scrollWidth]),
        );
        assert.deepEqual(bad.slice(0, 5), [], JSON.stringify({ width, size, align }));
      }
});

test("marquee reacts to motion changes and font metrics without extra tab stops or duplicate editor blocks", async (t) => {
  const page = await open(t, "no-preference"),
    s = model(marquee);
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  s.blocks.length = 1;
  s.blocks[0].shopify_attributes = 'data-block="first"';
  s.blocks[0].settings.text = "Go";
  await screen(page, 1440, markup(marquee, s));
  const links = page.locator("a:visible");
  assert.equal(await links.count(), 1);
  await startMarquee(page);
  const before = await links.count();
  assert.ok(before > 2);
  assert.equal(await page.locator("[data-block]").count(), 1);
  await page.evaluate(() => (document.documentElement.style.fontSize = "32px"));
  await page.waitForFunction((n) => document.querySelectorAll(".valor-marquee__track").length < n, before);
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.waitForFunction(() => !document.querySelector("[data-moving]"));
  assert.equal(await links.count(), 1);
  await page.emulateMedia({ reducedMotion: "no-preference" });
  await page.waitForFunction(() => document.querySelector("[data-moving]"));
  assert.deepEqual(errors, []);
  await page.evaluate(() => {
    const el = document.querySelector("valor-marquee");
    el.replaceWith(el.cloneNode(true));
  });
  await page.waitForFunction(() => document.getAnimations().length > 0);
  assert.equal(await page.locator("[data-block]").count(), 1);
});

test("all grid counts, disclosure controls and short marquee cover widths 300 to 2600 in half pixels", async (t) => {
  const page = await open(t, "no-preference");
  const parts = [];
  for (const name of [icons, reviews])
    for (let n = name === icons ? 2 : 1; n <= (name === icons ? 6 : 4); n++) {
      const s = model(name);
      s.id = name + n;
      s.settings.columns_desktop = n;
      s.settings.columns_mobile = n === 2 ? "1" : "2";
      s.settings.swipe_on_mobile = false;
      s.blocks.length = 1;
      parts.push(markup(name, s));
    }
  for (const name of [icons, reviews]) {
    const s = model(name);
    s.id = name + "-large";
    Object.assign(s.settings, {
      swipe_on_mobile: true,
      columns_desktop: name === icons ? 6 : 4,
      show_link_arrow: true,
    });
    for (const id of Object.keys(s.settings)) if (id.includes("_px")) s.settings[id] = 108;
    s.blocks.length = 1;
    Object.assign(s.blocks[0].settings, {
      title: "W",
      text: "<ul><li>W</li></ul>",
      link_label: "Read more about delivery W",
      quote: "<h1>W</h1>",
      author: "W",
      role: "W",
    });
    parts.push(markup(name, s));
    if (name === reviews) {
      s.id = "single-large";
      s.settings.swipe_on_mobile = false;
      parts.push(markup(name, s));
    }
  }
  const collection = model("collection-list");
  collection.blocks.length = 1;
  Object.assign(collection.settings, {
    show_shop_now_arrow: true,
    shop_now_text: "Shop now W",
    shop_now_px: 108,
    shop_now_px_mobile: 108,
    show_view_all_arrow: true,
    view_all_text: "View all W",
    view_all_px: 108,
    view_all_px_mobile: 108,
    swipe_on_mobile: false,
  });
  parts.push(markup("collection-list", collection));
  const a = model(faq);
  a.blocks.length = 1;
  a.blocks[0].settings.heading = "WW";
  Object.assign(a.settings, {
    image: sampleImage(1),
    row_heading_alignment: "center",
    row_heading_px: 108,
    row_heading_px_mobile: 108,
  });
  const m = model(marquee);
  m.blocks.length = 1;
  Object.assign(m.blocks[0].settings, { text: "Go", icon: "none" });
  m.settings.text_px = m.settings.text_px_mobile = 8;
  await screen(page, 1440, parts.join("") + markup(faq, a) + markup(marquee, m), "body{--page-width:100%}");
  const error = await page.evaluate(async (script) => {
    const f = document.createElement("iframe"),
      ready = new Promise((resolve) => (f.onload = resolve));
    f.srcdoc = document.documentElement.outerHTML;
    f.style.cssText = "height:12000px;border:none;position:absolute;top:0";
    document.body.replaceChildren(f);
    await ready;
    const d = f.contentDocument;
    const tag = d.createElement("script");
    tag.textContent = script;
    d.body.append(tag);
    await d.fonts.ready;
    const all = (sel) => [...d.querySelectorAll(sel)];
    const grids = all(".valor-icon-columns__grid,.valor-testimonials__grid");
    const large = all('[id$="-large"] :is(.valor-icon-column,figure,li,h1,a)');
    const summary = d.querySelector("summary"),
      [icon, h, chevron] = summary.children;
    const band = d.querySelector("valor-marquee");
    const labels = all(".valor-action-label--arrow").map((label) => {
      const text = d.createRange(),
        arrow = d.createRange();
      text.selectNodeContents(label.querySelector(".valor-action-label__text").firstChild);
      arrow.selectNodeContents(label.querySelector("[aria-hidden]"));
      return { text, arrow, label };
    });
    const rect = (e) => e.getBoundingClientRect();
    for (let w = 300; w <= 2600; w += 0.5) {
      f.style.width = Math.floor(w) + "px";
      d.body.style.width = w + "px";
      for (let i = 0; i < 9; i++) {
        const count = i < 5 ? i + 2 : i - 4;
        const expected = w < 750 ? (i > 0 && i < 5 ? 2 : 1) : w < 990 ? Math.min(count, i < 5 ? 3 : 2) : count;
        const actual = f.contentWindow.getComputedStyle(grids[i]).gridTemplateColumns.split(" ").length;
        if (actual !== expected) return { w, i, expected, actual };
      }
      for (const e of [...large, summary, h])
        if (e.scrollWidth > e.clientWidth + 1)
          return { w, element: e.className || e.tagName, client: e.clientWidth, scroll: e.scrollWidth };
      let seen = 0;
      for (const { text, arrow, label } of labels) {
        if (!label.getClientRects().length) continue;
        seen++;
        const lastLine = [...text.getClientRects()].at(-1),
          tip = rect(arrow);
        if (
          Math.abs(tip.top - lastLine.top) > 1 ||
          Math.abs(tip.left - lastLine.right - 27) > 1 ||
          label.scrollWidth > label.clientWidth + 1
        )
          return { w, lastLine, tip, parent: label.parentElement.className };
      }
      if (seen !== 3) return { w, seen };
      const [b, i, label, c] = [summary, icon, h, chevron].map(rect);
      if (
        Math.abs(label.left + label.right - b.left - b.right) > 2 ||
        i.right > c.left + 0.1 ||
        (label.top < i.bottom - 0.1 && (label.left < i.right - 0.1 || label.right > c.left + 0.1))
      )
        return { w, controls: [b, i, label, c].map((r) => [r.left, r.top, r.width, r.height]) };
      // A synchronous sweep cannot wait a frame per sample for ResizeObserver.
      // Exercise the same fill operation here and real resize delivery separately.
      band.fill();
      const last = band.querySelector("ul:last-child"),
        pitch = rect(band.firstElementChild).width;
      if (rect(last).right - rect(band.firstElementChild).left - pitch < rect(band).width - 1) return { w, pitch };
    }
    return null;
  }, read("assets/marquee.js"));
  assert.equal(error, null, JSON.stringify(error));
});
