// 지구 레이어: 토큰 줄이 행성을 떠나는 장면. 단위: 1 = 1000 km.
//   지구본      육지 점, 밤 쪽의 도시 불빛, 대기의 얇은 빛과 카르만 선 (scene/earth.globe.js). "우리 집"(app.home)이 구의 꼭대기 = 원점이다.
//   궤도        국제우주정거장의 궤도(기울기 51.6°, 집 위를 지난다)와 그 위를 도는 점, 적도 위 정지 궤도의 위성 띠. 모두 실제 높이다.
//   줄의 높이    줄은 곧고 땅은 둥글어서, 줄은 접선을 따라 땅에서 멀어진다. 줄이 카르만 선 높이에 닿는 곳의 눈금과, 줄 끝에서 땅으로 내린 점선.
// 토큰 줄과 내 고리는 도달 레이어(scene/reach.js)가 그린다. 여기서는 그 줄 둘레의 세상만 그린다.
// 집의 위치는 시간대로 어림한 대표 도시다(data/geo.js): 도시 이름이나 주소를 화면에 내걸지 않는다.
import { BufferAttribute, BufferGeometry, Color, DynamicDrawUsage, Group, LineSegments } from 'three';
import { THEME, hexToRgb } from '../util/color.js';
import { smoothstep } from '../util/ease.js';
import { rng } from '../util/rng.js';
import { EARTH } from '../data/world.js';
import { geoToLocal, lineMaterial } from './kit.js';
import { KARMAN, createGlobe, createMarkers } from './earth.globe.js';
import { lineAltitude, orbitOver, orbitPoint, tangentReach } from './earth.math.js';

const UNIT = 1e6;
const R = EARTH.radius / UNIT, GEO = EARTH.geostationaryAltitude / UNIT, ISS = EARTH.issAltitude / UNIT;
const ISS_INCLINATION = 51.6;   // 궤도 기울기(도). source: NASA, International Space Station facts and figures
const GM = 3.986004418e14;      // 지구의 중력 상수 (m³/s²). source: IERS Conventions (2010)
export const ISS_PERIOD = 2 * Math.PI * Math.sqrt((EARTH.radius + EARTH.issAltitude) ** 3 / GM);   // 한 바퀴에 걸리는 시간 (초, 약 93분)
const ISS_SPEEDUP = 60;         // 화면에서는 실제보다 이만큼 빠르게 돈다
const ISS_LEAD = 0.5;           // 시간 0 에 집 위를 이만큼 지나친 곳에 있다 (라디안): 집의 라벨과 겹치지 않게
const ISS_SEGMENTS = 180, GEO_SEGMENTS = 240, GEO_SATELLITES = 96, DASHES = 30;
const KARMAN_X = tangentReach(EARTH.radius, KARMAN) / UNIT;   // 줄이 카르만 선 높이에 닿는 거리
const PLUMB = [2e5 / UNIT, 4e8 / UNIT];                       // 줄 끝에서 땅으로 점선을 내리는 도달 거리의 범위
const TAU = Math.PI * 2;
const EDGE_ROOM = 50;    // 눈금이 오른쪽 끝에서 이보다 가까우면 카르만 라벨을 감춘다 (CSS 픽셀)
const RANGE = [5.6, 6.0, 8.0, 8.4];
// 카메라 자세. 카메라는 늘 집의 남쪽 하늘에 있어서, 낮게 잡으면 집보다 훨씬 남쪽 땅이 지구본의 앞면을 차지한다
// (서울이면 호주, 시드니면 남극). 집 둘레의 땅이 앞면에 오도록 집의 위도에 따라 내려다보는 각을 고른다. 줄은 여전히 가장자리를 넘어 떠난다.
//   6.9  지구 전체: 북반구 중위도 0.62, 남쪽으로 갈수록(1.02 까지) · 북위 50° 위쪽에서는(0.78 까지) 더 올려 잡는다
//   7.7  정지 궤도: 고리가 선으로 눌려 보이지 않도록 카메라를 적도면에서 GEO_OPEN 이상 떼어 놓는다 (6.9 의 각에서 가까운 쪽으로)
const GEO_OPEN = 0.24;   // 카메라 방향과 적도면이 이루는 각의 사인 (약 14°)
export function posesFor(home, out = [{ log: 6.9, yaw: -0.3, pitch: 0, dist: 3.5, target: [0.25, -0.6, 0] }, { log: 7.7, yaw: -0.25, pitch: 0, dist: 3.5, target: [0.05, -0.1, 0] }]) {
  const south = smoothstep(-25, 30, -home.lat), north = smoothstep(42, 52, home.lat);
  const whole = 0.62 + 0.4 * south + 0.16 * north;
  // 카메라 방향 · 지구의 자전축 = a·sin(pitch) − b·cos(pitch)
  const lat = (home.lat * Math.PI) / 180, a = Math.sin(lat), b = Math.cos(out[1].yaw) * Math.cos(lat);
  let ring = 0.62 + 0.2 * south;
  if (Math.abs(a * Math.sin(ring) - b * Math.cos(ring)) < GEO_OPEN) {
    const mid = Math.atan2(b, a), half = Math.asin(Math.min(1, GEO_OPEN / Math.hypot(a, b)));
    ring = Math.abs(mid - half - whole) <= Math.abs(mid + half - whole) && mid - half > 0.3 ? mid - half : mid + half;
  }
  out[0].pitch = whole; out[1].pitch = ring;
  return out;
}

