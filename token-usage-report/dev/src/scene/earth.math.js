// 지구·달 레이어가 쓰는 순수 계산 (three.js 와 무관: Node 에서 테스트한다).
// 좌표: 지구 고정 좌표(ECEF)는 z = 북극, x = 경도 0°·적도. 레이어 좌표는 kit.geoToLocal 과 같다(집이 구의 꼭대기, 동쪽 +X, 북쪽 -Z, 위 +Y).
const DEG = Math.PI / 180;

// 위도·경도(도) → 지구 고정 좌표의 단위 벡터
export function geoToEcef(latDeg, lonDeg, out = [0, 0, 0]) {
  const la = latDeg * DEG, lo = lonDeg * DEG, c = Math.cos(la);
  out[0] = c * Math.cos(lo); out[1] = c * Math.sin(lo); out[2] = Math.sin(la);
  return out;
}
// 지구 고정 좌표 → 레이어 좌표로 돌리는 회전 행렬 (행 우선 9칸). kit.geoToLocal 의 회전과 같은 것이다.
export function ecefToLocal(home, out = new Array(9)) {
  const la = home.lat * DEG, lo = home.lon * DEG, sa = Math.sin(la), ca = Math.cos(la), so = Math.sin(lo), co = Math.cos(lo);
  out[0] = -so; out[1] = co; out[2] = 0;             // 동쪽 → +X
  out[3] = ca * co; out[4] = ca * so; out[5] = sa;   // 위 → +Y
  out[6] = sa * co; out[7] = sa * so; out[8] = -ca;  // 남쪽 → +Z
  return out;
}

// 접선(토큰 줄)을 따라 d 만큼 나아간 곳의 지표 위 높이. 곧은 줄은 둥근 땅에서 멀어진다.
// √(R² + d²) − R 를 뺄셈 없이 쓴 꼴이다: 짧은 줄(높이가 몇 cm)에서도 자릿수를 잃지 않는다.
export const lineAltitude = (radius, d) => (d * d) / (Math.hypot(radius, d) + radius);
// 접선이 높이 h 에 닿는 거리 (위의 역함수): √((R + h)² − R²)
export const tangentReach = (radius, h) => Math.sqrt(h * (2 * radius + h));

// 기울기 incl(도)인 원 궤도가 집 위를 북동쪽으로 지나가도록 승교점 경도와 그때의 위상을 고른다.
// 집의 위도가 기울기보다 높으면(궤도가 그 위를 지나지 못한다) 궤도의 가장 북쪽(남쪽) 점을 집의 경도에 둔다.
export function orbitOver(home, inclDeg) {
  const i = inclDeg * DEG, s = Math.max(-1, Math.min(1, Math.sin(home.lat * DEG) / Math.sin(i)));
  const u = Math.asin(s);
  return { node: home.lon * DEG - Math.atan2(Math.cos(i) * Math.sin(u), Math.cos(u)), phase: u, incl: i };
}
// 궤도 위의 점(위상 u, 라디안) → 지구 고정 좌표의 단위 벡터
export function orbitPoint(orbit, u, out = [0, 0, 0]) {
  const x = Math.cos(u), y = Math.sin(u) * Math.cos(orbit.incl), z = Math.sin(u) * Math.sin(orbit.incl), c = Math.cos(orbit.node), s = Math.sin(orbit.node);
  out[0] = c * x - s * y; out[1] = s * x + c * y; out[2] = z;
  return out;
}
