const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { read, schemaOf, stylesheetOf } = require("./footer-fixture.cjs");
const { defaults, markup, render, settings, sectionPages, groups, schemaLabel } = require("./section-render.cjs");

const open = sectionPages(4000);
const widths = [390, 480, 481, 749, 750, 989, 990, 1280, 1440];
const contact = "contact-form";
const shipped = JSON.parse(read("templates/page.contact.json")).sections;
const logo = { src: "data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='400' height='100'/%3E",
  alt: "The store", width: 400, height: 100 };
const literal = 'Ana "O\'Brien" & <b> &amp; </textarea><i>text</i>';
const word = "W".repeat(36);
const shop = { name: "Valor Demo Store" };
const errors = (messages) => Object.assign(Object.keys(messages), {
  messages, translated_fields: { form: "form", email: "email", name: "name", phone: "phone", body: "comment" },
});
const wrong = "Password incorrect, please try again.";
const fields = (name) => schemaOf("sections/" + name + ".liquid").settings;
const style = (name) => stylesheetOf("sections/" + name + ".liquid");
const common = read("assets/critical.css") + stylesheetOf("snippets/action-label.liquid") + stylesheetOf("snippets/section-prose.liquid");
const routes = { root_url: "/en-fi", all_products_collection_url: "/en-fi/collections/all" };
function section(name, local = {}, context = {}, id = name) {
  return markup(name, { id, settings: { ...defaults(fields(name)), ...local }, blocks: [] }, {
    form: {}, shop, routes, article: { comments_count: 0 }, blog: { "comments_enabled?": true },
    page: { title: "Contact", content: "" }, page_title: "", settings: { ...settings, arrow_style: "long" }, ...context,
  });
}
async function draw(page, name, html, dir = "ltr") {
  const sources = read("sections/" + name + ".liquid");
  const shared = sources.includes("'contact-form.css'") ? read("assets/contact-form.css") : "";
  const styles = common + shared + style(name) + (name === "password" ? "" : read("assets/page-layout.css"));
  const doc = name === "password" ? render("layout/password.liquid", { content_for_layout: html }) :
    '<!doctype html><html><head>' + render("snippets/css-variables.liquid") + '</head><body><main>' + html + '</main></body></html>';
  await page.setContent(doc.replace("</head>", "<style>" + styles + "</style></head>").replace(/<html[^>]*>/, '<html dir="' + dir + '">'));
}
const resize = (page, width) => page.setViewportSize({ width, height: 900 });
const sizes = (page, selector) => page.locator(selector).evaluateAll((els) => els.map((e) => parseFloat(getComputedStyle(e).fontSize)));

test("default Contact, Password and article comment boxes at the two stacking boundaries", async (t) => {
  const page = await open(t);
  const snapshots = {}, problems = [];
  const long = "A little shop with a long name and a collection of everyday things ".repeat(2);
  const translations = { "password.enter_password": "To open this store please enter the password you received from the shop. ".repeat(3) };
  const message = "<p>A short break.</p><p>We will be back later.</p>";
  const cases = [
    ["shipped", contact, () => section("page", shipped.main.settings) + section(contact, shipped.form.settings)],
    ["added", contact, () => section(contact)],
    ["long", contact, () => section(contact, { heading: long })],
    ["plain", "password", () => section("password")],
    ["logo", "password", () => section("password", { logo })],
    ["long", "password", () => section("password", {}, { shop: { name: long, password_message: message }, translations })],
    ["error", "password", () => section("password", { logo }, { shop: { ...shop, password_message: message },
      form: { errors: errors({ form: wrong }) }, translations })],
    ["plain", "article", () => section("article")],
    ["moderated", "article", () => section("article", {}, { blog: { "comments_enabled?": true, "moderated?": true },
      form: { "posted_successfully?": true } })],
  ];
  for (const [label, name, build] of cases) {
    await draw(page, name, build());
    for (const width of widths) {
      await resize(page, width);
      const key = [name, label, width].join("-");
      const boxes = await page.evaluate(() => {
        const nodes = document.querySelectorAll(".shopify-section, .valor-contact-form__inner, .valor-password__inner, header, header a, img, h1, h2, h3, form, label, input:not([type=hidden]), textarea, button, p, footer, footer a");
        return [...nodes].map((e) => {
          const s = getComputedStyle(e), { x, y, width, height } = e.getBoundingClientRect();
          return [e.localName, x, y, width, height, s.fontSize, s.lineHeight, s.textAlign, s.color, s.fontWeight, s.fontFamily];
        });
      });
      snapshots[key] = boxes;
      const title = boxes.find(([tag]) => tag === (name === contact ? "h2" : "h1"));
      if (title && label !== "shipped" && parseFloat(title[5]) !== (width < 750 ? 33 : 44)) problems.push(key);
      const controls = boxes.filter(([tag]) => ["input", "textarea", "button"].includes(tag));
      const [first, second] = controls;
      if ((first[2] === second[2]) !== (name === contact ? width >= 750 : name === "password" && width > 480))
        problems.push(key + " row");
      if (controls.some(([tag, , , , , size]) => size !== (tag === "button" ? "15px" : "16px"))) problems.push(key + " control");
    }
  }
  if (process.env.VALOR_FORM_SNAPSHOT) {
    const file = "forms-" + process.env.VALOR_BROWSER + "-" + path.basename(process.env.VALOR_FORM_SNAPSHOT) + ".json";
    fs.writeFileSync(path.join(require("node:os").tmpdir(), file), JSON.stringify(snapshots));
  }
  assert.deepEqual(problems, []);
});

