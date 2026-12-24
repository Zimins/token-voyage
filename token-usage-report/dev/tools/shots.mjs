// 스크린샷 여러 장을 브라우저 하나로 한꺼번에 찍는다 (shot.mjs 보다 훨씬 빠르다).
// 사용법: node tools/shots.mjs <목록.json> [--only 이름조각]
//   목록: { "out": "out/shots", "defaults": { "html": "out/medium.html", "size": "1440x900", "dpr": 1, "lang": "ko-KR" },
//           "shots": [ { "name": "explore-7", "hash": "mode=explore&log=7&freeze=1" }, { "name": "mobile", "size": "390x844", "dpr": 2 },
//                      { "name": "crop", "clip": { "x": 0, "y": 0, "width": 400, "height": 300 } },
//                      { "name": "nowebgl", "noWebgl": true }, { "name": "rm", "reducedMotion": true, "eval": "js", "wait": 500 } ] }
//   그 밖의 항목: "timeZone": "Asia/Seoul"(기본), "settle": eval 뒤에 기다릴 ms(기본 300)
// 각 장마다 새 컨텍스트(저장소·캐시 없음)로 연다. 콘솔 오류 · 콘솔 경고 · 페이지 오류 · 실패한 요청 · file: 이 아닌 요청이 있으면 종료 코드 2.
import { chromium } from 'playwright-core';
import { mkdirSync, readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { GPU_ARGS, NO_WEBGL_ARGS, watch, ready } from './browser.mjs';

const [listFile, ...rest] = process.argv.slice(2);
if (!listFile) { console.error('사용법: node tools/shots.mjs <목록.json> [--only 이름조각]'); process.exit(1); }
const only = rest.includes('--only') ? rest[rest.indexOf('--only') + 1] : null;
const list = JSON.parse(readFileSync(resolve(listFile), 'utf8'));
const outDir = resolve(list.out ?? 'out/shots');
mkdirSync(outDir, { recursive: true });
const shots = list.shots.map((s) => ({ size: '1440x900', dpr: 1, lang: 'ko-KR', ...list.defaults, ...s })).filter((s) => !only || s.name.includes(only));

let failed = 0;
async function run(group, args) {
  if (!group.length) return;
  const browser = await chromium.launch({ channel: 'chrome', headless: true, args });
  for (const shot of group) {
    const [width, height] = shot.size.split('x').map(Number);
    const context = await browser.newContext({ viewport: { width, height }, deviceScaleFactor: shot.dpr, locale: shot.lang, colorScheme: 'dark', reducedMotion: shot.reducedMotion ? 'reduce' : 'no-preference', timezoneId: shot.timeZone ?? 'Asia/Seoul' });
    const page = await context.newPage();
    const problems = watch(page);
    await page.goto(`file://${resolve(shot.html)}${shot.hash ? `#${shot.hash}` : ''}`);
    if (shot.hash && /(^|&)freeze=1/.test(shot.hash)) await ready(page, problems);
    else await page.waitForTimeout(shot.wait ?? 1500);
    let value;
    if (shot.eval) { value = await page.evaluate(shot.eval); await page.waitForTimeout(shot.settle ?? 300); }
    const file = join(outDir, `${shot.name}.png`);
    mkdirSync(dirname(file), { recursive: true });
    await page.screenshot({ path: file, ...(shot.clip ? { clip: shot.clip } : {}) }); // clip: { x, y, width, height } (CSS 픽셀)
    await context.close();
    if (problems.length) failed++;
    console.log(`${problems.length ? 'FAIL' : 'ok  '} ${shot.name}${value !== undefined ? ` → ${JSON.stringify(value)}` : ''}${problems.length ? `\n     ${problems.join('\n     ')}` : ''}`);
  }
  await browser.close();
}
await run(shots.filter((s) => !s.noWebgl), GPU_ARGS);
await run(shots.filter((s) => s.noWebgl), NO_WEBGL_ARGS);
console.log(`${shots.length}장 → ${outDir}${failed ? ` (문제 ${failed}장)` : ''}`);
if (failed) process.exitCode = 2;
