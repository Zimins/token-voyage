// 결정성 점검 (SPEC §3.2): 같은 고정 상태를 (1) 서로 다른 브라우저에서 두 번 열어 찍고, (2) 다른 상태들을 먼저 그린 뒤 같은 상태로 옮겨 찍어서
// PNG 바이트가 같은지 본다. 다르면 픽셀 단위로 비교해 다른 픽셀 수 · 가장 큰 채널 차이 · 위치를 알려 준다.
//   그림  = 캔버스 두 장(3D + 오버레이)만 (DOM UI 를 숨기고 찍는다). 하나라도 다르면 종료 코드 1.
//   화면  = DOM UI 까지 포함한 전체. 다르면 알려 주기만 한다: Chrome 이 DOM 의 둥근 모서리를 다시 칠할 때 1~2/255 만큼 달라지는 일이 있다(우리 그림과 무관).
// 점검할 상태는 페이지에서 뽑는다 — 레이어나 슬라이드를 더하면 저절로 따라온다:
//   · 등록된 레이어마다: 그 레이어가 완전히 보이는 구간의 한가운데 배율 (range 가 없는 레이어는 다른 상태들이 함께 본다)
//   · 스토리 슬라이드마다: 슬라이드 길이의 37% 시점 (움직이는 도중)
//   · 모바일 크기 한 장 + --hash 로 더한 상태
// 사용법: node tools/determinism.mjs [out/medium.html] [--hash "mode=explore&log=7.3&freeze=1"]... [--only 글자]
import { chromium } from 'playwright-core';
import { createHash } from 'node:crypto';
import { resolve } from 'node:path';
import { GPU_ARGS } from './browser.mjs';

const args = process.argv.slice(2);
const html = args[0] && !args[0].startsWith('--') ? args[0] : 'out/medium.html';
const extra = args.flatMap((a, i) => (a === '--hash' && args[i + 1] ? [args[i + 1]] : []));
const only = args.includes('--only') ? args[args.indexOf('--only') + 1] : null;

// 페이지를 한 번 열어 점검할 상태 목록을 만든다.
async function deriveCases(browser) {
  const page = await browser.newPage();
  await page.goto(`file://${resolve(html)}#mode=explore&freeze=1`);
  await page.waitForFunction(() => document.documentElement.dataset.ready === '1');
  const found = await page.evaluate(() => {
    const { app } = window.__voyage;
    return {
      layers: app.engine.layers.records.filter((r) => r.layer.range).map((r) => ({ id: r.layer.id, log: Math.round(((r.layer.range[1] + r.layer.range[2]) / 2) * 100) / 100 })),
      slides: app.director.timeline.slides.map((s) => ({ id: s.id, at: Math.round(s.duration * 0.37 * 100) / 100 })),
    };
  });
  await page.close();
  const cases = [];
  for (const l of found.layers) cases.push({ name: `레이어 ${l.id} · log=${l.log}`, hash: `mode=explore&log=${l.log}&freeze=1` });
  for (const s of found.slides) cases.push({ name: `스토리 ${s.id} · ${s.at}초`, hash: `mode=story&slide=${s.id}&st=${s.at}&freeze=1` });
  cases.push({ name: '모바일 390x844@2x · log=7', hash: 'mode=explore&log=7&freeze=1', size: [390, 844], dpr: 2 });
  for (const hash of extra) cases.push({ name: `추가 ${hash}`, hash: /(^|&)freeze=1/.test(hash) ? hash : `${hash}&freeze=1` });
  return only ? cases.filter((c) => c.name.includes(only)) : cases;
}
const url = (hash) => `file://${resolve(html)}#${hash}`;
const ready = async (page) => {
  await page.waitForFunction(() => document.documentElement.dataset.ready === '1');
  await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
};

