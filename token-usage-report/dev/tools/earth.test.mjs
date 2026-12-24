// 지구 레이어의 검사: 순수 계산(scene/earth.math.js), 도시 불빛(scene/earth.lights.js), 그리고 레이어를 Node 에서 만들어 계약(A.4 · A.5)을 본다.
import test, { before } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { PerspectiveCamera } from 'three';
import { generateI18n } from './i18n-gen.mjs';
import { EARTH } from '../src/data/world.js';
import { isLand } from '../src/data/landmask.js';
import { homeFor, ZONES } from '../src/data/geo.js';
import { geoToLocal } from '../src/scene/kit.js';
import { createRig, FOV, PITCH_MAX, PITCH_MIN } from '../src/engine/rig.js';
import { labelFact } from '../src/engine/labels.js';
import { ecefToLocal, geoToEcef, lineAltitude, orbitOver, orbitPoint, tangentReach } from '../src/scene/earth.math.js';
import { cityLights } from '../src/scene/earth.lights.js';

const root = fileURLToPath(new URL('..', import.meta.url));
const load = (name) => JSON.parse(readFileSync(new URL(`../fixtures/${name}.json`, import.meta.url), 'utf8'));
const close = (a, b, eps = 1e-9) => assert.ok(Math.abs(a - b) <= eps, `${a} ≈ ${b}`);
const DEG = Math.PI / 180;
let appModule, earth;
before(async () => { generateI18n(root); appModule = await import('../src/app.js'); earth = await import('../src/scene/earth.js'); });

// 엔진 없이 레이어를 만들 수 있는 앱: 페이드 등록만 흉내 낸다.
function fakeApp(fixture = 'medium', hash = '#lang=en', env = {}) {
  const { createApp, parseParams } = appModule;
  const app = createApp({ payload: load(fixture), params: parseParams(hash), env: { languages: ['en-US'], timeZone: 'Asia/Seoul', systemReducedMotion: () => false, ...env } });
  const faded = [];
  app.engine = { layers: { fade(m, base = m.opacity ?? 1) { m.transparent = true; m.userData.fadeBase = base; faded.push(m); return m; }, unfade() {}, within: (id, fn) => fn() } };
  return { app, faded };
}
// 리그가 잡은 카메라로 한 프레임. 관리자가 하듯 배율을 먼저 맞춘다.
function frameAt(layer, log, { time = 0, story = null, w = 1440, h = 900 } = {}) {
  const camera = new PerspectiveCamera(FOV, w / h, 0.03, 1e7), rig = createRig(camera);
  rig.setPoses(layer.id, layer.poses, layer.range);
  rig.apply(log, w / h);
  layer.object.scale.setScalar(10 ** (layer.unitLog - log));
  return { time, view: { log }, opacity: 1, story, quality: 'high', dpr: 2, size: { w, h }, camera, pose: rig.current, mode: story ? 'story' : 'explore' };
}
// 경고·오류 없이 fn 을 돌린다 (빠진 번역 키와 채우지 않은 {칸}은 경고로 나온다)
function quietly(fn) {
  const said = [], warn = console.warn, error = console.error;
  console.warn = (...a) => said.push(a.join(' ')); console.error = (...a) => said.push(a.join(' '));
  try { fn(); } finally { console.warn = warn; console.error = error; }
  assert.deepEqual(said, []);
}

test('좌표: 지구 고정 좌표 → 레이어 좌표의 회전은 kit.geoToLocal 과 같다', () => {
  const R = 6.371, v = [0, 0, 0], p = [0, 0, 0];
  for (const home of [homeFor('Asia/Seoul'), homeFor('America/New_York'), homeFor('Australia/Sydney'), homeFor('Atlantic/Reykjavik'), { lat: 0, lon: 0 }, { lat: -89, lon: 179 }]) {
    const m = ecefToLocal(home);
    for (const [lat, lon, alt] of [[home.lat, home.lon, 0], [0, 0, 0], [51.5, -0.1, 0.4], [-33.9, 151.2, 35.786], [89, 10, 0], [-45, -170, 1]]) {
      geoToEcef(lat, lon, v); geoToLocal(lat, lon, home, R, p, alt);
      const r = R + alt;
      close((m[0] * v[0] + m[1] * v[1] + m[2] * v[2]) * r, p[0], 1e-9); close((m[3] * v[0] + m[4] * v[1] + m[5] * v[2]) * r - R, p[1], 1e-9); close((m[6] * v[0] + m[7] * v[1] + m[8] * v[2]) * r, p[2], 1e-9);
    }
    // 집은 구의 꼭대기: 위쪽(+Y) 행이 집의 방향이다
    geoToEcef(home.lat, home.lon, v);
    close(m[3], v[0], 1e-12); close(m[4], v[1], 1e-12); close(m[5], v[2], 1e-12);
  }
});

