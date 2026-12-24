// 도달 레이어와 라벨 엔진의 약속: "내 줄의 끝" 글자의 자리, 같은 것을 부르는 라벨은 하나만, 줄이 자라는 동안의 이름표, 여정이 바뀔 때의 다시 짓기.
import test, { before } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { PerspectiveCamera } from 'three';
import { generateI18n } from './i18n-gen.mjs';
import { createLabels } from '../src/engine/labels.js';

const root = fileURLToPath(new URL('..', import.meta.url));
const load = (name) => JSON.parse(readFileSync(new URL(`../fixtures/${name}.json`, import.meta.url), 'utf8'));
let createApp, parseParams, reach;
before(async () => {
  generateI18n(root);
  ({ createApp, parseParams } = await import('../src/app.js'));
  reach = await import('../src/scene/reach.js');
});

const SAFE = { top: 56, right: 44, bottom: 64, left: 4 };
function setup(fixture = 'medium', { w = 1440, h = 900, lang = 'en', timeZone = 'America/New_York' } = {}) {
  const app = createApp({ payload: load(fixture), params: parseParams(`#lang=${lang}&rm=1`), env: { languages: ['en-US'], timeZone } });
  const dpr = 2, passes = new Map();
  const ctx = new Proxy({ font: '', globalAlpha: 1, measureText: (s) => ({ width: s.length * 7 * dpr }) }, { get: (o, k) => (k in o ? o[k] : () => {}), set: (o, k, v) => { o[k] = v; return true; } });
  const overlay = { ctx, dpr, width: w * dpr, height: h * dpr, font: (px, weight) => `${weight} ${px * dpr}px x`, addPass: (id, fn) => passes.set(id, fn), removePass: (id) => passes.delete(id) };
  app.engine = { layers: { fade: (m) => m, within: (id, fn) => fn() }, overlay, requestRender() {} };
  app.engine.labels = createLabels({ app });
  Object.assign(app.engine.labels.safe, SAFE);
  const layer = reach.createLayer(app), camera = new PerspectiveCamera(36, w / h, 0.01, 100);
  // yaw = 줄이 화면에서 기우는 방향, pitch = 내려다보는 각
  const frame = (log, { mode = 'explore', yaw = -0.35, pitch = 0.6, dist = 3.4, story = null } = {}) => {
    camera.position.set(dist * Math.cos(pitch) * Math.sin(yaw), dist * Math.sin(pitch), dist * Math.cos(pitch) * Math.cos(yaw));
    camera.lookAt(0, 0, 0); camera.updateMatrixWorld(); camera.updateProjectionMatrix();
    const f = { time: 1, view: { log, radius: 10 ** log }, opacity: 1, story, quality: 'high', dpr, size: { w, h }, camera, mode };
    layer.update(f);
    return f;
  };
  const collect = (f, records = []) => { app.engine.labels.collect([{ layer, scale: 1, opacity: 1 }, ...records], f, camera, overlay); return app.engine.labels.list(); };
  return { app, layer, overlay, passes, frame, collect };
}
const box = (s, f) => { const b = { x: 0, y: 0, w: 0, h: 0 }, blocker = s.app.engine.labels.blockers.find((x) => x.id === 'reach:hint'); return blocker.fn(f, s.overlay, b) ? { x: b.x / 2, y: b.y / 2, w: b.w / 2, h: b.h / 2 } : null; };

