// 다른 사람들의 신호(/signals, SHARE.md §6): 서버 답 읽기, 놓는 자리, 처음 볼 배율, 이름표의 수, 점 고르기, "나" 가 없는 화면.
import test, { before } from 'node:test';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { PerspectiveCamera } from 'three';
import { generateI18n } from './i18n-gen.mjs';
import { makeSignals, PAYLOAD } from './signals.fixture.mjs';
import { createLabels, labelFact } from '../src/engine/labels.js';
import { VIEW_MAX, VIEW_MIN, frameLog } from '../src/journey.js';
import { MAX_SIGNALS, firstBeyond, railGlow, readSignals, startLogOf, whereAre } from '../src/web/signals.calc.js';

const root = fileURLToPath(new URL('..', import.meta.url));
let createApp, parseParams, scene, reach;
before(async () => {
  generateI18n(root);
  ({ createApp, parseParams } = await import('../src/app.js'));
  scene = await import('../src/scene/signals.js'); reach = await import('../src/scene/reach.js');
});
const read = (n, opt) => readSignals({ signals: makeSignals(n, opt) });
const SETS = [['0', () => read(0)], ['1', () => read(1)], ['7', () => read(7)], ['60', () => read(60)], ['300', () => read(300)], ['같은 거리 300', () => read(300, { same: 4.2e9 })]];

test('서버의 답: 가까운 것부터, 거리는 토큰 × 1cm, 모양이 다른 줄은 버리고, 약속과 다른 답은 null', () => {
  const list = readSignals({ signals: [{ tokens: 3.2e9, models: ['claude-opus-4-6', 'gpt-5.5'] }, { tokens: 4100, models: [] }, { tokens: '9', models: [] }, { tokens: 0, models: [] }, { tokens: -5 }, { tokens: NaN }, null, 'x', { tokens: 7e5, models: ['a', 'b', 'c', 'd', 3, ' '] }] });
  assert.deepEqual(list.map((s) => s.tokens), [4100, 7e5, 3.2e9]);
  assert.deepEqual(list.map((s) => s.id), ['signal:0', 'signal:1', 'signal:2']);
  assert.ok(Math.abs(list[2].m - 3.2e7) < 1 && Math.abs(list[2].log - Math.log10(3.2e7)) < 1e-9);
  assert.deepEqual([list[0].models, list[1].models], [[], ['a', 'b', 'c']]);
  for (const bad of [null, undefined, [], {}, { signals: {} }, 'x', { error: { code: 'internal' } }]) assert.equal(readSignals(bad), null, JSON.stringify(bad));
  assert.deepEqual(readSignals({ signals: [] }), []);
  assert.equal(readSignals({ signals: makeSignals(420) }).length, MAX_SIGNALS);
  assert.deepEqual(read(60), read(60), '같은 답이면 언제나 같은 자리');
});

test('자리: 방향의 길이는 1이고, 고리의 평면 가까이에 있으며, 고리의 이름이 서는 쪽은 비어 있다', () => {
  for (const [name, make] of SETS) for (const s of make()) {
    assert.ok(Math.abs(Math.hypot(...s.dir) - 1) < 1e-12, name);
    assert.ok(Math.abs(s.dir[1]) < 0.17, `${name}: 평면에서 ${s.dir[1]}`);
    const a = Math.atan2(s.dir[2], s.dir[0]), gap = Math.abs(Math.atan2(Math.sin(a - 0.95), Math.cos(a - 0.95)));
    assert.ok(gap > 0.24, `${name}: 고리의 이름과 ${gap.toFixed(2)} 라디안`);
  }
  // 거리가 거의 같은 것이 많아도 한곳에 뭉치지 않는다: 어느 1/8 바퀴에도 고르게 있고, 완전히 겹치는 둘은 없다
  const same = read(300, { same: 4.2e9 }), sectors = new Array(8).fill(0);
  for (const s of same) sectors[Math.floor(((Math.atan2(s.dir[2], s.dir[0]) + Math.PI) / (Math.PI * 2)) * 8) % 8]++;
  assert.ok(sectors.filter((n) => n < 34).length <= 1 && Math.max(...sectors) <= 46, `${sectors.join(' ')} (비워 둔 쪽 하나만 성기다)`);
  assert.ok(same.some((s) => Math.abs(s.dir[1]) > 0.1), '몰린 것들은 위아래로 띠가 된다');
  for (const s of read(7)) assert.ok(Math.abs(s.dir[1]) < 0.02, '몇 개뿐이면 평면에 놓인다');
  for (let i = 0; i < same.length; i++) for (let j = i + 1; j < same.length; j++) assert.ok(Math.hypot(...same[i].dir.map((v, k) => v - same[j].dir[k])) > 1e-4);
});

