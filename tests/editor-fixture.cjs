const assert = require("node:assert/strict");
const { read } = require("./footer-fixture.cjs");
const { markup } = require("./section-render.cjs");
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

function editorMarkup(section) {
  const blocks = section.blocks.map((block) => ({ ...block, shopify_attributes: blockAttribute(section.id, block) }));
  return markup(section.id, { ...section, blocks }, { request: { design_mode: true } });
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

module.exports = { assets, blockAttribute, editorMarkup, event, trackEditor, watchStorage };
