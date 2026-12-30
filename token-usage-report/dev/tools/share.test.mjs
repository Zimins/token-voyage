// 요약 카드와 공유 서랍의 단위 테스트 (브라우저 없이). 카드의 내용(share.card.js), 글자 맞추기와 배치(share.draw.js, 가짜 2D 컨텍스트),
// 그리고 share.js 의 renderShareCard · shareCard · shareSupport 를 본다. 실제 픽셀은 tools/shot.mjs 로 눈으로 확인한다.
import test, { before } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { generateI18n } from './i18n-gen.mjs';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const load = (name) => JSON.parse(readFileSync(join(root, 'fixtures', `${name}.json`), 'utf8'));
const FIXTURES = ['tiny', 'small', 'medium', 'huge'];
const SIZES = [['4:5', 1080, 1350], ['9:16', 1080, 1920]];
const LANGS = [['en', 'en-US'], ['ko', 'ko-KR'], ['ar', 'ar-EG']];
const FLOOR = 0.72; // 배율의 바닥: 이보다 줄여야 들어가는 카드는 읽기 어렵다

let createApp, parseParams, cardModule, draw, share, createRankClient;
before(async () => {
  generateI18n(root);
  ({ createApp, parseParams } = await import('../src/app.js'));
  cardModule = await import('../src/ui/share.card.js');
  draw = await import('../src/ui/share.draw.js');
  share = await import('../src/ui/share.js');
  ({ createRankClient } = await import('../src/rank/client.js'));
});

function makeApp(fixture, { lang = 'en', locale = 'en-US', hash = '', payload = null, zone = 'Asia/Seoul' } = {}) {
  return createApp({ payload: payload ?? load(fixture), params: parseParams(`#lang=${lang}${hash}`), env: { languages: [locale], timeZone: zone } });
}
// 번역문을 길게 늘인 app (독일어 · 러시아어는 영어보다 30% 쯤 길다). 숫자 칸은 그대로 둔다.
function padded(app, factor = 1.35) {
  const t = app.t;
  const long = (key, vars) => {
    const text = t(key, vars);
    if (!key.startsWith('share.') && !key.startsWith('journey.')) return text;
    return `${text} ${'länger und noch länger '.repeat(12).slice(0, Math.max(1, Math.ceil(text.length * (factor - 1)) - 1)).trimEnd()}`;
  };
  long.has = (key) => t.has(key);
  return Object.assign(Object.create(Object.getPrototypeOf(app)), app, { t: long });
}