async function shoot(browser, c, viaOther) {
  const [width, height] = c.size ?? [1440, 900];
  const context = await browser.newContext({ viewport: { width, height }, deviceScaleFactor: c.dpr ?? 1, locale: 'ko-KR', timezoneId: 'Asia/Seoul', colorScheme: 'dark' });
  const page = await context.newPage();
  if (viaOther) {
    // 다른 상태(다른 배율·다른 스토리 시각)를 먼저 여러 장 그린 뒤 해시만 바꿔서 옮겨 온다.
    await page.goto(url('mode=explore&log=13&freeze=1'));
    await ready(page);
    await page.evaluate(() => { for (const t of [0.4, 9.1, 3.3, 17.2]) window.__voyage.renderFrame(t); });
    await page.evaluate((h) => { location.hash = h; }, 'mode=story&slide=total&st=2.2&freeze=1');
    await ready(page);
    await page.evaluate((h) => { location.hash = h; }, c.hash);
    await ready(page);
  } else {
    await page.goto(url(c.hash));
    await ready(page);
  }
  const full = await page.screenshot();
  await page.addStyleTag({ content: '#ui { visibility: hidden !important; }' });
  const canvas = await page.screenshot();
  await context.close();
  return { full, canvas };
}

// PNG 를 풀어 비교하는 일은 브라우저에 맡긴다 (의존성을 늘리지 않으려고).
async function pixelDiff(browser, a, b) {
  const page = await browser.newPage();
  const out = await page.evaluate(async ([x, y]) => {
    let width = 0;
    const load = async (b64) => {
      const bmp = await createImageBitmap(await (await fetch(`data:image/png;base64,${b64}`)).blob());
      const cv = new OffscreenCanvas(bmp.width, bmp.height), ctx = cv.getContext('2d');
      ctx.drawImage(bmp, 0, 0);
      width = bmp.width;
      return ctx.getImageData(0, 0, bmp.width, bmp.height).data;
    };
    const p = await load(x), q = await load(y);
    let pixels = 0, max = 0, x0 = Infinity, y0 = Infinity, x1 = -1, y1 = -1;
    for (let i = 0; i < p.length; i += 4) {
      const d = Math.max(Math.abs(p[i] - q[i]), Math.abs(p[i + 1] - q[i + 1]), Math.abs(p[i + 2] - q[i + 2]));
      if (!d) continue;
      const px = (i / 4) % width, py = Math.floor(i / 4 / width);
      pixels++; if (d > max) max = d;
      if (px < x0) x0 = px; if (px > x1) x1 = px; if (py < y0) y0 = py; if (py > y1) y1 = py;
    }
    return { pixels, max, total: p.length / 4, box: pixels ? `x ${x0}–${x1}, y ${y0}–${y1}` : '' };
  }, [a.toString('base64'), b.toString('base64')]);
  await page.close();
  return out;
}

const first = await chromium.launch({ channel: 'chrome', headless: true, args: GPU_ARGS });
const second = await chromium.launch({ channel: 'chrome', headless: true, args: GPU_ARGS });
const CASES = await deriveCases(first);
let failed = 0, chrome = 0;
const sha = (buf) => createHash('sha256').update(buf).digest('hex').slice(0, 12);
async function compare(x, y) {
  if (x.equals(y)) return { same: true, text: '바이트 동일' };
  const d = await pixelDiff(first, x, y);
  return d.pixels ? { same: false, text: `다른 픽셀 ${d.pixels}/${d.total} (최대 차이 ${d.max}/255, ${d.box})` } : { same: true, text: '픽셀 동일(PNG 바이트만 다름)' };
}
for (const c of CASES) {
  const [a, b, v] = await Promise.all([shoot(first, c, false), shoot(second, c, false), shoot(second, c, true)]);
  const lines = [];
  for (const [label, other] of [['다른 브라우저에서 다시', b], ['다른 상태를 거쳐서', v]]) {
    const pic = await compare(a.canvas, other.canvas), page = await compare(a.full, other.full);
    if (!pic.same) failed++;
    if (!page.same) chrome++;
    lines.push(`${label} → 그림: ${pic.text} · 화면: ${page.text}`);
  }
  console.log(`${c.name}  [${sha(a.canvas)}]\n   ${lines.join('\n   ')}`);
}
await first.close(); await second.close();
console.log(failed ? `그림이 결정적이지 않은 비교 ${failed}건` : `${CASES.length}개 상태 · 비교 ${CASES.length * 2}건: 그림(캔버스)은 모두 동일`);
if (chrome) console.log(`DOM UI 까지 포함한 화면이 달랐던 비교 ${chrome}건 (위에 위치와 크기)`);
if (failed) process.exitCode = 1;
