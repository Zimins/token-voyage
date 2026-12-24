// 세계 자료(src/data/ladder.js · stories.js · facts.js)와 그 이름(i18n journey.json), 출처 표(SOURCES.md)를 확인한다.
// 값 하나하나가 옳은지는 조사 단계에서 검증했다. 여기서는 모양, 순서, 간격, 빠진 이름과 출처, 서로 어긋난 숫자를 잡는다.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { buildModel } from '../src/model.js';
import { makeJourney, frameLog } from '../src/journey.js';
import { LADDER, RETRIEVED } from '../src/data/ladder.js';
import { STORIES } from '../src/data/stories.js';
import { FACTS } from '../src/data/facts.js';
import { ZONES, LANG_DEFAULT_ZONE } from '../src/data/geo.js';

const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');
const load = (name) => JSON.parse(read(`fixtures/${name}.json`));
const EN = JSON.parse(read('src/i18n/en/journey.json')), KO = JSON.parse(read('src/i18n/ko/journey.json'));
const SOURCES = read('SOURCES.md');

// 간격 규칙. "약 1.5배 · 약 5배 · 약 10배"를 그대로 쓴다 (딱 5배, 딱 10배는 허용).
const MIN_RATIO = 1.5, MAX_GAP_NEAR = 5, MAX_GAP_FAR = 10, EPS = 1e-9;
// 장면 레이어가 보이는 view.log 범위 (SPEC 5.3 · A.6). 단계의 group 은 그 단계를 화면에 채웠을 때 보이는 레이어여야 한다.
const LAYER_RANGE = { desk: [-0.5, 1], home: [0.5, 1.7], street: [1.5, 3.2], city: [2.8, 4.8], region: [4.4, 6.2], earth: [5.6, 8.4], moon: [7.8, 9.5], solar: [9, 13.6], stars: [13.2, 19.6], galaxy: [18.5, 22], cosmos: [21.5, 26.7] };
const LAYERS = Object.keys(LAYER_RANGE);
const KEBAB = /^[a-z0-9]+(-[a-z0-9]+)*$/, ISO = /^\d{4}(-\d{2}(-\d{2})?)?$/, HTTPS = /^https:\/\/[^\s]+$/;
// 언어 14개의 대표 나라 (data/geo.js 가 언어만 알 때 고르는 나라)
const LOCALE_COUNTRIES = Object.values(LANG_DEFAULT_ZONE).map((zone) => ZONES[zone].countryCode);
const variantsOf = (cc) => LADDER.filter((s) => s.variants?.[cc]);
const tokensFor = (m) => makeJourney(null).tokensFor(m);

// 대권 거리 (조사에서 쓴 것과 같은 식: 평균 반지름 6,371.0088 km 의 구)
function greatCircle([lat1, lon1], [lat2, lon2]) {
  const rad = Math.PI / 180, h = Math.sin((lat2 - lat1) * rad / 2) ** 2 + Math.cos(lat1 * rad) * Math.cos(lat2 * rad) * Math.sin((lon2 - lon1) * rad / 2) ** 2;
  return 2 * 6371008.8 * Math.asin(Math.sqrt(h));
}

test('사다리: id 는 겹치지 않고 거리는 순서대로 커진다', () => {
  assert.equal(new Set(LADDER.map((s) => s.id)).size, LADDER.length);
  for (const [i, s] of LADDER.entries()) {
    assert.match(s.id, KEBAB);
    assert.ok(Number.isFinite(s.m) && s.m > 0, s.id);
    if (i) assert.ok(s.m > LADDER[i - 1].m, `${s.id} 는 ${LADDER[i - 1].id} 보다 멀어야 한다`);
    assert.ok(LAYERS.includes(s.group), `${s.id}: group`);
    assert.ok(['size', 'distance', 'height'].includes(s.measure), `${s.id}: measure`);
  }
  assert.ok(LADDER[0].m <= 1 && LADDER.at(-1).m >= 4e26, '화면 앞에서 관측 가능한 우주의 끝까지');
});

