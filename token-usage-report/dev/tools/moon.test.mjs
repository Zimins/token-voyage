// 달 레이어의 검사: 레이어를 Node 에서 만들어 계약(A.4 · A.5)과 실제 비율(data/world.js)을 본다.
import test, { before } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { PerspectiveCamera } from 'three';
import { generateI18n } from './i18n-gen.mjs';
import { EARTH, MOON } from '../src/data/world.js';
import { LADDER } from '../src/data/ladder.js';
import { createRig, FOV } from '../src/engine/rig.js';
import { labelFact } from '../src/engine/labels.js';

const root = fileURLToPath(new URL('..', import.meta.url));
const load = (name) => JSON.parse(readFileSync(new URL(`../fixtures/${name}.json`, import.meta.url), 'utf8'));
const close = (a, b, eps = 1e-9) => assert.ok(Math.abs(a - b) <= eps, `${a} ≈ ${b}`);
const UNIT = 1e8;
let appModule, moon, earth;
before(async () => { generateI18n(root); appModule = await import('../src/app.js'); moon = await import('../src/scene/moon.js'); earth = await import('../src/scene/earth.js'); });

function fakeApp(fixture = 'medium', hash = '#lang=en', env = {}) {
  const { createApp, parseParams } = appModule;
  const app = createApp({ payload: load(fixture), params: parseParams(hash), env: { languages: ['en-US'], timeZone: 'Asia/Seoul', systemReducedMotion: () => false, ...env } });
  const faded = [];
  app.engine = { layers: { fade(m, base = m.opacity ?? 1) { m.transparent = true; m.userData.fadeBase = base; faded.push(m); return m; }, unfade() {}, within: (id, fn) => fn() } };
  return { app, faded };
}
function frameAt(layer, log, { time = 0, w = 1440, h = 900 } = {}) {
  const camera = new PerspectiveCamera(FOV, w / h, 0.03, 1e7), rig = createRig(camera);
  rig.setPoses(layer.id, layer.poses, layer.range);
  rig.apply(log, w / h);
  layer.object.scale.setScalar(10 ** (layer.unitLog - log));
  return { time, view: { log }, opacity: 1, story: null, quality: 'high', dpr: 2, size: { w, h }, camera, pose: rig.current, mode: 'explore' };
}
function quietly(fn) {
  const said = [], warn = console.warn, error = console.error;
  console.warn = (...a) => said.push(a.join(' ')); console.error = (...a) => said.push(a.join(' '));
  try { fn(); } finally { console.warn = warn; console.error = error; }
  assert.deepEqual(said, []);
}

test('레이어: 계약의 모양, 조명 없음, 그리기 호출의 수', () => {
  const { app, faded } = fakeApp();
  let layer;
  quietly(() => { layer = moon.createLayer(app); });
  assert.equal(layer.id, 'moon'); assert.equal(layer.unitLog, 8); assert.deepEqual(layer.range, [7.8, 8.2, 9.1, 9.5]);
  assert.ok(!layer.animated, '이 배율에는 움직이는 것이 없다');
  let draws = 0, far = 0;
  const materials = new Set();
  layer.object.traverse((o) => {
    assert.ok(!o.isLight);
    if (!o.geometry) return;
    draws++; materials.add(o.material);
    assert.ok(o.renderOrder >= -100 && o.renderOrder <= 100);
    o.geometry.computeBoundingSphere(); far = Math.max(far, o.geometry.boundingSphere.radius + o.position.length() + o.parent.position.length());
  });
  assert.ok(draws <= 7, `draw calls ${draws}`);
  assert.ok(far < 1e4, `geometry within 10^4 local units (${far})`);
  for (const m of materials) { assert.ok(faded.includes(m)); assert.ok(m.isShaderMaterial || m.isLineBasicMaterial, m.type); }
  quietly(() => layer.dispose());
});