test('처음 볼 배율: 신호가 없으면 없고, 하나면 그 신호가 알맞게 들어오고, 많으면 어디보다 많이 보인다', () => {
  assert.equal(startLogOf([]), null);
  const [one] = read(1); assert.ok(Math.abs(startLogOf([one]) - frameLog(one.log)) < 1e-9);
  const count = (list, log) => { const w = whereAre(list, log); return w.n; };
  for (const [name, make] of SETS.slice(2)) {
    const list = make(), start = startLogOf(list);
    let most = 0; for (let v = VIEW_MIN; v < VIEW_MAX; v += 0.05) most = Math.max(most, count(list, v));
    assert.ok(start >= VIEW_MIN && start <= VIEW_MAX && count(list, start) >= most * 0.8, `${name}: ${count(list, start)} / ${most}`);
  }
  const far = readSignals({ signals: [{ tokens: 10, models: [] }] }); assert.ok(startLogOf(far) >= VIEW_MIN, '책상보다 가까이 가지 않는다');
});

test('배율 읽기: 안에 · 더 멀리 · 안쪽에 · 근처에 없음, 그리고 번호 찾기', () => {
  const list = readSignals({ signals: [{ tokens: 1e6, models: [] }, { tokens: 1e12, models: [] }] }); // 10^4 · 10^10 미터
  assert.deepEqual({ ...whereAre(list, 4.2) }, { kind: 'here', n: 1 });
  assert.equal(whereAre(list, 0).kind, 'beyond'); assert.equal(whereAre(list, 7).kind, 'none'); assert.equal(whereAre(list, 14).kind, 'within');
  assert.deepEqual([firstBeyond(list, 3), firstBeyond(list, 4), firstBeyond(list, 5), firstBeyond(list, 11), firstBeyond([], 0)], [0, 1, 1, 2, 0]);
  assert.equal(railGlow([], '1, 2, 3'), '');
  for (const [, make] of SETS.slice(1)) assert.match(railGlow(make(), '1, 2, 3'), /^linear-gradient\(to top, (rgba\(1, 2, 3, [\d.]+\) [\d.]+%(, )?)+\)$/);
});

// ── 장면
const SAFE = { top: 56, right: 44, bottom: 64, left: 4 };
function setup(list, { w = 1280, h = 800, lang = 'en', rm = false } = {}) {
  const app = createApp({ payload: PAYLOAD, params: parseParams(`#lang=${lang}${rm ? '&rm=1' : ''}`), env: { languages: ['en-US'], timeZone: 'America/New_York' } });
  const dpr = 2;
  const ctx = new Proxy({ font: '', globalAlpha: 1, measureText: (s) => ({ width: s.length * 7 * dpr }) }, { get: (o, k) => (k in o ? o[k] : () => {}), set: (o, k, v) => { o[k] = v; return true; } });
  const overlay = { ctx, dpr, width: w * dpr, height: h * dpr, font: (px, weight) => `${weight} ${px * dpr}px x`, addPass() {}, removePass() {} };
  const camera = new PerspectiveCamera(36, w / h, 0.01, 100);
  camera.position.set(-0.98, 1.92, 2.64); camera.lookAt(0, 0, 0); camera.updateMatrixWorld(); camera.updateProjectionMatrix();
  app.engine = { layers: { fade: (m) => m, within: (id, fn) => fn() }, overlay, camera, size: { w, h }, requestRender() {} };
  app.engine.labels = createLabels({ app });
  Object.assign(app.engine.labels.safe, SAFE);
  app.signals = { status: 'ready', list };
  const layer = scene.createLayer(app);
  app.bus.emit('signals', app.signals);
  const show = (log) => {
    const f = { time: 1, view: { log, radius: 10 ** log }, opacity: 1, quality: 'high', dpr, size: { w, h }, camera, mode: 'explore' };
    layer.update(f);
    app.engine.labels.collect([{ layer, scale: 1, opacity: 1 }], f, camera, overlay);
    return app.engine.labels.list();
  };
  return { app, layer, show };
}

test('이 레이어는 신호 페이지에만 있고, 그 페이지에는 "나" 도 회사들의 고리도 없다', () => {
  const plain = createApp({ payload: { ...PAYLOAD, web: undefined }, params: parseParams('#lang=en'), env: { languages: ['en-US'], timeZone: 'Asia/Seoul' } });
  assert.equal(scene.createLayer(plain), null);
  const { app } = setup(read(7));
  assert.deepEqual(app.journey.rings, []); assert.ok(app.journey.stages.length > 10);
  const layer = reach.createLayer(app), f = (log) => ({ time: 1, view: { log, radius: 10 ** log }, opacity: 1, story: null, quality: 'high', dpr: 2, size: { w: 1280, h: 800 }, camera: app.engine.camera, mode: 'explore' });
  for (let log = 0; log <= 26; log += 0.5) {
    layer.update(f(log));
    assert.deepEqual([...new Set(layer.labels(f(log)).map((L) => L.kind))].filter((k) => k !== 'stage'), [], `log ${log}`);
    assert.equal(layer.hint.kind, null);
  }
});

