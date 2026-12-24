// 프레임 시간 재기: 고정 화면에서 engine.renderFrame 을 frames 번 부르고 한 프레임에 걸린 시간을 잰다.
//   js      = renderFrame 호출만 (레이어 갱신 + 그리기 명령 + 라벨·자막 2D). GPU 가 실제로 그리는 시간은 들어가지 않는다.
//   js+gpu  = 프레임마다 gl.finish() 와 1픽셀 readPixels 로 GPU 가 끝날 때까지 기다린 시간. 실제 화면에서는 이렇게 기다리지 않으므로 위쪽 한계로 본다.
// 헤드리스 Chrome 의 타이머는 0.1ms 단위라 프레임 하나가 아니라 전체 합으로 평균을 낸다. 그리기 호출 수·삼각형·점 개수도 함께 적는다.
// 사용법: node tools/perf.mjs [out/medium.html] [--frames 300] [--size 1440x900] [--dpr 1,2] [--logs 0,7,20.5] [--mode explore|story]
import { chromium } from 'playwright-core';
import { resolve } from 'node:path';
import { GPU_ARGS, watch } from './browser.mjs';

const args = process.argv.slice(2);
const opt = (name, fallback) => (args.includes(name) ? args[args.indexOf(name) + 1] : fallback);
const html = args[0] && !args[0].startsWith('--') ? args[0] : 'out/medium.html';
const frames = Number(opt('--frames', '300'));
const [width, height] = opt('--size', '1440x900').split('x').map(Number);
const dprs = opt('--dpr', '1,2').split(',').map(Number);
const logs = opt('--logs', '0,7,20.5').split(',').map(Number);
const mode = opt('--mode', 'explore');

const browser = await chromium.launch({ channel: 'chrome', headless: true, args: GPU_ARGS });
const rows = [];
let gpu = '';
for (const dpr of dprs) {
  const context = await browser.newContext({ viewport: { width, height }, deviceScaleFactor: dpr, locale: 'ko-KR', timezoneId: 'Asia/Seoul' });
  const page = await context.newPage();
  const problems = watch(page);
  await page.goto(`file://${resolve(html)}#mode=${mode}&log=${logs[0]}&freeze=1`);
  await page.waitForFunction(() => document.documentElement.dataset.ready === '1');
  for (const log of logs) {
    const r = await page.evaluate(({ log, frames, mode }) => {
      const { app } = window.__voyage, engine = app.engine, gl = engine.renderer.getContext(), px = new Uint8Array(4);
      const run = (wait) => {
        const t0 = performance.now();
        for (let i = 0; i < frames; i++) {
          // 스토리 모드에서는 전체 스토리를 훑고, 탐색 모드에서는 시간만 흐른다(줄의 글자가 흐른다).
          if (mode === 'story') window.__voyage.renderFrame((i / frames) * window.__voyage.storyDuration); else engine.renderFrame(i / 60);
          if (wait) { gl.finish(); gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px); }
        }
        return (performance.now() - t0) / frames;
      };
      if (mode !== 'story') engine.setView(log);
      run(false); // 데우기 (셰이더 컴파일·글자 폭 캐시)
      const js = run(false), full = run(true);
      const info = engine.renderer.info.render;
      return { js, full, calls: info.calls, triangles: info.triangles, points: info.points, lines: info.lines, buffer: `${gl.drawingBufferWidth}x${gl.drawingBufferHeight}`, gpu: engine.gpu, quality: engine.quality };
    }, { log, frames, mode });
    gpu = r.gpu;
    rows.push({ dpr, log: mode === 'story' ? '(story)' : log, ...r });
    if (mode === 'story') break;
  }
  if (problems.length) { console.log(problems.join('\n')); process.exitCode = 2; }
  await context.close();
}
await browser.close();
console.log(`${html} · ${width}x${height} · ${frames} frames · ${mode} · GPU: ${gpu}`);
console.log('dpr  log     buffer      js ms/frame  js+gpu ms/frame  draw calls  triangles  points  lines');
for (const r of rows) console.log(`${String(r.dpr).padEnd(4)} ${String(r.log).padEnd(7)} ${r.buffer.padEnd(11)} ${r.js.toFixed(2).padStart(11)}  ${r.full.toFixed(2).padStart(15)}  ${String(r.calls).padStart(10)}  ${String(r.triangles).padStart(9)}  ${String(r.points).padStart(6)}  ${String(r.lines).padStart(5)}`);
