// 랭킹 패널의 모든 화면을 스크린샷으로 남긴다 (눈으로 검토하는 용도. pnpm check 에 들어 있지 않다).
// 서버의 답은 브라우저 안에서 꾸민다(page.route): 실제 네트워크 요청은 하나도 나가지 않는다. 데이터는 가상 데이터뿐이다.
// 사용법: node tools/rank.shots.mjs <폴더> [--only intro,ready-blend] [--sizes desktop,phone] [--langs en,ko] [--fixtures medium] [--pages 3]
import { chromium } from 'playwright-core';
import { mkdirSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { GPU_ARGS } from './browser.mjs';
import { buildRankReport } from './rank.fixture.mjs';
import { priorEstimate } from '../src/data/prior.js';
import { STORE_PREFIX } from '../src/rank/client.js';

const [outDir, ...rest] = process.argv.slice(2);
if (!outDir || outDir.startsWith('-')) { console.error('사용법: node tools/rank.shots.mjs <폴더> [--only …] [--sizes desktop,phone] [--langs en,ko] [--fixtures medium] [--pages 3]'); process.exit(1); }
const opt = (name, fallback) => (rest.includes(name) ? rest[rest.indexOf(name) + 1] : fallback).split(',');
const SIZES = { desktop: [1440, 900], phone: [390, 844], tablet: [820, 1180] };
const URL_BASE = 'https://rank.example.test'; // 꾸민 주소. 요청은 page.route 가 가로챈다.
const today = new Date().toISOString().slice(0, 10);
const maxPages = Number(opt('--pages', '3')[0]);

// 서버가 줄 법한 답들 (모두 지어낸 숫자). you.tokens 는 받은 숫자의 합계로 바꿔 돌려준다: 그래야 "이 리포트의 숫자"가 된다.
const MODELS = [['claude-opus-5-5', 0.412, 930], ['gpt-6.3-astra', 0.187, 610], ['claude-sonnet-5-5', 0.121, 720], ['gemini-3-pro-preview', 0.067, 340], ['gpt-5.6-luna', 0.041, 250], ['claude-haiku-5-5', 0.036, 410], ['glm-5.2', 0.022, 90],
  ['kimi-for-coding', 0.019, 75], ['qwen3.8-coder', 0.017, 60], ['grok-4.7-build', 0.015, 55], ['deepseek-v4-coder-preview-long-name', 0.012, 40], ['gpt-6-sol', 0.009, 30], ['other', 0.042, 380]];
const stats = (percentile, participants, models = []) => ({
  generatedAt: participants ? `${today}T03:17:00.000Z` : null, participants, you: { tokens: 545115458, percentile },
  models: models.map(([model, share, users]) => ({ model, tokens: Math.round(share * 1.7e11), share, users })), minGroup: 5,
});
const ANSWERS = {
  first: [200, stats({ top: 89, low: 72, high: 97, basis: 'prior', sample: 0 }, 0), {}],
  blend: [200, stats({ top: 62, low: 48, high: 75, basis: 'blend', sample: 20 }, 20, MODELS.slice(0, 4).concat([MODELS.at(-1)])), {}],
  measured: [200, stats({ top: 3.4, low: 2.9, high: 4.1, basis: 'empirical', sample: 1200 }, 1300, MODELS), {}],
  edge: [200, stats({ top: 100, low: 100, high: 100, basis: 'prior', sample: 0 }, 0), {}],
  rate: [429, { error: { code: 'rate_limited', message: 'x' } }, { 'retry-after': '60' }],
  gone: [403, { error: { code: 'not_a_participant', message: 'x' } }, {}],
  deleted: [204, null, {}],
};
const consent = (page) => page.locator('.rank [data-key="primary"]').click();
const ready = (page) => page.waitForSelector('.rank--ready', { timeout: 10000 });
// 장면: answers = 요청 순서대로 줄 답 ('abort' = 닿지 않음, 'hang' = 답하지 않음), run = 화면을 그 상태로 만드는 조작
const SCENES = {
  off: { url: '', run: async () => {} },
  intro: { run: async () => {} },
  sending: { answers: ['hang'], run: async (page) => { await consent(page); await page.waitForSelector('.rank--sending'); } },
  'ready-first': { answers: ['first'], run: async (page) => { await consent(page); await ready(page); } },
  'ready-blend': { answers: ['blend'], run: async (page) => { await consent(page); await ready(page); } },
  'ready-measured': { answers: ['measured'], run: async (page) => { await consent(page); await ready(page); } },
  'ready-edge': { answers: ['edge'], run: async (page) => { await consent(page); await ready(page); } },
  'ready-refresh-failed': { answers: ['blend', 'abort'], run: async (page) => { await consent(page); await ready(page); await page.locator('.rank [data-key="refresh"]').click(); await page.waitForSelector('.rank__notice'); } },
  'withdraw-ask': { answers: ['blend'], run: async (page) => { await consent(page); await ready(page); await page.locator('.rank [data-key="withdraw"]').click(); await page.locator('.rank [data-key="confirm"]').scrollIntoViewIfNeeded(); } },
  withdrawn: { answers: ['blend', 'deleted'], run: async (page) => { await consent(page); await ready(page); await page.locator('.rank [data-key="withdraw"]').click(); await page.locator('.rank [data-key="confirm"]').click(); await page.waitForSelector('.rank--withdrawn'); } },
  'withdraw-failed': { answers: ['blend', 'abort'], run: async (page) => { await consent(page); await ready(page); await page.locator('.rank [data-key="withdraw"]').click(); await page.locator('.rank [data-key="confirm"]').click(); await page.waitForSelector('.rank--error'); } },
  'error-offline': { answers: ['abort'], run: async (page) => { await consent(page); await page.waitForSelector('.rank--error'); } },
  'error-rate': { answers: ['rate'], run: async (page) => { await consent(page); await page.waitForSelector('.rank--error'); } },
  // 전에 참여한 브라우저 (saved = 저장소에 넣어 둘 기록): 다른 리포트를 연 때 · 서버에 자료가 없는 때 · 지우다 만 때
  'other-report': { saved: { sentOn: '2026-12-01', standing: 3.21e9 }, answers: ['other'], run: ready },
  gone: { saved: { sentOn: '2026-12-01', standing: null }, answers: ['gone'], run: async (page) => { await page.waitForSelector('.rank__notice'); } },
  pending: { saved: { withdrawing: true }, answers: ['abort'], run: async (page) => { await page.waitForSelector('.rank--error'); } },
  mock: { hash: '&rank=mock', run: async () => {} },
};

const only = rest.includes('--only') ? opt('--only', '') : Object.keys(SCENES);
const built = new Map();
const report = (fixture, scene) => {
  const url = scene.url ?? URL_BASE, key = `${fixture}|${url}`;
  if (!built.has(key)) built.set(key, buildRankReport({ fixture, url, today, name: `rank-shot-${fixture}${url ? '' : '-off'}` }));
  return built.get(key);
};

mkdirSync(resolve(outDir), { recursive: true });
const browser = await chromium.launch({ channel: 'chrome', headless: true, args: GPU_ARGS });
let leaked = 0;
for (const fixture of opt('--fixtures', 'medium')) for (const size of opt('--sizes', 'desktop')) for (const lang of opt('--langs', 'en')) for (const name of only) {
  const scene = SCENES[name];
  if (!scene) { console.error(`모르는 장면: ${name} (${Object.keys(SCENES).join(' ')})`); continue; }
  const [width, height] = SIZES[size];
  const context = await browser.newContext({ viewport: { width, height }, deviceScaleFactor: size === 'phone' ? 2 : 1, locale: lang === 'ko' ? 'ko-KR' : 'en-US', colorScheme: 'dark', reducedMotion: rest.includes('--reduced-motion') ? 'reduce' : 'no-preference' });
  const page = await context.newPage();
  const queue = [...(scene.answers ?? [])], notes = [];
  let last = 0; // 마지막에 받은 합계
  // 꾸민 서버: 가로챈 요청에만 답한다. 그 밖의 주소로 가는 요청은 막고 적어 둔다.
  await context.route((url) => !/^(file|data|blob):/.test(url.protocol), async (route) => {
    const request = route.request();
    if (!request.url().startsWith(`${URL_BASE}/`)) { leaked++; notes.push(`[network] ${request.url()}`); return route.abort(); }
    const next = queue.shift() ?? 'abort';
    if (next === 'hang') return; // 답하지 않는다
    if (next === 'abort') return route.abort('internetdisconnected');
    let [status, body, headers] = ANSWERS[next === 'other' ? 'blend' : next];
    if (body?.you) { // 서버처럼 받은 숫자의 합계를 돌려준다. 새 서버의 순위는 서버와 같은 사전 분포로 계산한다(가상 데이터마다 제 순위가 나온다).
      const sent = JSON.parse(request.postData() ?? 'null')?.models, tokens = sent ? sent.reduce((n, m) => n + m.tokens, 0) : next === 'other' ? 3.21e9 : last;
      last = tokens;
      const e = priorEstimate(tokens), pct = (x) => Math.round(x * 10000) / 100;
      body = { ...body, you: { tokens, percentile: next === 'first' ? { top: pct(e.top), low: pct(e.lo), high: pct(e.hi), basis: 'prior', sample: 0 } : body.you.percentile } };
    }
    return route.fulfill({ status, headers: { 'access-control-allow-origin': '*', 'access-control-expose-headers': 'Retry-After', 'content-type': 'application/json', ...headers }, body: body ? JSON.stringify(body) : '' });
  });
  page.on('pageerror', (e) => notes.push(`[pageerror] ${e.message}`));
  page.on('console', (m) => { if (m.type() === 'warning' || (m.type() === 'error' && !/Failed to load resource/.test(m.text()))) notes.push(`[${m.type()}] ${m.text().slice(0, 300)}`); });
  if (scene.saved) await page.addInitScript(([key, record]) => { if (location.protocol === 'file:' && !localStorage.getItem(key)) localStorage.setItem(key, JSON.stringify(record)); }, [`${STORE_PREFIX}${URL_BASE}`, {
    installId: '3f0e8a52-6c1d-4b7e-9a35-0d2c4e6f8a10', sentOn: scene.saved.sentOn ?? null, withdrawing: Boolean(scene.saved.withdrawing),
    standing: scene.saved.standing ? { top: 0.57, lo: 0.4, hi: 0.72, basis: 'prior', participants: 0, sample: 0, tokens: scene.saved.standing, models: [], asOf: null, minGroup: 5 } : null,
  }]);
  // freeze 는 요청을 막으므로 저장된 기록이 있는 장면에서는 쓰지 않는다
  await page.goto(`file://${report(fixture, scene)}#mode=rank&lang=${lang}${scene.saved ? '' : '&freeze=1'}${scene.hash ?? ''}`);
  await page.waitForFunction(() => document.documentElement.dataset.ready === '1', null, { timeout: 15000 });
  try { await scene.run(page); } catch (e) { notes.push(`[scene] ${e.message.split('\n')[0]}`); }
  await page.waitForTimeout(350);
  // 패널은 안에서 스크롤된다: 화면 높이만큼씩 내려가며 찍는다
  const pages = await page.evaluate(() => {
    let node = document.querySelector('.rank');
    while (node && !(node.scrollHeight > node.clientHeight + 4 && /auto|scroll/.test(getComputedStyle(node).overflowY))) node = node.parentElement;
    window.__rankScroller = node;
    return node ? Math.ceil((node.scrollHeight - 8) / (node.clientHeight * 0.92)) : 1;
  });
  const keepScroll = name === 'withdraw-ask';
  for (let k = 0; k < Math.min(pages, maxPages); k++) {
    if (!keepScroll) await page.evaluate((i) => { const s = window.__rankScroller; if (s) s.scrollTop = i * s.clientHeight * 0.92; }, k);
    await page.waitForTimeout(120);
    const file = join(resolve(outDir), `${fixture}-${size}-${lang}-${name}${pages > 1 && !keepScroll ? `-${k + 1}` : ''}.png`);
    await page.screenshot({ path: file });
    console.log(file);
    if (keepScroll) break;
  }
  // 넘침 검사: 패널 안에서 옆으로 넘치는 요소 (JSON 상자는 스스로 스크롤하므로 뺀다)
  const overflow = await page.evaluate(() => {
    const rootBox = document.querySelector('.rank').getBoundingClientRect(), out = [];
    for (const node of document.querySelectorAll('.rank *')) {
      if (node.closest('.rank__json')) continue;
      const box = node.getBoundingClientRect();
      if (box.width && (box.right > rootBox.right + 1 || box.left < rootBox.left - 1)) out.push(`${node.className || node.tagName} ${Math.round(box.left)}..${Math.round(box.right)} (패널 ${Math.round(rootBox.left)}..${Math.round(rootBox.right)})`);
    }
    return out.slice(0, 5);
  });
  for (const line of overflow) notes.push(`[overflow] ${line}`);
  if (notes.length) console.log(`  ${notes.join('\n  ')}`);
  await context.close();
}
await browser.close();
if (leaked) { console.error(`다른 곳으로 가려던 요청 ${leaked}건`); process.exit(2); }