test('줄이 화면을 벗어나면 "내 줄의 끝" 글자가 안전 영역 안에 서고, 줄을 밟지 않으며, 라벨이 피할 자리로 등록된다', () => {
  for (const [w, h] of [[1440, 900], [390, 844], [844, 390]]) for (const yaw of [-1.1, -0.35, 0, 0.35, 1.1]) for (const pitch of [0.3, 0.8, 1.3]) {
    const s = setup('medium', { w, h }), f = s.frame(5, { yaw, pitch }), b = box(s, f), tag = `${w}x${h} yaw ${yaw} pitch ${pitch}`;
    if (s.layer.hint.kind !== 'out') { if (s.layer.hint.kind === null) assert.equal(b, null, tag); continue; }
    assert.ok(b && b.x >= SAFE.left && b.x + b.w <= w - SAFE.right && b.y >= SAFE.top && b.y + b.h <= h - SAFE.bottom, `${tag}: ${JSON.stringify(b)}`);
    // 줄(화살표에서 화면 안쪽으로 뻗은 반직선)이 상자를 지나지 않는다
    const { x, y, dx, dy } = s.layer.hint;
    for (let d = 0; d < 2000; d += 2) { const px = x - dx * d, py = y - dy * d; assert.ok(!(px > b.x && px < b.x + b.w && py > b.y && py < b.y + b.h), `${tag}: 줄이 글자를 지난다 (${Math.round(px)}, ${Math.round(py)}) ${JSON.stringify(b)}`); }
    // 화살표의 자리도 비워 둔다: 끝점이 그 안에 있다
    const arrow = { x: 0, y: 0, w: 0, h: 0 };
    assert.ok(s.app.engine.labels.blockers.find((k) => k.id === 'reach:arrow').fn(f, s.overlay, arrow) && Math.abs(arrow.x / 2 + arrow.w / 4 - x) < 6 && Math.abs(arrow.y / 2 + arrow.h / 4 - y) < 6, tag);
    // 같은 자리에 놓이려던 라벨은 비켜난다
    const m = f.camera, at = [b.x + b.w / 2, b.y + b.h / 2];
    const inv = m.projectionMatrixInverse.clone().premultiply(m.matrixWorld), e = inv.elements, nx = (at[0] / w) * 2 - 1, ny = 1 - (at[1] / h) * 2, nz = 0.9;
    const q = [0, 1, 2, 3].map((i) => e[i] * nx + e[4 + i] * ny + e[8 + i] * nz + e[12 + i]);
    const other = { id: 'x:over', pos: [q[0] / q[3], q[1] / q[3], q[2] / q[3]], text: 'Label', kind: 'place', priority: 99 };
    const placed = s.collect(f, [{ layer: { id: 'x', labels: () => [other] }, scale: 1, opacity: 1 }]).find((l) => l.label === other);
    if (placed) assert.ok(placed.rect.x + placed.rect.w <= b.x || placed.rect.x >= b.x + b.w || placed.rect.y + placed.rect.h <= b.y || placed.rect.y >= b.y + b.h, `${tag}: 라벨이 글자를 덮는다`);
  }
  const s = setup('medium');
  assert.equal(box(s, s.frame(5, { mode: 'story' })), null, '스토리에는 이 글자가 없다');
  const far = s.frame(9);
  assert.equal(s.layer.hint.kind, 'in');
  const b = box(s, far); // 고리가 화면 안에 있으면 글자 대신 조준 표시 한 칸만 비워 둔다 (전에는 자리를 알리지 않아 표시가 라벨의 글자를 지났다)
  assert.deepEqual([b.w, b.h], [40, 40]); assert.ok(Math.abs(b.x + 20 - s.layer.hint.x) < 1e-6 && Math.abs(b.y + 20 - s.layer.hint.y) < 1e-6);
  assert.equal(box(s, s.frame(9, { mode: 'story' })) === null, s.layer.hint.kind === null);
  s.layer.dispose();
  assert.ok(!s.app.engine.labels.blockers.some((b) => b.id.startsWith('reach:')) && !s.passes.has('reach:hint'), 'dispose 가 자리와 그리기를 거둔다');
});

test('조준 표시: 한가운데 서는 이름은 표시 바깥에 붙고, 글자가 표시와 겹치지 않는다', () => {
  for (const [w, h] of [[1440, 900], [390, 844], [844, 390], [640, 360]]) for (const log of [8.4, 9, 12]) {
    const s = setup('medium', { w, h }), f = s.frame(log), tag = `${w}x${h} log ${log}`;
    if (s.layer.hint.kind !== 'in') continue;
    const home = { id: 'x:home', pos: [0, 0, 0], text: 'The Sun', kind: 'place', priority: 99 }; // 표시가 겨누는 바로 그곳의 이름
    const placed = s.collect(f, [{ layer: { id: 'x', labels: () => [home] }, scale: 1, opacity: 1 }]).find((l) => l.label === home), b = box(s, f);
    assert.ok(placed, `${tag}: 이름이 사라지지 않는다`);
    for (const { rect: r, label } of s.app.engine.labels.list()) assert.ok(r.x + r.w <= b.x + 0.01 || r.x >= b.x + b.w - 0.01 || r.y + r.h <= b.y + 0.01 || r.y >= b.y + b.h - 0.01, `${tag} ${label.id}: ${JSON.stringify(r)} / ${JSON.stringify(b)}`);
  }
});

