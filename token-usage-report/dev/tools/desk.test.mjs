// desk 레이어(책상)의 단위 테스트: 글자 아틀라스, 지오메트리의 결정성과 크기, 레이어 계약, 라벨의 문구.
import test, { before } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { generateI18n, slotsOf } from './i18n-gen.mjs';
import { HUMAN } from '../src/data/world.js';
import { GLYPH_COUNT, glyphBits, glyphUv } from '../src/scene/desk.glyphs.js';
import { DESK, LAPTOP, LAMP, lightAt, screenPoint } from '../src/scene/desk.light.js';
import { buildDesk } from '../src/scene/desk.props.js';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const strings = (lang) => JSON.parse(readFileSync(join(root, 'src/i18n', lang, 'desk.json'), 'utf8'));
// 재질을 그대로 돌려주는 가짜 app: 지오메트리와 라벨만 본다
const fakeApp = (over = {}) => ({ engine: { layers: { fade: (m) => m } }, t: (k) => k, fmt: new Proxy({}, { get: () => (n) => String(n) }), bus: { on: () => () => {} }, reducedMotion: false, ...over });
const frameAt = (time, log = 0, mode = 'explore') => ({ time, view: { log }, opacity: 1, mode, story: null, size: { w: 1440, h: 900 }, camera: { quaternion: { x: 0, y: 0, z: 0, w: 1 } } });
let createLayer;
before(async () => { generateI18n(root); ({ createLayer } = await import('../src/scene/desk.js')); });

test('글자 아틀라스: 글자마다 3×5 점이 있고 서로 다른 모양이 충분하다', () => {
  const seen = new Set();
  for (let n = 0; n < GLYPH_COUNT; n++) {
    const bits = glyphBits(n), uv = glyphUv(n);
    assert.ok(Number.isInteger(bits) && bits > 0 && bits < 1 << 15, `글자 ${n} 의 점`);
    for (const v of uv) assert.ok(v >= 0 && v <= 1);
    assert.ok(uv[2] > uv[0] && uv[3] > uv[1]);
    seen.add(bits);
  }
  assert.ok(seen.size > GLYPH_COUNT * 0.6, `서로 다른 글자 ${seen.size}`);
});

test('책상 치수는 HUMAN 에서 오고, 노트북은 책상 위에, 줄의 시작(원점)은 경첩 위에 있다', () => {
  assert.equal(DESK.x1 - DESK.x0, HUMAN.desk.w); assert.equal(DESK.z1 - DESK.z0, HUMAN.desk.d); assert.equal(DESK.floor, HUMAN.floorY);
  assert.ok(DESK.x0 < -LAPTOP.w / 2 && DESK.x1 > LAPTOP.w / 2 && DESK.z0 < LAPTOP.back && DESK.z1 > LAPTOP.d);
  const foot = screenPoint(0, 0), top = screenPoint(0, LAPTOP.sh);
  assert.ok(Math.abs(foot[0]) < 1e-9 && Math.abs(foot[2]) < 0.02 && foot[1] < 0.03, '화면 아래 끝이 원점 가까이');
  assert.ok(top[1] > 0.15 && top[2] < 0, '화면은 뒤로 젖혀 있다');
  for (const p of [LAMP.base, LAMP.aim]) assert.ok(p[0] > DESK.x0 && p[0] < DESK.x1 && p[2] > DESK.z0 && p[2] < DESK.z1, '등과 빛웅덩이는 책상 위');
});

test('구운 빛: 등 아래가 가장 밝고, 값은 유한하며 음수가 아니다', () => {
  const pool = lightAt(LAMP.aim[0], 0, LAMP.aim[2], 0, 1, 0, [0, 0, 0]), far = lightAt(DESK.x1 - 0.05, 0, DESK.z1 - 0.05, 0, 1, 0, [0, 0, 0]);
  for (const c of [...pool, ...far]) assert.ok(Number.isFinite(c) && c >= 0);
  assert.ok(pool[0] > far[0] * 4, `빛웅덩이 ${pool[0]} 대 책상 끝 ${far[0]}`);
  assert.ok(pool[0] > pool[2], '등 빛은 따뜻하다');
});

test('지오메트리: 두 번 만들어도 같고(결정성), 값이 유한하며, 가벼운 판이 더 작다', () => {
  const a = buildDesk(), b = buildDesk(), lite = buildDesk({ lite: true });
  let full = 0, small = 0;
  for (const [name, set] of Object.entries(a.sets)) {
    assert.deepEqual(set.pos, b.sets[name].pos, `${name} 위치`); assert.deepEqual(set.col, b.sets[name].col, `${name} 색`);
    assert.equal(set.pos.length % 3, 0); assert.equal(set.col.length / 4, set.pos.length / 3, `${name}: 꼭짓점마다 색`);
    for (const v of set.pos) assert.ok(Number.isFinite(v), `${name} 위치가 유한`);
    for (let i = 0; i < set.col.length; i++) assert.ok(Number.isFinite(set.col[i]) && set.col[i] >= 0, `${name} 색이 유한`);
    for (let i = 3; i < set.col.length; i += 4) assert.ok(set.col[i] <= 1, `${name} 알파 ≤ 1`);
    full += set.pos.length / 3; small += lite.sets[name].pos.length / 3;
  }
  assert.ok(full < 60000, `꼭짓점 ${full}`);
  assert.ok(small < full * 0.85, `가벼운 판 ${small} / ${full}`);
  for (const name of ["floorLines", "glyphs", "steam"]) assert.equal(lite.sets[name].pos.length, 0, `가벼운 판에는 ${name} 이 없다`);
  assert.deepEqual(a.info.stream.chars, b.info.stream.chars);
  assert.ok(a.info.stream.chars > 40, '치는 글자 수');
});

