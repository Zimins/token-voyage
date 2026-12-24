// 별 레이어의 목록 점검: 방향(적경·적위 → 좌표계 ②)을 서로 독립인 값(별 사이의 각거리, 은위, 황위)에 맞춰 보고, 거리·이름·문자열이 맞는지 본다.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { AU, GALAXY, LIGHT_YEAR, equatorialToLocal } from '../src/data/world.js';
import { eccentricAnomaly, orbitFrom, pointOnOrbit } from '../src/scene/solar.ephemeris.js';
import { NEAREST_COUNT, OORT, PARSEC, SEDNA, STARS, starLook } from '../src/scene/stars.catalogue.js';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const json = (path) => JSON.parse(readFileSync(join(root, path), 'utf8'));
const by = Object.fromEntries(STARS.map((s) => [s.id, s]));
const dir = (id) => equatorialToLocal(by[id].ra, by[id].dec);
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const deg = (x) => (x * 180) / Math.PI;

test('목록의 모양: 겹치지 않는 id, 범위 안의 좌표, 가까운 순서', () => {
  assert.equal(new Set(STARS.map((s) => s.id)).size, STARS.length);
  assert.ok(STARS.length >= 60 && STARS.length <= 90);
  for (const s of STARS) assert.ok(s.ra >= 0 && s.ra < 24 && s.dec >= -90 && s.dec <= 90 && s.ly > 4 && s.ly < 3000 && s.type.length > 0, s.id);
  assert.equal(STARS[0].id, 'proxima'); assert.equal(STARS[0].ly, 4.2465);
  assert.equal(NEAREST_COUNT, 56, '알타이르(16.7광년)까지의 가까운 계');
  for (const id of ['scr1845', 'denis1048', 'ugps0722', 'denis0255', 'gliese682']) assert.ok(STARS.findIndex((x) => x.id === id) < NEAREST_COUNT, id); // RECONS 목록 뒤에 거리가 다시 재어진 계
  const near = STARS.slice(0, NEAREST_COUNT);
  assert.ok(near.every((s) => s.ly <= 16.8));
  for (let i = 1; i < near.length; i++) assert.ok(near[i].ly >= near[i - 1].ly - 0.05, `${near[i].id} 의 순서`);
  assert.ok(STARS.slice(NEAREST_COUNT).every((s) => s.ly > 16.8));
});

test('별 사이의 각거리가 알려진 값과 맞는다', () => {
  const sep = (a, b) => deg(Math.acos(Math.min(1, dot(dir(a), dir(b)))));
  for (const [a, b, want] of [['alphaCentauri', 'proxima', 2.18], ['sirius', 'procyon', 25.7], ['betelgeuse', 'rigel', 18.6], ['vega', 'altair', 34.2], ['vega', 'deneb', 23.8], ['altair', 'deneb', 38.0], ['castor', 'pollux', 4.5], ['pleiades', 'aldebaran', 13.7], ['arcturus', 'spica', 32.8]]) {
    assert.ok(Math.abs(sep(a, b) - want) < 0.15, `${a}–${b}: ${sep(a, b)}° (기대 ${want}°)`);
  }
});

test('은위와 황위가 알려진 값과 맞는다: 별이 뒷배경의 은하수 띠 · 황도와 같은 틀에 놓인다', () => {
  for (const [id, b] of [['deneb', 2.0], ['sirius', -8.9], ['vega', 19.2], ['arcturus', 69.1], ['alphaCentauri', -0.7], ['canopus', -25.3], ['achernar', -58.8], ['fomalhaut', -64.9], ['spica', 50.8], ['capella', 4.6], ['betelgeuse', -9.0], ['polaris', 26.5], ['antares', 15.1], ['barnard', 14.1]]) {
    const got = deg(Math.asin(dot(dir(id), GALAXY.northDir)));
    assert.ok(Math.abs(got - b) < 0.2, `${id} 은위 ${got}° (기대 ${b}°)`);
  }
  for (const [id, b] of [['regulus', 0.46], ['spica', -2.05], ['aldebaran', -5.47], ['antares', -4.57], ['pollux', 6.68], ['sirius', -39.6], ['vega', 61.7], ['polaris', 66.1]]) {
    const got = deg(Math.asin(dir(id)[1]));
    assert.ok(Math.abs(got - b) < 0.1, `${id} 황위 ${got}° (기대 ${b}°)`);
  }
  assert.ok(dir('polaris')[1] > 0.9 && by.polaris.dec > 89);
});