test('레이어: 달은 실제 거리와 크기, L2 는 토큰 줄 위에 있다', () => {
  const { app } = fakeApp();
  quietly(() => {
    const layer = moon.createLayer(app), labels = layer.labels();
    const RE = EARTH.radius / UNIT;
    const body = layer.object.children.find((o) => o.isMesh);
    close(body.geometry.parameters.radius, MOON.radius / UNIT, 1e-12);
    close(Math.hypot(body.position.x, body.position.y + RE, body.position.z), MOON.distance / UNIT, 1e-9);   // 지구 중심에서 잰 거리
    close(Math.atan2(body.position.z, body.position.x), MOON.angle, 1e-12);
    const label = (id) => labels.find((l) => l.id === id);
    // L2 는 줄 위(작은 고리 표식), 웹 망원경은 그 둘레의 고리 위: 고리는 줄과 직각이고 달의 궤도만 한 크기다
    const L2 = LADDER.find((s) => s.id === 'l2').m / UNIT, webb = label('moon:webb').pos, marks = layer.object.children.find((o) => o.isPoints).geometry.attributes.position.array;
    assert.deepEqual(Array.from(marks.slice(9, 12)), [Math.fround(L2), 0, 0]);
    close(webb[0], L2, 1e-12); close(Math.hypot(webb[1], webb[2]), MOON.distance / UNIT, 1e-9);
    assert.deepEqual(Array.from(marks.slice(12, 15)), webb.map(Math.fround), '망원경의 점과 라벨은 같은 자리');
    // 달의 궤도: 반경이 달까지의 거리인 원, 중심은 지구 중심
    const pos = layer.object.children.find((o) => o.isLineSegments).geometry.attributes.position.array;
    // 웹 망원경의 고리(마지막 96 선분)가 망원경의 점을 지난다
    let near = Infinity;
    for (let i = (256 + 96) * 2; i < (256 + 96 + 96) * 2; i++) { close(pos[i * 3], L2, 1e-5); near = Math.min(near, Math.hypot(pos[i * 3 + 1] - webb[1], pos[i * 3 + 2] - webb[2])); }
    assert.ok(near < MOON.distance / UNIT * 0.04, `webb on its loop (${near})`);
    for (let i = 0; i < 512; i += 37) { close(Math.hypot(pos[i * 3], pos[i * 3 + 2]), MOON.distance / UNIT, 1e-6); close(pos[i * 3 + 1], -RE, 1e-6); }
    // 정지 궤도의 고리: 지구 중심에서 반경 + 고도
    for (let i = 512; i < 512 + 192; i += 23) close(Math.hypot(pos[i * 3], pos[i * 3 + 1] + RE, pos[i * 3 + 2]), (EARTH.radius + EARTH.geostationaryAltitude) / UNIT, 1e-6);
    layer.dispose();
  });
});

test('레이어: 범위의 모든 배율에서 갱신되고, 라벨의 설명이 두 언어로 풀린다', () => {
  for (const [fixture, hash] of [['medium', '#lang=en'], ['medium', '#lang=ko'], ['tiny', '#lang=ko'], ['huge', '#lang=en&rm=1']]) {
    const { app } = fakeApp(fixture, hash);
    quietly(() => {
      const layer = moon.createLayer(app), labels = layer.labels();
      for (let log = 7.8; log <= 9.5001; log += 0.1) {
        const frame = frameAt(layer, log);
        layer.update(frame);
        assert.equal(layer.labels(frame), labels);
        for (const label of labels) {
          assert.ok(typeof label.text === 'string' && label.text && label.pos.every(Number.isFinite) && label.opacity >= 0 && label.opacity <= 1, `${label.id} @ ${log.toFixed(1)}`);
          const fact = labelFact(label, app.t);
          assert.ok(fact && fact.body && !/[{}]/.test(fact.body) && fact.source, `${label.id}: fact`);
          assert.ok(label.sub && !/[{}]/.test(label.sub) && /\d/.test(label.sub) && /[^\d\s.,]/.test(label.sub.replace(/km|mi|만|M|K/g, '')), `${label.id}: sub says what the number is (${label.sub})`);
        }
      }
      layer.dispose();
    });
  }
});

