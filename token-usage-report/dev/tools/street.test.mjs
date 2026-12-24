// street 레이어(동네)의 단위 테스트: 배치의 결정성, 줄이 지나는 길, 예산, 레이어 계약, 라벨의 문구.
import test, { before } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { generateI18n, slotsOf } from './i18n-gen.mjs';
import { HUMAN } from '../src/data/world.js';
import { FACTS } from '../src/data/facts.js';
import { YARD } from '../src/scene/home.house.js';
import { DETAIL_RADIUS, FAR_RADIUS, GRID, LOT, PARK, blockRect, neighbourhood, planNeighbourhood, townDensity } from '../src/scene/street.plan.js';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const strings = (lang) => JSON.parse(readFileSync(join(root, 'src/i18n', lang, 'street.json'), 'utf8'));
const fmt = { distance: (m) => `${m} m`, full: (n) => String(n), approx: (n) => String(n), duration: (s) => `${s} s` };
const fakeApp = () => ({ engine: { layers: { fade: (m) => m } }, t: (k) => k, fmt, bus: { on: () => () => {} }, reducedMotion: false });
const frameAt = (log, mode = 'explore', opacity = 1) => ({ time: 0, view: { log }, opacity, mode, story: null, size: { w: 1440, h: 900 }, camera: { quaternion: { x: 0, y: 0, z: 0, w: 1 } } });
// 집이 땅에서 차지하는 네모 (용마루 방향에 따라 w 가 x 쪽이거나 z 쪽이다)
const footprint = (h) => (h.ridge === 'x' ? { hx: h.w / 2, hz: h.d / 2 } : { hx: h.d / 2, hz: h.w / 2 });
let layer;
before(async () => { generateI18n(root); layer = (await import('../src/scene/street.js')).createLayer(fakeApp()); });

test('배치는 순수 함수다: 두 번 계산해도 같고, 기본 배치는 한 번만 만든다', () => {
  const a = planNeighbourhood(), b = planNeighbourhood();
  assert.deepEqual(a, b);
  assert.equal(neighbourhood(), neighbourhood());
  assert.deepEqual(neighbourhood(), a);
});

test('격자: 우리 마당과 길은 HUMAN 과 맞고, 블록은 겹치지 않는다', () => {
  assert.equal(LOT.w, HUMAN.yard.w); assert.equal(LOT.d, HUMAN.yard.d);
  assert.equal(GRID.road, HUMAN.street.width);
  const home = blockRect(false, 0, 0);
  // 우리 대지는 블록 앞줄(남쪽)의 가운데 칸
  assert.equal(home.x0 + LOT.ours * LOT.w, YARD.x0); assert.equal(home.z1, YARD.z1);
  // 블록 남쪽에 풀밭 띠와 길이 있고, 길의 한가운데가 HUMAN.street.z
  assert.equal(home.z1 + GRID.vergeZ / 1 + 0, home.z1 + GRID.vergeZ);
  const south = blockRect(false, 0, 1);
  assert.equal((home.z1 + south.z0) / 2, HUMAN.street.z, '길의 중심선');
  assert.ok(south.z0 - home.z1 >= HUMAN.street.width, '블록 사이에 길이 들어간다');
  const { blocks } = neighbourhood();
  for (let i = 0; i < blocks.length; i++) for (let j = i + 1; j < blocks.length; j++) {
    const p = blocks[i], q = blocks[j];
    assert.ok(p.x1 <= q.x0 || q.x1 <= p.x0 || p.z1 <= q.z0 || q.z1 <= p.z0, `블록 ${p.key} 와 ${q.key} 가 겹친다`);
  }
});

