// 엔진·뼈대의 약속을 실제 브라우저에서 확인하는 회귀 점검. 항목마다 새 페이지를 열고, 하나라도 틀리면 종료 코드 1.
// 리뷰에서 나온 문제(항목 이름 뒤의 번호)를 다시 만들지 않으려는 것이다. 모듈을 합친 뒤에도 돌린다.
// 사용법: node tools/contract.mjs [--dir out] [--only 이름,이름] [--list]
//   먼저 네 fixture 를 out/ 에 빌드해 둔다 (pnpm fixtures). --dir 로 다른 빌드 폴더(예: 고치기 전 사본)를 가리킬 수 있다.
import { chromium } from 'playwright-core';
import { resolve, join } from 'node:path';
import { GPU_ARGS, NO_WEBGL_ARGS, watch } from './browser.mjs';

const args = process.argv.slice(2);
const opt = (name, fallback = null) => (args.includes(name) ? args[args.indexOf(name) + 1] : fallback);
const dir = opt('--dir', 'out');
const only = opt('--only')?.split(',') ?? null;
const file = (name) => resolve(join(dir, `${name}.html`));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// 옛 빌드와 새 빌드 모두에서 쓰는 선택자
const SEL = {
  scale: '.shell__scale, .scale',
  tab: (mode) => `.shell__tab[data-mode="${mode}"], .tab[data-mode="${mode}"]`,
  tool: (id) => `.shell__tool[data-panel="${id}"], .icon-btn[data-panel="${id}"]`,
};

let gpu = null, soft = null;
const browserFor = async (noWebgl) => (noWebgl ? (soft ??= await chromium.launch({ channel: 'chrome', headless: true, args: NO_WEBGL_ARGS })) : (gpu ??= await chromium.launch({ channel: 'chrome', headless: true, args: GPU_ARGS })));

// 페이지를 연다. allow: 이 항목이 일부러 일으키는 콘솔 출력(정규식). 그 밖의 경고·오류는 모두 문제로 센다.
async function open(name, hash, { size = [1280, 800], dpr = 1, locale = 'ko-KR', reducedMotion = 'no-preference', noWebgl = false, init = null, wait = true } = {}) {
  const browser = await browserFor(noWebgl);
  const context = await browser.newContext({ viewport: { width: size[0], height: size[1] }, deviceScaleFactor: dpr, locale, timezoneId: 'Asia/Seoul', reducedMotion });
  if (init) await context.addInitScript(init);
  const page = await context.newPage();
  const problems = watch(page);
  await page.goto(`file://${file(name)}#${hash}`);
  if (wait) await page.waitForFunction(() => document.documentElement.dataset.ready === '1', null, { timeout: 8000 }).catch(() => problems.push('[timeout] data-ready'));
  return { page, context, problems, unexpected: (allow = []) => problems.filter((p) => !allow.some((re) => re.test(p))) };
}
// 무대의 두 캔버스에서 밝은 픽셀 수를 세는 함수를 페이지에 심는다 (GL 캔버스는 그린 바로 그 작업 안에서만 읽을 수 있다).
const LIT = `window.__lit = (() => {
  const tmp = document.createElement('canvas'), ctx = tmp.getContext('2d', { willReadFrequently: true });
  return (cv, floor = 40) => { tmp.width = cv.width; tmp.height = cv.height; ctx.drawImage(cv, 0, 0); const d = ctx.getImageData(0, 0, tmp.width, tmp.height).data; let n = 0; for (let i = 0; i < d.length; i += 4) if (d[i + 3] > 0 && d[i] + d[i + 1] + d[i + 2] > floor) n++; return n; };
})();`;

