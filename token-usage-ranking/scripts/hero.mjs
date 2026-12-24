#!/usr/bin/env node
/**
 * Makes site/hero/: the example trips that play on the first screen, rendered with the real app. For each trip of
 * site/hero-path.js a wide and a tall clip without text or labels, and pictures of its first and last moment.
 * Usage: node scripts/hero.mjs [folder of the report app]   (default: ../token-usage-report/dev)
 * Needs Chrome and ffmpeg (with libx264) and takes a few minutes. ONLY=berlin-tall makes one clip.
 */
import { execFileSync, spawn } from "node:child_process";
import { once } from "node:events";
import { mkdirSync, mkdtempSync, rmSync, statSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { FPS, TRIPS, printed, seconds, view } from "../site/hero-path.js";

const root = join(import.meta.dirname, "..");
const dev = resolve(process.argv[2] ?? join(root, "../token-usage-report/dev"));
const { GPU_ARGS, watch, ready } = await import(pathToFileURL(join(dev, "tools/browser.mjs")));
const { chromium } = createRequire(join(dev, "package.json"))("playwright-core");

// The desk is in the middle of what the app draws. The cut puts it on the right (wide) or between the texts (tall).
const SHAPES = {
  wide: { draw: { w: 2112, h: 900, dpr: 1.5 }, cut: { x: 0, y: 0, w: 1600, h: 900 }, out: { w: 1600, h: 900 }, crf: 31 },
  tall: { draw: { w: 540, h: 1200, dpr: 2 }, cut: { x: 0, y: 82, w: 540, h: 960 }, out: { w: 720, h: 1280 }, crf: 30 },
};

const tmp = mkdtempSync(join(tmpdir(), "token-voyage-hero-"));
const data = join(tmp, "data.json"), html = join(tmp, "app.html"), out = join(root, "site/hero");
writeFileSync(data, JSON.stringify({ year: "2026", days: {}, ranking: { url: "" } }));
execFileSync(process.execPath, ["build.mjs", "--quiet", "--data", data, "--out", html], { cwd: dev, stdio: "inherit" });
if (!process.env.ONLY) rmSync(out, { recursive: true, force: true });
mkdirSync(out, { recursive: true });

const browser = await chromium.launch({ channel: "chrome", headless: true, args: GPU_ARGS });
for (const trip of TRIPS) for (const [shape, { draw, cut, out: size, crf }] of Object.entries(SHAPES)) {
  const name = `${trip.id}-${shape}`;
  if (process.env.ONLY && process.env.ONLY !== name) continue;
  const context = await browser.newContext({ viewport: { width: draw.w, height: draw.h }, locale: "en", timezoneId: trip.zone }); // the place on the globe follows the time zone
  const page = await context.newPage();
  const problems = watch(page);
  await page.addInitScript((tokens) => {
    const days = { "2026-12-24": { claude: [{ m: "claude-opus-5-5", i: 0, o: 0, w: 0, r: tokens, c: 0 }] } };
    window.__REPORT__ = { year: "2026", today: "2026-12-24", generatedAt: null, days, ranking: { url: "" } };
  }, trip.tokens);
  await page.goto(`${pathToFileURL(html)}#mode=story&freeze=1`);
  await ready(page, problems);
  await page.evaluate(prepare, { draw, size });

  const file = join(out, `${name}.mp4`);
  const encoder = spawn("ffmpeg", ["-y", "-loglevel", "error", "-f", "image2pipe", "-framerate", String(FPS), "-c:v", "mjpeg", "-i", "-",
    "-vf", "scale=out_color_matrix=bt709:out_range=tv,format=yuv420p", "-c:v", "libx264", "-preset", "veryslow", "-crf", String(crf), "-profile:v", "high", "-g", "90", "-x264-params", "aq-mode=3", // more bits for the dark parts: nearly all of it is night
   
    "-colorspace", "bt709", "-color_primaries", "bt709", "-color_trc", "bt709", "-movflags", "+faststart", "-an", file], { stdio: ["pipe", "inherit", "inherit"] });
  const frames = Math.round(seconds(trip) * FPS);
  const picture = async (when) => { // only the first trip needs pictures: they stand in the page until the clip plays
    if (trip === TRIPS[0]) writeFileSync(join(out, `${name}-${when}.webp`), Buffer.from(await page.evaluate(() => window.__trip.canvas.toDataURL("image/webp", 0.8).split(",")[1]), "base64"));
  };
  for (let i = 0; i < frames; i++) {
    const time = i / FPS;
    const frame = Buffer.from(await page.evaluate(takeFrame, { time, log: view(trip, time), tokens: printed(trip, time), turn: trip.turn + 0.012 * time, cut, size }), "base64");
    if (!encoder.stdin.write(frame)) await once(encoder.stdin, "drain");
    if (i === 0) await picture("start");
  }
  await picture("end");
  encoder.stdin.end();
  const [code] = await once(encoder, "close");
  if (code !== 0) throw new Error(`ffmpeg: ${code}`);
  await context.close();
  if (problems.length) throw new Error(problems.join("\n"));
  console.log(`${name}  ${frames} frames  ${(statSync(file).size / 1e6).toFixed(2)} MB`);
}
await browser.close();
rmSync(tmp, { recursive: true });

/** Runs in the page: a story of one slide, which takeFrame moves by hand. */
function prepare({ draw, size }) {
  const { app } = window.__voyage, { engine, director } = app;
  app.journey.rings.splice(0); // the dashed comparison rings say nothing without their labels
  const slide = { id: "trip", start: 0, duration: 1000, settle: 0, labels: false, lines: [], events: [], aria: "", reachTokens: () => 1, camera: { fromLog: 0, toLog: 0, ease: "linear", poseOverride: { fadeIn: 0, fadeOut: 0 } } };
  director.timeline.slides.splice(0, Infinity, slide);
  engine.setFixedSize(draw);
  const canvas = document.createElement("canvas");
  canvas.width = size.w; canvas.height = size.h;
  window.__trip = { slide, canvas, g: canvas.getContext("2d") };
}

function takeFrame({ time, log, tokens, turn, cut, size }) {
  const { engine, director } = window.__voyage.app, { slide, canvas, g } = window.__trip, { camera } = slide;
  const pose = engine.rig.pose(log, { target: [0, 0, 0] });
  camera.fromLog = camera.toLog = log;
  Object.assign(camera.poseOverride, { yaw: pose.yaw + turn, pitch: pose.pitch });
  slide.reachTokens = () => tokens;
  director.seek(time);
  engine.renderFrame(time);
  g.imageSmoothingQuality = "high";
  g.drawImage(engine.renderer.domElement, cut.x * engine.dpr, cut.y * engine.dpr, cut.w * engine.dpr, cut.h * engine.dpr, 0, 0, size.w, size.h);
  return canvas.toDataURL("image/jpeg", 0.96).split(",")[1];
}
