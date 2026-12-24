// 동네 레이어: 저녁의 주택가. 이웃집의 창과 가로등이 켜져 있고, 줄은 마당 문을 나서 공원을 가로지른 뒤 길 한가운데를 따라 달린다.
// 단위: 1 = 100 m (지오메트리는 미터로 만들고 안쪽 그룹을 0.01 배 한다). 원점 = 내 컴퓨터, 줄은 +X.
// 본보기 동네다 (실제 지도나 주소가 아니다). 배치는 street.plan.js 의 순수 함수가 정하고, 우리 집과 마당은 home 레이어와 같은 모양이다.
// 가까운 곳은 집·나무·가로등을 하나하나 그리고, 먼 곳은 불빛만 남는다. 바깥으로 갈수록 드문드문해지다 어둠 속으로 끝난다.
import { Group } from 'three';
import { FACTS } from '../data/facts.js';
import { HUMAN } from '../data/world.js';
import { PointSet, faceMaterial, lineMat, lineReaches, pointMat } from './desk.build.js';
import { createDotTexture, createGlowTexture } from './desk.glyphs.js';
import { addHome } from './home.house.js';
import { F, PAL, addBlockRoads, addHouse, addLamp, addPark, addTree, createContext, createSets } from './street.build.js';
import { GRID, LOT, PARK, neighbourhood } from './street.plan.js';

const RANGE = [1.5, 1.7, 2.8, 3.2], UNIT = 0.01;     // 나타나는 구간은 home 이 사라지는 구간과 같다 (둘의 투명도를 더하면 1)
const QUADS = 340, SPILL = 230, LAMPS = 430, LEAFY = 150, TREES = 460, LOTS = 420;   // 이 거리(m) 안쪽만 그만큼 자세히 그린다
const FADE0 = 360, FADE1 = 860;                                            // 집과 길의 모양은 이 사이에서 어둠에 잠기고, 그 밖에는 불빛만 남는다
const WALK_SPEED = 4 / 3, WALK_SECONDS = 300;                              // 느긋한 걸음(초속 4/3 m ≈ 시속 4.8 km)으로 5분
const LEAF_PX = 2, LAMP_PX = 7, NEAR_PX = 3.1, FAR_PX = 2.7;                // 점의 크기 (CSS 픽셀, 가로 화면 기준)
const KERB_Z = 6;
const POSES = [{ log: 2.3, yaw: -0.52, pitch: 0.68, dist: 3.3, target: [0.16, 0, 0.02] }];

