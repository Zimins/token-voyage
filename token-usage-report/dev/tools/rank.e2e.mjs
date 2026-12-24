// 랭킹을 처음부터 끝까지 본다: 진짜 서버 코드(이 컴퓨터의 wrangler dev --local) + 빌드한 리포트 두 개 + 헤드리스 Chrome 의 탭 두 개.
// 손으로 돌린다 (pnpm check 에 들어 있지 않다). 배포된 서비스 · --remote · Cloudflare 로그인은 쓰지 않는다. 데이터는 가상 데이터(fixtures/)와 지어낸 줄뿐이다.
// 사용법: node tools/rank.e2e.mjs [--backend <token-usage-ranking 폴더>] [--state <wrangler 상태 폴더>] [--port 8811] [--shots <폴더>] [--keep]
// 흐름: 동의 전(요청 0) → 동의(POST) → 다시 열기(요청 0, 랭킹 화면에서만 GET) → 하루 한 번 작업 → 다시 확인(GET)
//       → 같은 브라우저에서 다른 사람의 리포트(GET 만, 눌러야 POST) → 한 탭에서 철회(다른 탭은 아무것도 못 보낸다) → 두 탭이 동시에 참여(ID 하나) → 끊긴 채 철회(다시 열면 삭제부터).
// 마지막에 페이지들이 보낸 요청 전부(CDP 가 본 실제 헤더와 본문)를 적는다. 검사 하나라도 실패하면 종료 코드 1.
import { chromium } from 'playwright-core';
import { spawn, spawnSync } from 'node:child_process';
import { createHash, randomUUID } from 'node:crypto';
import { existsSync, mkdirSync, mkdtempSync, rmSync } from 'node:fs';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { GPU_ARGS } from './browser.mjs';
import { buildRankReport } from './rank.fixture.mjs';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2);
const opt = (name, fallback = null) => (args.includes(name) ? args[args.indexOf(name) + 1] : fallback);
const backend = resolve(opt('--backend') ?? process.env.RANK_BACKEND ?? join(root, '../../token-usage-ranking'));
const WRANGLER = join(backend, 'node_modules/.bin/wrangler');
if (!existsSync(join(backend, 'wrangler.jsonc')) || !existsSync(WRANGLER)) { console.error('서버 폴더를 찾지 못했습니다. --backend <token-usage-ranking 폴더> 로 알려 주세요 (그 안에 node_modules 가 있어야 합니다).'); process.exit(1); }
const ownState = !opt('--state');
const state = resolve(opt('--state') ?? mkdtempSync(join(tmpdir(), 'token-voyage-rank-e2e-')));
const shots = opt('--shots') ? resolve(opt('--shots')) : null;
const DB_NAME = 'token-usage-ranking';
// wrangler 가 진짜 홈 폴더(설정 · 로그인 · 로그)를 건드리지 않게 빈 홈을 준다. 로그인 정보가 없으니 원격으로 나갈 수도 없다.
const ENV = { ...process.env, HOME: join(state, 'home'), XDG_CONFIG_HOME: join(state, 'home/.config'), WRANGLER_LOG_PATH: join(state, 'logs'), WRANGLER_SEND_METRICS: 'false', CI: 'true', FORCE_COLOR: '0' };

let passed = 0;
const failures = [];
const check = (name, ok, detail = '') => { if (ok) { passed++; console.log(`  ok    ${name}`); } else { failures.push(name); console.log(`  FAIL  ${name}${detail ? `\n        ${String(detail).slice(0, 900)}` : ''}`); } };
const section = (title) => console.log(`\n${title}`);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const sha256 = (text) => createHash('sha256').update(text).digest('hex');
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

// ───────── 서버 (이 컴퓨터 안에서만)
let child = null, base = '', serverLog = '';
function assertLoopback(url) {
  const { hostname, protocol } = new URL(url);
  if (protocol !== 'http:' || !['127.0.0.1', 'localhost'].includes(hostname)) throw new Error(`${url}: 이 도구는 이 컴퓨터의 wrangler dev 만 상대합니다.`);
}
const portFree = (port) => new Promise((done) => { const s = createServer(); s.once('error', () => done(false)); s.listen(port, '127.0.0.1', () => s.close(() => done(true))); });
async function freePort(from) { for (let port = from; port < from + 80; port++) if (await portFree(port)) return port; throw new Error('빈 포트가 없습니다.'); }

