// 지방 레이어: 지구 곡면 위의 자리 잡기, 두 도시 단계 찾기, 레이어 계약, 언어 · 기간이 바뀔 때의 다시 짓기.
import test, { before } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { generateI18n } from './i18n-gen.mjs';
import { EARTH } from '../src/data/world.js';
import { geoToLocal } from '../src/scene/kit.js';
import { heightAbove } from '../src/scene/city.marks.js';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const load = (name) => JSON.parse(readFileSync(join(root, 'fixtures', `${name}.json`), 'utf8'));
const table = (lang, name) => JSON.parse(readFileSync(join(root, 'src', 'i18n', lang, `${name}.json`), 'utf8'));
const R = EARTH.radius / 1e5;
let createApp, parseParams, region;
before(async () => {
  generateI18n(root);
  ({ createApp, parseParams } = await import('../src/app.js'));
  region = await import('../src/scene/region.js');
});

// 엔진 없이 레이어를 만들기 위한 가짜 엔진: fade 는 재질을 그대로 돌려준다
function fakeEngine() { const faded = []; return { faded, layers: { fade: (m, base = 1) => { faded.push([m, base]); return m; }, within: (id, fn) => fn() }, requestRender() {} }; }
function fakeFrame(log, { mode = 'explore', w = 1440, h = 900, time = 0 } = {}) {
  return { time, view: { log, radius: 10 ** log }, opacity: 1, story: null, quality: 'high', dpr: 1, size: { w, h }, camera: { fov: 36, position: { length: () => 3.4 } }, pose: null, mode };
}

test('place: 설계 좌표를 지구 곡면에 놓는다 (거리와 방위를 지킨다)', () => {
  const { place } = region, p = [0, 0, 0];
  assert.deepEqual(place(0, 0, p), [0, 0, 0]);
  for (const [x, z] of [[100, 0], [0, -250], [-700, 700], [2400, 300]]) {
    place(x, z, p);
    assert.ok(Math.abs(Math.hypot(p[0], p[1] + R, p[2]) - R) < 1e-9, '구 위에 있지 않다');
    const arc = Math.acos((p[1] + R) / R) * R * 100;                 // 원점에서 지표를 따라 잰 거리 (km)
    assert.ok(Math.abs(arc - Math.hypot(x, z)) < 1e-6);
    assert.ok(Math.abs(Math.atan2(p[2], p[0]) - Math.atan2(z, x)) < 1e-9);
    place(x, z, p, 0.01);
    assert.ok(Math.abs(Math.hypot(p[0], p[1] + R, p[2]) - R - 0.01) < 1e-9);
  }
});

test('below: 줄 위의 점 바로 아래의 지면. 1,000 km 지점에서 줄은 약 78 km 위에 있다', () => {
  const { below } = region, p = [0, 0, 0];
  for (const d of [1, 3.25, 10, 20]) {
    below(d, p);
    assert.ok(Math.abs(Math.hypot(p[0], p[1] + R) - R) < 1e-9 && p[2] === 0);
    assert.ok(Math.abs(p[0] * R - d * (p[1] + R)) < 1e-9, '줄 위의 점 · 지면의 점 · 지구 중심이 한 직선에 있어야 한다');
    const gap = Math.hypot(d - p[0], p[1]) * 1e5;                    // 줄에서 지면까지 (m)
    assert.ok(Math.abs(gap - heightAbove(d * 1e5, EARTH.radius)) < 1e-3);
  }
  below(10, p);
  assert.ok(Math.abs(Math.hypot(10 - p[0], p[1]) * 100 - 78) < 0.5);
});

test('toGeo 는 kit.geoToLocal 의 역이다 (어느 집에서든)', () => {
  const { place, toGeo } = region, ll = [0, 0], a = [0, 0, 0], b = [0, 0, 0];
  for (const home of [{ lat: 37.57, lon: 126.98 }, { lat: 40.71, lon: -74.01 }, { lat: -33.87, lon: 151.21 }, { lat: 64.15, lon: -21.94 }, { lat: 0, lon: 179.5 }]) {
    for (const [x, z] of [[0, 0], [325, 0], [0, -1000], [-1800, 900], [2400, -2400]]) {
      toGeo(x, z, home, ll);
      assert.ok(Math.abs(ll[0]) <= 90 && Math.abs(ll[1]) <= 180);
      geoToLocal(ll[0], ll[1], home, R, a); place(x, z, b);
      assert.ok(Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]) < 1e-7, `home ${home.lat},${home.lon} · ${x},${z}`);
    }
    toGeo(0, 0, home, ll);
    assert.ok(Math.abs(ll[0] - home.lat) < 1e-9 && Math.abs(ll[1] - home.lon) < 1e-9);
    toGeo(0, -111.195, home, ll);                                    // 북쪽으로 1°
    assert.ok(Math.abs(ll[0] - home.lat - 1) < 1e-3);
  }
});