test('사다리: group 은 그 단계를 화면에 채웠을 때 보이는 장면이고, 장면 순서를 거스르지 않는다', () => {
  let last = 0;
  for (const s of LADDER) {
    for (const e of [s, ...Object.values(s.variants ?? {})]) {
      const view = frameLog(Math.log10(e.m)), [from, to] = LAYER_RANGE[s.group];
      assert.ok(view >= from && view <= to, `${s.id}: view.log ${view.toFixed(2)} 에서 ${s.group} 레이어(${from} … ${to})가 보이지 않는다`);
    }
    const at = LAYERS.indexOf(s.group);
    assert.ok(at >= last, `${s.id}: ${s.group} 이 앞 단계의 장면보다 앞선다`);
    last = at;
  }
  // 장면마다 단계가 하나는 있다
  assert.deepEqual(LAYERS.filter((id) => !LADDER.some((s) => s.group === id)), []);
});

test('사다리: 모든 단계와 변형에 출처가 있다', () => {
  assert.match(RETRIEVED, /^\d{4}-\d{2}-\d{2}$/);
  for (const s of LADDER) {
    for (const [what, e] of [[s.id, s], ...Object.entries(s.variants ?? {}).map(([cc, v]) => [`${s.id}.${cc}`, v])]) {
      assert.ok(typeof e.source === 'string' && e.source.length > 20 && !/provisional/i.test(e.source), `${what}: source`);
      if (e.url !== undefined) assert.match(e.url, HTTPS, what);
      if (e.asOf !== undefined) assert.match(e.asOf, ISO, what);
      if (e.estimate !== undefined) assert.equal(e.estimate, true, what);
      // journey.js 의 tokensFor 와 m × 100 이 같아야 한다 (큰 수에서 부동소수 한 칸이 어긋나지 않게 고른 값인지)
      assert.equal(tokensFor(e.m), Math.round(e.m * 100), `${what}: 토큰 수`);
    }
    // 측정값이라면 열어 볼 주소가 있어야 한다
    if (!s.estimate) assert.ok(s.url, `${s.id}: 어림값이 아니면 url 이 있어야 한다`);
  }
});

test('사다리: 어느 나라의 여정에서도 간격 규칙을 지킨다', () => {
  const moon = LADDER.find((s) => s.id === 'moon').m;
  const model = buildModel(load('medium'));
  for (const cc of [null, ...new Set(LADDER.flatMap((s) => Object.keys(s.variants ?? {})))]) {
    const { stages } = makeJourney(model, { locale: 'en-001', country: cc ?? 'ZZ' });
    assert.equal(stages.length, LADDER.length);
    for (let i = 1; i < stages.length; i++) {
      const a = stages[i - 1], b = stages[i], ratio = b.m / a.m, max = b.m <= moon ? MAX_GAP_NEAR : MAX_GAP_FAR;
      assert.ok(ratio >= MIN_RATIO - EPS, `${cc ?? '기본'}: ${a.id} → ${b.id} 가 너무 가깝다 (${ratio.toFixed(3)}배)`);
      assert.ok(ratio <= max + EPS, `${cc ?? '기본'}: ${a.id} → ${b.id} 가 너무 멀다 (${ratio.toFixed(3)}배, 한도 ${max}배)`);
    }
  }
});

test('사다리: 꼭 있어야 하는 단계가 크기 순서대로 있다', () => {
  // 컴퓨터 · 집 · 동네 · 마을 · 도시 · 나라 · 지구 · 태양계 · 은하, 그리고 그 너머
  const must = ['screen', 'home', 'neighbourhood', 'village', 'city', 'country', 'earth-diameter', 'solar-system', 'milky-way', 'universe'];
  const at = must.map((id) => LADDER.findIndex((s) => s.id === id));
  assert.ok(at.every((i) => i >= 0), `없는 단계: ${must.filter((_, i) => at[i] < 0)}`);
  assert.deepEqual(at, [...at].sort((a, b) => a - b));
  // 이름만 보고도 알아볼 수 있어야 한다: 그 낱말이 이름에 들어 있다
  const SAY = {
    en: { screen: /screen/, home: /home/, neighbourhood: /neighbourhood/, village: /village/, city: /city/, country: /country/, 'earth-diameter': /Earth/, 'solar-system': /solar system/, 'milky-way': /Milky Way/, universe: /universe/ },
    ko: { screen: /화면/, home: /집/, neighbourhood: /동네/, village: /마을/, city: /도시/, country: /나라/, 'earth-diameter': /지구/, 'solar-system': /태양계/, 'milky-way': /은하/, universe: /우주/ },
  };
  for (const id of must) { assert.match(EN[`journey.stage.${id}`], SAY.en[id], id); assert.match(KO[`journey.stage.${id}`], SAY.ko[id], id); }
  // 태양계 단계는 해왕성 궤도의 지름이다
  assert.ok(Math.abs(2 * FACTS.neptuneOrbitRadius.value - LADDER[at[7]].m) <= 1e-3 * LADDER[at[7]].m);
});

