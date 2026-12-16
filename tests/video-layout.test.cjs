const { test, before, after } = require("node:test");
const assert = require("node:assert/strict");
const { engine, read } = require("./footer-fixture.cjs");
const { model, markup, schemas, screen, sampleImage } = require("./section-render.cjs");
const script = read("assets/video.js");
let browser;
before(async () => {
  browser = await engine.launch({ ignoreDefaultArgs: ["--hide-scrollbars"] });
});
after(async () => {
  await Promise.race([browser.close(), new Promise((resolve) => setTimeout(resolve, 5000).unref())]);
});
async function open(t, options = {}) {
  const page = await browser.newPage({ reducedMotion: "reduce", ...options });
  const errors = [];
  page.on("pageerror", (error) => errors.push(error.message));
  page.setDefaultTimeout(4500);
  t.after(async () => {
    await page.close();
    assert.deepEqual(errors, []);
  });
  return page;
}
const draw = (s) => markup("video", s);
function preset(i) {
  const s = model("video"),
    p = schemas.video.presets[i];
  Object.assign(s.settings, p.settings, { video: { id: 1 }, cover_image: sampleImage(0) });
  s.blocks = (p.blocks || []).map((b) => {
    const fields = schemas.video.blocks.find((x) => x.type === b.type).settings;
    const defaults = Object.fromEntries(fields.filter((x) => x.id).map((x) => [x.id, x.default ?? ""]));
    return { type: b.type, settings: { ...defaults, ...b.settings } };
  });
  return s;
}
function campaign(hero = false, size) {
  const s = model("video");
  Object.assign(s.settings, preset(+hero).settings);
  s.blocks[0].settings.heading = "Your favourite layers for winter";
  s.blocks[1].settings.subheading = "<p>Explore the latest collection. Find your new favourite coat.</p>";
  if (size)
    for (const owner of [s, ...s.blocks])
      for (const key of Object.keys(owner.settings)) if (/_px(_mobile)?$/.test(key)) owner.settings[key] = size;
  return s;
}
const settle = (p) =>
  p.evaluate(() => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve()))));
function position() {
  const frame = [...document.querySelectorAll("valor-video")].find((x) => x.offsetWidth);
  const c = document.querySelector(".valor-video__content");
  const box = frame.getBoundingClientRect(),
    r = c?.getBoundingClientRect();
  return {
    top: r?.top - box.top,
    bottom: r?.bottom - box.top,
    height: box.height,
    below: r?.top >= box.bottom,
    width: box.width,
    overflow: document.documentElement.scrollWidth - document.documentElement.clientWidth,
  };
}
test("Video editor groups, saved alignment paths and both preset defaults", () => {
  const locale = JSON.parse(read("locales/en.default.schema.json"));
  const label = (k) =>
    k.startsWith("t:")
      ? k
          .slice(2)
          .split(".")
          .reduce((o, id) => o?.[id], locale)
      : k;
  const groups = [
    ["Colors", "Video source", "Mobile video (optional)", "Playback", "Heading", "Text", "Layout", "Spacing"],
    ["Heading"],
    ["Subheading"],
    ["Button 1", "Button 2"],
  ];
  for (const [i, owner] of [schemas.video, ...schemas.video.blocks].entries()) {
    assert.deepEqual(
      owner.settings.filter((f) => f.type === "header").map((f) => label(f.content)),
      groups[i],
    );
    for (const [j, f] of owner.settings.entries()) {
      if (f.type === "header") assert.ok(owner.settings[j + 1]?.id && !owner.settings[j + 1].visible_if);
      for (const value of [f.label, f.info, ...(f.options || []).map((o) => o.label)])
        if (value) assert.ok(label(value), value);
      if (f.id?.endsWith("alignment")) {
        assert.deepEqual(
          f.options.map((o) => o.value),
          [...(i ? ["text"] : []), "left", "center", "right"],
        );
        if (i) assert.equal(label(f.options[0].label), "Same as text");
        assert.equal(f.default, i ? "text" : f.id === "heading_alignment" ? "left" : "center");
      }
      if (f.id?.startsWith("show_button")) assert.equal(f.default, true);
    }
  }
  assert.doesNotMatch(read("sections/video.liquid"), /heading_size/);
  assert.equal(preset(0).blocks.length, 0);
  assert.equal(preset(1).blocks[2].settings.button_label_1, "Shop now");
});

