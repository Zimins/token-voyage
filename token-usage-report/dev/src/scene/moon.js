// 달 레이어: 지구와 달 사이. 단위: 1 = 100 000 km. 크기와 거리는 모두 실제 비율이다 (data/world.js 의 EARTH · MOON).
//   지구본    지구 레이어와 같은 그림 (scene/earth.globe.js): 두 레이어가 교차 페이드하는 동안 그대로 이어진다. 그 둘레의 작은 고리는 정지 궤도.
//   달       궤도(달 쪽이 밝고 지나온 쪽으로 흐려지는 자취)와 달. 이 배율에서 달은 몇 픽셀뿐이라 표식 고리와 라벨로 찾을 수 있게 한다.
//            지구와 달 사이에는 지구 크기의 고리를 나란히 놓았다: 지구가 서른 개쯤 들어가는 거리다.
//   L2      태양–지구 L2 (지구에서 태양 반대쪽으로 150만 km): 토큰 줄이 바로 이 점을 지난다. 작은 고리로 표시한다.
//            제임스 웹 우주망원경은 그 점이 아니라 그 둘레의 큰 고리 위에 있다: 망원경의 점과 라벨은 고리 위에 둔다.
// 라벨의 기준점 표시(호박색 점)가 몇 픽셀뿐인 달과 지구를 덮지 않도록, 달의 라벨은 표식 고리 위에 · 지구의 라벨은 지구 아래에 단다.
import { BufferAttribute, BufferGeometry, Color, Group, LineSegments, Mesh, SphereGeometry } from 'three';
import { THEME, hexToRgb } from '../util/color.js';
import { smoothstep } from '../util/ease.js';
import { EARTH, MOON } from '../data/world.js';
import { LADDER } from '../data/ladder.js';
import { geoToLocal, lineMaterial, shadedMaterial } from './kit.js';
import { createGlobe, createMarkers } from './earth.globe.js';

const UNIT = 1e8;
const RE = EARTH.radius / UNIT, RM = MOON.radius / UNIT, ORBIT = MOON.distance / UNIT, GEO = EARTH.geostationaryAltitude / UNIT;
const L2_STAGE = LADDER.find((s) => s.id === 'l2');   // 사다리의 L2 단계와 같은 숫자를 쓴다
const L2 = L2_STAGE.m / UNIT;
const ORBIT_SEGMENTS = 256, GEO_SEGMENTS = 96, LOOP_SEGMENTS = 96;
const CHAIN = Math.floor(MOON.distance / (EARTH.radius * 2)) - 1;   // 지구와 달 사이에 나란히 놓는 지구 크기 고리의 수 (29)
const FIXED = 5;   // 그 앞의 표식 수
const MOON_RING = 26, RING_INSET = 2.5;   // 달의 표식 고리의 크기(CSS 픽셀)와, 고리 선이 점의 가장자리에서 들어온 거리(기기 픽셀: earth.globe.js 의 표식 셰이더)
const LABEL_ROOM = 62;   // 달의 중심 위로 라벨(두 줄)이 들어가는 데 필요한 높이 (CSS 픽셀): 고리 반지름 + 틈 + 글자
const WEBB_AT = 1.32;   // 웹 망원경을 고리 위 어디에 그릴지 (라디안: 0 = 남쪽, π/2 = 고리의 맨 위). 실제로는 반년에 한 바퀴 돈다: 자리는 그림일 뿐이다
const SILVER = '#c9cdd6';
const TAU = Math.PI * 2;

