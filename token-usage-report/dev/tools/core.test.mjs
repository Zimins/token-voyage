import test, { before } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { generateI18n, mergeTables, topLevelKeys, slotsOf, findUsedKeys, LANG_CODES } from './i18n-gen.mjs';
import { buildModel } from '../src/model.js';
import { rng, hash01, hashString } from '../src/util/rng.js';
import { rangeFade, smoothstep, ease, clamp } from '../src/util/ease.js';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const load = (name) => JSON.parse(readFileSync(join(root, 'fixtures', `${name}.json`), 'utf8'));
let appModule, i18n;
before(async () => { generateI18n(root); i18n = await import('../src/i18n.js'); appModule = await import('../src/app.js'); });

test('i18n 생성기: 접두사·중복·모양을 검사한다', () => {
  assert.deepEqual(topLevelKeys('{"a.x":"1","a.y":{"one":"x","other":"y"},"a.x":"2"}'), ['a.x', 'a.y', 'a.x']);
  const ok = mergeTables([{ lang: 'en', module: 'a', text: '{"a.x":"X {n}","a.y":{"one":"1 {n}","other":"{n} of {m}"}}' }, { lang: 'ko', module: 'a', text: '{"a.x":"엑스 {n}","a.y":"{m} 중 {n}"}' }, { lang: 'ja', module: 'a', text: '{"a.x":"{n}"}' }]);
  assert.deepEqual(ok.errors, []);
  assert.deepEqual(ok.missing.ko, []); assert.deepEqual(ok.missing.en, []); assert.deepEqual(ok.missing.ja, ['a.y']); assert.equal(ok.missing.ar.length, 2);
  // 영어가 기준: ko 에서 빠진 키 · 영어에 없는 키 · {칸} 이 다른 문장은 오류다 (C14)
  const strict = mergeTables([{ lang: 'en', module: 'a', text: '{"a.x":"X {n}","a.y":"Y"}' }, { lang: 'ko', module: 'a', text: '{"a.x":"엑스"}' }, { lang: 'ja', module: 'a', text: '{"a.x":"{count}","a.z":"only here"}' }]);
  assert.equal(strict.errors.length, 4);
  assert.ok(strict.errors.some((e) => /ko\/a\.json: "a\.y" 가 빠졌습니다/.test(e)));
  assert.ok(strict.errors.some((e) => /ko\/a\.json: "a\.x" 의 \{칸\}/.test(e)));
  assert.ok(strict.errors.some((e) => /ja\/a\.json: "a\.z" 가 영어 표에 없습니다/.test(e)));
  assert.ok(strict.errors.some((e) => /ja\/a\.json: "a\.x" 의 \{칸\}/.test(e)));
  assert.deepEqual(slotsOf({ one: '{n} a', other: '{n} of {m}' }), ['m', 'n']);
  // 소스에서 글자 그대로 쓴 키 찾기: 주석 안의 것과 만들어 쓰는 키는 세지 않는다
  const used = findUsedKeys([{ path: 'src/x.js', text: "const a = t('a.x'); app.t(\"a.y\", { n: 1 });\n// t('a.comment')\nif (t.has('a.z')) t(`a.${k}`); const u = 'http://x/y'; fmt.t('b.c'); format('a.no');" }]);
  assert.deepEqual(used.map((u) => `${u.key}@${u.line}`), ['a.x@1', 'a.y@1', 'a.z@3', 'b.c@3']);
  const bad = mergeTables([
    { lang: 'en', module: 'a', text: '{"b.x":"wrong prefix"}' },
    { lang: 'en', module: 'c', text: '{"c.x":"1","c.x":"2"}' },
    { lang: 'en', module: 'd', text: '{"d.x":3}' },
    { lang: 'en', module: 'e', text: '{broken' },
    { lang: 'xx', module: 'a', text: '{}' },
  ]);
  assert.equal(bad.errors.length, 6); // 다섯 가지 + ko 에 c.x 가 없다
  assert.match(bad.errors[0], /"a\."/); assert.match(bad.errors[1], /중복/);
});

