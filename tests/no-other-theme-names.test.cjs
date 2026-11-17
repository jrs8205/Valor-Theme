const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

// Valor's code, comments, setting texts and tests describe what Valor does in
// its own terms: they do not name other storefront themes or stores. The
// names are assembled here from halves, so this file does not contain them
// either and can check itself.
const root = path.resolve(__dirname, "..");
const NAMES = [
  ["Da", "wn"],
  ["Hori", "zon"],
  ["Skel", "eton"],
  ["Deb", "ut"],
  ["Brook", "lyn"],
  ["Impu", "lse"],
  ["Prest", "ige"],
  ["Tur", "bo"],
  ["Symm", "etry"],
  ["Ware", "house"],
  ["Stu", "dio"],
  ["Cra", "ve"],
  ["Color", "block"],
  ["Refr", "esh"],
  ["Sav", "or"],
  ["Loun", "ge"],
].map((halves) => halves.join(""));

// One of the names is also an ordinary word, which stays allowed in its plain
// meaning: the text of the pickup dialog's reload button.
const ALLOWED = [/"refresh": "Refresh pickup availability"/];

const FOLDERS = ["assets", "blocks", "config", "layout", "locales", "sections", "snippets", "templates", "tests"];
const TOP_LEVEL = ["README.md", "CONTRIBUTING.md", "SECURITY.md"];
const TEXT = /\.(liquid|js|cjs|css|json|md|svg)$/;

function files() {
  const found = [];
  for (const folder of FOLDERS) {
    const dir = path.join(root, folder);
    if (!fs.existsSync(dir)) continue;
    for (const entry of fs.readdirSync(dir, { recursive: true })) {
      const file = path.join(dir, String(entry));
      if (fs.statSync(file).isFile() && TEXT.test(file)) found.push(file);
    }
  }
  for (const name of TOP_LEVEL) {
    const file = path.join(root, name);
    if (fs.existsSync(file)) found.push(file);
  }
  return found;
}

test("the scan reads the theme", () => {
  assert.ok(files().length > 150, `${files().length} files`);
});

test("no file names another theme or store", () => {
  const pattern = new RegExp(`\\b(${NAMES.join("|")})\\b`);
  const hits = [];
  for (const file of files()) {
    fs.readFileSync(file, "utf8")
      .split("\n")
      .forEach((line, index) => {
        if (!pattern.test(line) || ALLOWED.some((allowed) => allowed.test(line))) return;
        hits.push(`${path.relative(root, file).replace(/\\/g, "/")}:${index + 1} ${line.trim().slice(0, 120)}`);
      });
  }
  assert.deepEqual(hits, []);
});