test("a blank document title never starts with a separator, including on tagged or paginated views", async (t) => {
  const page = await open(t);
  for (const [title, tags, current, expected] of [["", null, 1, shop.name], ["   ", null, 1, shop.name],
    ["Catalog", null, 1, "Catalog – " + shop.name], [shop.name, null, 1, shop.name], ["", ["A"], 2, null]]) {
    await page.setContent(render("snippets/meta-tags.liquid", { shop, page_title: title, current_tags: tags, current_page: current }));
    const actual = await page.title();
    if (expected) assert.equal(actual, expected);
    else assert.ok(actual.includes(shop.name) && actual.includes("A") && !actual.startsWith("–"), actual);
  }
});

test("the password layout has one main landmark around the login form", async (t) => {
  const page = await open(t);
  await draw(page, "password", section("password"));
  assert.equal(await page.getByRole("main").locator("form").count(), 1);
});

test("a password rejection reports just the server sentence", async (t) => {
  const page = await open(t);
  await draw(page, "password", section("password", {}, { form: { password: "discard", errors: errors({ form: wrong }) } }));
  assert.equal((await page.getByRole("alert").innerText()).trim(), wrong);
});

test("a rejected password leads to the empty, described field", async (t) => {
  const page = await open(t);
  await draw(page, "password", section("password", {}, { form: { password: "discard", errors: errors({ form: wrong }) } }));
  const input = page.locator("input[name=password]");
  assert.equal(await input.count(), 1);
  assert.deepEqual(await input.evaluate((e) => [e.type, e.value, e.autocomplete, e.getAttribute("aria-label"),
    e.placeholder, e.getAttribute("aria-invalid"), document.getElementById(e.getAttribute("aria-describedby"))?.innerText.trim()]),
    ["password", "", "current-password", "Password", "Password", "true", wrong]);
  await page.waitForFunction(() => document.activeElement?.type === "password");
  await draw(page, "password", section("password"));
  assert.equal(await input.getAttribute("aria-invalid"), null);
  assert.equal(await input.getAttribute("aria-describedby"), null);
  assert.equal(await page.locator("form").getAttribute("action"), "/en-fi/password");
});