test('pairStage: 두 도시 단계는 사다리에서 읽는다 (이름도 거리도 적어 두지 않는다)', () => {
  const { pairStage } = region;
  const variant = { id: 'x', m: 4e5, variant: { country: 'FR' } }, plain = { id: 'country', m: 1e6, variant: null };
  assert.equal(pairStage({ stages: [{ id: 'city', m: 2e4, variant: null }, plain, variant] }), variant);
  assert.equal(pairStage({ stages: [plain] }), null, '도시 쌍이 없으면 건너편 도시도 없다');
  assert.equal(pairStage({ stages: [{ id: 'leo', m: 2.2e6, variant: { country: 'XX' } }] }), null, '이 레이어에 담기지 않는 거리');
  assert.equal(pairStage(null), null);
  const app = createApp({ payload: load('medium'), params: parseParams('#lang=ko'), env: { languages: ['ko-KR'], timeZone: 'Asia/Seoul' } });
  const stage = pairStage(app.journey);
  assert.equal(stage, app.journey.stages.find((s) => s.variant));
  assert.equal(stage.variant.country, 'KR');
});

test('레이어 계약: 범위, 자세, 라벨과 그 글 (en · ko)', () => {
  const app = createApp({ payload: load('medium'), params: parseParams('#lang=ko&rm=0'), env: { languages: ['ko-KR'], timeZone: 'Asia/Seoul' } });
  app.engine = fakeEngine();
  const layer = region.createLayer(app);
  assert.equal(layer.id, 'region'); assert.equal(layer.unitLog, 5);
  assert.deepEqual(layer.range, [4.4, 4.8, 5.8, 6.2]);
  for (const pose of layer.poses) assert.ok(pose.log > layer.range[0] && pose.log < layer.range[3]);
  assert.ok(app.engine.faded.length >= 6 && app.engine.faded.every(([m]) => m.transparent === true));
  const en = table('en', 'region'), ko = table('ko', 'region'), seen = new Set(), stage = region.pairStage(app.journey);
  for (let log = 4.4; log <= 6.2001; log += 0.05) {
    layer.update(fakeFrame(log));
    const labels = layer.labels();
    assert.equal(layer.labels(), labels);
    assert.ok(labels.length <= 6);
    for (const l of labels) {
      seen.add(l.id);
      assert.ok(l.pos.length === 3 && l.pos.every(Number.isFinite) && l.text && l.opacity > 0 && l.opacity <= 1, l.id);
      assert.ok(en[l.fact.key] && ko[l.fact.key], `글이 없다: ${l.fact.key}`);
      assert.ok(l.fact.source.length > 10);
    }
  }
  assert.deepEqual([...seen].sort(), ['region:city', 'region:drop1000', 'region:drop2000', 'region:marathon', 'region:pair']);
  // 두 도시 단계의 표지는 그 거리만큼 간 줄 바로 아래의 지면에 있고, 설명의 제목은 사다리의 이름이다
  layer.update(fakeFrame(5.5));
  const pair = layer.labels().find((l) => l.id === 'region:pair'), p = region.below(stage.m / 1e5, [0, 0, 0]);
  assert.ok(pair && Math.hypot(pair.pos[0] - p[0], pair.pos[1] - p[1], pair.pos[2] - p[2]) < 1e-9);
  assert.equal(pair.fact.title, app.t(stage.labelKey));
  // 서울에서 줄을 따라 324 km 를 가면 바다다: 없는 도시를 그리지 않고 "지면은 … 아래" 만 적는다
  assert.equal(pair.fact.vars.distance, app.fmt.distance(stage.m));
  assert.deepEqual([pair.text, pair.sub], [app.t('region.drop', { height: app.fmt.distance(heightAbove(stage.m, EARTH.radius)) }), '']);
  // 78 km: 1,000 km 지점의 라벨
  layer.update(fakeFrame(6.0));
  const drop = layer.labels().find((l) => l.id === 'region:drop1000');
  assert.ok(drop && drop.text.includes(app.fmt.distance(heightAbove(1e6, EARTH.radius))));
  layer.dispose();
});

