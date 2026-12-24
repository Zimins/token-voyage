// 우주 레이어의 순수 계산 시험: 그물의 결정성 · 범위 · 빈 곳 · 점 예산 · 실제 천체의 자리 · 문자열.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { LIGHT_YEAR, equatorialToLocal } from '../src/data/world.js';
import { LADDER } from '../src/data/ladder.js';
import { createCloud } from '../src/scene/galaxy.cloud.js';
import { BOOTES_VOID, CLUSTERS, CMB, LOCAL_GROUP, MLY, WEB_LEVELS, sig } from '../src/scene/cosmos.data.js';
import { buildGalaxy, buildShell, buildSheet, buildWeb, tiltedFrame } from '../src/scene/cosmos.web.js';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const json = (path) => JSON.parse(readFileSync(join(root, path), 'utf8'));
const U = 1e24;
const web = (level, extra = {}) => { const cloud = createCloud(), threads = createCloud(); const info = buildWeb(cloud, { seed: `web-${level.id}`, radius: level.radius / U, cell: level.cell / U, beads: level.beads, taper: level.taper, rim: level.rim, threads, ...extra }); return { cloud, threads, info }; };

test('cosmos: 그물은 씨앗으로 정해지고, 반경 안에 있다', () => {
  for (const level of WEB_LEVELS) {
    const a = web(level), b = web(level), R = level.radius / U;
    assert.equal(a.cloud.count, b.cloud.count);
    assert.deepEqual(Array.from(a.cloud.pos.subarray(0, 300)), Array.from(b.cloud.pos.subarray(0, 300)));
    assert.ok(a.info.nodes > 150 && a.info.edges > a.info.nodes, `${level.id}: 마디 ${a.info.nodes}, 필라멘트 ${a.info.edges}`);
    assert.ok(a.cloud.count > 6000 && a.cloud.count < 24000, `${level.id}: 점 ${a.cloud.count}`);
    assert.equal(a.threads.count % 2, 0);
    for (let i = 0; i < a.cloud.count; i++) {
      const r = Math.hypot(a.cloud.pos[i * 3], a.cloud.pos[i * 3 + 1], a.cloud.pos[i * 3 + 2]);
      assert.ok(Number.isFinite(r) && r < R * 1.6, `${level.id}: 반경 밖의 점 ${r / R}`);
    }
  }
});

test('cosmos: 점 예산 — 어느 배율에서든 그리는 그물의 점과 껍질을 합쳐 9만 점을 넘지 않는다', () => {
  const counts = WEB_LEVELS.map((level) => web(level).cloud.count), shell = createCloud();
  buildShell(shell, 440, { seed: 'last-light' });
  // 레이어는 겹마다 from − 0.22 부터 to + 0.3 까지만 그린다 (cosmos.js 의 tiers). 한 프레임 전체의 예산은 20만 점이고, 이 배율에서 은하 레이어는 그리지 않는다.
  for (let log = 23; log <= 26.7; log += 0.05) {
    let total = log > 25.9 ? shell.count : 0;
    WEB_LEVELS.forEach((level, i) => { if (log > level.from - 0.22 && log < level.to + 0.3) total += counts[i]; });
    assert.ok(total < 90000, `배율 ${log.toFixed(2)}: 점 ${total}`);
  }
  for (let i = 0; i < shell.count; i += 97) assert.ok(Math.abs(Math.hypot(shell.pos[i * 3], shell.pos[i * 3 + 1], shell.pos[i * 3 + 2]) - 440) < 440 * 0.05);
});

test('cosmos: 빈 곳(거시공동)에는 마디를 두지 않고, 정해 준 은하단은 마디가 된다', () => {
  const level = WEB_LEVELS[0], pos = equatorialToLocal(BOOTES_VOID.ra, BOOTES_VOID.dec, [0, 0, 0], BOOTES_VOID.m / U), radius = BOOTES_VOID.radius / U;
  const count = (cloud) => { let n = 0; for (let i = 0; i < cloud.count; i++) if (Math.hypot(cloud.pos[i * 3] - pos[0], cloud.pos[i * 3 + 1] - pos[1], cloud.pos[i * 3 + 2] - pos[2]) < radius * 0.6) n++; return n; };
  const open = web(level), carved = web(level, { voids: [{ pos, radius }] });
  assert.ok(count(carved.cloud) < Math.max(12, count(open.cloud) * 0.5), `빈 곳 안의 점 ${count(carved.cloud)} (비우지 않으면 ${count(open.cloud)})`);
  const fixed = [{ pos: [3.3, 0.4, -1.2], weight: 2 }], withFixed = web(level, { fixed });
  let nearFixed = 0;
  for (let i = 0; i < withFixed.cloud.count; i++) if (Math.hypot(withFixed.cloud.pos[i * 3] - 3.3, withFixed.cloud.pos[i * 3 + 1] - 0.4, withFixed.cloud.pos[i * 3 + 2] + 1.2) < 0.3) nearFixed++;
  assert.ok(nearFixed >= 10, `정해 준 마디 둘레의 점 ${nearFixed}`);
});