test("Contact restores literal fields and targets only real controls on the failed instance", async (t) => {
  const page = await open(t);
  const translations = { "templates.contact.form.name": 'Nom & "surnom"', "templates.contact.form.phone": "Téléphone",
    "templates.contact.form.comment": "Votre message", "templates.contact.form.email": "Courriel" };
  const one = section(contact, shipped.form.settings, { customer: { name: "Alice", email: "a@example.org", phone: "123" } }, "one");
  const form = { name: literal, phone: "456", email: "", body: "\n" + literal, errors: errors({ email: "is required", form: "Try again." }) };
  const two = section(contact, { heading: "Write <em>today</em>" }, { form, translations }, "two");
  await draw(page, contact, one + two);
  const alert = page.getByRole("alert");
  assert.deepEqual(await alert.locator("a").evaluateAll((els) => els.map((e) => e.hash)), ["#ContactForm-two-email"]);
  assert.ok((await alert.innerText()).includes("Try again."));
  assert.equal(await page.locator("h2.visually-hidden").innerText(), "Contact form");
  assert.equal(await page.locator("h2 em").innerText(), "today");
  assert.deepEqual(await page.locator("#ContactForm-one input:not([type=hidden])").evaluateAll((els) => els.map((e) => e.value)),
    ["Alice", "a@example.org", "123"]);
  assert.deepEqual(await page.locator("#ContactForm-two").evaluate((e) => [...new FormData(e)].slice(2)),
    [['contact[Nom & "surnom"]', literal], ["contact[email]", ""], ["contact[Téléphone]", "456"], ["contact[Votre message]", "\n" + literal]]);
  assert.ok(await alert.evaluate((e) => document.activeElement === e));
  await alert.locator("a").click();
  const email = page.locator("#ContactForm-two-email");
  assert.ok(await email.evaluate((e) => document.activeElement === e && e.required && e.validity.valueMissing &&
    document.getElementById(e.getAttribute("aria-describedby")).textContent.includes("is required")));
  assert.equal(await page.locator("textarea").last().getAttribute("rows"), "8");
  const success = await open(t);
  await draw(success, contact, one + section(contact, {}, { form: { "posted_successfully?": true } }, "two"));
  await success.waitForFunction(() => document.activeElement?.getAttribute("role") === "status");
  assert.equal(await success.locator("#ContactForm-two [role=status]").count(), 1);
});

test("an invalid Contact field still shows keyboard focus", async (t) => {
  const page = await open(t);
  await draw(page, contact, section(contact, {}, { form: { errors: errors({ email: "is required" }) } }));
  const email = page.locator("input[type=email]");
  const ring = () => email.evaluate((e) => {
    const s = getComputedStyle(e);
    return [s.outlineWidth, s.borderColor, s.boxShadow];
  });
  const before = await ring();
  await email.focus();
  assert.notDeepEqual(await ring(), before);
});

test("the Contact feedback icon and text move with the form", async (t) => {
  const page = await open(t);
  for (const dir of ["ltr", "rtl"]) for (const state of [{ errors: errors({ email: "is required" }) }, { "posted_successfully?": true }]) {
    await draw(page, contact, section(contact, { form_alignment: "right" }, { form: state }), dir);
    const gaps = await page.locator("[role=alert],[role=status],small").evaluateAll((els) => els.map((e) => {
      const row = e.getBoundingClientRect(), text = e.lastElementChild.getBoundingClientRect();
      return document.dir === "rtl" ? text.left - row.left : row.right - text.right;
    }));
    assert.ok(gaps.every((gap) => gap <= 21), dir + " " + gaps);
  }
});

test("textarea and attribute values come back literally including the first newline", async (t) => {
  const page = await open(t);
  for (const name of [contact, "article"]) {
    const form = { name: literal, author: literal, body: "\n" + literal };
    await draw(page, name, section(name, {}, { form }));
    assert.equal(await page.locator("input[type=text]").inputValue(), literal);
    assert.equal(await page.locator("textarea").inputValue(), form.body);
  }
});

test("comment fields retain required labels and literal values and a returned list stays inside the alert", async (t) => {
  const page = await open(t);
  const form = { author: literal, email: "a@example.org", body: "\n" + literal, errors: errors({ body: "Check comment" }) };
  await draw(page, "article", section("article", {}, { form }));
  assert.equal(await page.locator("[role=alert] li").count(), 1);
  assert.deepEqual(await page.locator("form").evaluate((e) => [...new FormData(e)]),
    [["comment[author]", literal], ["comment[email]", form.email], ["comment[body]", "\n" + literal]]);
  assert.ok(await page.locator("input,textarea").evaluateAll((els) => els.length === 3 && els.every((e) => e.required && e.labels.length === 1)));
  assert.equal(await page.locator("textarea").getAttribute("rows"), "5");
  assert.ok(await page.locator("textarea").evaluate((e) => document.getElementById(e.getAttribute("aria-describedby"))?.role === "alert"));
});