test('사다리: 도시 쌍은 언어 14개의 나라마다 하나씩이고, 거리가 좌표와 맞는다', () => {
  assert.equal(LOCALE_COUNTRIES.length, 14);
  for (const cc of LOCALE_COUNTRIES) assert.equal(variantsOf(cc).length, 1, `${cc}: 도시 쌍이 하나여야 한다`);
  const all = LADDER.flatMap((s) => Object.entries(s.variants ?? {}).map(([cc, v]) => ({ cc, slot: s, v })));
  assert.deepEqual(all.map((x) => x.cc).sort(), [...LOCALE_COUNTRIES].sort());
  // 나라 코드가 아닌 것을 넣어도 변형이 잡히지 않는다 (객체의 기본 속성 이름 포함)
  for (const odd of ['constructor', 'toString', '__proto__', 'hasOwnProperty', 'kr', '', 'ZZ']) {
    const j = makeJourney(null, { locale: 'en-001', country: odd });
    assert.ok(j.stages.every((s) => s.variant === null && EN[s.labelKey]), `country=${JSON.stringify(odd)}`);
  }
  for (const { cc, slot, v } of all) {
    assert.match(cc, /^[A-Z]{2}$/);
    assert.ok(v.from && v.to && v.from !== v.to, cc);
    assert.equal(v.measure, 'distance', `${cc}: 도시 쌍은 거리다 (자리의 일반 단계가 높이여도)`);
    for (const p of [v.fromAt, v.toAt]) assert.ok(Array.isArray(p) && Math.abs(p[0]) <= 90 && Math.abs(p[1]) <= 180, `${cc}: 좌표`);
    const d = greatCircle(v.fromAt, v.toAt);
    assert.ok(Math.abs(d - v.m) <= 100, `${cc}: ${v.from} → ${v.to} 는 좌표로 ${(d / 1000).toFixed(1)} km 인데 값은 ${v.m / 1000} km`);
    assert.ok(v.source.includes(v.from) && v.source.includes(v.to) && v.source.includes(`${v.m / 1000} km`), `${cc}: 출처 문장`);
    // 도시 쌍은 땅 위의 거리다: 일반 단계가 높이여도 이름과 출처가 쌍의 것이면 된다. 자리는 이웃 일반 단계 사이여야 한다.
    const i = LADDER.indexOf(slot);
    assert.ok(v.m > LADDER[i - 1].m && v.m < LADDER[i + 1].m, `${cc}: ${slot.id} 자리의 이웃 사이에 있어야 한다`);
  }
});

test('사다리: 다른 파일이 읽는 id 와 상수가 그대로 있다', async () => {
  // src/data/world.js 는 불러올 때 사다리와 상수를 읽는다. 없으면 앱 전체가 뜨지 않는다.
  for (const id of ['galactic-centre', 'milky-way']) assert.ok(LADDER.some((s) => s.id === id), id);
  for (const key of ['metresPerToken', 'charsPerToken', 'wordsPerToken', 'wordsPerPage', 'wordsPerNovel', 'readingWordsPerMinute', 'earthRadius', 'moonDistance', 'astronomicalUnit', 'lightYear', 'geostationaryAltitude']) assert.ok(Number.isFinite(FACTS[key]?.value), key);
  const world = await import('../src/data/world.js');
  assert.equal(world.EARTH.geostationaryAltitude, 3.5786e7);
  assert.equal(world.EARTH.radius, FACTS.earthRadius.value);
  assert.equal(world.MOON.distance, LADDER.find((s) => s.id === 'moon').m);
  assert.equal(world.GALAXY.discRadius, LADDER.find((s) => s.id === 'milky-way').m / 2);
  assert.equal(world.AU, LADDER.find((s) => s.id === 'sun').m);
});