test('레이어 계약: 범위 · 자세 · 그리기 호출 수', () => {
  const layer = createLayer(fakeApp());
  assert.equal(layer.id, 'desk'); assert.equal(layer.unitLog, 0);
  const [a, b, c, d] = layer.range;
  assert.deepEqual([a, d], [-0.5, 1], '범위 (SPEC 5.3 의 표)'); assert.ok(a <= b && b < c && c < d);
  for (const p of layer.poses) assert.ok(p.log >= a && p.log <= d, '자세는 범위 안');
  let draws = 0;
  layer.object.traverse((o) => { if (o.geometry) { draws++; assert.ok(o.renderOrder >= -100 && o.renderOrder <= 100); assert.equal(o.material.transparent, true); } });
  assert.ok(draws <= 16, `그리기 호출 ${draws}`);
  assert.equal(typeof layer.animated, 'function');
  assert.equal(layer.animated(), true);
  assert.equal(createLayer(fakeApp({ reducedMotion: true })).animated(), false);
});

test('update 는 시간만의 함수다: 어떤 순서로 불러도 같은 시각이면 같은 모습', () => {
  const layer = createLayer(fakeApp());
  const snap = () => { const out = []; layer.object.traverse((o) => { out.push(o.visible, o.position.x, o.position.y, o.position.z); if (o.geometry) out.push(o.geometry.drawRange.start, o.geometry.drawRange.count, o.material.userData.fadeBase ?? -1, o.material.depthWrite); }); return out; };
  layer.update(frameAt(3.21)); const first = snap();
  for (const t of [0, 17.5, 100.25, 4000]) layer.update(frameAt(t));
  layer.update(frameAt(3.21));
  assert.deepEqual(snap(), first);
  layer.update(frameAt(0.4)); const early = snap();
  assert.notDeepEqual(early, first, '글자가 쳐지는 동안 모습이 달라진다');
});

test('줄이는 움직임: 시간이 흘러도 멈춰 있다', () => {
  const layer = createLayer(fakeApp({ reducedMotion: true }));
  const snap = () => { const out = []; layer.object.traverse((o) => { out.push(o.visible, o.position.y); if (o.geometry) out.push(o.geometry.drawRange.count, o.material.userData.fadeBase ?? -1); }); return out; };
  layer.update(frameAt(1)); const one = snap();
  layer.update(frameAt(7.3));
  assert.deepEqual(snap(), one);
});

test('라벨: 같은 객체를 돌려주고, 사실 문구의 빈칸이 en · ko 모두 채워진다', () => {
  const layer = createLayer(fakeApp()), en = strings('en'), ko = strings('ko');
  assert.deepEqual(Object.keys(en).sort(), Object.keys(ko).sort(), 'en 과 ko 의 키가 같다');
  for (const key of Object.keys(en)) assert.deepEqual([...slotsOf(en[key])].sort(), [...slotsOf(ko[key])].sort(), `${key} 의 빈칸`);
  const list = layer.labels(frameAt(0));
  assert.equal(layer.labels(frameAt(1)), list, '프레임마다 같은 배열');
  assert.equal(new Set(list.map((l) => l.id)).size, list.length);
  for (const l of list) {
    assert.match(l.id, /^desk:/); assert.equal(l.pos.length, 3);
    assert.ok(l.fact && en[l.fact.key] && ko[l.fact.key], `${l.id} 의 사실 문구`);
    for (const slot of slotsOf(en[l.fact.key])) assert.ok(slot in l.fact.vars, `${l.fact.key} 의 {${slot}}`);
    assert.ok(l.fact.source, `${l.id} 의 출처`);
  }
  // 스토리에서는 컴퓨터 하나만
  const story = layer.labels(frameAt(0, 0, 'story')).filter((l) => (l.opacity ?? 1) > 0);
  assert.deepEqual(story.map((l) => l.id), ['desk:computer']);
  // 책상 끝: 표시는 가장자리 위에 있고, 내 줄이 거기까지 닿았을 때만 가리킨다
  const app = { ...fakeApp(), journey: { reach: { m: 0 } } }, short = createLayer(app);
  const edge = () => short.labels(frameAt(0)).find((l) => l.id === 'desk:edge');
  assert.ok(edge().pos[0] === DESK.x1 && edge().pos[1] === 0 && edge().pos[2] > 0 && edge().pos[2] < DESK.z1);
  assert.equal(edge().opacity, 0);
  app.journey.reach.m = DESK.x1;
  assert.equal(edge().opacity, 1);
});
