const assert = require("node:assert/strict");
const { read } = require("./footer-fixture.cjs");
const { markup, css, render, settings } = require("./section-render.cjs");
const { Liquid } = require("liquidjs");
const path = require("node:path");

function assets(layout, design) {
  const include = read("layout/" + layout + ".liquid").match(/{%-?\s*render 'theme-editor'.*?%}/)?.[0] || "";
  const globals = { request: { design_mode: design } };
  const liquid = new Liquid({ root: path.resolve(__dirname, "../snippets"), extname: ".liquid", globals });
  liquid.registerFilter("stylesheet_tag", (name) => `<link rel="stylesheet" href="${name}">`);
  return liquid.parseAndRenderSync(include);
}

async function event(target, kind, sectionId, blockId, load = false) {
  const detail = { sectionId };
  if (blockId) detail.blockId = blockId;
  if (kind === "select") detail.load = load;
  await target.evaluate((node, { type, detail }) => {
    node.dispatchEvent(new CustomEvent(type, { bubbles: true, detail }));
  }, { type: "shopify:" + (blockId ? "block:" : "section:") + kind, detail });
}

function blockAttribute(section, { id, type }) {
  const data = { id: section + "__" + id, domId: id, type };
  return `data-shopify-editor-block='${JSON.stringify(data)}'`;
}

function editorMarkup(section, name = section.id) {
  const blocks = section.blocks.map((block) => ({ ...block, shopify_attributes: blockAttribute(section.id, block) }));
  return markup(name, { ...section, blocks }, { request: { design_mode: true } });
}

// Trace the getters themselves, including direct property reads and writes in each frame.
async function watchStorage(t, page) {
  const calls = [];
  await page.exposeFunction("recordStorageAccess", (name) => calls.push(name));
  t.after(() => assert.deepEqual(calls, []));
  function observe() {
    for (const name of ["sessionStorage", "localStorage"]) {
      const { get } = Object.getOwnPropertyDescriptor(window, name);
      Object.defineProperty(window, name, { get() {
        window.recordStorageAccess(name);
        return get.call(this);
      } });
    }
  }
  await page.addInitScript(observe);
  await page.evaluate(observe);
}

async function trackEditor(t, page, section) {
  await watchStorage(t, page);
  const { id } = section;
  const root = page.locator("#shopify-section-" + id);
  await page.addScriptTag({ content: assets("theme", true).match(/<script>([\s\S]*?)<\/script>/)[1] });
  await page.addScriptTag({ content: read("assets/theme-editor.js") });
  const select = async (index, kind = "select", load = false) => {
    if (kind === "select") await event(root, kind, id, null, load);
    if (index !== undefined) await event(select.block(index), kind, id, section.blocks[index].id, load);
  };
  select.block = (index) => root.locator("[" + blockAttribute(id, section.blocks[index]) + "]");
  select.replace = async (index) => {
    await event(root, "unload", id);
    await root.evaluate((el, html) => { el.outerHTML = html; }, editorMarkup(section));
    await event(root, "load", id);
    await select(index, "select", true);
  };
  return select;
}

function inline(name) {
  return [...read("sections/" + name + ".liquid").matchAll(/<script>([\s\S]*?)<\/script>/g)].map((m) => m[0]).join("");
}

async function preview(t, page) {
  await page.route("https://admin.example.test/**", (r) => r.fulfill({ contentType: "text/html", body: '<input id="host">' }));
  await page.goto("https://admin.example.test/");
  await watchStorage(t, page);
  const documents = [];
  await page.route("https://preview.example.test/**", (route) => {
    const url = new URL(route.request().url());
    const name = url.pathname.split("/").pop();
    if (name.endsWith(".js") || name.endsWith(".css"))
      return route.fulfill({ contentType: name.endsWith(".js") ? "text/javascript" : "text/css", body: read("assets/" + name) });
    if (route.request().resourceType() === "document")
      return route.fulfill({ contentType: "text/html", body: documents[Number(url.searchParams.get("doc"))] });
    return route.abort();
  });
  return async ({ design = true, width = 990, scripts = [], style = "", head = "", body }) => {
    const number = documents.length;
    documents.push(`<!doctype html><html lang="en"><head>
      ${render("snippets/css-variables.liquid", { settings })}
      <script>
        window.Shopify = { designMode: ${design} };
        window.trace = { listeners: [], focus: [], views: 0, overlays: 0, requests: [], motion: [] };
        const listen = EventTarget.prototype.addEventListener;
        EventTarget.prototype.addEventListener = function(type, ...rest) {
          if (/^shopify:(section|block):/.test(type)) trace.listeners.push(type);
          return listen.call(this, type, ...rest);
        };
        for (const [type, name] of [[HTMLElement, "focus"], [HTMLDialogElement, "show"], [HTMLDialogElement, "showModal"]]) {
          const method = type.prototype[name];
          type.prototype[name] = function(...args) {
            trace.focus.push(name);
            return method.apply(this, args);
          };
        }
        window.fetch = async (url, init) => {
          if (!init?.body && url.endsWith("cart.js")) return Response.json({ discount_codes: [] });
          trace.requests.push(url);
          throw Error("unexpected request");
        };
        document.addEventListener("valor:overlay:open", () => trace.overlays++);
        for (const type of ["transitionrun", "animationstart"]) document.addEventListener(type, (e) => {
          if (e.target.closest("valor-cart-drawer,details,.valor-footer__block,.valor-announcement-bar__item,.valor-header__menu-chevron")) trace.motion.push(e.target.className);
        });
        customElements.define("valor-view-event", class extends HTMLElement { dispatchViewEvent() { trace.views++; } });
      </script>
      ${head}${assets("theme", design)}
      <style>${css}\n${style}</style>
      ${scripts.map((name) => '<script defer src="/' + name + '.js"></script>').join("")}
    </head><body><input id="witness">
      ${body}<div style="height:1800px"></div>
    </body></html>`);
    const url = "https://preview.example.test/cart?doc=" + number;
    await page.evaluate(({ url, width }) => new Promise((resolve) => {
      const frame = document.createElement("iframe");
      frame.width = width;
      frame.height = 600;
      frame.style.border = "0";
      frame.onload = () => resolve();
      frame.src = url;
      document.body.append(frame);
    }), { url, width });
    return page.frame({ url });
  };
}

module.exports = { inline, preview, assets, blockAttribute, editorMarkup, event, trackEditor, watchStorage };