test('줄의 높이: 곧은 줄은 둥근 땅에서 멀어진다', () => {
  const R = EARTH.radius;
  close(lineAltitude(R, 0), 0);
  close(tangentReach(R, 1e5) / 1000, 1133.2, 0.1);            // 카르만 선 높이에 닿는 거리
  close(tangentReach(R, EARTH.issAltitude) / 1000, 2292.8, 0.1);   // 국제우주정거장 400 km (NASA)
  for (const d of [1e3, 1e5, 2.8e7, 3.844e8]) close(tangentReach(R, lineAltitude(R, d)) / d, 1, 1e-9);
  close(lineAltitude(R, 2.8e7) / 1000, 22344.7, 1);
  close(lineAltitude(R, 420) * 100, 1.3844, 1e-3);           // 420 m 를 가면 땅은 1.4 cm 아래
  assert.ok(lineAltitude(R, 420) < 0.02, 'tiny 의 줄은 땅에 붙어 있다');
});

test('궤도: 기울기 안의 집은 그 위를 지나고, 더 높은 위도에서는 가장 가까이 지난다', () => {
  const v = [0, 0, 0];
  for (const zone of ['Asia/Seoul', 'America/New_York', 'Australia/Sydney', 'Africa/Nairobi', 'Europe/London']) {
    const home = homeFor(zone), orbit = orbitOver(home, 51.6);
    orbitPoint(orbit, orbit.phase, v);
    close(Math.asin(v[2]) / DEG, home.lat, 1e-9); close(Math.atan2(v[1], v[0]) / DEG, home.lon, 1e-9);
    const next = orbitPoint(orbit, orbit.phase + 0.01, [0, 0, 0]);
    assert.ok(Math.asin(next[2]) > Math.asin(v[2]), '북쪽으로 올라가며 지난다');
  }
  for (const zone of ['Atlantic/Reykjavik', 'Antarctica/McMurdo']) {
    const home = homeFor(zone), orbit = orbitOver(home, 51.6);
    orbitPoint(orbit, orbit.phase, v);
    close(Math.abs(Math.asin(v[2])) / DEG, 51.6, 1e-9); close(Math.atan2(v[1], v[0]) / DEG, home.lon, 1e-9);
    assert.equal(Math.sign(v[2]), Math.sign(home.lat));
  }
  const orbit = orbitOver(homeFor('Asia/Seoul'), 51.6);
  for (let i = 0; i < 360; i++) { orbitPoint(orbit, i * DEG, v); close(Math.hypot(v[0], v[1], v[2]), 1, 1e-12); assert.ok(Math.abs(Math.asin(v[2])) / DEG <= 51.6 + 1e-9); }
});

test('도시 불빛: 같은 씨앗이면 같은 점, 모두 육지 위', () => {
  const a = cityLights(3000), b = cityLights(3000), c = cityLights(3000, 'other');
  assert.ok(a.count > 2500 && a.count <= 3000, `count ${a.count}`);
  assert.deepEqual(a.positions, b.positions); assert.deepEqual(a.seeds, b.seeds);
  assert.notDeepEqual(a.positions.slice(0, 30), c.positions.slice(0, 30));
  assert.equal(a.positions.length, a.count * 3); assert.equal(a.seeds.length, a.count * 4);
  let mid = 0;
  for (let i = 0; i < a.count; i++) {
    const x = a.positions[i * 3], y = a.positions[i * 3 + 1], z = a.positions[i * 3 + 2];
    close(Math.hypot(x, y, z), 1, 1e-5);
    const lat = Math.asin(z) / DEG, lon = Math.atan2(y, x) / DEG;
    assert.ok(isLand(lat, lon) || isLand(lat + 0.01, lon) || isLand(lat - 0.01, lon) || isLand(lat, lon + 0.01) || isLand(lat, lon - 0.01), `light ${i} at ${lat}, ${lon} is on land`);
    if (lat > 5 && lat < 62) mid++;
    const size = a.seeds[i * 4], bright = a.seeds[i * 4 + 1];
    assert.ok(size >= 0.5 && size <= 2.5 && bright > 0.1 && bright <= 1 && a.seeds[i * 4 + 2] >= 0 && a.seeds[i * 4 + 2] < 1 && a.seeds[i * 4 + 3] >= 0 && a.seeds[i * 4 + 3] < 1);
  }
  assert.ok(mid / a.count > 0.6, `사람이 많이 사는 북반구 중위도에 불빛이 몰려 있다 (${mid / a.count})`);
  assert.equal(cityLights(0).count, 0);
});

