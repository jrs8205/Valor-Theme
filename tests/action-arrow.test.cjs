const { test } = require("node:test");
const assert = require("node:assert/strict");
const { groups, schemaLabel, model, markup, screen, sectionPages, settings, render } = require("./section-render.cjs");

const open = sectionPages(4000);
const regular = "M4 12h16M13 5l7 7-7 7";
const drawings = {
  Regular: [[regular, 2]],
  Bold: [[regular, 3.2]],
  Long: [["M3 12h33M29 5l7 7-7 7", 2]],
  Chevron: [["M9 4.5l7.5 7.5L9 19.5", 2.6]],
  Solid: [
    ["M3 12h11", 2.4],
    ["M13 6l8 6-8 6z", 1.5],
  ],
  Circle: [["M7.5 12h9M12.8 8.2l3.8 3.8-3.8 3.8", 1.8]],
};

test("Buttons offers the six arrow styles in order with Regular as the default", () => {
  const options = groups.find((g) => schemaLabel(g.name) === "Buttons").settings;
  const field = options.find((s) => s.id === "arrow_style");
  assert.ok(field);
  assert.equal(groups.flatMap((g) => g.settings || []).filter((s) => s.id === field.id).length, 1);
  assert.equal(schemaLabel(field.label), "Arrow style");
  assert.equal(field.type, "select");
  assert.equal(field.default, "regular");
  assert.deepEqual(
    field.options.map((o) => [schemaLabel(o.label), o.value]),
    Object.keys(drawings).map((name) => [name, name.toLowerCase()]),
  );
  const at = options.indexOf(field);
  assert.equal(options[at - 2].id, "button_corner_radius");
  assert.equal(schemaLabel(options[at - 1].content), "Buttons and links");
  assert.equal(schemaLabel(options[at + 1].content), "Back to top");
});

test("each drawing uses the specified paths, stroke and fill and inherits the label color", async (t) => {
  const page = await open(t);
  for (const [name, paths] of Object.entries(drawings)) {
    const html = render("snippets/action-arrow.liquid", { settings: { arrow_style: name.toLowerCase() } });
    await screen(page, 390, '<a href="#" style="color:#123456">Next' + html + "</a>");
    const link = page.getByRole("link", { name: "Next", exact: true });
    const arrow = link.locator('svg.valor-action-arrow[aria-hidden="true"][focusable="false"]');
    assert.equal(await arrow.count(), 1, name);
    assert.equal(await arrow.getAttribute("viewBox"), name === "Long" ? "0 0 38 24" : "0 0 24 24");
    const result = await arrow.evaluate((e) =>
      [...e.children].map((p) => {
        const css = getComputedStyle(p);
        const shape = p.localName === "circle" ? ["cx", "cy", "r"].map((k) => +p.getAttribute(k)) : p.getAttribute("d");
        return [shape, parseFloat(css.strokeWidth), css.stroke, css.fill, css.strokeLinecap, css.strokeLinejoin];
      }),
    );
    const color = "rgb(18, 52, 86)";
    const expected = paths.map(([d, w], i) => [d, w, color, i === 1 ? color : "none", "round", "round"]);
    if (name === "Circle") expected.unshift([[12, 12, 10.5], 1.8, color, "none", "round", "round"]);
    assert.deepEqual(result, expected, name);
  }
  for (const saved of [{}, { arrow_style: "unknown" }])
    assert.ok(render("snippets/action-arrow.liquid", { settings: saved }).includes(regular));
});

test("all arrow styles follow the last line in both directions and different fonts", async (t) => {
  const page = await open(t);
  const section = model("featured-collection");
  const label = "Discover winter collections";
  Object.assign(section.settings, { show_view_all_arrow: true, view_all_text: label, view_all_style: "link" });
  const html = Object.keys(drawings).map((name) =>
    markup("featured-collection", { ...section, id: name }, {
      settings: { ...settings, arrow_style: name.toLowerCase() },
    }),
  );
  await screen(page, 1440, html.join(""));
  assert.equal(await page.getByRole("link", { name: label, exact: true }).count(), 6);
  const errors = await page.evaluate(() => {
    const issues = [];
    const links = [...document.querySelectorAll(".valor-collection-heading__action")].filter((e) => e.clientWidth);
    for (const dir of ["ltr", "rtl"]) {
      document.documentElement.dir = dir;
      for (const font of ["Arial", "Georgia"]) {
        for (const px of [8, 16, 28, 40, 50, 60, 108]) {
          for (const a of links) {
            a.style.fontFamily = font;
            a.style.fontSize = px + "px";
            a.style.width = "4.75em";
            a.querySelector(".valor-action-label__text").textContent =
              dir === "rtl" ? "اكتشف مجموعة الشتاء" : "Discover winter collections";
          }
          for (const a of links) {
            const arrow = a.querySelector("svg.valor-action-arrow");
            const owner = a.closest(".shopify-section").id;
            const text = a.querySelector(".valor-action-label__text");
            const range = document.createRange();
            range.selectNodeContents(text.firstChild);
            const last = [...range.getClientRects()].at(-1);
            const box = arrow.getBoundingClientRect();
            const gap = dir === "rtl" ? last.left - box.right : box.left - last.right;
            const dy = (last.top + last.bottom - box.top - box.bottom) / 2;
            const width = owner.endsWith("Long") ? Math.max(px, Math.min(80, (38 * px) / 24)) : px;
            if (
              Math.abs(box.height - px) > 0.1 ||
              Math.abs(box.width - width) > 0.1 ||
              Math.abs(gap - px / 4) > 1 ||
              Math.abs(dy) > 1 + px * 0.08 ||
              a.scrollWidth > a.clientWidth + 1 ||
              (getComputedStyle(arrow).transform !== "none") !== (dir === "rtl")
            )
              issues.push({ owner, font, dir, px, gap, dy, width: box.width, height: box.height });
          }
        }
      }
    }
    return issues;
  });
  assert.deepEqual(errors.slice(0, 5), []);
});

