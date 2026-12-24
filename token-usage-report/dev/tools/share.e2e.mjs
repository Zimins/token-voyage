// 공유 링크와 공유된 웹 페이지를 진짜 브라우저로 끝까지 본다: 빌드한 리포트(file://) + 이 컴퓨터의 작은 흉내 서버 + 헤드리스 Chrome.
// 손으로 돌린다 (pnpm check 에 들어 있지 않다). 배포된 서비스에는 닿지 않는다: 흉내 서버 밖으로 나가는 요청은 실패로 센다. 데이터는 가상 데이터(fixtures/)뿐이다.
// 사용법: I18N_DRAFT=1 node tools/share.e2e.mjs [--shots <폴더>]   (I18N_DRAFT 는 번역이 끝나기 전에만 필요하다)
// 흐름: 누르기 전(요청 0) → 만들고 복사 → 다시 열어 한 번에 복사 → 이름 저장 → 숫자가 다른 리포트 → 오류들 → 지우기 → 탭 둘 → 낭독기 · 포커스
//       → 웹 페이지: #plain, 위쪽 막대, 복사, 합계 네 가지에서 화면과 라벨의 모든 글, WebGL 없음.
import { chromium } from 'playwright-core';
import { createHash } from 'node:crypto';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';
import { GPU_ARGS, NO_WEBGL_ARGS, ready } from './browser.mjs';
import { buildRankReport } from './rank.fixture.mjs';
import { DATED, OWNER, TOTALS, sharedReport } from './web.fixture.mjs';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2), shots = args.includes('--shots') ? resolve(args[args.indexOf('--shots') + 1]) : null;
if (shots) mkdirSync(shots, { recursive: true });
let passed = 0;
const failures = [];
const check = (name, ok, detail = '') => { if (ok) { passed++; console.log(`  ok    ${name}`); } else { failures.push(name); console.log(`  FAIL  ${name}${detail ? `\n        ${String(typeof detail === 'string' ? detail : JSON.stringify(detail)).slice(0, 4000)}` : ''}`); } };
const section = (title) => console.log(`\n${title}`);