async function startServer() {
  mkdirSync(ENV.HOME, { recursive: true });
  const migrate = spawnSync(WRANGLER, ['d1', 'migrations', 'apply', DB_NAME, '--local', '--persist-to', state], { cwd: backend, env: ENV, encoding: 'utf8' });
  if (migrate.status !== 0) throw new Error(`마이그레이션 실패:\n${migrate.stdout}\n${migrate.stderr}`);
  const port = await freePort(Number(opt('--port', '8811')));
  const argv = ['dev', '--local', '--ip', '127.0.0.1', '--port', String(port), '--persist-to', state, '--test-scheduled'];
  child = spawn(WRANGLER, argv, { cwd: backend, env: ENV, detached: true, stdio: ['ignore', 'pipe', 'pipe'] });
  child.stdout.on('data', (d) => { serverLog += d; });
  child.stderr.on('data', (d) => { serverLog += d; });
  let exited = false;
  child.on('exit', () => { exited = true; });
  base = `http://127.0.0.1:${port}`;
  assertLoopback(base);
  for (const until = Date.now() + 60000; Date.now() < until;) {
    if (exited) throw new Error(`wrangler dev 가 일찍 끝났습니다:\n${serverLog}`);
    const res = await fetch(`${base}/v1/health`).catch(() => null);
    if (res?.ok) return;
    await sleep(250);
  }
  throw new Error(`wrangler dev 가 준비되지 않았습니다:\n${serverLog}`);
}
// 우리가 띄운 프로세스(와 그 자식 workerd)만 PID 로 끝낸다
async function stopServer() {
  if (!child || child.exitCode !== null) return;
  const done = new Promise((r) => child.on('exit', r));
  try { process.kill(-child.pid, 'SIGTERM'); } catch { child.kill('SIGTERM'); }
  await Promise.race([done, sleep(5000)]);
  if (child.exitCode === null) { try { process.kill(-child.pid, 'SIGKILL'); } catch { /* 이미 끝남 */ } }
}

// 도구가 직접 서버에 묻는 요청. 페이지의 요청 한도를 쓰지 않게 문서용 주소(RFC 5737)를 요청마다 바꿔 붙인다.
let addressCounter = 0;
async function api(method, path, { body, bearer } = {}) {
  const headers = { 'CF-Connecting-IP': `203.0.113.${(addressCounter++ % 250) + 1}` };
  if (bearer) headers.Authorization = `Bearer ${bearer}`;
  if (body) headers['Content-Type'] = 'application/json';
  const res = await fetch(base + path, { method, headers, body: body ? JSON.stringify(body) : undefined });
  const text = await res.text();
  let json = null;
  try { json = text ? JSON.parse(text) : null; } catch { /* JSON 이 아님 */ }
  return { status: res.status, json, headers: res.headers };
}
// 서버의 표를 직접 본다: 무엇이 저장됐는지는 답이 아니라 표가 말한다
function query(sql) {
  const run = spawnSync(WRANGLER, ['d1', 'execute', DB_NAME, '--local', '--persist-to', state, '--json', '--command', sql], { cwd: backend, env: ENV, encoding: 'utf8' });
  if (run.status !== 0) throw new Error(`d1 execute 실패:\n${run.stdout}\n${run.stderr}`);
  return JSON.parse(run.stdout)[0].results;
}
const today = new Date().toISOString().slice(0, 10); // 서버가 보는 날짜(UTC)
const totalOf = (body) => body.models.reduce((n, m) => n + m.tokens, 0);
// 다른 참여자 노릇을 하는 가상 설치 k (0…): 30일 사용량은 1천만 … 1천억 토큰에 고르게 퍼진다
function syntheticInstall(k, count) {
  const total = Math.round(10 ** (7 + (4 * k) / (count - 1)));
  const split = [['claude-opus-5-5', 0.6]];
  if (k % 2 === 0) split.push(['gpt-6.3-astra', 0.25]);
  if (k % 3 === 0) split.push(['gemini-3-pro-preview', 0.1]);
  if (k === 5) split.push(['one-of-a-kind-model', 0.2]);
  return { installId: randomUUID(), models: split.map(([model, share]) => ({ model, tokens: Math.round(total * share) })) };
}
// 동료가 보내 준 리포트: 다른 가상 데이터에, 사람이 지은 이름들을 더한다. 이 낱말들은 컴퓨터 밖으로 나가면 안 된다.
const PRIVATE = ['/Users/jane/models/secret-merger.gguf', 'ft:gpt-5:acme-corp:support:9xYz', 'arn:aws:bedrock:us-east-1:123456789012:inference-profile/acme', 'azure/finance-gpt', 'llm.acme.internal:8080/custom', 'jane-macbook-finetune'];
const PRIVATE_WORDS = /jane|acme|merger|finance|123456789012|macbook|finetune|\/|:/i;
const colleague = (data) => {
  const day = Object.keys(data.days).sort().at(-1);
  return { ...data, days: { ...data.days, [day]: { ...data.days[day], codex: [...(data.days[day].codex ?? []), ...PRIVATE.map((m, k) => ({ m, i: 1e6 + k, o: 1e5, w: 0, r: 5e6, c: 0 }))] } } };
};

