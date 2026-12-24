// 빌드한 리포트를 헤드리스 Chrome으로 열어 스크린샷을 찍는다. 화면 검증용.
// 사용법: node tools/shot.mjs <html> <out.png> [--size 1440x900] [--dpr 1] [--lang ko-KR] [--hash "mode=explore&log=7&freeze=1"]
//         [--eval "js"] [--wait 1500] [--settle 800] [--scheme dark] [--reduced-motion] [--no-webgl] [--log]
// 해시에 freeze=1 이 있으면 --wait 대신 페이지가 준비됐다는 표시(html[data-ready="1"])를 기다린다.
// 콘솔 오류 · 콘솔 경고 · 페이지 오류 · 실패한 요청 · file: 이 아닌 요청이 하나라도 있으면 종료 코드 2 (--log 는 콘솔 출력을 모두 보여 주고 0 으로 끝낸다).
import { chromium } from 'playwright-core';
import { resolve } from 'node:path';
import { GPU_ARGS, NO_WEBGL_ARGS, watch, ready } from './browser.mjs';

const [html, out, ...rest] = process.argv.slice(2);
if (!html || !out) { console.error('사용법: node tools/shot.mjs <html> <out.png> [옵션]'); process.exit(1); }
const opt = (name, fallback = null) => (rest.includes(name) ? rest[rest.indexOf(name) + 1] : fallback);
const [width, height] = opt('--size', '1440x900').split('x').map(Number);

const browser = await chromium.launch({ channel: 'chrome', headless: true, args: rest.includes('--no-webgl') ? NO_WEBGL_ARGS : GPU_ARGS });
const context = await browser.newContext({
  viewport: { width, height },
  deviceScaleFactor: Number(opt('--dpr', '1')),
  locale: opt('--lang', 'ko-KR'),
  colorScheme: opt('--scheme', 'dark'),
  reducedMotion: rest.includes('--reduced-motion') ? 'reduce' : 'no-preference',
});
const page = await context.newPage();
const problems = watch(page, [], { all: rest.includes('--log') });
const hash = opt('--hash');
await page.goto(`file://${resolve(html)}${hash ? `#${hash}` : ''}`);
if (hash && /(^|&)freeze=1/.test(hash)) await ready(page, problems);
else await page.waitForTimeout(Number(opt('--wait', '1500')));
const js = opt('--eval');
if (js) {
  const value = await page.evaluate(js);
  if (value !== undefined) console.log(JSON.stringify(value));
  await page.waitForTimeout(Number(opt('--settle', '800')));
}
await page.screenshot({ path: resolve(out) });
await browser.close();
if (problems.length) { console.log(problems.join('\n')); process.exitCode = rest.includes('--log') ? 0 : 2; }
