// 비밀 손님(MISSIONS.md)을 처음부터 끝까지 본다: 빌드한 화면 + 헤드리스 Chrome 의 진짜 휠 · 손가락 · 글쇠. 자료는 모두 지어낸 것이고 바깥에는 아무것도 묻지 않는다.
// 손으로 돌린다 (pnpm check 에 들어 있지 않다). 검사 하나라도 실패하면 종료 코드 1.
// 사용법: node tools/visitors.e2e.mjs [--shots <폴더>] [--only desktop,phone,keys,story,quiet,web] [--no-build]     (번역이 아직 없는 언어가 있으면 I18N_DRAFT=1)
import { chromium } from 'playwright-core';
import { spawnSync } from 'node:child_process';
import { createServer } from 'node:http';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { GPU_ARGS } from './browser.mjs';
import { PAYLOAD, makeSignals } from './signals.fixture.mjs';
import { sharedReport } from './web.fixture.mjs';

const root = join(dirname(fileURLToPath(import.meta.url)), '..'), out = join(root, 'out');
const args = process.argv.slice(2), opt = (name) => (args.includes(name) ? args[args.indexOf(name) + 1] : null);
const shots = opt('--shots') ? resolve(opt('--shots')) : null, only = opt('--only')?.split(',') ?? null;
mkdirSync(out, { recursive: true }); if (shots) mkdirSync(shots, { recursive: true });
const PLACES = { lamp: -0.3, hedge: 1.1, roof: 3.6, farside: 8.7, belt: 11.6, proxima: 16.6, between: 22.6 }, IDS = Object.keys(PLACES);
const KO = JSON.parse(readFileSync(join(root, 'src/i18n/ko/missions.json'), 'utf8')), EN = JSON.parse(readFileSync(join(root, 'src/i18n/en/missions.json'), 'utf8'));

let passed = 0;
const failures = [];
const check = (name, ok, detail = '') => { if (ok) { passed++; console.log(`  ok    ${name}`); } else { failures.push(name); console.log(`  FAIL  ${name}${detail !== '' ? `\n        ${typeof detail === 'string' ? detail : JSON.stringify(detail)}` : ''}`); } };

// ── 빌드 셋과, 웹 페이지를 배포본처럼 엄격한 CSP 로 주는 작은 서버
writeFileSync(join(out, 'visitors-signals.json'), JSON.stringify(PAYLOAD));
writeFileSync(join(out, 'visitors-shared.json'), JSON.stringify(sharedReport({ total: 5.05e10, name: '하늘', url: 'https://example.test/s/AbCdEf0123456789?l=ko' })));
for (const [name, data] of [['mine', 'fixtures/medium.json'], ['signals', 'out/visitors-signals.json'], ['shared', 'out/visitors-shared.json']]) {
  const built = args.includes('--no-build') ? { status: 0 } : spawnSync(process.execPath, ['build.mjs', '--quiet', '--data', data, '--out', `out/visitors-${name}.html`], { cwd: root, encoding: 'utf8' });
  if (built.status !== 0) { console.error(`빌드 실패(${name}):\n${built.stdout}\n${built.stderr}`); process.exit(1); }
}
const html = (name) => readFileSync(join(out, `visitors-${name}.html`));
const CSP = "default-src 'none'; script-src 'unsafe-inline'; style-src-elem 'unsafe-inline'; style-src-attr 'none'; img-src 'self'; connect-src 'self'; form-action 'none'; base-uri 'none'";
const server = createServer((req, res) => {
  const path = new URL(req.url, 'http://x').pathname, page = path === '/signals' ? 'signals' : path.startsWith('/s/') ? 'shared' : null;
  if (page) { res.writeHead(200, { 'content-type': 'text/html; charset=utf-8', 'content-security-policy': CSP }); res.end(html(page)); return; }
  if (path === '/v1/signals') { res.writeHead(200, { 'content-type': 'application/json' }); res.end(JSON.stringify({ signals: makeSignals(40) })); return; }
  res.writeHead(path === '/favicon.ico' ? 204 : 404); res.end();
});
await new Promise((r) => server.listen(0, '127.0.0.1', r));
const base = `http://127.0.0.1:${server.address().port}`, mine = `file://${join(out, 'visitors-mine.html')}`;
const browser = await chromium.launch({ channel: 'chrome', headless: true, args: GPU_ARGS });
const DESK = { viewport: { width: 1280, height: 800 } }, PHONE = { viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, hasTouch: true, isMobile: true };

