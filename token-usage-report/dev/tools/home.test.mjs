// home 레이어(집과 마당)의 단위 테스트: 치수가 HUMAN 에서 오는지, 줄이 지나는 길이 열려 있는지, 레이어 계약, 라벨의 문구.
import test, { before } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { generateI18n, slotsOf } from './i18n-gen.mjs';
import { HUMAN } from '../src/data/world.js';
import { FACTS } from '../src/data/facts.js';
import { GATE, HOUSE, STUDY, YARD, YARD_TREES, addHome } from '../src/scene/home.house.js';
import { createContext, createSets } from '../src/scene/street.build.js';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const strings = (lang) => JSON.parse(readFileSync(join(root, 'src/i18n', lang, 'home.json'), 'utf8'));
const fmt = { distance: (m) => `${m} m`, full: (n) => String(n), approx: (n) => String(n), duration: (s) => `${s} s` };
const fakeApp = () => ({ engine: { layers: { fade: (m) => m } }, t: (k) => k, fmt, bus: { on: () => () => {} }, reducedMotion: false });
const frameAt = (log, mode = 'explore', opacity = 1) => ({ time: 0, view: { log }, opacity, mode, story: null, size: { w: 1440, h: 900 }, camera: { quaternion: { x: 0, y: 0, z: 0, w: 1 } } });
let layers;
before(async () => {
  generateI18n(root);
  layers = {};
  for (const id of ['desk', 'home', 'street']) layers[id] = (await import(`../src/scene/${id}.js`)).createLayer(fakeApp());
});

test('집 · 방 · 마당의 치수는 HUMAN 에서 온다', () => {
  const { house, room, yard, floorY } = HUMAN;
  assert.equal(HOUSE.x1 - HOUSE.x0, house.w); assert.equal(HOUSE.z1 - HOUSE.z0, house.d);
  assert.equal(HOUSE.top, floorY + house.wallH); assert.equal(HOUSE.ridgeY, floorY + house.ridgeH);
  assert.equal(YARD.x1 - YARD.x0, yard.w); assert.equal(YARD.z1 - YARD.z0, yard.d);
  assert.equal(STUDY.x1, room.cx + room.w / 2); assert.equal(STUDY.z0, room.cz - room.d / 2); assert.equal(STUDY.top, floorY + room.h);
  // 컴퓨터(원점)는 서재 안, 서재는 집 안, 집은 마당 안
  assert.ok(STUDY.x0 < 0 && STUDY.x1 > 0 && STUDY.z0 < 0 && STUDY.z1 > 0);
  assert.ok(STUDY.x0 >= HOUSE.x0 && STUDY.x1 <= HOUSE.x1 && STUDY.z0 >= HOUSE.z0 && STUDY.z1 <= HOUSE.z1);
  assert.ok(HOUSE.x0 > YARD.x0 && HOUSE.x1 < YARD.x1 && HOUSE.z0 > YARD.z0 && HOUSE.z1 < YARD.z1);
  // 현관은 길 쪽(남쪽) 벽에 있다
  assert.equal(HUMAN.door.z, HOUSE.z1); assert.ok(HUMAN.door.x > HOUSE.x0 && HUMAN.door.x < HOUSE.x1);
});

test('줄(+X, y=0, z=0)이 지나는 길: 마당 문은 줄 위에 있고, 나무와 단단한 물체가 줄을 막지 않는다', () => {
  assert.equal(GATE.x, YARD.x1);
  for (const t of YARD_TREES) {
    assert.ok(t.x > YARD.x0 && t.x < YARD.x1 && t.z > YARD.z0 && t.z < YARD.z1, '나무는 마당 안');
    assert.ok(Math.abs(t.z) > t.r + 0.5 || t.x < HOUSE.x0, `나무 (${t.x}, ${t.z}) 가 줄을 가린다`);
  }
  // 깊이를 쓰는 이웃집(단단한 면)은 줄 가까이에 없다: 줄은 깊이 검사를 하므로 가려지면 끊겨 보인다. 우리 집은 깊이를 쓰지 않는 껍질이다
  const S = createSets();
  addHome(createContext(S), { interior: true, leaves: 1 });
  assert.equal(S.solid.pos.length, 0, '우리 집과 마당에는 깊이를 쓰는 면이 없다');
  let solid = null;
  layers.home.object.traverse((o) => { if (o.isMesh && o.renderOrder === -90) solid = o; });
  const pos = solid.geometry.attributes.position.array, idx = solid.geometry.index.array;
  assert.ok(idx.length > 0, '이웃집이 있다');
  let blocked = 0;
  for (let i = 0; i < idx.length; i += 3) {
    const a = idx[i] * 3, b = idx[i + 1] * 3, c = idx[i + 2] * 3;
    const lo = (k) => Math.min(pos[a + k], pos[b + k], pos[c + k]), hi = (k) => Math.max(pos[a + k], pos[b + k], pos[c + k]);
    if (hi(0) > 0 && lo(1) < 1 && hi(1) > -1 && lo(2) < 4 && hi(2) > -4) blocked++;
  }
  assert.equal(blocked, 0, '줄 둘레의 단단한 면');
});