test('레이어: 계약의 모양, 조명 없음, 그리기 호출과 점의 수', () => {
  const { app, faded } = fakeApp();
  let layer;
  quietly(() => { layer = earth.createLayer(app); });
  assert.equal(layer.id, 'earth'); assert.equal(layer.unitLog, 6); assert.deepEqual(layer.range, [5.6, 6.0, 8.0, 8.4]);
  assert.ok(layer.object.isObject3D && typeof layer.update === 'function' && typeof layer.labels === 'function' && typeof layer.dispose === 'function');
  let draws = 0, points = 0, far = 0;
  const materials = new Set();
  layer.object.traverse((o) => {
    assert.ok(!o.isLight, '조명 객체는 없다');
    if (!o.geometry) return;
    draws++; materials.add(o.material);
    assert.ok(o.renderOrder >= -100 && o.renderOrder <= 100, `renderOrder ${o.renderOrder}`);
    if (o.isPoints) points += o.geometry.attributes.position.count;
    o.geometry.computeBoundingSphere(); far = Math.max(far, o.geometry.boundingSphere.radius + o.position.length() + o.parent.position.length());
  });
  assert.ok(draws <= 6, `draw calls ${draws}`);
  assert.ok(points <= 13000, `points ${points}`);
  assert.ok(far < 1e4, `geometry within 10^4 local units (${far})`);
  for (const m of materials) { assert.ok(faded.includes(m), '모든 재질이 레이어 페이드에 등록되어 있다'); assert.ok(m.isShaderMaterial || m.isLineBasicMaterial, m.type); }
  // 지구본의 반경은 data/world.js 의 값이다
  const body = layer.object.children[0].children[0];
  close(body.geometry.parameters.radius, (EARTH.radius / 1e6) * 0.999, 1e-9);
  assert.deepEqual(layer.object.children[0].position.toArray(), [0, -EARTH.radius / 1e6, 0]);
  quietly(() => layer.dispose());
});

test('레이어: 범위의 모든 배율에서 갱신되고, 라벨은 같은 객체이며 설명이 풀린다', () => {
  for (const [fixture, hash] of [['medium', '#lang=en'], ['medium', '#lang=ko'], ['tiny', '#lang=ko'], ['huge', '#lang=en'], ['small', '#lang=en&rm=1']]) {
    const { app } = fakeApp(fixture, hash);
    quietly(() => {
      const layer = earth.createLayer(app), labels = layer.labels();
      assert.equal(typeof layer.animated, 'function');
      for (let log = 5.6; log <= 8.4001; log += 0.1) {
        const frame = frameAt(layer, log, { time: log * 7 });
        layer.update(frame);
        assert.equal(layer.animated(frame), !app.reducedMotion);
        assert.equal(layer.labels(frame), labels, '같은 배열');
        for (const label of labels) {
          assert.ok(typeof label.text === 'string' && label.text && label.pos.every(Number.isFinite) && label.opacity >= 0 && label.opacity <= 1, `${label.id} @ ${log.toFixed(1)}`);
          const fact = labelFact(label, app.t);
          assert.ok(fact && fact.body && !/[{}]/.test(fact.body) && fact.source, `${label.id}: fact`);
          assert.ok(!/[{}]/.test(label.text + (label.sub ?? '')), label.id);
        }
      }
      assert.ok(labels.length <= 64);
      // 집의 라벨은 도시 이름을 내걸지 않는다 (시간대로 어림한 위치일 뿐이다)
      const home = labels.find((l) => l.id === 'earth:home');
      assert.ok(!home.text.includes(app.home.city) && !home.sub.includes(app.home.city) && !labelFact(home, app.t).body.includes(app.home.city));
      layer.dispose();
    });
  }
});

