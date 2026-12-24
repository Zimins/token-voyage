// 신호 페이지(/signals, SHARE.md §6)를 처음부터 끝까지 본다: 빌드한 화면 + 이 컴퓨터 안의 작은 서버(지어낸 신호) + 헤드리스 Chrome.
// 손으로 돌린다 (pnpm check 에 들어 있지 않다). 배포된 서비스는 쓰지 않는다. 검사 하나라도 실패하면 종료 코드 1.
// 사용법: node tools/signals.e2e.mjs [--shots <폴더>]     (번역이 아직 없는 언어가 있으면 I18N_DRAFT=1)
// 흐름: 신호 0 · 1 · 7 · 60 · 300개와 같은 거리의 300개 → 마우스(이름표 없는 점까지) → 키보드 목록 → 터치 → 실패와 다시 시도 → 먼저 손을 댔을 때 · 주소의 배율 → 움직임 줄이기 → 주인의 말 → 프레임 시간
import { chromium } from 'playwright-core';
import { spawnSync } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { GPU_ARGS } from './browser.mjs';
import { makeSignals, PAYLOAD, serveSignals } from './signals.fixture.mjs';
import { OWNER } from './web.fixture.mjs';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2), shots = args.includes('--shots') ? resolve(args[args.indexOf('--shots') + 1]) : null;
if (shots) mkdirSync(shots, { recursive: true });

let passed = 0;
const failures = [];
const check = (name, ok, detail = '') => { if (ok) { passed++; console.log(`  ok    ${name}`); } else { failures.push(name); console.log(`  FAIL  ${name}${detail !== '' ? `\n        ${(typeof detail === 'string' ? detail : JSON.stringify(detail)).slice(0, 900)}` : ''}`); } };
const section = (title) => console.log(`\n${title}`);

mkdirSync(join(root, 'out'), { recursive: true });
writeFileSync(join(root, 'out/signals.json'), JSON.stringify(PAYLOAD));
const built = spawnSync(process.execPath, ['build.mjs', '--quiet', '--data', 'out/signals.json', '--out', 'out/signals.html'], { cwd: root, encoding: 'utf8' });
if (built.status !== 0) { console.error(`빌드 실패:\n${built.stdout}\n${built.stderr}`); process.exit(1); }

const state = { mode: 'ok', signals: [] };
const server = await serveSignals(join(root, 'out/signals.html'), state);
const browser = await chromium.launch({ channel: 'chrome', headless: true, args: GPU_ARGS });
const PHONE = { viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true };

// 페이지 하나를 연다. problems: 콘솔 오류 · 경고, 페이지 오류, 다른 곳으로 나간 요청
async function open(hash = '', options = {}) {
  state.log.length = 0;
  const context = await browser.newContext({ viewport: { width: 1280, height: 800 }, locale: 'en-US', timezoneId: 'America/New_York', ...options });
  const page = await context.newPage(), problems = [];
  page.on('console', (m) => { if (['error', 'warning'].includes(m.type())) problems.push(`[${m.type()}] ${m.text().slice(0, 300)}`); });
  page.on('pageerror', (e) => problems.push(`[pageerror] ${e.message}`));
  page.on('request', (r) => { if (!r.url().startsWith(server.base) && !/^(data|blob):/.test(r.url())) problems.push(`[network] ${r.url()}`); });
  await page.goto(`${server.base}/signals#mode=explore${hash}`);
  const settled = async (...status) => {
    await page.waitForFunction((s) => s.includes(document.documentElement.dataset.signals), status, { timeout: 10000 });
    // 배율이 세 번 이어서 같으면 멈춘 것이다
    await page.evaluate(() => { window.__still = 0; window.__was = null; });
    await page.waitForFunction(() => { const now = window.__voyage.app.engine.view.log; window.__still = now === window.__was ? window.__still + 1 : 0; window.__was = now; return window.__still >= 3; }, null, { polling: 120, timeout: 12000 });
  };
  return { context, page, problems, settled, close: () => context.close() };
}
const read = (page) => page.evaluate(() => {
  const { app } = window.__voyage, e = app.engine;
  return { status: app.signals.status, n: app.signals.list.length, log: e.view.log, start: app.signals.startLog, title: document.querySelector('.signals__status').textContent, guide: !document.querySelector('.signals__guide').hidden,
    labels: e.labels.list().filter((d) => d.label.kind === 'signal').length, ratio: document.querySelector('.explore__ro--ratio').textContent, disabled: [...document.querySelectorAll('.explore__added, .explore__home')].map((b) => b.disabled),
    card: document.querySelector('.explore__fact:not([hidden]) .explore__fact-title')?.textContent ?? null };
});
const card = (page) => page.evaluate(() => { const c = document.querySelector('.explore__fact:not([hidden])'); return c ? { title: c.querySelector('.explore__fact-title').textContent, text: c.innerText, go: !c.querySelector('.explore__fact-go').hidden } : null; });
// 화면에 보이는 신호의 점들: { id, x, y, named }
const dots = (page) => page.evaluate(() => {
  const { app } = window.__voyage, e = app.engine, layer = e.layers.get('signals'), named = new Set(e.labels.list().map((d) => d.label.id)), out = [];
  for (const s of app.signals.list) {
    const r = 10 ** (s.log - e.view.log); if (r < 0.2 || r > 1) continue;
    const L = layer.labelOf(s.id), v = e.camera.position.clone().set(...L.pos).project(e.camera), x = (v.x * 0.5 + 0.5) * e.size.w, y = (0.5 - v.y * 0.5) * e.size.h;
    if (document.elementFromPoint(x, y)?.closest('#stage, .stage, canvas')) out.push({ id: s.id, text: L.text, x, y, named: named.has(s.id) });
  }
  return out;
});
const shot = async (page, name) => { if (shots) await page.screenshot({ path: join(shots, `${name}.png`) }); };