test('줄(+X, z=0)이 지나는 길: 집도 나무도 가로등도 줄 위에 서지 않는다', () => {
  const plan = neighbourhood();
  for (const h of plan.houses) {
    const f = footprint(h);
    // 우리 대지와 공원에는 이웃집이 없다
    assert.ok(!(h.x + f.hx > YARD.x0 && h.x - f.hx < PARK.x1 && h.z + f.hz > YARD.z0 && h.z - f.hz < YARD.z1), `집 (${h.x}, ${h.z}) 이 우리 마당이나 공원에 있다`);
    if (h.x + f.hx > 0) assert.ok(Math.abs(h.z) - f.hz > 4, `집 (${h.x}, ${h.z}) 이 줄에 닿는다`);
    assert.ok(h.dist <= DETAIL_RADIUS + 120);
  }
  for (const t of [...plan.trees, ...plan.park.trees]) if (t.x > YARD.x1 - 1) assert.ok(Math.abs(t.z) > Math.min(t.r, 2.5), `나무 (${t.x}, ${t.z}) 가 줄 위에 있다`);
  for (const l of [...plan.lamps, ...plan.park.lamps]) if (l.x > 0) assert.ok(Math.abs(l.z) > 1.5, `가로등 (${l.x}, ${l.z}) 이 줄 위에 있다`);
  // 공원: 마당 문에서 이어지고, 줄이 문에서 문으로 가로지른다
  assert.equal(PARK.x0, YARD.x1); assert.ok(PARK.z0 < 0 && PARK.z1 > 0);
  assert.ok(plan.park.gates.some((g) => Math.abs(g.x - PARK.x0) < 1e-9 && Math.abs(g.z) < 1e-9), '서쪽 문이 줄 위');
  assert.ok(plan.park.gates.some((g) => Math.abs(g.x - PARK.x1) < 1e-9 && Math.abs(g.z) < 1e-9), '동쪽 문이 줄 위');
  // 공원을 나서면 줄은 길 한가운데를 따라간다 (동쪽 격자는 길이 z=0 에 오도록 어긋나 있다)
  const north = blockRect(true, 0, -1), southBlock = blockRect(true, 0, 0);
  assert.equal((north.z1 + southBlock.z0) / 2, 0); assert.ok(southBlock.x0 >= GRID.seamX);
});

test('동네의 크기: 가운데는 촘촘하고 바깥은 성기며, 수가 예산 안이다', () => {
  const plan = neighbourhood();
  assert.ok(townDensity(0, 0) > 0.9);
  for (let a = 0; a < 6; a++) assert.ok(townDensity(Math.cos(a) * FAR_RADIUS * 1.2, Math.sin(a) * FAR_RADIUS * 1.2) < 0.5, '먼 곳은 성기다');
  assert.ok(plan.houses.length > 600 && plan.houses.length < 2500, `집 ${plan.houses.length}`);
  assert.ok(plan.lamps.length > 300 && plan.lamps.length < 2500, `가로등 ${plan.lamps.length}`);
  assert.ok(plan.trees.length > 1000 && plan.trees.length < 8000, `나무 ${plan.trees.length}`);
  assert.ok(plan.farLights.length > 2000 && plan.farLights.length < 20000, `먼 불빛 ${plan.farLights.length}`);
  for (const p of plan.farLights) assert.ok(Math.hypot(p.x, p.z) > DETAIL_RADIUS - 200 && Math.hypot(p.x, p.z) < FAR_RADIUS + 200);
  // 집 가까이: 길 건너와 양옆에 이웃이 있다
  assert.ok(plan.houses.filter((h) => h.dist < 80).length >= 4, '가까운 이웃');
  assert.ok(plan.lamps.some((l) => l.dist < 40), '집 앞 가로등');
});

test('레이어 계약: 범위 · 예산 · 재질', () => {
  assert.equal(layer.id, 'street'); assert.equal(layer.unitLog, 2);
  const [a, b, c, d] = layer.range;
  assert.deepEqual([a, d], [1.5, 3.2], '범위 (SPEC 5.3 의 표)'); assert.ok(a < b && b < c && c < d);
  for (const p of layer.poses) assert.ok(p.log >= a && p.log <= d);
  let draws = 0, points = 0, tris = 0, lineVerts = 0;
  layer.object.traverse((o) => {
    if (!o.geometry) return;
    draws++; assert.ok(o.renderOrder >= -100 && o.renderOrder <= 100); assert.equal(o.material.transparent, true);
    const pos = o.geometry.attributes.position, n = pos.count;
    for (let i = 0; i < pos.array.length; i += 997) assert.ok(Number.isFinite(pos.array[i]));
    if (o.isPoints) points += n; else if (o.isMesh) tris += (o.geometry.index ? o.geometry.index.count : n) / 3; else lineVerts += n;
  });
  assert.ok(draws <= 10, `그리기 호출 ${draws}`);
  assert.ok(points <= 42000, `점 ${points}`);
  assert.ok(tris <= 110000, `삼각형 ${tris}`);
  assert.ok(lineVerts <= 90000, `선 꼭짓점 ${lineVerts}`);
  assert.equal(layer.animated, undefined, '움직이지 않는 레이어');
});