test('cosmos: 그물눈 — 가까운 겹만 실제 크기이고, 큰 겹은 과장되었다고 적혀 있다', () => {
  assert.equal(WEB_LEVELS[0].exact, true);
  assert.ok(WEB_LEVELS[0].cell >= 150 * MLY && WEB_LEVELS[0].cell <= 400 * MLY);
  for (const level of WEB_LEVELS.slice(1)) { assert.equal(level.exact, false); assert.ok(level.cell > WEB_LEVELS[0].cell * 2); }
  assert.ok(Math.abs(WEB_LEVELS.at(-1).radius - CMB.m) < CMB.m * 0.01);
  // 겹은 안에서 밖으로 이어지고, 보이는 배율이 겹친다 (빈 구간이 없다)
  for (let i = 1; i < WEB_LEVELS.length; i++) {
    assert.ok(WEB_LEVELS[i].radius > WEB_LEVELS[i - 1].radius * 2 && WEB_LEVELS[i].cell < WEB_LEVELS[i - 1].cell * 4);
    assert.ok(WEB_LEVELS[i].from < WEB_LEVELS[i - 1].to - 0.3, `${WEB_LEVELS[i].id}: 앞 겹이 사라지기 전에 나타난다`);
  }
});

test('cosmos: 안쪽 겹은 가장자리로 갈수록 흐려진다 (공의 테두리가 보이지 않게)', () => {
  const level = WEB_LEVELS[1], R = level.radius / U, { cloud, threads } = web(level);
  let rimMax = 0, coreMax = 0, threadRim = 0;
  for (let i = 0; i < cloud.count; i++) {
    const r = Math.hypot(cloud.pos[i * 3], cloud.pos[i * 3 + 1], cloud.pos[i * 3 + 2]) / R, a = cloud.color[i * 4 + 3];
    if (r > 0.93) rimMax = Math.max(rimMax, a); else if (r < 0.5) coreMax = Math.max(coreMax, a);
  }
  for (let i = 0; i < threads.count; i++) {
    const r = Math.hypot(threads.pos[i * 3], threads.pos[i * 3 + 1], threads.pos[i * 3 + 2]) / R;
    if (r > 0.93) threadRim = Math.max(threadRim, threads.color[i * 4 + 3]);
  }
  assert.ok(coreMax > 0.6 && rimMax < 0.09 && threadRim < 0.03, `가운데 ${coreMax}, 가장자리 ${rimMax}, 실 ${threadRim}`);
});

test('cosmos: 화면의 거리는 유효숫자 두 자리로 줄인다', () => {
  const ly = (m) => Math.round(sig(m) / LIGHT_YEAR);
  assert.equal(ly(2.4e22), 2500000);            // 사다리의 안드로메다
  assert.equal(ly(5e23), 53000000);             // 사다리의 처녀자리 은하단
  assert.equal(ly(321 * MLY), 320000000);
  assert.equal(Math.round(sig(4.4e26, 3) / LIGHT_YEAR / 1e8), 465);
  assert.equal(sig(0), 0);
});

