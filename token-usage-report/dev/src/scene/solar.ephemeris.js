// 행성의 자리와 궤도. three 를 쓰지 않는 순수 계산이라 테스트가 그대로 부른다.
// 출처: JPL Solar System Dynamics, "Approximate Positions of the Planets" (E. M. Standish), 표 1 — 1800~2050년에 유효한 케플러 요소와 세기당 변화율.
//   https://ssd.jpl.nasa.gov/planets/approx_pos.html
// 좌표는 J2000 황도·태양 중심, 길이는 AU, 각은 도. 지구 줄은 지구-달 무게중심이다(지구와의 차이는 최대 4 700 km).
import { AU, SUN, eclipticToLocal, heliocentricToLocal } from '../data/world.js';

const DEG = Math.PI / 180;
export const J2000 = 2451545.0;

// 그레고리력 날짜(UT) → 율리우스일. Date 를 쓰지 않는다(그림은 시계와 무관해야 한다).
export function julianDay(year, month, day, hours = 0) {
  const a = Math.floor((14 - month) / 12), y = year + 4800 - a, m = month + 12 * a - 3;
  const jdn = day + Math.floor((153 * m + 2) / 5) + 365 * y + Math.floor(y / 4) - Math.floor(y / 100) + Math.floor(y / 400) - 32045;
  return jdn - 0.5 + hours / 24;
}

// 그림 속 행성이 멈춰 있는 때: 2026년 3월 춘분 (3월 20일 14:46 UTC). 좌표계 ②가 "춘분날에 멈춘 하늘"이라서 이 날을 쓴다.
export const EPOCH = Object.freeze({ iso: '2026-03-20', jd: julianDay(2026, 3, 20, 14 + 46 / 60) });

// [a, e, I, L, ϖ, Ω] 와 세기당 변화율 [da, de, dI, dL, dϖ, dΩ]
export const ELEMENTS = Object.freeze({
  mercury: [0.38709927, 0.20563593, 7.00497902, 252.25032350, 77.45779628, 48.33076593, 0.00000037, 0.00001906, -0.00594749, 149472.67411175, 0.16047689, -0.12534081],
  venus: [0.72333566, 0.00677672, 3.39467605, 181.97909950, 131.60246718, 76.67984255, 0.00000390, -0.00004107, -0.00078890, 58517.81538729, 0.00268329, -0.27769418],
  earth: [1.00000261, 0.01671123, -0.00001531, 100.46457166, 102.93768193, 0.0, 0.00000562, -0.00004392, -0.01294668, 35999.37244981, 0.32327364, 0.0],
  mars: [1.52371034, 0.09339410, 1.84969142, -4.55343205, -23.94362959, 49.55953891, 0.00001847, 0.00007882, -0.00813131, 19140.30268499, 0.44441088, -0.29257343],
  jupiter: [5.20288700, 0.04838624, 1.30439695, 34.39644051, 14.72847983, 100.47390909, -0.00011607, -0.00013253, -0.00183714, 3034.74612775, 0.21252668, 0.20469106],
  saturn: [9.53667594, 0.05386179, 2.48599187, 49.95424423, 92.59887831, 113.66242448, -0.00125060, -0.00050991, 0.00193609, 1222.49362201, -0.41897216, -0.28867794],
  uranus: [19.18916464, 0.04725744, 0.77263783, 313.23810451, 170.95427630, 74.01692503, -0.00196176, -0.00004397, -0.00242939, 428.48202785, 0.40805281, 0.04240589],
  neptune: [30.06992276, 0.00859048, 1.77004347, -55.12002969, 44.96476227, 131.78422574, 0.00026291, 0.00005105, 0.00035372, 218.45945325, -0.32241464, -0.00508664],
  pluto: [39.48211675, 0.24882730, 17.14001206, 238.92903833, 224.06891629, 110.30393684, -0.00031596, 0.00005170, 0.00004818, 145.20780515, -0.04062942, -0.01183482],
});

