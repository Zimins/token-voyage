import test from 'node:test';
import assert from 'node:assert/strict';
import { makeFormat, LIGHT_YEAR, LIGHT_DAY } from '../src/format.js';

const norm = (s) => s.replace(/[\u00a0\u202f]/g, ' ');

test('거리: 미터법 (en-US)', () => {
  const f = makeFormat('en-US', { distance: 'km' });
  const d = (m, o) => norm(f.distance(m, o));
  assert.equal(d(0.005), '5 mm');
  assert.equal(d(0.5), '50 cm');
  assert.equal(d(1), '1 m');
  assert.equal(d(12.34), '12.3 m');
  assert.equal(d(420.5), '421 m');
  assert.equal(d(1200), '1.2 km');
  assert.equal(d(1234, { digits: 2 }), '1.2 km');
  assert.equal(d(28_400_000), '28,400 km');
  assert.equal(d(3.844e8), '384,000 km');
  assert.equal(d(1.5e9), '1.5M km');
  assert.equal(d(1.496e11, { long: true }), '150 million kilometers');
  assert.equal(d(4.35e12, { long: true }), '4.4 billion kilometers');
  assert.equal(d(LIGHT_DAY * 2), '2 ld');
  assert.equal(d(LIGHT_DAY * 2, { long: true }), '2 light-days');
  assert.equal(d(3e14, { long: true }), '11.6 light-days');
  assert.equal(d(LIGHT_YEAR, { long: true }), '1 light-year');
  assert.equal(d(4.02e16, { long: true }), '4.25 light-years');
  assert.equal(d(4.02e16), '4.25 ly');
  assert.equal(d(2.5e20, { long: true }), '26,400 light-years');
  assert.equal(d(2.4e22, { long: true }), '2.5 million light-years');
  assert.equal(d(4.4e26, { long: true }), '46.5 billion light-years');
  assert.equal(d(4.4e26), '46.5B ly');
  assert.equal(d(0), '0 mm');
  assert.equal(d(Infinity), '');
});

test('거리: 마일 (en-US)', () => {
  const f = makeFormat('en-US', { distance: 'mi' });
  const d = (m, o) => norm(f.distance(m, o));
  assert.equal(d(0.1), '3.94 in');
  assert.equal(d(10), '32.8 ft');
  assert.equal(d(1609.344), '1 mi');
  assert.equal(d(1200, { digits: 2 }), '0.75 mi');
  assert.equal(d(3.844e8), '239,000 mi');
  assert.equal(d(1.496e11, { long: true }), '93 million miles');
  assert.equal(d(4.02e16, { long: true }), '4.25 light-years'); // 우주 거리는 단위 설정과 무관
});

test('거리: 로케일별 표기와 번역 틀', () => {
  const ko = makeFormat('ko-KR', { distance: 'km' });
  assert.equal(norm(ko.distance(1200)), '1.2km');
  assert.equal(norm(ko.distance(3.844e8)), '384,000km');
  assert.equal(norm(ko.distance(1.496e11)), '1.5억km');
  const de = makeFormat('de-DE', { distance: 'km' });
  assert.equal(norm(de.distance(1234.5)), '1,23 km');
  const ar = makeFormat('ar', { distance: 'km' });
  assert.ok(ar.distance(1200).length > 0);
  // 번역 함수가 있으면 그 틀을 쓴다 (조각 이어 붙이기 금지)
  const t = (key, vars) => ({ 'format.ly': '{n}광년', 'format.lyShort': '{n}광년' })[key]?.replace('{n}', vars.n) ?? key;
  t.has = (key) => key.startsWith('format.ly');
  const withT = makeFormat('ko-KR', { distance: 'km', t });
  assert.equal(norm(withT.distance(2.4e22, { long: true })), '254만광년');
  assert.equal(norm(withT.distance(LIGHT_DAY * 3, { long: true })), '3 light-days'); // 틀이 없는 키는 영어 틀
});

test('만 걸음의 언어: 만 아래의 수는 그대로 적는다 ("1.2천배" 가 아니라 "1,200배")', () => {
  const ko = makeFormat('ko-KR', { distance: 'km' }), ja = makeFormat('ja-JP', { distance: 'km' }), en = makeFormat('en-US', { distance: 'km' });
  assert.deepEqual([1000, 1234, 8000, 9999].map((n) => norm(ko.compact(n))), ['1,000', '1,234', '8,000', '9,999']);
  assert.deepEqual([1234, 1200, 9990, 9999].map((n) => norm(ko.approx(n, 2))), ['1,200', '1,200', '1만', '1만']); // 어림값의 유효숫자는 지킨다
  assert.equal(norm(ko.approx(1234)), '1,230'); assert.equal(norm(ko.compactLong(1200)), '1,200');
  assert.deepEqual([999, 10_000, 12_345, 145e8].map((n) => norm(ko.compact(n))), ['999', '1만', '1.2만', '145억']);
  assert.doesNotMatch(ja.compact(1500), /千/);
  assert.equal(norm(en.compact(1200)), '1.2K'); assert.equal(norm(en.approx(1234, 2)), '1.2K'); // 천 걸음의 언어는 그대로
});

test('달러 금액: 오른쪽에서 왼쪽으로 쓰는 글에서도 기호와 숫자가 뒤집히지 않는다', () => {
  const ar = makeFormat('ar', { distance: 'km' }), en = makeFormat('en-US', { distance: 'km' });
  for (const text of [ar.usd(1582), ar.usd(4.25), ar.usdTick(600_000)]) {
    assert.match(text, /^\u2066[^\u200e\u200f\u061c\u2066\u2069]+\u2069$/, JSON.stringify(text)); // 한 덩이로 격리하고, 안에는 방향 문자가 없다
    assert.match(text, /^\u2066\$/);
  }
  assert.deepEqual([0, 0.02, 2.5, 600, 600_000].map(en.usdTick), ['$0', '$0.02', '$2.50', '$600', '$600K']);
  assert.equal(en.usd(1582), '$1,582'); assert.equal(en.usd(4.25), '$4.25');
});

test('단위 설정이 다른 포맷터는 따로 캐시된다', () => {
  const km = makeFormat('en-US', { distance: 'km' }), mi = makeFormat('en-US', { distance: 'mi' });
  assert.notEqual(km, mi);
  assert.equal(makeFormat('en-US', { distance: 'km' }), km);
  assert.equal(makeFormat('en-US'), km);
  assert.equal(km.distanceUnit, 'km'); assert.equal(mi.distanceUnit, 'mi');
  assert.equal(norm(km.full(1234567)), '1,234,567');
  assert.equal(norm(km.compact(2_800_000_000)), '2.8B');
});
