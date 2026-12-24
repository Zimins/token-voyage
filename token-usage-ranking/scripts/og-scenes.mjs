#!/usr/bin/env node
/**
 * Makes og/: the scenes behind the preview pictures of src/og.ts, rendered with the real app, and src/og-scenes.json.
 * Usage: node scripts/og-scenes.mjs [folder of the report app]   (default: ../token-usage-report/dev)
 * Needs Chrome and takes about a minute. Made-up data: one total per picture. No text, no labels.
 */
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";

const root = join(import.meta.dirname, "..");
const dev = resolve(process.argv[2] ?? join(root, "../token-usage-report/dev"));
const load = (file) => import(pathToFileURL(join(dev, file)));
const { LADDER } = await load("src/data/ladder.js");
const { frameLog } = await load("src/journey.js");
const { GPU_ARGS, watch, ready } = await load("tools/browser.mjs");
const { chromium } = createRequire(join(dev, "package.json"))("playwright-core");

const WIDTH = 1200, HEIGHT = 630;
// The ring sits in the upper right: its box is this wide and this far from the left and the top (shares of the picture).
const RING = { width: 0.44, x: 0.7, y: 0.4 };
const MAX_BYTES = 60_000;

// Distances as log10(metres): close together where most voyages end. Between two stages of the ladder there
// must be at least one, so that a picture never shows a ring beyond a place the text has not reached.
// A share has at most 1e15 tokens (src/validate.ts), that is 1e13 m: nothing beyond is needed.
const FARTHEST = 13;
const borders = LADDER.map((stage) => Math.log10(stage.m)).filter((log) => log <= FARTHEST).sort((a, b) => a - b);
const steps = (from, to, step) => Array.from({ length: Math.round((to - from) / step) + 1 }, (_, i) => from + i * step);
const logs = [...steps(-1, 3.5, 0.5), ...steps(4, 12, 0.1), 12.5, FARTHEST];
borders.forEach((low, i) => {
  const high = borders[i + 1] ?? Infinity;
  if (!logs.some((log) => log >= low && log < high)) logs.push((low + high) / 2);
});
const names = [...new Set(logs.map((log) => log.toFixed(2)))].sort((a, b) => a - b);

const tmp = mkdtempSync(join(tmpdir(), "token-voyage-og-"));
const data = join(tmp, "data.json"), html = join(tmp, "app.html");
writeFileSync(data, JSON.stringify({ year: "2026", days: {}, ranking: { url: "" } }));
execFileSync(process.execPath, ["build.mjs", "--quiet", "--data", data, "--out", html], { cwd: dev, stdio: "inherit" });

const browser = await chromium.launch({ channel: "chrome", headless: true, args: GPU_ARGS });
// The place on the globe follows the time zone. These islands stand for "somewhere": the picture knows no place.
const context = await browser.newContext({ viewport: { width: 1800, height: 760 }, deviceScaleFactor: 2, locale: "en", timezoneId: "Indian/Maldives" });
const page = await context.newPage();
const problems = watch(page);
await page.addInitScript(() => {
  const tokens = 10 ** (Number(new URLSearchParams(location.search).get("log")) + 2);
  const days = { "2026-12-24": { shared: [{ m: "claude-opus-5-5", i: 0, o: 0, w: 0, r: 0, x: tokens, c: 0 }] } };
  window.__REPORT__ = { year: "2026", today: "2026-12-24", generatedAt: null, days, ranking: { url: "" } };
});

const out = join(root, "og");
rmSync(out, { recursive: true, force: true });
mkdirSync(out);
let total = 0;
for (const name of names) {
  const log = Number(name);
  await page.goto(`${pathToFileURL(html)}?log=${name}#mode=explore&log=${frameLog(log)}&freeze=1`);
  await ready(page, problems);
  const base64 = await page.evaluate(takePicture, { log, WIDTH, HEIGHT, RING, MAX_BYTES });
  const file = Buffer.from(base64, "base64");
  writeFileSync(join(out, `${name}.jpg`), file);
  total += file.length;
}
await browser.close();
rmSync(tmp, { recursive: true });
if (problems.length) throw new Error(problems.join("\n"));
writeFileSync(join(root, "src/og-scenes.json"), `${JSON.stringify({ scenes: names, borders })}\n`);
console.log(`${names.length} pictures, ${Math.round(total / names.length / 1000)} KB each, ${(total / 1e6).toFixed(1)} MB in all`);

/** Runs in the page: draws one frame, cuts out the part around the ring, darkens the corner of the text. */
async function takePicture({ log, WIDTH, HEIGHT, RING, MAX_BYTES }) {
  const { app } = window.__voyage, { engine } = app;
  app.journey.rings.splice(0); // the dashed comparison rings say nothing without their labels
  engine.renderFrame(engine.clock.time);

  const { camera, size, dpr, view } = engine;
  const point = camera.position.clone(), radius = 10 ** (log - view.log), xs = [], ys = [];
  for (let i = 0; i < 360; i++) {
    const angle = (i * Math.PI) / 180;
    point.set(radius * Math.cos(angle), 0, radius * Math.sin(angle)).project(camera);
    xs.push(((point.x + 1) / 2) * size.w);
    ys.push(((1 - point.y) / 2) * size.h);
  }
  const [left, right, top, bottom] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
  const w = Math.min(1200, Math.max(780, (right - left) / RING.width)), h = (w * HEIGHT) / WIDTH;
  const inside = (value, max) => Math.max(0, Math.min(max, value));
  const x = inside((left + right) / 2 - w * RING.x, size.w - w), y = inside((top + bottom) / 2 - h * RING.y, size.h - h);

  const canvas = document.createElement("canvas"), g = canvas.getContext("2d");
  canvas.width = WIDTH; canvas.height = HEIGHT;
  g.imageSmoothingQuality = "high";
  g.drawImage(engine.renderer.domElement, x * dpr, y * dpr, w * dpr, h * dpr, 0, 0, WIDTH, HEIGHT);
  g.setTransform(2, 0, 0, 1, 0, 0); // a wide ellipse around the lower left corner
  const shade = g.createRadialGradient(100, HEIGHT - 90, 0, 100, HEIGHT - 90, 340);
  for (const [at, alpha] of [[0, 0.85], [0.5, 0.7], [0.75, 0.32], [1, 0]]) shade.addColorStop(at, `rgba(5, 6, 10, ${alpha})`);
  g.fillStyle = shade;
  g.fillRect(0, 0, WIDTH, HEIGHT);

  for (let quality = 0.86; ; quality -= 0.04) {
    const base64 = canvas.toDataURL("image/jpeg", quality).split(",")[1];
    if ((base64.length * 3) / 4 <= MAX_BYTES || quality < 0.5) return base64;
  }
}
