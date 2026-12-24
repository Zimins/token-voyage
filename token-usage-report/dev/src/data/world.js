// 세계의 기준점과 좌표계. 서로 다른 레이어가 함께 보이는 구간(교차 페이드)에서 같은 숫자를 쓰도록 한곳에 둔다.
// 모양과 좌표계의 정의는 확정이고 동결 파일이다: 레이어는 값을 베끼지 말고 여기서 가져다 쓴다. 바꿔야 하면 보고서에 적어 요청한다.
// 사람 크기(HUMAN)는 책상 · 집 · 길 레이어가 함께 쓰려고 정한 "흔한 집"의 치수다(조사한 값이 아니다). 모든 길이는 미터, 각 레이어가 10^unitLog 로 나눠 쓴다.
//
// 좌표계는 둘이다.
//   ① 지평 좌표 (desk … moon): 원점 = 내 컴퓨터, +X = 토큰 줄(동쪽), +Y = 위(천정), +Z = 남쪽. 지면 = XZ 평면.
//      지구는 중심이 (0, -R, 0) 인 구이고 "우리 집"이 꼭대기다 (scene/kit.js 의 geoToLocal · onGlobe).
//   ② 황도 좌표 (solar … cosmos): XZ 평면 = 황도면, +Y = 황도 북극, 태양은 -X 로 1 AU, 원점 = 지구(더 멀리서는 태양과 같은 점).
//      하늘은 춘분날에 멈춰 있다: 지구에서 본 태양이 적경 0h·적위 0° 에 있고, 토큰 줄(+X)은 그 반대편인 적경 12h·적위 0°(처녀자리 쪽)를 향한다.
//      ①의 지면과 ②의 황도면을 같은 XZ 평면으로 두는 것은 그림을 위한 단순화다 (달 궤도의 5° 기울기와 지축의 방향은 무시한다).
import { FACTS } from './facts.js';
import { LADDER } from './ladder.js';

const DEG = Math.PI / 180;
// 값은 얼린다: 한 레이어가 실수로 고쳐도 다른 레이어의 숫자가 달라지지 않는다.
const freeze = (o) => { for (const v of Object.values(o)) if (v && typeof v === 'object') freeze(v); return Object.freeze(o); };
const ladder = (id) => LADDER.find((s) => s.id === id).m;

// ── 사람 크기. cx · cz 는 중심의 위치, w = X 방향 길이, d = Z 방향 길이, h = 높이.
export const HUMAN = freeze({
  source: 'Token Voyage: a typical single-storey house, sizes chosen for the drawing; not a survey and not your home',
  floorY: -0.73,                                        // 방바닥 = 마당 = 길의 높이. 책상 윗면(y = 0)에서 책상 높이만큼 아래
  desk: { w: 1.4, d: 0.7, cx: 0.15, cz: 0, thickness: 0.03 }, // 윗면이 y = 0, 컴퓨터가 원점
  room: { w: 6.5, d: 5, h: 2.6, cx: -0.25, cz: 0.5 },   // 집의 남서쪽 모퉁이 방 (x -3.5…3, z -2…3)
  house: { w: 12, d: 9, cx: 2.5, cz: -1.5, wallH: 3, ridgeH: 5.2 }, // 용마루는 X 축과 직각(z 방향), 높이는 바닥에서 잰다
  door: { x: 6, z: 3, w: 1, h: 2.1 },                   // 현관문: 집의 남쪽 벽(z = +3) 위
  yard: { w: 32, d: 26, cx: 4, cz: 0 },
  street: { z: 27, width: 10 },                         // 집 앞길의 중심선과 폭. 길은 X 축(토큰 줄)과 나란하다
});

// ── 지구와 달
export const EARTH = freeze({
  radius: FACTS.earthRadius.value,                      // source: data/facts.js earthRadius
  geostationaryAltitude: FACTS.geostationaryAltitude.value, // source: data/facts.js geostationaryAltitude
  issAltitude: FACTS.issAltitude.value,                 // source: data/facts.js issAltitude
  source: FACTS.earthRadius.source,
});
export const MOON = freeze({
  distance: FACTS.moonDistance.value,                   // source: data/facts.js moonDistance
  radius: 1.7374e6,
  angle: -0.62,                                         // 달이 놓인 방위(라디안, +X 에서 +Z 쪽으로). 궤도는 XZ 평면, 중심은 지구 중심
  source: 'NASA Moon Fact Sheet: volumetric mean radius 1,737.4 km. The position angle is chosen for the picture',
});

