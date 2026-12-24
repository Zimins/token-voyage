// 도시 레이어: 설계(scene/region.plan.js)의 결정성과 불변식, 줄 위의 눈금, 레이어 계약, 글.
import test, { before } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { generateI18n } from './i18n-gen.mjs';
import { HUMAN, EARTH } from '../src/data/world.js';
import { CITY, getPlan, edgePoint } from '../src/scene/region.plan.js';
import { MARKS, clashes, heightAbove } from '../src/scene/city.marks.js';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const load = (name) => JSON.parse(readFileSync(join(root, 'fixtures', `${name}.json`), 'utf8'));
const table = (lang, name) => JSON.parse(readFileSync(join(root, 'src', 'i18n', lang, `${name}.json`), 'utf8'));
let createApp, parseParams, createLayer;
before(async () => {
  generateI18n(root);
  ({ createApp, parseParams } = await import('../src/app.js'));
  ({ createLayer } = await import('../src/scene/city.js'));
});
// 엔진 없이 레이어를 만들기 위한 가짜 엔진: fade 는 재질을 그대로 돌려준다
function fakeEngine() { const faded = []; return { faded, layers: { fade: (m, base = 1) => { faded.push([m, base]); return m; }, within: (id, fn) => fn() }, requestRender() {} }; }
function fakeFrame(log, { mode = 'explore', w = 1440, h = 900, time = 0 } = {}) {
  return { time, view: { log, radius: 10 ** log }, opacity: 1, story: null, quality: 'high', dpr: 1, size: { w, h }, camera: { fov: 36, position: { length: () => 3.4 } }, pose: null, mode };
}

test('설계는 결정적이다: 모듈을 새로 불러도 같은 도시가 나온다', async () => {
  const a = getPlan(), b = (await import('../src/scene/region.plan.js?again')).getPlan();
  assert.notEqual(a, b);
  assert.equal(getPlan(), a);                                       // 같은 모듈 안에서는 한 번만 짓는다
  assert.deepEqual(a.buildings, b.buildings);
  assert.deepEqual(a.streets, b.streets);
  assert.deepEqual(a.towns, b.towns);
  assert.deepEqual(a.edges, b.edges);
  assert.deepEqual(a.highways.map((h) => h.pts), b.highways.map((h) => h.pts));
  assert.deepEqual(Array.from(a.river.x), Array.from(b.river.x));
});

test('집 앞길과 집터: data/world.js 와 같은 자리이고, 집터와 토큰 줄의 길목에는 건물이 없다', () => {
  const plan = getPlan(), B = plan.buildings;
  assert.equal(CITY.streetZ, HUMAN.street.z / 1000);
  // 집 앞길: z = streetZ 를 따라 X 축과 나란한 골목이 원점 옆을 지난다
  let front = false;
  for (let i = 0; i < plan.streets.length; i += 6) {
    const s = plan.streets;
    if (Math.abs(s[i + 1] - CITY.streetZ) < 1e-9 && Math.abs(s[i + 4] - CITY.streetZ) < 1e-9 && Math.min(s[i], s[i + 3]) <= 0 && Math.max(s[i], s[i + 3]) >= 0) front = true;
  }
  assert.ok(front, '집 앞길이 없다');
  assert.ok(B.length % 7 === 0 && B.length / 7 > 1500);
  const lot = HUMAN.yard;
  for (let i = 0; i < B.length; i += 7) {
    const [x, z, w, d, h] = [B[i], B[i + 1], B[i + 2], B[i + 3], B[i + 4]], r = Math.max(w, d) * 0.6;
    assert.ok(w > 0 && d > 0 && h > 0 && h <= plan.spire.h + 1e-9);
    assert.ok(!(x > -0.03 && Math.abs(z) < 0.012 + r), `건물이 토큰 줄을 막는다: ${x}, ${z}`);
    assert.ok(!(Math.abs(x - lot.cx / 1000) < lot.w / 2000 + r && Math.abs(z - lot.cz / 1000) < lot.d / 2000 + r), `건물이 집터에 있다: ${x}, ${z}`);
    assert.ok(plan.open(x, z), `건물이 강이나 공원에 있다: ${x}, ${z}`);
  }
  // 가장 높은 건물은 도심의 탑 하나
  let top = 0; for (let i = 0; i < B.length; i += 7) top = Math.max(top, B[i + 4]);
  assert.equal(top, plan.spire.h);
  assert.ok(Math.hypot(plan.spire.x - CITY.downtown[0], plan.spire.z - CITY.downtown[1]) < 1);
});

