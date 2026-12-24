// 비밀 임무(MISSIONS.md)를 진짜 브라우저로 끝까지 본다: 빌드한 리포트(file://) + 이 컴퓨터의 작은 흉내 서버 + 헤드리스 Chrome.
// 손으로 돌린다 (pnpm check 에 들어 있지 않다). 배포된 서비스에는 닿지 않는다: 흉내 서버 밖으로 나가는 요청은 실패로 센다. 데이터는 가상 데이터(fixtures/)뿐이다.
// 사용법: node tools/missions.e2e.mjs [--shots <폴더>]     (번역이 아직 없는 언어가 있으면 I18N_DRAFT=1)
// 흐름: 찾기 전의 여권 → 승무원 이름과 별자리 → 창백한 푸른 점(마우스 · 키보드) → 왕복 여행 → 언어 → 신호 보내기 → 손님 → 모두 마침과 무지개 → 모두 잊기 → 전화기 → 고정 화면 → 웹 페이지(엄격한 CSP)
import { chromium } from 'playwright-core';
import { createHash } from 'node:crypto';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';
import { GPU_ARGS, ready } from './browser.mjs';
import { buildRankReport } from './rank.fixture.mjs';
import { PAYLOAD } from './signals.fixture.mjs';
import { sharedReport } from './web.fixture.mjs';
import { VISITORS } from '../src/missions/rules.js';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2), shots = args.includes('--shots') ? resolve(args[args.indexOf('--shots') + 1]) : null;
if (shots) mkdirSync(shots, { recursive: true });
let passed = 0;
const failures = [], problems = [];
const check = (name, ok, detail = '') => { if (ok) { passed++; console.log(`  ok    ${name}`); } else { failures.push(name); console.log(`  FAIL  ${name}${detail !== '' ? `\n        ${(typeof detail === 'string' ? detail : JSON.stringify(detail)).slice(0, 1500)}` : ''}`); } };
const section = (title) => console.log(`\n${title}`);
const T = JSON.parse(readFileSync(join(root, 'src/i18n/ko/missions.json'), 'utf8')), CREW = JSON.parse(readFileSync(join(root, 'src/data/crew.json'), 'utf8'));
const STORE = 'token-voyage:missions:v1';

// ───────── 흉내 서버: 링크 만들기와, 서버가 만드는 것처럼 나눈 웹 페이지(스타일 · 스크립트를 따로 주고 CSP 로 인라인을 막는다)
const calls = [], files = new Map();
const POLICY = "default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self'; connect-src 'self'; base-uri 'none'; form-action 'none'";
const server = createServer(async (req, res) => {
  const { pathname } = new URL(req.url, 'http://localhost'), cors = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': 'Authorization, Content-Type', 'Access-Control-Allow-Methods': 'POST, DELETE' };
  if (req.method === 'OPTIONS') { res.writeHead(204, cors); res.end(); return; }
  if (pathname === '/v1/shares') { for await (const part of req) void part; calls.push(req.method); const id = createHash('sha256').update(String(req.headers.authorization)).digest('base64url').slice(0, 16); res.writeHead(200, { ...cors, 'Content-Type': 'application/json' }); res.end(JSON.stringify({ id })); return; }
  if (pathname === '/v1/signals') { res.writeHead(200, { 'Content-Type': 'application/json' }); res.end(JSON.stringify({ signals: [] })); return; }
  const file = files.get(pathname);
  if (file) { res.writeHead(200, { 'Content-Type': file.type, 'Content-Security-Policy': POLICY }); res.end(file.body); return; }
  res.writeHead(204); res.end();
});
await new Promise((done) => server.listen(0, '127.0.0.1', done));
const base = `http://127.0.0.1:${server.address().port}`;
const REPORT = `file://${buildRankReport({ fixture: 'medium', url: base, name: 'missions-e2e' })}`;
function webPage(path, payload) {
  writeFileSync(join(root, 'out/missions-e2e-web.json'), JSON.stringify(payload));
  const built = spawnSync(process.execPath, ['build.mjs', '--quiet', '--data', 'out/missions-e2e-web.json', '--out', 'out/missions-e2e-web.html'], { cwd: root, encoding: 'utf8' });
  if (built.status !== 0) throw new Error(`빌드 실패:\n${built.stdout}\n${built.stderr}`);
  let n = 0;
  const html = readFileSync(join(root, 'out/missions-e2e-web.html'), 'utf8')
    .replace(/<style>([\s\S]*?)<\/style>/g, (_, body) => { const as = `${path}/${n++}.css`; files.set(as, { type: 'text/css', body }); return `<link rel="stylesheet" href="${as}">`; })
    .replace(/<script(?![^>]*json)([^>]*)>([\s\S]*?)<\/script>/g, (_, attrs, body) => { const as = `${path}/${n++}.js`; files.set(as, { type: 'text/javascript', body }); return `<script${attrs} src="${as}"></script>`; });
  files.set(path, { type: 'text/html; charset=utf-8', body: html });
}