test('지오메트리: 두 번 만들어도 같고 값이 유한하다', () => {
  const build = () => { const S = createSets(); addHome(createContext(S), { interior: true, leaves: 1 }); return S; };
  const a = build(), b = build();
  for (const name of ['ground', 'shell', 'glow', 'lines', 'leaves', 'lights']) {
    assert.deepEqual(a[name].pos, b[name].pos, `${name} 위치`); assert.deepEqual(a[name].col, b[name].col, `${name} 색`);
    assert.ok(a[name].pos.length > 0, `${name} 이 비어 있지 않다`);
    for (const v of a[name].pos) assert.ok(Number.isFinite(v), `${name} 위치가 유한`);
    for (let i = 0; i < a[name].col.length; i++) assert.ok(Number.isFinite(a[name].col[i]) && a[name].col[i] >= 0, `${name} 색이 유한`);
    for (let i = 3; i < a[name].col.length; i += 4) assert.ok(a[name].col[i] <= 1.0001, `${name} 알파 ≤ 1`);
  }
});

test('레이어 계약: 범위 · 이웃과의 교차 페이드 · 예산', () => {
  const { desk, home, street } = layers;
  assert.equal(home.id, 'home'); assert.equal(home.unitLog, 1);
  const [a, b, c, d] = home.range;
  assert.deepEqual([a, d], [0.5, 1.7], '범위 (SPEC 5.3 의 표)'); assert.ok(a < b && b < c && c < d);
  // 사라지는 구간과 나타나는 구간이 같아야 두 레이어의 투명도 합이 1 이다 (가운데가 비거나 겹쳐 뿌옇지 않게)
  assert.deepEqual(desk.range.slice(2), home.range.slice(0, 2), 'desk → home');
  assert.deepEqual(home.range.slice(2), street.range.slice(0, 2), 'home → street');
  for (const p of home.poses) assert.ok(p.log >= a && p.log <= d);
  let draws = 0, points = 0, tris = 0;
  home.object.traverse((o) => {
    if (!o.geometry) return;
    draws++; assert.ok(o.renderOrder >= -100 && o.renderOrder <= 100); assert.equal(o.material.transparent, true);
    const n = o.geometry.attributes.position.count;
    if (o.isPoints) points += n; else if (o.isMesh) tris += (o.geometry.index ? o.geometry.index.count : n) / 3;
  });
  assert.ok(draws <= 20, `그리기 호출 ${draws}`);
  assert.ok(points <= 25000, `점 ${points}`);
  assert.ok(tris <= 80000, `삼각형 ${tris}`);
  assert.equal(home.animated, undefined, '움직이지 않는 레이어');
});

test('update: 스러지는 동안에는 깊이를 쓰지 않는다', () => {
  const { home } = layers;
  const writers = () => { let n = 0; home.object.traverse((o) => { if (o.geometry && o.material.depthWrite) n++; }); return n; };
  home.update(frameAt(1.2, 'explore', 1)); const full = writers();
  home.update(frameAt(0.6, 'explore', 0.2)); const faint = writers();
  assert.ok(full >= 1 && faint === 0, `깊이를 쓰는 재질 ${full} → ${faint}`);
});

test('라벨: 같은 객체, 거리에 맞는 숫자, en · ko 문구의 빈칸', async () => {
  const { home } = layers, en = strings('en'), ko = strings('ko');
  assert.deepEqual(Object.keys(en).sort(), Object.keys(ko).sort());
  for (const key of Object.keys(en)) assert.deepEqual([...slotsOf(en[key])].sort(), [...slotsOf(ko[key])].sort(), `${key} 의 빈칸`);
  const list = home.labels(frameAt(1.2));
  assert.equal(home.labels(frameAt(1.3)), list);
  for (const l of list) {
    assert.match(l.id, /^home:/);
    assert.ok(en[l.fact.key] && ko[l.fact.key], `${l.id} 의 사실 문구`);
    for (const slot of slotsOf(en[l.fact.key])) assert.ok(l.fact.vars[slot], `${l.fact.key} 의 {${slot}}`);
    assert.ok(l.fact.source);
  }
  const by = Object.fromEntries(list.map((l) => [l.id, l]));
  // 줄이 지나는 곳의 라벨: 표시는 줄 바로 옆 땅 위에 있고(레이어 단위 = 10 m), 숫자는 줄을 따라 잰 같은 거리를 말한다
  for (const [id, m] of [['home:wall', HOUSE.x1], ['home:gate', GATE.x]]) {
    const l = by[id];
    assert.ok(Math.abs(l.pos[0] * 10 - m) < 1e-9 && Math.abs(l.pos[1] * 10 - HUMAN.floorY) < 1e-9 && l.pos[2] > 0 && l.pos[2] * 10 <= 2, `${id} 는 줄 옆 ${m} m`);
    assert.equal(l.fact.vars.distance, `${m} m`);
    assert.equal(l.fact.vars.tokens, String(Math.round(m / FACTS.metresPerToken.value)));
    assert.equal(l.fact.vars.pages, String(((m / FACTS.metresPerToken.value) * FACTS.wordsPerToken.value) / FACTS.wordsPerPage.value));
  }
  assert.equal(by['home:home'].fact.vars.width, `${HUMAN.house.w} m`);
  const story = home.labels(frameAt(1.2, 'story')).filter((l) => (l.opacity ?? 1) > 0);
  assert.deepEqual(story.map((l) => l.id), ['home:home']);
  // 내 줄이 닿지 않은 곳은 가리키지 않는다
  const app = { ...fakeApp(), journey: { reach: { m: 0 } } }, short = (await import('../src/scene/home.js')).createLayer(app);
  const shown = (reach) => { app.journey.reach.m = reach; return short.labels(frameAt(1.2)).filter((l) => (l.opacity ?? 1) > 0).map((l) => l.id); };
  assert.deepEqual(shown(0), ['home:home']);
  assert.deepEqual(shown(HOUSE.x1), ['home:home', 'home:wall']);
  assert.deepEqual(shown(GATE.x), ['home:home', 'home:wall', 'home:gate']);
});