// 가짜 2D 컨텍스트: 글자 폭은 글자 수와 크기로 어림하고, 그리는 호출은 적어 둔다.
function fakeContext(w, h) {
  const state = { font: '400 10px sans-serif', fillStyle: '#000', strokeStyle: '#000', lineWidth: 1, globalAlpha: 1, shadowBlur: 0, shadowColor: 'transparent', shadowOffsetX: 0, shadowOffsetY: 0,
    textAlign: 'start', textBaseline: 'alphabetic', direction: 'ltr', lineCap: 'butt', lineJoin: 'miter', globalCompositeOperation: 'source-over', filter: 'none', letterSpacing: '0px', lineDashOffset: 0 };
  const texts = [], calls = [];
  const px = (font) => Number(/(\d+(?:\.\d+)?)px/.exec(font)?.[1] ?? 10);
  const heavy = (font) => Number(/^\s*(\d{3})\b/.exec(font)?.[1] ?? 400) >= 700;
  const widthOf = (text, font = state.font) => {
    let units = 0;
    for (const ch of String(text)) units += /[\u1100-\u11ff\u2e80-\u9fff\uac00-\ud7af\uff00-\uffef]/u.test(ch) ? 1 : /[\s.,:;'|!·ilI1()]/u.test(ch) ? 0.3 : /\p{M}/u.test(ch) ? 0 : 0.58;
    return units * px(font) * (heavy(font) ? 1.06 : 1);
  };
  const gradient = () => ({ addColorStop() {} });
  const own = {
    canvas: { width: w, height: h },
    measureText: (text) => ({ width: widthOf(text), actualBoundingBoxAscent: px(state.font) * 0.73, actualBoundingBoxDescent: px(state.font) * 0.14 }),
    createLinearGradient: gradient, createRadialGradient: gradient, createPattern: () => null, getLineDash: () => [],
    fillText(text, x, y) {
      const width = widthOf(text);
      const left = state.textAlign === 'center' ? x - width / 2 : state.textAlign === 'right' ? x - width : x;
      texts.push({ text: String(text), x, y, left, right: left + width, align: state.textAlign, dir: state.direction, size: px(state.font), fill: typeof state.fillStyle === 'string' ? state.fillStyle : 'gradient' });
    },
  };
  const ctx = new Proxy(own, {
    get(target, key) { if (key in target) return target[key]; if (key in state) return state[key]; return (...args) => { calls.push([String(key), ...args.map((a) => (typeof a === 'number' ? Math.round(a * 100) / 100 : typeof a === 'string' ? a : null))]); }; },
    set(target, key, value) { state[key] = value; return true; },
  });
  return { ctx, texts, calls, widthOf };
}
function paint(app, size) {
  const card = cardModule.buildCardModel(app, { size });
  const fake = fakeContext(card.w, card.h);
  const report = draw.paintCard(fake.ctx, card);
  return { card, report, ...fake };
}
// 카드에 글자로 나오는 것들 (id · 색 · 스탬프 객체는 빼고)
function shown(card) {
  const lists = [card.models, card.tools].flatMap((g) => [g.title, g.count, ...g.rows.flatMap((r) => [r.rank, r.name, r.share])]);
  return [card.kicker, card.period, card.total, card.totalCaption, card.reachLabel, card.distance, card.sentence, card.next, card.ladder.youText, card.ladder.scaleText, ...card.ladder.waypoints.map((x) => x.text), ...lists,
    ...card.tiles.flatMap((x) => [x.label, x.value, x.caption]), ...(card.rank ? [card.rank.top, card.rank.label, card.rank.range, card.rank.basis] : []),
    card.stamps.title, card.stamps.count, ...card.stamps.items.flatMap((x) => [x.label, x.note]), card.product, card.tagline].filter(Boolean);
}
// 객체 안의 모든 문자열 (스탬프 그림에 넘기는 객체까지)
function strings(value, out = []) {
  if (typeof value === 'string') out.push(value);
  else if (Array.isArray(value)) for (const v of value) strings(v, out);
  else if (value && typeof value === 'object') for (const v of Object.values(value)) strings(v, out);
  return out;
}

test('카드 내용: 네 픽스처 · 두 크기 · en/ko/ar 에서 빠짐없이 채워진다', () => {
  for (const fixture of FIXTURES) for (const [lang, locale] of LANGS) {
    const app = makeApp(fixture, { lang, locale });
    for (const [size, w, h] of SIZES) {
      const card = cardModule.buildCardModel(app, { size });
      const where = `${fixture} ${lang} ${size}`;
      assert.deepEqual([card.size, card.w, card.h, card.tall], [size, w, h, size === '9:16'], where);
      assert.equal(card.dir, lang === 'ar' ? 'rtl' : 'ltr', where);
      assert.equal(card.total, app.fmt.full(app.model.totals.total), `${where}: 합계는 줄이지 않은 숫자`);
      assert.equal(card.empty, false, where);
      assert.ok(card.distance && card.sentence && card.period && card.kicker && card.product && card.tagline, `${where}: 빈 글자`);
      assert.ok(card.ladder.you > card.ladder.min && card.ladder.you < card.ladder.max, `${where}: 내 자리가 사다리 안에 있다`);
      assert.ok(card.ladder.ticks.length > 20 && card.ladder.waypoints.length >= 6, where);
      assert.ok(card.ladder.ticks.some((x) => x.reached) && card.ladder.ticks.some((x) => !x.reached), where);
      // 순위 목록: 두 쪽의 줄 수가 같거나, 적은 쪽이 가진 것을 다 보여 준다
      const limit = card.tall ? 5 : 3;
      for (const group of [card.models, card.tools]) {
        assert.ok(group.rows.length >= 1 && group.rows.length <= limit, where);
        for (let i = 1; i < group.rows.length; i++) assert.ok(group.rows[i - 1].value >= group.rows[i].value, `${where}: 큰 것부터`);
        for (const row of group.rows) assert.ok(row.name && row.share && row.value > 0 && row.value <= 1, where);
      }
      assert.deepEqual(card.tiles.map((x) => x.id), fixture === 'tiny' ? [] : ['bestDay', 'streak', 'activeDays'], where); // tiny 는 쓴 날이 하루뿐이라 기록이 없다
      for (const tile of card.tiles) assert.ok(tile.label && tile.value && tile.caption, `${where}: ${tile.id}`);
      assert.equal(card.rank, null, `${where}: 동의 전에는 순위가 없다`);
      assert.ok(card.stamps.items.length >= 2 && card.stamps.items.length <= 5, where); // 얻은 것 넷과 다음 하나: 더 넣으면 이름과 날짜가 읽을 수 없이 작아진다
      assert.equal(card.stamps.items.filter((x) => !x.reached).length, 1, `${where}: 다음 스탬프는 하나`);
      // 채워지지 않은 {칸} 이나 키 이름이 그대로 나오면 안 된다
      for (const text of [...shown(card), card.alt]) {
        assert.doesNotMatch(text, /\{[a-zA-Z]+\}/, `${where}: 채워지지 않은 칸 "${text}"`);
        assert.doesNotMatch(text, /\b(share|journey|format|shell)\.[a-z]+[.a-zA-Z-]*\b/, `${where}: 키 이름이 그대로 "${text}"`);
      }
      assert.equal(card.alt, cardModule.cardText(card));
      assert.ok(card.alt.includes(card.total) && card.alt.includes(card.distance) && card.alt.includes(card.sentence), `${where}: 그림 설명`);
    }
  }
});

test('카드 내용: 픽스처마다 맞는 단계의 말로 거리를 풀어 쓴다', () => {
  const en = (fixture, hash = '') => cardModule.buildCardModel(makeApp(fixture, { hash }), { size: '4:5' });
  const tiny = en('tiny'), medium = en('medium'), huge = en('huge');
  assert.equal(tiny.total, '42,050'); assert.equal(tiny.totalCaption, 'tokens');
  assert.match(tiny.sentence, /^Far enough to run the length of a street \d(\.\d)? times$/);
  assert.match(medium.sentence, /Earth/); assert.match(medium.totalCaption, /^tokens \(2\.8 billion\)$/);
  assert.match(huge.sentence, /Mars/);
  assert.equal(tiny.period, '2026'); assert.equal(medium.period, '2026'); assert.equal(huge.period, 'January 2024 – December 2026');
  // 기간을 고르면 그 해만
  const year = en('huge', '&period=2024');
  assert.equal(year.period, '2024'); assert.notEqual(year.total, huge.total);
  // 한국어: 숫자와 단위가 로케일을 따른다
  const ko = cardModule.buildCardModel(makeApp('medium', { lang: 'ko', locale: 'ko-KR' }), { size: '4:5' });
  assert.equal(ko.period, '2026년'); assert.match(ko.totalCaption, /억/); assert.match(ko.distance, /km$/); assert.match(ko.sentence, /지구/);
  // 마일을 쓰는 지역
  assert.match(medium.distance, /mi$/);
  assert.match(cardModule.buildCardModel(makeApp('medium', { locale: 'en-AU' }), { size: '4:5' }).distance, /km$/);
  // 한 해 안의 자료는 날짜를 짧게, 여러 해면 연도를 넣는다
  assert.match(medium.tiles[1].caption, /^Aug \d+ – Aug \d+$/); assert.match(huge.tiles[1].caption, /^from \w+ \d+, 20\d\d$/);
  assert.match(medium.stamps.items[0].note, /^by [A-Z][a-z]{2} \d+$/); assert.match(huge.stamps.items[0].note, /^by [A-Z][a-z]+ 20\d\d$/); // 기록의 앞부분이 없다: 닿은 날은 '늦어도 그날'
  assert.match(tiny.stamps.items[0].note, /^[A-Z][a-z]{2} \d+$/);
});

test('카드 내용: 지워졌거나 세지 못한 기록이 있으면 합계는 "적어도"다 (그림에도, 그림 설명에도)', () => {
  const payload = load('tiny'), failed = { ...payload, sources: [...payload.sources, { id: 'aside', status: 'error', reason: 'timeout', ms: 9 }] };
  for (const [lang, locale, word] of [['en', 'en-US', 'At least'], ['ko', 'ko-KR', '적어도']]) for (const [size] of SIZES) {
    const whole = paint(makeApp('tiny', { lang, locale }), size), part = paint(makeApp('tiny', { lang, locale, payload: failed }), size), where = `${lang} ${size}`;
    assert.equal(whole.card.atLeast, '', where); assert.ok(!whole.card.alt.includes(word) && !whole.texts.some((x) => x.text.includes(word)), where);
    assert.equal(part.card.atLeast, word, where); assert.ok(part.card.alt.includes(`${word} ${part.card.total}`), `${where}: ${part.card.alt}`);
    const least = part.texts.find((x) => x.text === word), total = part.texts.find((x) => x.text === part.card.total);
    assert.ok(least && total && least.y < total.y && least.size >= 18, `${where}: 숫자 바로 위`);
    assert.deepEqual(part.report.clipped, whole.report.clipped, where);
  }
  assert.ok(cardModule.buildCardModel(makeApp('huge'), { size: '4:5' }).atLeast, 'huge 픽스처는 기록의 앞부분이 없다');
});

test('읽을 수 있는 글자: 카드의 작은 글자도 15px 이상이고, 바탕과의 대비가 4.5:1 이상이다', () => {
  const channel = (v) => { const x = v / 255; return x <= 0.03928 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4; };
  const lum = (hex) => { const n = parseInt(hex.slice(1), 16); return 0.2126 * channel(n >> 16) + 0.7152 * channel((n >> 8) & 255) + 0.0722 * channel(n & 255); };
  const back = lum('#122f41'); // 카드에서 글자가 놓이는 가장 밝은 바탕 (도달 거리 칸의 왼쪽 위)
  for (const fixture of FIXTURES) for (const [lang, locale] of [['en', 'en-US'], ['ko', 'ko-KR']]) for (const [size] of SIZES) {
    for (const { text, size: px, fill } of paint(makeApp(fixture, { lang, locale }), size).texts) {
      if (!text.trim()) continue;
      assert.ok(px >= 15, `${fixture} ${lang} ${size}: "${text}" ${px.toFixed(1)}px`);
      if (typeof fill !== 'string' || !/^#[0-9a-f]{6}$/i.test(fill)) continue; // 그러데이션(큰 숫자)은 모두 밝은 색이다
      const front = lum(fill), ratio = (Math.max(front, back) + 0.05) / (Math.min(front, back) + 0.05);
      const chip = lum(fill) < 0.1; // 밝은 칩 위의 어두운 글자
      assert.ok(chip || ratio >= 4.5, `${fixture} ${lang} ${size}: "${text}" ${fill} 대비 ${ratio.toFixed(2)}`);
    }
  }
});

test('줄바꿈: 줄바꿈 없는 빈칸은 앞뒤를 붙들어 둔다', () => {
  assert.deepEqual(draw.breakPieces('about\u00a012 days of text'), ['about\u00a012 ', 'days ', 'of ', 'text']);
  assert.deepEqual(draw.breakPieces('한\u00a0줄로 인쇄', 'ko'), ['한\u00a0줄로 ', '인쇄']);
});

test('카드 내용: 딱 한 번 닿았을 때와 여러 번일 때의 문장(복수형)', () => {
  const app = makeApp('medium');
  const moon = app.journey.stage('moon');
  const at = (m) => {
    const stages = app.journey.stages.map((s) => ({ ...s, reached: s.m <= m }));
    const stub = Object.assign(Object.create(null), app, { journey: { ...app.journey, neutral: null, stages, reach: { tokens: m * 100, m, log: Math.log10(m) }, next: stages.find((s) => !s.reached) ?? null, stage: (id) => stages.find((s) => s.id === id) } });
    return cardModule.buildCardModel(stub, { size: '4:5' });
  };
  assert.equal(at(moon.m).sentence, 'Far enough to reach the Moon');
  assert.equal(at(moon.m * 2.04).sentence, 'Far enough to reach the Moon 2 times');
  assert.equal(at(moon.m * 2.26).sentence, 'Far enough to reach the Moon 2.3 times');
  // 사다리의 끝을 지나면 다음 목적지 대신 맺음말
  const end = at(app.journey.stages.at(-1).m * 3);
  assert.equal(end.next, 'Every stop on the map is behind you.'); assert.equal(end.ladder.ticks.every((x) => x.reached), true);
});

test('카드 내용: share.far.* 와 사다리 그림의 지점은 실제 단계 id 를 가리킨다', () => {
  const app = makeApp('huge');
  const ids = new Set(app.journey.stages.map((s) => s.id));
  const keys = Object.keys(JSON.parse(readFileSync(join(root, 'src/i18n/en/share.json'), 'utf8')));
  const far = keys.filter((k) => k.startsWith('share.far.')).map((k) => k.slice('share.far.'.length));
  assert.ok(far.length >= 20);
  for (const id of far) assert.ok(ids.has(id), `share.far.${id}: 사다리에 없는 단계`);
  const card = cardModule.buildCardModel(app, { size: '4:5' });
  assert.deepEqual(card.ladder.waypoints.map((x) => x.text), ['Desk', 'City', 'Earth', 'Moon', 'Sun', 'Nearest star', 'Galaxy', 'Universe']);
  for (let i = 1; i < card.ladder.waypoints.length; i++) assert.ok(card.ladder.waypoints[i].log > card.ladder.waypoints[i - 1].log);
});

test('사생활: 이름 · 도시 · 시간대 · 나라별 단계 이름은 카드의 글자에도 그림에도 없다', () => {
  for (const [zone, locale, lang] of [['Asia/Seoul', 'ko-KR', 'ko'], ['Asia/Seoul', 'en-US', 'en'], ['Asia/Tokyo', 'ja-JP', 'en'], ['Europe/Berlin', 'de-DE', 'en'], ['America/New_York', 'en-US', 'en']]) {
    for (const fixture of ['small', 'medium', 'huge']) {
      const app = makeApp(fixture, { lang, locale, zone });
      const region = app.journey.stages.find((s) => s.variant);
      const banned = new Set([app.home?.city, app.home?.zone, ...(app.home?.zone ?? '').split('/'), app.home?.countryCode && app.home.countryCode.length > 2 ? app.home.countryCode : null]);
      if (region) { banned.add(app.t(region.labelKey)); for (const v of Object.values(region.variant)) if (typeof v === 'string' && v.length > 2) banned.add(v); }
      for (const [size] of SIZES) {
        const { card, texts } = paint(app, size);
        const seen = [...strings(card), ...texts.map((x) => x.text)].join('\n');
        for (const word of banned) if (word) assert.ok(!seen.includes(word), `${zone} ${fixture} ${size}: "${word}" 가 카드에 있다`);
        // 나라별 변형 단계는 눈금으로도 찍지 않고, 스탬프 그림에도 중립 단계로 넘긴다
        if (region) {
          assert.ok(card.ladder.ticks.every((x) => x.log !== region.log), `${zone} ${fixture}: 나라별 단계의 눈금`);
          for (const item of card.stamps.items) assert.ok(!item.stamp.stage?.variant, '스탬프에 나라별 변형이 넘어갔다');
        }
      }
    }
  }
  // 집 정보는 읽지도 않는다: home 을 읽으면 터지는 app 으로도 같은 카드가 나온다
  const app = makeApp('medium');
  const guarded = new Proxy(app, { get(target, key) { if (key === 'home' || key === 'params') throw new Error(`card read app.${String(key)}`); return target[key]; } });
  assert.deepEqual(cardModule.buildCardModel(guarded, { size: '4:5' }), cardModule.buildCardModel(app, { size: '4:5' }));
});

test('순위: app.rank.stats 가 있을 때만, 언제나 구간과 근거와 함께', () => {
  const app = makeApp('medium');
  app.rank = createRankClient(app);
  assert.equal(app.rank.stats, null);
  assert.equal(cardModule.buildCardModel(app, { size: '4:5' }).rank, null);
  const without = paint(app, '4:5');
  assert.ok(!without.texts.some((x) => /Top \d|Likely range/.test(x.text)), '동의 전인데 순위가 그려졌다');

  const stats = { top: 0.034, lo: 0.06, hi: 0.02, basis: 'empirical', participants: 4211, models: [], agents: [], asOf: null };
  app.rank.stats = stats;
  const rank = cardModule.buildCardModel(app, { size: '4:5' }).rank;
  assert.deepEqual(rank, { top: 'Top 3.4%', label: '30-day usage, among people who share their AI agent usage', range: 'Likely range: 2% – 6%', basis: 'From the data people have shared', gold: true });
  const withRank = paint(app, '9:16');
  assert.ok(withRank.texts.some((x) => x.text === 'Top 3.4%') && withRank.texts.some((x) => x.text.includes('Likely range: 2% – 6%')), '순위와 구간이 함께 그려진다');
  assert.ok(withRank.card.alt.includes('Top 3.4%') && withRank.card.alt.includes('Likely range'));
  // 금색은 실제 자료가 섞였을 때만
  app.rank.stats = { ...stats, basis: 'prior' };
  assert.equal(cardModule.buildCardModel(app, { size: '4:5' }).rank.gold, false);
  app.rank.stats = { ...stats, basis: 'blend' };
  assert.equal(cardModule.buildCardModel(app, { size: '4:5' }).rank.gold, true);
  // 여권의 순위 배지와 같은 규칙: 띠까지 모두 상위 10% 안일 때만 금색이다
  for (const wide of [{ top: 0.62, lo: 0.4, hi: 0.8, basis: 'blend' }, { top: 0.08, lo: 0.04, hi: 0.2, basis: 'empirical' }]) {
    app.rank.stats = { ...stats, ...wide };
    assert.equal(cardModule.buildCardModel(app, { size: '4:5' }).rank.gold, false, JSON.stringify(wide));
  }
  // 표시는 1% 에서 멈춘다(rank/view.js, 서버의 규칙): 0% 도, 어림값이 뒷받침하지 못하는 0.01% 도 적지 않는다
  app.rank.stats = { ...stats, top: 0.0001, lo: 0, hi: 0.0006 };
  const edge = cardModule.buildCardModel(app, { size: '4:5' }).rank;
  assert.deepEqual([edge.top, edge.range], ['Top 1%', 'The scale stops at the top 1%, so there is no range to show.']);
  // 계약 테스트가 넣는 모양(top: 12 …)과 모르는 근거, 망가진 값에도 터지지 않는다
  app.rank.stats = { top: 12, lo: 8, hi: 20, basis: 'blend', participants: 321, models: [{ model: 'm', share: 1 }], agents: [{ agent: 'a', share: 1 }], asOf: '2026-12-01' };
  assert.equal(typeof cardModule.buildCardModel(app, { size: '4:5' }).rank.top, 'string');
  assert.doesNotThrow(() => paint(app, '4:5'));
  app.rank.stats = { ...stats, basis: 'someday' };
  assert.equal(cardModule.buildCardModel(app, { size: '4:5' }).rank.basis, '');
  assert.doesNotThrow(() => paint(app, '4:5'));
  for (const broken of [{ top: NaN, lo: 0.1, hi: 0.2 }, { top: 0.1 }, { top: -1, lo: 0, hi: 1 }, { top: '0.1', lo: 0, hi: 1 }, {}]) {
    app.rank.stats = broken;
    assert.equal(cardModule.buildCardModel(app, { size: '4:5' }).rank, null, JSON.stringify(broken));
  }
});

test('빈 데이터: 숫자 0 과 안내문만 있는 카드가 그려진다', () => {
  for (const [lang, locale] of LANGS) for (const [size] of SIZES) {
    const app = makeApp('tiny', { lang, locale, payload: { ...load('tiny'), days: {} } });
    const { card, report, texts } = paint(app, size);
    assert.equal(card.empty, true); assert.equal(card.total, app.fmt.full(0)); assert.equal(card.distance, ''); assert.equal(card.next, '');
    assert.equal(card.sentence, app.t('share.card.empty')); assert.deepEqual(card.tiles, []);
    assert.deepEqual([card.models.rows.length, card.tools.rows.length], [0, 0]);
    assert.equal(card.ladder.you, null);
    assert.deepEqual([report.clipped, report.overflow], [[], 0]);
    assert.ok(texts.some((x) => x.text.length > 3 && card.sentence.startsWith(x.text)), '안내문이 그려진다');
  }
});

test('글자 도우미: 줄 나누기 · 말줄임 · 방향', () => {
  const { ctx } = fakeContext(100, 100);
  ctx.font = '500 10px sans-serif';
  const { wrapLines, ellipsize, textDirection, breakPieces, graphemes, createType } = draw;
  const width = (text) => ctx.measureText(text).width;
  // 낱말 사이에서 나누고, 줄 끝의 공백은 버린다
  const en = wrapLines(ctx, 'Far enough to circle the Earth 1.2 times', 90, 'en');
  assert.ok(en.length >= 2); assert.equal(en.join(' '), 'Far enough to circle the Earth 1.2 times');
  for (const row of en) { assert.ok(width(row) <= 90, row); assert.equal(row, row.trim()); }
  // 띄어쓰기가 없는 글(일본어 · 중국어)도 낱말 경계에서 나뉘고, 줄 머리에 문장 부호가 오지 않는다
  const ja = wrapLines(ctx, '地球を一周するのに十分な長さです。それは、とても長い距離です。', 80, 'ja');
  assert.ok(ja.length >= 3); assert.equal(ja.join(''), '地球を一周するのに十分な長さです。それは、とても長い距離です。');
  for (const row of ja) { assert.ok(width(row) <= 80, row); assert.doesNotMatch(row, /^[。、）」]/u, row); }
  const ko = wrapLines(ctx, '지구를 1.2바퀴 도는 거리 (약 48,000km)', 70, 'ko');
  for (const row of ko) assert.doesNotMatch(row, /^[)]|[(]$/u, row);
  // 닫는 부호는 앞 낱말에, 여는 괄호는 뒤 낱말에 붙는다
  assert.deepEqual(breakPieces('Next stop: Moon (2M more)', 'en'), ['Next ', 'stop: ', 'Moon ', '(2M ', 'more)']);
  // 줄보다 긴 낱말은 글자 단위로 자르되, 합쳐진 글자(자모 결합 · 이모지)를 쪼개지 않는다
  const long = wrapLines(ctx, 'Donaudampfschifffahrtsgesellschaft', 60, 'de');
  assert.ok(long.length > 1); assert.equal(long.join(''), 'Donaudampfschifffahrtsgesellschaft');
  assert.deepEqual(graphemes('가👨‍👩‍👧e\u0301', 'ko'), ['가', '👨‍👩‍👧', 'e\u0301']);
  const cut = ellipsize(ctx, 'claude-opus-5-5-with-a-very-long-suffix', 80, 'en');
  assert.ok(cut.endsWith('…') && width(cut) <= 80 && cut.length > 4, cut);
  assert.equal(ellipsize(ctx, '👨‍👩‍👧👨‍👩‍👧👨‍👩‍👧👨‍👩‍👧👨‍👩‍👧', 14, 'en').replace('…', '').length % '👨‍👩‍👧'.length, 0);
  assert.equal(ellipsize(ctx, 'abc', 0, 'en'), '…');
  // 방향: 처음 나오는 글자로 정하고, 글자가 없으면 카드의 방향
  assert.equal(textDirection('Tokens used'), 'ltr'); assert.equal(textDirection('الرموز 123'), 'rtl'); assert.equal(textDirection('27,700 كم', 'ltr'), 'rtl');
  assert.equal(textDirection('שלום'), 'rtl'); assert.equal(textDirection('2,768,270,190', 'rtl'), 'rtl'); assert.equal(textDirection('62%', 'ltr'), 'ltr');

  // 한 줄: 먼저 줄이고, 바닥에서도 넘치면 말줄임하고 그 이름을 남긴다
  const report = { clipped: [] };
  const type = createType(ctx, { locale: 'en', report });
  const fits = type.line('Top models', { size: 20, max: 400, id: 'a' });
  assert.equal(fits.size, 20); assert.equal(fits.text, 'Top models');
  const shrunk = type.line('Top models and then some more', { size: 20, max: 200, id: 'b' });
  assert.ok(shrunk.size < 20 && shrunk.size >= 12.4 && shrunk.width <= 200.5 && shrunk.text === 'Top models and then some more');
  const clipped = type.line('Top models and then some more words that will never fit', { size: 20, max: 120, id: 'c' });
  assert.ok(clipped.text.endsWith('…') && clipped.width <= 120.5);
  assert.deepEqual(report.clipped, ['c']);
  // 여러 줄: 줄 수를 지키려고 줄이고, 낱말을 쪼개기 전에 줄이고, 줄 길이를 고르게 맞춘다
  const two = type.block('Far enough to reach the orbit of Neptune 12 times', { size: 20, max: 300, lines: 2, id: 'd' });
  assert.equal(two.rows.length, 2); assert.ok(Math.abs(width(two.rows[0]) - width(two.rows[1])) < 300 * 0.45, two.rows.join(' / '));
  const word = type.block('Geostationary orbit', { size: 18, max: 120, lines: 2, min: 12, id: 'e' });
  assert.deepEqual(word.rows, ['Geostationary', 'orbit']); assert.ok(word.size < 18);
  const over = type.block('one two three four five six seven eight nine ten eleven twelve thirteen fourteen', { size: 20, max: 120, lines: 2, id: 'f' });
  assert.equal(over.rows.length, 2); assert.ok(over.rows[1].endsWith('…'));
  assert.deepEqual(report.clipped, ['c', 'f']);
});

test('그리기: 모든 픽스처 · 크기 · 언어에서 넘치지도 잘리지도 않고, 글자는 카드 안에 있다', () => {
  for (const fixture of FIXTURES) for (const [lang, locale] of LANGS) for (const [size, w, h] of SIZES) {
    const app = makeApp(fixture, { lang, locale });
    const { report, texts, card } = paint(app, size);
    const where = `${fixture} ${lang} ${size}`;
    assert.deepEqual(report.clipped, [], `${where}: 잘린 글자`);
    assert.equal(report.overflow, 0, `${where}: 세로로 넘침`);
    assert.ok(report.scale >= FLOOR && report.scale <= 1.3, `${where}: 배율 ${report.scale}`);
    assert.ok(texts.length > 30, where);
    for (const x of texts) {
      assert.ok(x.left >= 40 && x.right <= w - 40, `${where}: "${x.text}" 가 옆으로 나간다 (${Math.round(x.left)}–${Math.round(x.right)})`);
      assert.ok(x.y >= (size === '9:16' ? 200 : 54) && x.y <= h - (size === '9:16' ? 184 : 40), `${where}: "${x.text}" 의 높이 ${Math.round(x.y)}`); // 세로 카드는 스토리 화면이 덮는 위아래를 비운다
      assert.ok(x.size >= 11, `${where}: "${x.text}" 가 너무 작다 (${x.size}px)`);
    }
    // 카드에 있어야 할 것이 모두 그려졌다
    const drawn = new Set(texts.map((x) => x.text));
    for (const must of [card.kicker, card.period, card.total, card.totalCaption, card.reachLabel, card.distance, card.next, card.product, card.tagline, card.models.title, card.tools.title, card.stamps.title, card.ladder.youText, card.ladder.scaleText, ...card.tiles.flatMap((x) => [x.label, x.value, x.caption]), ...card.models.rows.map((x) => x.name), ...card.tools.rows.map((x) => x.share)]) {
      assert.ok(drawn.has(must), `${where}: "${must}" 가 그려지지 않았다`);
    }
    assert.equal(texts.filter((x) => card.sentence.startsWith(x.text) || card.sentence.endsWith(x.text)).length >= 1, true, `${where}: 거리 문장`);
  }
});

test('그리기: 긴 번역(+35%)과 순위가 함께 있어도 들어간다', () => {
  for (const fixture of FIXTURES) for (const [size, w] of SIZES) {
    const app = makeApp(fixture);
    app.rank = createRankClient(app);
    app.rank.stats = { top: 0.18, lo: 0.068, hi: 0.35, basis: 'blend', participants: 900, models: [], agents: [], asOf: null };
    const { report, texts } = paint(padded(app), size);
    const where = `${fixture} ${size} (긴 번역)`;
    assert.equal(report.overflow, 0, where);
    assert.ok(report.scale >= FLOOR, `${where}: 배율 ${report.scale}`);
    // 줄어들 수는 있어도 뜻이 달라지는 글자(숫자와 문장)는 잘리지 않는다
    for (const id of report.clipped) assert.doesNotMatch(id, /^(total|distance|sentence|rank\.top|period|models\.\d|tools\.\d)/, `${where}: ${id} 가 잘렸다`);
    assert.ok(report.clipped.length <= 2, `${where}: 잘린 글자 ${report.clipped.join(', ')}`);
    for (const x of texts) assert.ok(x.left >= 40 && x.right <= w - 40, `${where}: "${x.text}" 가 옆으로 나간다`);
  }
});

test('그리기: 아주 긴 모델 이름 · 낯선 도구 · 아주 큰 수에도 숫자는 온전하고 이름만 줄인다', () => {
  const names = { 'claude-opus-5-5': 'anthropic/claude-opus-5-5-extended-thinking-preview-experimental-long-context-latest', 'gemini-3-pro-preview': 'google/gemini-3-pro-preview-experimental-0925-long-context-multimodal-latest', 'gpt-6.3-astra': '초거대언어모델-한국어-특화-미세조정-버전-2026-12-아주-긴-이름-그리고-더-긴-꼬리표' };
  const payload = load('medium'), days = {};
  for (const [date, agents] of Object.entries(payload.days)) {
    days[date] = {};
    for (const [agent, rows] of Object.entries(agents)) days[date][agent === 'codex' ? 'my-own-agent-harness' : agent] = rows.map((r) => ({ ...r, m: names[r.m] ?? r.m, r: r.r * 3e6 }));
  }
  const big = { ...payload, days, agentInfo: { ...payload.agentInfo, 'my-own-agent-harness': { family: 'my-own-agent-harness', via: null } } };
  for (const [lang, locale] of LANGS) for (const [size, w] of SIZES) {
    const app = makeApp('medium', { lang, locale, payload: big });
    const { card, report, texts } = paint(app, size);
    const where = `큰 수 ${lang} ${size}`;
    assert.ok(app.model.totals.total > 1e15, where);
    assert.equal(report.overflow, 0, where);
    assert.ok(report.clipped.length >= 1 && report.clipped.every((id) => /^list0\.name\d$/.test(id)), `${where}: 모델 이름만 줄인다 (${report.clipped.join(', ')})`);
    const drawn = texts.map((x) => x.text);
    assert.ok(drawn.includes(card.total) && drawn.includes(card.distance), `${where}: 합계와 거리는 온전히`);
    assert.ok(drawn.some((x) => x.endsWith('…') && x.startsWith('claude-opus-5-5-ext')), `${where}: 긴 이름은 말줄임`);
    assert.ok(!drawn.some((x) => /anthropic\/|google\//.test(x)), `${where}: 이름 앞의 경로는 뗀다`);
    assert.ok(!drawn.some((x) => x.includes('초거대')), `${where}: 직접 지은 이름은 싣지 않는다`);
    assert.ok(card.tools.rows.some((x) => x.name === 'My-own-agent-harness'), `${where}: 모르는 도구는 id 를 이름으로`);
    for (const x of texts) assert.ok(x.left >= 40 && x.right <= w - 40, `${where}: "${x.text}" 가 옆으로 나간다`);
  }
});

test('그리기: 같은 상태면 같은 그림 (시계 · 난수 없음), 오른쪽에서 왼쪽 언어는 거울처럼 뒤집힌다', () => {
  const app = makeApp('medium');
  const a = paint(app, '4:5'), b = paint(makeApp('medium'), '4:5');
  assert.deepEqual(a.calls, b.calls); assert.deepEqual(a.texts, b.texts);
  assert.ok(a.calls.filter((c) => c[0] === 'arc').length > 150, '별과 고리가 그려진다');
  // 영어: 제품 이름은 왼쪽 · 기간은 오른쪽. 아랍어: 그 반대.
  const en = a.texts, ar = paint(makeApp('medium', { lang: 'ar', locale: 'ar-EG' }), '4:5').texts;
  const find = (texts, text) => texts.find((x) => x.text === text);
  const product = app.t('shell.title');
  assert.ok(find(en, product).left < 540 && find(en, app.t('share.card.models')).left < 540 && find(en, app.t('share.card.tools')).left > 540);
  const arApp = makeApp('medium', { lang: 'ar', locale: 'ar-EG' });
  const arCard = cardModule.buildCardModel(arApp, { size: '4:5' });
  assert.ok(find(ar, arCard.product).right > 540 && find(ar, arCard.models.title).right > 540 && find(ar, arCard.tools.title).right < 540);
  assert.ok(find(ar, arCard.period).left < 540 && find(en, a.card.period).right > 540);
  // 사다리 그림: 내 자리의 이름표가 영어에서는 출발점의 오른쪽, 아랍어에서는 왼쪽
  const you = (texts, card) => find(texts, card.ladder.youText), deskOf = (texts, card) => find(texts, card.ladder.waypoints[0].text);
  assert.ok(you(en, a.card).x > deskOf(en, a.card).x); assert.ok(you(ar, arCard).x < deskOf(ar, arCard).x);
  // 숫자는 로케일을 따른다
  assert.equal(arCard.total, arApp.fmt.full(arApp.model.totals.total));
});

test('renderShareCard · shareCard: 크기 · 점검 정보 · 캐시', () => {
  const made = [];
  const saved = globalThis.document;
  globalThis.document = { createElement(tag) { assert.equal(tag, 'canvas'); const canvas = { width: 300, height: 150, getContext(kind) { assert.equal(kind, '2d'); return fakeContext(canvas.width, canvas.height).ctx; } }; made.push(canvas); return canvas; } };
  try {
    const app = makeApp('medium');
    app.rank = createRankClient(app);
    for (const [size, w, h] of SIZES) {
      const canvas = share.renderShareCard(app, { size });
      assert.deepEqual([canvas.width, canvas.height], [w, h]);
      assert.deepEqual(Object.keys(canvas.card).sort(), ['alt', 'clipped', 'overflow', 'scale', 'size']);
      assert.equal(canvas.card.size, size); assert.deepEqual(canvas.card.clipped, []); assert.equal(canvas.card.overflow, 0);
      assert.notEqual(share.renderShareCard(app, { size }), canvas, '부를 때마다 새 캔버스');
    }
    assert.deepEqual(share.CARD_SIZES, { '4:5': { w: 1080, h: 1350 }, '9:16': { w: 1080, h: 1920 } });
    // 크기를 주지 않거나 모르는 크기면 4:5
    assert.equal(share.renderShareCard(app).card.size, '4:5'); assert.equal(share.renderShareCard(app, { size: '1:1' }).card.size, '4:5');
    // 캐시판: 상태가 같으면 같은 캔버스, 순위 · 기간 · 언어가 바뀌면 새로 그린다
    const first = share.shareCard(app, { size: '9:16' });
    assert.equal(share.shareCard(app, { size: '9:16' }), first);
    assert.notEqual(share.shareCard(app, { size: '4:5' }), first);
    app.rank.stats = { top: 0.2, lo: 0.1, hi: 0.3, basis: 'prior', participants: 0, models: [], agents: [], asOf: null };
    const ranked = share.shareCard(app, { size: '9:16' });
    assert.notEqual(ranked, first); assert.match(ranked.card.alt, /Top 20%/);
    assert.equal(share.shareCard(app, { size: '9:16' }), ranked);
    const other = makeApp('small');
    assert.notEqual(share.shareCard(other, { size: '9:16' }), ranked);
    // 2D 컨텍스트를 못 얻어도 터지지 않는다
    globalThis.document = { createElement: () => ({ width: 0, height: 0, getContext: () => null }) };
    const blank = share.renderShareCard(app, { size: '4:5' });
    assert.deepEqual([blank.width, blank.height, blank.card.scale], [1080, 1350, 0]);
  } finally { if (saved === undefined) delete globalThis.document; else globalThis.document = saved; }
  assert.ok(made.length >= 8);
});

test('shareSupport: 브라우저가 할 수 있는 것만 단추로 낸다', () => {
  const { shareSupport } = share;
  class FakeFile { constructor(parts, name, options) { this.name = name; this.type = options?.type; } }
  function ClipboardItem() {}
  assert.deepEqual(shareSupport({}, {}), { copy: false, send: false });
  assert.deepEqual(shareSupport(undefined, {}), { copy: false, send: false });
  assert.deepEqual(shareSupport({ clipboard: { write() {} } }, {}), { copy: false, send: false }, 'ClipboardItem 이 없으면 이미지 복사는 안 된다 (파이어폭스 구버전)');
  assert.deepEqual(shareSupport({ clipboard: { writeText() {} } }, { ClipboardItem }), { copy: false, send: false });
  assert.deepEqual(shareSupport({ clipboard: { write() {} } }, { ClipboardItem }), { copy: true, send: false });
  let asked = null;
  const full = { clipboard: { write() {} }, share() {}, canShare(data) { asked = data; return true; } };
  assert.deepEqual(shareSupport(full, { ClipboardItem, File: FakeFile }), { copy: true, send: true });
  assert.equal(asked.files.length, 1); assert.equal(asked.files[0].type, 'image/png');
  // 공유는 있어도 파일은 못 넘기는 브라우저, canShare 가 없는 브라우저, 던지는 브라우저
  assert.equal(shareSupport({ share() {}, canShare: () => false }, { File: FakeFile }).send, false);
  assert.equal(shareSupport({ share() {} }, { File: FakeFile }).send, false);
  assert.equal(shareSupport({ share() {}, canShare() { throw new Error('no'); } }, { File: FakeFile }).send, false);
  assert.equal(shareSupport({ share() {}, canShare: () => true }, {}).send, false);
});

test('사생활: 모델 id 의 계정 · 조직 · 프로젝트 · 경로는 카드에 싣지 않는다', async () => {
  const { publicModelName } = await import('../src/util/names.js');
  for (const [id, name] of [
    ['claude-opus-5-5', 'claude-opus-5-5'],
    ['arn:aws:bedrock:us-east-1:123456789012:inference-profile/us.anthropic.claude-sonnet-4-20250514-v1:0', 'claude-sonnet-4'],
    ['arn:aws:bedrock:us-east-1:123456789012:application-inference-profile/k3x9', 'other'],
    ['ft:gpt-4o-mini-2024-07-18:acme-corp:project-apollo:9xYz12', 'ft:gpt-4o-mini'],
    ['accounts/acme-corp/models/llama-v3p1-70b', 'other'], // 목록이 모르는 판 표기
    ['accounts/acme-corp/models/llama-3.1-70b', 'llama-3.1-70b'],
    ['projects/my-secret-project/locations/us-central1/publishers/google/models/gemini-2.5-pro', 'gemini-2.5-pro'],
    ['anthropic/claude-opus-4', 'claude-opus-4'],
    ['/Users/jane.doe/models/qwen.gguf', 'other'], ['C:\\Users\\jane\\models\\phi.gguf', 'other'],
    // 직접 지은 이름: 통째로 가리거나, 아는 이름 뒤에 붙인 말을 자른다
    ['acme-crm-bot', 'other'], ['acme-corp-internal-crm-bot', 'other'], ['acmecorp/secret-project-x', 'other'], ['ft:acme-base:acme:payroll:1', 'other'], ['김하늘-모델', 'other'],
    ['gpt-6-acme-payments', 'gpt-6'], ['claude-acme', 'other'],
    // 이미 거른 이름은 그대로다 (공유 링크와 다른 사람들의 신호는 서버가 거른 이름을 받는다)
    ['other', 'other'], ['claude-sonnet-4', 'claude-sonnet-4'], ['gpt-6.3-astra', 'gpt-6.3-astra'], ['Claude-Opus-5-5[1m]', 'claude-opus-5-5'],
    ['  gpt-5.5  ', 'gpt-5.5'], ['', ''], [undefined, ''], [null, ''], ['team/', ''],
  ]) assert.equal(publicModelName(id), name, String(id));

  // 카드까지: 같은 이름이 된 것은 합치고, 이름이 없는 모델은 자리 표시 이름으로, 떼어 낸 부분은 글자에도 그림에도 없다
  const row = (m, i) => ({ m, i, o: 0, w: 0, r: 0, c: 0 });
  const payload = { today: '2026-12-22', days: {
    '2026-12-21': { claude: [row('arn:aws:bedrock:us-east-1:123456789012:inference-profile/claude-opus-5-5', 500), row('acme-corp/claude-opus-5-5', 300), row('', 40), row('acme-crm-bot', 600), row('acme-payroll', 400)] },
    '2026-12-22': { codex: [row('ft:gpt-4o-mini-2024-07-18:acme-corp:project-apollo:9xYz12', 150), row('projects/my-secret-project/models/gemini-3-pro', 10)] } } };
  for (const [lang, locale] of LANGS) {
    const app = makeApp('tiny', { lang, locale, payload });
    const { card, texts, report } = paint(app, '9:16');
    assert.deepEqual(card.models.rows.map((x) => [x.name, x.value]), [['claude-opus-5-5', 0.4], ['ft:gpt-4o-mini', 0.075], [app.t('share.card.unknownModel'), 0.02]], lang); // 도구가 둘뿐이라 세 줄까지
    assert.equal(card.models.count, app.t('share.card.outOf', { n: app.fmt.full(5) }), lang); // 가린 이름 둘은 가장 많아도 맨 뒤의 한 줄이다
    const seen = [...strings(card), ...texts.map((x) => x.text)].join('\n');
    for (const word of ['123456789012', 'acme', 'apollo', '9xYz12', 'my-secret-project', 'us-east-1', 'arn:']) assert.ok(!seen.includes(word), `${lang}: "${word}" 가 카드에 있다`);
    assert.deepEqual([report.clipped, report.overflow], [[], 0], lang);
  }
});

test('카드 내용: 할 말이 없는 기록은 빼고, 남은 토큰이 하나면 단수로 쓴다', () => {
  const row = (i) => [{ m: 'model-a', i, o: 0, w: 0, r: 0, c: 0 }];
  const build = (days, extra = {}) => cardModule.buildCardModel(makeApp('tiny', { payload: { today: '2026-12-22', days }, ...extra }), { size: '4:5' });
  // 하루뿐: 가장 많이 쓴 날 = 합계, 하루짜리 연속, "1일 가운데 1일" 은 모두 뺀다
  const one = build({ '2026-12-22': { claude: row(149) } }); // 책상 끝은 150 토큰
  assert.deepEqual(one.tiles, []);
  assert.equal(one.next, 'Next stop: Across your desk (1 more token)');
  assert.equal(one.totalCaption, 'tokens'); assert.equal(build({ '2026-12-22': { claude: row(1) } }).totalCaption, 'token');
  assert.equal(build({ '2026-12-22': { claude: row(148) } }).next, 'Next stop: Across your desk (2 more tokens)');
  // 떨어진 이틀: 연속 기록은 없고 나머지 둘은 있다
  const apart = build({ '2026-12-18': { claude: row(300) }, '2026-12-22': { claude: row(200) } });
  assert.deepEqual(apart.tiles.map((x) => [x.id, x.value]), [['bestDay', '300'], ['activeDays', '2']]);
  assert.equal(apart.tiles[1].caption, 'in a span of 5 days');
  // 이어진 이틀: 셋 다
  const joined = build({ '2026-12-21': { claude: row(300) }, '2026-12-22': { claude: row(200) } });
  assert.deepEqual(joined.tiles.map((x) => [x.id, x.value, x.caption]), [['bestDay', '300', 'December 21, 2026'], ['streak', '2 days', 'Dec 21 – Dec 22'], ['activeDays', '2', 'in a span of 2 days']]);
  // 칸이 둘이어도 하나여도 그림은 넘치지 않는다
  for (const days of [{ '2026-12-18': { claude: row(300) }, '2026-12-22': { claude: row(200) } }, { '2026-12-22': { claude: row(99) } }]) for (const [size] of SIZES) {
    const { report } = paint(makeApp('tiny', { payload: { today: '2026-12-22', days } }), size);
    assert.deepEqual([report.clipped, report.overflow], [[], 0]);
  }
});

test('카드 내용: 어느 언어에서도 "몇 번" 이 사라지지 않고, 오른쪽에서 왼쪽으로 쓰는 값은 격리된다', () => {
  // 프랑스어 · 포르투갈어의 복수 규칙은 1.3 을 단수로 본다. 단수 꼴에서 숫자를 빼면("… l’orbite de Mars") 틀린 말이 된다.
  for (const [lang, locale] of [['fr', 'fr-FR'], ['pt-BR', 'pt-BR'], ['hi', 'hi-IN'], ['ru', 'ru-RU'], ['ar', 'ar-EG'], ['ja', 'ja-JP']]) {
    const app = makeApp('huge', { lang, locale });
    const card = cardModule.buildCardModel(app, { size: '4:5' });
    assert.ok(card.sentence.includes(app.fmt.decimal(1.3, 1)) && !/Mars \d|times/.test(card.sentence.replace(/1,3/, '')), `${lang}: ${card.sentence}`);
  }
  // 아랍어: 틀에 끼운 날짜 · 단위가 한 덩어리로 묶인다 (FSI … PDI). 그림 설명 글에는 격리 문자가 없다.
  const ar = cardModule.buildCardModel(makeApp('huge', { lang: 'ar', locale: 'ar-EG' }), { size: '4:5' });
  const streak = ar.tiles.find((x) => x.id === 'streak').caption;
  assert.match(streak, /^[^\u2068]+\u2068[^\u2068\u2069]*[\u0600-\u06FF][^\u2068\u2069]*\u2069$/u, streak);
  assert.match(ar.totalCaption, /\u2068[^\u2068\u2069]*\d[^\u2068\u2069]*\u2069/u, ar.totalCaption);
  assert.doesNotMatch(ar.alt, /[\u2066-\u2069]/u);
  // 왼쪽에서 오른쪽으로 쓰는 언어에는 격리 문자를 넣지 않는다
  for (const [lang, locale] of [['en', 'en-US'], ['ko', 'ko-KR']]) assert.doesNotMatch(strings(cardModule.buildCardModel(makeApp('huge', { lang, locale }), { size: '9:16' })).join('\n'), /[\u2066-\u2069]/u, lang);
});

test('카드 내용: 광일 · 광년은 풀어 쓰고, 모르는 단계가 사다리에 끼어도 터지지 않는다', () => {
  const big = { today: '2026-12-22', days: { '2026-12-21': { codex: [{ m: 'm', i: 7.7e15, o: 0, w: 0, r: 0, c: 0 }] }, '2026-12-22': { codex: [{ m: 'm', i: 1e14, o: 0, w: 0, r: 0, c: 0 }] } } };
  assert.match(cardModule.buildCardModel(makeApp('tiny', { payload: big }), { size: '4:5' }).distance, /^[\d.]+ light-days$/);
  assert.match(cardModule.buildCardModel(makeApp('tiny', { payload: big, lang: 'ko', locale: 'ko-KR' }), { size: '4:5' }).distance, /광일$/);
  assert.match(cardModule.buildCardModel(makeApp('medium'), { size: '4:5' }).distance, /^[\d,]+ mi$/);

  // 스토리 담당이 사다리에 새 단계를 넣었는데 이름(journey.stage.<id>)이 아직 없을 때: 키 이름을 내보이지 않고 그 칸만 비운다
  const app = makeApp('medium');
  const j = app.journey;
  const extra = (m, reached) => ({ id: `brand-new-${m}`, m, log: Math.log10(m), group: 'earth', tokens: m * 100, reached, date: reached ? '2026-10-11' : null, labelKey: `journey.stage.brand-new-${m}`, variant: null, source: '' });
  const stages = [...j.stages, extra(2e7, true), extra(3e7, false)].sort((a, b) => a.m - b.m);
  const next = stages.find((x) => !x.reached);
  const stub = Object.assign(Object.create(Object.getPrototypeOf(app)), app, { journey: { ...j, neutral: null, stages, next, current: stages.filter((x) => x.reached).at(-1) } });
  const warned = [];
  const saved = console.warn; console.warn = (...args) => warned.push(args.join(' '));
  try {
    for (const [size] of SIZES) {
      const { card, report, texts } = paint(stub, size);
      assert.equal(card.next, '', '이름 없는 다음 단계는 적지 않는다');
      assert.deepEqual(card.stamps.items.slice(-2).map((x) => x.label), ['', '']);
      assert.match(card.sentence, /Earth is wide/);
      assert.ok(![...shown(card), ...texts.map((x) => x.text)].some((x) => /brand-new|journey\./.test(x)));
      assert.equal(report.overflow, 0);
    }
  } finally { console.warn = saved; }
  assert.deepEqual(warned, [], '없는 키를 물어 경고를 내지 않는다');
});

test('그리기: 로그 눈금 표시는 내 이름표와 겹치지 않는 쪽에 선다', () => {
  const find = (texts, text) => texts.find((x) => x.text === text);
  const overlap = (a, b) => a.left < b.right && b.left < a.right;
  for (const fixture of FIXTURES) for (const [lang, locale] of LANGS) for (const [size] of SIZES) {
    const { card, texts } = paint(makeApp(fixture, { lang, locale }), size);
    const note = find(texts, card.ladder.scaleText), tag = find(texts, card.ladder.youText);
    assert.ok(note && tag && !overlap(note, tag), `${fixture} ${lang} ${size}`);
    // 사다리의 끝쪽(영어는 오른쪽, 아랍어는 왼쪽)
    assert.ok(lang === 'ar' ? note.right < 540 : note.left > 540, `${fixture} ${lang} ${size}`);
  }
  // 줄이 사다리의 끝에 닿으면 이름표가 끝쪽을 차지한다: 표시는 출발점 쪽으로 간다
  const app = makeApp('medium');
  const stages = app.journey.stages.map((x) => ({ ...x, reached: true }));
  const far = Object.assign(Object.create(Object.getPrototypeOf(app)), app, { journey: { ...app.journey, stages, next: null, reach: { tokens: 4.4e28, m: 4.4e26, log: Math.log10(4.4e26) } } });
  const { card, texts } = paint(far, '4:5');
  const note = find(texts, card.ladder.scaleText), tag = find(texts, card.ladder.youText);
  assert.ok(tag.right > 800 && note.right < 540 && !overlap(note, tag));
});

test('문자열: 서랍과 카드가 쓰는 키는 en · ko 에 모두 있고, 한국어 카드에는 영어 문장이 섞이지 않는다', () => {
  const en = JSON.parse(readFileSync(join(root, 'src/i18n/en/share.json'), 'utf8')), ko = JSON.parse(readFileSync(join(root, 'src/i18n/ko/share.json'), 'utf8'));
  assert.deepEqual(Object.keys(ko).sort(), Object.keys(en).sort());
  for (const key of Object.keys(en)) assert.ok(key.startsWith('share.'), key);
  // 무엇이 담기는지와 담기지 않는 것을 짧게 말한다
  for (const table of [en, ko]) {
    assert.ok(table['share.about'].length > 40 && table['share.about'].length < 220);
    assert.ok(table['share.about'].split(/[.!?]\s/).length <= 3, '설명은 세 문장까지');
    assert.match(table['share.about'], /\.$/);
  }
  for (const fixture of FIXTURES) {
    const app = makeApp(fixture, { lang: 'ko', locale: 'ko-KR' });
    app.rank = createRankClient(app);
    app.rank.stats = { top: 0.18, lo: 0.068, hi: 0.35, basis: 'blend', participants: 900, models: [], agents: [], asOf: null };
    const card = cardModule.buildCardModel(app, { size: '9:16' });
    const names = new Set([...card.models.rows.map((x) => x.name), ...card.tools.rows.map((x) => x.name)]);
    for (const text of shown(card)) {
      if (names.has(text)) continue; // 모델 · 도구 이름은 고유명사
      assert.doesNotMatch(text, /[A-Za-z]{4,}/, `${fixture}: 한국어 카드에 영어가 남았다 "${text}"`);
    }
  }
});