test('레이어: 스토리가 주는 토큰 수만큼만 점선을 내리고, 그동안 높이 숫자는 숨긴다', () => {
  const { app } = fakeApp('medium');
  quietly(() => {
    const layer = earth.createLayer(app), altitude = layer.labels().find((l) => l.id === 'earth:altitude');
    const lines = layer.object.children.find((o) => o.isLineSegments), pos = lines.geometry.attributes.position.array;
    const end = () => Array.from(pos.slice(pos.length - 3));   // 점선의 마지막 꼭짓점: 땅 쪽 끝
    layer.update(frameAt(layer, 7.6));
    assert.ok(altitude.opacity > 0.9, '줄이 다 뻗었으면 높이를 보인다');
    assert.ok(altitude.text.includes(app.fmt.distance(lineAltitude(EARTH.radius, app.journey.reach.m))), altitude.text);
    const full = end();
    layer.update(frameAt(layer, 7.0, { story: { reachTokens: app.journey.reach.tokens / 4 } }));
    assert.equal(altitude.opacity, 0);
    assert.notDeepEqual(end(), full);
    layer.update(frameAt(layer, 7.0, { story: { reachTokens: 1000 } }));
    assert.deepEqual(end(), [0, 0, 0], '줄이 아직 짧으면 점선이 없다');
    layer.update(frameAt(layer, 7.6, { story: { reachTokens: app.journey.reach.tokens } }));
    assert.deepEqual(end(), full); assert.ok(altitude.opacity > 0.9);
    layer.dispose();
  });
  // 줄이 달보다 멀리 가면(huge) 점선도 숫자도 없다
  const far = fakeApp('huge').app;
  quietly(() => { const layer = earth.createLayer(far); layer.update(frameAt(layer, 7.6)); assert.equal(layer.labels().find((l) => l.id === 'earth:altitude').opacity, 0); layer.dispose(); });
});

test('레이어: 정거장은 시간에 따라 돌고, 움직임 줄이기에서는 멈춘다', () => {
  const run = (hash) => {
    const { app } = fakeApp('medium', hash);
    let a, b;
    quietly(() => {
      const layer = earth.createLayer(app), iss = layer.labels().find((l) => l.id === 'earth:iss');
      layer.update(frameAt(layer, 6.9, { time: 0 })); a = [...iss.pos];
      layer.update(frameAt(layer, 6.9, { time: 20 })); b = [...iss.pos];
      close(Math.hypot(a[0], a[1] + EARTH.radius / 1e6, a[2]), (EARTH.radius + EARTH.issAltitude) / 1e6, 1e-9);   // 실제 높이
      layer.update(frameAt(layer, 6.9, { time: 0 })); assert.deepEqual([...iss.pos], a, '같은 시간이면 같은 자리');
      layer.dispose();
    });
    return [a, b];
  };
  const [a, b] = run('#lang=en'); assert.notDeepEqual(a, b);
  const [c, d] = run('#lang=en&rm=1'); assert.deepEqual(c, d); assert.deepEqual(c, a);
  close(earth.ISS_PERIOD / 60, 92.6, 0.2);
});