test("a centered cover remains usable, a clear short heading stays put, and no script reads below", async (t) => {
  for (const javaScriptEnabled of [true, false]) {
    const p = await open(t, { javaScriptEnabled });
    const s = campaign();
    s.blocks = [s.blocks[0]];
    s.blocks[0].settings.heading = "Winter layers";
    s.blocks[0].settings.heading_color = "#ffffff";
    for (const place of ["middle-center", "top-right", "middle-left"]) {
      s.settings.desktop_content_position = place;
      if (place === "middle-left") s.blocks[0].settings.heading = "New";
      await screen(p, 1440, draw(s), ".valor-video{--color-foreground:rgb(17,17,17);--color-background:white}");
      if (javaScriptEnabled) await settle(p);
      const state = await p.evaluate(position);
      assert.equal(state.below, !javaScriptEnabled || place === "middle-center", JSON.stringify({ place, state }));
      if (state.below)
        assert.equal(
          await p.locator(".valor-video__content-heading").evaluate((e) => getComputedStyle(e).color),
          "rgb(17, 17, 17)",
        );
    }
  }
});
test("preset copy fits on the first paint, independent of deferred player startup", async (t) => {
  for (const [s, below] of [
    [preset(1), false],
    [campaign(), true],
    [campaign(true), true],
  ]) {
    const p = await open(t);
    await screen(
      p,
      390,
      draw(s) +
        `<div id="after" style="height:440px;flex:none">After</div>
      <script>
        window.paints=[];
        function record(){
          const c=document.querySelector(".valor-video__content");
          if(c.getBoundingClientRect().height && getComputedStyle(c).visibility==="visible")
            paints.push([c.getBoundingClientRect().top,document.querySelector("#after").getBoundingClientRect().top]);
          if(paints.length<6) requestAnimationFrame(record);
        }
        requestAnimationFrame(record);
      </script>`,
    );
    await settle(p);
    assert.equal((await p.evaluate(position)).below, below);
    await p.addScriptTag({ content: script });
    await settle(p);
    const paints = await p.evaluate(() => window.paints);
    assert.ok(paints.length >= 2);
    assert.equal(new Set(paints.map(JSON.stringify)).size, 1, JSON.stringify(paints));
  }
});
test("heading follows saved text separately on each side of 750, list indents and action slots follow their owners", async (t) => {
  const p = await open(t);
  const s = campaign(true);
  s.blocks[1].settings.subheading =
    "<ol><li>Layer these pieces over your everyday favourites for cold mornings and long winter afternoons.</li></ol>";
  Object.assign(s.settings, {
    heading: "Winter",
    heading_alignment: "right",
    desktop_content_alignment: "left",
    mobile_content_alignment: "right",
  });
  Object.assign(s.blocks[2].settings, { show_button_1: false, button_2_px: 34, button_2_px_mobile: 20 });
  for (const explicit of [false, true]) {
    if (explicit)
      Object.assign(s.blocks[0].settings, { desktop_heading_alignment: "center", mobile_heading_alignment: "left" });
    await screen(p, 749, draw(s));
    for (const width of [749, 750]) {
      await p.setViewportSize({ width, height: 900 });
      const result = await p.evaluate(() => {
        const css = (q) => getComputedStyle(document.querySelector(q));
        return [
          css(".valor-video__heading").textAlign,
          css(".valor-video__content-heading").textAlign,
          css("ol").textAlign,
          css("ol").listStylePosition,
          parseFloat(css("ol").paddingInlineStart) > 0,
          css(".valor-video__buttons").justifyContent,
          css("a").fontSize,
          document.querySelectorAll("a").length,
        ];
      });
      const mobile = width < 750,
        text = mobile ? "end" : "start";
      assert.deepEqual(result, [
        "end",
        explicit ? (mobile ? "start" : "center") : text,
        text,
        mobile ? "inside" : "outside",
        !mobile,
        mobile ? "flex-end" : "flex-start",
        mobile ? "20px" : "34px",
        1,
      ]);
    }
  }
  s.blocks[2].settings.button_link_2 = "";
  assert.doesNotMatch(draw(s), /class="[^"]*valor-video__buttons/);
});
test("transparent header clearance uses only needed space for both behaviors and all nine positions", async (t) => {
  const p = await open(t);
  for (const behavior of ["none", "always"]) {
    for (const { value } of schemas.video.settings.find((f) => f.id === "desktop_content_position").options) {
      const s = preset(1);
      Object.assign(s.settings, {
        enable_transparent_header: true,
        transparent_header_behavior: behavior,
        desktop_content_position: value,
      });
      await screen(
        p,
        1280,
        '<main id="MainContent">' + draw(s) + "</main>",
        ":root{--valor-measured-header-height:100px}",
      );
      await settle(p);
      const { top, bottom, height, below } = await p.evaluate(position);
      assert.equal(below, false);
      assert.ok(
        Math.abs(
          value.startsWith("top")
            ? top - 100
            : value.startsWith("middle")
              ? (top + bottom - height) / 2
              : height - bottom - 64,
        ) < 1,
        JSON.stringify({ value, top, bottom, height }),
      );
    }
    const s = preset(0);
    Object.assign(s.settings, { enable_transparent_header: true, transparent_header_behavior: behavior });
    await screen(p, 390, '<main id="MainContent">' + draw(s) + "</main>", "html{--valor-measured-header-height:80px}");
    assert.ok((await p.locator(".valor-video__heading").boundingBox()).y >= 80);
  }
});