const browser = await chromium.launch({ channel: 'chrome', headless: true, args: GPU_ARGS });
async function newContext(options = {}) {
  const context = await browser.newContext({ viewport: { width: 1280, height: 800 }, locale: 'ko-KR', timezoneId: 'Asia/Seoul', ...options });
  await context.addInitScript(() => { try { localStorage.setItem('token-voyage:explore:v1', '1'); } catch { /* about:blank */ } }); // 탐색 안내는 이미 보았다
  context.on('page', (page) => {
    page.on('pageerror', (e) => problems.push(`[pageerror] ${e.message}`));
    page.on('console', (m) => { if (['error', 'warning'].includes(m.type()) && !/favicon/.test(m.text())) problems.push(`[${m.type()}] ${m.text().slice(0, 300)}`); });
    page.on('request', (r) => { if (!/^(file|data|blob):/.test(r.url()) && !r.url().startsWith(`${base}/`)) problems.push(`[network] ${r.url()}`); });
  });
  return context;
}
const open = async (context, url, hash) => { const page = await context.newPage(); await page.goto(`${url}#${hash}`); if (/freeze=1/.test(hash)) await ready(page, problems); else await page.waitForFunction(() => window.__voyage?.app?.engine?.running, null, { timeout: 15000 }); await page.waitForTimeout(500); return page; };
const shot = async (page, name) => { if (shots) await page.screenshot({ path: join(shots, `${name}.png`) }); };
const state = (page) => page.evaluate((k) => JSON.parse(localStorage.getItem(k)), STORE);
const mode = (page, id) => page.evaluate((m) => window.__voyage.app.settings.set('mode', m), id);
const view = async (page, log) => { await page.evaluate((l) => window.__voyage.app.engine.setView(l), log); await page.waitForTimeout(350); };
const drawn = (page) => page.innerText('.missions');
const focused = (page) => page.evaluate(() => document.activeElement?.dataset.key ?? document.activeElement?.className);
const card = (page) => page.evaluate(() => { const c = document.querySelector('.explore__fact:not([hidden])'); return c ? { title: c.querySelector('h2').textContent, text: c.innerText } : null; });
const toast = (page, text, ms = 9000) => page.waitForFunction((s) => { const n = document.querySelector('.shell__toast:not([hidden])'); return n && n.textContent.includes(s); }, text, { timeout: ms }).then(() => true, () => false);
// 밀린 토스트가 모두 지나갈 때까지 기다린다 (1.6초 동안 아무것도 뜨지 않으면 조용한 것이다)
const quiet = async (page) => { for (let still = 0; still < 8;) { await page.waitForTimeout(200); still = (await page.locator('.shell__toast:not([hidden])').count()) ? 0 : still + 1; } };
const rainbow = (page) => page.evaluate(() => { const { app } = window.__voyage; let u = null; app.engine.layers.get('reach').object.traverse((o) => { if (o.material?.uniforms?.uRainbow) u = o.material.uniforms.uRainbow.value; }); return u; });
const crewShown = (page) => page.evaluate(() => window.__voyage.app.engine.labels.list().filter((d) => String(d.label.id).startsWith('galaxy:crew')).map((d) => d.label.text));
// 레일을 끌어 배율을 옮긴다 (0 = 맨 위 …)
async function dragRail(page, stops) {
  const r = await page.evaluate(() => { const b = document.querySelector('.rail__track').getBoundingClientRect(); return { x: b.left + b.width / 2, y: b.top, h: b.height }; });
  await page.mouse.move(r.x, r.y + r.h * stops[0]); await page.mouse.down();
  for (const s of stops.slice(1)) await page.mouse.move(r.x, r.y + r.h * s, { steps: 14 });
  await page.mouse.up(); await page.waitForTimeout(400);
}