test('강과 다리, 밀도, 길: 도시의 얼개가 말이 된다', () => {
  const plan = getPlan(), river = plan.river;
  assert.ok(river.bank(0, 0) > 0.5, '집이 강가에 너무 가깝다');
  let crosses = false; for (let x = 0; x < 40 && !crosses; x += 0.05) crosses = river.bank(x, 0) < 0;
  assert.ok(crosses, '강이 토큰 줄 아래를 지나지 않는다');
  assert.ok(plan.bridges.length >= 5);
  for (const b of plan.bridges) {
    const pts = b.road.pts.slice(b.from, b.to + 1);
    assert.ok(pts.some((q) => river.bank(q[0], q[1]) < 0), '다리가 물 위를 지나지 않는다');
  }
  const home = plan.density(0, 0), down = plan.density(CITY.downtown[0], CITY.downtown[1]);
  assert.ok(down > home && home > plan.density(20, 0) && plan.density(20, 0) > plan.density(34, 0));
  assert.ok(down <= 1 && plan.density(300, 300) >= 0);
  const rings = plan.highways.filter((h) => h.ring), spokes = plan.highways.filter((h) => !h.ring);
  assert.equal(rings.length, 2);
  assert.ok(spokes.length >= 4 && spokes.length <= 6);
  for (const h of spokes) {
    const first = h.pts[0], last = h.pts.at(-1);
    assert.ok(!plan.inLoop(first[0], first[1]) && Math.hypot(first[0] - CITY.downtown[0], first[1] - CITY.downtown[1]) < 4, '고속도로가 도심 고리에서 시작하지 않는다');
    assert.ok(Math.hypot(last[0], last[1]) > 90);
  }
  for (const r of plan.roads) assert.ok(r.pts.length >= 2 && (r.level === 1 || r.level === 2));
});

test('고장: 도시와 마을은 겹치지 않고, 길은 있는 도시끼리 잇는다', () => {
  const { towns, edges } = getPlan();
  assert.equal(towns[0].tier, 4);
  towns.forEach((t, i) => assert.equal(t.id, i));
  assert.ok(towns.filter((t) => t.tier === 3).length >= 10 && towns.filter((t) => t.tier === 2).length >= 60);
  for (let i = 1; i < towns.length; i++) for (let j = i + 1; j < towns.length; j++) assert.ok(Math.hypot(towns[i].x - towns[j].x, towns[i].z - towns[j].z) > (towns[i].r + towns[j].r), `마을 ${i} 와 ${j} 가 겹친다`);
  const p = [0, 0], q = [0, 0];
  for (const e of edges) {
    assert.ok(towns[e.a] && towns[e.b] && e.a !== e.b && e.length > 0 && [0, 1, 2].includes(e.level));
    edgePoint(e, 0, p); edgePoint(e, 1, q);
    assert.ok(Math.hypot(p[0] - towns[e.a].x, p[1] - towns[e.a].z) < 1e-6 && Math.hypot(q[0] - towns[e.b].x, q[1] - towns[e.b].z) < 1e-6);
  }
  // 우리 도시에서 나가는 고속도로는 사방으로 퍼진다
  const out = edges.filter((e) => (e.a === 0 || e.b === 0) && e.level === 2);
  assert.ok(out.length >= 4);
});

test('줄 위의 눈금: 값과 출처, 사다리와 겹치면 건너뛴다, 굽은 땅의 높이', () => {
  for (const m of MARKS) { assert.ok(m.m > 0 && m.source.length > 20 && ['city', 'region'].includes(m.layer)); }
  assert.equal(new Set(MARKS.map((m) => m.id)).size, MARKS.length);
  assert.equal(MARKS.find((m) => m.id === 'burj').m, 828);
  assert.equal(MARKS.find((m) => m.id === 'everest').m, 8848.86);
  assert.equal(MARKS.find((m) => m.id === 'marathon').m, 42195);
  assert.equal(clashes(1e5, [{ log: 5 }]), true);
  assert.equal(clashes(1e5, [{ log: Math.log10(8e4) }]), false);
  assert.equal(clashes(1e5, []), false);
  // 1,000 km 지점에서 곧은 줄은 지면보다 약 78 km 높다
  assert.ok(Math.abs(heightAbove(1e6, EARTH.radius) - 78e3) < 500);
  assert.ok(Math.abs(heightAbove(3.25e5, EARTH.radius) - 8.28e3) < 30);
  assert.equal(heightAbove(0, EARTH.radius), 0);
});