test("Video and Video hero keep the same answer up and down every half pixel from 300 to 2600", async (t) => {
  const p = await open(t);
  const a = campaign(),
    b = campaign(true);
  a.settings.desktop_content_position = "top-left";
  a.blocks[0].settings.heading = "Winter layers";
  a.blocks = a.blocks.slice(0, 2);
  b.id = "hero";
  await screen(p, 1440, draw(a) + draw(b), "body{--page-width:100%}");
  const result = await p.evaluate(async () => {
    const frame = document.createElement("iframe"),
      ready = new Promise((resolve) => (frame.onload = resolve));
    frame.style.cssText = "height:6000px;position:absolute;top:0;left:0;border:0";
    frame.srcdoc = document.documentElement.outerHTML;
    document.body.replaceChildren(frame);
    await ready;
    const d = frame.contentDocument,
      rect = (e) => e.getBoundingClientRect();
    await d.fonts.ready;
    // In WebKit fonts.ready can resume between the two initial resize
    // callbacks. Start changing widths in the iframe's own animation frame.
    await new Promise((resolve) => frame.contentWindow.requestAnimationFrame(resolve));
    const items = [...d.querySelectorAll("valor-video-copy")].map((el) => {
      const stage = el.parentElement;
      const lines = [...el.querySelectorAll("h2,p")].map((e) => {
        const range = d.createRange();
        range.selectNodeContents(e);
        return range;
      });
      return {
        el,
        stage,
        player: stage.querySelector("valor-video"),
        toggle: stage.querySelector("[data-video-play]"),
        lines,
        links: [...el.querySelectorAll("a")],
        previous: new Map(),
        states: new Set(),
      };
    });
    for (const dir of [1, -1]) {
      for (let w = dir === 1 ? 300 : 2600; w >= 300 && w <= 2600; w += dir * 0.5) {
        frame.style.width = Math.floor(w) + "px";
        d.body.style.width = w + "px";
        for (const { el, stage, player, toggle, lines, links, previous, states } of items) {
          el.fit();
          const box = rect(player),
            copy = rect(el.querySelector(".valor-video__content"));
          const below = copy.top >= box.bottom;
          states.add(below);
          if (dir === 1) previous.set(w, below);
          else if (previous.get(w) !== below) return { w, below, flip: true };
          const dy = rect(el.firstElementChild).top - copy.top;
          const control = toggle && rect(toggle);
          let collision = false;
          for (const node of [...lines, ...links]) {
            for (const r of node.getClientRects()) {
              if (!r.width) continue;
              if (r.left < box.left - 1 || r.right > box.right + 1 || r.bottom > rect(stage).bottom + 1)
                return { w, below, r, box, problem: "overflow" };
              if (
                r.top + dy < box.top ||
                r.bottom + dy > box.bottom ||
                (control &&
                  r.left < control.right + 6 &&
                  r.right > control.left - 6 &&
                  r.top + dy < control.bottom + 6 &&
                  r.bottom + dy > control.top - 6)
              )
                collision = true;
            }
          }
          if (collision !== below) return { w, dir, below, collision, copy, box };
          if (below && Math.abs(copy.top - box.bottom - 16) > 1) return { w, dir, copy, box };
        }
      }
    }
    // Let the real observer, with no explicit fit call, take both passes
    // around each changeover. Wait an extra paint to catch late reversals.
    const edges = new Set();
    for (const { previous } of items) {
      for (const [w, below] of previous)
        if (w > 300 && previous.get(w - 0.5) !== below) {
          for (let x = w - 1; x <= w + 1; x += 0.5) edges.add(x);
        }
    }
    const widths = [...edges].sort((a, b) => a - b);
    for (const w of [...widths, ...widths.reverse()]) {
      frame.style.width = Math.floor(w) + "px";
      d.body.style.width = w + "px";
      for (let i = 0; i < 3; i++) {
        await new Promise((resolve) => requestAnimationFrame(resolve));
        if (!i) continue;
        for (const { el, player, previous } of items) {
          const below = rect(el.querySelector(".valor-video__content")).top >= rect(player).bottom;
          if (previous.get(w) !== below) return { w, below, paint: i, expected: previous.get(w) };
        }
      }
    }
    return items.map((x) => [x.previous.size, x.states.size]);
  });
  assert.deepEqual(result, [
    [4601, 2],
    [4601, 2],
  ]);
});
test("8, 40 and 108 px, list markers, boxed copy and both directions fit the player or the space below", async (t) => {
  const p = await open(t);
  for (const size of [8, 40, 108])
    for (const hero of [false, true]) {
      const s = campaign(hero, size);
      Object.assign(s.settings, {
        show_text_box: true,
        desktop_content_alignment: "left",
        mobile_content_alignment: "left",
      });
      s.blocks[1].settings.subheading =
        "<h1>W</h1><ol><li>Winter layers for the long walk back home after a day out in the snow.</li></ol>";
      s.blocks[0].settings.heading = "Winterwalkingcollection";
      await screen(p, 390, draw(s) + '<div style="height:1000px;flex:none"></div>');
      for (const dir of ["ltr", "rtl"]) {
        await p.evaluate((dir) => (document.documentElement.dir = dir), dir);
        for (const width of [300, 390, 749, 750, 800, 989, 990, 1440]) {
          await p.setViewportSize({ width, height: 900 });
          await settle(p);
          const issue = await p.evaluate(() => {
            const r = (e) => e.getBoundingClientRect(),
              stage = r(document.querySelector(".valor-video__stage"));
            for (const e of document.querySelectorAll("h1,h2,ol,li,a")) {
              const z = r(e);
              if (
                z.left < stage.left - 1 ||
                z.right > stage.right + 1 ||
                z.bottom > stage.bottom + 1 ||
                e.scrollWidth > e.clientWidth + 1
              )
                return { tag: e.tagName, z, stage, scroll: e.scrollWidth };
            }
          });
          assert.ok(!issue, JSON.stringify({ size, width, dir, hero, issue }));
        }
      }
    }
});
test("provider and direct controls keep a clear strip, muted playback and a separate portrait source keep their frame", async (t) => {
  const p = await open(t);
  await p.route("https://**/*", (route) => route.fulfill({ contentType: "text/html", body: "" }));
  for (const url of ["https://youtu.be/abcd", "https://vimeo.com/1234", "https://valor.test/movie.mp4"]) {
    const s = campaign();
    Object.assign(s.settings, {
      video: "",
      video_url: url,
      cover_image: "",
      mobile_video: { id: 2 },
      mobile_cover_image: sampleImage(1),
      desktop_content_position: "bottom-left",
    });
    s.blocks = s.blocks.slice(0, 1);
    Object.assign(s.blocks[0].settings, { heading: "New", heading_px: 18 });
    await screen(p, 800, draw(s));
    await settle(p);
    assert.ok((await p.evaluate(position)).below, url);
    await p.setViewportSize({ width: 390, height: 900 });
    await settle(p);
    const phone = await p.evaluate(position);
    assert.ok(!phone.below && Math.abs(phone.height / phone.width - 16 / 9) < 0.01);
    assert.equal(await p.locator(".valor-video__frame--mobile [data-video-play]").isVisible(), true);
    s.settings.show_play_button = false;
    await screen(p, 800, draw(s));
    await settle(p);
    assert.equal((await p.evaluate(position)).below, false);
    assert.equal(await p.locator(".valor-video__play").count(), 0);
    assert.equal(await p.locator(".valor-video__frame--mobile video[autoplay][muted]").count(), 1);
    if (url.endsWith(".mp4"))
      assert.equal(await p.locator(".valor-video__frame--desktop video[autoplay][muted]").count(), 1);
    else assert.match(await p.locator("iframe").getAttribute("src"), /autoplay=1&mute(d)?=1/);
  }
});
test("replacing copy and resizing type do not strand the fit observer or cover a link", async (t) => {
  const p = await open(t);
  const s = preset(1);
  s.blocks[2].settings.button_link_1 = "#shop";
  await screen(p, 390, draw(s));
  await settle(p);
  assert.equal((await p.evaluate(position)).below, false);
  await p.evaluate(() => {
    const section = document.querySelector(".shopify-section");
    section.outerHTML = section.outerHTML;
  });
  await p.locator(".valor-video__content-heading").evaluate((e) => (e.style.fontSize = "108px"));
  await settle(p);
  assert.ok((await p.evaluate(position)).below);
  await p.locator("a").click();
  assert.equal(await p.evaluate(() => location.hash), "#shop");
  await p.locator(".valor-video__content-heading").evaluate((e) => e.style.removeProperty("font-size"));
  await settle(p);
  assert.equal((await p.evaluate(position)).below, false);
});

