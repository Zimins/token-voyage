// 웹 페이지로 열린 앱(app.web, SHARE.md §5): 남의 여행을 보는 사람에게 "내 줄" 이라고 말하지 않고, 자료에 없는 것(날짜 · 연속 기록 · 사용한 날 · 에이전트 · 비용)을 말하지 않는다.
// 여기서는 글의 표와 타임라인을 본다. 장면의 라벨과 화면은 tools/share.e2e.mjs 가 진짜 브라우저로 본다.
import test, { before } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { REPO_URL } from '../src/data/links.js';
import { generateI18n } from './i18n-gen.mjs';
import { DATED, OWNER, TOTALS, sharedReport } from './web.fixture.mjs';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
let APP, DIRECTOR, PAGE, META, TABLES;
before(async () => {
  generateI18n(root);
  APP = await import('../src/app.js'); DIRECTOR = await import('../src/story/director.js'); PAGE = await import('../src/web/page.js'); META = await import('../src/web/meta.js');
  TABLES = (await import('../src/i18n/tables.gen.js'));
});
const textsOf = (lang) => { const tables = TABLES.TABLES ?? TABLES.default ?? TABLES.tables; return tables[lang]; };
const forms = (value) => (typeof value === 'string' ? [value] : Object.values(value));
const slots = (value) => [...new Set(forms(value).flatMap((s) => s.match(/\{\w+\}/g) ?? []))].sort().join();

function make(payload, lang) {
  const app = APP.createApp({ payload, params: APP.parseParams(`#lang=${lang}&rm=0`), env: { languages: [lang], timeZone: 'Europe/Berlin', region: 'DE' } });
  const seen = [], { warn, error } = console;
  console.warn = console.error = (...a) => seen.push(a.join(' '));
  try { app.director = DIRECTOR.createDirector(app); } finally { console.warn = warn; console.error = error; }
  assert.deepEqual(seen, [], '빠진 키 · 채우지 않은 칸이 없다');
  return app;
}

// 웹 페이지에 나오지 않는 화면
const ELSEWHERE = /^((data|passport|rank|export|share|web)\.|missions\.(guests\.|riddle\.|m\.\w+\.text|toast\.all|reward\.|reset\.|crew\.(label|check|note|bad|none|join|joinHint|found|go)$))/; // missions: 여권 끝의 구획
// 주인을 부르는 말이 있어도 되는 글
const FINE = {
  'cosmos.here': '보는 사람도 우리은하 안에 있다', 'galaxy.here': '보는 사람도 태양계에 있다', 'stars.fact.orionNebula': '누구나 맨눈으로 본다', 'stars.fact.deneb': '누구나 맨눈으로 본다',
  'story.summary.title': 'story/timeline.js 가 페이지의 제목을 대신 쓴다',
  'story.agents.context': '에이전트가 없어 나오지 않는다', 'story.rank.context': '순위가 없어 나오지 않는다',
  'reach.fact.stageReached': '닿은 날이 없어 나오지 않는다', 'reach.fact.stageReachedBy': '닿은 날이 없어 나오지 않는다', 'reach.fact.stageReachedAbout': '닿은 날이 없어 나오지 않는다',
};
test('글의 표: 주인을 부르는 글에는 모두 web.own.<키> 가 있고, 그 글은 아무도 부르지 않는다', () => {
  for (const lang of ['ko', 'en']) {
    const table = textsOf(lang);
    for (const [key, value] of Object.entries(table)) {
      if (ELSEWHERE.test(key) || /^(settings|signals|story\.records)\./.test(key) || FINE[key]) continue;
      if (forms(value).some((s) => OWNER[lang].test(s))) assert.ok(`web.own.${key}` in table, `${lang} ${key}: ${JSON.stringify(value)}`);
    }
    for (const [key, value] of Object.entries(table).filter(([k]) => k.startsWith('web.own.'))) {
      const base = key.slice('web.own.'.length);
      assert.ok(base in table, `${key}: 바꿀 글이 없다`);
      assert.equal(slots(value), slots(table[base]), `${lang} ${key}: 칸이 다르다`);
      for (const s of forms(value)) assert.doesNotMatch(s, OWNER[lang], `${lang} ${key}`);
    }
  }
});
test('app.t: 웹 페이지에서만 바뀐다', () => {
  const page = make(sharedReport(), 'ko'), report = APP.createApp({ payload: JSON.parse(readFileSync(join(root, 'fixtures/tiny.json'), 'utf8')), params: APP.parseParams('#lang=ko'), env: { languages: ['ko'] } });
  assert.deepEqual([page.t('reach.you'), report.t('reach.you')], ['줄의 끝', '내 줄의 끝']);
  assert.equal(page.t('story.total.context', { period: '2026년' }), '2026년 동안 쓴 양은');
  assert.equal(page.t('web.make'), report.t('web.make'));
});
test('신호 페이지에는 줄이 없다: signals.own.<키> 가 먼저 대신하고, 줄을 말하지 않는다', () => {
  const signals = make(META.signalsPayload(), 'ko'), shared = make(sharedReport(), 'ko');
  assert.deepEqual([signals.t('earth.home'), shared.t('earth.home')], ['출발점', '줄이 시작되는 곳']);
  assert.equal(signals.t('shell.noWebgl'), shared.t('shell.noWebgl'), '따로 정하지 않은 글은 web.own 을 쓴다');
  for (const [lang, line] of [['ko', /(^|[^한])줄/], ['en', /\bline\b/i]]) {
    const table = textsOf(lang);
    for (const [key, value] of Object.entries(table).filter(([k]) => k.startsWith('signals.own.'))) {
      const base = key.slice('signals.own.'.length);
      assert.ok(base in table, `${key}: 바꿀 글이 없다`);
      assert.ok(slots(table[base]).includes(slots(value)), `${lang} ${key}: 칸이 다르다`);
      for (const s of forms(value)) assert.doesNotMatch(s, line, `${lang} ${key}`);
    }
  }
});

