const { test, before, after } = require("node:test");
const assert = require("node:assert/strict");
const { engine, read } = require("./footer-fixture.cjs");
const { model, markup, screen, schemas, settings, collectionBlocks } = require("./section-render.cjs");

const list = "collection-list",
  featured = "featured-collection";
const names = [list, featured];
const action = ".valor-collection-heading__action";
const title = ".valor-collection-heading__title";
const card = ".valor-collection-list-card";
const positions = ["left", "center", "right"];
let browser;
before(async () => {
  browser = await engine.launch({ ignoreDefaultArgs: ["--hide-scrollbars"] });
});
after(async () => {
  await Promise.race([browser?.close(), new Promise((resolve) => setTimeout(resolve, 5000).unref())]);
});
async function open(t) {
  const page = await browser.newPage({ reducedMotion: "reduce" });
  page.setDefaultTimeout(2500);
  t.after(() => page.close());
  await screen(page, 390);
  return page;
}

test("both collection schemas replace heading_size, keep saved styles and group visible controls", () => {
  const home = JSON.parse(read("templates/index.json")).sections;
  for (const name of names) {
    const options = schemas[name].settings;
    const field = (id) => options.find((s) => s.id === id);
    const shipped = Object.values(home).find((s) => s.type === name).settings;
    assert.equal("heading_size" in shipped, false, name);
    assert.deepEqual([shipped.heading_px, shipped.heading_px_mobile], [32, 25]);
    assert.doesNotMatch(read("sections/" + name + ".liquid"), /heading_size/);
    assert.deepEqual(
      field("view_all_style").options.map((o) => o.value),
      ["primary", "secondary", "link"],
    );
    assert.equal(field("view_all_style").default, "secondary");
    assert.equal(field("show_view_all").default, name === featured);
    if (name === list) {
      const start = options.indexOf(field("card_title_px"));
      assert.equal(options[start - 1].content, "Collection title");
      assert.deepEqual(
        options.slice(start, start + 3).map((s) => s.id),
        ["card_title_px", "card_title_px_mobile", "card_title_alignment"],
      );
    }
    let group;
    for (const s of options) {
      if (s.type === "header") group = s.content;
      assert.ok(group, s.id);
      if (group === "t:labels.text_sizes" && s.id) assert.match(s.id, /_px(_mobile)?$/);
      if (s.id && /^(view_all_|show_view_all_arrow|button_)/.test(s.id))
        assert.match(s.visible_if, /section.settings.show_view_all/);
      if (name === featured && s.id?.startsWith("button_")) assert.match(s.visible_if, /or settings\.show_quick_add/);
      if (s.id && /^(shop_now_|show_shop_now_arrow|card_text_alignment)/.test(s.id))
        assert.match(s.visible_if, /section.settings.show_shop_now/);
    }
    for (const role of name === list ? ["view_all", "shop_now"] : ["view_all"]) {
      assert.equal(field(role + "_text").default, undefined);
      assert.equal(field("show_" + role + "_arrow").default, false);
      const n = options.indexOf(field(role + "_text"));
      assert.deepEqual(
        options.slice(n + 1, n + 3).map((s) => s.id),
        [role + "_px", role + "_px_mobile"],
      );
    }
    for (const id of [
      "heading_alignment",
      "view_all_alignment",
      ...(name === list ? ["card_title_alignment", "card_text_alignment"] : []),
    ]) {
      const expected = id === "view_all_alignment" ? ["layout", ...positions] : positions;
      assert.deepEqual(
        field(id).options.map((o) => o.value),
        expected,
      );
      assert.equal(field(id).default, expected[0]);
    }
  }
});

test("turning off View all leaves the section colors on product quick add", async (t) => {
  const page = await open(t);
  const f = model(featured);
  Object.assign(f.settings, { show_view_all: false, button_text_color: "#123456" });
  const html = markup(featured, f, { settings: { ...settings, show_quick_add: true } });
  await screen(page, 800, html);
  assert.equal(await page.locator(action).count(), 0);
  const colors = await page
    .locator(".valor-card__quick-add-button")
    .evaluateAll((buttons) => buttons.map((b) => getComputedStyle(b).color));
  assert.deepEqual(colors, Array(8).fill("rgb(18, 52, 86)"));
});