test('고리: 16개가 토큰 순서대로 있고 저마다 기간 · 날짜 · 근거 · 출처가 있다', () => {
  assert.equal(STORIES.length, 16);
  assert.equal(new Set(STORIES.map((s) => s.id)).size, STORIES.length);
  for (const [i, s] of STORIES.entries()) {
    assert.match(s.id, KEBAB);
    assert.ok(Number.isSafeInteger(s.tokens) || s.tokens > Number.MAX_SAFE_INTEGER, s.id);
    if (i) assert.ok(s.tokens > STORIES[i - 1].tokens, `${s.id} 는 ${STORIES[i - 1].id} 보다 커야 한다`);
    assert.ok(['individual', 'company', 'industry'].includes(s.kind), `${s.id}: kind`);
    assert.ok(['reported', 'derived', 'estimate', 'forecast'].includes(s.basis), `${s.id}: basis`);
    assert.equal(s.estimate, s.basis !== 'reported', `${s.id}: 발표된 수가 아니면 추정으로 밝힌다`);
    assert.ok(typeof s.period === 'string' && s.period.length > 5, `${s.id}: period`);
    assert.match(s.asOf, /^\d{4}-\d{2}-\d{2}$/, s.id);
    assert.ok(s.asOf <= RETRIEVED, `${s.id}: 읽은 날보다 뒤일 수 없다`);
    assert.ok(typeof s.source === 'string' && s.source.length > 20 && !/provisional/i.test(s.source), `${s.id}: source`);
    assert.match(s.url, HTTPS, s.id);
    if (s.basis === 'derived') assert.match(s.source, /^Derived/, s.id);
  }
  assert.equal(STORIES[0].tokens, 2.14e9); assert.equal(STORIES.at(-1).tokens, 1.44e18);
  // 계산한 고리는 근거가 된 고리와 맞아야 한다
  const by = Object.fromEntries(STORIES.map((s) => [s.id, s.tokens]));
  assert.equal(by['doubao-30d'], by['doubao-day'] * 30);
  assert.equal(by['world-year-2030'], by['world-month-2030'] * 12);
});