// ── 황도 좌표
export const AU = FACTS.astronomicalUnit.value;
export const LIGHT_YEAR = FACTS.lightYear.value;
export const OBLIQUITY_DEG = 23.4392911;                // J2000 황도 경사 (IAU 1976)
export const SUN = freeze({ position: [-AU, 0, 0], radius: 6.957e8, source: 'IAU 2015 nominal solar radius; position by definition of the frame (SPEC §5.3: Sun at -X, 1 AU)' });

// 황경·황위(도) → 원점에서 본 방향 × dist. 황경 180° 가 +X(토큰 줄), 0° 가 -X(태양), 북쪽에서 내려다보면 황경은 반시계 방향으로 는다.
export function eclipticToLocal(lonDeg, latDeg, out = [0, 0, 0], dist = 1) {
  const l = lonDeg * DEG, b = latDeg * DEG, cb = Math.cos(b);
  out[0] = -cb * Math.cos(l) * dist; out[1] = Math.sin(b) * dist; out[2] = cb * Math.sin(l) * dist;
  return out;
}
// 적경(시)·적위(도) (J2000) → 원점에서 본 방향 × dist.
export function equatorialToLocal(raHours, decDeg, out = [0, 0, 0], dist = 1) {
  const a = raHours * 15 * DEG, d = decDeg * DEG, e = OBLIQUITY_DEG * DEG;
  const x = Math.cos(d) * Math.cos(a), y = Math.cos(d) * Math.sin(a), z = Math.sin(d);
  const ye = y * Math.cos(e) + z * Math.sin(e), ze = -y * Math.sin(e) + z * Math.cos(e); // 적도 → 황도 (x 축 둘레로 ε 회전)
  out[0] = -x * dist; out[1] = ze * dist; out[2] = ye * dist;
  return out;
}
// 태양 중심 황경·황위(도)와 태양까지의 거리(m) → 위치. 지구(황경 180°, 1 AU)가 원점에 온다.
export function heliocentricToLocal(lonDeg, latDeg, dist, out = [0, 0, 0]) {
  eclipticToLocal(lonDeg, latDeg, out, dist);
  out[0] += SUN.position[0]; out[1] += SUN.position[1]; out[2] += SUN.position[2];
  return out;
}

// ── 은하 좌표
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const unit = (v) => { const n = Math.hypot(v[0], v[1], v[2]); return [v[0] / n, v[1] / n, v[2] / n]; };
const north = equatorialToLocal(12.8573, 27.128336);    // 은하 북극
const towardCentre = equatorialToLocal(17.76034, -28.936175); // 은경 0°·은위 0°
const k = towardCentre[0] * north[0] + towardCentre[1] * north[1] + towardCentre[2] * north[2];
const centreDir = unit([towardCentre[0] - north[0] * k, towardCentre[1] - north[1] * k, towardCentre[2] - north[2] * k]); // 북극과 정확히 직각이 되게
const l90 = cross(north, centreDir);
export const GALAXY = freeze({
  centreDir,                                            // 태양에서 은하 중심을 보는 방향 (단위 벡터)
  northDir: north,                                      // 원반의 법선 = 은하 북극 (단위 벡터)
  centreDistance: ladder('galactic-centre'),            // source: data/ladder.js galactic-centre
  discRadius: ladder('milky-way') / 2,                  // source: data/ladder.js milky-way
  source: 'IAU 1958 galactic coordinate system in J2000: north pole RA 12h51m26.3s Dec +27°07′42″, origin RA 17h45m37.2s Dec −28°56′10″',
});
// 은경·은위(도) → 원점(태양)에서 본 방향 × dist.
export function galacticToLocal(lDeg, bDeg, out = [0, 0, 0], dist = 1) {
  const l = lDeg * DEG, b = bDeg * DEG, x = Math.cos(b) * Math.cos(l) * dist, y = Math.cos(b) * Math.sin(l) * dist, z = Math.sin(b) * dist;
  out[0] = centreDir[0] * x + l90[0] * y + north[0] * z;
  out[1] = centreDir[1] * x + l90[1] * y + north[1] * z;
  out[2] = centreDir[2] * x + l90[2] * y + north[2] * z;
  return out;
}