test('i18n: 실제 표가 만들어지고, 없는 키는 영어 → 키 이름으로 대신한다', () => {
  const { LANGS, pickLang, makeT, isReady } = i18n;
  assert.deepEqual(LANGS.map((l) => l.code), LANG_CODES);
  const result = generateI18n(root, { write: false });
  assert.ok(result.keys > 20);
  assert.deepEqual(result.missing.en, []);
  for (const l of LANG_CODES) {
    assert.deepEqual(result.missing[l], [], `${l}: 영어 표의 키를 모두 가져야 한다`);
    assert.deepEqual(result.extra[l], [], `${l}: 영어 표에 없는 키`);
    assert.ok(isReady(pickLang(l)), `${l}: 저절로 고를 수 있어야 한다`);
  }
  assert.equal(pickLang('ja', ['ko-KR']).code, 'ja');
  const all = () => true;
  assert.equal(pickLang(null, ['zh-TW'], all).code, 'zh-Hant'); assert.equal(pickLang(null, ['zh-CN'], all).code, 'zh-Hans');
  assert.equal(pickLang(null, ['pt-PT'], all).code, 'pt-BR'); assert.equal(pickLang(null, ['xx', 'de-AT'], all).code, 'de'); assert.equal(pickLang(null, []).code, 'en');
  // 번역이 덜 된 언어는 저절로 고르지 않는다 (영어 문장에 그 언어의 숫자가 섞인다). 사용자가 고르면 그대로 따른다.
  assert.ok(isReady(pickLang('en')) && isReady(pickLang('ko')) && !isReady({ table: {} }));
  assert.equal(pickLang(null, ['ja-JP', 'ko-KR'], (l) => l.code !== 'ja').code, 'ko'); assert.equal(pickLang(null, ['ja-JP'], (l) => l.code !== 'ja').code, 'en');
  for (const l of LANGS) assert.equal(pickLang(null, [l.code]).code, isReady(l) ? l.code : 'en', l.code);
  const en = makeT(pickLang('en')), ko = makeT(pickLang('ko')), ar = makeT(pickLang('ar'));
  assert.equal(en('shell.mode.story'), 'Story'); assert.equal(ko('shell.mode.story'), '스토리');
  assert.equal(typeof ar('shell.mode.explore'), 'string');
  assert.equal(en('no.such.key'), 'no.such.key'); assert.equal(en.has('no.such.key'), false); assert.equal(ko.has('shell.title'), true);
  assert.equal(en('format.ly', { n: '1', count: 1 }), '1 light-year'); assert.equal(en('format.ly', { n: '2', count: 2 }), '2 light-years');
});

test('설정 저장소: 저장·복원·구독, 저장소가 없거나 고장 나도 동작한다', () => {
  const { createSettings, safeStorage, STORE_KEY } = appModule;
  const mem = new Map();
  const storage = { getItem: (k) => mem.get(k) ?? null, setItem: (k, v) => mem.set(k, String(v)), removeItem: (k) => mem.delete(k) };
  const s = createSettings(safeStorage(storage));
  const seen = [];
  const off = s.subscribe('lang', (v, old) => seen.push([v, old]));
  s.set('lang', 'ko'); s.set('lang', 'ko'); s.set('mode', 'explore'); s.set('period', '2026');
  assert.deepEqual(seen, [['ko', null]]);
  assert.deepEqual(JSON.parse(mem.get(STORE_KEY)), { lang: 'ko' }, 'mode 와 period 는 저장하지 않는다');
  off(); s.set('lang', 'en'); assert.equal(seen.length, 1);
  s.set('distance', 'mi', { persist: false });
  assert.equal(s.get('distance'), 'mi'); assert.equal(JSON.parse(mem.get(STORE_KEY)).distance, undefined);
  const again = createSettings(safeStorage(storage));
  assert.equal(again.get('lang'), 'en'); assert.equal(again.get('mode'), 'story'); assert.equal(again.get('distance'), null);
  const broken = { getItem() { throw new Error('denied'); }, setItem() { throw new Error('denied'); }, removeItem() {} };
  assert.equal(safeStorage(broken), null);
  const memOnly = createSettings(safeStorage(broken));
  memOnly.set('lang', 'ja'); assert.equal(memOnly.get('lang'), 'ja'); assert.equal(memOnly.persistent, false);
  mem.set(STORE_KEY, '{not json'); assert.equal(createSettings(storage).get('lang'), null);
});