test("each contact and password size reaches only its own text at either breakpoint and has a fallback", async (t) => {
  const page = await open(t);
  for (const [name, roles] of [[contact, { heading: ["h2", 44, 33], field: ["textarea", 16], button: ["button", 15] }],
    ["password", { shop_name: ["header a", 32, 25], heading: ["h1", 44, 33], text: [".rte", 16],
      field: ["input", 16], button: ["button", 15], footer: ["footer p", 14] }]]) {
    for (const role in roles) for (const mobile of [true, false]) for (const value of [null, 37]) {
      const key = role + "_px" + (mobile ? "_mobile" : "");
      await draw(page, name, section(name, { [key]: value }, { shop: { ...shop, password_message: "<p>Message</p>" } }));
      for (const width of [390, 1440]) {
        await resize(page, width);
        const sizes = await page.evaluate((selectors) => selectors.map((s) => parseFloat(getComputedStyle(document.querySelector(s)).fontSize)),
          Object.values(roles).map(([s]) => s));
        assert.deepEqual(sizes, Object.entries(roles).map(([id, [, desktop, phone = desktop]]) =>
          value && id === role && mobile === (width < 750) ? value : width < 750 ? phone : desktop), key + " " + width);
      }
    }
  }
});

test("the password message follows Page at every size and preserves author styles", async (t) => {
  const page = await open(t);
  const contents = [1, 2, 3, 4, 5, 6].map((n) => "<h" + n + ">News</h" + n + ">").join("") +
    '<p><strong style="font-size:17px">Today</strong></p>';
  const errors = [];
  for (const px of [16, 17, 20]) {
    await draw(page, "password", section("password", { text_px: px, text_px_mobile: px },
      { shop: { ...shop, password_message: contents } }));
    for (const width of [390, 749, 750, 990, 1280]) {
      await resize(page, width);
      const actual = await sizes(page, ".rte :is(h1,h2,h3,h4,h5,h6,strong)");
      const expected = width < 750 ? [28, 24, 20, 18, 16, 15] : [36, 30, 24, 18, 16, 15];
      if (actual.some((size, i) => Math.abs(size - (i === 6 ? 17 : expected[i] * px / 16)) > 0.001) || actual.length !== 7)
        errors.push({ px, width, actual });
    }
  }
  assert.deepEqual(errors, []);
});

test("feedback, labels and prompt follow the field, including a general failure and success", async (t) => {
  const page = await open(t);
  for (const px of [8, 40, 108]) {
    const local = { field_px_mobile: px };
    await resize(page, 390);
    await draw(page, contact, section(contact, local, { form: { errors: errors({ email: word, form: word }) } }));
    assert.deepEqual(await sizes(page, "[role=alert],label,small"), [15, 14, 14, 13, 14, 14].map((n) => px * n / 16));
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
    await draw(page, contact, section(contact, local, { form: { "posted_successfully?": true } }));
    assert.deepEqual(await sizes(page, "[role=status]"), [15 * px / 16]);
    await draw(page, "password", section("password", local, { form: { errors: errors({ form: word }) } }));
    assert.deepEqual(await sizes(page, ".valor-password__form-label,[role=alert]"), [14, 14].map((n) => px * n / 16));
  }
});

test("Send, Enter and the whole owner sentence preserve shop wording or show literal overrides once", async (t) => {
  const page = await open(t);
  const translations = { "templates.contact.form.send": 'Envoyer & <ici>', "password.enter": "Entrer & <ici>",
    "password.admin_link_html": '<a href="/admin">Connexion</a> du marchand', "password.owner_link_html": "{{ link }} maintenant" };
  for (const value of ["", "  ", 'Go &amp; "see" <b>all</b>']) {
    const own = !!value.trim(), label = 'Go & "see" <b>all</b>';
    await draw(page, contact, section(contact, { send_text: value }, { translations }));
    assert.equal((await page.locator("button").innerText()).trim(), own ? label : translations["templates.contact.form.send"]);
    await draw(page, "password", section("password", { enter_text: value, admin_link_text: value }, { translations }));
    assert.equal((await page.locator("button").innerText()).trim(), own ? label : translations["password.enter"]);
    assert.equal((await page.locator("footer").innerText()).trim(), own ? label + " maintenant" : "Connexion du marchand");
    assert.equal(await page.locator("footer a").getAttribute("href"), "/admin");
    assert.equal(await page.locator("button svg, footer b").count(), 0);
  }
  await draw(page, "password", section("password", { show_footer: false, show_message: false }, { shop: { ...shop, password_message: "Text" } }));
  assert.equal(await page.locator("footer,.rte,.valor-divider").count(), 0);
  assert.equal(await page.locator("form button").count(), 1);
});

