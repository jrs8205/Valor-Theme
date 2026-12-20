const { test } = require("node:test");
const assert = require("node:assert/strict");
const { english } = require("./schema-english.cjs");
const fs = require("node:fs");
const path = require("node:path");

// The "Help and feedback" group is the first group in Theme settings. It shows
// the installed version and links to the feedback board with that version
// filled in, so a merchant's report says which release they run. The version
// is written into the text by hand, so this test makes sure a version bump
// updates it together with theme_version.
const schemaPath = path.resolve(__dirname, "..", "config", "settings_schema.json");
const schema = english(JSON.parse(fs.readFileSync(schemaPath, "utf8")));
const info = schema[0];
const version = info.theme_version;
const group = schema[1];

function linksIn(settings) {
  return settings.flatMap(({ content, info }) =>
    [content, info].flatMap((text) => [...(text || "").matchAll(/\]\(([^)]+)\)/g)].map((match) => match[1])));
}

test("help destinations include heading content, heading help and paragraph links", () => {
  assert.deepEqual(linksIn([
    { type: "header", content: "[First](one)", info: "[Second](two) and [Third](three)" },
    { type: "paragraph", content: "[Fourth](four)" },
  ]), ["one", "two", "three", "four"]);
});

test("theme info points to the documentation and the feedback board", () => {
  assert.equal(info.name, "theme_info");
  assert.equal(info.theme_documentation_url, "https://valortheme.com/docs");
  assert.equal(info.theme_support_url, "https://valortheme.com/feedback");
});

test("Help and feedback is the first settings group and names the installed version", () => {
  assert.equal(group.name, "Help and feedback");
  const contents = group.settings.map((s) => s.content);
  assert.ok(
    contents.includes(`Valor ${version}`),
    `expected a "Valor ${version}" header, got ${JSON.stringify(contents)}`,
  );
});

test("the feedback board link fills in the installed version", () => {
  const board = linksIn(group.settings).filter((link) => new URL(link).pathname === "/feedback/new");
  assert.ok(board.length > 0);
  for (const link of board) assert.equal(link, `https://valortheme.com/feedback/new?v=${version}`);
});

test("every help link goes straight to a valortheme.com page without a redirect", () => {
  const links = linksIn(group.settings);
  assert.ok(links.length >= 4, `expected at least 4 links, got ${links.length}`);
  for (const link of links) {
    const url = new URL(link);
    assert.equal(url.protocol, "https:", link);
    assert.equal(url.hostname, "valortheme.com", link);
    assert.ok(!url.pathname.endsWith(".html"), `${link} redirects to the clean URL`);
  }
});

test("the group holds only headers and paragraphs, so it stores nothing in settings_data", () => {
  for (const setting of group.settings) {
    assert.ok(["header", "paragraph"].includes(setting.type), JSON.stringify(setting));
    assert.equal(setting.id, undefined, JSON.stringify(setting));
  }
});
