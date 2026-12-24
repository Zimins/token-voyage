// 은하 레이어의 순수 계산 시험: 모형의 결정성 · 범위 · 점 예산 · 태양과 국부 팔 · 지표의 자리 · 문자열.
import { test, before } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { GALAXY, LIGHT_YEAR, galacticToLocal } from '../src/data/world.js';
import { createCloud, packCloud } from '../src/scene/galaxy.cloud.js';
import { ARMS, LANDMARKS, LOCAL_ARM, R0_KPC, KPC } from '../src/scene/galaxy.data.js';
import { DISC_RADIUS, NEIGHBOURHOOD, armRadius, armTheta, buildMilkyWay, buildNeighbourhood, galaxyFrame, localArmRadius, toLayer } from '../src/scene/galaxy.model.js';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const json = (path) => JSON.parse(readFileSync(join(root, path), 'utf8'));
const U = 1e20;
let stars, dust, near, frame;
before(() => {
  frame = galaxyFrame(U);
  stars = createCloud(); dust = createCloud(); near = createCloud();
  buildMilkyWay(stars, frame, { dust });
  buildNeighbourhood(near, frame);
});

test('galaxy: 같은 씨앗이면 같은 점이 나온다', () => {
  const again = createCloud(), againDust = createCloud();
  buildMilkyWay(again, frame, { dust: againDust });
  assert.equal(again.count, stars.count);
  assert.deepEqual(Array.from(again.pos.subarray(0, 300)), Array.from(stars.pos.subarray(0, 300)));
  assert.deepEqual(Array.from(packCloud(again, 'x').pos.subarray(0, 60)), Array.from(packCloud(stars, 'x').pos.subarray(0, 60)));
  const other = createCloud();
  buildMilkyWay(other, frame, { seed: 'another' });
  assert.notDeepEqual(Array.from(other.pos.subarray(0, 30)), Array.from(stars.pos.subarray(0, 30)));
});

test('galaxy: 점 수가 예산 안이고, 좋은 은하의 범위에 든다', () => {
  const total = stars.count + dust.count + near.count;
  assert.ok(stars.count >= 40000 && stars.count <= 60000, `은하 점 ${stars.count}`);
  assert.ok(total <= 80000, `전체 ${total}`);
  assert.equal(near.count, NEIGHBOURHOOD.reduce((s, l) => s + l.count, 0));
});

test('galaxy: 모든 값이 유한하고, 원반 밖으로 멀리 나가지 않는다', () => {
  const c = frame.origin, limit = (GALAXY.discRadius / U) * 1.5;
  let outside = 0;
  for (let i = 0; i < stars.count; i++) {
    const x = stars.pos[i * 3], y = stars.pos[i * 3 + 1], z = stars.pos[i * 3 + 2];
    assert.ok(Number.isFinite(x + y + z + stars.data[i * 4] + stars.color[i * 4 + 3]));
    assert.ok(stars.data[i * 4] > 0 && stars.color[i * 4 + 3] > 0 && stars.color[i * 4 + 3] <= 1);
    if (Math.hypot(x - c[0], y - c[1], z - c[2]) > limit) outside++;
  }
  assert.ok(outside < stars.count * 0.01, `원반 밖 ${outside}`); // 헤일로의 구상 성단만 밖에 있다
});

test('galaxy: 태양은 원점, 은하 중심은 실제 방향으로 R0 만큼 떨어져 있다', () => {
  const sun = toLayer(frame, 1, 0, 0);
  assert.ok(Math.hypot(...sun) < 1e-9);
  const centre = toLayer(frame, 0, 0, 0), d = Math.hypot(...centre);
  assert.ok(Math.abs(d * U - GALAXY.centreDistance) < 1e-6 * GALAXY.centreDistance);
  for (let k = 0; k < 3; k++) assert.ok(Math.abs(centre[k] / d - GALAXY.centreDir[k]) < 1e-9);
  // 은하 북극 쪽 점은 북극 방향으로 움직인다
  const up = toLayer(frame, 1, 0, 0.1);
  const dotNorth = up[0] * GALAXY.northDir[0] + up[1] * GALAXY.northDir[1] + up[2] * GALAXY.northDir[2];
  assert.ok(dotNorth > 0);
  // 은경 90° 방향(회전 방향)은 θ 가 줄어드는 쪽
  const ahead = toLayer(frame, Math.cos(-0.1), Math.sin(-0.1), 0), l90 = galacticToLocal(90, 0);
  assert.ok(ahead[0] * l90[0] + ahead[1] * l90[1] + ahead[2] * l90[2] > 0);
});