test('레이어 계약: 범위, 자세, 라벨과 그 글 (en · ko)', () => {
  const app = createApp({ payload: load('medium'), params: parseParams('#lang=ko&rm=0'), env: { languages: ['ko-KR'], timeZone: 'Asia/Seoul' } });
  app.engine = fakeEngine();
  const layer = createLayer(app);
  assert.equal(layer.id, 'city'); assert.equal(layer.unitLog, 3);
  assert.deepEqual(layer.range, [2.8, 3.2, 4.4, 4.8]);
  for (const pose of layer.poses) assert.ok(pose.log > layer.range[0] && pose.log < layer.range[3]);
  assert.equal(typeof layer.animated(), 'boolean');
  assert.ok(app.engine.faded.length >= 6 && app.engine.faded.every(([m]) => m.transparent === true), '모든 재질은 fade 에 등록한 투명 재질이어야 한다');
  const en = table('en', 'city'), ko = table('ko', 'city'), seen = new Set();
  for (let log = 2.8; log <= 4.8001; log += 0.05) {
    layer.update(fakeFrame(log));
    const labels = layer.labels();
    assert.equal(layer.labels(), labels, 'labels() 는 같은 배열을 돌려줘야 한다');
    assert.ok(labels.length <= 6);
    for (const l of labels) {
      seen.add(l.id);
      assert.ok(l.pos.length === 3 && l.pos.every(Number.isFinite) && l.text && l.opacity > 0 && l.opacity <= 1);
      assert.ok(en[l.fact.key] && ko[l.fact.key], `글이 없다: ${l.fact.key}`);
      assert.ok(l.fact.source.length > 10);
      for (const v of Object.values(l.fact.vars)) assert.ok(typeof v === 'string' && v.length > 0);
    }
  }
  assert.deepEqual([...seen].sort(), ['city:burj', 'city:downtown', 'city:everest', 'city:river']);
  // 스토리에서는 곁가지 라벨을 감춘다
  layer.update(fakeFrame(3.9, { mode: 'story' }));
  assert.deepEqual(layer.labels().map((l) => l.id), ['city:downtown']);
  // 언어를 바꾸면 글이 바뀐다
  layer.update(fakeFrame(3.9));
  const before = layer.labels().map((l) => l.text).join('|');
  app.settings.set('lang', 'en');
  assert.notEqual(layer.labels().map((l) => l.text).join('|'), before);
  assert.ok(layer.labels().some((l) => l.text === en['city.downtown']));
  layer.dispose();
});

test('글: 눈금마다 이름과 설명이 en · ko 에 있고, 칸이 같다', () => {
  for (const name of ['city', 'region']) {
    const en = table('en', name), ko = table('ko', name);
    assert.deepEqual(Object.keys(ko).sort(), Object.keys(en).sort());
    for (const key of Object.keys(en)) {
      assert.ok(key.startsWith(`${name}.`));
      const slots = (s) => (s.match(/\{\w+\}/g) ?? []).sort().join();
      assert.equal(slots(ko[key]), slots(en[key]), key);
    }
    for (const m of MARKS.filter((q) => q.layer === name)) assert.ok(en[`${name}.mark.${m.id}`] && en[`${name}.fact.${m.id}`], m.id);
  }
});

test('눈금은 내 줄이 닿은 곳에만 긋는다: 줄이 짧으면 그 너머의 눈금과 라벨은 없다', () => {
  const app = createApp({ payload: load('tiny'), params: parseParams('#lang=en&rm=0'), env: { languages: ['en-US'], timeZone: 'America/New_York' } });
  assert.ok(app.journey.reach.m < 828, 'tiny 의 줄은 부르즈 할리파보다 짧아야 이 시험이 뜻이 있다');
  app.engine = fakeEngine();
  const layer = createLayer(app), seen = new Set();
  for (let log = 2.8; log <= 4.8001; log += 0.05) { layer.update(fakeFrame(log)); for (const l of layer.labels()) seen.add(l.id); }
  assert.deepEqual([...seen].sort(), ['city:downtown', 'city:river']);
  // 눈금 선도 보이지 않는다 (색이 모두 0)
  const ticks = layer.object.children.at(-1).geometry.attributes.color.array;
  assert.ok(ticks.every((v) => v === 0));
  // 지어낸 도시라는 말은 번역된 글에서 온다
  layer.update(fakeFrame(3.9));
  assert.equal(layer.labels().find((l) => l.id === 'city:downtown').fact.source, table('en', 'city')['city.source']);
  layer.dispose();
});