test('집과 사다리가 바뀌면 따라간다: 시간대를 모르면 언어로 집을 짐작하고, 나라가 바뀌면 두 도시도 바뀐다', () => {
  const app = createApp({ payload: load('medium'), params: parseParams('#lang=de&rm=0'), env: { languages: ['ko-KR'] } });
  app.engine = fakeEngine();
  assert.equal(app.home.guessed, true);
  const layer = region.createLayer(app), children = layer.object.children.length;
  const at = () => { layer.update(fakeFrame(Math.min(6.05, Math.log10(region.pairStage(app.journey)?.m ?? 1e6) + 0.1))); return layer.labels().find((l) => l.id === 'region:pair'); };
  const land = { x: at().pos[0], title: at().fact.title, m: region.pairStage(app.journey).m };
  assert.equal(at().text, app.t('region.pair')); assert.ok(at().sub.includes(app.fmt.distance(heightAbove(land.m, EARTH.radius))));
  const seen = [land.title];
  for (const [lang, country] of [['es', 'ES'], ['fr', 'FR'], ['vi', 'VN'], ['de', 'DE']]) {
    app.settings.set('lang', lang);
    const s = region.pairStage(app.journey);
    assert.equal(s.variant.country, country);
    assert.ok(Math.abs(at().pos[0] - region.below(s.m / 1e5, [0, 0, 0])[0]) < 1e-9);
    assert.equal(at().fact.title, app.t(s.labelKey)); assert.notEqual(at().fact.title, seen.at(-1)); seen.push(at().fact.title);
    // 도시를 그리면 불빛 · 길 · 빛무리 셋이 있다. 다시 지을 때 옛 것을 치운다
    assert.equal(layer.object.children.length, at().text === app.t('region.pair') ? children : children - 3, country);
  }
  app.settings.set('period', app.periods.find((p) => p !== 'all') ?? 'all');
  assert.equal(layer.object.children.length, children);
  // 두 도시가 이 레이어보다 먼 나라(도쿄–나하 2,246 km 등)에서는 건너편 도시를 그리지 않는다
  app.settings.set('lang', 'ja');
  assert.ok(app.journey.stages.some((s) => s.variant?.country === 'JP'));
  assert.equal(at(), undefined);
  assert.equal(layer.object.children.length, children - 3);
  layer.dispose();
  app.settings.set('lang', 'en');                                    // dispose 뒤에는 듣지 않는다
});

test('줄이 닿지 않은 곳: 눈금 · 빗 · "지면은 … 아래" 는 없고, 건너편 도시는 "줄 아래" 라는 말 없이 남는다', () => {
  const app = createApp({ payload: load('small'), params: parseParams('#lang=en&rm=0'), env: { languages: ['fr-FR'], timeZone: 'Europe/Paris' } });
  assert.ok(app.journey.reach.m < 42195, 'small 의 줄은 마라톤보다 짧아야 이 시험이 뜻이 있다');
  app.engine = fakeEngine();
  const layer = region.createLayer(app), seen = new Set(), en = table('en', 'region');
  for (let log = 4.4; log <= 6.2001; log += 0.05) { layer.update(fakeFrame(log)); for (const l of layer.labels()) seen.add(l.id); }
  assert.deepEqual([...seen].sort(), ['region:city', 'region:pair']);
  layer.update(fakeFrame(6.0));
  const pair = layer.labels().find((l) => l.id === 'region:pair');
  assert.equal(pair.text, en['region.pair']); assert.equal(pair.sub, '');
  assert.equal(pair.fact.key, 'region.fact.pairAhead'); assert.ok(en[pair.fact.key]);
  layer.update(fakeFrame(5.2));
  assert.equal(layer.labels().find((l) => l.id === 'region:city').fact.source, en['region.source']);
  // 빗은 줄이 닿은 21 km 안쪽의 그림자 두 토막만 남고(수직선은 100 km 부터라 하나도 없다), 눈금 선은 모두 꺼져 있다
  const lit = (o) => { const c = o.geometry.attributes.color.array; let n = 0; for (let i = 0; i < c.length; i += 3) if (c[i] + c[i + 1] + c[i + 2] > 0) n++; return n; };
  const small = (o) => o.isLineSegments && o.geometry.attributes.color.count < 1000;
  const [comb, ticks] = layer.object.children.filter(small);
  assert.equal(comb.geometry.attributes.color.count, (260 + 26) * 2);
  assert.equal(lit(comb), 4); assert.equal(lit(ticks), 0);
  layer.dispose();

  // 줄이 긴 사람에게는 그대로 보인다
  const big = createApp({ payload: load('medium'), params: parseParams('#lang=en&rm=0'), env: { languages: ['fr-FR'], timeZone: 'Europe/Paris' } });
  big.engine = fakeEngine();
  const full = region.createLayer(big);
  full.update(fakeFrame(6.0));
  const there = full.labels().find((l) => l.id === 'region:pair');
  assert.equal(there.fact.key, 'region.fact.pair'); assert.ok(there.sub.length > 0);
  const [comb2, ticks2] = full.object.children.filter(small);
  assert.equal(lit(comb2), (260 + 26) * 2); assert.ok(lit(ticks2) > 0);
  full.dispose();
});