test('galaxy: 태양은 국부 팔 안쪽 가장자리에, 궁수 팔과 페르세우스 팔 사이에 있다', () => {
  const sagittarius = ARMS.list.find((a) => a.id === 'sagittarius'), perseus = ARMS.list.find((a) => a.id === 'perseus');
  assert.ok(armRadius(sagittarius, 0) < 1 && armRadius(perseus, 0) > 1);
  const local = localArmRadius(0);
  assert.ok(local > 1 && (local - 1) * R0_KPC < LOCAL_ARM.widthKpc * 1.5, `국부 팔 중심선까지 ${(local - 1) * R0_KPC} kpc`);
  for (const arm of ARMS.list) assert.ok(Math.abs(armRadius(arm, armTheta(arm, 0.8)) - 0.8) < 1e-9);
  assert.ok(DISC_RADIUS > 1.5 && DISC_RADIUS < 2.5);
  assert.ok(Math.abs(R0_KPC * KPC - GALAXY.centreDistance) / GALAXY.centreDistance < 0.02, 'R0 와 world.js 의 거리가 다르다');
});

test('galaxy: 원점 둘레가 비지 않는다 (view.log 18.9 부터)', () => {
  // 18.9 에서 화면에 들어오는 반경(약 8e18 m) 안에, 그 배율에서 보이는 점이 충분히 있어야 한다
  const radius = 10 ** 18.9 / U;
  let visible = 0;
  for (let i = 0; i < near.count; i++) {
    if (near.data[i * 4 + 1] > 18.9 || near.data[i * 4 + 2] < 18.9) continue;
    if (Math.hypot(near.pos[i * 3], near.pos[i * 3 + 1], near.pos[i * 3 + 2]) < radius) visible++;
  }
  assert.ok(visible > 300, `원점 둘레의 점 ${visible}`);
});

test('galaxy: 지표는 적힌 거리와 방향에 있다', () => {
  for (const mark of LANDMARKS) {
    const p = galacticToLocal(mark.l, mark.b, [0, 0, 0], mark.m / U);
    assert.ok(Math.abs(Math.hypot(...p) * U - mark.m) < 1e-6 * mark.m);
    assert.ok(mark.m > 500 * LIGHT_YEAR && mark.m < 10000 * LIGHT_YEAR && mark.source.length > 8);
  }
});

test('galaxy: 문자열이 en · ko 에 같은 키와 같은 {칸}으로 있다', () => {
  const en = json('src/i18n/en/galaxy.json'), ko = json('src/i18n/ko/galaxy.json');
  assert.deepEqual(Object.keys(ko).sort(), Object.keys(en).sort());
  const slots = (text) => (text.match(/\{\w+\}/g) ?? []).sort().join(' ');
  for (const key of Object.keys(en)) { assert.ok(key.startsWith('galaxy.')); assert.equal(slots(ko[key]), slots(en[key]), key); }
  const source = readFileSync(join(root, 'src/scene/galaxy.js'), 'utf8');
  for (const [, key] of source.matchAll(/key: '(galaxy\.[\w.]+)'/g)) assert.ok(key in en, `en 에 없는 키: ${key}`);
  for (const mark of LANDMARKS) { assert.ok(`galaxy.landmark.${mark.id}` in en); assert.ok(`galaxy.fact.${mark.id}` in en); }
  // 라벨마다 설명(fact)이 있다
  const labelCount = (source.match(/\{ id: 'galaxy:/g) ?? []).length, factCount = (source.match(/fact: \{ key: 'galaxy\.fact\./g) ?? []).length;
  assert.ok(labelCount >= 6 && factCount === labelCount, `라벨 ${labelCount}, 설명 ${factCount}`);
});
