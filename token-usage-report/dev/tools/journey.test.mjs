import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { buildModel } from '../src/model.js';
import { makeJourney, frameLog, countryOf, VIEW_MIN, VIEW_MAX } from '../src/journey.js';
import { LADDER } from '../src/data/ladder.js';
import { STORIES } from '../src/data/stories.js';
import { FACTS } from '../src/data/facts.js';
import { ZONES, LANG_DEFAULT_ZONE, homeFor } from '../src/data/geo.js';
import { PRIOR, priorPercentile } from '../src/data/prior.js';

const load = (name) => JSON.parse(readFileSync(new URL(`../fixtures/${name}.json`, import.meta.url), 'utf8'));
const close = (a, b, eps = 1e-9) => assert.ok(Math.abs(a - b) <= eps * Math.max(1, Math.abs(b)), `${a} ≈ ${b}`);

for (const name of ['tiny', 'small', 'medium', 'huge']) {
  test(`${name}: 여정의 불변식`, () => {
    const model = buildModel(load(name)), j = makeJourney(model, { locale: 'ko-KR' });
    assert.equal(j.metresPerToken, 0.01);
    assert.equal(j.reach.tokens, model.totals.total);
    close(j.reach.m, model.totals.total * 0.01);
    close(j.reach.log, Math.log10(j.reach.m));
    assert.equal(j.stages.length, LADDER.length);
    assert.equal(new Set(j.stages.map((s) => s.id)).size, LADDER.length);
    for (let i = 1; i < j.stages.length; i++) assert.ok(j.stages[i].m > j.stages[i - 1].m, `단계가 거리순이어야 한다: ${j.stages[i].id}`);
    let seenUnreached = false, lastDate = '';
    for (const s of j.stages) {
      assert.equal(s.reached, model.totals.total >= s.tokens);
      close(s.log, Math.log10(s.m));
      assert.equal(s.tokens, Math.round(s.m * 100));
      if (!s.reached) { seenUnreached = true; assert.equal(s.date, null); continue; }
      assert.ok(!seenUnreached, '닿은 단계는 닿지 못한 단계보다 앞에 있어야 한다');
      assert.match(s.date, /^\d{4}-\d{2}-\d{2}$/);
      assert.ok(s.date >= lastDate, '닿은 날짜는 뒤로 가지 않는다');
      assert.ok(model.cumulativeOn(s.date) >= s.tokens);
      lastDate = s.date;
    }
    const reached = j.stages.filter((s) => s.reached);
    assert.equal(j.current, reached.at(-1) ?? null);
    assert.equal(j.next, j.stages[reached.length] ?? null);
    assert.ok(j.progress >= 0 && j.progress <= 1);
    if (j.current && j.next) close(j.progress, (j.reach.log - j.current.log) / (j.next.log - j.current.log));
    assert.equal(j.rings.length, STORIES.length);
    for (const r of j.rings) { close(r.m, r.tokens * 0.01); assert.equal(r.exceeded, model.totals.total >= r.tokens); assert.ok(r.kind && r.asOf && r.labelKey); }
    assert.equal(j.viewLog, frameLog(j.reach.log));
    close(j.books.words, model.totals.total * FACTS.wordsPerToken.value);
    close(j.books.novels, j.books.words / FACTS.wordsPerNovel.value);
    close(j.books.readingSeconds, j.books.words / FACTS.readingWordsPerMinute.value * 60);
  });
}

test('fixture 별 현재 단계', () => {
  // 기대값은 사다리에서 계산한다: 값이 바뀌어도 이 테스트는 그대로다. 단계 이름까지 고정한 기대값은 tools/worlddata.test.mjs 에 있다.
  for (const name of ['tiny', 'small', 'medium', 'huge']) {
    const model = buildModel(load(name)), j = makeJourney(model, { locale: 'ko-KR' });
    const passed = j.stages.filter((s) => s.tokens <= model.totals.total);
    assert.equal(j.current?.id ?? null, passed.at(-1)?.id ?? null, name);
    assert.equal(j.next?.id ?? null, j.stages[passed.length]?.id ?? null, name);
    assert.ok(j.current && j.next, `${name}: 사다리의 양 끝 안쪽에 있어야 한다`);
  }
});

test('at 과 tokensFor 는 서로 역이고 부동소수 오차로 1이 더 붙지 않는다', () => {
  const j = makeJourney(buildModel({ today: '2026-12-23', days: {} }));
  assert.deepEqual(j.at(100), { m: 1, log: 0 });
  assert.equal(j.at(0).log, -Infinity);
  assert.equal(j.tokensFor(1), 100);
  assert.equal(j.tokensFor(1.2742e7), 1274200000);
  assert.equal(j.tokensFor(4.4e26), 4.4e28);
  assert.equal(j.tokensFor(0.015), 2); // 1.5 토큰 → 올림
  for (const s of LADDER) assert.equal(j.at(j.tokensFor(s.m)).m >= s.m * (1 - 1e-12), true);
});