test('cosmos: 실제 천체는 실제 방향과 거리에 있다', () => {
  const andromeda = LOCAL_GROUP.galaxies.find((g) => g.id === 'andromeda'), p = equatorialToLocal(andromeda.ra, andromeda.dec, [0, 0, 0], andromeda.m);
  assert.ok(Math.abs(Math.hypot(...p) / (1e6 * LIGHT_YEAR) - 2.5) < 0.01);
  // 사다리의 거리와 5% 안에서 맞는다 (레이어는 사다리 값을 쓴다)
  const ladder = (id) => LADDER.find((s) => s.id === id)?.m;
  if (ladder('andromeda')) assert.ok(Math.abs(ladder('andromeda') - andromeda.m) / andromeda.m < 0.05);
  const virgo = CLUSTERS.find((c) => c.id === 'virgo');
  if (ladder('virgo')) assert.ok(Math.abs(ladder('virgo') - virgo.m) / virgo.m < 0.05);
  if (ladder('universe')) assert.ok(Math.abs(ladder('universe') - CMB.m) / CMB.m < 0.02);
  // 안드로메다와 삼각형자리 은하는 하늘에서 15° 쯤 떨어져 있다
  const m33 = LOCAL_GROUP.galaxies.find((g) => g.id === 'triangulum'), a = equatorialToLocal(andromeda.ra, andromeda.dec), b = equatorialToLocal(m33.ra, m33.dec);
  const sep = (Math.acos(a[0] * b[0] + a[1] * b[1] + a[2] * b[2]) * 180) / Math.PI;
  assert.ok(sep > 13 && sep < 16, `M31–M33 ${sep}°`);
  for (const c of CLUSTERS) assert.ok(c.m > 40 * MLY && c.m < 800 * MLY && c.source.length > 8, c.id);
  for (const g of LOCAL_GROUP.galaxies) assert.ok(g.source.length > 8 && g.radius > 0);
});

test('cosmos: 기울어진 은하의 틀은 직교하고, 시선과 법선의 각이 기울기와 같다', () => {
  const dir = equatorialToLocal(0.712, 41.27), north = equatorialToLocal(0, 90), f = tiltedFrame(dir, north, 0.024, 0.0007, 77, 38);
  const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
  assert.ok(Math.abs(dot(f.ea, f.eb)) < 1e-9 && Math.abs(dot(f.ea, f.en)) < 1e-9 && Math.abs(dot(f.eb, f.en)) < 1e-9);
  assert.ok(Math.abs(Math.hypot(...f.ea) - 1) < 1e-9 && Math.abs(Math.hypot(...f.en) - 1) < 1e-9);
  assert.ok(Math.abs((Math.acos(Math.abs(dot(f.en, dir))) * 180) / Math.PI - 77) < 1e-6);
  assert.ok(Math.abs(dot(f.ea, dir)) < 1e-9, '장축은 하늘 면에 있다');
  const cloud = createCloud();
  buildGalaxy(cloud, f, { seed: 'test', count: 200 });
  assert.equal(cloud.count, 201);
  for (let i = 0; i < cloud.count; i++) assert.ok(Math.hypot(cloud.pos[i * 3] - f.origin[0], cloud.pos[i * 3 + 1] - f.origin[1], cloud.pos[i * 3 + 2] - f.origin[2]) < f.scale * 2.2);
});

test('cosmos: 은하들의 판은 초은하면을 따라 납작하다', () => {
  const cloud = createCloud(), pole = [0, 1, 0];
  buildSheet(cloud, { seed: 'sheet', pole, toward: [0.5, 0, 0], radius: 0.7, count: 800, pull: 0 });
  let flat = 0, wide = 0;
  for (let i = 0; i < cloud.count; i++) { flat += Math.abs(cloud.pos[i * 3 + 1]); wide += Math.hypot(cloud.pos[i * 3], cloud.pos[i * 3 + 2]); }
  assert.ok(flat / wide < 0.25, `두께/너비 ${flat / wide}`);
});

test('cosmos: 문자열이 en · ko 에 같은 키와 같은 {칸}으로 있고, 라벨마다 설명이 있다', () => {
  const en = json('src/i18n/en/cosmos.json'), ko = json('src/i18n/ko/cosmos.json');
  assert.deepEqual(Object.keys(ko).sort(), Object.keys(en).sort());
  const slots = (text) => (text.match(/\{\w+\}/g) ?? []).sort().join(' ');
  for (const key of Object.keys(en)) { assert.ok(key.startsWith('cosmos.')); assert.equal(slots(ko[key]), slots(en[key]), key); }
  const source = readFileSync(join(root, 'src/scene/cosmos.js'), 'utf8');
  const keys = [...source.matchAll(/[kK]ey: '(cosmos\.[\w.]+)'/g)].map((m) => m[1]);
  for (const key of keys) assert.ok(key in en, `en 에 없는 키: ${key}`);
  const labelCount = (source.match(/\{ key: 'cosmos\.\w+', /g) ?? []).length, factCount = (source.match(/fact: \{ key: 'cosmos\.fact\./g) ?? []).length;
  assert.ok(labelCount >= 12 && factCount === labelCount, `라벨 ${labelCount}, 설명 ${factCount}`);
  for (const key of Object.keys(en)) assert.ok(keys.includes(key), `쓰지 않는 키: ${key}`);
});
