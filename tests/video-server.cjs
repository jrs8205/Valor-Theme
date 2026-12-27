const fs = require("node:fs");
const path = require("node:path");

// The Windows media backend reads a real HTTP video, including byte ranges.
async function clipPage(t, { delay = 0, requests = [] } = {}) {
  const clip = fs.readFileSync(path.join(__dirname, "short-video.mp4"));
  const server = require("node:http").createServer(async (request, response) => {
    if (!request.url.endsWith(".mp4")) {
      response.writeHead(404).end();
      return;
    }
    requests.push(request.url);
    if (typeof delay === "function") await delay(request.url);
    else if (delay) await new Promise((resolve) => setTimeout(resolve, delay));
    response.setHeader("Cache-Control", "no-store");
    const range = /^bytes=(\d+)-(\d*)$/.exec(request.headers.range || "");
    const start = range ? Number(range[1]) : 0;
    const end = range && range[2] ? Math.min(Number(range[2]), clip.length - 1) : clip.length - 1;
    if (start > end) {
      response.writeHead(416, { "Content-Range": "bytes */" + clip.length }).end();
      return;
    }
    response.setHeader("Content-Type", "video/mp4");
    response.setHeader("Accept-Ranges", "bytes");
    response.setHeader("Content-Length", end - start + 1);
    if (range) response.setHeader("Content-Range", `bytes ${start}-${end}/${clip.length}`);
    response.writeHead(range ? 206 : 200).end(clip.subarray(start, end + 1));
  });
  await new Promise((resolve, reject) => server.once("error", reject).listen(0, "127.0.0.1", resolve));
  t.after(
    () =>
      new Promise((resolve) => {
        server.close(resolve);
        server.closeAllConnections();
      }),
  );
  return "http://127.0.0.1:" + server.address().port + "/";
}

module.exports = { clipPage };