try {
  section('신호의 수');
  for (const [name, signals, n] of [['0', [], 0], ['1', makeSignals(1), 1], ['7', makeSignals(7), 7], ['60', makeSignals(60), 60], ['300', makeSignals(300), 300], ['같은 거리 300', makeSignals(300, { same: 4.2e9 }), 300]]) {
    state.signals = signals;
    for (const [device, options] of [['데스크톱', {}], ['전화기', PHONE]]) {
      const s = await open('', options); await s.settled('ready', 'empty');
      const r = await read(s.page), tag = `${name} · ${device}`;
      if (n) {
        check(`${tag}: 신호가 많은 곳까지 물러나 있고 이름표가 보인다`, r.n === n && Math.abs(r.log - r.start) < 0.02 && r.labels > 0 && r.labels <= 22, r);
        check(`${tag}: 몇 개인지와 다니는 법을 말한다`, r.title.startsWith(String(n)) && r.guide && /in this view/.test(r.ratio), r);
      } else check(`${tag}: 책상에 머물고, 어떻게 하면 나타나는지 말하며, 갈 곳 없는 단추는 꺼져 있다`, r.status === 'empty' && r.log < 0 && /No public signals/.test(r.title) && r.disabled.every(Boolean), r);
      check(`${tag}: 요청은 GET /v1/signals 하나, 문제 없음`, state.log.filter((l) => !/favicon/.test(l)).join() === 'GET /signals,GET /v1/signals' && !s.problems.length, [state.log, s.problems]);
      const wide = await s.page.evaluate(() => { const d = document.querySelector('.explore').getBoundingClientRect(); return { over: document.documentElement.scrollWidth - innerWidth, left: d.left, right: innerWidth - d.right }; });
      check(`${tag}: 화면 밖으로 넘치지 않는다`, wide.over <= 0 && wide.left >= 0 && wide.right >= 0, wide);
      await shot(s.page, `${n}${name.startsWith('같은') ? '-same' : ''}-${options === PHONE ? 'phone' : 'desktop'}`);
      await s.close();
    }
  }

  section('마우스');
  state.signals = makeSignals(300);
  {
    const s = await open(); await s.settled('ready');
    const list = await dots(s.page), silent = list.filter((d) => !d.named), target = silent.find((d) => list.every((o) => o === d || Math.hypot(o.x - d.x, o.y - d.y) > 26));
    check('이름표가 없는 점이 있다', Boolean(target), silent.length);
    await s.page.mouse.move(target.x, target.y); await s.page.waitForTimeout(300);
    check('점 위에 올리면 작은 카드가 뜬다', (await s.page.locator('.explore__peek').innerText()).includes(target.text));
    await s.page.mouse.click(target.x, target.y); await s.page.waitForTimeout(400);
    const c = await card(s.page);
    check('누르면 설명 카드: 토큰 · 거리 · 모델 · 이름은 없다는 안내', c?.title === target.text && /1 cm.*(mi|ft|miles)/.test(c.text) && /Top models: /.test(c.text) && /no names/.test(c.text), c);
    await s.page.mouse.click(target.x, target.y).catch(() => {});
    await s.page.keyboard.press('Escape'); check('Escape 로 닫힌다', (await card(s.page)) === null);
    // 휠로 다닌다: 다닐 줄 알게 되면 안내가 물러난다
    const before = await read(s.page);
    await s.page.mouse.move(640, 300); for (let i = 0; i < 14; i++) { await s.page.mouse.wheel(0, 120); await s.page.waitForTimeout(30); }
    await s.page.waitForTimeout(1500);
    const after = await read(s.page);
    check('휠을 굴리면 멀어지고, 안내는 사라진다', after.log > before.log + 1.2 && before.guide && !after.guide, [before.log, after.log, after.guide]);
    await s.page.keyboard.press('0'); await s.settled('ready');
    check('0 을 누르면 신호가 많은 곳으로 돌아온다', Math.abs((await read(s.page)).log - after.start) < 0.02);
    check('문제 없음', !s.problems.length, s.problems);
    await s.close();
  }

  section('키보드 목록');
  {
    state.signals = makeSignals(60);
    const s = await open(); await s.settled('ready');
    await s.page.locator('.explore__added').focus(); await s.page.keyboard.press('Enter'); await s.page.waitForTimeout(200);
    const items = await s.page.locator('.explore__item--signal').evaluateAll((els) => els.map((e) => e.getAttribute('aria-label')));
    check('목록에 모두 있고, 가까운 것부터 토큰과 거리를 읽는다', items.length === 60 && items.every((t) => /^About .+ tokens.*\d/.test(t)), items.slice(0, 3));
    await s.page.keyboard.press('End'); await s.page.waitForTimeout(100);
    const name = await s.page.evaluate(() => document.activeElement.dataset.name);
    await s.page.keyboard.press('Enter'); await s.settled('ready'); await s.page.waitForTimeout(300);
    const c = await card(s.page), at = await read(s.page), far = await s.page.evaluate(() => window.__voyage.app.signals.list.at(-1).log);
    check('고르면 그곳으로 날아가 카드를 연다', c?.title === name && Math.abs(at.log - far - 0.18) < 0.02, [c, at.log, far]);
    check('그 신호의 이름표가 화면에 있고, 이미 와 있으니 "가기" 는 없다', !c?.go && await s.page.evaluate(() => window.__voyage.app.engine.labels.list().some((d) => d.label.id === window.__voyage.app.signals.list.at(-1).id)));
    await s.page.locator('.explore__home').click(); await s.settled('ready');
    check('신호로: 처음의 자리로 돌아온다', Math.abs((await read(s.page)).log - at.start) < 0.02);
    check('문제 없음', !s.problems.length, s.problems);
    await s.close();
  }

  section('터치');
  {
    const s = await open('', PHONE); await s.settled('ready');
    const cdp = await s.context.newCDPSession(s.page), yaw = () => s.page.evaluate(() => { const p = window.__voyage.app.engine.camera.position; return Math.atan2(p.x, p.z); });
    const swipe = async (x0, y0, x1, y1) => {
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: x0, y: y0 }] });
      for (let i = 1; i <= 12; i++) { await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: x0 + ((x1 - x0) * i) / 12, y: y0 + ((y1 - y0) * i) / 12 }] }); await s.page.waitForTimeout(16); }
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] }); await s.page.waitForTimeout(900);
    };
    const a = await read(s.page), y0 = await yaw();
    await swipe(200, 560, 200, 330); const b = await read(s.page);
    check('위로 밀면 더 멀리 나간다', b.log > a.log + 0.6, [a.log, b.log]);
    await swipe(200, 330, 200, 560); const c = await read(s.page);
    check('아래로 밀면 돌아온다', Math.abs(c.log - a.log) < 0.25, [a.log, c.log]);
    await swipe(120, 420, 300, 420); const d = await read(s.page), y1 = await yaw();
    check('옆으로 밀면 배율은 그대로이고 둘러본다', Math.abs(d.log - c.log) < 0.05 && Math.abs(y1 - y0) > 0.2, [c.log, d.log, y0, y1]);
    const list = await dots(s.page), target = list.find((p) => p.y > 200 && p.y < 560 && list.every((o) => o === p || Math.hypot(o.x - p.x, o.y - p.y) > 40));
    await s.page.touchscreen.tap(target.x + 9, target.y + 7); await s.page.waitForTimeout(500); // 손가락은 조금 빗나간다
    const f = await card(s.page);
    check('점을 두드리면 카드가 열리고, 그 자리에 있던 글은 비켜난다', f?.title === target.text && await s.page.evaluate(() => getComputedStyle(document.querySelector('.signals')).visibility === 'hidden'), [f, target]);
    await shot(s.page, 'card-phone');
    check('문제 없음', !s.problems.length, s.problems);
    await s.close();
  }

  section('실패');
  for (const mode of ['error', 'broken']) {
    state.mode = mode;
    const s = await open(); await s.settled('error');
    const r = await read(s.page), again = s.page.locator('.signals__retry');
    check(`${mode}: 못 불러왔다고 말하고 다시 시도할 수 있다`, /could not be loaded/.test(r.title) && await again.isVisible() && r.log < 0, r);
    state.mode = 'ok'; await again.click(); await s.settled('ready');
    const ok = await read(s.page);
    check(`${mode}: 다시 시도하면 보인다`, ok.n === 60 && !(await again.isVisible()) && ok.labels > 0, ok);
    await s.close();
  }
  {
    state.mode = 'hang';
    const s = await open('&lang=ko'); await s.page.waitForTimeout(700);
    check('기다리는 동안 찾는 중이라고 말한다', /찾는 중/.test((await read(s.page)).title));
    await s.close(); state.mode = 'ok';
  }

  section('이미 다른 곳을 보고 있을 때');
  {
    const s = await open('&log=9.5'); await s.settled('ready');
    check('주소에 배율이 있으면 그대로 둔다', Math.abs((await read(s.page)).log - 9.5) < 0.01); await s.close();
    state.mode = 'error';
    const u = await open(); await u.settled('error');
    await u.page.mouse.move(640, 400); await u.page.mouse.wheel(0, 600); await u.settled('error');
    const at = (await read(u.page)).log; state.mode = 'ok';
    await u.page.evaluate(() => window.__voyage.app.signals.load()); await u.settled('ready');
    check('이미 손을 댔으면 끌고 가지 않는다', Math.abs((await read(u.page)).log - at) < 0.02, at); await u.close();
  }

  section('움직임 줄이기');
  {
    const s = await open('', { reducedMotion: 'reduce' }); await s.page.waitForFunction(() => document.documentElement.dataset.signals === 'ready'); await s.page.waitForTimeout(200);
    const r = await read(s.page); check('날지 않고 바로 그 자리에 있다', Math.abs(r.log - r.start) < 0.001, r);
    await s.page.waitForTimeout(600);
    const drawn = await s.page.evaluate(async () => { let n = 0; const off = window.__voyage.app.bus.on('frame', () => n++); await new Promise((d) => setTimeout(d, 800)); off(); return n; });
    check('가만히 있으면 그리지 않는다', drawn === 0, drawn); await s.close();
  }

  section('주인을 부르는 말');
  for (const lang of ['ko', 'en']) {
    const s = await open(`&lang=${lang}&freeze=1&log=0`, { }); await s.page.waitForFunction(() => document.documentElement.dataset.signals === 'ready');
    const texts = await s.page.evaluate(async () => {
      const { app } = window.__voyage, e = app.engine, seen = new Set();
      for (let log = -0.5; log <= 26.6; log += 0.3) { e.setView(log); e.renderFrame(1); for (const d of e.labels.list()) for (const x of [d.label.text, d.label.sub]) if (x) seen.add(String(x)); }
      document.querySelectorAll('#app *').forEach((n) => { if (n.childElementCount === 0 && n.textContent.trim()) seen.add(n.textContent.trim()); for (const a of ['title', 'aria-label']) if (n.getAttribute(a)) seen.add(n.getAttribute(a)); });
      return [...seen];
    });
    const FINE = /^(You are here|Make your own|내 여행 만들기|현재 위치)$/;
    const owner = texts.filter((x) => OWNER[lang].test(x) && !FINE.test(x));
    check(`${lang}: 책상에서 우주 끝까지 "내 줄" 이 나오지 않는다 (${texts.length}개의 글)`, texts.length > 80 && !owner.length, owner); await s.close();
  }

  section('프레임 시간');
  {
    state.signals = makeSignals(300);
    const s = await open('&log=8&freeze=1', { deviceScaleFactor: 2 }); await s.page.waitForFunction(() => document.documentElement.dataset.signals === 'ready');
    const ms = await s.page.evaluate(() => {
      const { app } = window.__voyage, e = app.engine, layer = e.layers.get('signals'), run = () => { const t0 = performance.now(); for (let i = 0; i < 400; i++) e.renderFrame(i / 60); return (performance.now() - t0) / 400; };
      run(); const all = run(); let t = 0; const update = layer.update; layer.update = (f) => { const t0 = performance.now(); update(f); t += performance.now() - t0; }; run(); layer.update = update;
      return { all, layer: t / 400 };
    });
    check(`300개: 한 프레임 ${ms.all.toFixed(2)}ms, 그 가운데 신호 레이어 ${ms.layer.toFixed(3)}ms`, ms.all < 6 && ms.layer < 0.5, ms); await s.close();
  }
} finally {
  await browser.close(); await server.close();
}
console.log(`\n${passed}개 통과, ${failures.length}개 실패`);
if (failures.length) { console.log(failures.map((f) => `  - ${f}`).join('\n')); process.exitCode = 1; }