// ───────── 흉내 서버 (SHARE.md §3 의 답만 한다)
const shares = new Map(), calls = [], pages = new Map();
let fault = null; // 다음 요청 하나에만: (req, res) => 답 또는 끊기
const idOf = (key) => createHash('sha256').update(key).digest('base64url').slice(0, 16);
const server = createServer(async (req, res) => {
  const cors = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': 'Authorization, Content-Type', 'Access-Control-Allow-Methods': 'POST, DELETE' };
  const send = (status, body = null) => { res.writeHead(status, { ...cors, 'Content-Type': 'application/json' }); res.end(body ? JSON.stringify(body) : undefined); };
  const { pathname } = new URL(req.url, 'http://localhost');
  if (req.method === 'OPTIONS') { send(204); return; }
  if (pathname === '/v1/shares') {
    let text = ''; for await (const part of req) text += part;
    const key = String(req.headers.authorization).replace('Bearer ', '');
    calls.push({ method: req.method, key, body: text ? JSON.parse(text) : null, headers: req.headers });
    if (fault) { const f = fault; fault = null; await f(req, send); return; }
    if (req.method === 'DELETE') { shares.delete(key); send(204); return; }
    shares.set(key, JSON.parse(text)); send(200, { id: idOf(key) }); return;
  }
  if (pages.has(pathname)) { res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' }); res.end(pages.get(pathname)); return; }
  res.writeHead(404); res.end();
});
await new Promise((done) => server.listen(0, '127.0.0.1', done));
const base = `http://127.0.0.1:${server.address().port}`;
const MEDIUM = `file://${buildRankReport({ fixture: 'medium', url: base, name: 'share-e2e-medium' })}`, SMALL = `file://${buildRankReport({ fixture: 'small', url: base, name: 'share-e2e-small' })}`;

// 서버가 만드는 페이지처럼: 앱 옆에 글로 된 #plain 이 있다
function sharedPage(path, payload) {
  writeFileSync(join(root, 'out/share-e2e-web.json'), JSON.stringify(payload));
  const built = spawnSync(process.execPath, ['build.mjs', '--quiet', '--data', 'out/share-e2e-web.json', '--out', 'out/share-e2e-web.html'], { cwd: root, encoding: 'utf8' });
  if (built.status !== 0) throw new Error(`빌드 실패:\n${built.stdout}\n${built.stderr}`);
  const html = readFileSync(join(root, 'out/share-e2e-web.html'), 'utf8');
  pages.set(path, html.replace('<div id="app"', () => '<main id="plain" style="position:fixed;inset:0;z-index:1;overflow:auto;background:#05060a;color:#fff"><h1>PLAIN</h1></main>\n<div id="app"'));
}

const problems = [], visitors = { ko: visitorTexts('ko'), en: visitorTexts('en') };
async function newContext(browser, { lang = 'ko-KR', size = { width: 1280, height: 800 }, ...rest } = {}) {
  const context = await browser.newContext({ viewport: size, locale: lang, ...rest });
  context.on('page', (page) => {
    page.on('pageerror', (e) => problems.push(`[pageerror] ${e.message}`));
    page.on('console', (m) => { if (['error', 'warning'].includes(m.type()) && !/Failed to load resource|\[share\] the service refused/.test(m.text())) problems.push(`[${m.type()}] ${m.text().slice(0, 300)}`); });
    page.on('request', (r) => { if (!/^(file|data|blob):/.test(r.url()) && !r.url().startsWith(`${base}/`)) problems.push(`[network] ${r.url()}`); });
  });
  return context;
}
const open = async (context, url, hash = 'mode=explore&log=7&freeze=1') => { const page = await context.newPage(); await page.goto(`${url}#${hash}`); await ready(page, problems); return page; };
const shot = async (page, name) => { if (shots) await page.screenshot({ path: join(shots, `${name}.png`) }); };
const press = (page, key) => page.click(`.share [data-key="${key}"]`);
const shareButton = (page) => page.click('.shell__tool[data-panel="share"]');
const drawer = (page) => page.innerText('.share');
const record = (page) => page.evaluate((k) => JSON.parse(localStorage.getItem(k)), `token-voyage:share:v1:${base}`);
const focused = (page) => page.evaluate(() => document.activeElement?.dataset.key ?? document.activeElement?.tagName);
const announced = (page) => page.evaluate(() => [...document.querySelectorAll('[aria-live]')].map((n) => n.textContent).join(' '));
const says = (page, text) => page.waitForFunction((s) => document.querySelector('.share')?.innerText.includes(s), text, { timeout: 5000 }).then(() => true, () => false);
// 클립보드에 정말 들어갔는지는 다른 탭에 붙여 넣어 본다
async function pasted(context) {
  const page = await context.newPage();
  await page.setContent('<textarea autofocus></textarea>'); await page.focus('textarea');
  await page.keyboard.press('ControlOrMeta+V');
  const text = await page.inputValue('textarea'); await page.close();
  return text;
}
const T = Object.assign({}, ...['share', 'web', 'story'].map((m) => JSON.parse(readFileSync(join(root, `src/i18n/ko/${m}.json`), 'utf8'))));

const browser = await chromium.launch({ channel: 'chrome', headless: true, args: GPU_ARGS });
try {
  section('리포트: 만들기 전');
  let context = await newContext(browser), page = await open(context, MEDIUM);
  await shareButton(page);
  await page.waitForSelector('.share [data-key="make"]');
  check('서랍을 열어도 요청도 기록도 없다', calls.length === 0 && (await record(page)) === null, calls);
  check('포커스는 단추가 아니라 설명글에 있다', (await focused(page)) === 'lead', await focused(page));
  check('신호 표시는 꺼져 있고 이름은 비어 있다', await page.evaluate(() => !document.querySelector('#share-listed').checked && document.querySelector('#share-name').value === ''));
  check('이미지 도구는 접혀 있다', await page.evaluate(() => !document.querySelector('.share__fold').open));
  await press(page, 'models');
  const shown = await page.evaluate(() => [...document.querySelectorAll('.share__row')].map((r) => r.lastElementChild.textContent.replace(/\D/g, '')).map(Number));
  await shot(page, 'new');

  section('만들고 복사');
  let release; const held = new Promise((r) => { release = r; });
  fault = async (req, send) => { await held; const { key, body } = calls.at(-1); shares.set(key, body); send(200, { id: idOf(key) }); };
  await press(page, 'make'); await page.evaluate(() => document.querySelector('.share [data-key="make"]').click()); // Playwright 의 click 은 잠긴 단추가 풀리기를 기다린다
  check('만드는 동안의 글', await says(page, T['share.link.making'])); await shot(page, 'working');
  release();
  check('복사했다고 말한다', await says(page, T['share.link.copied']));
  const url = `${base}/s/${(await record(page)).id}?l=ko`;
  check('두 번 눌러도 요청은 하나', calls.length === 1, calls.length);
  check('본문은 이름 · 표시 · 모델뿐이고 화면에 보인 숫자와 같다', JSON.stringify(Object.keys(calls[0].body)) === '["name","listed","models"]' && JSON.stringify(calls[0].body.models.map((m) => m.tokens)) === JSON.stringify(shown) && calls[0].body.name === null && calls[0].body.listed === false, calls[0].body);
  check('쿠키도 Referer 도 없다', !calls[0].headers.cookie && !calls[0].headers.referer);
  check('file:// 에서 클립보드에 링크가 들어갔다', (await pasted(context)) === url, await pasted(context));
  check('주소가 보이고 포커스는 복사 단추에', (await page.inputValue('#share-address')) === url && (await focused(page)) === 'copy');
  check('낭독기에 알린다', (await announced(page)).includes(T['share.link.copied']));
  const mail = await page.getAttribute('.share [data-key="mail"]', 'href');
  check('이메일 링크: 받는 사람 없이, 공유 링크가 본문에', mail.startsWith('mailto:?subject=') && decodeURIComponent(mail).includes(url), mail);
  await shot(page, 'made');

  section('다시 열어 한 번에 복사, 이름 저장');
  await page.close(); page = await open(context, MEDIUM);
  await shareButton(page);
  check('위쪽 단추 한 번으로 복사된다 (요청 없음)', (await says(page, T['share.link.copied'])) && calls.length === 1);
  await page.fill('#share-name', 'http://x'); await press(page, 'save');
  check('쓸 수 없는 이름은 보내지 않는다', calls.length === 1 && (await focused(page)) === 'name' && (await page.getAttribute('#share-name', 'aria-invalid')) === 'true');
  await shot(page, 'badname');
  await page.fill('#share-name', '하늘'); await page.check('#share-listed'); await shot(page, 'edited'); await press(page, 'save');
  check('이름과 표시를 저장한다. 주소는 그대로', (await says(page, T['share.link.saved'])) && calls.at(-1).body.name === '하늘' && calls.at(-1).body.listed === true && (await page.inputValue('#share-address')) === url);
  check('바꾼 것이 없으면 저장 단추도 없다', await page.isHidden('.share [data-key="save"]'));

  section('숫자가 다른 리포트');
  const other = await open(context, SMALL, 'mode=story&slide=summary&freeze=1'), before = calls.length;
  check('스토리 끝의 단추는 링크를 말한다', (await other.innerText('.story__actions, [class*="story__action"]')).includes(T['story.actions.link']));
  await other.click(`button:has-text("${T['story.actions.link']}")`);
  await other.waitForSelector('.share [data-key="update"]');
  check('저절로 바꾸지 않고, 복사도 이메일도 앞세우지 않는다', calls.length === before && (await other.locator('.share [data-key="mail"]').count()) === 0 && !(await drawer(other)).includes(T['share.link.copied']));
  await shot(other, 'stale');
  await press(other, 'update');
  check('누르면 같은 주소에서 숫자만 바뀐다', (await says(other, T['share.link.copied'])) && calls.length === before + 1 && (await other.inputValue('#share-address')) === url && shares.size === 1);
  await other.close();

  section('오류');
  await page.bringToFront();
  for (const [code, answer] of [['rate', (_r, send) => send(429, { error: { code: 'x' } })], ['rejected', (_r, send) => send(422, { error: { code: 'x' } })], ['server', (_r, send) => send(500)], ['offline', null]]) {
    if (!(await page.locator('.share').count())) await shareButton(page);
    fault = answer; await context.setOffline(!answer); await press(page, 'update'); // 연결만 끊으면 Chrome 이 한 번 더 보낸다
    check(`${code}: 무엇이 잘못됐는지 말하고 링크는 남는다`, (await says(page, T[`share.link.error.${code}`])) && (await record(page)).made && (await page.inputValue('#share-address')) === url);
  }
  await context.setOffline(false); await shot(page, 'error');

  section('지우기');
  await press(page, 'remove');
  check('한 번 더 묻고, 포커스는 그대로 두기에', (await says(page, T['share.link.removeAsk'])) && (await focused(page)) === 'keep'); await shot(page, 'ask');
  await page.keyboard.press('Enter');
  check('그대로 두면 아무 일도 없다', (await focused(page)) === 'remove' && calls.at(-1).method === 'POST');
  await press(page, 'remove'); await press(page, 'remove-yes');
  check('204 뒤에 지웠다고 말한다', (await says(page, T['share.link.removed'])) && calls.at(-1).method === 'DELETE' && shares.size === 0 && (await record(page)) === null); await shot(page, 'removed');

  section('답이 없었던 첫 요청');
  await context.setOffline(true); await press(page, 'make');
  check('열쇠를 지키고 지울 길을 준다', (await says(page, T['share.link.unsure'])) && (await record(page)).made === false && (await page.locator('.share [data-key="remove"]').count()) === 1); await shot(page, 'unsure'); await context.setOffline(false);
  await press(page, 'make');
  check('다시 누르면 만들어진다', await says(page, T['share.link.copied']));

  section('탭 둘');
  const two = await open(context, MEDIUM); await shareButton(two); await two.waitForSelector('#share-address');
  await press(two, 'remove'); await press(two, 'remove-yes'); await says(two, T['share.link.removed']);
  await page.waitForSelector('.share [data-key="make"]', { timeout: 5000 }).catch(() => {});
  check('한 탭에서 지우면 다른 탭도 안다', (await page.locator('.share [data-key="make"]').count()) === 1);
  await context.close();

  section('저장할 수 없는 브라우저 · 복사할 수 없는 브라우저');
  context = await newContext(browser);
  await context.addInitScript(() => { Storage.prototype.setItem = () => { throw new Error('quota'); }; });
  page = await open(context, MEDIUM); await shareButton(page); const sent = calls.length; await press(page, 'make');
  check('저장하지 못하면 보내지 않는다', (await says(page, T['share.link.error.storage'])) && calls.length === sent); await context.close();
  context = await newContext(browser);
  await context.addInitScript(() => { Object.defineProperty(navigator, 'clipboard', { value: undefined }); Document.prototype.execCommand = () => false; });
  page = await open(context, MEDIUM); await shareButton(page); await press(page, 'make');
  check('복사하지 못하면 주소를 골라 보여 준다', (await says(page, T['share.link.copyFail'])) && (await page.evaluate(() => { const a = document.activeElement; return a.id === 'share-address' && a.selectionEnd === a.value.length && a.selectionStart === 0; }))); await shot(page, 'copyfail');
  await context.close();
  context = await newContext(browser);
  await context.addInitScript(() => { Object.defineProperty(navigator, 'clipboard', { value: undefined }); });
  page = await open(context, MEDIUM); await shareButton(page); await press(page, 'make'); await says(page, T['share.link.copied']);
  const byHand = `${base}/s/${(await record(page)).id}?l=ko`; await context.close();
  context = await newContext(browser);
  check('클립보드 API 가 없어도 복사된다 (execCommand)', (await pasted(context)) === byHand);
  await context.close();

  // ───────── 웹 페이지
  section('공유된 웹 페이지');
  const PATH = '/s/AbCdEf0123456789', web = (extra) => sharedReport({ url: `${base}${PATH}?l=ko`, ...extra });
  sharedPage(PATH, web());
  context = await newContext(browser); page = await open(context, base + PATH, 'freeze=1');
  check('3D 가 그려지면 #plain 을 치운다', await page.evaluate(() => !document.getElementById('plain') && !document.getElementById('app').hidden));
  check('제목', (await page.title()) === T['web.title'].replace('{name}', '하늘'), await page.title());
  check('탭은 스토리와 탐색뿐', JSON.stringify(await page.evaluate(() => [...document.querySelectorAll('.shell__tabs [data-mode]')].map((b) => b.dataset.mode))) === '["story","explore"]');
  check('영상 단추가 없다', await page.isHidden('.shell__tool[data-panel="export"]'));
  const storedBefore = calls.length;
  await shareButton(page); await page.waitForTimeout(300);
  check('공유 단추는 이 페이지의 주소를 복사한다', (await pasted(context)) === `${base}${PATH}?l=ko` && calls.length === storedBefore, await pasted(context));
  check('이메일 단추', decodeURIComponent(await page.getAttribute('.web__mail', 'href')).includes(`${base}${PATH}?l=ko`));
  await context.close();
  for (const [lang, code] of [['ko-KR', 'ko'], ['en-US', 'en'], ['ar', 'ar']]) for (const width of [1440, 1280, 1024, 768, 390, 360]) {
    context = await newContext(browser, { lang, size: { width, height: 800 } }); page = await open(context, base + PATH, `lang=${code}&freeze=1&mode=story&slide=total`);
    const over = await page.evaluate(() => {
      const seen = [...document.querySelectorAll('.shell__bar button, .shell__bar a, .shell__bar select, .shell__title')].filter((n) => n.checkVisibility() && n.getBoundingClientRect().width > 2).map((n) => ({ n, r: n.getBoundingClientRect() }));
      const out = seen.filter(({ r }) => r.left < -0.5 || r.right > innerWidth + 0.5).map(({ n }) => n.className);
      const hit = []; seen.forEach((a, i) => seen.slice(i + 1).forEach((b) => { if (!a.n.contains(b.n) && !b.n.contains(a.n) && Math.min(a.r.right, b.r.right) - Math.max(a.r.left, b.r.left) > 1 && Math.min(a.r.bottom, b.r.bottom) - Math.max(a.r.top, b.r.top) > 1) hit.push(`${a.n.className} × ${b.n.className}`); }));
      return [...out, ...hit, ...(document.documentElement.scrollWidth > innerWidth ? ['가로 스크롤'] : [])];
    });
    check(`위쪽 막대 ${code} ${width}px: 넘치거나 겹치지 않는다`, over.length === 0, over); await shot(page, `web-${code}-${width}`);
    await context.close();
  }

  section('모든 글: 주인을 부르지 않고, 없는 것을 말하지 않는다');
  for (const total of TOTALS) {
    sharedPage(PATH, web({ total }));
    for (const [lang, code] of [['ko-KR', 'ko'], ['en-US', 'en']]) {
      context = await newContext(browser, { lang }); page = await open(context, base + PATH, 'freeze=1&mode=story');
      const texts = await page.evaluate(collect), bad = texts.filter((s) => { const own = visitors[code](s); return OWNER[code].test(own) || dated(own); });
      check(`${total.toExponential(2)} ${code}: 글 ${texts.length}개`, texts.length > 600 && bad.length === 0, bad.map((s) => s.slice(0, 200)).join('\n        '));
      await context.close();
    }
  }
  await browser.close();

  section('WebGL 이 없는 기기');
  const plain = await chromium.launch({ channel: 'chrome', headless: true, args: NO_WEBGL_ARGS });
  context = await newContext(plain); page = await context.newPage(); await page.goto(base + PATH); await page.waitForTimeout(1200);
  check('#plain 이 남고 앱은 감춘다', await page.evaluate(() => document.getElementById('plain').checkVisibility() && document.getElementById('app').hidden)); await shot(page, 'web-nowebgl');
  await plain.close();
} finally { await browser.close().catch(() => {}); server.close(); server.closeAllConnections?.(); }

// 이 여행의 이야기가 아닌 글을 뺀 나머지: 공개된 기록의 이름(거기에는 달과 에이전트 수가 있다), 보는 사람에게 하는 말이라 '내 · you' 가 맞는 글
function visitorTexts(code) {
  const table = Object.assign({}, ...['web', 'journey', 'cosmos', 'galaxy', 'settings'].map((m) => JSON.parse(readFileSync(join(root, `src/i18n/${code}/${m}.json`), 'utf8'))));
  const pick = (test) => Object.entries(table).filter(([k]) => test.test(k)).map(([, v]) => v).filter((v) => typeof v === 'string');
  const whole = new Set(pick(/^(web\.make|cosmos\.here|galaxy\.here|settings\..*)$/)), names = pick(/^journey\.ring\./);
  return (s) => (whole.has(s) || /with the naked eye/.test(s) ? '' : names.reduce((rest, name) => rest.replaceAll(name, ''), s));
}
// 천체의 자리와 탐사선의 거리에는 그것을 잰 날짜가 있다. 이 여행의 날짜가 아니다.
function dated(s) { return DATED.test(s) && !/춘분|equinox|탐사선|spacecraft|AU/.test(s); }
// (브라우저 안에서) 스토리의 모든 장면과, 배율을 훑으며 나온 모든 라벨 · 설명 · 화면의 글을 모은다
async function collect() {
  const { app } = window.__voyage, out = new Set(), add = (s) => { const v = String(s ?? '').trim(); if (v) out.add(v); };
  const screen = () => {
    for (const n of document.querySelectorAll('#app *')) {
      if (!n.checkVisibility() || n.tagName === 'OPTION' || n.closest('.shell__title')) continue;
      for (const a of ['aria-label', 'title', 'placeholder']) add(n.getAttribute(a));
      if (['P', 'BUTTON', 'A', 'LI', 'H2', 'H3'].includes(n.tagName)) add(n.textContent); else for (const c of n.childNodes) if (c.nodeType === 3) add(c.data);
    }
    add([...document.querySelectorAll('[aria-live]')].map((n) => n.textContent).join(' '));
  };
  // 레이어가 프레임마다 내는 라벨을 모두 듣는다 (겹쳐서 가려진 것까지)
  const read = (list) => { for (const l of list ?? []) {
    add(l.text); add(l.sub); const f = typeof l.fact === 'string' ? { key: l.fact } : l.fact;
    if (f) { if (f.key && app.t.has(f.key)) add(app.t(f.key, f.vars ?? {})); if (f.note) add(app.t(f.note)); for (const x of [f.title, f.kicker, f.foot, ...(f.lines ?? [])]) add(x); } // f.source(출처)에는 그 글이 나온 날짜가 있다
  } };
  for (const { layer } of app.engine.layers.records) if (layer?.labels) { const own = layer.labels; layer.labels = (frame) => { const list = own.call(layer, frame); read(list); return list; }; }
  for (const s of app.director.timeline.slides) { add(s.aria); app.director.goto(s.id, s.settle); app.engine.renderFrame(app.director.time); screen(); }
  app.settings.set('mode', 'explore', { persist: false });
  for (let log = -1; log <= 17; log += 0.25) { app.engine.setView(log); app.engine.renderFrame(0); screen(); if (log % 1 === 0) await new Promise((r) => setTimeout(r, 20)); }
  for (const b of document.querySelectorAll('.explore__bar button, .explore__dock button')) { b.click(); await new Promise((r) => setTimeout(r, 60)); screen(); }
  app.ui.openPanel('settings'); await new Promise((r) => setTimeout(r, 60)); screen();
  return [...out];
}

check('콘솔 오류 · 바깥 요청이 없다', problems.length === 0, [...new Set(problems)].join('\n        '));
console.log(`\n${passed}개 통과, ${failures.length}개 실패${failures.length ? `\n  ${failures.join('\n  ')}` : ''}`);
if (failures.length) process.exitCode = 1;