test('update: 창의 점은 멀어질 때만 나타나고, 스러지는 동안에는 깊이를 쓰지 않는다', () => {
  let near = null, writers = 0;
  layer.object.traverse((o) => { if (o.isPoints && o.renderOrder === -28) near = o; });
  const fade = (log) => { layer.update(frameAt(log)); return near.material.userData.fadeBase; };
  assert.equal(fade(1.6), 0); assert.equal(fade(3), 1);
  let last = 0;
  for (let log = 1.5; log <= 3.2; log += 0.05) { const f = fade(log); assert.ok(f >= last && f >= 0 && f <= 1); last = f; }
  // 세로 화면에서는 점이 작아진다 (가로 화면의 크기를 넘지 않는다)
  const sizes = () => { const out = []; layer.object.traverse((o) => { if (o.isPoints) out.push(o.material.size); }); return out; };
  layer.update(frameAt(2.3)); const wide = sizes();
  layer.update({ ...frameAt(2.3), size: { w: 390, h: 844 } }); const tall = sizes();
  for (let i = 0; i < wide.length; i++) assert.ok(tall[i] < wide[i] && tall[i] >= wide[i] * 0.5);
  layer.update(frameAt(1.5, 'explore', 0.2));
  layer.object.traverse((o) => { if (o.geometry && o.material.depthWrite) writers++; });
  assert.equal(writers, 0);
});

test('라벨: 같은 객체, 거리에 맞는 숫자, en · ko 문구의 빈칸', async () => {
  const en = strings('en'), ko = strings('ko'), perToken = FACTS.metresPerToken.value;
  assert.deepEqual(Object.keys(en).sort(), Object.keys(ko).sort());
  for (const key of Object.keys(en)) assert.deepEqual([...slotsOf(en[key])].sort(), [...slotsOf(ko[key])].sort(), `${key} 의 빈칸`);
  const list = layer.labels(frameAt(2.3));
  assert.equal(layer.labels(frameAt(2.4)), list);
  assert.ok(list.length <= 6, '라벨은 몇 개만');
  for (const l of list) {
    assert.match(l.id, /^street:/);
    for (const v of l.pos) assert.ok(Number.isFinite(v));
    assert.ok(en[l.fact.key] && ko[l.fact.key], `${l.id} 의 사실 문구`);
    for (const slot of slotsOf(en[l.fact.key])) assert.ok(l.fact.vars[slot], `${l.fact.key} 의 {${slot}}`);
    assert.ok(l.fact.source);
  }
  const by = Object.fromEntries(list.map((l) => [l.id, l]));
  assert.equal(by['street:street'].fact.vars.tokens, String(LOT.w / perToken));
  assert.equal(by['street:park'].fact.vars.distance, `${PARK.x1 - PARK.x0} m`);
  assert.equal(by['street:park'].fact.vars.tokens, String(Math.round((PARK.x1 - PARK.x0) / perToken)));
  // 줄이 지나는 곳의 라벨: 위치(레이어 단위 = 100 m)와 숫자가 같은 거리를 말한다 (큰길의 표시는 줄 옆 길가에 있다)
  assert.ok(Math.abs(by['street:road'].pos[0] * 100 - GRID.seamX) < 1e-9 && by['street:road'].pos[2] > 0 && by['street:road'].pos[2] * 100 <= GRID.road);
  assert.equal(by['street:road'].fact.vars.distance, `${GRID.seamX} m`);
  const walk = by['street:walk'], m = walk.pos[0] * 100;
  assert.ok(Math.abs(m - 400) < 1e-6 && walk.pos[2] === 0, '걸어서 5분 = 400 m');
  assert.equal(walk.fact.vars.tokens, String(Math.round(m / perToken)));
  assert.equal(walk.fact.vars.duration, '300 s');
  // 스토리에서는 공원과 걸어서 5분만, 멀리서는 집 둘레의 이름을 거둔다
  const shown = (log, mode) => layer.labels(frameAt(log, mode)).filter((l) => (l.opacity ?? 1) > 0).map((l) => l.id).sort();
  assert.deepEqual(shown(2.3, 'story'), ['street:park', 'street:walk']);
  assert.deepEqual(shown(2.45, 'explore'), ['street:park', 'street:road', 'street:street', 'street:walk']);
  assert.deepEqual(shown(1.55, 'explore'), ['street:park', 'street:road', 'street:street', 'street:walk']);
  assert.deepEqual(shown(2.9, 'explore'), ['street:walk']);
  // 내 줄이 닿지 않은 곳은 가리키지 않는다
  const app = { ...fakeApp(), journey: { reach: { m: 0 } } }, short = (await import('../src/scene/street.js')).createLayer(app);
  const reached = (reach, mode) => { app.journey.reach.m = reach; return short.labels(frameAt(2.45, mode)).filter((x) => (x.opacity ?? 1) > 0).map((x) => x.id).sort(); };
  assert.deepEqual(reached(0, 'explore'), ['street:park', 'street:street']);
  assert.deepEqual(reached(GRID.seamX, 'explore'), ['street:park', 'street:road', 'street:street']);
  assert.deepEqual(reached(399, 'story'), ['street:park']);
  assert.deepEqual(reached(400, 'story'), ['street:park', 'street:walk']);
});