test('상수: 저마다 값 · 단위 · 출처가 있고 서로 어긋나지 않는다', () => {
  for (const [key, f] of Object.entries(FACTS)) {
    assert.ok(Number.isFinite(f.value), key);
    assert.ok(typeof f.unit === 'string' && f.unit, `${key}: unit`);
    assert.ok(typeof f.source === 'string' && f.source.length > 15 && !/provisional/i.test(f.source), `${key}: source`);
    if (f.url !== undefined) assert.match(f.url, HTTPS, key);
    if (f.asOf !== undefined) assert.match(f.asOf, ISO, key);
    if (f.estimate !== undefined) assert.equal(f.estimate, true, key);
    if (/^Derived/.test(f.source)) assert.equal(f.estimate, true, `${key}: 계산한 값은 어림값이다`);
    if (f.range !== undefined) { assert.ok(f.estimate && f.range.length === 2 && f.range[0] < f.range[1] && f.value >= f.range[0] && f.value <= f.range[1], `${key}: range`); }
    // 한계 문장: 키가 영어와 한국어에 있어야 한다
    if (f.note !== undefined) assert.ok(/^journey\.note\.[a-z]+$/.test(f.note) && EN[f.note] && KO[f.note], `${key}: note`);
  }
  // 글에 빗대는 상수는 "영어 산문이라면"이라는 한계 문장을 달고 있다 (journey.js 의 books 가 쓰는 것 모두)
  for (const key of ['charsPerToken', 'wordsPerToken', 'wordsPerPage', 'wordsPerNovel', 'readingWordsPerMinute', 'tokensPerNovel', 'tokensPerA4Page', 'bibleTokens', 'wikipediaEnTokens', 'libraryOfCongressTokens']) assert.equal(FACTS[key].note, 'journey.note.prose', key);
  assert.equal(FACTS.metresPerToken.note, 'journey.note.scale');
  assert.equal(FACTS.humansEverBorn.value, 1.17e11, '12자리 추정값을 그대로 쓰지 않는다');
  const v = (key) => FACTS[key].value, stage = (id) => LADDER.find((s) => s.id === id).m;
  const close = (a, b, eps = 1e-6) => assert.ok(Math.abs(a - b) <= eps * Math.abs(b), `${a} ≈ ${b}`);
  assert.equal(v('metresPerToken'), 0.01);
  // 사다리와 같은 숫자
  for (const [key, id] of [['astronomicalUnit', 'sun'], ['lightYear', 'light-year'], ['lightDay', 'light-day'], ['lightMinute', 'light-minute'], ['moonDistance', 'moon'], ['earthCircumference', 'earth-circumference'], ['karmanLine', 'karman'], ['issAltitude', 'iss'], ['lowEarthOrbitCeiling', 'leo'], ['l2Distance', 'l2']]) assert.equal(v(key), stage(id), `${key} = ${id}`);
  assert.equal(v('earthRadius') * 2, stage('earth-diameter'));
  close(2 * Math.PI * v('earthEquatorialRadius'), v('earthCircumference'));
  close(2 * Math.PI * v('sunRadius'), stage('sun-circumference'));
  close(v('lightYear'), v('speedOfLight') * 365.25 * 86400, 1e-12);
  assert.equal(v('lightDay'), v('speedOfLight') * 86400);
  assert.ok(v('heliopauseDistance') < stage('light-day') && v('voyager1Distance') > stage('light-day'), '보이저 1호는 1광일을 막 지났다');
  assert.ok(v('moonPerigee') < v('moonDistance') && v('moonDistance') < v('moonApogee') && v('moonApogee') < v('artemis2MaxDistance'));
  // 계산으로 얻은 글 상수
  assert.equal(v('tokensPerNovel'), v('wordsPerNovel') / v('wordsPerToken'));
  assert.equal(v('pagesPerNovel'), v('wordsPerNovel') / v('wordsPerPage'));
  assert.equal(v('tokensPerA4Page'), Math.round(v('wordsPerA4Page') / v('wordsPerToken')));
  assert.equal(v('lifetimeReadingWords'), v('readingWordsPerMinute') * 60 * 24 * 365.25 * 80);
  close(v('wikipediaEnTokens'), v('wikipediaEnWords') / v('wordsPerToken'), 0.01);
  close(v('sheetMass'), 0.08 * v('a4Width') * v('a4Height'), 1e-3);
  assert.ok(v('wordsPerTokenNewTokenizer') < v('wordsPerToken') && v('charsPerTokenNewTokenizer') < v('charsPerToken'), '새 토크나이저는 토큰이 더 잘다');
});

test('이름: 영어와 한국어에 모든 단계 · 변형 · 고리의 이름이 있고 남는 키가 없다', () => {
  assert.deepEqual(Object.keys(KO).sort(), Object.keys(EN).sort());
  const want = new Set();
  for (const s of LADDER) { want.add(`journey.stage.${s.id}`); for (const cc of Object.keys(s.variants ?? {})) want.add(`journey.stage.${s.id}.${cc}`); }
  for (const s of STORIES) want.add(`journey.ring.${s.id}`);
  for (const key of want) for (const [lang, table] of [['en', EN], ['ko', KO]]) assert.ok(typeof table[key] === 'string' && table[key].trim(), `${lang}: ${key} 가 없다`);
  const named = Object.keys(EN).filter((k) => /^journey\.(stage|ring)\./.test(k));
  assert.deepEqual(named.filter((k) => !want.has(k)), [], '사다리나 고리에 없는 이름');
  for (const key of ['kind.individual', 'kind.company', 'kind.industry', 'basis.reported', 'basis.derived', 'basis.estimate', 'basis.forecast', 'measure.size', 'measure.distance', 'measure.height', 'note.scale', 'note.prose', 'note.cache', 'note.rings']) assert.ok(EN[`journey.${key}`] && KO[`journey.${key}`], key);
  for (const s of STORIES) assert.ok(EN[`journey.kind.${s.kind}`] && EN[`journey.basis.${s.basis}`]);
});