// ───────── 브라우저
const lower = (headers) => Object.fromEntries(Object.entries(headers ?? {}).map(([k, v]) => [k.toLowerCase(), v]));
const LOCAL = /^(file|data|blob):/;
const problems = [], wire = [], extra = new Map();
let expected = null; // 일부러 끊었을 때 나오는 오류
// 헤더는 실제로 전선에 실린 것(ExtraInfo)을 쓴다. 그것이 없을 때만 브라우저가 미리 알려 준 것을 쓴다.
const sentHeaders = (r) => extra.get(r.key)?.headers ?? r.headers;

// 탭 하나: 문제를 모으고(이 도구가 띄운 서버 주소 하나만 허용), CDP 로 실제로 나간 것을 적는다
async function openTab(context, name) {
  const page = await context.newPage();
  const note = (text) => { if (!expected?.test(text)) problems.push(`${name}: ${text}`); };
  page.on('console', (m) => { if (m.type() === 'error' || m.type() === 'warning') note(`[${m.type()}] ${m.text().slice(0, 400)}`); });
  page.on('pageerror', (e) => note(`[pageerror] ${e.message}`));
  page.on('requestfailed', (r) => note(`[requestfailed] ${r.method()} ${r.url()}`));
  page.on('request', (r) => { if (!LOCAL.test(r.url()) && !r.url().startsWith(`${base}/`)) problems.push(`${name}: [network] ${r.url()}`); });
  const cdp = await context.newCDPSession(page), byId = new Map();
  await cdp.send('Network.enable');
  cdp.on('Network.requestWillBeSent', (e) => {
    if (LOCAL.test(e.request.url)) return;
    const rec = { tab: name, key: `${name}|${e.requestId}`, method: e.request.method, url: e.request.url, headers: lower(e.request.headers), body: e.request.postData ?? null, status: null };
    wire.push(rec); byId.set(e.requestId, rec);
  });
  cdp.on('Network.requestWillBeSentExtraInfo', (e) => extra.set(`${name}|${e.requestId}`, { headers: lower(e.headers), cookies: (e.associatedCookies ?? []).filter((c) => !c.blockedReasons?.length).length }));
  cdp.on('Network.responseReceived', (e) => { const rec = byId.get(e.requestId); if (rec) rec.status = e.response.status; });
  let mark = 0;
  const tab = {
    page,
    // 지난번 뒤로 이 탭에서 나간 요청들. 사전 요청(OPTIONS)은 따로 센다.
    since() { const all = wire.filter((r) => r.tab === name).slice(mark); mark += all.length; return { all, calls: all.filter((r) => r.method !== 'OPTIONS').map((r) => ({ ...r, headers: sentHeaders(r), cookies: extra.get(r.key)?.cookies ?? 0, json: r.body ? JSON.parse(r.body) : null })) }; },
    line: (list) => list.map((r) => `${r.method} ${r.url.replace(base, '')} ${r.status ?? '-'}`).join(', '),
    async load(html, hash) {
      await page.goto('about:blank');
      await page.goto(`file://${html}#lang=en&${hash}`);
      await page.waitForFunction(() => document.documentElement.dataset.ready === '1', null, { timeout: 20000 });
      if (/mode=rank/.test(hash)) await page.waitForSelector('.rank', { timeout: 10000 });
      await page.waitForTimeout(1200);
    },
    async settled(what) { await page.waitForFunction(() => { const r = window.__voyage?.app?.rank; return r && !r.busy; }, null, { timeout: 20000 }).catch(() => problems.push(`${name}: [timeout] ${what}`)); await page.waitForTimeout(400); },
    state: () => page.evaluate(() => { const r = window.__voyage.app.rank; return { status: r.status, consented: r.consented, error: r.error, current: r.current, withdrawn: r.withdrawn, stats: r.stats, standing: r.standing, preview: r.preview() }; }),
    screen: async () => (await page.locator('.rank').innerText()).replace(/\s+/g, ' ').trim(),
    is: async (screen) => (await page.locator(`.rank--${screen}`).count()) === 1,
    press: async (key, what) => { await page.locator(`.rank [data-key="${key}"]`).click(); await tab.settled(what ?? key); },
    saved: () => page.evaluate(() => Object.keys(localStorage).filter((k) => k.startsWith('token-voyage:rank')).map((k) => JSON.parse(localStorage.getItem(k)))),
    shot: async (file) => { if (shots) { mkdirSync(shots, { recursive: true }); await page.screenshot({ path: join(shots, `${file}.png`) }); } },
  };
  return tab;
}
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