test("one translated destination in tab order, even without a heading, and no empty header gap", async (t) => {
  const page = await open(t);
  for (const name of names) {
    const section = model(name);
    section.settings.title = "";
    const url = name === list ? "/collections" : "/collections/all";
    const translations = { ["sections." + name.replace("-", "_") + ".view_all"]: "Kaikki & lisää" };
    for (const width of [390, 749, 750, 800, 1440]) {
      await screen(page, width, markup(name, section, { translations }));
      const link = page.getByRole("link", { name: "Kaikki & lisää", exact: true });
      assert.equal(await link.count(), 1, name + " at " + width);
      assert.equal(await link.getAttribute("href"), url);
      const first = await page.evaluate(() =>
        [...document.querySelectorAll("a[href]")]
          .filter((e) => e.tabIndex >= 0 && e.getClientRects().length)
          .map((e) => e.getAttribute("href")),
      );
      assert.equal(first.at(width < 750 ? -1 : 0), url);
      const grid = page.locator(".valor-" + name + "__grid");
      const top = await grid.evaluate(
        (e) => e.getBoundingClientRect().top - e.parentElement.getBoundingClientRect().top,
      );
      if (width < 750) assert.equal(top, 0);
      else assert.ok(top > 0);
      section.settings.show_view_all = false;
      await screen(page, width, markup(name, section));
      assert.equal(await page.locator(".valor-collection-heading").count(), 0);
      assert.equal(
        await grid.evaluate((e) => e.getBoundingClientRect().top - e.parentElement.getBoundingClientRect().top),
        0,
      );
      section.settings.show_view_all = true;
    }
  }
  const f = model(featured);
  f.settings.title = "";
  f.settings.collection = "";
  await screen(page, 1440, markup(featured, f));
  assert.equal(await page.locator("header, a").count(), 0);
  assert.equal(await page.locator(".valor-card--placeholder").count(), 8);
  f.settings.collection = "empty";
  await screen(page, 1440, markup(featured, f, { collections: { empty: { url: "/empty", products: [] } } }));
  assert.equal(await page.locator(action + ":visible").getAttribute("href"), "/empty");
});