test("alignment moves the logo, heading, message, prompts and footer separately in both directions", async (t) => {
  const page = await open(t);
  for (const dir of ["ltr", "rtl"]) for (const alignment of ["left", "center", "right"]) {
    const align = { left: "start", right: "end", center: "center" }[alignment];
    await draw(page, "password", section("password", { logo, brand_alignment: alignment, heading_alignment: "left",
      text_alignment: "right", form_alignment: alignment, footer_alignment: "left" }, { shop: { ...shop, password_message: "<p>Hello</p>" } }), dir);
    const actual = await page.evaluate(() => {
      const box = (s) => document.querySelector(s).getBoundingClientRect();
      return { ratio: (box("img").left - box("header").left) / (box("header").width - box("img").width),
        styles: ["h1", ".rte", ".valor-password__form-label", "input", "footer p"].map((s) => getComputedStyle(document.querySelector(s)).textAlign) };
    });
    assert.ok(Math.abs(actual.ratio - (alignment === "center" ? 0.5 : (dir === "ltr") === (alignment === "left") ? 0 : 1)) < 0.01);
    assert.deepEqual(actual.styles, ["start", "end", align, "start", "start"]);
    await draw(page, contact, section(contact, { form_alignment: alignment, heading_alignment: "right" }), dir);
    assert.deepEqual(await page.locator("h2,label,textarea").evaluateAll((els) => els.map((e) => getComputedStyle(e).textAlign)),
      ["end", align, align, align, align, "start"]);
  }
});

test("a wrapped Enter button follows the chosen form alignment, keeping the input at start", async (t) => {
  const page = await open(t);
  await resize(page, 481);
  for (const dir of ["ltr", "rtl"]) for (const alignment of ["left", "right"]) {
    await draw(page, "password", section("password", { field_px_mobile: 48, form_alignment: alignment }), dir);
    const data = await page.evaluate(() => {
      const field = document.querySelector("input[type=password]");
      const input = field.getBoundingClientRect(), button = document.querySelector("button").getBoundingClientRect();
      return [input.bottom < button.top, button.left - input.left, input.right - button.right, getComputedStyle(field).textAlign];
    });
    assert.ok(data[0] && data[3] === "start");
    assert.equal(data[(alignment === "left") === (dir === "ltr") ? 1 : 2], 0);
  }
});

test("extreme sizes keep all Contact and Password words and fields within the viewport", async (t) => {
  const page = await open(t);
  for (const px of [8, 40, 108]) for (const width of [320, 750]) for (const dir of ["ltr", "rtl"]) {
    await resize(page, width);
    const local = { heading: word, send_text: word, enter_text: word, admin_link_text: word, show_arrow: true };
    for (const key of ["shop_name", "heading", "field", "text", "button", "footer"])
      local[key + "_px"] = local[key + "_px_mobile"] = px;
    const context = { shop: { name: word, password_message: "<p>" + word + "</p>" },
      translations: { "password.enter_password": word, "password.opening_soon": word, "templates.contact.form.email": word },
      form: { errors: errors({ email: word, form: word }) } };
    for (const name of [contact, "password"]) {
      await draw(page, name, section(name, local, context), dir);
      const failures = await page.evaluate(() => {
        const failed = [];
        for (const e of document.querySelectorAll("header a,h1,h2,.rte,p,label,button,input:not([type=hidden]),textarea,small,[role=alert]")) {
          const { left, right } = e.getBoundingClientRect();
          if (left < -1 || right > document.documentElement.clientWidth + 1 ||
            (e.clientWidth && e.scrollWidth > e.clientWidth + 1)) failed.push([e.className, left, right, e.scrollWidth, e.clientWidth]);
        }
        return failed;
      });
      assert.deepEqual(failures, [], [name, dir, width, px, JSON.stringify(failures)].join(" "));
    }
  }
});