export function createLayer(app) {
  const object = new Group(), inner = new Group();
  inner.scale.setScalar(UNIT); object.add(inner);
  const S = createSets(), plan = neighbourhood();
  const windowsNear = new PointSet(S.xf), windowsFar = new PointSet(S.xf);
  const lamps = plan.lamps.filter((l) => l.dist < LAMPS).concat(plan.park.lamps);
  const dim = (x, z) => { const t = Math.min(1, Math.max(0, (Math.hypot(x, z) - FADE0) / (FADE1 - FADE0))); return 1 - t * t * (3 - 2 * t); };
  const ctx = createContext(S, { lamps, dim, lightsDim: false });
  for (const b of plan.blocks) addBlockRoads(ctx, b, { detail: b.dist < 560 });
  for (const h of plan.houses) addHouse(ctx, h, { quads: h.dist < QUADS, points: h.dist < QUADS ? windowsNear : windowsFar, spill: h.dist < SPILL, lot: h.dist < LOTS });
  for (const l of plan.lamps) addLamp(ctx, l, l.dist < LAMPS ? 'full' : 'point');
  // 나무의 잎 수는 거리에 따라 고르게 줄인다 (자세함의 경계가 눈에 띄지 않게)
  for (const t of plan.trees) if (t.dist < FADE1) addTree(ctx, t, Math.max(t.dist < TREES ? 5 : 1, Math.round(60 / (1 + (t.dist / 95) ** 2))), { branches: t.dist < LEAFY, blobs: t.dist < LEAFY ? true : t.dist < TREES ? 'canopy' : false });
  addPark(ctx, plan.park, { leaves: 60, blobs: true });
  addHome(ctx, { interior: false, leaves: 0.3 });
  // 먼 곳의 불빛: 창은 호박색, 가로등은 조금 더 희다
  for (const p of plan.farLights) {
    const c = p.lamp ? PAL.warmHot : PAL.warm, k = p.lamp ? 0.3 : 0.36 + p.tone * 0.3;
    windowsFar.pt(p.x, F + (p.lamp ? 5.9 : 1.6), p.z, (x, y, z, nx, ny, nz, out) => { out[0] = c[0] * k; out[1] = c[1] * k; out[2] = c[2] * k; out[3] = 1; });
  }

  const add = (o) => { inner.add(o); return o; };
  const solid = faceMaterial(app, { depth: true }), glowMap = createGlowTexture(), dot = createDotTexture();
  add(S.ground.mesh(faceMaterial(app), -95));
  add(S.solid.mesh(solid, -90));
  add(S.shell.mesh(faceMaterial(app), -80));
  add(S.lines.object(lineMat(app), -60));
  add(S.glow.mesh(faceMaterial(app, { additive: true }), -50));
  const leafMat = pointMat(app, LEAF_PX, { additive: false, map: dot }), lampMat = pointMat(app, LAMP_PX, { map: glowMap });
  const nearMat = pointMat(app, NEAR_PX, { map: dot }), farMat = pointMat(app, FAR_PX, { map: dot });
  add(S.leaves.object(leafMat, -40));
  add(S.lights.object(lampMat, -30));
  add(windowsNear.object(nearMat, -28));
  add(windowsFar.object(farMat, -26));

  const perToken = FACTS.metresPerToken.value, walkM = WALK_SPEED * WALK_SECONDS;
  const fact = (key, vars) => ({ key, vars, source: '' });
  const at = (x, y, z) => [x * UNIT, y * UNIT, z * UNIT];
  const street = { id: 'street:street', pos: at(-30, F, HUMAN.street.z), text: '', kind: 'place', priority: 40, anchor: 'bottom', fact: fact('street.streetFact', { distance: '', tokens: '' }) };
  const park = { id: 'street:park', pos: at((PARK.x0 + PARK.x1) / 2 - 6, F + 6, -17), text: '', kind: 'place', priority: 60, anchor: 'top', fact: fact('street.parkFact', { distance: '', tokens: '' }) };
  // 큰길의 표시는 줄 옆 길가에 둔다 (글자가 줄을 덮지 않게)
  const road = { id: 'street:road', pos: at(GRID.seamX, F, KERB_Z), text: '', kind: 'place', priority: 50, anchor: 'bottom', fact: fact('street.roadFact', { distance: '', tokens: '' }) };
  const walk = { id: 'street:walk', pos: at(walkM, 0, 0), text: '', kind: 'place', priority: 55, anchor: 'bottom', fact: fact('street.walkFact', { duration: '', distance: '', tokens: '' }) };
  const labels = [park, walk, road, street];
  const measure = (label, m) => { label.fact.vars.distance = app.fmt.distance(m); label.fact.vars.tokens = app.fmt.full(Math.round(m / perToken)); };
  const refresh = () => {
    const { t, fmt } = app;
    street.text = t('street.street'); measure(street, LOT.w); street.fact.source = t('street.sourceTypical');
    park.text = t('street.park'); measure(park, PARK.x1 - PARK.x0); park.fact.source = t('street.sourceTypical');
    road.text = t('street.road'); measure(road, GRID.seamX); road.fact.source = t('street.sourceTypical');
    walk.text = t('street.walk', { duration: fmt.duration(WALK_SECONDS, false) }); measure(walk, walkM); walk.fact.vars.duration = fmt.duration(WALK_SECONDS); walk.fact.source = t('street.sourceWalk');
  };
  refresh();
  const off = app.bus.on('lang', refresh);

  return {
    id: 'street', unitLog: 2, range: RANGE, object, poses: POSES,
    update(frame) {
      solid.depthWrite = frame.opacity > 0.5;   // 스러지는 동안에는 깊이를 쓰지 않는다
      // 가까운 집의 창은 사각형으로 보이다가, 멀어져 한 점보다 작아지면 점이 대신한다
      const t = Math.min(1, Math.max(0, (frame.view.log - 2.1) / 0.45));
      nearMat.userData.fadeBase = t * t * (3 - 2 * t);
      // 세로 화면에서는 카메라가 물러나 같은 동네가 작게 보인다: 점도 따라 줄여야 불빛이 한 덩어리로 뭉치지 않는다
      const k = Math.min(1, Math.max(0.5, frame.size.w / frame.size.h / 1.07));
      leafMat.size = LEAF_PX * k; lampMat.size = LAMP_PX * k; nearMat.size = NEAR_PX * k; farMat.size = FAR_PX * k;
    },
    labels(frame) {
      // 스토리에서는 공원과 걸어서 5분만 가리킨다. 멀어지면 집 둘레의 이름들이 한 점에 몰리므로 먼저 거둔다
      const explore = frame.mode === 'explore' ? 1 : 0, close = Math.min(1, Math.max(0, (2.72 - frame.view.log) / 0.2));
      street.opacity = explore * close; park.opacity = close;
      // 줄이 지나는 두 곳은 내 줄이 거기까지 닿았을 때만 보여 준다
      road.opacity = explore * close * lineReaches(app, GRID.seamX);
      walk.opacity = Math.min(1, Math.max(0, (3.08 - frame.view.log) / 0.14)) * lineReaches(app, walkM);
      return labels;
    },
    dispose() { off(); },
  };
}