test("Long keeps short labels together and fits narrow cards and columns at larger sizes", async (t) => {
  const page = await open(t);
  const extra = { settings: { ...settings, arrow_style: "long" } };
  const section = model("collection-list");
  const icons = model("icon-columns");
  Object.assign(icons.settings, { show_link_arrow: true, columns_desktop: 6, columns_mobile: "2" });
  Object.assign(section.settings, {
    show_shop_now_arrow: true,
    show_view_all_arrow: true,
    view_all_style: "link",
    columns_mobile: "2",
    columns_desktop: 5,
  });
  for (const width of [300, 320, 390, 750, 1440]) {
    for (const px of [16, 40, 60, 108]) {
      section.settings.view_all_text = px === 16 ? "View all" : "View all W";
      section.settings.shop_now_text = px === 16 ? "Shop" : "Shop W";
      icons.settings.link_px = icons.settings.link_px_mobile = px;
      for (const b of icons.blocks) b.settings.link_label = section.settings.shop_now_text;
      for (const role of ["shop_now", "view_all"])
        section.settings[role + "_px"] = section.settings[role + "_px_mobile"] = px;
      await screen(page, width, markup("collection-list", section, extra) + markup("icon-columns", icons, extra));
      const failures = await page.evaluate((size) => {
        const bad = [];
        for (const label of document.querySelectorAll(".valor-action-label--arrow")) {
          if (!label.clientWidth) continue;
          const text = document.createRange();
          text.selectNodeContents(label.firstElementChild.firstChild);
          const lines = [...text.getClientRects()];
          const last = lines.at(-1);
          const icon = label.querySelector("svg").getBoundingClientRect();
          if (
            (size === 16 && (lines.length > 1 || Math.abs(icon.width - (38 * size) / 24) > 0.1)) ||
            Math.abs(icon.left - last.right - size / 4) > 1 ||
            label.scrollWidth > label.clientWidth + 1 ||
            document.documentElement.scrollWidth > innerWidth
          )
            bad.push([label.parentElement.className, lines.length, icon.width, label.clientWidth, label.scrollWidth]);
        }
        return bad;
      }, px);
      assert.deepEqual(failures, [], JSON.stringify({ width, px, failures }));
    }
  }
});

test("the blog and empty cart share the drawing on both screens", async (t) => {
  const page = await open(t);
  const article = { title: "Winter", url: "/winter" };
  const blog = render("sections/blog.liquid", {
    section: { settings: {} },
    blog: { title: "Journal", articles: [article], articles_count: 1 },
  });
  const cart = render("sections/main-cart.liquid", {
    section: {
      settings: {
        heading: "",
        show_empty_recommendations: true,
        empty_recommendations_collection: "winter",
        empty_recommendations_show_view_all: true,
        empty_recommendations_show_view_all_arrow: true,
      },
    },
    cart: { item_count: 0, items: [], cart_level_discount_applications: [], discount_codes: [] },
    collections: { winter: { url: "/coats", products: [{ title: "Coat", url: "/coat", price: 2500 }] } },
  });
  for (const width of [390, 1440]) {
    await screen(page, width, blog + cart);
    const more = page.getByRole("link", { name: "Read more", exact: true });
    const all = page.getByRole("link", { name: "View all", exact: true });
    assert.equal(await more.locator("svg.valor-action-arrow").count(), 1);
    assert.equal(await more.getAttribute("href"), "/winter");
    assert.equal(await all.count(), 1);
    assert.equal(await all.locator("svg.valor-action-arrow").count(), 1);
    assert.equal(await all.getAttribute("href"), "/coats");
  }
});

test("both description placements keep the same translated link, drawing and visibility", async (t) => {
  const page = await open(t);
  for (const display_style of ["text", "collapsible"]) {
    for (const [show_view_more_link, show_view_more_arrow] of [[true, false], [true, true], [false, true]]) {
      const html = render("snippets/product-description.liquid", {
        product: { description: "Warm wool", url: "/coat" },
        block: { settings: { display_style, show_view_more_link, show_view_more_arrow } },
      });
      await screen(page, 390, html);
      const link = page.getByRole("link", { name: "View full details", exact: true });
      assert.equal(await link.count(), Number(show_view_more_link));
      assert.equal(await link.locator("svg.valor-action-arrow").count(), Number(show_view_more_link && show_view_more_arrow));
      assert.equal(await page.locator("a[href='/coat']").count(), Number(show_view_more_link));
    }
  }
});