export function createLayer(app) {
  const object = new Group();
  const globe = createGlobe(app, { radius: R, segments: 192, lights: 12000 });
  object.add(globe.group);

  // ── 선: 궤도 둘, 카르만 눈금, 줄 끝의 점선 (그리기 호출 하나)
  const SEGMENTS = ISS_SEGMENTS + GEO_SEGMENTS + 1 + DASHES;
  const linePos = new Float32Array(SEGMENTS * 6), lineCol = new Float32Array(SEGMENTS * 8);
  const lineGeo = new BufferGeometry();
  const linePosAttr = new BufferAttribute(linePos, 3).setUsage(DynamicDrawUsage);   // BufferAttribute 는 배열을 베끼지 않는다: 배열을 고치고 needsUpdate
  lineGeo.setAttribute('position', linePosAttr);
  lineGeo.setAttribute('color', new BufferAttribute(lineCol, 4));
  const lineMat = lineMaterial(app, '#ffffff', 1);
  lineMat.vertexColors = true;
  const lines = new LineSegments(lineGeo, lineMat);
  lines.frustumCulled = false; lines.renderOrder = 10;
  {
    // 꼭짓점 색은 three 의 작업 색 공간(선형)으로 준다
    const amber = new Color(THEME.amber), steel = new Color('#9fb4cc');
    const paint = (from, count, c, alpha) => { for (let i = from * 2; i < (from + count) * 2; i++) { lineCol[i * 4] = c.r; lineCol[i * 4 + 1] = c.g; lineCol[i * 4 + 2] = c.b; lineCol[i * 4 + 3] = alpha; } };
    paint(0, ISS_SEGMENTS, amber, 0.5);
    paint(ISS_SEGMENTS, GEO_SEGMENTS, amber, 0.26);
    paint(ISS_SEGMENTS + GEO_SEGMENTS, 1, steel, 0.85);
    paint(ISS_SEGMENTS + GEO_SEGMENTS + 1, DASHES, steel, 0.6);
  }
  const KARMAN_AT = (ISS_SEGMENTS + GEO_SEGMENTS) * 6, PLUMB_AT = KARMAN_AT + 6;

  // ── 표식: 정거장(0), 점선이 땅에 닿는 곳(1), 정지 궤도의 위성들
  const markers = createMarkers(app, 2 + GEO_SATELLITES);
  const cAmber = hexToRgb(THEME.amber), cSteel = hexToRgb('#9fb4cc');
  const satLon = new Float32Array(GEO_SATELLITES);
  { const rand = rng('earth-geostationary'); for (let i = 0; i < GEO_SATELLITES; i++) satLon[i] = rand() * 360 - 180; }
  object.add(lines, markers.object);

  // ── 라벨 (같은 객체를 재사용한다)
  const L = {
    home: { id: 'earth:home', names: 'here', pos: [0, 0, 0], text: '', sub: '', kind: 'place', priority: 60, anchor: 'left', opacity: 1, fact: null },
    altitude: { id: 'earth:altitude', pos: [0, 0, 0], text: '', kind: 'stage', priority: 58, anchor: 'right', opacity: 0, fact: null },
    earth: { id: 'earth:earth', names: 'earth', pos: [0, -R, 0], text: '', sub: '', kind: 'place', priority: 55, anchor: 'bottom', opacity: 0, fact: null, mark: false },   // mark: 천체의 이름에는 기준점 표시가 필요 없다 (라벨 엔진이 이 칸을 읽게 되면 점이 사라진다)
    karman: { id: 'earth:karman', names: 'karman', pos: [KARMAN_X, 0, 0], text: '', sub: '', kind: 'place', priority: 50, anchor: 'top', opacity: 0, fact: null },
    iss: { id: 'earth:iss', names: 'iss', pos: [0, 0, 0], text: '', sub: '', kind: 'place', priority: 45, anchor: 'top', opacity: 0, fact: null },
    geo: { id: 'earth:geo', pos: [0, 0, 0], text: '', sub: '', kind: 'place', priority: 40, anchor: 'right', opacity: 0, fact: null },
  };
  const labels = [L.home, L.altitude, L.earth, L.karman, L.iss, L.geo];
  const poses = posesFor(app.home);

  // ── 집의 위치에 따라 놓는 것들. 언어가 바뀌어 집이 바뀌면(시간대를 모를 때) 다시 놓는다.
  const p = [0, 0, 0], q = [0, 0, 0], v = [0, 0, 0];
  let orbit = null, placedLat = NaN, placedLon = NaN;
  function place() {
    const home = app.home;
    placedLat = home.lat; placedLon = home.lon;
    globe.orient(home);
    // 집이 바뀌면 카메라 자세도 다시 낸다 (처음에는 레이어 관리자가 poses 를 읽는다. 엔진 없이 만든 검사용 앱에는 리그가 없다)
    posesFor(home, poses);
    app.engine.rig?.setPoses('earth', poses, RANGE);
    orbit = orbitOver(home, ISS_INCLINATION);
    const ground = (u, out) => { orbitPoint(orbit, u, v); return geoToLocal(Math.asin(v[2]) * 180 / Math.PI, Math.atan2(v[1], v[0]) * 180 / Math.PI, home, R, out, ISS); };
    for (let i = 0; i < ISS_SEGMENTS; i++) { ground((i / ISS_SEGMENTS) * TAU, p); ground(((i + 1) / ISS_SEGMENTS) * TAU, q); linePos.set(p, i * 6); linePos.set(q, i * 6 + 3); }
    for (let i = 0; i < GEO_SEGMENTS; i++) {
      geoToLocal(0, (i / GEO_SEGMENTS) * 360 - 180, home, R, p, GEO); geoToLocal(0, ((i + 1) / GEO_SEGMENTS) * 360 - 180, home, R, q, GEO);
      linePos.set(p, (ISS_SEGMENTS + i) * 6); linePos.set(q, (ISS_SEGMENTS + i) * 6 + 3);
    }
    // 카르만 눈금: 줄 위의 점에서 지구 중심 쪽으로, 땅에 닿을 때까지 (길이 = 100 km)
    const h = Math.hypot(KARMAN_X, R);
    linePos[KARMAN_AT] = KARMAN_X; linePos[KARMAN_AT + 1] = 0; linePos[KARMAN_AT + 2] = 0;
    linePos[KARMAN_AT + 3] = (KARMAN_X * R) / h; linePos[KARMAN_AT + 4] = (R * R) / h - R; linePos[KARMAN_AT + 5] = 0;
    linePosAttr.needsUpdate = true;
    for (let i = 0; i < GEO_SATELLITES; i++) { geoToLocal(0, satLon[i], home, R, p, GEO); markers.set(2 + i, p[0], p[1], p[2], 3.2, 0, cAmber, 0.85); }
    markers.set(0, 0, 0, 0, 8, 0, cAmber, 1);
    markers.set(1, 0, 0, 0, 5, 0, cSteel, 0);
    markers.touch();
    // 정지 궤도의 라벨: 집에서 남동쪽(북반구) 하늘에 걸린 고리 위의 한 점
    geoToLocal(0, home.lon + 52, home, R, L.geo.pos, GEO);
    plumbFor = NaN;
  }

  // ── 줄 끝에서 땅으로 내린 점선. d = 도달 거리 (레이어 단위)
  let plumbFor = NaN, plumbOn = false;
  function setPlumb(d) {
    plumbFor = d;
    plumbOn = d >= PLUMB[0] && d <= PLUMB[1];
    if (!plumbOn) { linePos.fill(0, PLUMB_AT, PLUMB_AT + DASHES * 6); markers.color[7] = 0; linePosAttr.needsUpdate = true; markers.touch(); return; }
    const h = Math.hypot(d, R), gx = (d * R) / h, gy = (R * R) / h - R;   // 줄 끝 (d, 0, 0) 바로 아래의 땅
    for (let i = 0; i < DASHES; i++) {
      const a = (i + 0.2) / DASHES, b = (i + 0.75) / DASHES, o = PLUMB_AT + i * 6;
      linePos[o] = d + (gx - d) * a; linePos[o + 1] = gy * a; linePos[o + 2] = 0;
      linePos[o + 3] = d + (gx - d) * b; linePos[o + 4] = gy * b; linePos[o + 5] = 0;
    }
    linePosAttr.needsUpdate = true;
    markers.position[3] = gx; markers.position[4] = gy; markers.position[5] = 0; markers.color[7] = 0.9;
    markers.touch();
    L.altitude.pos[0] = (d + gx) / 2; L.altitude.pos[1] = gy / 2; L.altitude.pos[2] = 0;
  }

  // ── 글자: 언어 · 기간 · 설정이 바뀔 때만 다시 만든다
  function refresh() {
    const { t, fmt, journey } = app, home = app.home;
    if (home.lat !== placedLat || home.lon !== placedLon) place();
    const altitude = (m, digits = 3) => t('earth.altitudeSub', { altitude: fmt.distance(m, { digits }) });
    // 시간대가 장소를 가리키지 않으면(UTC 등) 집은 언어의 기본 도시다: 그때는 "시간대로 놓았다"고 말하지 않는다
    L.home.text = t('earth.home'); L.home.sub = t(home.guessed ? 'earth.home.subGuessed' : 'earth.home.sub');
    L.home.fact = home.guessed
      ? { key: 'earth.home.factGuessed', source: `data/geo.js: the default city for the report language, used when the time zone names no place. Its coordinates: ${home.source}` }
      : { key: 'earth.home.fact', source: home.source };
    const diameter = fmt.distance(EARTH.radius * 2, { digits: 4 });
    L.earth.text = t('earth.earth'); L.earth.sub = t('earth.earth.sub', { diameter });
    L.earth.fact = { key: 'earth.earth.fact', vars: { diameter }, source: 'NASA Earth fact sheet: volumetric mean radius 6,371 km' };
    L.karman.text = t('earth.karman'); L.karman.sub = altitude(KARMAN);
    L.karman.fact = { key: 'earth.karman.fact', vars: { altitude: fmt.distance(KARMAN), distance: fmt.distance(KARMAN_X * UNIT, { digits: 4 }) }, source: 'Fédération Aéronautique Internationale: the 100 km boundary for astronautics records (a convention, not a physical edge)' };
    L.iss.text = t('earth.iss'); L.iss.sub = altitude(EARTH.issAltitude);
    L.iss.fact = {
      key: app.reducedMotion ? 'earth.iss.factStill' : 'earth.iss.fact',
      vars: { altitude: fmt.distance(EARTH.issAltitude), period: fmt.unit(Math.round(ISS_PERIOD / 60), 'minute', { long: true }), speed: fmt.full(ISS_SPEEDUP) },
      source: 'NASA, International Space Station facts and figures: inclination 51.6°. Altitude as in data/world.js; the period follows from it',
    };
    L.geo.text = t('earth.geostationary'); L.geo.sub = altitude(EARTH.geostationaryAltitude, 5);
    L.geo.fact = { key: 'earth.geostationary.fact', vars: { altitude: fmt.distance(EARTH.geostationaryAltitude, { digits: 5 }) }, source: 'ESA, Types of orbits: geostationary orbit, 35,786 km above the equator' };
    const reach = journey.reach.m;
    const above = lineAltitude(EARTH.radius, reach);
    L.altitude.text = t('earth.altitude', { distance: fmt.distance(above) });
    L.altitude.fact = { key: 'earth.altitude.fact', vars: { reach: fmt.distance(reach), distance: fmt.distance(above) }, source: 'geometry: a tangent line of length d is √(R² + d²) − R above a sphere of radius R (R = 6,371 km)' };
  }
  place();
  refresh();
  const offs = [app.bus.on('lang', refresh), app.bus.on('period', refresh), app.bus.on('settings', ({ key }) => { if (key === 'reducedMotion') refresh(); })];

  return {
    id: 'earth', unitLog: 6, range: RANGE, object,
    poses,
    // 정거장이 돌고 불빛이 깜박인다. 움직임 줄이기에서는 둘 다 멈춘다.
    animated: () => !app.reducedMotion,
    update(frame) {
      const log = frame.view.log, scale = object.scale.x, j = app.journey;
      globe.update(frame);

      // 정거장: 궤도 위의 점 → 레이어 좌표
      const time = app.reducedMotion ? 0 : frame.time;
      orbitPoint(orbit, orbit.phase + ISS_LEAD + ((time * ISS_SPEEDUP) / ISS_PERIOD) * TAU, v);
      const m = globe.rows, r = R + ISS;
      const x = (m[0] * v[0] + m[1] * v[1] + m[2] * v[2]) * r, y = (m[3] * v[0] + m[4] * v[1] + m[5] * v[2]) * r - R, z = (m[6] * v[0] + m[7] * v[1] + m[8] * v[2]) * r;
      markers.position[0] = x; markers.position[1] = y; markers.position[2] = z;
      L.iss.pos[0] = x; L.iss.pos[1] = y; L.iss.pos[2] = z;

      // 줄 끝의 점선: 스토리가 "지금까지 찍힌 토큰 수"를 주면 그만큼만
      const tokens = frame.story?.reachTokens;
      const d = (tokens != null ? tokens * j.metresPerToken : j.reach.m) / UNIT;
      if (d !== plumbFor) setPlumb(d);
      markers.touch(frame.dpr);

      // 라벨: 저마다 알아볼 수 있는 배율에서만. 지구의 이름은 지구본의 아래쪽 가장자리에 붙인다
      globe.below(frame, L.earth.pos, 6);
      L.home.opacity = smoothstep(5.75, 5.95, log) * (1 - smoothstep(7.15, 7.4, log));   // 지방 레이어와 겹쳐 보이는 동안에는 그쪽 표시에 맡긴다
      L.earth.opacity = smoothstep(7.25, 7.5, log) * (1 - smoothstep(7.95, 8.15, log));   // 8.15 부터는 달 레이어가 같은 이름을 단다: 두 라벨이 겹쳐 자리를 다투지 않게 한다
      // 카르만 라벨은 눈금의 줄 쪽 끝 위에 단다.
      const view = frame.camera.matrixWorldInverse.elements, kx = KARMAN_X * scale, depth = view[2] * kx + view[14];
      const sx = depth < 0 ? (0.5 - (0.5 * frame.camera.projectionMatrix.elements[0] * (view[0] * kx + view[12])) / depth) * frame.size.w : 0;   // 눈금의 화면 x (CSS 픽셀)
      const room = frame.size.w - (app.engine.labels?.safe.right ?? 0) - sx;
      // 더 가까이에서는 화면 밖이다. 눈금이 화면 오른쪽 끝에 붙어 있는 동안에도(좁은 화면의 6.0 언저리) 감춘다: 글자를 둘 자리가 없다
      L.karman.opacity = smoothstep(5.85, 6.0, log) * (1 - smoothstep(6.55, 6.8, log)) * smoothstep(EDGE_ROOM, EDGE_ROOM + 40, room);
      L.iss.opacity = globe.hides(frame, L.iss.pos) ? 0 : 1 - smoothstep(7.15, 7.4, log);
      L.geo.opacity = smoothstep(7.1, 7.35, log);
      // 높이 숫자는 줄이 다 뻗은 뒤에만 (자라는 동안에는 글자를 만들지 않는다)
      // 스토리의 세로 화면에는 이 글자를 둘 자리가 없다 (줄과 지구를 덮는다)
      const crowded = frame.mode === 'story' && frame.size.w < frame.size.h * 0.8;
      L.altitude.opacity = plumbOn && !crowded && (tokens == null || tokens >= j.reach.tokens) ? smoothstep(-0.75, -0.5, Math.log10(d * scale)) : 0;
    },
    labels: () => labels,
    dispose() { for (const off of offs) off(); },
  };
}