test('분광형의 색과 크기', () => {
  const rgb = (hex) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
  const m = rgb(starLook('M4V').color), a = rgb(starLook('A1V').color);
  assert.ok(m[0] > m[2] + 60, '적색왜성은 붉다'); assert.ok(a[2] >= a[0], 'A형은 푸르스름하다');
  assert.ok(starLook('M1Ia').size > starLook('K0III').size && starLook('K0III').size > starLook('G2V').size && starLook('G2V').size > starLook('M5.5V').size);
  for (const s of STARS) { const look = starLook(s.type); assert.ok(/^#[0-9a-f]{6}$/.test(look.color) && look.size >= 9 && look.size <= 28, s.id); }
});

test('눈금과 바깥 구조: 파섹, 오르트 구름, 세드나', () => {
  assert.ok(Math.abs(PARSEC / ((648000 / Math.PI) * AU) - 1) < 1e-9, '1 pc = 648 000/π AU');
  assert.ok(Math.abs(PARSEC / LIGHT_YEAR - 3.2616) < 1e-3);
  assert.ok(Math.abs((OORT.outer * AU) / LIGHT_YEAR - 1.58) < 0.01 && OORT.inner < OORT.innerEdgeOuter && OORT.innerEdgeOuter < OORT.outer);
  assert.ok(OORT.outer * AU < by.proxima.ly * LIGHT_YEAR / 2, '오르트 구름은 가장 가까운 별까지의 절반에 못 미친다');
  const o = orbitFrom(SEDNA.a, SEDNA.e, SEDNA.i, SEDNA.node, SEDNA.peri, SEDNA.M);
  assert.ok(Math.abs(o.q - 76.1) < 0.5 && Math.abs(o.Q - 936) < 5);
  const now = Math.hypot(...pointOnOrbit(o, eccentricAnomaly(o.M, o.e)));
  assert.ok(now > 78 && now < 90, `세드나의 지금 거리 ${now} AU`);
  assert.ok(Math.abs(SEDNA.a ** 1.5 / SEDNA.periodYears - 1) < 0.01, '주기 = a^1.5 년');
  // 설명에 쓰는 수: 프록시마까지 보이저 1호의 속력(약 3.57 AU/년)으로 약 75 000년
  assert.ok(Math.abs((by.proxima.ly * LIGHT_YEAR) / AU / 3.57 / 75000 - 1) < 0.03);
});

test('문자열: 이름표가 붙는 별의 이름과 설명이 en · ko 에 모두 있다', () => {
  const en = json('src/i18n/en/stars.json'), ko = json('src/i18n/ko/stars.json');
  assert.deepEqual(Object.keys(en).sort(), Object.keys(ko).sort());
  const labelled = STARS.filter((s) => s.priority > 0);
  assert.ok(labelled.length >= 25 && labelled.length <= 40);
  for (const s of labelled) assert.ok(en[`stars.${s.id}`] && ko[`stars.${s.id}`], s.id);
  for (const key of ['sun', 'oort', 'sedna', 'scale.pc', 'sub.sun', 'sub.about', 'sub.oort', 'sub.sedna', 'fact.sun', 'fact.star', 'fact.starAbout', 'fact.oort', 'fact.sedna', 'fact.lightYear', 'fact.parsec']) assert.ok(en[`stars.${key}`] && ko[`stars.${key}`], key);
  // 별마다의 설명은 그 별이 목록에 있고 이름표가 붙을 때만 쓴다
  for (const key of Object.keys(en).filter((k) => k.startsWith('stars.fact.'))) {
    const id = key.slice('stars.fact.'.length);
    if (!['sun', 'star', 'starAbout', 'oort', 'sedna', 'lightYear', 'parsec'].includes(id)) assert.ok(by[id]?.priority > 0, key);
  }
  // 성단·성운과 거리가 불확실한 별은 일반 문장("분광형")을 쓰지 않는다
  for (const s of labelled) if (s.type === 'cluster' || s.type === 'nebula') assert.ok(en[`stars.fact.${s.id}`], `${s.id} 는 자기 설명이 있어야 한다`);
});

test('검증에서 고친 문장과 이름표 넘겨받기가 그대로다', () => {
  const en = json('src/i18n/en/stars.json'), ko = json('src/i18n/ko/stars.json');
  assert.match(en['stars.fact.hyades'], /open star cluster/); assert.match(ko['stars.fact.hyades'], /산개 성단/);       // 가장 가까운 "성단"은 큰곰자리 운동성단이라는 반론이 있다
  assert.doesNotMatch(en['stars.fact.sedna'], /neither/); assert.doesNotMatch(ko['stars.fact.sedna'], /속하지 않/);          // NASA 는 세드나를 분리 천체로 분류한다
  const text = readFileSync(join(root, 'src/scene/stars.js'), 'utf8');
  // 태양 · 태양권 계면 · 보이저 이름표는 태양계 레이어의 것이 꺼진 바로 다음에 켠다(겹치면 둘로 보인다)
  assert.equal((text.match(/\[TAKEOVER, TAKEOVER, /g) ?? []).length, 3);
  assert.match(text, /const TAKEOVER = HANDOVER \+ 1e-4/);
  assert.match(text, /digits = s\.uncertain \? 2 : 3/);                                                               // 불확실한 거리는 두 자리
});