test('이름: 혼자 서는 명사구이고 화면에 놓일 만큼 짧다', () => {
  const isPair = (key) => key.split('.').length === 4;
  for (const [lang, table, max, maxPair] of [['en', EN, 48, 56], ['ko', KO, 30, 30]]) {
    for (const [key, text] of Object.entries(table)) {
      if (!/^journey\.(stage|ring)\./.test(key)) continue;
      // 이름은 "다음 목적지: {stage}" 처럼 쌍점 뒤나 제 줄에 들어간다 (SPEC A.11)
      assert.ok(!/[:{}\n]/.test(text) && !/[.!?。]$/.test(text) && text === text.trim(), `${lang} ${key}: ${text}`);
      const limit = isPair(key) ? maxPair : max;
      assert.ok([...text].length <= limit, `${lang} ${key}: ${[...text].length}자 (한도 ${limit}자)`);
    }
    assert.equal(new Set(Object.values(table)).size, Object.values(table).length, `${lang}: 같은 이름이 둘`);
  }
  // 크기인지 거리인지 높이인지 이름이 말한다 (도시 쌍은 "A에서 B까지 직선거리": 찻길 · 철길은 더 길다)
  const SAYS = {
    en: { size: /^(Across|Once around|As wide as|Straight through|The length of) /, distance: /^(As far as|To the|From your) /, height: /^As (high|tall) as /, pair: /^\S.* to \S.* in a straight line$/ },
    ko: { size: /(끝에서 끝까지|한 바퀴|지름|반대편까지)$/, distance: /(까지|거리)$/, height: /높이$/, pair: /에서 .+까지 직선거리$/ },
  };
  for (const s of LADDER) {
    for (const [lang, table] of [['en', EN], ['ko', KO]]) {
      assert.match(table[`journey.stage.${s.id}`], SAYS[lang][s.measure], `${lang} ${s.id}: ${s.measure}`);
      for (const cc of Object.keys(s.variants ?? {})) assert.match(table[`journey.stage.${s.id}.${cc}`], SAYS[lang].pair, `${lang} ${s.id}.${cc}`);
    }
  }
  // 발표된 수가 아닌 고리는 이름에서 밝힌다
  for (const s of STORIES) {
    if (!s.estimate) continue;
    assert.match(EN[`journey.ring.${s.id}`], /\((estimate|derived|forecast|from a forecast)\)$/, s.id);
    assert.match(KO[`journey.ring.${s.id}`], /\((추정|전망|.*환산)\)$/, s.id);
  }
});

test('여정: journey.js 가 읽는 모양 그대로이고 이름 키가 모두 풀린다', () => {
  const model = buildModel(load('huge'));
  for (const cc of ['ZZ', ...LOCALE_COUNTRIES]) {
    const j = makeJourney(model, { locale: 'en-001', country: cc });
    assert.equal(j.stages.length, LADDER.length); assert.equal(j.rings.length, STORIES.length);
    for (const s of j.stages) {
      assert.deepEqual(Object.keys(s).sort(), ['date', 'digits', 'estimate', 'group', 'id', 'labelKey', 'log', 'm', 'measure', 'reached', 'source', 'tokens', 'url', 'variant']);
      assert.ok(EN[s.labelKey] && KO[s.labelKey], `${cc}: ${s.labelKey}`);
      assert.ok(typeof s.source === 'string' && s.source.length > 20);
    }
    assert.equal(j.stages.filter((s) => s.variant).length, cc === 'ZZ' ? 0 : 1, `${cc}: 도시 쌍은 하나만 보인다`);
    for (const r of j.rings) {
      assert.deepEqual(Object.keys(r).sort(), ['asOf', 'basis', 'estimate', 'exceeded', 'id', 'kind', 'labelKey', 'log', 'm', 'period', 'source', 'tokens', 'url']);
      assert.ok(EN[r.labelKey] && KO[r.labelKey], r.labelKey);
    }
    for (let i = 1; i < j.rings.length; i++) assert.ok(j.rings[i].tokens > j.rings[i - 1].tokens);
    for (const value of Object.values(j.books)) assert.ok(Number.isFinite(value) && value > 0);
  }
});

