// Renders the app's field art. See README.md.
const { spawn } = require("node:child_process");
const fs = require("node:fs");
const http = require("node:http");
const os = require("node:os");
const path = require("node:path");
const zlib = require("node:zlib");

const vision = path.resolve(process.argv[2] ?? "../../vexvision");
const root = path.resolve(__dirname, "../..");
const game = process.argv[3] ?? "";              // "pinnacle" draws RECF's field, for the website only
const folder = path.join(root, game ? "site" : "assets");
const edge = process.env.BROWSER_EXE ?? "C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe";
const esbuild = require(path.join(vision, "node_modules/esbuild"));

const script = esbuild.buildSync({
  entryPoints: [path.join(__dirname, "scene.js")], bundle: true, write: false, format: "iife",
  nodePaths: [path.join(vision, "node_modules")],
}).outputFiles[0].text;
const model = zlib.gunzipSync(fs.readFileSync(path.join(vision, "tools/replay_3d/assets/override-field.glb.gz")));
const profile = fs.mkdtempSync(path.join(os.tmpdir(), "field-art-"));
let browser;

const server = http.createServer((request, response) => {
  if (request.method === "POST") {
    const chunks = [];
    request.on("data", chunk => chunks.push(chunk)).on("end", () => {
      const name = request.url.slice(1), body = Buffer.concat(chunks);
      response.end();
      if (name === "done" || name === "error") {
        if (name === "done") console.log(body.toString());
        if (name === "error") { console.error(body.toString()); process.exitCode = 1; }
        browser.kill();
        server.close();
        return;
      }
      if (!/^[a-z0-9_/]+\.(webp|jpg)$/.test(name)) return;
      const file = path.join(folder, name);
      fs.mkdirSync(path.dirname(file), { recursive: true });
      fs.writeFileSync(file, body);
      console.log(name, body.length);
    });
  } else if (request.url === "/model.glb") response.end(model);
  else {
    response.setHeader("content-type", "text/html");
    response.end(`<!doctype html><script>${script.replaceAll("</script", "<\\/script")}</script>`);
  }
});
server.listen(0, "127.0.0.1", () => {
  browser = spawn(edge, ["--headless=new", "--no-first-run", `--user-data-dir=${profile}`,
    `http://127.0.0.1:${server.address().port}/${game && `?game=${game}`}`], { stdio: "ignore" });
  browser.on("exit", () => setTimeout(() => {
    try { fs.rmSync(profile, { recursive: true, force: true }); } catch {}
  }, 500));
});
setTimeout(() => { console.error("timed out"); browser?.kill(); process.exit(1); }, 90000).unref();
