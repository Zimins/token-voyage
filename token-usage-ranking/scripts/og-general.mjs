#!/usr/bin/env node
/**
 * Makes the pictures that are nobody's: site/img/og-ko.jpg and og-en.jpg (preview of the page, of /signals and of a link
 * that is gone; a scene of og/ and the name, no distance), site/favicon.ico and site/apple-touch-icon.png.
 * Usage: node scripts/og-general.mjs [folder of the report app]   (default: ../token-usage-report/dev). Needs Chrome.
 */
import { readFileSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { join, resolve } from "node:path";

const root = join(import.meta.dirname, "..");
const dev = resolve(process.argv[2] ?? join(root, "../token-usage-report/dev"));
const { chromium } = createRequire(join(dev, "package.json"))("playwright-core");
const SCENE = "7.40";
const TEXTS = {
  ko: ["토큰 보이저", "2026년에 쓴 AI 토큰, 책상에서 우주까지"],
  en: ["Token Voyage", "AI tokens of 2026, from the desk into space"],
};

const data = (file, type) => `data:${type};base64,${readFileSync(file).toString("base64")}`;
const browser = await chromium.launch({ channel: "chrome", headless: true });
const page = await browser.newPage({ viewport: { width: 1200, height: 630 } });
const scene = data(join(root, "og", `${SCENE}.jpg`), "image/jpeg");
for (const [lang, [name, line]] of Object.entries(TEXTS)) {
  await page.setContent(`<!doctype html><html lang="${lang}"><meta charset="utf-8"><style>
    body { margin: 0; width: 1200px; height: 630px; background: #05060a url(${scene}); font-family: "Apple SD Gothic Neo", "Pretendard", "Inter", system-ui, sans-serif; }
    div { position: absolute; left: 64px; bottom: 56px; }
    h1 { margin: 0; font-size: 112px; line-height: 1.1; letter-spacing: -0.03em; font-weight: 700; color: #f2f6fa; }
    p { margin: 18px 0 0; font-size: 42px; line-height: 1.25; letter-spacing: -0.01em; font-weight: 600; color: #8fe9ff; }
  </style><div><h1>${name}</h1><p>${line}</p></div>`);
  await page.screenshot({ path: join(root, `site/img/og-${lang}.jpg`), type: "jpeg", quality: 86 });
}

const svg = readFileSync(join(root, "site/favicon.svg"), "utf8");
async function icon(size, square) {
  await page.setViewportSize({ width: size, height: size });
  await page.setContent(`<style>body { margin: 0; ${square ? "background: #05060a;" : ""} } svg { display: block; width: ${size}px; height: ${size}px; }</style>${square ? svg.replace(' rx="8"', "") : svg}`);
  return page.screenshot({ type: "png", omitBackground: !square });
}
writeFileSync(join(root, "site/apple-touch-icon.png"), await icon(180, true));
// An .ico file with one PNG in it.
const png = await icon(32, false), head = Buffer.alloc(22);
head.writeUInt16LE(1, 2); head.writeUInt16LE(1, 4);
head.writeUInt8(32, 6); head.writeUInt8(32, 7); head.writeUInt16LE(1, 10); head.writeUInt16LE(32, 12);
head.writeUInt32LE(png.length, 14); head.writeUInt32LE(22, 18);
writeFileSync(join(root, "site/favicon.ico"), Buffer.concat([head, png]));
await browser.close();