test("labels escape once, card captions name their link, only optional arrows mirror in RTL", async (t) => {
  const page = await open(t);
  const s = model(list);
  s.blocks[2].settings.collection = "";
  s.settings.shop_now_text = "   ";
  s.settings.view_all_text = "   ";
  const extra = { translations: { "sections.collection_list.shop_now": "Osta & säästä" } };
  await screen(page, 390, markup(list, s, extra));
  const named = (name) => page.getByRole("link", { name, exact: true }).count();
  assert.equal(await named("New arrivals Osta & säästä"), 1);
  assert.equal(await named("View all collections"), 1);
  assert.equal(await named("Collection title"), 1);
  assert.equal(await page.locator(card + " a").count(), 0);
  assert.doesNotMatch(await page.locator("body").innerText(), /→/);
  const text = 'Read "this" & <more>';
  for (const name of names) {
    const section = model(name);
    Object.assign(section.settings, {
      show_shop_now_arrow: true,
      show_view_all_arrow: true,
      view_all_text: text,
      shop_now_text: text,
      button_text_color: "#123456",
    });
    for (const style of ["secondary", "primary", "link"]) {
      section.settings.view_all_style = style;
      for (const width of [390, 800]) {
        await screen(page, width, markup(name, section));
        await page.evaluate(() => (document.documentElement.dir = "rtl"));
        assert.equal(await named(text), 1);
        if (name === list) assert.equal(await named("New arrivals " + text), 1);
        const link = page.locator(action + ".valor-button--" + style + ":visible");
        assert.equal(await link.evaluate((e) => getComputedStyle(e).color), "rgb(18, 52, 86)");
        const arrows = await page
          .locator('.valor-icon-flip-rtl[aria-hidden="true"]:visible')
          .evaluateAll((nodes) =>
            nodes.map((e) => [e.textContent.trim(), getComputedStyle(e).transform, getComputedStyle(e).display]),
          );
        assert.equal(arrows.length, name === list ? 4 : 1);
        for (const [glyph, matrix, display] of arrows) {
          assert.equal(glyph, "→");
          assert.match(matrix, /^matrix\(-1,/);
          assert.notEqual(display, "none");
        }
      }
    }
  }
  s.settings.show_shop_now = false;
  await screen(page, 390, markup(list, s));
  assert.equal(await named("New arrivals"), 1);
  assert.equal(await page.locator(card + "__cta").count(), 0);
});

test("heading and action have independent logical edges and real centers on both sides of 750", async (t) => {
  const page = await open(t);
  for (const width of [390, 800]) {
    await page.setViewportSize({ width, height: 900 });
    for (const name of names) {
      const s = model(name);
      for (const heading of positions)
        for (const placement of ["layout", ...positions]) {
          Object.assign(s.settings, { heading_alignment: heading, view_all_alignment: placement });
          const expected =
            placement === "layout" ? (width < 750 ? "center" : heading === "left" ? "right" : heading) : placement;
          const result = await page.evaluate(
            ({ html, title, action }) => {
              document.body.innerHTML = html;
              const h = document.querySelector(title);
              const range = document.createRange();
              range.selectNodeContents(h);
              const a = [...document.querySelectorAll(action)].find((e) => e.offsetWidth);
              return ["ltr", "rtl"].map((dir) => {
                document.documentElement.dir = dir;
                const box = h.parentElement.getBoundingClientRect();
                const which = (r) =>
                  Math.abs(r.left + r.right - box.left - box.right) < 2
                    ? "center"
                    : Math.abs(r.left - box.left) < 1
                      ? dir === "ltr"
                        ? "left"
                        : "right"
                      : Math.abs(r.right - box.right) < 1
                        ? dir === "ltr"
                          ? "right"
                          : "left"
                        : "off";
                return [which(range.getBoundingClientRect()), which(a.getBoundingClientRect())];
              });
            },
            { html: markup(name, s), title, action },
          );
          assert.deepEqual(
            result,
            [
              [heading, expected],
              [heading, expected],
            ],
            JSON.stringify({ name, width, heading, placement }),
          );
        }
    }
  }
});

test("card title and caption align separately even in swipe, with no inherited centering", async (t) => {
  const page = await open(t);
  const s = model(list);
  s.settings.swipe_on_mobile = true;
  s.settings.title = "<em>Our collections</em>";
  for (const [heading, text] of [
    ["left", "right"],
    ["right", "center"],
    ["center", "left"],
  ]) {
    Object.assign(s.settings, { card_title_alignment: heading, card_text_alignment: text });
    await screen(page, 390, markup(list, s), ".valor-collection-list__grid {text-align:center}");
    assert.equal(await page.locator(title + " em").count(), 1);
    const edges = await page
      .locator(card + "__info")
      .first()
      .evaluate((e) => {
        const b = e.getBoundingClientRect();
        const p = parseFloat(getComputedStyle(e).paddingLeft);
        return [...e.children].map((c) => {
          const r = document.createRange();
          r.selectNodeContents(c);
          const x = r.getBoundingClientRect();
          return Math.abs(x.left - b.left - p) < 1
            ? "left"
            : Math.abs(b.right - p - x.right) < 1
              ? "right"
              : Math.abs(x.left + x.right - b.left - b.right) < 2
                ? "center"
                : "off";
        });
      });
    assert.deepEqual(edges, [heading, text]);
  }
});

test("ordinary names keep whole words where five portrait cards first fit", async (t) => {
  const page = await open(t);
  const s = model(list);
  s.blocks = collectionBlocks(5);
  s.settings.columns_desktop = 5;
  for (const [width, columns] of [
    [390, 2],
    [800, 3],
    [990, 5],
    [1280, 5],
    [1440, 5],
  ]) {
    await screen(page, width, markup(list, s));
    const result = await page.locator(card).evaluateAll((cards) => {
      const box = (e) => e.getBoundingClientRect();
      const third = cards[2].querySelector("h3");
      const lastWord = document.createRange();
      lastWord.setStart(third.firstChild, third.textContent.indexOf("accessories"));
      lastWord.setEnd(third.firstChild, third.textContent.length);
      return [
        cards.filter((c) => box(c).top === box(cards[0]).top).length,
        Math.abs(box(cards[0]).height - box(cards[0]).width * 1.25) < 1,
        lastWord.getClientRects().length,
      ];
    });
    assert.deepEqual(result, [columns, true, 1], String(width));
  }
});

test("wrapped arrows follow the final word on centered column links, Shop now and both View all actions", async (t) => {
  const page = await open(t);
  for (const dir of ["ltr", "rtl"])
    for (const style of ["link", "primary", "secondary"]) {
      const label = dir === "ltr" ? "Read more about delivery" : "קראו עוד על המשלוח";
      const html = ["icon-columns", list, featured]
        .map((name) => {
          const s = model(name);
          Object.assign(s.settings, {
            title: "",
            swipe_on_mobile: false,
            card_text_alignment: "center",
            column_alignment: "center",
            view_all_alignment: "center",
            view_all_style: style,
            show_link_arrow: true,
            show_shop_now_arrow: true,
            show_view_all_arrow: true,
            shop_now_text: label,
            view_all_text: [label, label, label].join(" "),
          });
          if (name === "icon-columns") s.blocks[0].settings.link_label = label;
          return markup(name, s);
        })
        .join("");
      for (const width of [390, 800]) {
        await screen(page, width, html);
        const results = await page.evaluate((dir) => {
          document.documentElement.dir = dir;
          const rows = [
            document.querySelector(".valor-icon-column__link"),
            document.querySelector(".valor-collection-list-card__cta"),
            ...[...document.querySelectorAll(".valor-collection-heading__action")].filter(
              (e) => e.getClientRects().length,
            ),
          ];
          return rows.map((link) => {
            const arrow = link.querySelector("[aria-hidden=true]");
            const range = document.createRange();
            range.selectNodeContents(link.querySelector(".valor-action-label__text").firstChild);
            const lines = [...range.getClientRects()].map((r) => ({ left: r.left, right: r.right, y: r.top }));
            range.selectNodeContents(arrow);
            const a = range.getBoundingClientRect(),
              last = lines.at(-1),
              box = link.getBoundingClientRect();
            const gap = dir === "ltr" ? a.left - last.right : last.left - a.right;
            last.left = Math.min(a.left, last.left);
            last.right = Math.max(a.right, last.right);
            return {
              link: link.className,
              lines: lines.length,
              gap,
              expected: parseFloat(getComputedStyle(link).fontSize) * 0.25,
              dy: a.top - last.y,
              centers: lines.map((l) => (l.left + l.right - box.left - box.right) / 2),
            };
          });
        }, dir);
        assert.equal(results.length, 4);
        for (const r of results) {
          const msg = JSON.stringify({ dir, width, style, r });
          assert.ok(Math.abs(r.dy) < 1 && Math.abs(r.gap - r.expected) < 1, msg);
          assert.ok(
            r.centers.every((c) => Math.abs(c) < 1),
            msg,
          );
          if (dir === "ltr" && width === 390) assert.ok(r.lines > 1, msg);
        }
      }
    }
});

test("wrapped labels keep a proportional arrow gap, underline and centered action", async (t) => {
  const page = await open(t);
  const s = model(list);
  Object.assign(s.settings, {
    title: "",
    view_all_style: "link",
    view_all_alignment: "center",
    show_view_all_arrow: true,
    view_all_text: "Discover all our winter collections",
  });
  for (const width of [390, 800])
    for (const px of [8, 40, 108]) {
      s.settings.view_all_px = s.settings.view_all_px_mobile = px;
      await screen(page, width, markup(list, s));
      const result = await page.locator(action + ":visible").evaluate((e) => {
        const rect = (x) => x.getBoundingClientRect();
        const a = rect(e),
          b = rect(e.parentElement),
          arrow = e.querySelector("[aria-hidden=true]");
        const css = getComputedStyle(e.querySelector(".valor-action-label__text"));
        const range = document.createRange();
        range.selectNodeContents(arrow);
        const y = range.getBoundingClientRect().y;
        range.selectNodeContents(e.querySelector(".valor-action-label__text").firstChild);
        const last = [...range.getClientRects()].at(-1);
        return {
          offset: (a.left + a.right - b.left - b.right) / 2,
          gap: rect(arrow).left - last.right,
          center: y - last.top,
          outerDecoration: getComputedStyle(e).textDecorationLine,
          labelDecoration: css.textDecorationLine,
          thickness: parseFloat(css.textDecorationThickness),
          offsetY: parseFloat(css.textUnderlineOffset),
          height: b.height,
        };
      });
      const msg = JSON.stringify({ width, px, result });
      assert.ok(
        Math.abs(result.offset) < 1 && Math.abs(result.center) < 1 && Math.abs(result.gap - px * 0.25) < 1,
        msg,
      );
      assert.ok(Math.abs(result.thickness - px * 0.1) < 0.1 && Math.abs(result.offsetY - px * 0.25) < 0.1, msg);
      assert.equal(result.outerDecoration, "none");
      assert.equal(result.labelDecoration, "underline");
      if (px === 8) assert.ok(result.height < 26, msg);
      if (px === 108) assert.ok(result.height > px * 2, msg);
    }
});

test("8, 40 and 108 px fit with unbroken words, five columns, landscape and swipe", async (t) => {
  const page = await open(t);
  const s = model(list);
  s.blocks = collectionBlocks(5);
  const word = "WWWWinterAccessoriesW";
  s.blocks[0].settings.collection.title = word;
  Object.assign(s.settings, {
    image_ratio: "landscape",
    title: word,
    shop_now_text: word,
    view_all_text: word,
    columns_desktop: 5,
    columns_mobile: "2",
    show_shop_now_arrow: true,
    show_view_all_arrow: true,
    mobile_card_width: 50,
  });
  for (const width of [300, 320, 390, 750, 990, 1440])
    for (const px of [8, 40, 108])
      for (const swipe of width < 750 ? [true, false] : [false]) {
        s.settings.swipe_on_mobile = swipe;
        for (const role of ["heading", "card_title", "view_all", "shop_now"])
          s.settings[role + "_px"] = s.settings[role + "_px_mobile"] = px;
        await screen(page, width, markup(list, s));
        const result = await page.evaluate(
          ({ title, card, action }) => {
            const bad = [];
            if (
              document.querySelectorAll(card).length !== 5 ||
              !document.querySelector(title) ||
              !document.querySelector(action)
            )
              bad.push("missing targets");
            if (document.documentElement.scrollWidth > innerWidth) bad.push("page");
            for (const arrow of document.querySelectorAll(".valor-action-label__arrow")) {
              if (!arrow.getClientRects().length) continue;
              const range = document.createRange();
              range.selectNodeContents(arrow.previousElementSibling.firstChild);
              const last = [...range.getClientRects()].at(-1);
              range.selectNodeContents(arrow);
              const tip = range.getBoundingClientRect();
              if (Math.abs(tip.y - last.y) > 1) bad.push(["orphan", arrow.parentElement.parentElement.className]);
            }
            for (const e of document.querySelectorAll(
              [
                card,
                card + "__info",
                card + "__title",
                card + "__cta",
                title,
                action,
                action + " > span",
                card + "__cta > span",
              ].join(","),
            )) {
              if (!e.getClientRects().length) continue;
              if (e.scrollWidth > e.clientWidth + 1 || e.scrollHeight > e.clientHeight + 1)
                bad.push([e.className, e.scrollWidth, e.clientWidth, e.scrollHeight, e.clientHeight]);
              if (
                e.matches(card + "__info") &&
                e.getBoundingClientRect().top < e.parentElement.getBoundingClientRect().top - 1
              )
                bad.push("clipped");
            }
            return bad;
          },
          { title, card, action },
        );
        assert.deepEqual(result, [], JSON.stringify({ width, px, swipe, result }));
      }
});

test("separate instances, missing settings and browser text preferences leave product roles alone", async (t) => {
  const page = await open(t);
  const first = model(featured),
    second = model(featured);
  second.id = "second";
  const s = model(list);
  for (const cfg of [second, s])
    for (const key of Object.keys(cfg.settings)) if (key.includes("_px")) delete cfg.settings[key];
  const extra = { settings: { ...settings, show_color_swatches: true } };
  first.settings.show_vendor = second.settings.show_vendor = true;
  for (const width of [390, 800]) {
    first.settings.heading_px = first.settings.heading_px_mobile = 40;
    first.settings.view_all_px = first.settings.view_all_px_mobile = 8;
    await screen(
      page,
      width,
      markup(featured, first, extra) + markup(featured, second, extra) + markup(list, s),
      "html{font-size:20px}",
    );
    const sizes = (selector) =>
      page
        .locator(selector + ":visible")
        .evaluateAll((nodes) => nodes.map((e) => parseFloat(getComputedStyle(e).fontSize)));
    const expected = width < 750 ? 31.25 : 40;
    assert.deepEqual(await sizes(title), [50, expected, expected]);
    assert.deepEqual(await sizes(action), [10, 18.75, 18.75]);
    assert.deepEqual(await sizes(card + "__title"), Array(3).fill(width < 750 ? 22.5 : 30));
    assert.deepEqual(await sizes(card + "__cta"), Array(3).fill(17.5));
    assert.equal(await page.locator(".valor-card__swatch").count(), 48);
    for (const role of ["title-link", "price-current", "vendor", "swatch"]) {
      const values = await sizes(".valor-card__" + role);
      assert.ok(values.length >= 16, role);
      assert.deepEqual(values.slice(0, values.length / 2), values.slice(values.length / 2), role);
    }
  }
});