test('레이어: 언어가 바뀌어 집이 바뀌면 다시 놓는다', () => {
  // 시간대를 모르면 집은 언어의 기본 도시다
  const { app } = fakeApp('medium', '#lang=en', { timeZone: 'Etc/UTC' });
  const sent = [];
  app.engine.rig = { setPoses: (owner, poses, range) => sent.push({ owner, range, pitch: poses.map((p) => p.pitch) }) };
  quietly(() => {
    const layer = earth.createLayer(app), geo = layer.labels().find((l) => l.id === 'earth:geo');
    assert.equal(app.home.city, 'New York');
    const before = [...geo.pos], text = geo.text, calls = sent.length;
    app.settings.set('lang', 'pt-BR');
    assert.equal(app.home.city, 'São Paulo');
    assert.notDeepEqual([...geo.pos], before);
    // 카메라 자세도 새 집에 맞춰 리그에 다시 낸다
    assert.equal(sent.length, calls + 1);
    assert.equal(sent.at(-1).owner, 'earth'); assert.deepEqual(sent.at(-1).range, layer.range);
    assert.deepEqual(sent.at(-1).pitch, earth.posesFor(homeFor('America/Sao_Paulo')).map((p) => p.pitch));
    assert.deepEqual(layer.poses.map((p) => p.pitch), sent.at(-1).pitch, 'layer.poses 도 같은 값이다');
    app.settings.set('lang', 'ko');
    assert.equal(app.home.city, 'Seoul'); assert.notEqual(geo.text, text);
    layer.update(frameAt(layer, 7.5));
    const n = sent.length;
    app.settings.set('period', app.periods.at(-1));   // 집이 그대로면 다시 놓지 않는다
    assert.equal(sent.length, n);
    layer.dispose();
    app.settings.set('lang', 'en');   // 구독을 풀었으니 아무 일도 없다
    assert.equal(sent.length, n);
  });
});

test('레이어: 시간대가 장소를 가리키지 않으면 집은 언어로 어림한 곳이라고 말한다', () => {
  for (const lang of ['en', 'ko']) {
    const known = fakeApp('medium', `#lang=${lang}`).app, guessed = fakeApp('medium', `#lang=${lang}`, { timeZone: 'Etc/UTC' }).app;
    quietly(() => {
      const a = earth.createLayer(known).labels().find((l) => l.id === 'earth:home'), b = earth.createLayer(guessed).labels().find((l) => l.id === 'earth:home');
      assert.equal(known.home.guessed, false); assert.equal(guessed.home.guessed, true);
      assert.equal(a.sub, known.t('earth.home.sub')); assert.equal(a.fact.key, 'earth.home.fact');
      assert.equal(b.sub, guessed.t('earth.home.subGuessed')); assert.equal(b.fact.key, 'earth.home.factGuessed');
      assert.notEqual(a.sub, b.sub); assert.notEqual(labelFact(a, known.t).body, labelFact(b, guessed.t).body);
      assert.ok(!labelFact(b, guessed.t).body.includes(guessed.home.city) && b.fact.source.includes('default city'));
    });
  }
});

test('레이어: 카메라 자세는 범위 안에 있고, 어느 집에서든 가로와 세로 화면 모두에서 집과 지구가 화면 안에 든다', () => {
  for (const zone of ['Asia/Seoul', 'Europe/London', 'Atlantic/Reykjavik', 'Asia/Singapore', 'Australia/Sydney', 'Antarctica/McMurdo']) {
    const { app } = fakeApp('medium', '#lang=en', { timeZone: zone });
    quietly(() => {
      const layer = earth.createLayer(app), R = EARTH.radius / 1e6;
      assert.equal(layer.poses.length, 2);
      for (const pose of layer.poses) assert.ok(pose.log >= layer.range[0] && pose.log <= layer.range[3] && pose.pitch >= PITCH_MIN && pose.pitch <= PITCH_MAX);
      for (const [w, h] of [[1440, 900], [390, 844]]) for (const log of [6.0, 6.5, 6.9, 7.3, 7.7, 8.0]) {
        const frame = frameAt(layer, log, { w, h }), s = layer.object.scale.x;
        const p = frame.camera.position.clone().set(0, 0, 0).project(frame.camera);
        assert.ok(Math.abs(p.x) < 0.9 && Math.abs(p.y) < 0.9, `${zone}: home on screen at ${log} (${w}x${h}): ${p.x}, ${p.y}`);
        if (log < 6.9) continue;
        // 지구 전체가 보이는 배율부터는 지구본의 위 · 아래 가장자리가 화면 안에 있다 (카메라의 위쪽 방향으로 반지름만큼)
        const e = frame.camera.matrixWorld.elements;
        for (const k of [-1.04, 1.04]) {
          const q = frame.camera.position.clone().set(e[4] * k * R * s, (-R + e[5] * k * R) * s, e[6] * k * R * s).project(frame.camera);
          assert.ok(Math.abs(q.y) < 0.98, `${zone}: globe edge on screen at ${log} (${w}x${h}): ${q.y}`);
        }
      }
      layer.dispose();
    });
  }
});