test('URL 해시 파라미터 (SPEC §9)', () => {
  const { parseParams } = appModule;
  const p = parseParams('#lang=ko&mode=explore&log=7.2&slide=zoom&st=12.5&freeze=1&period=2026&panel=data&rm=1&q=low&rank=mock&size=portrait');
  assert.deepEqual({ ...p, raw: undefined }, { raw: undefined, lang: 'ko', mode: 'explore', log: 7.2, slide: 'zoom', st: 12.5, freeze: true, period: '2026', panel: 'data', rm: true, q: 'low', rank: 'mock', size: 'portrait' });
  const empty = parseParams('');
  assert.deepEqual([empty.lang, empty.mode, empty.log, empty.st, empty.freeze, empty.rm, empty.q, empty.size], [null, null, null, null, false, null, null, null]);
  assert.equal(parseParams('#mode=nope&log=abc&q=ultra&freeze=0&rm=0').mode, null);
  assert.equal(parseParams('#log=abc').log, null); assert.equal(parseParams('#freeze=0').freeze, false); assert.equal(parseParams('#rm=0').rm, false);
  assert.equal(parseParams('#log=-0.5').log, -0.5); assert.equal(parseParams('#freeze').freeze, true);
});

test('앱: 언어·기간·단위를 바꾸면 모델과 여정을 다시 만들고 이벤트를 낸다', () => {
  const { createApp, parseParams, periodsOf, periodRange } = appModule;
  const payload = load('huge');
  assert.deepEqual(periodsOf(payload), ['all', '2026', '2025', '2024']);
  assert.deepEqual(periodRange('2025'), { from: '2025-01-01', to: '2025-12-31' }); assert.deepEqual(periodRange('all'), {});
  const app = createApp({ payload, params: parseParams('#lang=ko'), env: { languages: ['en-US'], timeZone: 'Asia/Seoul', systemReducedMotion: () => true } });
  assert.equal(app.lang.code, 'ko'); assert.equal(app.t('shell.mode.story'), '스토리'); assert.equal(app.home.city, 'Seoul');
  assert.equal(app.settings.get('distance'), 'mi', '첫 방문의 단위는 브라우저 지역(US)을 따른다');
  assert.equal(app.reducedMotion, true);
  const events = [];
  for (const e of ['lang', 'period', 'mode', 'settings']) app.bus.on(e, (d) => events.push([e, d?.code ?? d?.mode ?? d?.key ?? d]));
  const all = app.model.totals.total, reachAll = app.journey.reach.m;
  app.settings.set('period', '2025');
  assert.ok(app.model.totals.total > 0 && app.model.totals.total < all);
  assert.equal(app.model.totals.total, buildModel(payload, { from: '2025-01-01', to: '2025-12-31' }).totals.total);
  assert.ok(app.model.days.every((d) => d.date.startsWith('2025')));
  assert.equal(app.model.months.at(-1).key, '2025-12'); assert.equal(app.model.months.length, 12);
  assert.ok(app.journey.reach.m < reachAll);
  app.settings.set('lang', 'en');
  assert.equal(app.lang.code, 'en'); assert.equal(app.t('shell.mode.story'), 'Story'); assert.equal(app.fmt.locale, 'en-US');
  app.settings.set('distance', 'km'); assert.equal(app.fmt.distanceUnit, 'km');
  app.settings.set('mode', 'explore'); app.settings.set('reducedMotion', false);
  assert.equal(app.reducedMotion, false);
  assert.deepEqual(events.map((e) => e.join(':')), ['period:2025', 'settings:period', 'lang:en', 'settings:lang', 'lang:en', 'settings:distance', 'mode:explore', 'settings:mode', 'settings:reducedMotion']);
  // 세 연도의 합 = 전체
  const sum = ['2024', '2025', '2026'].reduce((n, y) => n + buildModel(payload, periodRange(y)).totals.total, 0);
  assert.equal(sum, all);
  const frozen = createApp({ payload: load('tiny'), params: parseParams('#freeze=1&period=1999&mode=data&rm=0&q=low'), env: { languages: ['ko-KR'] } });
  assert.deepEqual([frozen.frozen, frozen.settings.get('period'), frozen.settings.get('mode'), frozen.reducedMotion, frozen.settings.get('quality'), frozen.settings.get('distance')], [true, '2026', 'data', false, 'low', 'km']);
});