test("the password divider uses the section edges and leaves no line gap at zero", async (t) => {
  const page = await open(t);
  for (const width of [390, 1440]) for (const length of ["content", "page", "full"]) for (const px of [0, 1, 10]) {
    await resize(page, width);
    await draw(page, "password", section("password", { footer_line_width: px, footer_line_length: length, footer_line_color: "#123456" }));
    const rule = page.locator(".valor-divider");
    assert.equal(await rule.count(), 1);
    const data = await rule.evaluate((e, length) => {
      const s = getComputedStyle(e, "::before");
      const box = (selector) => document.querySelector(selector).getBoundingClientRect();
      const target = box({ content: ".valor-password__inner", page: ".valor-password", full: ".shopify-section" }[length]);
      return [e.offsetHeight, parseFloat(s.height), Math.round(parseFloat(s.width) - target.width), s.backgroundColor,
        box("footer p").top - box("form").bottom];
    }, length);
    assert.deepEqual(data, [px, px, 0, "rgb(18, 52, 86)", 72 + px]);
  }
});
test("a View all arrow keeps the desktop action at the end of the heading row", async (t) => {
  const page = await open(t);
  await resize(page, 1280);
  const source = "snippets/collection-heading.liquid";
  const options = { title: "Featured", show_view_all: true, view_all_text: "View all", show_view_all_arrow: true };
  for (const dir of ["ltr", "rtl"]) for (const style of ["primary", "secondary", "link"]) {
    const html = render(source, { options: { ...options, view_all_style: style }, url: "/all",
      original: "Featured products", key: "defaults.featured_products" });
    await draw(page, contact, "<style>" + stylesheetOf(source) + "</style>" + html, dir);
    const gap = await page.locator(".valor-button").evaluate((e) => {
      const row = e.parentElement.getBoundingClientRect(), link = e.getBoundingClientRect();
      return document.dir === "rtl" ? link.left - row.left : row.right - link.right;
    });
    assert.equal(gap, 0, style + " " + dir);
  }
});


test("one filled arrow rule fits Contact, Password, 404 and View all at 108 px", async (t) => {
  const page = await open(t);
  await resize(page, 320);
  const local = { show_arrow: true, button_px_mobile: 108, button_text: word, send_text: word, enter_text: word };
  for (const dir of ["ltr", "rtl"]) {
    const options = { show_view_all: true, show_view_all_arrow: true, view_all_px_mobile: 108, view_all_style: "primary", view_all_text: word };
    const html = section(contact, local) + section("password", local, { shop: { name: word, password_message: word },
      translations: { "password.enter_password": word } }) + section("404", local) +
      '<div style="width:241px;margin:auto">' + render("snippets/collection-heading.liquid", { options, url: "/all", mobile: true }) + "</div>";
    await draw(page, contact, "<style>" + style("password") + style("404") + stylesheetOf("snippets/collection-heading.liquid") + "</style>" + html, dir);
    const boxes = await page.locator(".valor-button:visible").evaluateAll((els) => els.map((e) => {
      const rect = e.getBoundingClientRect(), arrow = e.querySelector('svg[aria-hidden="true"]')?.getBoundingClientRect();
      return !!arrow && arrow.left >= rect.left && arrow.right <= rect.right && e.scrollWidth <= e.clientWidth + 1 &&
        rect.left >= 0 && rect.right <= document.documentElement.clientWidth + 1;
    }));
    assert.deepEqual(boxes, [true, true, true, true], dir);
  }
});

test("the shared rules and editor controls have one owner each", () => {
  const group = groups.find((g) => schemaLabel(g.name) === "Policy");
  const help = group.settings.find((s) => s.type === "paragraph");
  assert.ok(help?.content.startsWith("t:"));
  assert.equal(schemaLabel(help.content), "Styles the store's policy pages. Their text is edited in the store's settings under Policies.");
  for (const name of [contact, "password", "article"]) assert.match(read("sections/" + name + ".liquid"), /'contact-form.css'/);
  for (const name of ["404", "password", contact]) assert.doesNotMatch(style(name), /:has\([^)]*arrow/);
  assert.doesNotMatch(stylesheetOf("snippets/collection-heading.liquid"), /:has\(\.valor-icon-flip-rtl/);
  const critical = read("assets/critical.css");
  assert.match(critical, /--copy-marker:\s*inside/);
  for (const [name, keys] of [[contact, ["send_text"]], ["password", ["enter_text", "admin_link_text"]]]) {
    for (const key of keys) {
      const field = fields(name).find((s) => s.id === key);
      assert.equal(field.info, "t:labels.translated_text_info");
      assert.equal(field.default, undefined);
    }
    assert.equal(fields(name).find((s) => s.id === "show_arrow").default, false);
  }
});