export function createLayer(app) {
  const object = new Group();
  // 지구 레이어의 지구본보다 조금 작게, 먼저 그린다: 겹쳐 보이는 구간(7.8 … 8.4)에서 깊이가 다투지 않는다
  const globe = createGlobe(app, { radius: RE, segments: 48, lights: 1500, shrink: 0.996, order: -34, twinkle: false });
  object.add(globe.group);
  const mx = Math.cos(MOON.angle) * ORBIT, mz = Math.sin(MOON.angle) * ORBIT;

  // ── 선: 달의 궤도, 정지 궤도, 웹 망원경이 L2 둘레를 도는 고리 (그리기 호출 하나)
  const SEGMENTS = ORBIT_SEGMENTS + GEO_SEGMENTS + LOOP_SEGMENTS;
  const linePos = new Float32Array(SEGMENTS * 6), lineCol = new Float32Array(SEGMENTS * 8);
  const lineGeo = new BufferGeometry();
  const linePosAttr = new BufferAttribute(linePos, 3);   // BufferAttribute 는 배열을 베끼지 않는다: 배열을 고치고 needsUpdate
  lineGeo.setAttribute('position', linePosAttr);
  lineGeo.setAttribute('color', new BufferAttribute(lineCol, 4));
  const lineMat = lineMaterial(app, '#ffffff', 1);
  lineMat.vertexColors = true;
  const lines = new LineSegments(lineGeo, lineMat);
  lines.frustumCulled = false; lines.renderOrder = 10;
  {
    const silver = new Color(SILVER), amber = new Color(THEME.amber);
    const vertex = (i, x, y, z, c, alpha) => { linePos[i * 3] = x; linePos[i * 3 + 1] = y; linePos[i * 3 + 2] = z; lineCol[i * 4] = c.r; lineCol[i * 4 + 1] = c.g; lineCol[i * 4 + 2] = c.b; lineCol[i * 4 + 3] = alpha; };
    // 달의 궤도: 중심은 지구 중심. 달이 지나온 쪽(방위가 커지는 쪽)으로 갈수록 흐리다
    const trail = (behind) => 0.2 + 0.7 * Math.exp(-behind / 0.9);
    for (let i = 0; i < ORBIT_SEGMENTS; i++) {
      const a = (i / ORBIT_SEGMENTS) * TAU, b = ((i + 1) / ORBIT_SEGMENTS) * TAU;
      vertex(i * 2, Math.cos(MOON.angle + a) * ORBIT, -RE, Math.sin(MOON.angle + a) * ORBIT, silver, trail(a));
      vertex(i * 2 + 1, Math.cos(MOON.angle + b) * ORBIT, -RE, Math.sin(MOON.angle + b) * ORBIT, silver, trail(b));
    }
    // 웹 망원경의 고리: 줄과 직각인 평면 위, 달의 궤도만 한 크기 (실제 궤도는 닫힌 원이 아니다: 크기만 맞춘 그림)
    for (let i = 0; i < LOOP_SEGMENTS; i++) {
      const o = (ORBIT_SEGMENTS + GEO_SEGMENTS + i) * 2, a = (i / LOOP_SEGMENTS) * TAU, b = ((i + 1) / LOOP_SEGMENTS) * TAU;
      vertex(o, L2, Math.sin(a) * ORBIT, Math.cos(a) * ORBIT, amber, 0.34);
      vertex(o + 1, L2, Math.sin(b) * ORBIT, Math.cos(b) * ORBIT, amber, 0.34);
    }
    for (let i = ORBIT_SEGMENTS * 2; i < (ORBIT_SEGMENTS + GEO_SEGMENTS) * 2; i++) { lineCol[i * 4] = amber.r; lineCol[i * 4 + 1] = amber.g; lineCol[i * 4 + 2] = amber.b; lineCol[i * 4 + 3] = 0.3; }
  }

  // ── 달: 고정된 빛으로 음영을 넣은 작은 구
  const moon = new Mesh(new SphereGeometry(RM, 24, 16), shadedMaterial(app, SILVER, 1, { ambient: 0.1 }));
  moon.position.set(mx, -RE, mz);

  // ── 표식: 달의 점(0)과 고리(1), 지구의 점(2), L2 의 고리(3), 웹 망원경의 점(4), 그리고 지구 크기의 고리들
  const markers = createMarkers(app, FIXED + CHAIN);
  const cSilver = hexToRgb(SILVER), cBlue = hexToRgb('#7fb6ff'), cAmber = hexToRgb(THEME.amber);
  const wy = Math.sin(WEBB_AT) * ORBIT, wz = Math.cos(WEBB_AT) * ORBIT;
  markers.set(0, mx, -RE, mz, 4, 0, cSilver, 0);
  markers.set(1, mx, -RE, mz, MOON_RING, 1, cSilver, 0.8);
  markers.set(2, 0, -RE, 0, 4, 0, cBlue, 0);
  markers.set(3, L2, 0, 0, 14, 1, cSilver, 0.7);
  markers.set(4, L2, wy, wz, 6, 0, cAmber, 0.95);
  for (let k = 1; k <= CHAIN; k++) markers.set(FIXED + k - 1, Math.cos(MOON.angle) * k * RE * 2, -RE, Math.sin(MOON.angle) * k * RE * 2, 1, 1, cSilver, 0);
  object.add(lines, moon, markers.object);

  // ── 라벨
  const L = {
    // mark: 천체의 이름에는 기준점 표시가 필요 없다 (라벨 엔진이 이 칸을 읽게 되면 점이 사라진다. 그때까지는 점이 천체를 덮지 않는 자리에 단다)
    moon: { id: 'moon:moon', names: 'moon', pos: [mx, -RE, mz], text: '', sub: '', kind: 'place', priority: 70, anchor: 'top', opacity: 1, fact: null, mark: false },
    earth: { id: 'moon:earth', names: 'earth', pos: [0, -RE, 0], text: '', sub: '', kind: 'place', priority: 54, anchor: 'bottom', opacity: 0, fact: null, mark: false },
    webb: { id: 'moon:webb', names: 'webb', pos: [L2, wy, wz], text: '', sub: '', kind: 'place', priority: 48, anchor: 'top', opacity: 1, fact: null },
  };
  const labels = [L.moon, L.earth, L.webb];

  // 정지 궤도는 적도 위에 있으므로 집의 위치에 따라 기운다. 언어가 바뀌어 집이 바뀌면 다시 놓는다.
  const p = [0, 0, 0], q = [0, 0, 0];
  let placedLat = NaN, placedLon = NaN;
  function place() {
    const home = app.home;
    placedLat = home.lat; placedLon = home.lon;
    globe.orient(home);
    for (let i = 0; i < GEO_SEGMENTS; i++) {
      geoToLocal(0, (i / GEO_SEGMENTS) * 360 - 180, home, RE, p, GEO); geoToLocal(0, ((i + 1) / GEO_SEGMENTS) * 360 - 180, home, RE, q, GEO);
      linePos.set(p, (ORBIT_SEGMENTS + i) * 6); linePos.set(q, (ORBIT_SEGMENTS + i) * 6 + 3);
    }
    linePosAttr.needsUpdate = true;
  }
  function refresh() {
    const { t, fmt } = app;
    if (app.home.lat !== placedLat || app.home.lon !== placedLon) place();
    const distance = fmt.distance(MOON.distance, { digits: 4 }), diameter = fmt.distance(EARTH.radius * 2, { digits: 4 }), l2 = fmt.distance(L2_STAGE.m);
    L.moon.text = t('moon.moon'); L.moon.sub = t('moon.moon.sub', { distance });
    L.moon.fact = { key: 'moon.moon.fact', vars: { distance, diameter: fmt.distance(MOON.radius * 2, { digits: 4 }), earths: fmt.full(Math.round(MOON.distance / (EARTH.radius * 2))) }, source: 'NASA Moon fact sheet: semi-major axis 384,400 km (centre to centre), volumetric mean radius 1,737.4 km' };
    L.earth.text = t('moon.earth'); L.earth.sub = t('moon.earth.sub', { diameter });
    L.earth.fact = { key: 'moon.earth.fact', vars: { diameter, altitude: fmt.distance(EARTH.geostationaryAltitude, { digits: 5 }) }, source: 'NASA Earth fact sheet: volumetric mean radius 6,371 km. ESA, Types of orbits: geostationary orbit, 35,786 km above the equator' };
    L.webb.text = t('moon.webb'); L.webb.sub = t('moon.webb.sub', { distance: l2 });
    L.webb.fact = { key: 'moon.webb.fact', vars: { distance: l2 }, source: 'NASA, Webb orbit: Sun–Earth L2 is about 1.5 million km from Earth; Webb circles it in an orbit about the size of the Moon\'s' };
  }
  place();
  refresh();
  const off = app.bus.on('lang', refresh);

  return {
    id: 'moon', unitLog: 8, range: [7.8, 8.2, 9.1, 9.5], object,
    update(frame) {
      const scale = object.scale.x;
      globe.update(frame);
      // 달과 지구가 한 픽셀보다 작아지면 점으로 받친다. 달이 제 모양으로 보일 만큼 크면 표식 고리를 거둔다.
      // 화면에서의 반지름(픽셀) = 실제 반지름 / (거리 × 픽셀 하나의 각): 카메라가 어디를 보든 맞는다.
      const cam = frame.camera.position, angle = (2 * Math.tan((frame.camera.fov * Math.PI) / 360)) / frame.size.h;
      const dx = mx * scale - cam.x, dy = -RE * scale - cam.y, dz = mz * scale - cam.z;
      const moonFar = Math.sqrt(dx * dx + dy * dy + dz * dz);   // Math.hypot 은 부를 때마다 실수 상자를 만든다
      const moonPx = (RM * scale) / (angle * moonFar);
      markers.color[3] = 0.9 * (1 - smoothstep(1.5, 3, moonPx));
      markers.color[7] = 0.8 * (1 - smoothstep(7, 12, moonPx));
      // 달의 라벨: 표식 고리의 맨 위(달이 그보다 커지면 달의 가장자리 바로 위)에 단다. 위에 자리가 없으면(달이 화면 위쪽 끝에 있을 때) 맨 아래에 단다:
      // 그러지 않으면 라벨 엔진이 고리 위쪽 끝에서 아래로 글자를 내려 고리와 겹친다.
      // e[4..6] = 카메라의 위쪽 방향, e[8..10] = 카메라의 뒤쪽 방향: 화면에서의 픽셀 크기는 시선 방향으로 잰 깊이에 비례한다
      const e = frame.camera.matrixWorld.elements, depth = -(dx * e[8] + dy * e[9] + dz * e[10]);
      const moonY = frame.size.h / 2 - (dx * e[4] + dy * e[5] + dz * e[6]) / (depth * angle);   // 달의 화면 y (CSS 픽셀)
      const above = moonY - LABEL_ROOM > (app.engine.labels?.safe.top ?? 0);
      L.moon.anchor = above ? 'top' : 'bottom';
      const lift = ((above ? 1 : -1) * Math.max(MOON_RING / 2 - RING_INSET / frame.dpr, moonPx + 4) * angle * depth) / scale;
      L.moon.pos[0] = mx + e[4] * lift; L.moon.pos[1] = -RE + e[5] * lift; L.moon.pos[2] = mz + e[6] * lift;
      markers.color[11] = 0.9 * (1 - smoothstep(1.5, 3, globe.screenRadius));
      // 지구 크기의 고리: 고리마다 잰다 (카메라에서 먼 것은 작게 보인다). 너무 작거나 크면 거둔다.
      for (let k = 0; k < CHAIN; k++) {
        const i = FIXED + k, x = markers.position[i * 3] * scale - cam.x, y = markers.position[i * 3 + 1] * scale - cam.y, z = markers.position[i * 3 + 2] * scale - cam.z;
        const r = (RE * scale) / (angle * Math.sqrt(x * x + y * y + z * z));
        markers.mark[i * 2] = r * 2 + 5;   // 표식 고리는 점의 가장자리에서 2.5 픽셀 안쪽에 그려진다
        markers.color[i * 4 + 3] = (0.14 + 0.12 * smoothstep(3, 8, r)) * smoothstep(1.5, 3.5, r) * (1 - smoothstep(26, 44, r));   // 작을수록 서로 겹치므로 옅게
      }
      markers.touch(frame.dpr);
      globe.below(frame, L.earth.pos, 6);
      L.earth.opacity = smoothstep(8.15, 8.35, frame.view.log);   // 그 전에는 지구 레이어가 같은 이름을 달고 있다
    },
    labels: () => labels,
    dispose() { off(); },
  };
}
