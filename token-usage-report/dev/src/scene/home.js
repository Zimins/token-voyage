// 집 레이어: 책상을 둘러싼 방, 속이 비치는 집, 현관, 마당. 저녁의 집이다: 창마다 불이 켜져 있고 마당에 등이 서 있다.
// 단위: 1 = 10 m (지오메트리는 미터로 만들고 안쪽 그룹을 0.1 배 한다). 원점 = 내 컴퓨터, 줄은 +X 로 나간다.
// 본보기 집이다 (실제 사용자의 집이나 주소가 아니다). 책상은 desk 레이어와 같은 모양의 간추린 것이고, 마당 밖은 street 레이어와 같은 배치다.
import { Group } from 'three';
import { FACTS } from '../data/facts.js';
import { HUMAN } from '../data/world.js';
import { faceMaterial, lineMat, lineReaches, pointMat } from './desk.build.js';
import { createDotTexture, createGlowTexture } from './desk.glyphs.js';
import { createDeskObjects } from './desk.meshes.js';
import { GATE, HOUSE, addHome } from './home.house.js';
import { addBlockRoads, addHouse, addLamp, addPark, addTree, createContext, createSets } from './street.build.js';
import { neighbourhood } from './street.plan.js';

const RANGE = [0.5, 1.0, 1.5, 1.7], UNIT = 0.1;     // 나타나는 구간 = desk 가 사라지는 구간, 사라지는 구간 = street 가 나타나는 구간 (투명도의 합이 1)
const NEAR = 36, FAR = 88;                     // 마당 밖은 NEAR 부터 어둠에 잠기기 시작해 FAR 에서 끝난다
const LEAF_PX = 2.4, LAMP_PX = 9;   // 점의 크기 (CSS 픽셀, 가로 화면 기준)
const WALL_Z = 1.4;
const POSES = [{ log: 1.12, yaw: -0.62, pitch: 0.56, dist: 3.1, target: [0.2, -0.02, 0.02] }];

export function createLayer(app) {
  const object = new Group(), inner = new Group();
  inner.scale.setScalar(UNIT); object.add(inner);
  const S = createSets(), plan = neighbourhood();
  const dim = (x, z) => { const t = Math.min(1, Math.max(0, (Math.hypot(x, z) - NEAR) / (FAR - NEAR))); return 1 - t * t * (3 - 2 * t); };
  const lamps = plan.lamps.filter((l) => l.dist < FAR).concat(plan.park.lamps);
  // 마당 밖: 길, 가로등, 이웃집, 공원 (street 레이어와 같은 것들이 멀어질수록 어둠에 잠긴다)
  const around = createContext(S, { dim, lamps });
  for (const b of plan.blocks) if (b.dist < FAR + 120) addBlockRoads(around, b);
  for (const h of plan.houses) if (h.dist < FAR) addHouse(around, h, { lot: true });
  for (const l of plan.lamps) if (l.dist < FAR) addLamp(around, l);
  for (const t of plan.trees) if (t.dist < FAR) addTree(around, t, 150, { blobs: true });
  addPark(around, plan.park, { leaves: 190, blobs: true });
  // 우리 집과 마당
  addHome(createContext(S, { lamps }), { interior: true, leaves: 1 });

  const add = (o) => { inner.add(o); return o; };
  const solid = faceMaterial(app, { depth: true });
  add(S.ground.mesh(faceMaterial(app), -95));
  add(S.solid.mesh(solid, -90));
  add(S.shell.mesh(faceMaterial(app), -80));
  const desk = createDeskObjects(app, { lite: true });   // renderOrder -70 … -5
  add(desk.group);
  add(S.lines.object(lineMat(app), -4));
  add(S.glow.mesh(faceMaterial(app, { additive: true }), -3));
  const leafMat = pointMat(app, LEAF_PX, { additive: false, map: createDotTexture() }), lampMat = pointMat(app, LAMP_PX, { map: createGlowTexture() });
  add(S.leaves.object(leafMat, -2));
  add(S.lights.object(lampMat, -1));

  const perToken = FACTS.metresPerToken.value, pagesOf = (m) => ((m / perToken) * FACTS.wordsPerToken.value) / FACTS.wordsPerPage.value;
  const fact = (key, vars) => ({ key, vars, source: '' });
  const home = { id: 'home:home', pos: [HOUSE.ridgeX * UNIT, (HOUSE.ridgeY + 0.3) * UNIT, HOUSE.z1 * UNIT], text: '', kind: 'place', priority: 70, anchor: 'top', fact: fact('home.homeFact', { width: '' }) };
  // 줄이 지나는 두 곳의 표시는 줄 바로 아래 땅에, 앞쪽으로 조금 비켜 둔다 (글자가 줄을 덮지 않게): 벽의 발치와 문기둥의 발치
  const wall = { id: 'home:wall', pos: [HOUSE.x1 * UNIT, HUMAN.floorY * UNIT, WALL_Z * UNIT], text: '', kind: 'place', priority: 50, anchor: 'bottom', fact: fact('home.wallFact', { distance: '', tokens: '', pages: '' }) };
  const gate = { id: 'home:gate', pos: [GATE.x * UNIT, HUMAN.floorY * UNIT, GATE.half * UNIT], text: '', kind: 'place', priority: 60, anchor: 'bottom', fact: fact('home.gateFact', { distance: '', tokens: '', pages: '' }) };
  const labels = [home, wall, gate];
  const along = (label, m) => { const v = label.fact.vars; v.distance = app.fmt.distance(m); v.tokens = app.fmt.full(Math.round(m / perToken)); v.pages = app.fmt.approx(pagesOf(m), 2); label.fact.source = app.t('home.sourcePages'); };
  const refresh = () => {
    home.text = app.t('home.home'); home.fact.vars.width = app.fmt.distance(HUMAN.house.w); home.fact.source = app.t('home.sourceTypical');
    wall.text = app.t('home.wall'); along(wall, HOUSE.x1);
    gate.text = app.t('home.gate'); along(gate, GATE.x);
  };
  refresh();
  const off = app.bus.on('lang', refresh);

  return {
    id: 'home', unitLog: 1, range: RANGE, object, poses: POSES,
    update(frame) {
      // 스러지는 동안에는 깊이를 쓰지 않는다: 거의 투명한 물체가 이웃 레이어를 가리지 않게
      solid.depthWrite = desk.solidFace.depthWrite = desk.solidLine.depthWrite = frame.opacity > 0.5;
      desk.lampHalo.quaternion.copy(frame.camera.quaternion); desk.originHalo.quaternion.copy(frame.camera.quaternion);
      // 세로 화면에서는 카메라가 물러나 같은 마당이 작게 보인다: 점도 따라 줄인다
      const k = Math.min(1, Math.max(0.5, frame.size.w / frame.size.h / 1.07));
      leafMat.size = LEAF_PX * k; lampMat.size = LAMP_PX * k;
    },
    labels(frame) {
      // 스토리에서는 집 하나만 가리킨다. 줄이 지나는 두 곳은 탐색에서, 내 줄이 거기까지 닿았을 때만 보여 준다
      const explore = frame.mode === 'explore' ? 1 : 0;
      wall.opacity = explore * lineReaches(app, HOUSE.x1); gate.opacity = explore * lineReaches(app, GATE.x);
      return labels;
    },
    dispose() { off(); },
  };
}