test('기록이 없으면 출발 전', () => {
  const j = makeJourney(buildModel({ today: '2026-12-23', days: {} }), { locale: 'en-US' });
  assert.equal(j.reach.tokens, 0); assert.equal(j.reach.m, 0); assert.equal(j.reach.log, -Infinity);
  assert.equal(j.current, null); assert.equal(j.next, j.stages[0]); assert.equal(j.progress, 0);
  assert.equal(j.viewLog, VIEW_MIN + 0.18);
  assert.ok(j.stages.every((s) => !s.reached && s.date === null));
  assert.ok(j.rings.every((r) => !r.exceeded));
});

test('단계에 딱 닿은 날과 진행률', () => {
  const day = (date, n) => ({ [date]: { a: [{ m: 'x', i: n, o: 0, w: 0, r: 0, c: 0 }] } });
  // 첫 단계와 둘째 단계에 딱 닿는 토큰 수를 사다리에서 가져온다
  const [first, second, third] = makeJourney(buildModel({ today: '2026-03-10', days: {} })).stages;
  const model = buildModel({ today: '2026-03-10', days: { ...day('2026-03-01', first.tokens - 1), ...day('2026-03-02', 1), ...day('2026-03-05', second.tokens - first.tokens) } });
  const j = makeJourney(model);
  assert.equal(j.stage(first.id).reached, true); assert.equal(j.stage(first.id).date, '2026-03-02'); // 마지막 한 토큰이 찍힌 날
  assert.equal(j.stage(second.id).date, '2026-03-05');
  assert.equal(j.current.id, second.id); assert.equal(j.next.id, third.id);
  assert.equal(j.progress, 0);
  const far = makeJourney({ totals: { total: 1e30 }, dateReached: () => '2026-01-01' });
  assert.equal(far.next, null); assert.equal(far.progress, 1); assert.equal(far.current, far.stages.at(-1)); assert.equal(far.viewLog, VIEW_MAX);
});

test('지역 변형은 나라에 따라 달라지고 순서를 깨지 않는다', () => {
  // 어느 단계가 변형을 갖는지는 사다리가 정한다 (data/ladder.js 의 variants). 여기서는 변형이 여정에 옳게 반영되는지만 본다.
  const model = buildModel(load('medium'));
  const slots = LADDER.filter((s) => s.variants);
  assert.ok(slots.length > 0);
  const plain = makeJourney(model, { locale: 'sw-KE' }); // 변형이 없는 나라
  for (const entry of slots) {
    const p = plain.stage(entry.id);
    assert.equal(p.m, entry.m); assert.equal(p.variant, null); assert.equal(p.labelKey, `journey.stage.${entry.id}`); assert.equal(p.source, entry.source);
    for (const [cc, v] of Object.entries(entry.variants)) {
      for (const j of [makeJourney(model, { locale: `en-${cc}` }), makeJourney(model, { locale: 'sw-KE', country: cc })]) {
        const s = j.stage(entry.id);
        assert.equal(s.m, v.m); assert.equal(s.labelKey, `journey.stage.${entry.id}.${cc}`);
        assert.deepEqual(s.variant, { country: cc, from: v.from, to: v.to }); assert.equal(s.source, v.source);
        assert.equal(j.stages.length, LADDER.length);
        for (let i = 1; i < j.stages.length; i++) assert.ok(j.stages[i].m > j.stages[i - 1].m, `${cc}: 단계가 거리순이어야 한다`);
      }
    }
  }
  assert.equal(countryOf('ko-KR'), 'KR'); assert.equal(countryOf('ar'), 'EG'); assert.equal(countryOf('zh-Hant-TW'), 'TW');
});

test('상수 파일의 모양', () => {
  for (const s of LADDER) assert.ok(s.id && s.m > 0 && s.group && typeof s.source === 'string' && s.source.length > 5, s.id);
  for (const s of STORIES) assert.ok(s.id && s.tokens > 0 && ['individual', 'company', 'industry'].includes(s.kind) && s.asOf && s.source);
  for (const [k, v] of Object.entries(FACTS)) assert.ok(Number.isFinite(v.value) && v.source, k);
  const zones = Object.entries(ZONES);
  assert.ok(zones.length >= 55);
  for (const [name, zz] of zones) assert.ok(/^[A-Za-z_]+\/[A-Za-z_/]+$/.test(name) && zz.city && Math.abs(zz.lat) <= 90 && Math.abs(zz.lon) <= 180 && /^[A-Z]{2}$/.test(zz.countryCode) && zz.source, name);
  for (const zone of Object.values(LANG_DEFAULT_ZONE)) assert.ok(ZONES[zone], zone);
  assert.deepEqual([homeFor('Asia/Seoul', 'en').city, homeFor('Asia/Seoul', 'en').guessed], ['Seoul', false]);
  assert.deepEqual([homeFor('Asia/Calcutta', 'en').countryCode, homeFor('Mars/Olympus', 'ja').city, homeFor(null, 'xx').city], ['IN', 'Tokyo', 'New York']);
  assert.equal(homeFor('Mars/Olympus', 'ja').guessed, true);
  let last = -1;
  for (const x of [0, 1e3, 1e5, 1e6, 3e7, 1e9, 1e10, 1e11, 1e13]) { const r = priorPercentile(x); assert.ok(r.p >= last && r.p <= 1 && r.lo <= r.p && r.p <= r.hi, String(x)); last = r.p; }
  close(priorPercentile(PRIOR.quantiles[3].tokens).p, PRIOR.quantiles[3].p);
});