test('공유된 여행의 자료는 서버가 만드는 것과 같은 모양이다', () => {
  const page = sharedReport(), models = page.days['2026-01-01'].shared.map((r) => ({ model: r.m, tokens: r.x }));
  assert.deepEqual(page, META.sharedPayload({ name: page.web.name, url: page.web.url, models }));
});
test('모드와 제목과 링크', () => {
  const app = make(sharedReport(), 'en'), signals = make(META.signalsPayload(), 'ko');
  assert.deepEqual([app.modes, app.settings.get('mode'), app.model.undated], [['story', 'explore'], 'story', true]);
  assert.deepEqual([signals.modes, signals.settings.get('mode')], [['explore'], 'explore']);
  assert.equal(PAGE.pageTitle(app), '하늘’s 2026 token voyage');
  assert.equal(PAGE.pageTitle(make(sharedReport({ name: null }), 'ko')), '2026년 토큰 여행');
  assert.equal(PAGE.pageTitle(make(sharedReport({ name: 'ليلى' }), 'en')), '\u2068ليلى\u2069’s 2026 token voyage', '방향이 다른 이름은 감싼다');
  assert.deepEqual(PAGE.pageLinks(app).map((l) => [l.key, l.href]), [['source', REPO_URL], ['signals', '/signals'], ['make', '/en#install']]);
  assert.deepEqual(PAGE.pageLinks(signals).map((l) => [l.key, l.href]), [['source', REPO_URL], ['make', '/#install']]);
  assert.equal(app.journey.stages.some((s) => s.variant), false, '주인이 사는 나라를 모르므로 도시 이름이 없는 사다리다');
});

test('이메일: 받는 사람 없이, 페이지의 주소와 미리보기와 같은 글이 들어간다', () => {
  globalThis.location ??= { href: 'https://share.example/' };
  const app = make(sharedReport(), 'en'), read = (href) => { const q = new URLSearchParams(href.slice('mailto:?'.length)); return [q.get('subject'), q.get('body').split('\r\n')]; };
  const models = app.payload.days['2026-01-01'].shared.map((r) => ({ model: r.m, tokens: r.x })), meta = META.shareMeta({ name: app.web.name, models, lang: 'en', origin: 'https://share.example', id: 'AbCdEf0123456789' });
  const [subject, body] = read(PAGE.pageMail(app));
  assert.equal(subject, meta.ogTitle); assert.equal(body[0], meta.description); assert.equal(body[1], meta.noteText, '부정확할 수 있다는 말');
  assert.equal(body[3], 'https://share.example/s/AbCdEf0123456789?l=en', '주소의 언어는 보는 사람의 것이다');
  const [title, lines] = read(PAGE.pageMail(make(META.signalsPayload(), 'ko')));
  assert.equal(title, META.signalsMeta({ lang: 'ko', origin: 'https://share.example' }).title); assert.equal(lines[0], 'https://share.example/signals?l=ko');
});

const spokenOf = (slide) => [slide.aria, ...slide.lines.map((l) => l.text), ...slide.events.flatMap((e) => Object.values(e.data)), ...(slide.exhibit ? [slide.exhibit.title, slide.exhibit.name, slide.exhibit.note, ...(slide.exhibit.rows ?? []).flatMap((r) => [r.name, r.value])] : [])].filter((x) => typeof x === 'string' && x);
for (const total of TOTALS) for (const lang of ['ko', 'en']) {
  test(`스토리 ${total.toExponential(2)} · ${lang}: 주인을 부르지 않고, 날짜 · 연속 기록 · 사용한 날 · 에이전트 · 비용이 없다`, () => {
    const app = make(sharedReport({ total }), lang), slides = app.director.timeline.slides, ids = slides.map((s) => s.id);
    assert.ok(Math.abs(app.model.totals.total / total - 1) < 0.02);
    assert.ok(!ids.includes('agents') && !ids.includes('records') && !ids.includes('rank'), ids.join());
    assert.deepEqual([ids[0], ids[1], ids.at(-1)], ['intro', 'total', 'summary']);
    for (const slide of slides) for (const text of spokenOf(slide)) {
      assert.doesNotMatch(text, OWNER[lang], `${slide.id}: ${text}`);
      assert.doesNotMatch(text, DATED, `${slide.id}: ${text}`);
    }
    assert.equal(slides[0].lines[0].text, PAGE.pageTitle(app)); assert.equal(slides.at(-1).lines[0].text, PAGE.pageTitle(app));
    assert.equal(slides.at(-1).exhibit.type, 'list', '날짜와 에이전트가 든 요약 카드는 쓰지 않는다');
    assert.ok(slides.at(-1).actions);
  });
}
test('이름을 올리지 않은 모델을 모은 줄은 언제나 맨 뒤이고, 그것뿐이면 모델 이야기를 하지 않는다', () => {
  const models = (list) => ({ ...sharedReport(), days: { '2026-01-01': { shared: list.map(([m, x]) => ({ m, i: 0, o: 0, w: 0, r: 0, x, c: 0 })) } } });
  const slide = make(models([['other', 9e9], ['gpt-6-sol', 1e9]]), 'en').director.timeline.slides.find((s) => s.id === 'model');
  assert.equal(slide.lines[1].text, 'gpt-6-sol'); assert.deepEqual(slide.exhibit.rows.map((r) => r.name), ['gpt-6-sol', 'Other models']);
  assert.equal(make(models([['other', 9e9]]), 'en').director.timeline.slides.some((s) => s.id === 'model'), false);
});