async function run() {
  await startServer();
  console.log(`서버: ${base} (wrangler dev --local, PID ${child.pid}) · 상태 폴더: ${state}`);
  // 가상 데이터의 날짜를 오늘(UTC)로 옮기고 서버 주소를 넣는다
  const mine = buildRankReport({ fixture: 'medium', url: base, today, name: 'rank-e2e' });
  const theirs = buildRankReport({ fixture: 'huge', url: base, today, name: 'rank-e2e-other', edit: colleague });
  const browser = await chromium.launch({ channel: 'chrome', headless: true, args: GPU_ARGS });
  try {
    const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, locale: 'en-US', colorScheme: 'dark' });
    const a = await openTab(context, 'A');

    section('동의 전: 어떤 요청도, 어떤 저장도 없다');
    await a.load(mine, 'mode=rank');
    const shown = await a.page.locator('.rank pre').innerText(), before = await a.state();
    check('동의 전 화면이 보인다 (단추 하나, 켜져 있음)', await a.is('intro') && (await a.page.locator('.rank button').count()) === 1 && await a.page.locator('.rank [data-key="primary"]').isEnabled());
    check('보낼 JSON 이 처음부터 펼쳐져 보인다', shown.trim() === before.preview.text.trim() && (await a.page.locator('.rank pre').isVisible()), shown.slice(0, 200));
    check('순위에 관한 숫자가 없다', before.stats === null && before.standing === null && !before.consented && !/%/.test((await a.screen()).replace(shown, '')));
    check('요청 0건 (사전 요청 포함), 저장소 비었음', a.since().all.length === 0 && (await a.saved()).length === 0);
    await a.shot('e2e-1-intro');

    section('동의: POST /v1/submissions 한 번');
    await a.press('primary', '동의');
    const first = a.since(), post = first.calls[0], sent = post?.json;
    check('요청은 POST /v1/submissions 하나, 답은 200', first.calls.length === 1 && post.method === 'POST' && post.url === `${base}/v1/submissions` && post.status === 200, a.line(first.calls));
    check('헤더: Authorization · 쿠키 · Referer 없음, Origin 은 null', post.headers['content-type'] === 'application/json' && !('authorization' in post.headers) && !('cookie' in post.headers) && post.cookies === 0 && !post.headers.referer && post.headers.origin === 'null', JSON.stringify(post.headers));
    check('본문은 { installId, models: [{ model, tokens }] } 뿐', same(Object.keys(sent), ['installId', 'models']) && sent.models.every((m) => same(Object.keys(m), ['model', 'tokens'])), post.body?.slice(0, 300));
    const shownBody = JSON.parse(shown);
    check('본문 = 화면에 보여 준 JSON + 무작위 ID (크기도 적힌 그대로)', UUID.test(sent.installId) && same({ ...sent, installId: shownBody.installId }, shownBody) && Buffer.byteLength(post.body) === before.preview.bytes);
    const one = await a.state(), text1 = await a.screen(), record = (await a.saved())[0];
    check('상태: ready · 이 리포트의 순위 · 저장소에는 ID, 보낸 날, 받은 순위만', one.status === 'ready' && one.current && one.stats?.tokens === totalOf(sent) && same(Object.keys(record).sort(), ['installId', 'sentOn', 'standing', 'withdrawing']) && record.installId === sent.installId, JSON.stringify(record)?.slice(0, 300));
    check('화면: 띠와 "추정"이 붙은 순위, 새 서버라 발표된 통계는 없음', /Top \d+% Estimate/i.test(text1) && /somewhere between \d+% and \d+%|which puts you/.test(text1) && /Fewer than 5/.test(text1) && /Not yet/.test(text1), text1.slice(0, 500));
    const rows = query('SELECT * FROM usage');
    check('서버의 표: 네 칸(id, model, tokens, day)뿐이고 ID 는 SHA-256, 합계는 보낸 그대로', rows.length > 0 && rows.every((r) => same(Object.keys(r), ['id', 'model', 'tokens', 'day']) && r.id === sha256(sent.installId)) && rows.reduce((n, r) => n + r.tokens, 0) === totalOf(sent), JSON.stringify(rows).slice(0, 300));
    await a.shot('e2e-2-first');

    section('다시 열기: 스토리만 보면 요청 0건, 랭킹 화면을 열면 GET 한 번');
    await a.load(mine, 'mode=data');
    check('리포트를 열기만 해서는 아무것도 나가지 않는다', a.since().all.length === 0 && Boolean((await a.state()).stats));
    await a.load(mine, 'mode=rank'); await a.settled('다시 열기');
    const second = a.since(), get = second.calls[0];
    check('요청은 GET /v1/stats 하나, 본문 없음', second.calls.length === 1 && get.method === 'GET' && get.url === `${base}/v1/stats` && get.body === null && get.status === 200, a.line(second.calls));
    check('Authorization 은 읽기 토큰 (ID 가 아니다)', get?.headers.authorization === `Bearer ${sha256(sent.installId)}`);

    section('다른 참여자(가상 설치 24개)와 하루 한 번 하는 계산');
    const others = Array.from({ length: 24 }, (_, k) => syntheticInstall(k, 24)), stored = [];
    for (const body of others) stored.push((await api('POST', '/v1/submissions', { body })).status);
    check('가상 설치 24개가 저장됐다', stored.every((s) => s === 200), stored.join(' '));
    check('하루 한 번 작업(Cron)을 돌렸다', Boolean((await fetch(`${base}/cdn-cgi/local/scheduled?cron=17+3+*+*+*`).catch(() => null))?.ok));
    await a.press('refresh', '다시 확인');
    const third = a.since(), now = await a.state(), text3 = await a.screen();
    check('"다시 확인"은 GET 하나', third.calls.length === 1 && third.calls[0].method === 'GET' && third.calls[0].status === 200, a.line(third.calls));
    check('참여자 수 · 모델 · 계산한 날이 화면에', now.stats.participants === 25 && now.stats.models.length >= 2 && /At least 25/.test(text3) && !/Not yet/.test(text3) && /claude-opus-5-5 You too \d/.test(text3), text3.slice(0, 700));
    check('혼자만 쓰는 모델 이름은 나오지 않고, 도구 목록과 총합도 없다', !/one-of-a-kind/.test(text3) && !/Claude Code|All participants together/.test(text3));
    await a.shot('e2e-3-published');

    section('같은 브라우저에서 다른 사람의 리포트를 연다');
    const b = await openTab(context, 'B');
    await b.load(theirs, 'mode=data');
    check('열기만 해서는 요청 0건, 스토리·카드가 읽는 순위도 없다', b.since().all.length === 0 && (await b.state()).stats === null);
    await b.load(theirs, 'mode=rank'); await b.settled('다른 리포트');
    const fourth = b.since(), other = await b.state(), text4 = await b.screen();
    check('랭킹 화면을 열어도 GET 뿐이다 (그 리포트의 숫자는 나가지 않는다)', fourth.calls.length === 1 && fourth.calls[0].method === 'GET', b.line(fourth.calls));
    check('화면: 보관된 숫자의 순위라고 밝히고, 바꾸는 단추를 따로 둔다', !other.current && other.stats === null && other.standing.tokens === totalOf(sent) && /not to this report/.test(text4) && /replaced by the figures of this report/.test(text4) && await b.page.locator('.rank [data-key="update"]').isVisible(), text4.slice(0, 500));
    check('서버의 줄은 그대로다', query(`SELECT SUM(tokens) AS n FROM usage WHERE id = '${sha256(sent.installId)}'`)[0].n === totalOf(sent));
    await b.shot('e2e-4-other-report');
    const shownB = JSON.parse(await b.page.locator('.rank__card--update pre').innerText());
    await b.press('update', '바꾸기');
    const fifth = b.since(), swap = fifth.calls[0];
    check('단추를 누르면 POST 한 번, 같은 ID, 보여 준 그대로', fifth.calls.length === 1 && swap.method === 'POST' && swap.status === 200 && swap.json.installId === sent.installId && same({ ...swap.json, installId: shownB.installId }, shownB), b.line(fifth.calls));
    check('사람이 지은 모델 이름은 나가지 않는다', !swap.json.models.some((m) => PRIVATE_WORDS.test(m.model)) && swap.json.models.some((m) => m.model === 'other'), JSON.stringify(swap.json.models.map((m) => m.model)));
    await a.page.waitForTimeout(300);
    const heard = await a.state();
    check('먼저 열려 있던 탭도 보관된 숫자가 바뀐 것을 안다 (요청 없이)', heard.stats === null && heard.standing?.tokens === totalOf(swap.json) && a.since().all.length === 0, JSON.stringify({ current: heard.current, standing: heard.standing?.tokens }));
    await a.press('update', '되돌리기');
    check('내 리포트로 되돌렸다: 줄은 여전히 설치 하나', a.since().calls[0]?.json.installId === sent.installId && query('SELECT COUNT(DISTINCT id) AS n FROM usage')[0].n === 25);

    section('철회: 한 탭에서 지우면 다른 탭은 아무것도 보내지 못한다');
    await a.page.locator('.rank [data-key="withdraw"]').click();
    check('한 번 더 묻는다 (아직 요청 없음)', (await a.page.locator('.rank [data-key="confirm"]').isVisible()) && a.since().all.length === 0);
    await a.press('confirm', '철회');
    const sixth = a.since(), del = sixth.calls[0], text6 = await a.screen();
    check('요청은 DELETE 하나, Authorization 은 설치 ID, 답 204', sixth.calls.length === 1 && del.method === 'DELETE' && del.headers.authorization === `Bearer ${sent.installId}` && del.body === null && del.status === 204, a.line(sixth.calls));
    check('화면: 서버가 확인한 뒤에 지워졌다고 말하고 순위는 없다', await a.is('withdrawn') && /The service has confirmed that your rows are deleted/.test(text6) && !/%/.test(text6), text6.slice(0, 300));
    check('서버의 표와 저장소에서 사라졌다', query(`SELECT COUNT(*) AS n FROM usage WHERE id = '${sha256(sent.installId)}'`)[0].n === 0 && (await a.saved()).length === 0);
    await a.shot('e2e-5-withdrawn');
    await b.page.waitForTimeout(300);
    const left = await b.state();
    check('다른 탭: 순위가 내려가고 까닭이 보인다', await b.is('intro') && !left.consented && left.standing === null && /you withdrew in another tab/.test(await b.screen()), (await b.screen()).slice(0, 300));
    await b.page.evaluate(async () => { const r = window.__voyage.app.rank; await r.update(); await r.check(); });
    check('다른 탭의 바꾸기 · 다시 확인은 요청을 내지 않는다', b.since().all.length === 0 && query('SELECT COUNT(DISTINCT id) AS n FROM usage')[0].n === 24);

    section('두 탭이 동시에 참여한다: ID 는 하나');
    await a.load(mine, 'mode=rank'); await b.load(mine, 'mode=rank');
    check('철회 뒤 다시 열기: 요청 0건', a.since().all.length === 0 && b.since().all.length === 0 && await a.is('intro'));
    await Promise.all([a, b].map((tab) => tab.page.evaluate(() => document.querySelector('.rank [data-key="primary"]').click())));
    await a.settled('동시에 A'); await b.settled('동시에 B');
    const ids = [...a.since().calls, ...b.since().calls].filter((r) => r.method === 'POST').map((r) => r.json.installId);
    check('새 ID 하나, 서버의 줄도 설치 하나', ids.length >= 1 && new Set(ids).size === 1 && ids[0] !== sent.installId && query('SELECT COUNT(DISTINCT id) AS n FROM usage')[0].n === 25, ids.length);
    console.log(`        navigator.locks: ${await a.page.evaluate(() => typeof navigator.locks?.request)} (file://) · POST ${ids.length}건`);
    await b.page.close();

    section('끊긴 채로 철회: ID 를 남기고, 다시 열면 삭제부터 끝낸다');
    expected = /ERR_INTERNET_DISCONNECTED|\[requestfailed\] DELETE/;
    await context.setOffline(true);
    await a.page.locator('.rank [data-key="withdraw"]').click(); await a.press('confirm', '끊긴 철회');
    const text7 = await a.screen();
    check('화면: 아직 지워지지 않았다고 말한다', await a.is('error') && /not deleted yet/.test(text7) && /random ID is kept in this browser/.test(text7) && !/have been deleted|rows are deleted/.test(text7), text7.slice(0, 300));
    check('ID 는 저장소에 남아 있다', (await a.saved())[0]?.installId === ids[0] && (await a.saved())[0]?.withdrawing === true);
    await a.shot('e2e-6-not-deleted');
    await context.setOffline(false); expected = null; a.since();
    await a.load(mine, 'mode=data'); await a.settled('다시 지우기');
    const last = a.since();
    check('다시 열면 DELETE 하나 (사용량 없이), 204, 저장소 비었음', last.calls.length === 1 && last.calls[0].method === 'DELETE' && last.calls[0].status === 204 && (await a.saved()).length === 0 && query('SELECT COUNT(DISTINCT id) AS n FROM usage')[0].n === 24, a.line(last.calls));

    section('전체');
    check('페이지가 보낸 요청은 이 서버의 /v1/submissions 와 /v1/stats 뿐, 주소에 ID 가 없다', wire.every((r) => [`${base}/v1/submissions`, `${base}/v1/stats`].includes(r.url)), JSON.stringify([...new Set(wire.map((r) => r.url))]));
    check('어떤 요청에도 쿠키와 Referer 가 없다', wire.every((r) => !sentHeaders(r).referer && !sentHeaders(r).cookie && !extra.get(r.key)?.cookies));
    check('콘솔 오류 · 경고 · 실패한 요청 · 다른 곳으로 간 요청이 없다', problems.length === 0, problems.join('\n        '));
    console.log('\n페이지가 실제로 보낸 요청 (CDP):');
    for (const r of wire) {
      const auth = sentHeaders(r).authorization, who = auth ? (auth.length === 7 + 36 ? '설치 ID' : '읽기 토큰') : '없음';
      console.log(`  ${r.tab} ${r.method.padEnd(7)} ${r.url.replace(base, '')}  → ${r.status ?? '-'}  Authorization: ${who}${r.body ? `  본문 ${r.body.length} 바이트` : ''}`);
    }
    for (const method of ['POST', 'GET', 'DELETE']) console.log(`  ${method} 요청 헤더 이름: ${[...new Set(wire.filter((r) => r.method === method).flatMap((r) => Object.keys(sentHeaders(r)).filter((name) => !name.startsWith(':'))))].sort().join(', ')}`);
    console.log(`  POST 본문(줄임): ${post.body.slice(0, 260).replace(sent.installId, '<무작위 설치 ID>')}…`);
  } finally {
    await browser.close();
  }
}

let crashed = null;
process.on('SIGINT', async () => { await stopServer(); process.exit(130); });
try { await run(); } catch (e) { crashed = e; } finally {
  await stopServer();
  console.log(`\n서버를 멈췄습니다 (PID ${child?.pid ?? '-'}).`);
  if (ownState && !args.includes('--keep')) rmSync(state, { recursive: true, force: true });
}
if (crashed) { console.error(`\n중단: ${crashed.stack ?? crashed}`); process.exit(1); }
console.log(`\n통과 ${passed} · 실패 ${failures.length}${failures.length ? `\n  - ${failures.join('\n  - ')}` : ''}`);
process.exit(failures.length ? 1 : 0);
