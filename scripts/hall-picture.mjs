// Retakes the picture the walk-in hall opens with. Needs `npm run dev` running in another terminal.
//   npm run hall:picture
// TS Labs shows the same file inside its QuestMart gate (public/previews/questmart.webp there),
// so copy it over as well: after a deploy, run `npm run previews -- questmart` in TS Labs.
import { spawn } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

const site = process.argv[2] ?? "http://localhost:3000";
const root = path.resolve(import.meta.dirname, "..");
const chrome = [
  process.env.CHROME_PATH,
  "C:/Program Files/Google/Chrome/Application/chrome.exe",
  "C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe",
  "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
  "/usr/bin/google-chrome",
  "/usr/bin/chromium",
].find((file) => file && existsSync(file));
if (!chrome) throw new Error("Chrome not found. Set CHROME_PATH to its location.");

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const temp = mkdtempSync(path.join(tmpdir(), "questmart-hall-"));
const browser = spawn(
  chrome,
  ["--headless=new", "--remote-debugging-port=0", `--user-data-dir=${temp}`, "--no-first-run", "--hide-scrollbars", "--mute-audio", "--ignore-gpu-blocklist", "about:blank"],
  { stdio: "ignore" },
);
try {
  const portFile = path.join(temp, "DevToolsActivePort");
  for (let i = 0; i < 100 && !existsSync(portFile); i++) await sleep(100);
  await sleep(200);
  const port = readFileSync(portFile, "utf8").split("\n")[0];
  const pages = await (await fetch(`http://127.0.0.1:${port}/json`)).json();
  const socket = new WebSocket(pages.find((page) => page.type === "page").webSocketDebuggerUrl);
  await new Promise((resolve, reject) => Object.assign(socket, { onopen: resolve, onerror: reject }));
  const waiting = new Map();
  socket.onmessage = ({ data }) => {
    const { id, result, error } = JSON.parse(data);
    const call = waiting.get(id);
    waiting.delete(id);
    if (error) call?.reject(new Error(error.message));
    else call?.resolve(result);
  };
  let calls = 0;
  const send = (method, params = {}) =>
    new Promise((resolve, reject) => {
      waiting.set(++calls, { resolve, reject });
      socket.send(JSON.stringify({ id: calls, method, params }));
    });
  const run = async (expression) => (await send("Runtime.evaluate", { expression, awaitPromise: true, returnByValue: true })).result?.value;

  // 1.6 to 1, like the screen inside the TS Labs gate.
  await send("Emulation.setDeviceMetricsOverride", { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false });
  await send("Page.navigate", { url: `${site}/walk?picture` });
  const ready = `document.querySelector(".hall")?.dataset.status === "ready" && !document.querySelector(".hall-status")?.textContent.startsWith("Stocking")`;
  const end = Date.now() + 90_000;
  while (!(await run(ready).catch(() => false))) {
    if (Date.now() > end) throw new Error(`The hall did not open at ${site}. Is the site running?`);
    await sleep(300);
  }
  await run(`document.querySelectorAll("nextjs-portal").forEach((badge) => badge.remove())`); // the dev server's own badge
  await sleep(9000); // cover art
  const { data } = await send("Page.captureScreenshot", { format: "webp", quality: 82 });
  const picture = Buffer.from(data, "base64");
  writeFileSync(path.join(root, "public/hall/arrival.webp"), picture);

  const blur = await run(`(async () => {
    const image = new Image();
    image.src = "data:image/webp;base64,${data}";
    await image.decode();
    const canvas = document.createElement("canvas");
    canvas.width = 32;
    canvas.height = 20;
    const context = canvas.getContext("2d");
    context.imageSmoothingQuality = "high";
    context.drawImage(image, 0, 0, 32, 20);
    return canvas.toDataURL("image/webp", 0.6);
  })()`);
  writeFileSync(path.join(root, "app/walk/arrival-blur.mjs"), `// Written by scripts/hall-picture.mjs: a tiny copy of public/hall/arrival.webp, shown until the real one is here.\nexport const ARRIVAL_BLUR =\n  "${blur}";\n`);
  console.log(`arrival.webp: ${Math.round(picture.length / 1024)} kB`);
  socket.close();
} finally {
  browser.kill();
  await sleep(500);
  rmSync(temp, { recursive: true, force: true, maxRetries: 5, retryDelay: 300 });
}