// 궤도 요소 → 반장축·이심률·평균 근점 이각과, 궤도면 안의 두 축(근일점 쪽 P, 그와 직각인 Qv)을 황도 좌표로. 각은 도.
export function orbitFrom(a, e, incl, node, argPeri, meanAnomaly) {
  const I = incl * DEG, n = node * DEG, w = argPeri * DEG;
  const cw = Math.cos(w), sw = Math.sin(w), cn = Math.cos(n), sn = Math.sin(n), ci = Math.cos(I), si = Math.sin(I);
  let M = meanAnomaly % 360; if (M > 180) M -= 360; else if (M < -180) M += 360;
  return {
    a, e, M: M * DEG, q: a * (1 - e), Q: a * (1 + e),
    P: [cw * cn - sw * sn * ci, cw * sn + sw * cn * ci, sw * si],
    Qv: [-sw * cn - cw * sn * ci, -sw * sn + cw * cn * ci, cw * si],
  };
}
// 그 날의 행성 궤도
export function orbitAt(id, jd = EPOCH.jd) {
  const el = ELEMENTS[id], T = (jd - J2000) / 36525;
  const L = el[3] + el[9] * T, peri = el[4] + el[10] * T, node = el[5] + el[11] * T;
  return orbitFrom(el[0] + el[6] * T, el[1] + el[7] * T, el[2] + el[8] * T, node, peri - node, L - peri);
}
// 케플러 방정식 E - e·sin E = M (뉴턴법)
export function eccentricAnomaly(M, e) {
  let E = M + e * Math.sin(M);
  for (let i = 0; i < 12; i++) { const d = (E - e * Math.sin(E) - M) / (1 - e * Math.cos(E)); E -= d; if (Math.abs(d) < 1e-12) break; }
  return E;
}
// 궤도 위 이심 이각 E 인 점 → 황도 직교 좌표(AU)
export function pointOnOrbit(orbit, E, out = [0, 0, 0]) {
  const x = orbit.a * (Math.cos(E) - orbit.e), y = orbit.a * Math.sqrt(1 - orbit.e * orbit.e) * Math.sin(E);
  out[0] = orbit.P[0] * x + orbit.Qv[0] * y; out[1] = orbit.P[1] * x + orbit.Qv[1] * y; out[2] = orbit.P[2] * x + orbit.Qv[2] * y;
  return out;
}
// 그 날 행성의 태양 중심 황도 좌표(AU)
export function heliocentric(id, jd = EPOCH.jd, out = [0, 0, 0]) {
  const orbit = orbitAt(id, jd);
  return pointOnOrbit(orbit, eccentricAnomaly(orbit.M, orbit.e), out);
}
// 황도 직교 좌표(AU) → 황경·황위(도)·거리(AU)
export function toSpherical(v) {
  const r = Math.hypot(v[0], v[1], v[2]);
  return { lon: ((Math.atan2(v[1], v[0]) / DEG) % 360 + 360) % 360, lat: Math.asin(v[2] / r) / DEG, r };
}
// 황도 직교 좌표(AU) → 좌표계 ②의 미터 좌표. 지구(태양 중심 황경 180°, 1 AU)가 원점이다.
export function eclipticAuToLocal(v, out = [0, 0, 0]) {
  const s = toSpherical(v);
  return heliocentricToLocal(s.lon, s.lat, s.r * AU, out);
}
// 두 행성 사이의 거리(AU)
export function separation(a, b, jd = EPOCH.jd) {
  const p = heliocentric(a, jd), q = heliocentric(b, jd);
  return Math.hypot(p[0] - q[0], p[1] - q[1], p[2] - q[2]);
}

// 탐사선의 자리(미터, 좌표계 ②): 태양에서 그 방향(lon · lat)으로 뻗은 반직선 위에서, 원점(지구)까지의 거리가 fromEarth 인 점.
// 지구를 춘분 자리에 두었으므로 태양 거리는 실제 값과 0.6% 쯤 달라진다. 여정은 지구에서 재므로 지구 거리를 맞춘다.
export function craftLocal(craft, out = [0, 0, 0]) {
  const d = eclipticToLocal(craft.lon, craft.lat, out, 1), S = SUN.position, D = craft.fromEarth;
  const sd = S[0] * d[0] + S[1] * d[1] + S[2] * d[2], ss = S[0] * S[0] + S[1] * S[1] + S[2] * S[2];
  const r = -sd + Math.sqrt(sd * sd - ss + D * D);
  out[0] = S[0] + d[0] * r; out[1] = S[1] + d[1] * r; out[2] = S[2] + d[2] * r;
  return out;
}