test("inactive media choices and an empty box leave no spare controls or overlay", () => {
  const visible = (id) => schemas.video.settings.find((f) => f.id === id).visible_if || "";
  assert.match(visible("padding_top"), /enable_transparent_header/);
  assert.match(visible("full_width_mobile"), /settings.width/);
  assert.match(visible("mobile_cover_image"), /mobile_video/);
  const s = campaign();
  s.settings.show_text_box = true;
  s.blocks[0].settings.heading = "";
  s.blocks[1].settings.subheading = "";
  Object.assign(s.blocks[2].settings, { show_button_1: false, show_button_2: false });
  assert.doesNotMatch(draw(s), /<valor-video-copy\s/);
});
test("top and bottom preserve the selected inset when only the unused opposite gap is tight", async (t) => {
  const p = await open(t);
  for (const place of ["top-center", "bottom-center"]) {
    const s = preset(1);
    s.settings.desktop_content_position = place;
    await screen(p, 355, draw(s));
    await settle(p);
    const { height, top, bottom } = await p.evaluate(position);
    const inset = place.startsWith("top") ? top : height - bottom;
    assert.ok(Math.abs(inset - 32) < 1, JSON.stringify({ height, place, inset, top, bottom }));
  }
});
test("a reconnected section refits after its line boxes change without resizing the frame", async (t) => {
  const p = await open(t);
  await screen(p, 390, draw(preset(1)));
  await settle(p);
  await p.evaluate(() => document.body.append(document.querySelector(".shopify-section")));
  await settle(p);
  await p.locator(".valor-video__content-heading").evaluate((e) => (e.style.fontSize = "108px"));
  await settle(p);
  assert.ok((await p.evaluate(position)).below);
});