test('라벨: 기준점 표시가 달과 지구를 덮지 않는다 (달은 표식 고리 위, 지구는 그 아래)', () => {
  const { app } = fakeApp();
  quietly(() => {
    const layer = moon.createLayer(app), labels = layer.labels(), body = layer.object.children.find((o) => o.isMesh);
    const at = (id) => labels.find((l) => l.id === id).pos;
    for (const [w, h, dpr] of [[1440, 900, 1], [390, 844, 2]]) for (const log of [8.2, 8.6, 9.0, 9.4]) {
      const frame = { ...frameAt(layer, log, { w, h }), dpr }, s = layer.object.scale.x;
      layer.update(frame);
      const px = (p) => { const v = frame.camera.position.clone().set(p[0] * s, p[1] * s, p[2] * s).project(frame.camera); return [(v.x * 0.5 + 0.5) * w, (1 - (v.y * 0.5 + 0.5)) * h]; };
      const m = px(body.position.toArray()), lm = px(at('moon:moon'));
      close(lm[0], m[0], 0.5); close(m[1] - lm[1], 13 - 2.5 / dpr, 0.6);   // 표식 고리(26 px)의 맨 위
      const c = px([0, -EARTH.radius / UNIT, 0]), le = px(at('moon:earth')), earthPx = (EARTH.radius / UNIT) * s * (h / 2) / Math.tan((FOV * Math.PI) / 360) / frame.camera.position.length();
      close(le[0], c[0], 1); assert.ok(le[1] - c[1] > earthPx + 4 && le[1] - c[1] < earthPx * 1.15 + 9, `earth label ${le[1] - c[1]} px below the centre (radius ${earthPx})`);
      assert.equal(labels.find((l) => l.id === 'moon:moon').anchor, 'top');
    }
    // 달이 화면 위쪽 끝에 붙어 있으면(위에 글자 둘 자리가 없으면) 고리의 맨 아래에, 아래로 단다
    const moonLabel = labels.find((l) => l.id === 'moon:moon');
    app.engine.labels = { safe: { top: 80, right: 0, bottom: 0, left: 0 } };
    const frame = { ...frameAt(layer, 8.1), dpr: 1 }, s = layer.object.scale.x;
    layer.update(frame);
    const px = (p) => { const v = frame.camera.position.clone().set(p[0] * s, p[1] * s, p[2] * s).project(frame.camera); return [(v.x * 0.5 + 0.5) * 1440, (1 - (v.y * 0.5 + 0.5)) * 900]; };
    const m = px(body.position.toArray()), lm = px(moonLabel.pos);
    assert.ok(m[1] > 0 && m[1] < 80 + 62, `the Moon is near the top edge (${m[1]})`);
    assert.equal(moonLabel.anchor, 'bottom'); close(lm[0], m[0], 0.5); close(lm[1] - m[1], 13 - 2.5, 0.6);
    delete app.engine.labels;
    layer.dispose();
  });
});

test('두 지구본: 겹쳐 보이는 구간에서 달 레이어의 것이 더 작고 먼저 그려진다', () => {
  const { app } = fakeApp();
  quietly(() => {
    const a = earth.createLayer(app), b = moon.createLayer(app);
    const bodyA = a.object.children[0].children[0], bodyB = b.object.children[0].children[0];
    assert.ok(bodyB.renderOrder < bodyA.renderOrder);
    assert.ok(bodyB.geometry.parameters.radius * 1e8 < bodyA.geometry.parameters.radius * 1e6, '깊이가 다투지 않게 반경이 다르다');
    // 같은 자리, 같은 방향: 교차 페이드 중에 그림이 이어진다
    close(a.object.children[0].position.y * 1e6, b.object.children[0].position.y * 1e8, 1e-3);
    assert.deepEqual(a.object.children[0].quaternion.toArray(), b.object.children[0].quaternion.toArray());
    a.dispose(); b.dispose();
  });
});

test('레이어: 달이 가로와 세로 화면 모두에서 화면 안에 든다 (기본 자세)', () => {
  const { app } = fakeApp();
  quietly(() => {
    const layer = moon.createLayer(app), at = layer.labels().find((l) => l.id === 'moon:moon').pos;
    for (const [w, h] of [[1440, 900], [390, 844]]) for (const log of [8.5, 8.6, 8.8, 9.1]) {
      const frame = frameAt(layer, log, { w, h }), s = layer.object.scale.x;
      const p = frame.camera.position.clone().set(at[0] * s, at[1] * s, at[2] * s).project(frame.camera);
      assert.ok(Math.abs(p.x) < 1 && Math.abs(p.y) < 1, `moon on screen at ${log} (${w}x${h}): ${p.x}, ${p.y}`);
    }
    layer.dispose();
  });
});