const CHECKS = {
  // ── 격리
  async 'isolation (C1 · ENG-06)'() {
    const { page, unexpected } = await open('medium', 'mode=explore&log=7&freeze=1');
    const r = await page.evaluate(() => {
      const { app } = window.__voyage; let later = 0, frames = 0, threw = 0;
      app.bus.on('view', () => { throw new Error('contract-probe view'); });
      app.bus.on('view', () => later++); app.bus.on('frame', () => frames++);
      for (let i = 0; i < 5; i++) { try { app.engine.setView(7.1 + i * 0.1); app.engine.renderFrame(i / 60); } catch { threw++; } }
      return { later, frames, threw };
    });
    const rest = unexpected([/\[bus view/]);
    return { ok: r.later >= 5 && r.frames >= 5 && r.threw === 0 && rest.length === 0, detail: `뒤의 view 구독자 ${r.later}번 · frame ${r.frames}번 · renderFrame 이 던진 횟수 ${r.threw} · 그 밖의 문제 ${rest.length}` };
  },
  async 'panel-error (C1)'() {
    const { page, unexpected } = await open('medium', 'mode=explore&log=7');
    const side = await page.evaluate(() => {
      const { app } = window.__voyage; let threw = false;
      app.ui.registerPanel({ id: 'probe', title: () => 'Probe', render() { throw new Error('contract-probe render'); } });
      try { app.ui.openPanel('probe'); } catch { threw = true; }
      const r = { threw, open: app.ui.panelOpen(), note: Boolean(document.querySelector('.panel__error')) };
      try { app.ui.closePanel(); } catch { r.threw = true; }
      return r;
    });
    // 모드 화면의 render 가 던질 때: 탭·모드·화면이 서로 어긋나지 않고, 다른 탭으로 나갈 수 있다
    await page.evaluate(() => window.__voyage.app.ui.registerPanel({ id: 'data', size: 'full', title: () => 'Data', render() { throw new Error('contract-probe render'); } }));
    await page.click(SEL.tab('data')).catch(() => {});
    const full = await page.evaluate(() => ({ mode: window.__voyage.app.settings.get('mode'), attr: document.documentElement.dataset.mode ?? document.getElementById('app').dataset.mode, open: window.__voyage.app.ui.panelOpen(), note: Boolean(document.querySelector('.panel__error')) }));
    await page.click(SEL.tab('explore')).catch(() => {});
    const back = await page.evaluate(() => ({ mode: window.__voyage.app.settings.get('mode'), open: window.__voyage.app.ui.panelOpen(), running: window.__voyage.app.engine.running }));
    const rest = unexpected([/\[panel (probe|data)\]/]);
    const ok = !side.threw && side.open === 'probe' && side.note && full.mode === 'data' && full.attr === 'data' && full.open === 'data' && full.note && back.mode === 'explore' && back.open === null && back.running && rest.length === 0;
    return { ok, detail: `서랍: 던짐=${side.threw} 열림=${side.open} 안내=${side.note} · 모드 화면: mode=${full.mode} 표시=${full.attr} 열림=${full.open} 안내=${full.note} · 돌아옴: ${back.mode}/${back.open} · 그 밖의 문제 ${rest.length}` };
  },
  async 'label-validation (C4)'() {
    const { page, unexpected } = await open('medium', 'mode=explore&log=0&freeze=1');
    const r = await page.evaluate(() => {
      const { app } = window.__voyage, e = app.engine; let frames = 0, threw = 0;
      const rec = e.layers.records.find((x) => x.layer.id === 'desk'), original = rec.layer.labels;
      rec.layer.labels = (frame) => [...(original(frame) ?? []), { text: 'no position', pos: null }, { text: 42, pos: [0, 0, 0] }, { text: 'nan', pos: [NaN, 0, 0] }, null];
      app.bus.on('frame', () => frames++);
      for (let i = 0; i < 3; i++) { try { e.renderFrame(i / 60); } catch { threw++; } }
      return { frames, threw, shown: e.labels.shown() };
    });
    const rest = unexpected([/\[labels? desk\]/]);
    return { ok: r.threw === 0 && r.frames === 3 && r.shown >= 1 && rest.length === 0, detail: `던진 횟수 ${r.threw} · frame ${r.frames}/3 · 보이는 라벨 ${r.shown} · 그 밖의 문제 ${rest.length}` };
  },
  async 'label-cap (C13)'() {
    const { page, unexpected } = await open('medium', 'mode=explore&log=0&freeze=1', { init: `window.__texts = []; { const f = CanvasRenderingContext2D.prototype.fillText; CanvasRenderingContext2D.prototype.fillText = function (t, ...a) { window.__texts.push(String(t)); return f.call(this, t, ...a); }; }` });
    const r = await page.evaluate(() => {
      const { app } = window.__voyage, e = app.engine;
      const rec = e.layers.records.find((x) => x.layer.id === 'desk'), original = rec.layer.labels;
      const own = new Set((original(e.frame) ?? []).flatMap((l) => [l.text, l.sub]));
      window.__texts.length = 0; e.renderFrame(0); const before = new Set(window.__texts);
      // 책상 레이어가 우선순위 낮은 라벨 200개를 화면 가득 낸다
      rec.layer.labels = () => Array.from({ length: 200 }, (_, i) => ({ text: `filler ${i}`, pos: [((i % 20) - 10) * 0.045, 0, (Math.floor(i / 20) - 5) * 0.06], priority: 0 }));
      window.__texts.length = 0; e.renderFrame(0); const after = new Set(window.__texts);
      return { lost: [...before].filter((t) => !after.has(t) && !own.has(t)), fillers: [...after].filter((t) => t.startsWith('filler')).length, before: before.size };
    });
    const rest = unexpected([/\[labels desk\] more than/]);
    return { ok: r.lost.length === 0 && r.fillers > 0 && r.before > 0 && rest.length === 0, detail: `다른 레이어의 라벨 가운데 사라진 것 ${r.lost.length}개${r.lost.length ? ` (${r.lost.slice(0, 3).join(' / ')})` : ''} · 채운 라벨 ${r.fillers}개 그려짐 · 그 밖의 문제 ${rest.length}` };
  },
  async 'director-state (C11)'() {
    const { page, unexpected } = await open('medium', 'mode=story&slide=total&freeze=1');
    const r = await page.evaluate(() => {
      const { app } = window.__voyage, e = app.engine;
      const rec = e.layers.records.find((x) => x.layer.id === 'desk'), update = rec.layer.update;
      rec.layer.update = (frame) => { app.director.state(0.5); update?.(frame); }; // 프레임 도중에 다른 시각을 들여다본다
      e.renderFrame(app.director.time);
      return { id: e.frame.story?.id, live: app.director.timeline.slides[app.director.index].id };
    });
    return { ok: r.id === 'total' && unexpected().length === 0, detail: `frame.story.id=${r.id} (그리는 슬라이드 ${r.live})` };
  },
  // ── 패널
  async 'panel-focus (C7)'() {
    const { page, unexpected } = await open('medium', 'mode=explore&log=7&lang=en');
    await page.click(SEL.tool('settings'));
    await page.focus('.panel select[data-key="distance"]');
    await page.selectOption('.panel select[data-key="distance"]', 'mi');
    const a = await page.evaluate(() => ({ key: document.activeElement?.dataset?.key ?? document.activeElement?.tagName, connected: document.activeElement?.isConnected }));
    // 긴 패널의 스크롤 위치도 남는다
    await page.evaluate(() => {
      const { app } = window.__voyage;
      app.ui.registerPanel({ id: 'probe', title: () => 'Probe', render(body) { for (let i = 0; i < 80; i++) { const b = document.createElement('button'); b.textContent = `row ${i}`; b.dataset.key = `row${i}`; b.style.display = 'block'; b.style.margin = '12px 0'; body.append(b); } } });
      app.ui.openPanel('probe');
      const panel = document.querySelector('.panel[data-panel="probe"], .panel'); panel.scrollTop = 600; panel.querySelector('[data-key="row30"]').focus({ preventScroll: true });
      app.settings.set('lang', 'ko');
    });
    const b = await page.evaluate(() => ({ key: document.activeElement?.dataset?.key ?? document.activeElement?.tagName, scroll: (document.querySelector('.panel[data-panel="probe"], .panel')).scrollTop }));
    return { ok: a.key === 'distance' && a.connected && b.key === 'row30' && b.scroll >= 590 && unexpected().length === 0, detail: `단위를 바꾼 뒤 포커스=${a.key} · 언어를 바꾼 뒤 포커스=${b.key} 스크롤=${b.scroll}` };
  },
  async 'drawer-over-mode (C8)'() {
    const { page, unexpected } = await open('medium', 'mode=explore&log=7');
    await page.click(SEL.tab('passport'));
    const r = await page.evaluate(() => {
      const { app } = window.__voyage, out = {};
      app.ui.openPanel('share'); out.top = app.ui.panelOpen();
      app.ui.closePanel(); out.afterClose = app.ui.panelOpen(); out.mode = app.settings.get('mode');
      return out;
    });
    await page.click(SEL.tab('passport'));
    const again = await page.evaluate(() => window.__voyage.app.ui.panelOpen());
    return { ok: r.top === 'share' && r.afterClose === 'passport' && r.mode === 'passport' && again === 'passport' && unexpected().length === 0, detail: `서랍=${r.top} → 닫은 뒤=${r.afterClose} (mode=${r.mode}) → 탭 다시 누름=${again}` };
  },
  async 'no-webgl (ENG-07)'() {
    const { page, unexpected } = await open('medium', '', { noWebgl: true });
    const boot = await page.evaluate(() => ({ webgl: document.documentElement.dataset.webgl, open: window.__voyage.app.ui.panelOpen(), ok: window.__voyage.app.engine?.ok ?? false }));
    const click = (sel) => page.click(sel, { timeout: 1500 }).catch(() => {});
    await page.keyboard.press('Escape');
    await click('.panel__close');
    await click(SEL.tab('data'));
    const data = await page.evaluate(() => window.__voyage.app.ui.panelOpen());
    await click(SEL.tab('rank'));
    const rank = await page.evaluate(() => window.__voyage.app.ui.panelOpen());
    await click(SEL.tab('explore'));
    const scene = await page.evaluate(() => ({ open: window.__voyage.app.ui.panelOpen(), mode: window.__voyage.app.settings.get('mode') }));
    const rest = unexpected();
    return { ok: boot.webgl === '0' && !boot.ok && boot.open === 'data' && data === 'data' && rank === 'rank' && scene.open !== null && rest.length === 0, detail: `부팅=${boot.open} · 닫기 시도 뒤 데이터 탭=${data} · 랭킹 탭=${rank} · 탐색 탭을 눌러도 화면이 남는다=${scene.open} · 문제 ${rest.length}${rest.length ? ` ${rest[0]}` : ''}` };
  },
  // ── 그리기
  async 'resize-frame (ENG-01)'() {
    const { page, unexpected } = await open('medium', 'mode=explore&log=7', { size: [1200, 800], init: LIT });
    await sleep(3200); // 처음의 이동이 끝나 쉬는 상태에서 잰다
    await page.evaluate(() => {
      const stage = document.getElementById('stage'), [gl, overlay] = stage.querySelectorAll('canvas');
      window.__seen = [];
      new ResizeObserver(() => window.__seen.push([window.__lit(gl), window.__lit(overlay), gl.width])).observe(stage);
    });
    await sleep(200);
    for (const w of [1150, 1100, 1050, 1000, 950]) { await page.setViewportSize({ width: w, height: 800 }); await sleep(120); }
    const seen = (await page.evaluate(() => window.__seen)).slice(1); // 첫 호출은 관찰을 시작할 때의 것
    const blank = seen.filter(([a, b]) => a === 0 || b === 0).length;
    return { ok: seen.length >= 5 && blank === 0 && unexpected().length === 0, detail: `크기를 바꾼 ${seen.length}번 가운데 빈 화면 ${blank}번 (밝은 픽셀 GL/오버레이: ${seen.map(([a, b]) => `${a}/${b}`).join(' ')})` };
  },
  async 'label-font (ENG-02)'() {
    const { page, unexpected } = await open('medium', 'mode=explore&log=7&freeze=1', { size: [360, 640], dpr: 1, init: `window.__fonts = new Set(); { const f = CanvasRenderingContext2D.prototype.fillText; CanvasRenderingContext2D.prototype.fillText = function (...a) { window.__fonts.add(this.font); return f.apply(this, a); }; }` });
    const fonts = await page.evaluate(() => [...window.__fonts]);
    const bad = fonts.filter((f) => /^10px sans-serif$/.test(f));
    return { ok: fonts.length > 0 && bad.length === 0 && fonts.every((f) => /system-ui/.test(f)) && unexpected().length === 0, detail: `360x640@1 에서 쓴 글꼴 ${fonts.length}가지: ${fonts.map((f) => f.split(' system-ui')[0]).join(' | ')}` };
  },
  async 'idle (ENG-04)'() {
    const { page, unexpected } = await open('medium', 'mode=story');
    const count = (ms) => page.evaluate((ms) => new Promise((done) => { let n = 0; const off = window.__voyage.app.bus.on('frame', () => n++); setTimeout(() => { off(); done(n); }, ms); }), ms);
    const playing = await count(1000);
    await page.evaluate(() => window.__voyage.app.director.pause()); await sleep(300);
    const paused = await count(1000);
    await page.evaluate(() => window.__voyage.app.settings.set('mode', 'data')); await sleep(300);
    const covered = await count(1000);
    await page.evaluate(() => { const { app } = window.__voyage; app.settings.set('reducedMotion', true); app.settings.set('mode', 'explore'); }); await sleep(600);
    const still = await count(1000);
    await page.evaluate(() => window.__voyage.app.settings.set('reducedMotion', false)); await sleep(100);
    const flowing = await count(1000); // 줄의 글자가 흐른다: 계속 그려야 한다
    await page.evaluate(() => window.__voyage.app.settings.set('reducedMotion', true)); await sleep(300);
    const [, woke] = await Promise.all([page.evaluate(() => { window.__voyage.app.settings.set('reducedMotion', false); window.__voyage.app.engine.zoomBy(1); }), count(600)]);
    const ok = playing > 40 && paused <= 2 && covered <= 2 && still <= 2 && flowing > 40 && woke > 20 && unexpected().length === 0;
    return { ok, detail: `1초 동안 그린 프레임 — 재생 중 ${playing} · 멈춤 ${paused} · 데이터 화면이 가림 ${covered} · 탐색(움직임 줄이기, 가만히) ${still} · 탐색(줄이 흐름) ${flowing} · 다시 움직이면 0.6초에 ${woke}` };
  },
  async 'captions-vs-labels (ENG-05)'() {
    const { page, unexpected } = await open('huge', 'mode=story&lang=en&freeze=1', { size: [1440, 900] });
    const r = await page.evaluate(() => {
      const { app, storyDuration } = window.__voyage, e = app.engine;
      if (!e.labels.list) return null;
      let frames = 0, overlapped = 0, withBoth = 0, first = null;
      for (let t = 0; t <= storyDuration; t += 0.2) {
        app.director.seek(t); e.renderFrame(t); frames++;
        const boxes = e.labels.blockers.filter((b) => b.active).map((b) => ({ x: b.x / e.dpr, y: b.y / e.dpr, w: b.w / e.dpr, h: b.h / e.dpr }));
        const labels = e.labels.list();
        if (boxes.length && labels.length) withBoth++;
        const hit = labels.find((l) => boxes.some((b) => l.rect.x < b.x + b.w && l.rect.x + l.rect.w > b.x && l.rect.y < b.y + b.h && l.rect.y + l.rect.h > b.y));
        if (hit) { overlapped++; first ??= `${t.toFixed(1)}s "${hit.label.text}"`; }
      }
      return { frames, overlapped, withBoth, first };
    });
    if (!r) return { ok: false, detail: '이 빌드에는 engine.labels.list 가 없다 (자막 상자를 라벨 배치에 알리지 않는 빌드)' };
    return { ok: r.overlapped === 0 && r.withBoth > 10 && unexpected().length === 0, detail: `${r.frames}프레임 가운데 라벨이 자막 상자와 겹친 프레임 ${r.overlapped}${r.first ? ` (처음: ${r.first})` : ''} · 자막과 라벨이 함께 있던 프레임 ${r.withBoth}` };
  },
  async 'coverage (ENG-09)'() {
    const { page, unexpected } = await open('medium', 'mode=explore&log=0&freeze=1', { size: [1440, 900], init: LIT });
    const r = await page.evaluate(() => {
      const e = window.__voyage.app.engine, gl = document.querySelector('#stage canvas'), out = [];
      for (let log = -0.5; log <= 26.7001; log += 0.25) { e.setView(log); e.renderFrame(0); out.push([log, (window.__lit(gl, 30) / (gl.width * gl.height)) * 100]); }
      return out;
    });
    const low = r.filter(([, p]) => p < 0.2), min = r.reduce((a, b) => (b[1] < a[1] ? b : a));
    return { ok: low.length === 0 && unexpected().length === 0, detail: `배율 ${r.length}곳 가운데 밝은 픽셀 0.2% 미만 ${low.length}곳 · 가장 어두운 곳 log ${min[0].toFixed(2)} = ${min[1].toFixed(3)}% · log 18.75~19.75: ${r.filter(([l]) => l >= 18.75 && l <= 19.75).map(([, p]) => p.toFixed(2)).join(' ')}` };
  },
  async 'dpr-change (ENG-10)'() {
    const { page, context, unexpected } = await open('medium', 'mode=explore&log=7');
    const cdp = await context.newCDPSession(page);
    await cdp.send('Emulation.setDeviceMetricsOverride', { width: 1280, height: 800, deviceScaleFactor: 2, mobile: false });
    await sleep(500);
    const r = await page.evaluate(() => ({ dpr: window.devicePixelRatio, engine: window.__voyage.app.engine.dpr, width: document.querySelector('#stage canvas').width, css: document.getElementById('stage').clientWidth }));
    return { ok: r.dpr === 2 && r.engine === 2 && r.width === r.css * 2 && unexpected().length === 0, detail: `devicePixelRatio ${r.dpr} · engine.dpr ${r.engine} · 캔버스 폭 ${r.width} (CSS ${r.css})` };
  },
  async 'canvas-sizes (ENG-11)'() {
    const out = [];
    for (const [w, h, dpr, hash] of [[1441, 901, 1.5, ''], [1367, 769, 1.1, ''], [375, 667, 3, '&q=low'], [1280, 800, 2, '']]) {
      const { page, context } = await open('medium', `mode=explore&log=7&freeze=1${hash}`, { size: [w, h], dpr });
      const r = await page.evaluate(() => { const [a, b] = document.querySelectorAll('#stage canvas'); return [a.width, a.height, b.width, b.height]; });
      out.push({ at: `${w}x${h}@${dpr}`, r }); await context.close();
    }
    const bad = out.filter(({ r }) => r[0] !== r[2] || r[1] !== r[3]);
    return { ok: bad.length === 0, detail: out.map(({ at, r }) => `${at}: GL ${r[0]}x${r[1]} 오버레이 ${r[2]}x${r[3]}`).join(' · ') };
  },
  async 'console-clean (ENG-12)'() {
    const counts = [];
    for (const name of ['tiny', 'small', 'medium', 'huge']) {
      const { page, context, problems } = await open(name, '');
      await sleep(1200);
      await page.evaluate(() => { const { app } = window.__voyage; app.settings.set('mode', 'explore'); app.engine.setView(20); app.engine.renderFrame(0); app.settings.set('mode', 'data'); app.settings.set('mode', 'rank'); app.settings.set('mode', 'passport'); app.ui.openPanel('settings'); app.ui.openPanel('share'); app.ui.openPanel('export'); });
      await sleep(200);
      counts.push(`${name} ${problems.length}${problems.length ? ` (${problems[0].slice(0, 90)})` : ''}`); await context.close();
    }
    return { ok: counts.every((c) => / 0$/.test(c)), detail: `콘솔 경고·오류 — ${counts.join(' · ')}` };
  },
  async 'context-loss (ENG-15)'() {
    const { page, unexpected } = await open('medium', 'mode=explore&log=7&freeze=1', { init: LIT });
    const r = await page.evaluate(async () => {
      const { app } = window.__voyage, e = app.engine, gl = e.renderer.getContext(), ext = gl.getExtension('WEBGL_lose_context');
      const events = []; let frames = 0;
      app.bus.on('context', (x) => events.push(x.lost ? 'lost' : 'restored')); app.bus.on('frame', () => frames++);
      const wait = (ms) => new Promise((r) => setTimeout(r, ms));
      ext.loseContext(); await wait(150);
      const during = frames; e.renderFrame(0); const whileLost = frames - during; const lostFlag = e.contextLost;
      ext.restoreContext(); await wait(400);
      return { events, whileLost, lostFlag, after: frames - during - whileLost, calls: e.renderer.info.render.calls };
    });
    return { ok: r.events.join() === 'lost,restored' && r.lostFlag === true && r.whileLost === 0 && r.after >= 1 && r.calls > 0 && unexpected([/WebGL: CONTEXT_LOST|THREE\.WebGLRenderer: Context (Lost|Restored)/]).length === 0, detail: `이벤트 ${r.events.join('→') || '없음'} · 잃은 동안 그린 프레임 ${r.whileLost} · 되찾은 뒤 저절로 그린 프레임 ${r.after} (그리기 호출 ${r.calls})` };
  },
  async 'malformed-hash (ENG-17)'() {
    const { page, unexpected } = await open('medium', 'lang=%E0%A4%A&mode=explore&log=7&freeze=1');
    const r = await page.evaluate(() => ({ ready: document.documentElement.dataset.ready, voyage: Boolean(window.__voyage), mode: window.__voyage?.app.settings.get('mode'), ui: document.getElementById('ui').childElementCount }));
    return { ok: r.ready === '1' && r.voyage && r.mode === 'explore' && r.ui > 0 && unexpected().length === 0, detail: `ready=${r.ready} __voyage=${r.voyage} mode=${r.mode}` };
  },
  async 'allocations (ENG-18)'() {
    // 표본 힙 프로파일러(수집된 객체 포함)로 renderFrame 한 번에 새로 잡는 바이트를 잰다 (medium, 1440x900).
    // 0 은 될 수 없다: three.js 의 정렬·유니폼 올리기와 V8 의 실수 상자, 보기 배율이 바뀔 때의 눈금 글자가 남는다 (SPEC A.3 의 예산).
    const out = [];
    // 데우기: 캐시·풀이 다 차고 V8 이 컴파일을 마친 뒤에 잰다. 스토리는 레이어 하나가 한 바퀴(1200장)의 일부에서만 그려지므로 네 바퀴를 돈다
    // (한 바퀴 남짓이면 아직 인터프리터가 도는 레이어의 실수 상자가 1.4 kB 쯤 더해진다).
    for (const [label, hash, body, budget, warm] of [
      ['탐색(가만히)', 'mode=explore&log=7&freeze=1', 'e.renderFrame(i / 60);', 3072, 1500],
      ['탐색(확대 중)', 'mode=explore&log=7&freeze=1', 'e.setView(1 + (i % 600) / 30); e.renderFrame(i / 60);', 6144, 1500],
      ['스토리', 'mode=story&freeze=1', 'app.director.seek((i % 1200) / 1200 * d); e.renderFrame(i / 60);', 5632, 4800],
    ]) {
      const { page, context } = await open('medium', hash, { size: [1440, 900] });
      const cdp = await context.newCDPSession(page);
      const run = (n) => page.evaluate(`(() => { const { app, storyDuration: d } = window.__voyage, e = app.engine; for (let i = 0; i < ${n}; i++) { ${body} } })()`);
      await run(warm);
      await cdp.send('HeapProfiler.enable');
      await cdp.send('HeapProfiler.startSampling', { samplingInterval: 256, includeObjectsCollectedByMajorGC: true, includeObjectsCollectedByMinorGC: true });
      const N = 3000; await run(N);
      const { profile } = await cdp.send('HeapProfiler.stopSampling');
      let total = 0; const walk = (n) => { total += n.selfSize; n.children.forEach(walk); }; walk(profile.head);
      out.push([label, total / N, budget]); await context.close();
    }
    return { ok: out.every(([, b, max]) => b <= max), detail: out.map(([l, b, max]) => `${l} ${Math.round(b)} B/프레임 (예산 ${max})`).join(' · ') };
  },
  async 'reduced-motion (ENG-19 · C16 · C15)'() {
    const { page, unexpected } = await open('medium', 'mode=explore&log=7&rm=1');
    const r = await page.evaluate(async () => {
      const { app } = window.__voyage, e = app.engine;
      const style = document.createElement('style'); style.textContent = '.probe__lead { text-align: center; transition: opacity 1s; animation: probe-spin 1s infinite; } @keyframes probe-spin { to { opacity: 0.5; } }'; document.head.append(style);
      const p = document.createElement('p'); p.className = 'probe__lead'; document.getElementById('ui').append(p);
      const cs = getComputedStyle(p), from = e.view.log;
      e.zoomBy(2);
      await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
      return { rm: document.documentElement.dataset.rm ?? null, align: cs.textAlign, transition: parseFloat(cs.transitionDuration), animation: parseFloat(cs.animationDuration), from, to: e.view.log };
    });
    const ok = r.rm === '1' && r.align === 'center' && r.transition < 0.01 && r.animation < 0.01 && Math.abs(r.to - (r.from + 2)) < 0.001 && unexpected().length === 0;
    return { ok, detail: `html[data-rm]=${r.rm} · 모듈 CSS 의 text-align=${r.align} · transition ${r.transition}s animation ${r.animation}s · zoomBy(2) 두 프레임 뒤 ${r.from.toFixed(2)} → ${r.to.toFixed(2)}` };
  },
  async 'dispose (ENG-20)'() {
    const { page, unexpected } = await open('medium', 'mode=explore&log=7');
    await sleep(300);
    await page.evaluate(() => { const { app } = window.__voyage; window.__after = 0; app.engine.dispose(); app.bus.on('frame', () => window.__after++); });
    await page.setViewportSize({ width: 1100, height: 700 }); await sleep(300);
    const r = await page.evaluate(() => {
      const { app } = window.__voyage, e = app.engine; let threw = false;
      try { e.renderFrame(0); e.requestRender(); e.resize(); e.start(); app.settings.set('quality', 'low'); app.settings.set('mode', 'story'); } catch { threw = true; }
      return { after: window.__after, threw, disposed: e.disposed, running: e.running, programs: e.renderer.info.programs?.length ?? 0, geometries: e.renderer.info.memory.geometries };
    });
    await sleep(200);
    const late = await page.evaluate(() => window.__after);
    return { ok: late === 0 && !r.threw && r.disposed === true && !r.running && r.programs === 0 && r.geometries === 0 && unexpected().length === 0, detail: `dispose 뒤 그린 프레임 ${late} · 던짐=${r.threw} · 남은 셰이더 프로그램 ${r.programs} · 지오메트리 ${r.geometries}` };
  },
  // ── 접근성
  async 'scale-readout (ENG-13)'() {
    const { page, unexpected } = await open('medium', 'mode=explore&log=7&lang=en');
    const r = await page.evaluate(async (sel) => {
      const { app } = window.__voyage, node = document.querySelector(sel), live = document.getElementById('live');
      let liveChanges = 0; new MutationObserver(() => liveChanges++).observe(live, { childList: true, characterData: true, subtree: true });
      let readoutChanges = 0; new MutationObserver(() => readoutChanges++).observe(node, { childList: true, characterData: true, subtree: true });
      app.engine.setView(9, { animate: true, duration: 1.2 });
      await new Promise((r) => setTimeout(r, 2300));
      return { tag: node.tagName, attr: node.getAttribute('aria-live'), readoutChanges, liveChanges, spoken: live.textContent, text: node.textContent };
    }, SEL.scale);
    return { ok: r.attr === 'off' && r.readoutChanges > 3 && r.liveChanges >= 1 && r.liveChanges <= 2 && r.spoken.length > 0 && unexpected().length === 0, detail: `<${r.tag.toLowerCase()} aria-live=${r.attr}> · 이동 중 눈금 글자 ${r.readoutChanges}번 바뀜 · 낭독 영역은 ${r.liveChanges}번 ("${r.spoken}")` };
  },
  async 'rail-keyboard (ENG-14)'() {
    const { page, unexpected } = await open('medium', 'mode=story&slide=intro&rm=1');
    const story = await page.evaluate(() => { const s = document.querySelector('[role="slider"]'); return { tab: s.tabIndex, disabled: s.getAttribute('aria-disabled') }; });
    await page.click(SEL.tab('explore'));
    await page.evaluate(() => window.__voyage.app.engine.setView(3));
    const explore = await page.evaluate(() => { const s = document.querySelector('[role="slider"]'); s.focus(); return { tab: s.tabIndex, disabled: s.getAttribute('aria-disabled'), focused: document.activeElement === s }; });
    const log = () => page.evaluate(() => window.__voyage.app.engine.view.log);
    await page.keyboard.press('PageUp'); await sleep(150); const up = await log();
    await page.keyboard.press('PageDown'); await sleep(150); const down = await log();
    await page.keyboard.press('ArrowUp'); await sleep(150); const arrow = await log();
    const ok = story.tab === -1 && story.disabled === 'true' && explore.tab === 0 && explore.disabled !== 'true' && explore.focused && Math.abs(up - 4) < 0.01 && Math.abs(down - 3) < 0.01 && Math.abs(arrow - 3.25) < 0.01 && unexpected().length === 0;
    return { ok, detail: `스토리: tabindex ${story.tab} aria-disabled ${story.disabled} · 탐색: tabindex ${explore.tab} · PageUp 3 → ${up.toFixed(2)} · PageDown → ${down.toFixed(2)} · ArrowUp → ${arrow.toFixed(2)}` };
  },
  async 'story-controls (이전·다음 단추, 빈칸, 오른쪽 단추)'() {
    const { page, unexpected } = await open('medium', 'mode=story&lang=en&slide=books&rm=1', { locale: 'en-US' });
    const at = () => page.evaluate(() => { const d = window.__voyage.app.director; return { id: d.timeline.slides[d.index].id, playing: d.playing }; });
    await page.evaluate(() => window.__voyage.app.director.pause());
    const start = await at();
    // 이름으로 찾을 수 있고 Tab 이 닿는 진짜 단추
    const next = page.getByRole('button', { name: 'Next slide' }), prev = page.getByRole('button', { name: 'Previous slide' });
    await next.click(); const forward = await at();
    await prev.focus(); await page.keyboard.press('Enter'); await page.keyboard.press('Enter'); const back = await at();
    const tabbable = await page.evaluate(() => [...document.querySelectorAll('.shell__step')].every((b) => b.tabIndex === 0 && b.offsetWidth >= 32 && b.title));
    // 오른쪽 단추는 아무것도 넘기지 않는다
    await page.mouse.click(700, 300, { button: 'right' }); await sleep(120); const right = await at();
    await page.mouse.click(700, 300); await sleep(120); const left = await at();
    // 탭을 눌러 이야기로 돌아온 뒤의 빈칸은 재생이다 (초점은 이미 고른 탭에 있다)
    await page.click(SEL.tab('explore')); const hidden = await next.isHidden(); await page.click(SEL.tab('story')); await page.evaluate(() => window.__voyage.app.director.pause());
    await page.keyboard.press('Space'); await sleep(80); const space = await at();
    await page.keyboard.press('Space'); await sleep(80); const again = await at();
    // 다른 단추 위의 빈칸은 그 단추를 누른다
    await next.focus(); const before = await at(); await page.keyboard.press('Space'); await sleep(80); const onNext = await at();
    const ids = await page.evaluate(() => window.__voyage.app.director.timeline.slides.map((s) => s.id)), i = ids.indexOf('books');
    const ok = start.id === 'books' && forward.id === ids[i + 1] && back.id === ids[i - 1] && tabbable && right.id === back.id && left.id === ids[i] && hidden && space.playing && !again.playing && onNext.id === ids[ids.indexOf(before.id) + 1] && !onNext.playing && unexpected().length === 0;
    return { ok, detail: `books → 다음 ${forward.id} → 이전 두 번 ${back.id} · 오른쪽 단추 뒤 ${right.id} · 왼쪽 단추 뒤 ${left.id} · 탐색에서는 숨는다 ${hidden} · 탭 위의 빈칸 재생 ${space.playing} → ${again.playing} · 단추 위의 빈칸 ${before.id} → ${onNext.id}` };
  },
  async 'context-lost (멈춤 · 안내 · 복구)'() {
    const { page, unexpected } = await open('medium', 'mode=story&lang=en', { locale: 'en-US' });
    await page.evaluate(() => { const { app } = window.__voyage; app.director.play(); window.__gl = app.dom.gl.getContext('webgl2').getExtension('WEBGL_lose_context'); window.__gl.loseContext(); });
    await sleep(300);
    const look = () => page.evaluate(() => { const n = document.querySelector('.tv-note'), st = document.querySelector('.tv-stage'); return { playing: window.__voyage.app.director.playing, note: n.hidden ? '' : n.textContent, canvases: [...st.querySelectorAll('canvas')].map((c) => getComputedStyle(c).visibility), bg: getComputedStyle(st).backgroundColor, spoken: document.getElementById('live').textContent }; });
    const lost = await look();
    await page.setViewportSize({ width: 900, height: 700 }); await sleep(250);
    const resized = await look();
    await page.click(SEL.tab('data')); const data = await page.evaluate(() => document.querySelector('.panel--full')?.dataset.panel); await page.click(SEL.tab('story'));
    await page.evaluate(() => window.__gl.restoreContext()); await sleep(500);
    const back = await look(), size = await page.evaluate(() => [window.__voyage.app.dom.gl.width, window.__voyage.app.dom.gl.height]);
    const dark = (v) => v.bg === 'rgb(5, 6, 10)' && v.canvases.every((x) => x === 'hidden');
    const ok = !lost.playing && /3D/.test(lost.note) && lost.spoken === lost.note && dark(lost) && dark(resized) && resized.note === lost.note && data === 'data' && back.note === '' && back.canvases.every((x) => x === 'visible') && size.join() === '900,700' && unexpected([/CONTEXT_LOST|Context Lost|Context Restored|context lost/i]).length === 0;
    return { ok, detail: `잃은 뒤 재생 ${lost.playing} · 안내 "${lost.note}" · 캔버스 ${lost.canvases.join()} · 바탕 ${resized.bg} · 데이터 화면 ${data} · 돌아온 뒤 캔버스 ${size.join('x')} · 안내 "${back.note}" · ${unexpected([/CONTEXT_LOST|Context Lost|Context Restored|context lost/i]).join(' | ').slice(0, 200)}` };
  },
  async 'low-window (목록 · 안내 · 자막이 위쪽 막대를 침범하지 않는다)'() {
    const bad = [], sizes = [[568, 320], [640, 360], [720, 400], [480, 300], [320, 256]];
    for (const size of sizes) {
      const { page, context, unexpected } = await open('medium', 'mode=explore&log=7.1&lang=en&rm=1', { size, locale: 'en-US' });
      for (const [button, box] of [['.explore__jump', '.explore__menu:not([hidden])'], ['.explore__inview', '.explore__menu:not([hidden])'], ['.explore__help', '.explore__hint']]) {
        await page.click(button); await sleep(60);
        const r = await page.evaluate((sel) => { const q = (n) => { const b = n.getBoundingClientRect(); return { x: b.left, y: b.top, r: b.right, b: b.bottom }; }, shown = (n) => n && getComputedStyle(n).visibility === 'visible' && n.getClientRects().length; const scale = document.querySelector('.shell__scale'), read = document.querySelector('.explore__readout'), node = document.querySelector(sel); return { bar: q(document.querySelector('.shell__bar')), box: q(node), dock: q(document.querySelector('.explore')), over: [scale, read].filter((n) => shown(n) && q(n).b > q(node).y + 1 && q(n).y < q(node).b && q(n).x < q(node).r).map((n) => n.className) }; }, box);
        if (r.box.y < r.bar.b - 1 || r.box.b > r.dock.y + 1 || r.over.length) bad.push(`${size.join('x')} ${button} y ${Math.round(r.box.y)}–${Math.round(r.box.b)} (막대 ${r.bar.b}, 단추 ${Math.round(r.dock.y)}) ${r.over}`);
        await page.keyboard.press('Escape'); await sleep(60);
        if (button === '.explore__help' && await page.isVisible('.explore__hint')) await page.click(button);
      }
      bad.push(...unexpected()); await context.close();
    }
    return { ok: bad.length === 0, detail: bad.length ? bad.join(' · ').slice(0, 600) : `${sizes.map((s) => s.join('x')).join(' ')}: 목록 둘과 안내가 막대와 단추 사이에 든다` };
  },
  async 'summary-phone (요약 카드가 무대를 다 쓴다)'() {
    const { page, unexpected } = await open('medium', 'mode=story&slide=summary&lang=en&rm=1&freeze=1', { size: [390, 844], dpr: 2, locale: 'en-US' });
    const r = await page.evaluate(() => {
      const { app } = window.__voyage, ctx = app.engine.overlay.ctx, seen = [], own = ctx.drawImage;
      ctx.drawImage = (...a) => { if (a[0]?.width === 1080 && a.length >= 5) seen.push({ w: a[a.length - 2], h: a[a.length - 1], y: a[a.length - 3], src: [a[0].width, a[0].height] }); own.apply(ctx, a); };
      window.__voyage.renderFrame(app.director.time); ctx.drawImage = own;
      const row = document.querySelector('.story__actions').getBoundingClientRect(), css = (n) => getComputedStyle(document.querySelector(n));
      return { card: seen[0], dpr: app.engine.overlay.dpr, row: { y: row.top, b: row.bottom }, tab: document.querySelector('.shell__tabs').getBoundingClientRect().top, scale: css('.shell__scale').visibility, rail: css('.rail').opacity, on: document.querySelector('.story__actions').classList.contains('is-on') };
    });
    const c = r.card && { w: r.card.w / r.dpr, y: r.card.y / r.dpr, b: (r.card.y + r.card.h) / r.dpr };
    const ok = Boolean(c) && c.w >= 340 && c.y >= 55 && c.b <= r.row.y + 1 && r.row.b <= r.tab && r.on && r.scale === 'hidden' && Number(r.rail) < 1 && unexpected().length === 0;
    return { ok, detail: c ? `카드 ${Math.round(c.w)}px 폭(글자 배율 ${(c.w / 1080).toFixed(2)}) · y ${Math.round(c.y)}–${Math.round(c.b)} · 단추 ${Math.round(r.row.y)}–${Math.round(r.row.b)} · 탭 ${Math.round(r.tab)} · 배율 숫자 ${r.scale} · 레일 ${r.rail}` : '카드를 그리지 않았다' };
  },
  async 'bar (언어 이름이 잘리지 않고, 모드 화면 뒤로 장면이 비치지 않는다)'() {
    const { page, unexpected } = await open('medium', 'mode=explore&log=7&lang=en&rm=1', { size: [1440, 900], locale: 'en-US' });
    const cut = await page.evaluate(() => {
      const sel = document.querySelector('.shell__lang'), ctx = document.createElement('canvas').getContext('2d'), cs = getComputedStyle(sel), was = sel.value, out = [];
      ctx.font = `${cs.fontWeight} ${cs.fontSize} ${cs.fontFamily}`;
      for (const o of sel.options) { sel.value = o.value; const room = sel.clientWidth - parseFloat(cs.paddingLeft) - parseFloat(cs.paddingRight); if (ctx.measureText(o.text).width > room + 1) out.push(`${o.text} (${Math.round(room)}px)`); }
      sel.value = was; return out;
    });
    await page.setViewportSize({ width: 390, height: 844 }); await sleep(150);
    const phone = await page.evaluate(() => { const b = document.querySelector('.shell__lang-short'), sel = document.querySelector('.shell__lang').getBoundingClientRect(); return { text: b.textContent, fits: b.scrollWidth <= b.clientWidth, hit: Math.min(sel.width, sel.height), label: document.querySelector('.shell__lang').getAttribute('aria-label') }; });
    await page.click(SEL.tab('data')); const bar = await page.evaluate(() => { const c = getComputedStyle(document.querySelector('.shell__bar')); return `${c.backgroundColor} ${c.backgroundImage}`; });
    await page.setViewportSize({ width: 320, height: 640 }); await sleep(150);
    const wide = await page.evaluate(() => { const b = document.querySelector('.panel__body'); return b.scrollWidth - b.clientWidth; });
    const ok = cut.length === 0 && phone.text === 'EN' && phone.fits && phone.hit >= 34 && phone.label && bar === 'rgb(5, 6, 10) none' && wide <= 0 && unexpected().length === 0;
    return { ok, detail: `1440px 에서 잘린 이름: ${cut.join(', ') || '없음'} · 390px 표시 "${phone.text}" ${Math.round(phone.hit)}px · 데이터 화면의 막대 ${bar} · 320px 데이터 화면이 옆으로 넘치는 폭 ${wide}px` };
  },
  // ── 모듈 사이의 약속
  async 'facts-rank-events (C9)'() {
    const { page, unexpected } = await open('medium', 'mode=explore&log=0&lang=en&rm=1');
    await sleep(300);
    const f = await page.evaluate(() => {
      const e = window.__voyage.app.engine, item = e.labels.list?.().find((l) => l.label.fact);
      if (!item) return null;
      const box = document.getElementById('stage').getBoundingClientRect(), cx = item.rect.x + item.rect.w / 2, cy = item.rect.y + item.rect.h / 2;
      return { text: item.label.text, layer: item.layerId, picked: e.labels.pick(cx, cy)?.label === item.label, miss: e.labels.pick(3, box.height - 3), x: box.x + cx, y: box.y + cy };
    });
    if (!f) return { ok: false, detail: '설명(fact)이 달린 라벨을 찾지 못했다 (이 빌드에 engine.labels.list / label.fact 가 없다)' };
    await page.mouse.click(f.x, f.y); await sleep(200);
    const card = await page.evaluate(() => { const n = document.querySelector('.explore__fact'); return n && !n.hidden ? n.textContent.trim().slice(0, 60) : null; });
    await page.keyboard.press('Escape');
    const closed = await page.evaluate(() => { const n = document.querySelector('.explore__fact'); return !n || n.hidden; });
    // 랭킹: 동의 전에는 stats 가 없다. 'rank' 이벤트로 알린다. 동의 없이 온 통계는 버린다.
    const rank = await page.evaluate(() => {
      const { app } = window.__voyage, seen = [];
      app.bus.on('rank', (x) => seen.push({ status: x.status, consented: x.consented, has: Boolean(x.stats) }));
      const before = app.rank.stats;
      const standing = { top: 0.12, lo: 0.08, hi: 0.2, basis: 'blend', participants: 321, sample: 300, tokens: app.rank.preview().total, models: [{ model: 'm', share: 1, users: 9 }], asOf: '2026-12-01', minGroup: 5 };
      app.rank.apply({ status: 'ready', consented: false, standing }); const refused = app.rank.stats;
      // 보관된 숫자가 이 리포트의 것이 아니면(다른 사람의 리포트) 스토리 · 카드 · 배지가 읽는 stats 는 비어 있다
      app.rank.apply({ status: 'ready', consented: true, standing: { ...standing, tokens: standing.tokens + 1 } }); const foreign = [app.rank.stats, app.rank.standing?.top];
      app.rank.apply({ status: 'ready', consented: true, standing }); const slides = app.director.timeline.slides.map((s) => s.id);
      return { before, refused, foreign, after: app.rank.stats?.top, seen, slides };
    });
    const mock = await open('medium', 'mode=story&rank=mock&freeze=1&lang=en');
    const m = await mock.page.evaluate(() => { const s = window.__voyage.app.rank.stats; return s && { keys: Object.keys(s).sort().join(','), basis: s.basis }; });
    // 스토리 이벤트: zoom 슬라이드에서 지금 단계의 스탬프가 찍힌다
    const ev = await mock.page.evaluate(() => {
      const { app } = window.__voyage, zoom = app.director.timeline.slides.find((s) => s.id === 'zoom'), stamp = zoom.events.find((x) => x.type === 'stamp');
      app.director.seek(zoom.start + stamp.at + 0.6); app.engine.renderFrame(0);
      const now = app.engine.frame.story.events.map((x) => `${x.type}:${x.id}:${x.k.toFixed(2)}`);
      app.director.seek(zoom.start + 1); app.engine.renderFrame(0);
      return { now, quiet: app.engine.frame.story.events.length, expected: app.journey.current.id };
    });
    const ok = f.picked && f.miss === null && Boolean(card) && closed && rank.before === null && rank.refused === null && rank.foreign[0] === null && rank.foreign[1] === 0.12 && rank.after === 0.12 && rank.slides.includes('rank') && rank.seen.map((x) => x.has).join() === 'false,false,true'
      && m?.keys === 'asOf,basis,hi,lo,minGroup,models,participants,sample,tokens,top' && ev.now.length === 1 && ev.now[0].startsWith(`stamp:${ev.expected}:`) && ev.quiet === 0 && unexpected().length === 0 && mock.unexpected().length === 0;
    return { ok, detail: `라벨 "${f.text}" (${f.layer}) pick=${f.picked} → 카드 "${card}" · Esc 로 닫힘=${closed} · rank: 동의 전 ${rank.before}, 동의 없는 통계 ${rank.refused}, 다른 리포트의 통계 ${rank.foreign[0]}, 동의 뒤 top=${rank.after}, 이벤트 ${rank.seen.length}번 · mock stats {${m?.keys}} · 스토리 이벤트 ${ev.now.join()} (그 밖의 시각 ${ev.quiet}개)` };
  },
  async 'exporter-loop (C17)'() {
    const { page, unexpected } = await open('medium', 'mode=story', { size: [1280, 800], init: LIT });
    const r = await page.evaluate(async () => {
      const { app, storyDuration } = window.__voyage, e = app.engine, [gl, overlay] = document.querySelectorAll('#stage canvas');
      app.director.pause(); e.stop();
      const safe = { top: 40, right: 40, bottom: 200, left: 40 };
      e.setFixedSize({ w: 1920, h: 1080, dpr: 1, safe });
      let frames = 0; app.bus.on('frame', () => frames++);
      const ids = [], lit = [];
      for (let i = 0; i < 5; i++) {
        const t = (i + 0.5) / 5 * storyDuration;
        app.director.seek(t); e.renderFrame(t);
        ids.push(e.frame.story.id); lit.push(window.__lit(gl) > 0 && window.__lit(overlay) > 0); // 같은 작업 안에서 두 캔버스를 읽는다
        await new Promise((r) => setTimeout(r, 60));
      }
      const out = { frames, ids, lit, size: [gl.width, gl.height, overlay.width, overlay.height], safe: { ...e.labels.safe } };
      e.setFixedSize(null); out.back = [gl.width, gl.height];
      return out;
    });
    const ok = r.frames === 5 && new Set(r.ids).size >= 3 && r.lit.every(Boolean) && r.size.join() === '1920,1080,1920,1080' && r.safe.bottom === 200 && r.back.join() === '1280,800' && unexpected().length === 0;
    return { ok, detail: `seek + renderFrame 5번 → 그린 프레임 ${r.frames} · 슬라이드 ${r.ids.join(',')} · 캔버스 ${r.size.join('x')} · labels.safe.bottom ${r.safe.bottom} · 되돌린 크기 ${r.back.join('x')}` };
  },
};

const names = Object.keys(CHECKS).filter((n) => !only || only.some((o) => n.includes(o)));
if (args.includes('--list')) { console.log(names.join('\n')); process.exit(0); }
let failed = 0;
// 서로 독립이라 네 개씩 함께 돌린다 (프레임 수를 세는 항목은 혼자 돌린다: 다른 페이지가 GPU 를 쓰면 숫자가 흔들린다).
const SOLO = /^(idle|allocations|resize-frame|scale-readout)/;
const groups = [];
for (const n of names.filter((x) => !SOLO.test(x))) { if (!groups.length || groups.at(-1).length >= 4) groups.push([]); groups.at(-1).push(n); }
for (const n of names.filter((x) => SOLO.test(x))) groups.push([n]);
for (const group of groups) {
  const limit = (n) => new Promise((done) => setTimeout(() => done({ ok: false, detail: '60초 안에 끝나지 않았다 (페이지가 멈췄다)' }), 60000));
  const results = await Promise.all(group.map(async (n) => { try { return await Promise.race([CHECKS[n](), limit(n)]); } catch (e) { return { ok: false, detail: `점검이 던졌다: ${String(e.message).split('\n')[0].slice(0, 300)}` }; } }));
  group.forEach((n, i) => { if (!results[i].ok) failed++; console.log(`${results[i].ok ? 'ok  ' : 'FAIL'} ${n} — ${results[i].detail}`); });
}
console.log(`${names.length}개 가운데 ${names.length - failed}개 통과`);
await Promise.race([Promise.all([gpu?.close(), soft?.close()]), sleep(3000)]);
process.exit(failed ? 1 : 0); // 멈춘 페이지가 남아 있어도 끝낸다