test('fixture 넷이 닿는 단계와 지난 고리', () => {
  const where = (name, country = 'KR') => {
    const j = makeJourney(buildModel(load(name)), { locale: 'ko-KR', country });
    return { past: j.current?.id ?? null, next: j.next?.id ?? null, rings: j.rings.filter((r) => r.exceeded).map((r) => r.id) };
  };
  assert.deepEqual(where('tiny'), { past: 'street', next: 'neighbourhood', rings: [] });               // 42,050 토큰 = 420.5 m
  assert.deepEqual(where('small'), { past: 'city', next: 'metro', rings: [] });                        // 약 212만 토큰 = 21.2 km
  assert.deepEqual(where('medium'), { past: 'earth-diameter', next: 'earth-circumference', rings: ['compiler-project'] }); // 약 27.7억 토큰 = 2.77만 km
  const huge = where('huge');                                                                          // 약 10.3조 토큰 = 1.03억 km
  assert.deepEqual([huge.past, huge.next], ['mars', 'sun']);
  assert.deepEqual(huge.rings, STORIES.slice(0, 8).map((s) => s.id));
  assert.equal(huge.rings.at(-1), 'leaderboard-all-time');
  // 네 fixture 는 도시 쌍 구간 밖에 있어서 나라가 달라도 같은 단계에 있다
  for (const name of ['tiny', 'small', 'medium', 'huge']) for (const cc of ['ZZ', 'US', 'RU', 'TW']) assert.deepEqual(where(name, cc), where(name), `${name} ${cc}`);
});

test('SOURCES.md: 모든 단계 · 변형 · 고리 · 상수가 표에 있다', () => {
  const missing = [];
  for (const s of LADDER) {
    if (!SOURCES.includes(`| \`${s.id}\` |`)) missing.push(s.id);
    for (const [cc, v] of Object.entries(s.variants ?? {})) if (!SOURCES.includes(`| \`${s.id}.${cc}\` |`) || !SOURCES.includes(`${v.from} to ${v.to}`)) missing.push(`${s.id}.${cc}`);
    if (s.url && !SOURCES.includes(s.url)) missing.push(`${s.id} url`);
  }
  for (const s of STORIES) if (!SOURCES.includes(`| \`${s.id}\` |`) || !SOURCES.includes(s.url) || !SOURCES.includes(s.asOf)) missing.push(s.id);
  for (const [key, f] of Object.entries(FACTS)) if (!SOURCES.includes(`| \`${key}\` |`) || (f.url && !SOURCES.includes(f.url))) missing.push(key);
  assert.deepEqual(missing, []);
  // 어림값 목록: 표시된 것이 모두 "Estimates" 절에 있다
  const list = SOURCES.slice(SOURCES.indexOf('## What is an estimate'));
  const flagged = [...LADDER.filter((s) => s.estimate).map((s) => s.id), ...STORIES.filter((s) => s.estimate).map((s) => s.id), ...Object.entries(FACTS).filter(([, f]) => f.estimate).map(([k]) => k)];
  assert.deepEqual(flagged.filter((id) => !list.includes(`\`${id}\``)), []);
});

test('SOURCES.md: 자료에서 다시 만들어도 같다 (낡지 않았다)', async (t) => {
  // 만드는 스크립트는 담당자의 보조 파일이다. 합치는 과정에서 빠졌으면 이 확인만 건너뛴다(위의 빠짐 확인은 그대로 돈다).
  const helper = await import('./worlddata.sources.mjs').catch((error) => (error.code === 'ERR_MODULE_NOT_FOUND' ? null : Promise.reject(error)));
  if (!helper) { t.skip('tools/worlddata.sources.mjs 가 없다'); return; }
  assert.equal(SOURCES, helper.render(), 'node tools/worlddata.sources.mjs 를 다시 돌린다');
});