try {
  section('찾기 전');
  let context = await newContext(), page = await open(context, REPORT, 'mode=passport');
  check('기록이 없다', (await state(page)) === null);
  const before = await page.evaluate(() => { const s = document.querySelector('.missions'); return { last: s === s.parentElement.lastElementChild, text: s.innerText, guests: s.querySelectorAll('.missions__guest').length, met: s.querySelectorAll('.is-met').length, open: s.querySelector('details')?.open, reset: s.querySelectorAll('[data-key="missions-reset"]').length }; });
  check('여권의 맨 끝에 수수께끼 한 줄과 일곱 윤곽선뿐이다', before.last && before.text.includes(T['missions.about']) && before.guests === 7 && before.met === 0 && before.open === false && before.reset === 0 && !before.text.includes(T['missions.m.dot.name']), before);
  await page.locator('.missions').scrollIntoViewIfNeeded(); await page.waitForTimeout(500); await shot(page, 'none');
  await page.focus('[data-key="missions-riddles"]'); await page.keyboard.press('Enter'); await page.waitForTimeout(200);
  const riddles = await drawn(page);
  check('펼치면 임무마다 수수께끼가 있고 이름은 없다', ['guests', 'signal', 'dot', 'trip', 'polyglot', 'crew', 'voyager'].every((id) => riddles.includes(T[`missions.riddle.${id}`]) && !riddles.includes(T[`missions.m.${id}.text`])), riddles);
  check('접혀 있던 우표도 그려졌다', await page.evaluate(() => [...document.querySelectorAll('.missions__art--mark')].every((c) => c.width > 40 && c.getContext('2d').getImageData(0, 0, c.width, c.height).data.some((v) => v))));
  await shot(page, 'none-open');

  section('승무원');
  await page.fill('#missions-crew', 'not_a_name'); await page.keyboard.press('Enter');
  check('GitHub 이름이 아니면 적지 않는다', (await drawn(page)).includes(T['missions.crew.bad']) && (await state(page)) === null && (await page.getAttribute('#missions-crew', 'aria-invalid')) === 'true');
  await page.fill('#missions-crew', '@somebody-else'); await page.click('[data-key="missions-check"]'); await page.waitForTimeout(200);
  check('명단에 없으면 없다고 말하고, 이름은 이 브라우저에만 남는다', (await drawn(page)).includes(T['missions.crew.none']) && (await state(page)).notes.crew === 'somebody-else' && !(await state(page)).done.length && calls.length === 0, await state(page));
  check('이름을 적던 칸이 그대로 있다', (await page.inputValue('#missions-crew')) === '@somebody-else');
  await page.fill('#missions-crew', `@${CREW[0].github.toUpperCase()}`); await page.focus('#missions-crew'); await page.keyboard.press('Enter'); await page.waitForTimeout(300);
  check('@ 와 대소문자를 가리지 않고 찾는다', (await state(page)).done.join() === 'crew' && (await drawn(page)).includes(T['missions.crew.found'].replace('{name}', CREW[0].github)) && (await focused(page)) === 'missions-found', [await state(page), await focused(page)]);
  check('조용한 토스트 하나: 어디에 적혔는지도 말한다', await toast(page, T['missions.toast.first'].replace('{name}', T['missions.m.crew.name'])));
  check('하나라도 마치면 임무가 펼쳐져 있다', (await page.locator('.missions details').count()) === 0 && (await page.locator('.missions__card').count()) === 7);
  await shot(page, 'crew-found');
  await page.click('[data-key="missions-star"]'); await page.waitForFunction(() => document.querySelector('.explore__fact:not([hidden])'), null, { timeout: 9000 });
  const star = await card(page);
  check('내 별 앞으로 날아가 카드를 연다', star.title === CREW[0].github && star.text.includes(CREW[0].for) && star.text.includes(T['missions.crew.title']), star);
  check('별자리와 이름이 보인다', (await crewShown(page)).includes(CREW[0].github) && (await crewShown(page)).includes(T['missions.crew.title']), await crewShown(page));
  await shot(page, 'star');
  await page.keyboard.press('Escape'); await page.evaluate(() => window.__voyage.app.ui.openPanel('settings')); await page.waitForTimeout(400);
  check('서랍이 열려 있는 동안에는 없다', (await crewShown(page)).length === 0); await page.keyboard.press('Escape'); await page.waitForTimeout(400);
  check('닫으면 다시 보인다', (await crewShown(page)).length > 0);
  await mode(page, 'story'); await view(page, 19.5);
  check('스토리에는 없다', (await crewShown(page)).length === 0);
  await mode(page, 'explore');

  section('창백한 푸른 점');
  const origin = () => page.evaluate(() => { const e = window.__voyage.app.engine, v = e.camera.position.clone().set(0, 0, 0).project(e.camera); return { x: (v.x * 0.5 + 0.5) * e.size.w, y: (0.5 - v.y * 0.5) * e.size.h }; });
  const poke = async () => { const p = await origin(); await page.mouse.click(p.x, p.y); await page.waitForTimeout(300); };
  await view(page, 11); await poke(); check('해왕성 안쪽에서는 아직이다', !(await state(page)).done.includes('dot')); await page.keyboard.press('Escape');
  await view(page, 14.2); await poke();
  const dot = await card(page);
  check('멀리서 지구를 누르면 카드가 열리고 임무를 마친다', dot?.title === T['missions.m.dot.name'] && /1990/.test(dot.text) && /60억/.test(dot.text) && (await state(page)).done.includes('dot'), dot);
  await shot(page, 'dot');
  check('토스트가 이름을 말한다', await toast(page, T['missions.toast.one'].replace('{name}', T['missions.m.dot.name'])));
  await page.click('.explore__fact-go'); await page.waitForFunction(() => window.__voyage.app.engine.view.log < 7.2, null, { timeout: 9000 }); check('집으로 돌아가는 단추', true); await page.keyboard.press('Escape');
  {
    const other = await newContext(), keys = await open(other, REPORT, 'mode=explore'); await view(keys, 14.2);
    await keys.focus('.explore__inview'); await keys.keyboard.press('Enter'); await keys.waitForTimeout(200);
    const rows = await keys.evaluate(() => [...document.querySelectorAll('.explore__item')].map((n) => n.dataset.id)), at = rows.indexOf('stars:sun');
    for (let i = 0; i < at; i++) await keys.keyboard.press('ArrowDown');
    await keys.keyboard.press('Enter'); await keys.waitForTimeout(300);
    check('키보드로: 보이는 것에서 태양계 전체를 골라도 된다', at >= 0 && (await state(keys))?.done.includes('dot'), rows); await other.close();
  }

  section('왕복 여행');
  await view(page, -0.5); await page.waitForTimeout(300);
  await page.focus('.rail'); await page.keyboard.press('End'); await page.waitForTimeout(300); await page.keyboard.press('Home'); await page.waitForTimeout(300);
  const ends = await page.evaluate(() => window.__voyage.app.engine.view.log);
  check('레일의 Home · End 로 건너뛴 것은 여행이 아니다', !(await state(page)).done.includes('trip'), ends);
  await view(page, -0.5); await dragRail(page, [0.999, 0.001, 0.999]);
  check('레일을 끌어 우주 끝까지 갔다 오면 마친다', (await state(page)).done.includes('trip'), await page.evaluate(() => window.__voyage.app.engine.view.log));
  {
    const other = await newContext(), keys = await open(other, REPORT, 'mode=explore'); await view(keys, -0.5);
    await keys.focus('.rail');
    for (const key of ['PageUp', 'PageDown', 'PageUp']) { for (let i = 0; i < 36; i++) await keys.keyboard.press(key); await keys.waitForTimeout(900); }
    check('키보드로도 다녀올 수 있다', (await state(keys))?.done.includes('trip') ?? false, await keys.evaluate(() => window.__voyage.app.engine.view.log)); await other.close();
  }
  {
    const other = await newContext({ reducedMotion: 'reduce' }), wheel = await open(other, REPORT, 'mode=explore'); await view(wheel, -0.5); await wheel.mouse.move(500, 400);
    for (const d of [240, -240]) for (let i = 0; i < 70; i++) await wheel.mouse.wheel(0, d);
    await wheel.waitForTimeout(500);
    check('휠로, 움직임을 줄인 화면에서도', (await state(wheel))?.done.includes('trip') ?? false, await wheel.evaluate(() => window.__voyage.app.engine.view.log)); await other.close();
  }

  section('열네 개의 인사');
  await toast(page, T['missions.m.trip.name']);
  for (const lang of ['en', 'ja', 'fr']) { await page.selectOption('.shell__lang', lang); await page.waitForTimeout(250); }
  check('네 가지까지는 아직이다', !(await state(page)).done.includes('polyglot') && (await state(page)).notes.langs.length === 4, await state(page));
  await page.selectOption('.shell__lang', 'de'); await page.waitForTimeout(250); await page.selectOption('.shell__lang', 'ko'); await page.waitForTimeout(250);
  check('다섯 가지면 마친다', (await state(page)).done.includes('polyglot'));

  section('신호 보내기');
  await page.click('.shell__tool[data-panel="share"]'); await page.waitForSelector('.share [data-key="make"]');
  await page.click('.share [data-key="make"]'); await page.waitForSelector('.share [data-key="copy"]'); await page.waitForTimeout(300);
  check('링크를 만든 것만으로는 세지 않는다', !(await state(page)).counts.signal);
  await page.click('.share__links [data-key="copy"]'); await page.click('.share__links [data-key="copy"]'); await page.waitForTimeout(200);
  check('복사는 한 번, 잇달아 눌러도 한 번이다', (await state(page)).counts.signal === 1 && (await state(page)).done.includes('signal:1'), await state(page));
  const requests = calls.length; await page.waitForTimeout(300); check('센 것을 어디에도 보내지 않는다', calls.length === requests && requests === 1, calls);
  await page.keyboard.press('Escape');

  section('손님');
  await quiet(page);
  await mode(page, 'explore'); await view(page, -0.3); await page.waitForTimeout(600);
  const came = await page.evaluate(() => window.__voyage.app.visitors?.show('lamp') ?? false);
  if (came) { await page.waitForTimeout(1200); await shot(page, 'visitor'); await page.focus('.visitors__catch'); await page.keyboard.press('Enter'); await page.waitForTimeout(300); }
  else await page.evaluate(() => window.__voyage.app.missions.caught('lamp'));
  check('손님을 만나면 첫 단계', (await state(page)).done.includes('guests:1'), await state(page));
  check('손님의 말풍선이 떠 있는 동안에는 토스트가 없다', await page.evaluate(() => !document.querySelector('.visitors__card:not([hidden])') || !document.querySelector('.shell__toast:not([hidden])')));
  check('그 뒤에 한 줄', await toast(page, T['missions.m.guests.name'], 12000));

  section('모두 마침');
  await page.evaluate((ids) => { const { missions } = window.__voyage.app; for (const id of ids) missions.caught(id); for (let i = 0; i < 9; i++) missions.bump('signal'); }, VISITORS);
  await page.waitForTimeout(100);
  check('한꺼번에 끝나도 토스트는 하나', (await toast(page, T['missions.toast.all'], 9000)) && (await state(page)).done.includes('voyager'), await state(page));
  await view(page, 1.2); await page.waitForTimeout(500); check('줄이 무지개색이 된다', (await rainbow(page)) === 1); await shot(page, 'shimmer');
  await page.evaluate(() => window.__voyage.app.engine.setFixedSize({ w: 640, h: 360 })); check('영상 크기로 그리는 동안에는 아니다', (await rainbow(page)) === 0); await page.evaluate(() => window.__voyage.app.engine.setFixedSize(null));
  await mode(page, 'passport'); await page.waitForTimeout(400); await page.locator('.missions__card--voyager').scrollIntoViewIfNeeded(); await page.waitForTimeout(1800); await shot(page, 'all');
  check('여권: 일곱 손님의 이름과 금빛 여행자, 켜진 스위치', (await page.locator('.missions__guest.is-met').count()) === 7 && (await page.locator('.missions__card--gold').count()) === 1 && (await page.isChecked('#missions-shimmer')) && (await page.getAttribute('#missions-shimmer', 'role')) === 'switch');
  await page.focus('#missions-shimmer'); await page.keyboard.press('Space'); await mode(page, 'explore'); await page.waitForTimeout(500); check('같은 자리에서 끈다', (await rainbow(page)) === 0);
  await page.close(); page = await open(context, REPORT, 'mode=explore&log=1.2'); check('다음에 열면 꺼져 있다', (await rainbow(page)) === 0 && !(await toast(page, '', 1500)));
  await page.close(); page = await open(context, REPORT, 'mode=explore&log=1.2&freeze=1'); await page.evaluate(() => { window.__voyage.app.missions.shimmer = true; window.__voyage.app.engine.renderFrame(0); }); check('고정 화면에서는 켤 수 없다', (await rainbow(page)) === 0);
  await page.evaluate(() => { window.__voyage.app.engine.setView(19.5); window.__voyage.app.engine.renderFrame(0); }); check('고정 화면에는 별자리도 없다', (await crewShown(page)).length === 0); await page.close();

  section('모두 잊기');
  page = await open(context, REPORT, 'mode=passport');
  await page.click('[data-key="missions-reset"]');
  check('한 번 더 묻고, 포커스는 그대로 두기에', (await drawn(page)).includes(T['missions.reset.ask']) && (await focused(page)) === 'missions-keep'); await shot(page, 'reset');
  await page.keyboard.press('Enter'); check('그대로 두면 아무 일도 없다', (await focused(page)) === 'missions-reset' && (await state(page)).done.length > 8);
  await page.click('[data-key="missions-reset"]'); await page.click('[data-key="missions-forget"]'); await page.waitForTimeout(200);
  const empty = await state(page);
  check('모두 잊으면 처음처럼 수수께끼 하나', !empty.seen.length && !empty.done.length && !Object.keys(empty.counts).length && empty.notes.crew === '' && !empty.notes.langs.length && (await page.locator('.missions details:not([open])').count()) === 1 && (await focused(page)) === 'missions-title', [empty, await focused(page)]);
  await context.close();

  section('전화기');
  context = await newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });
  await context.addInitScript(([k, v]) => { try { localStorage.setItem(k, v); } catch { /* about:blank */ } }, [STORE, JSON.stringify({ seen: VISITORS, done: ['dot', 'trip', 'polyglot', 'crew', 'voyager'], counts: { signal: 4 }, notes: { crew: CREW[0].github, langs: ['ko', 'en', 'ja', 'fr', 'de'] } })]);
  page = await open(context, REPORT, 'mode=passport');
  const fit = await page.evaluate(() => { const s = document.querySelector('.missions').getBoundingClientRect(); return { over: document.documentElement.scrollWidth - innerWidth, out: [...document.querySelectorAll('.missions *')].filter((n) => n.checkVisibility() && !n.classList.contains('sr-only') && (n.getBoundingClientRect().right > s.right + 1 || n.getBoundingClientRect().left < s.left - 1)).map((n) => n.className) }; });
  check('넘치지 않는다', fit.over <= 0 && !fit.out.length, fit);
  await page.locator('.missions').evaluate((n) => n.scrollIntoView()); await page.waitForTimeout(2200); await shot(page, 'phone-1');
  await page.locator('.missions__card--voyager').scrollIntoViewIfNeeded(); await page.waitForTimeout(1600); await shot(page, 'phone-2');
  await page.tap('[data-key="missions-star"]'); await page.waitForFunction(() => document.querySelector('.explore__fact:not([hidden])'), null, { timeout: 9000 }); await page.waitForTimeout(300); await shot(page, 'phone-star');
  check('별 앞의 카드', (await card(page)).title === CREW[0].github); await context.close();

  section('웹 페이지');
  webPage('/s/AbCdEf0123456789', sharedReport({ url: `${base}/s/AbCdEf0123456789?l=ko` })); webPage('/signals', PAYLOAD);
  for (const [name, path] of [['공유된 여행', '/s/AbCdEf0123456789'], ['신호', '/signals']]) {
    context = await newContext(); page = await open(context, base + path, 'mode=explore'); await page.waitForTimeout(600);
    check(`${name}: 여권이 없다`, (await page.locator('.missions').count()) === 0);
    await view(page, 14.2); const p = await page.evaluate(() => { const e = window.__voyage.app.engine, v = e.camera.position.clone().set(0, 0, 0).project(e.camera); return { x: (v.x * 0.5 + 0.5) * e.size.w, y: (0.5 - v.y * 0.5) * e.size.h }; });
    await page.mouse.click(p.x, p.y);
    check(`${name}: 마치면 토스트로만 말한다`, (await toast(page, T['missions.toast.one'].replace('{name}', T['missions.m.dot.name']))) && (await state(page)).done.join() === 'dot', await state(page));
    await shot(page, `web-${path.slice(1, 3).replace('/', '')}`);
    await context.close();
  }
} finally { await browser.close().catch(() => {}); server.close(); server.closeAllConnections?.(); }

section('전체');
check('콘솔 오류 · 바깥 요청이 없다', problems.length === 0, [...new Set(problems)].join('\n        '));
console.log(`\n${passed}개 통과, ${failures.length}개 실패${failures.length ? `\n  ${failures.join('\n  ')}` : ''}`);
if (failures.length) process.exitCode = 1;