test('이름표: 화면 크기에 맞는 수만, 같은 것들이 이어서, 그리고 약속(A.5)을 지킨다', () => {
  for (const [name, make] of SETS) for (const [w, h, cap] of [[1280, 800, 22], [390, 844, 8], [2560, 1440, 24]]) {
    const list = make(), { layer, show } = setup(list, { w, h });
    for (let log = VIEW_MIN; log <= VIEW_MAX; log += 0.23) {
      show(log);
      const labels = layer.labels();
      assert.ok(labels.filter((L) => L.opacity > 0.5).length <= cap, `${name} ${w}x${h} log ${log.toFixed(1)}: ${labels.length}`);
      for (const L of labels) assert.ok(L.kind === 'signal' && L.text && L.sub && Number.isFinite(L.pos[0] + L.pos[1] + L.pos[2]) && L.priority <= 100, JSON.stringify(L));
    }
    if (list.length) assert.ok(show(startLogOf(list)).length > 0, `${name} ${w}x${h}: 처음 화면에 이름표가 하나는 있다`);
  }
  // 조금 움직여도 이름표를 단 것들이 갑자기 바뀌지 않는다
  const { layer, show } = setup(read(300)), at = startLogOf(read(300));
  const names = (log) => { show(log); return new Set(layer.labels().filter((L) => L.opacity > 0.5).map((L) => L.id)); };
  const a = names(at), b = names(at + 0.05); assert.ok([...a].filter((id) => b.has(id)).length >= a.size * 0.6, `${a.size} → ${b.size}`);
});

test('고르기: 이름표가 없는 점도 그 자리에서 잡히고, 거리는 그대로이며, 빈 곳은 비어 있다', () => {
  for (const [name, make] of SETS.slice(1)) {
    const list = make(), { app, layer, show } = setup(list), log = startLogOf(list);
    show(log);
    const seen = list.filter((s) => s.log - log > -0.7 && s.log - log < 0), cam = app.engine.camera;
    assert.ok(seen.length, name);
    let hits = 0;
    for (const s of seen) {
      const L = layer.labelOf(s.id), r = 10 ** (s.log - log);
      assert.ok(Math.abs(Math.hypot(...L.pos) - r) < 1e-9, '원점에서의 거리가 곧 신호의 거리다');
      const p = cam.position.clone().set(...L.pos).project(cam), hit = app.engine.labels.pick((p.x * 0.5 + 0.5) * 1280, (0.5 - p.y * 0.5) * 800, 4);
      assert.ok(hit?.label.kind === 'signal' && hit.rect.w > 0 && hit.point && hit.layerId === 'signals', `${name} ${s.id}`);
      if (hit.label === L) hits++;
    }
    assert.ok(hits >= seen.length * (list.length > 60 ? 0.5 : 0.85), `${name}: ${hits} / ${seen.length} 개가 바로 자기 자리에서 잡힌다`);
    assert.equal(app.engine.labels.pick(1275, 795, 0), null);
    layer.dispose();
    app.engine.labels.collect([], { mode: 'explore', dpr: 2, size: { w: 1280, h: 800 } }, cam, app.engine.overlay);
    assert.equal(app.engine.labels.pick(640, 400, 400), null, 'dispose 뒤에는 점을 잡지 않는다');
  }
});

test('고른 신호: 이름표가 늘 보이고 거리 고리가 켜진다. 설명 카드에는 토큰 · 거리 · 모델 · 안내가 있다', () => {
  const list = read(300), { app, layer, show } = setup(list), log = startLogOf(list);
  show(log);
  const shown = new Set(layer.labels().map((L) => L.id)), quiet = list.find((s) => Math.abs(s.log - log + 0.2) < 0.1 && !shown.has(s.id));
  app.bus.emit('explore:focus', { chosen: quiet.id, hover: null });
  assert.ok(show(log).some((d) => d.label.id === quiet.id), '이름표가 없던 것도 고르면 이름이 보인다');
  const [ring] = layer.object.children; assert.ok(ring.visible && Math.abs(ring.scale.x - 10 ** (quiet.log - log)) < 1e-9);
  app.bus.emit('explore:focus', { chosen: null, hover: null }); show(log); assert.ok(!ring.visible);
  const L = layer.labelOf(quiet.id), fact = labelFact(L, app.t);
  assert.equal(fact.title, L.text); assert.match(fact.title, /^About [\d.]+[KMBT] tokens$/); assert.match(fact.body, /1 cm.*(mi|ft)/);
  assert.equal(fact.lines.length, 1); assert.ok(fact.foot.length > 20 && fact.kicker);
  const before = L; app.settings.set('lang', 'ko'); assert.equal(layer.labelOf(quiet.id), before, '말이 바뀌어도 라벨 객체는 그대로다'); assert.match(before.text, /토큰/);
  assert.equal(layer.animated(), true); assert.equal(setup(list, { rm: true }).layer.animated(), false, '움직임을 줄이면 물결도 없다');
});