async function visit(context, hash, url = mine) {
  const page = await context.newPage(), problems = [];
  page.on('console', (m) => { if (['error', 'warning'].includes(m.type())) problems.push(`[${m.type()}] ${m.text().slice(0, 300)}`); });
  page.on('pageerror', (e) => problems.push(`[pageerror] ${e.message}`));
  page.on('request', (r) => { if (!r.url().startsWith(base) && !/^(file|data|blob):/.test(r.url())) problems.push(`[network] ${r.url()}`); });
  await page.goto(`${url}#${hash}`);
  await page.waitForFunction(() => document.documentElement.dataset.ready === '1', null, { timeout: 15000 });
  await page.waitForTimeout(350);
  return { page, problems };
}
const newContext = (options) => browser.newContext({ locale: 'ko-KR', timezoneId: 'Asia/Seoul', ...options });
const wheel = async (page, notches) => { for (let i = 0; i < Math.abs(notches); i++) { await page.mouse.wheel(0, Math.sign(notches) * 120); await page.waitForTimeout(70); } await page.waitForTimeout(130); };
const swing = async (page, times = 2) => { for (let i = 0; i < times; i++) { await wheel(page, 2); await wheel(page, -2); } };
const start = (id) => Math.max(-0.45, PLACES[id] - 0.25);
// 지금 나온 손님: 자리(CSS 픽셀) · 겹치는 라벨 · 말풍선 · 셈 · 기록
const look = (page) => page.evaluate(() => {
  const { app } = window.__voyage, e = app.engine, layer = e.layers.get('visitors'), v = app.visitors?.visit ?? { id: null }, b = layer?.box ?? null, safe = e.labels.safe, half = (b?.size ?? 0) / 2;
  const card = document.querySelector('.visitors__card'), count = document.querySelector('.visitors__count'), button = document.querySelector('.visitors__catch');
  return { id: v.id, out: v.out, wave: v.wave, x: b?.x, y: b?.y, size: b?.size, edge: b?.edge ?? null,
    inside: Boolean(b) && b.x - half >= safe.left && b.x + half <= e.size.w - safe.right && b.y - half >= safe.top && b.y + half <= e.size.h - safe.bottom,
    covered: !b ? [] : e.labels.list().filter((d) => !String(d.label.id).startsWith('visitor:') && Math.min(d.rect.x + d.rect.w, b.x + half) - Math.max(d.rect.x, b.x - half) > 0 && Math.min(d.rect.y + d.rect.h, b.y + half) - Math.max(d.rect.y, b.y - half) > 0).map((d) => d.label.text),
    row: e.labels.list().filter((d) => String(d.label.id).startsWith('visitor:')).length,
    card: card && !card.hidden ? card.innerText : null, cardBox: card && !card.hidden ? card.getBoundingClientRect().toJSON() : null, count: count && !count.hidden ? count.innerText : null, button: button ? !button.hidden : null, focus: document.activeElement?.className ?? '',
    log: e.view.log, seen: [...app.missions.state.seen], toast: document.querySelector('.shell__toast:not([hidden])')?.textContent ?? null, slide: app.director?.index, playing: app.director?.playing, live: document.querySelector('.tv-ui > p.sr-only')?.textContent ?? null };
});
const peek = (page) => page.waitForFunction(() => window.__voyage.app.visitors.visit.out === 1, null, { timeout: 3000 }).then(() => true, () => false);
const left = (page, timeout = 9000) => page.waitForFunction(() => window.__voyage.app.visitors.visit.id === null, null, { timeout }).then(() => true, () => false);
const shot = (page, name) => (shots ? page.screenshot({ path: join(shots, `${name}.png`) }) : null);
// 두 손가락: 벌리고 오므리기 (크롬의 진짜 터치 이벤트)
async function pinch(page, cdp, from, to, steps = 8) {
  const at = (d) => [{ x: 195 - d / 2, y: 420, id: 0 }, { x: 195 + d / 2, y: 420, id: 1 }];
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: at(from) });
  for (let i = 1; i <= steps; i++) { await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: at(from + (to - from) * i / steps) }); await page.waitForTimeout(16); }
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
}