test('카메라 자세: 집 둘레의 땅이 지구본의 앞면에 오고, 정지 궤도의 고리는 어느 집에서도 선으로 눌리지 않는다', () => {
  const DEGREES = 180 / Math.PI;
  for (const [zone, home] of Object.entries(ZONES)) {
    const [whole, ring] = earth.posesFor(home);
    assert.equal(whole.log, 6.9); assert.equal(ring.log, 7.7);
    for (const pose of [whole, ring]) assert.ok(pose.pitch >= 0.3 && pose.pitch <= 1.3, `${zone}: pitch ${pose.pitch}`);
    // 6.9: 카메라 바로 밑의 땅은 집에서 (90° − pitch) 만큼 남쪽이다. 집이 지구본 원반의 중심에서 반지름의 0.5 … 0.82 배 자리에 온다
    const off = Math.cos(whole.pitch);
    assert.ok(off > 0.5 && off < 0.82, `${zone}: home at ${off} of the disc radius`);
    // 7.7: 카메라 방향이 적도면에서 14° 이상 떨어져 있다
    const lat = home.lat / DEGREES, tilt = Math.sin(ring.pitch) * Math.sin(lat) - Math.cos(ring.pitch) * Math.cos(ring.yaw) * Math.cos(lat);
    assert.ok(Math.abs(tilt) >= 0.24 - 1e-9, `${zone}: geostationary ring opens ${Math.abs(tilt)}`);
    // 6.9 에서 7.7 로 가며 카메라가 크게 출렁이지 않는다
    assert.ok(Math.abs(ring.pitch - whole.pitch) < 0.36, `${zone}: ${whole.pitch} → ${ring.pitch}`);
  }
  // 북반구 중위도는 그대로, 남반구와 고위도는 더 올려 잡는다
  const at = (zone) => earth.posesFor(homeFor(zone))[0].pitch;
  close(at('Asia/Seoul'), 0.62, 1e-9); close(at('America/New_York'), 0.62, 1e-9); close(at('Asia/Tokyo'), 0.62, 1e-9);
  assert.ok(at('Australia/Sydney') > 1.0 && at('America/Sao_Paulo') > 0.95 && at('Asia/Singapore') > 0.7 && at('Europe/London') > 0.74);
  // 같은 집이면 언제나 같은 자세 (순수 함수), out 을 주면 그 객체를 고친다
  const out = earth.posesFor(homeFor('Asia/Seoul'));
  assert.equal(earth.posesFor(homeFor('Europe/Stockholm'), out), out);
  assert.deepEqual(out, earth.posesFor(homeFor('Europe/Stockholm')));
});

test('레이어: 카르만 라벨은 줄 위에 달고, 눈금이 화면 오른쪽 끝에 붙어 있는 동안에는 감춘다', () => {
  const { app } = fakeApp();
  quietly(() => {
    const layer = earth.createLayer(app), karman = layer.labels().find((l) => l.id === 'earth:karman');
    const X = tangentReach(EARTH.radius, 1e5) / 1e6;
    const at = (log, size, mode) => { const frame = { ...frameAt(layer, log, size), mode }; layer.update(frame); return [karman.anchor, ...karman.pos]; };
    // 어느 화면에서든 줄 위의 점(줄이 카르만 선 높이에 닿는 곳). "내 줄의 끝" 글자와 겹치는 것은 라벨 엔진이 막는다(reach:hint)
    for (const mode of ['explore', 'story']) for (const size of [{ w: 1440, h: 900 }, { w: 390, h: 844 }]) {
      assert.deepEqual(at(6.3, size, mode), ['top', X, 0, 0]); assert.ok(karman.opacity > 0.9, `opacity ${karman.opacity}`);
    }
    // 눈금이 화면 오른쪽 끝에 붙어 있는 동안에는(세로 화면의 6.0) 글자를 둘 자리가 없다: 감춘다
    at(6.0, { w: 390, h: 844 }, 'explore'); assert.ok(karman.opacity < 0.05, `opacity ${karman.opacity}`);
    at(6.0, { w: 1440, h: 900 }, 'explore'); assert.equal(karman.opacity, 1);
    layer.dispose();
  });
});
