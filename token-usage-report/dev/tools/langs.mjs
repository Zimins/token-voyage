// 14개 언어로 모든 화면을 훑어 글자가 잘리거나 화면 밖으로 나가는 곳을 찾는다.
// 사용법: node tools/langs.mjs [--html out/medium.html] [--langs ja,ar] [--sizes 1440x900,390x844] [--shots <폴더>] [--locale en-US]
//   잘림 = overflow 가 visible 이 아닌 요소의 내용이 상자보다 넓거나, 글자가 화면 옆으로 나감. 콘솔 경고(빠진 번역 키 등)도 실패다. 하나라도 있으면 종료 코드 1.
import { chromium } from 'playwright-core';
import { mkdirSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { GPU_ARGS, ready, watch } from './browser.mjs';
import { LANG_CODES } from './i18n-gen.mjs';
import { buildRankReport } from './rank.fixture.mjs';

const args = process.argv.slice(2), opt = (name, fallback) => (args.includes(name) ? args[args.indexOf(name) + 1] : fallback);
const html = resolve(opt('--html', 'out/medium.html')), langs = opt('--langs', LANG_CODES.join()).split(','), sizes = opt('--sizes', '1440x900,390x844').split(',');
const shots = opt('--shots', null) && resolve(opt('--shots', null));
if (shots) mkdirSync(shots, { recursive: true });
const consentHtml = buildRankReport({ url: 'https://ranking.invalid', name: 'langs-rank' }); // 동의 화면용. 없는 주소이고, 누르기 전에는 요청이 없어야 한다(있으면 실패로 잡힌다)

// 페이지 안에서: 잘린 글자 [{ text, by(px), cls }]
function clipped() {
  const out = [], W = innerWidth;
  for (const node of document.querySelectorAll('body *')) {
    if (![...node.childNodes].some((c) => c.nodeType === 3 && c.data.trim())) continue;
    if (node.closest('[aria-hidden="true"] svg, script, style, noscript, option, select, .sr-only, .visually-hidden') || !node.checkVisibility?.({ checkOpacity: true, checkVisibilityCSS: true })) continue;
    const r = node.getBoundingClientRect(), s = getComputedStyle(node);
    if (r.width < 2 || r.height < 2 || r.bottom < 0 || r.top > innerHeight * 6) continue;
    const text = node.textContent.trim().replace(/\s+/g, ' ').slice(0, 60), cls = `${node.tagName.toLowerCase()}.${String(node.className?.baseVal ?? node.className).split(' ').join('.')}`;
    let scrolls = false;
    for (let p = node; p && p !== document.body; p = p.parentElement) if (/auto|scroll/.test(getComputedStyle(p).overflowX) && p.scrollWidth > p.clientWidth + 1) scrolls = true; // 옆으로 밀어 볼 수 있는 표
    if (s.overflowX !== 'visible' && s.display !== 'inline' && node.scrollWidth > node.clientWidth + (s.textOverflow === 'ellipsis' ? 0 : 1) && !/auto|scroll/.test(s.overflowX)) out.push({ text, by: node.scrollWidth - node.clientWidth, cls });
    else if (!scrolls && (r.right > W + 1 || r.left < -1)) out.push({ text, by: Math.round(Math.max(r.right - W, -r.left)), cls: `화면 밖 ${cls}` });
    if (/hidden|clip/.test(s.overflowY) && node.scrollHeight > node.clientHeight + 3 && s.display !== 'inline') out.push({ text, by: node.scrollHeight - node.clientHeight, cls: `세로 ${cls}` });
  }
  // 고르는 상자(select)는 넘친 글자를 말없이 "…" 로 자른다: 고를 수 있는 모든 항목의 폭을 재서, 고르면 잘릴 것을 찾는다
  const pen = document.createElement('canvas').getContext('2d');
  for (const box of document.querySelectorAll('select')) {
    if (!box.checkVisibility?.({ checkOpacity: true, checkVisibilityCSS: true })) continue;
    const s = getComputedStyle(box), room = box.clientWidth - parseFloat(s.paddingLeft) - parseFloat(s.paddingRight);
    if (room < 8) continue; // 휴대폰의 언어 상자는 아이콘만 보인다
    pen.font = `${s.fontWeight} ${s.fontSize} ${s.fontFamily}`;
    for (const o of box.options) { const by = Math.ceil(pen.measureText(o.text).width - room); if (by > 0) out.push({ text: o.text, by, cls: `select#${box.id || box.name || box.className}` }); }
  }
  if (document.documentElement.scrollWidth > W + 1) out.push({ text: '(페이지)', by: document.documentElement.scrollWidth - W, cls: '가로 스크롤' });
  // 차트의 달 이름끼리 겹치는 곳
  const names = [...document.querySelectorAll('.data-chart__x-main')].filter((n) => n.checkVisibility?.({ checkVisibilityCSS: true })).map((n) => ({ n, r: n.getBoundingClientRect(), chart: n.closest('.data-chart') }));
  names.forEach((a, k) => { const b = names[k + 1]; if (b && b.chart === a.chart && Math.min(a.r.right, b.r.right) - Math.max(a.r.left, b.r.left) > 0) out.push({ text: `${a.n.textContent} / ${b.n.textContent}`, by: Math.round(Math.min(a.r.right, b.r.right) - Math.max(a.r.left, b.r.left)), cls: '겹친 이름 .data-chart__x-main' }); });
  return out;
}
const SCREENS = [['explore', 'mode=explore&log=6.9'], ['explore-mid', 'mode=explore&log=14'], ['explore-far', 'mode=explore&log=20'], ['passport', 'mode=passport'], ['data', 'mode=data'], ['rank-off', 'mode=rank'], ['rank-mock', 'mode=rank&rank=mock'], ['rank', 'mode=rank', consentHtml]];
const DRAWERS = ['share', 'export', 'settings'];
// 여권 끝의 비밀 임무는 찾은 만큼만 글이 나온다: 처음(수수께끼) → 하나씩 시작함(잘못 적은 이름) → 모두 마침 → 잊을지 물음. 고정 화면이라 아무것도 저장되지 않는다.
const MISSION_STEPS = {
  riddles: () => { document.querySelector('.missions__riddles').open = true; },
  begun: () => { const { missions } = globalThis.__voyage.app; missions.caught('lamp'); missions.bump('signal'); missions.remember('langs', ['ko', 'en']); setTimeout(() => { document.querySelector('.missions__input').value = '-'; document.querySelector('.missions__form').requestSubmit(); }, 60); },
  done: () => { const { missions } = globalThis.__voyage.app; for (const id of ['hedge', 'roof', 'farside', 'belt', 'proxima', 'between']) missions.caught(id); for (const id of ['signal:10', 'dot', 'trip', 'polyglot', 'voyager']) missions.finish(id); missions.remember('crew', 'Zimins'); },
  forget: () => { document.querySelector('.missions__quiet').click(); },
};
// 그 언어를 쓰는 곳의 브라우저처럼 연다: 거리 단위(km · mi)와 날짜 꼴이 그 지역을 따른다. --locale en-US 로 모두 마일로 볼 수도 있다.
const REGION = { en: 'en-US', ko: 'ko-KR', ja: 'ja-JP', 'zh-Hans': 'zh-CN', 'zh-Hant': 'zh-TW', es: 'es-ES', fr: 'fr-FR', de: 'de-DE', 'pt-BR': 'pt-BR', ru: 'ru-RU', vi: 'vi-VN', id: 'id-ID', hi: 'hi-IN', ar: 'ar-EG' };
const forced = opt('--locale', null);

const browser = await chromium.launch({ channel: 'chrome', headless: true, args: GPU_ARGS });
const jobs = sizes.flatMap((size) => langs.map((lang) => ({ size, lang })));
let bad = 0;
async function run({ size, lang }) {
  const [width, height] = size.split('x').map(Number), lines = [];
  const context = await browser.newContext({ viewport: { width, height }, locale: forced ?? REGION[lang] ?? 'en-US', timezoneId: 'Asia/Seoul', colorScheme: 'dark' });
  const page = await context.newPage(), problems = watch(page);
  const look = async (name) => {
    for (const c of await page.evaluate(clipped)) lines.push(`${name}: ${c.cls} +${c.by}px "${c.text}"`);
    if (shots) await page.screenshot({ path: join(shots, `${size}-${lang}-${name}.png`) });
    if (shots && name === 'rank') { await page.setViewportSize({ width, height: 2600 }); await page.waitForTimeout(150); await page.screenshot({ path: join(shots, `${size}-${lang}-${name}-full.png`) }); await page.setViewportSize({ width, height }); }
  };
  const open = async (hash, file = html) => { await page.goto('about:blank'); await page.goto(`file://${file}#lang=${lang}&freeze=1&${hash}`); await ready(page, problems); };
  await open('st=0');
  const ids = await page.evaluate(() => globalThis.__voyage.app.director.timeline.slides.map((s) => s.id));
  for (const id of ids) { await page.evaluate((h) => { location.hash = h; }, `lang=${lang}&freeze=1&slide=${id}`); await page.waitForTimeout(180); await look(`story-${id}`); }
  for (const [name, hash, file] of SCREENS) { await open(hash, file); await page.waitForTimeout(250); await look(name); }
  await open('mode=passport');
  for (const [name, act] of Object.entries(MISSION_STEPS)) { await page.evaluate(act); await page.waitForTimeout(180); await page.evaluate((block) => document.querySelector('.missions').scrollIntoView({ block }), name === 'done' ? 'start' : 'end'); await page.waitForTimeout(80); await look(`missions-${name}`); }
  await open('st=0');
  for (const id of DRAWERS) {
    await page.evaluate((x) => globalThis.__voyage.app.ui.openPanel(x), id); await page.waitForTimeout(500); await look(id);
  }
  await context.close();
  lines.push(...new Set(problems));
  bad += lines.length;
  console.log(`${lines.length ? 'FAIL' : 'ok  '} ${size} ${lang}${lines.length ? `\n     ${[...new Set(lines)].join('\n     ')}` : ''}`);
}
await Promise.all(Array.from({ length: 5 }, async () => { for (let job; (job = jobs.shift());) await run(job).catch((e) => { bad++; console.log(`FAIL ${job.size} ${job.lang}: ${e.message}`); }); }));
await browser.close();
if (bad) process.exitCode = 1;