test('같은 것을 부르는 라벨은 하나만 보인다: 또렷한 장면의 이름이 고리를 이기고, 흐리면 고리가 남는다', () => {
  const s = setup('huge'), stage = s.app.journey.stage('moon'), f = s.frame(stage.log + 0.1);
  const ring = () => s.collect(f, records).some((l) => l.label.id === 'reach:stage:moon'), moon = { id: 'm:moon', names: 'moon', pos: [0.4, 0, -0.5], text: 'Moon', kind: 'place', priority: 1, opacity: 1 };
  let records = [];
  assert.equal(ring(), true);
  records = [{ layer: { id: 'm', labels: () => [moon] }, scale: 1, opacity: 1 }];
  const names = s.collect(f, records).map((l) => l.label.id);
  assert.ok(names.includes('m:moon') && !names.includes('reach:stage:moon'), '우선순위가 낮아도 장면의 이름이 남는다');
  moon.opacity = 0.2;
  assert.equal(ring(), true, '거의 사라진 이름은 고리의 라벨을 막지 않는다');
  moon.opacity = 1; moon.pos = [0, 0, 0.98 / Math.tan((36 * Math.PI) / 360)]; // 화면 밖의 이름
  assert.equal(ring(), true, '이긴 라벨이 놓이지 못하면 고리의 라벨이 나온다');
  // 엇갈리는 두 레이어의 같은 별: 밝은 쪽 하나
  const twins = [1, 2].map((i) => ({ id: `t:${i}`, names: 'sirius', pos: [0, 0, -0.6], text: 'Sirius', kind: 'place', priority: i }));
  for (const [a, b, want] of [[0.8, 0.2, 't:1'], [0.3, 0.7, 't:2']]) {
    const list = s.collect(f, [{ layer: { id: 'p', labels: () => [twins[0]] }, scale: 1, opacity: a }, { layer: { id: 'q', labels: () => [twins[1]] }, scale: 1, opacity: b }]);
    assert.deepEqual(list.map((l) => l.label.id).filter((id) => id.startsWith('t:')), [want]);
  }
  // 도시 쌍이 대신한 단계와 크기에 빗댄 단계는 그 천체의 이름을 대지 않는다
  const kr = setup('huge', { timeZone: 'Asia/Seoul' }), labels = new Map();
  for (let log = 3; log < 23; log += 0.2) { kr.frame(log); for (const l of kr.layer.labels()) labels.set(l.id, l); }
  assert.equal(labels.get('reach:stage:iss').names, null); assert.equal(labels.get('reach:stage:earth-diameter').names, null); assert.equal(labels.get('reach:stage:sun').names, 'sun');
});

test('줄이 자라는 동안에는 다 뻗은 거리를 적은 이름표를 보이지 않고, 여정이 바뀌면 고리의 라벨을 다시 만든다', () => {
  const s = setup('huge'), total = s.app.journey.reach.tokens, you = (f) => s.collect(f).some((l) => l.label.id === 'reach:you'), log = s.app.journey.viewLog;
  assert.equal(you(s.frame(log, { mode: 'story', story: { reachTokens: total * 0.9 } })), false);
  assert.equal(you(s.frame(log, { mode: 'story', story: { reachTokens: total } })), true);
  assert.equal(you(s.frame(log, { mode: 'story', story: { reachTokens: null } })), true);
  // 단계의 수가 달라져도(설정 · 자료가 바뀐 뒤) 터지지 않는다
  const j = s.app.journey, more = { ...j, stages: [...j.stages, { ...j.stages[0], id: 'later', m: 1e8, log: 8, labelKey: 'journey.stage.moon' }] };
  Object.defineProperty(s.app, 'journey', { value: more });
  s.frame(8.1);
  assert.ok(s.layer.labels().some((l) => l.id === 'reach:stage:later'));
});