test('앱: 한 해만 담은 리포트(payload.year)는 그 해가 유일한 기간이고 12월에서 끝난다', () => {
  const { createApp, parseParams, periodsOf } = appModule;
  assert.deepEqual(periodsOf(load('medium')), ['2026']); assert.deepEqual(periodsOf({ year: '2026', days: {} }), ['2026']);
  assert.deepEqual(periodsOf({ year: 'x', days: { '2025-01-01': {} } }), ['all', '2025']);
  // 그 해가 지난 뒤에 만든 리포트. 다른 해의 날짜가 섞여 들어와도 세지 않는다.
  const one = { claude: [{ m: 'a', i: 100, o: 0, w: 0, r: 0, c: 0 }] };
  const payload = { year: '2026', today: '2027-02-03', days: { '2025-12-31': one, '2026-10-05': one, '2026-12-31': one, '2027-01-01': one } };
  const app = createApp({ payload, params: parseParams('#period=all'), env: { languages: ['ko-KR'] } });
  assert.deepEqual(app.periods, ['2026']); assert.equal(app.settings.get('period'), '2026');
  assert.equal(app.model.totals.total, 200); assert.equal(app.modelAll, app.model);
  assert.deepEqual(app.model.months.map((m) => [m.key, m.partial]), [['2026-10', false], ['2026-11', false], ['2026-12', false]]);
});

test('난수와 이징은 결정적이다', () => {
  const a = rng(42), b = rng(42), c = rng('desk');
  const xs = Array.from({ length: 5 }, () => a()), ys = Array.from({ length: 5 }, () => b());
  assert.deepEqual(xs, ys); assert.ok(xs.every((x) => x >= 0 && x < 1)); assert.notEqual(xs[0], c());
  assert.equal(hashString('desk'), hashString('desk')); assert.equal(hash01(7, 3), hash01(7, 3)); assert.notEqual(hash01(7, 3), hash01(8, 3));
  const p = rng(1).sphere(); assert.ok(Math.abs(Math.hypot(...p) - 1) < 1e-12);
  let mean = 0; const g = rng(5); for (let i = 0; i < 4000; i++) mean += g.normal() / 4000; assert.ok(Math.abs(mean) < 0.06);
  assert.equal(rangeFade([2, 3, 5, 6], 1.9), 0); assert.equal(rangeFade([2, 3, 5, 6], 2.5), 0.5); assert.equal(rangeFade([2, 3, 5, 6], 4), 1); assert.equal(rangeFade([2, 3, 5, 6], 6), 0);
  assert.equal(rangeFade([-0.5, -0.5, 0.6, 1], -0.5), 1); assert.equal(rangeFade([21.5, 22, 26.7, 26.7], 26.7), 1); assert.equal(rangeFade(null, 3), 1);
  assert.equal(smoothstep(0, 1, 0.5), 0.5); assert.equal(ease('nope')(0.5), 0.5); assert.equal(ease('linear')(0.3), 0.3); assert.equal(clamp(2), 1);
});