const PARTS = {
  async desktop() {
    const context = await newContext(DESK), problems = [];
    for (const [i, id] of IDS.entries()) {
      const { page, problems: p } = await visit(context, `mode=explore&lang=ko&log=${start(id)}`);
      await page.mouse.move(640, 430);
      const before = await look(page);
      await swing(page);
      await peek(page); await page.waitForTimeout(250);
      const a = await look(page); await shot(page, `desktop-${id}`);
      check(`${id}: 휠로 오르내리면 나온다`, before.id === null && a.id === id && a.button === true && a.live === KO['missions.visitor.appeared'], a);
      check(`${id}: 크기 ${Math.round(a.size)}px, 화면 안에 있고 라벨과 겹치지 않는다`, a.size >= 60 && a.size <= 110 && a.inside && a.covered.length === 0 && a.row === 1, a);
      await page.mouse.move(a.x, a.y); await page.waitForTimeout(80);
      check(`${id}: 올리면 손 모양`, await page.evaluate(() => getComputedStyle(document.querySelector('.tv-stage')).cursor) === 'pointer');
      await page.mouse.click(a.x, a.y); await page.waitForTimeout(500);
      const b = await look(page); await shot(page, `desktop-${id}-met`);
      check(`${id}: 누르면 손을 흔들고 이름을 말하고 기록된다`, b.wave > 0 && b.card?.includes(KO[`missions.visitor.${id}.name`]) && b.card.includes(KO[`missions.visitor.${id}.line`]) && b.seen.includes(id) && b.button === false && b.live.includes(KO[`missions.visitor.${id}.name`]), b);
      check(`${id}: 말풍선은 화면 안에, 아래 줄의 셈은 ${i + 1} / 7`, b.cardBox.left >= 0 && b.cardBox.right <= 1280 && b.cardBox.top >= 40 && b.cardBox.bottom <= 760 && b.count === `${i + 1} / 7` && (before.count === null) === (i === 0), b);
      if (i === 0) { check('다 보면 숨고, 아무것도 남지 않는다', await left(page) && (await page.waitForTimeout(1400), (await look(page)).card === null)); }
      problems.push(...p); await page.close();
    }
    // 두 번째로 만나면 셈은 그대로다
    const { page, problems: p } = await visit(context, `mode=explore&lang=en&log=${start('roof')}`);
    await page.mouse.move(640, 430); await swing(page); await peek(page); const a = await look(page); await page.mouse.click(a.x, a.y); await page.waitForTimeout(200);
    const b = await look(page);
    check('또 만난 손님은 다시 세지 않는다', b.card?.startsWith(EN['missions.visitor.again']) && b.count === '7 / 7' && b.seen.length === 7, b);
    check('콘솔 문제 · 바깥 요청 없음', problems.length + p.length === 0, [...problems, ...p]);
    await context.close();
  },
  async phone() {
    const context = await newContext(PHONE), problems = [];
    for (const id of IDS) {
      const { page, problems: p } = await visit(context, `mode=explore&lang=ko&log=${start(id)}`), cdp = await context.newCDPSession(page);
      for (let i = 0; i < 2; i++) { await pinch(page, cdp, 240, 104); await pinch(page, cdp, 104, 240); }
      await peek(page); await page.waitForTimeout(250);
      const a = await look(page); await shot(page, `phone-${id}`);
      const sheet = await page.evaluate(() => { const h = document.querySelector('.explore__hint:not([hidden])')?.getBoundingClientRect(), b = window.__voyage.app.engine.layers.get('visitors').box; return Boolean(h?.width) && b.x + b.size / 2 > h.left + 1 && b.x - b.size / 2 < h.right - 1 && b.y + b.size / 2 > h.top + 1 && b.y - b.size / 2 < h.bottom - 1; });
      check(`${id}: 390px 에서 두 손가락으로 부른다 · ${Math.round(a.size)}px · 화면 안 · 라벨 · 안내와 겹치지 않는다`, a.id === id && a.size >= 60 && a.size <= 110 && a.inside && a.covered.length === 0 && !sheet, { ...a, sheet });
      await page.touchscreen.tap(a.x + 16, a.y - 16); await page.waitForTimeout(500);
      const b = await look(page); await shot(page, `phone-${id}-met`);
      check(`${id}: 두드리면 잡힌다 · 말풍선이 화면 안에 있다`, b.seen.includes(id) && b.card?.includes(KO[`missions.visitor.${id}.name`]) && b.cardBox.left >= 0 && b.cardBox.right <= 390, b);
      problems.push(...p); await page.close();
    }
    const { page, problems: p } = await visit(context, 'mode=explore&lang=en&log=8.4');
    const dock = await page.evaluate(() => { const c = document.querySelector('.visitors__count').getBoundingClientRect(), d = document.querySelector('.explore').getBoundingClientRect(); return { left: c.left, right: c.right, bottom: c.bottom, dock: d.top, dockLeft: d.left, dockRight: d.right, wide: document.documentElement.scrollWidth }; });
    check('셈은 조작부 위에 얹히고, 조작부는 넘치지 않는다', dock.bottom <= dock.dock && dock.right <= 390 && dock.dockLeft >= 0 && dock.dockRight <= 390 && dock.wide <= 390, dock);
    // 레일을 끌어서
    const cdp = await context.newCDPSession(page), thumb = await page.evaluate(() => { const r = document.querySelector('.rail__thumb').getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; }), x = thumb.x;
    const touch = (type, y) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: type === 'touchEnd' ? [] : [{ x, y, id: 0 }] });
    let y = thumb.y;
    await touch('touchStart', y);
    for (let i = 0; i < 5; i++) for (let k = 0; k < 14; k++) { y += i % 2 ? 1 : -1; await touch('touchMove', y); await page.waitForTimeout(12); }
    await touch('touchEnd', y);
    const r = await look(page);
    check('레일을 끌어 오르내려도 나온다', r.id === 'farside', r);
    check('콘솔 문제 없음', problems.length + p.length === 0, [...problems, ...p]);
    await context.close();
  },
  async keys() {
    for (const rm of ['no-preference', 'reduce']) {
      const context = await newContext({ ...DESK, reducedMotion: rm }), { page, problems } = await visit(context, `mode=explore&lang=ko&log=${start('farside')}`), tag = rm === 'reduce' ? ' (움직임 줄이기)' : '';
      const press = async (list) => { for (const k of list) { await page.keyboard.press(k); await page.waitForTimeout(260); } };
      await page.evaluate(() => { window.__outs = new Set(); window.__voyage.app.bus.on('frame', () => { if (window.__voyage.app.visitors.visit.id) window.__outs.add(window.__voyage.app.visitors.visit.out); }); });
      await press(['-', '-', '=', '=', '-', '-', '=', '=']);
      await peek(page); const a = await look(page); await shot(page, `keys-${rm}`);
      check(`글쇠 +/− 로 부른다${tag}`, a.id === 'farside', a);
      if (rm === 'reduce') check('움직임 줄이기: 미끄러지지 않고 그냥 나타난다', (await page.evaluate(() => [...window.__outs])).every((o) => o === 1), await page.evaluate(() => [...window.__outs]));
      await page.keyboard.press('Enter'); await page.waitForTimeout(200);
      const b = await look(page);
      check(`Enter 로 인사한다${tag}`, b.seen.includes('farside') && b.wave > 0 && b.card !== null, b);
      if (rm === 'reduce') { const w = b.wave; await page.waitForTimeout(400); check('움직임 줄이기: 손을 든 채 가만히 있다', (await look(page)).wave === w); }
      await left(page); await page.waitForTimeout(3200);
      // Tab 으로 닿는 단추: 초점이 있으면 7초가 지나도 기다린다
      // 방금 인사한 손님은 한동안 쉰다: 그 자리에서 계속 확대 · 축소하는 사람을 귀찮게 하지 않는다
      await press(['-', '-', '=', '=', '-', '-', '=', '=']); await page.waitForTimeout(500);
      check(`방금 인사한 손님은 곧바로 다시 나오지 않는다${tag}`, (await look(page)).id === null);
      await page.evaluate(() => window.__voyage.app.visitors.show('farside')); await peek(page);
      await page.evaluate(() => document.activeElement?.blur()); await page.focus('.shell__tab[data-mode="explore"]');
      let steps = 0; while (steps++ < 40 && !(await look(page)).focus.includes('visitors__catch')) await page.keyboard.press('Shift+Tab');
      const c = await look(page); await shot(page, `keys-focus-${rm}`);
      check(`Tab 으로 단추에 닿고, 이름이 있다${tag}`, c.focus.includes('visitors__catch') && await page.getAttribute('.visitors__catch', 'aria-label') === KO['missions.visitor.greet'], c);
      await page.waitForTimeout(8200);
      check(`초점이 와 있으면 기다린다${tag}`, (await look(page)).id === 'farside');
      await page.keyboard.press('Enter'); await page.waitForTimeout(250);
      const d = await look(page);
      check(`단추를 눌러 인사하고, 초점을 잃어버리지 않는다${tag}`, d.card !== null && !d.focus.includes('visitors__catch') && d.focus !== '', d);
      await left(page); await page.waitForTimeout(3200);
      // "보이는 것" 목록의 한 줄
      await page.evaluate(() => window.__voyage.app.visitors.show('farside')); await peek(page);
      await page.focus('.explore__inview'); await page.keyboard.press('Enter'); await page.waitForTimeout(150);
      const row = await page.evaluate(() => { const n = document.activeElement; return { name: n?.dataset?.name ?? null, id: n?.dataset?.id ?? null }; }); await shot(page, `keys-list-${rm}`);
      check(`"보이는 것" 의 첫 줄에 있다${tag}`, row.name === KO['missions.visitor.someone'] && row.id === 'visitor:farside', row);
      await page.keyboard.press('Enter'); await page.waitForTimeout(250);
      const e = await look(page);
      check(`목록에서 골라도 인사한다${tag}`, e.card !== null && e.focus.includes('explore__inview') && await page.isHidden('.explore__fact'), e);
      // 확대 · 축소 단추를 누르던 손: Enter 는 알린 대로 인사가 되고 배율은 그대로다
      await left(page); await page.focus('.explore__zoom-out'); await page.evaluate(() => window.__voyage.app.visitors.show('farside')); await peek(page);
      const f = await look(page); await page.keyboard.press('Enter'); await page.waitForTimeout(400); const g = await look(page);
      check(`축소 단추 위의 Enter 도 인사가 된다${tag}`, g.card !== null && Math.abs(g.log - f.log) < 0.01, [f.log, g.log, g.card]);
      // 막 들어와 Tab 을 한 번 누른 사람: 초점은 이미 고른 탭에 있다
      await left(page); await page.evaluate(() => window.__voyage.app.visitors.show('farside')); await page.focus('.shell__tab[data-mode="explore"]'); await peek(page);
      await page.keyboard.press('Enter'); await page.waitForTimeout(300); const h = await look(page);
      check(`이미 고른 탭 위의 Enter 도 인사가 된다${tag}`, h.card !== null, h);
      check(`콘솔 문제 없음${tag}`, problems.length === 0, problems);
      await context.close();
    }
  },
  async story() {
    for (const [name, options] of [['desktop', DESK], ['phone', PHONE]]) {
      const context = await newContext(options), { page, problems } = await visit(context, 'mode=story&slide=intro&lang=ko'), [cx, cy] = name === 'phone' ? [195, 420] : [640, 430];
      await page.evaluate(() => window.__voyage.app.director.pause()); await page.waitForTimeout(100);
      const cdp = name === 'phone' ? await context.newCDPSession(page) : null;
      const step = async (dir) => {
        if (!cdp) { await page.mouse.move(cx, cy); await page.mouse.wheel(0, dir * 120); } else {
          await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: cx, y: cy, id: 0 }] });
          for (let i = 1; i <= 5; i++) { await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: cx, y: cy - dir * i * 18, id: 0 }] }); await page.waitForTimeout(14); }
          await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
        }
        await page.waitForTimeout(480);
      };
      for (const dir of [1, -1, 1, -1]) await step(dir);
      await peek(page); await page.waitForTimeout(200);
      const a = await look(page); await shot(page, `story-${name}`);
      const text = await page.evaluate(() => { const { app } = window.__voyage, b = app.engine.layers.get('visitors').box, h = b.size / 2, k = app.engine.dpr; return app.engine.labels.blockers.filter((o) => o.active && o.id !== 'visitors' && b.x + h > o.x / k + 1 && b.x - h < (o.x + o.w) / k - 1 && b.y + h > o.y / k + 1 && b.y - h < (o.y + o.h) / k - 1).map((o) => o.id); });
      check(`${name}: 멈춘 스토리에서 장면을 넘기며 오가면 책상 손님이 나온다. 자막과 겹치지 않는다`, a.id === 'lamp' && a.inside && text.length === 0, { ...a, text });
      if (cdp) await page.touchscreen.tap(a.x, a.y - 10); else await page.mouse.click(a.x, a.y - 10);
      await page.waitForTimeout(450);
      const b = await look(page); await shot(page, `story-${name}-met`);
      check(`${name}: 누르면 잡히고 장면은 넘어가지 않는다`, b.seen.includes('lamp') && b.slide === a.slide && b.card !== null, b);
      await left(page); await page.waitForTimeout(400);
      const frames = await page.evaluate(() => new Promise((done) => { let n = 0; const off = window.__voyage.app.bus.on('frame', () => n++); setTimeout(() => { off(); done(n); }, 900); }));
      check(`${name}: 떠난 뒤 멈춘 스토리는 다시 쉰다`, frames <= 2, frames);
      // 틀어 둔 스토리: 손님이 있는 동안 서 있다가 이어서 튼다
      await page.evaluate(() => { const { app } = window.__voyage; app.director.goto(1); app.director.play(); }); await page.waitForTimeout(200);
      await page.evaluate(() => window.__voyage.app.visitors.show('lamp')); await page.waitForTimeout(300);
      const c = await look(page); await left(page); await page.waitForTimeout(200); const d = await look(page);
      check(`${name}: 틀던 스토리는 멈췄다가 이어진다`, c.id === 'lamp' && c.playing === false && d.playing === true, [c, d]);
      // 서랍을 열면 손님은 떠난다. 서랍은 스토리를 세우지 않으므로, 손님 때문에 세운 것은 도로 튼다
      await page.evaluate(() => { const { app } = window.__voyage; app.director.goto(0); app.director.play(); app.visitors.show('lamp'); }); await page.waitForTimeout(300);
      const e = await look(page); await page.evaluate(() => window.__voyage.app.ui.openPanel('settings')); await page.waitForTimeout(200); const f = await look(page);
      check(`${name}: 손님이 있을 때 서랍을 열면 손님만 떠나고 스토리는 이어진다`, e.playing === false && f.id === null && f.playing === true, [e, f]);
      check(`${name}: 콘솔 문제 없음`, problems.length === 0, problems);
      await context.close();
    }
  },
  // 아무도 나오지 않아야 하는 때, 그리고 귀띔
  async quiet() {
    const context = await newContext(DESK);
    let { page, problems } = await visit(context, 'mode=explore&lang=ko&log=-0.4&freeze=1');
    await page.mouse.move(640, 430); await swing(page, 3); await page.waitForTimeout(300);
    check('고정 화면: 아무도 없고, 만들어 둔 것도 없다', await page.evaluate(() => !window.__voyage.app.visitors && !window.__voyage.app.engine.layers.get('visitors') && !document.querySelector('.visitors__catch')) && (await look(page)).toast === null);
    check('고정 화면: 콘솔 문제 없음', problems.length === 0, problems); await page.close();

    ({ page, problems } = await visit(context, 'mode=explore&lang=ko&log=-0.5'));
    await page.mouse.move(640, 430); let met = null;
    for (let i = 0; i < 70; i++) { await page.mouse.wheel(0, 240); await page.waitForTimeout(45); const v = await look(page); met ??= v.id ?? v.toast; }
    const far = await look(page);
    check('책상에서 우주 끝까지 곧게 가면 아무 일도 없다', met === null && far.log > 26 && far.count === null, { met, far });
    await page.evaluate(() => window.__voyage.app.engine.setView(6)); await page.waitForTimeout(3300);
    await swing(page); await page.waitForTimeout(150);
    const hint = await look(page); await shot(page, 'quiet-hint');
    check('아무도 살지 않는 데서는 귀띔 한 번', hint.toast === KO['missions.hint.moved'] && hint.id === null, hint);
    await page.waitForTimeout(4200); await swing(page, 3); await page.waitForTimeout(150);
    check('귀띔은 다시 나오지 않는다', (await look(page)).toast === null);
    // 나온 손님은 패널이 열리면 물러난다. 패널이 열린 동안에는 나오지 않는다
    await page.evaluate(() => window.__voyage.app.engine.setView(8.45)); await page.waitForTimeout(3300); await swing(page); await peek(page);
    const out1 = (await look(page)).id;
    await page.click('.shell__tool[data-panel="settings"]'); await page.waitForTimeout(150);
    const a = await look(page), refused = await page.evaluate(() => window.__voyage.app.visitors.show('belt'));
    await page.mouse.move(300, 430); await swing(page, 3); const b = await look(page);
    check('패널이 열리면 물러나고, 열린 동안에는 나오지 않는다', out1 === 'farside' && a.id === null && a.button === false && refused === false && b.id === null, [out1, a, b]);
    await page.keyboard.press('Escape'); await page.waitForTimeout(200);
    // 영상 크기로 그리는 동안
    await page.evaluate(() => { const { app } = window.__voyage; app.visitors.show('farside'); app.engine.setFixedSize({ w: 1080, h: 1920 }); }); await page.waitForTimeout(200);
    const c = await look(page), no = await page.evaluate(() => { const { app } = window.__voyage, r = app.visitors.show('belt'); app.engine.setFixedSize(null); return r; });
    check('영상을 만드는 동안에는 나오지 않고, 나와 있던 손님도 사라진다', c.id === null && no === false, c);
    // 멀리 떠나면 흐려져 사라진다
    await page.evaluate(() => { const { app } = window.__voyage; app.engine.setView(3.6); app.visitors.show('roof'); }); await page.waitForTimeout(900);
    const here = (await look(page)).id; await page.evaluate(() => window.__voyage.app.engine.setView(6)); await page.waitForTimeout(700);
    check('배율이 멀어지면 따라오지 않는다', here === 'roof' && (await look(page)).id === null);
    await page.evaluate(() => { const { app } = window.__voyage; app.engine.setView(3.6); app.visitors.show('roof'); }); await page.waitForTimeout(900);
    await page.evaluate(() => { window.__voyage.app.visitors.greet(); window.__voyage.app.missions.reset(); }); await page.waitForTimeout(100);
    check('찾은 것을 잊으면 셈도 사라진다', (await look(page)).count === null);
    check('콘솔 문제 없음', problems.length === 0, problems);
    await context.close();
  },
  async web() {
    for (const [name, url, id] of [['/signals', `${base}/signals`, 'farside'], ['/s/<id>', `${base}/s/AbCdEf0123456789`, 'belt']]) for (const [size, options] of [['desktop', DESK], ['phone', PHONE]]) {
      const context = await newContext(options), { page, problems } = await visit(context, `mode=explore&lang=ko&log=${start(id)}`, url);
      await page.waitForTimeout(700);
      await page.evaluate((log) => window.__voyage.app.engine.setView(log), start(id)); await page.waitForTimeout(3200);
      if (size === 'phone') { const cdp = await context.newCDPSession(page); for (let i = 0; i < 2; i++) { await pinch(page, cdp, 240, 104); await pinch(page, cdp, 104, 240); } } else { await page.mouse.move(640, 430); await swing(page); }
      await peek(page); await page.waitForTimeout(200);
      const a = await look(page); await shot(page, `web-${id}-${size}`);
      check(`${name} ${size}: 여기에도 산다`, a.id === id && a.inside && a.covered.length === 0, a);
      if (size === 'phone') await page.touchscreen.tap(a.x, a.y); else await page.mouse.click(a.x, a.y);
      await page.waitForTimeout(450);
      if (size === 'phone') await page.waitForFunction(() => !document.documentElement.hasAttribute('data-sheet'), null, { timeout: 4000 }).catch(() => {}); // 처음 안내가 떠 있는 동안에는 셈이 비켜 있다
      const b = await look(page); await shot(page, `web-${id}-${size}-met`);
      check(`${name} ${size}: 잡힌다 · 셈이 있다`, b.seen.includes(id) && b.card !== null && b.count === '1 / 7' && await page.isHidden('.explore__fact'), b);
      check(`${name} ${size}: 엄격한 CSP 에서 콘솔 문제 없음, 바깥 요청 없음`, problems.length === 0, problems);
      await context.close();
    }
  },
};

try { for (const [name, run] of Object.entries(PARTS)) if (!only || only.includes(name)) { console.log(`\n${name}`); await run(); } }
finally { await browser.close(); server.closeAllConnections?.(); server.close(); }
console.log(failures.length ? `\n실패 ${failures.length} · 통과 ${passed}\n  ${failures.join('\n  ')}` : `\n모두 통과 (${passed})`);
process.exit(failures.length ? 1 : 0);
