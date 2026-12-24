// 도시 · 지방 레이어가 함께 쓰는 가상의 지도. 실제 지도가 아니다: 씨앗 하나에서 나오는 "어느 도시"와 그 둘레의 고장이다.
// 두 레이어가 겹쳐 보이는 구간(view.log 4.4 … 4.8)에서 강 · 고속도로 · 이웃 도시가 같은 자리에 오도록 계획을 한곳에서 만든다.
// 좌표: km, x = 동쪽(토큰 줄), z = 남쪽, 원점 = 내 컴퓨터. three 를 쓰지 않는 순수 계산이라 node 에서 그대로 시험한다.
import { rng } from '../util/rng.js';
import { HUMAN } from '../data/world.js';

const TAU = Math.PI * 2;
const SEED = 'token-voyage:archetype:1';
const clamp01 = (x) => (x < 0 ? 0 : x > 1 ? 1 : x);
const smooth = (a, b, x) => { const t = clamp01((x - a) / (b - a)); return t * t * (3 - 2 * t); };

// ── 도시의 뼈대 (손으로 정한 값: 구도를 위해 고정한다)
export const CITY = Object.freeze({
  downtown: Object.freeze([4.2, -3.0]),   // 도심: 토큰 줄의 북쪽, 강의 서쪽 기슭. 고속도로가 모이는 곳
  centre: Object.freeze([2.6, -1.6]),     // 시가지 전체의 중심
  gridAngle: 0.42,                        // 도심 격자의 기울기 (라디안)
  loop: Object.freeze([1.95, 1.6]),       // 도심을 두르는 고리 도로의 반폭 (도심 격자 방향으로)
  belt: 9.6,                              // 외곽 순환도로의 대략적인 반경
  extent: 38,                             // 시가지 불빛이 닿는 반경
  streetStep: 0.108, crossStep: 0.196,    // 주택가 블록 (길 사이 간격)
  streetZ: HUMAN.street.z / 1000,         // 집 앞길: data/world.js 와 같은 자리
});
// 강의 중심선이 지나는 점 (북동쪽 상류 → 도심 동쪽 → 토큰 줄을 건너 → 집 남쪽 → 서쪽 하류)
const RIVER_CTRL = [
  [168, -131], [118, -96], [84, -70], [58, -50], [39, -33], [25, -21.5], [15.5, -13.2], [9.6, -8.1], [6.7, -5.2], [5.8, -2.7],
  [5.95, -0.3], [5.35, 1.9], [3.5, 3.7], [0.6, 4.75], [-3.0, 5.0], [-7.2, 6.3], [-12, 9.3], [-19, 11.6], [-30, 12.8],
  [-46, 17], [-68, 20.5], [-104, 30], [-150, 37], [-200, 41],
];
const PARKS = [ // [x, z, 반경 x, 반경 z, 회전]
  [2.35, -3.75, 0.82, 0.4, 0.42], [-0.95, -0.82, 0.3, 0.2, 0], [1.9, 3.55, 0.75, 0.33, -0.3], [-4.6, 1.7, 0.5, 0.42, 0.2], [8.4, -1.9, 0.6, 0.5, 0.1],
];
const SUBCENTRES = [ // [x, z, 퍼짐(km), 세기]
  [-3.9, -6.2, 1.35, 0.5], [10.6, -6.9, 1.5, 0.5], [9.8, 3.6, 1.4, 0.46], [-6.4, 3.6, 1.2, 0.42], [0.8, 8.9, 1.5, 0.44], [1.6, -10.8, 1.6, 0.46], [-11.5, -1.5, 1.3, 0.36], [15.2, -1.2, 1.4, 0.36],
];

// 균일 Catmull-Rom 으로 점 사이를 채운다
function catmull(ctrl, per) {
  const out = [], n = ctrl.length;
  for (let i = 0; i < n - 1; i++) {
    const p0 = ctrl[Math.max(0, i - 1)], p1 = ctrl[i], p2 = ctrl[i + 1], p3 = ctrl[Math.min(n - 1, i + 2)];
    const len = Math.hypot(p2[0] - p1[0], p2[1] - p1[1]), steps = Math.max(2, Math.ceil(len / per));
    for (let s = 0; s < steps; s++) {
      const t = s / steps, t2 = t * t, t3 = t2 * t;
      out.push([
        0.5 * (2 * p1[0] + (p2[0] - p0[0]) * t + (2 * p0[0] - 5 * p1[0] + 4 * p2[0] - p3[0]) * t2 + (3 * p1[0] - p0[0] - 3 * p2[0] + p3[0]) * t3),
        0.5 * (2 * p1[1] + (p2[1] - p0[1]) * t + (2 * p0[1] - 5 * p1[1] + 4 * p2[1] - p3[1]) * t2 + (3 * p1[1] - p0[1] - 3 * p2[1] + p3[1]) * t3),
      ]);
    }
  }
  out.push([ctrl[n - 1][0], ctrl[n - 1][1]]);
  return out;
}

function buildRiver() {
  const pts = catmull(RIVER_CTRL, 0.35);
  const n = pts.length, x = new Float64Array(n), z = new Float64Array(n), half = new Float64Array(n), arc = new Float64Array(n);
  for (let i = 0; i < n; i++) {
    x[i] = pts[i][0]; z[i] = pts[i][1];
    if (i) arc[i] = arc[i - 1] + Math.hypot(x[i] - x[i - 1], z[i] - z[i - 1]);
  }
  // 폭: 상류는 좁고 도시에서 0.4 km 남짓, 하류로 갈수록 넓다 (굽이마다 조금씩 다르게)
  for (let i = 0; i < n; i++) half[i] = (0.11 + 0.1 * smooth(-150, 10, -x[i]) + 0.06 * smooth(0, 120, -x[i])) * (1 + 0.16 * Math.sin(arc[i] * 0.55));
  // 가까운 구간만 보도록 4 km 칸에 구간 번호를 넣어 둔다
  const CELL = 4, cells = new Map();
  for (let i = 0; i < n - 1; i++) {
    const x0 = Math.floor((Math.min(x[i], x[i + 1]) - 1.6) / CELL), x1 = Math.floor((Math.max(x[i], x[i + 1]) + 1.6) / CELL);
    const z0 = Math.floor((Math.min(z[i], z[i + 1]) - 1.6) / CELL), z1 = Math.floor((Math.max(z[i], z[i + 1]) + 1.6) / CELL);
    for (let a = x0; a <= x1; a++) for (let b = z0; b <= z1; b++) { const k = a * 4096 + b; let list = cells.get(k); if (!list) cells.set(k, list = []); list.push(i); }
  }
  // 물가까지의 거리 (km). 음수 = 물 위. 강에서 1.5 km 넘게 떨어진 곳은 어림값(큰 양수)이다.
  const bank = (px, pz) => {
    const list = cells.get(Math.floor(px / CELL) * 4096 + Math.floor(pz / CELL));
    if (!list) return 9;
    let best = 81, w = 0;
    for (let k = 0; k < list.length; k++) {
      const i = list[k], ax = x[i], az = z[i], dx = x[i + 1] - ax, dz = z[i + 1] - az;
      const t = clamp01(((px - ax) * dx + (pz - az) * dz) / (dx * dx + dz * dz));
      const ex = px - ax - dx * t, ez = pz - az - dz * t, d2 = ex * ex + ez * ez;
      if (d2 < best) { best = d2; w = half[i] + (half[i + 1] - half[i]) * t; }
    }
    return Math.sqrt(best) - w;
  };
  return { n, x, z, half, arc, bank };
}

// 격자를 살짝 휘게 하는 변위. 집 둘레(1.2 km)는 그대로 둔다: 집 앞길이 X 축과 나란해야 한다.
function warp(px, pz, out) {
  const k = 0.62 * smooth(1.2, 7.5, Math.hypot(px, pz));
  out[0] = px + k * (Math.sin(0.16 * pz + 1.3) + 0.7 * Math.sin(0.061 * px + 0.097 * pz + 4.1));
  out[1] = pz + k * (Math.sin(0.14 * px + 0.5) + 0.7 * Math.sin(0.083 * px - 0.057 * pz + 2.2));
  return out;
}

function inPark(px, pz) {
  for (let i = 0; i < PARKS.length; i++) {
    const p = PARKS[i], c = Math.cos(p[4]), s = Math.sin(p[4]), dx = px - p[0], dz = pz - p[1];
    const u = (dx * c + dz * s) / p[2], v = (-dx * s + dz * c) / p[3];
    if (u * u + v * v < 1) return true;
  }
  return false;
}

// ── 고장: 이웃 도시들과 그 사이의 길
const TIERS = [ // tier 3 = 대도시 … 0 = 마을.  far 지수가 클수록 가까운 곳에 몰린다
  { tier: 3, n: 15, rMin: 170, rMax: 2500, far: 0.62, gap: 300, r: [7, 11] },
  { tier: 2, n: 96, rMin: 58, rMax: 2500, far: 0.72, gap: 105, r: [3, 5.5] },
  { tier: 1, n: 250, rMin: 21, rMax: 1150, far: 0.85, gap: 27, r: [1.2, 2.4] },
  { tier: 0, n: 300, rMin: 13, rMax: 430, far: 0.9, gap: 8.5, r: [0.4, 0.9] },
];
function buildRegion(rand) {
  const towns = [{ id: 0, x: CITY.downtown[0], z: CITY.downtown[1], tier: 4, r: 15, seed: 0 }]; // 0 번 = 우리 도시 (길은 도심에서 나간다)
  for (const T of TIERS) {
    for (let i = 0; i < T.n; i++) {
      for (let attempt = 0; attempt < 30; attempt++) {
        const d = T.rMin + (T.rMax - T.rMin) * rand() ** (1 / T.far) , a = rand() * TAU;
        const x = d * Math.cos(a), z = d * Math.sin(a), r = T.r[0] + (T.r[1] - T.r[0]) * rand();
        let ok = true;
        for (let k = 0; k < towns.length && ok; k++) {
          const o = towns[k], need = Math.max(T.gap * (o.tier >= T.tier ? 1 : 0.45), (r + o.r) * 1.5);
          if (Math.hypot(x - o.x, z - o.z) < need) ok = false;
        }
        if (ok) { towns.push({ id: towns.length, x, z, tier: T.tier, r, seed: rand() }); break; }
      }
    }
  }
  // 큰 도시들 사이의 길: 상대 이웃 그래프 (두 도시보다 서로에게 더 가까운 셋째 도시가 없으면 잇는다). 길이 서로 엇갈리지 않는다.
  const hubs = towns.filter((t) => t.tier >= 2), edges = [], linked = new Set();
  const dist = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);
  const link = (a, b, level) => {
    const key = a.id < b.id ? a.id * 4096 + b.id : b.id * 4096 + a.id;
    if (a === b || linked.has(key)) return;
    linked.add(key);
    const len = dist(a, b), bend = (rand() - 0.5) * 0.22 * len;
    const mx = (a.x + b.x) / 2 - ((b.z - a.z) / len) * bend, mz = (a.z + b.z) / 2 + ((b.x - a.x) / len) * bend;
    edges.push({ a: a.id, b: b.id, level, ax: a.x, az: a.z, cx: mx, cz: mz, bx: b.x, bz: b.z, length: len, seed: rand() });
  };
  for (let i = 0; i < hubs.length; i++) for (let j = i + 1; j < hubs.length; j++) {
    const a = hubs[i], b = hubs[j], d = dist(a, b);
    if (d > 620) continue;
    let ok = true;
    for (let k = 0; k < hubs.length && ok; k++) if (k !== i && k !== j && Math.max(dist(a, hubs[k]), dist(b, hubs[k])) < d) ok = false;
    if (ok) link(a, b, a.tier >= 3 && b.tier >= 3 ? 2 : 1);
  }
  // 우리 도시에서는 고속도로가 다섯 갈래쯤 고르게 나가야 한다: 모자라면 비어 있는 방향의 가까운 도시로 잇는다.
  const home = towns[0], spokes = () => edges.filter((e) => e.a === 0 || e.b === 0);
  const bearing = (t) => Math.atan2(t.z - home.z, t.x - home.x);
  const near = hubs.filter((t) => t.id !== 0 && dist(home, t) < 420).sort((p, q) => dist(home, p) - dist(home, q));
  for (let k = 0; k < near.length && spokes().length < 5; k++) {
    const b = bearing(near[k]);
    const free = spokes().every((e) => { const o = towns[e.a === 0 ? e.b : e.a]; let da = Math.abs(bearing(o) - b); if (da > Math.PI) da = TAU - da; return da > 0.6; });
    if (free) link(home, near[k], 2);
  }
  for (const e of edges) if (e.a === 0 || e.b === 0) e.level = 2;
  // 대도시끼리는 큰길로 이어져 있어야 한다: 가장 가까운 대도시 둘과 잇는다 (이미 있으면 등급만 올린다)
  const metros = towns.filter((t) => t.tier === 3);
  for (const m of metros) {
    const others = metros.filter((o) => o !== m).sort((p, q) => dist(m, p) - dist(m, q)).slice(0, 2);
    for (const o of others) if (dist(m, o) < 900) {
      const key = m.id < o.id ? m.id * 4096 + o.id : o.id * 4096 + m.id;
      if (linked.has(key)) { const e = edges.find((x) => (x.a === m.id && x.b === o.id) || (x.a === o.id && x.b === m.id)); if (e) e.level = 2; }
    }
  }
  // 읍은 가장 가까운 큰 도시나 이미 이어진 읍으로 샛길을 낸다
  const joined = hubs.slice();
  for (const t of towns) {
    if (t.tier !== 1) continue;
    let best = null, bd = 85;
    for (const o of joined) { const d = dist(t, o); if (d < bd) { bd = d; best = o; } }
    if (best) { link(t, best, 0); joined.push(t); }
  }
  return { towns, edges };
}
// 길 위의 점 (2차 베지에). t = 0 은 a 쪽 끝.
export function edgePoint(e, t, out) {
  const u = 1 - t;
  out[0] = u * u * e.ax + 2 * u * t * e.cx + t * t * e.bx;
  out[1] = u * u * e.az + 2 * u * t * e.cz + t * t * e.bz;
  return out;
}

function buildCity(rand, river, region) {
  const [cx, cz] = CITY.centre, [dx0, dz0] = CITY.downtown;
  const ca = Math.cos(CITY.gridAngle), sa = Math.sin(CITY.gridAngle);
  // 도심 고리 안쪽인가 (도심 격자 방향의 둥근 네모)
  const inLoop = (px, pz) => { const u = ((px - dx0) * ca + (pz - dz0) * sa) / CITY.loop[0], v = (-(px - dx0) * sa + (pz - dz0) * ca) / CITY.loop[1]; return u * u * u * u + v * v * v * v < 1; };
  // 우리 도시에서 나가는 고속도로: 지방의 길과 같은 곡선을 촘촘하게 딴다 (도심 고리에서 시작해 130 km 까지)
  const highways = [], p = [0, 0];
  const spurs = [];
  for (const e of region.edges) {
    if (e.a !== 0 && e.b !== 0) continue;
    const flip = e.b === 0, pts = [], main = e.level === 2;
    let t = 0;
    while (t <= 1) {
      edgePoint(e, flip ? 1 - t : t, p);
      const d = Math.hypot(p[0] - dx0, p[1] - dz0);
      if (d > 134) break;
      if (main ? !inLoop(p[0], p[1]) : d >= CITY.belt * 0.9) pts.push([p[0], p[1]]); // 샛길은 외곽 순환도로 근처에서 갈라진다
      t += (d < 45 ? 0.3 : 2.5) / e.length;
    }
    if (pts.length > 1) (main ? highways : spurs).push({ pts, level: main ? 3 : 2, seed: e.seed, to: flip ? e.a : e.b });
  }
  // 도심 고리(둥근 네모)와 외곽 순환도로(찌그러진 고리: 거리 고리와 헷갈리지 않게 원이 아니다)
  const loop = [];
  for (let i = 0; i <= 96; i++) {
    const a = (i / 96) * TAU, c = Math.cos(a), sn = Math.sin(a);
    const u = CITY.loop[0] * Math.sign(c) * Math.sqrt(Math.abs(c)), v = CITY.loop[1] * Math.sign(sn) * Math.sqrt(Math.abs(sn));
    loop.push([dx0 + u * ca - v * sa, dz0 + u * sa + v * ca]);
  }
  const corners = [];
  for (let i = 0; i < 10; i++) { const a = ((i + rand() * 0.5) / 10) * TAU, r = CITY.belt * (0.78 + 0.42 * rand()); corners.push([cx + 0.9 + r * Math.cos(a) * 1.12, cz + 0.4 + r * Math.sin(a) * 0.92]); }
  const belt = catmull([corners[9], ...corners, corners[0], corners[1]], 0.3);
  belt.splice(0, belt.findIndex((q) => Math.hypot(q[0] - corners[0][0], q[1] - corners[0][1]) < 1e-9)); // 앞뒤로 덧붙인 점은 곡선을 닫기 위한 것
  while (belt.length && Math.hypot(belt[belt.length - 1][0] - corners[0][0], belt[belt.length - 1][1] - corners[0][1]) > 1e-9) belt.pop();
  highways.push({ pts: belt, level: 3, seed: 0.37, ring: true }, { pts: loop, level: 3, seed: 0.71, ring: true });

  // 고속도로를 따라 뻗은 띠는 0.5 km 격자에 미리 구워 둔다 (밀도를 수십만 번 묻는다)
  const G = 0.5, GN = 168, G0 = -42, band = new Float32Array(GN * GN);
  for (const h of highways) if (!h.ring) for (let i = 0; i < h.pts.length; i += 3) {
    const q = h.pts[i], d = Math.hypot(q[0] - cx, q[1] - cz), amp = 0.3 * (1 - smooth(14, 34, d));
    if (amp <= 0) continue;
    const gx = Math.round((q[0] - G0) / G), gz = Math.round((q[1] - G0) / G);
    for (let a = -6; a <= 6; a++) for (let b = -6; b <= 6; b++) {
      const ix = gx + a, iz = gz + b;
      if (ix < 0 || iz < 0 || ix >= GN || iz >= GN) continue;
      const d2 = (G0 + ix * G - q[0]) ** 2 + (G0 + iz * G - q[1]) ** 2, v = amp * Math.exp(-d2 / 1.6);
      if (v > band[iz * GN + ix]) band[iz * GN + ix] = v;
    }
  }
  const bandAt = (px, pz) => {
    const fx = (px - G0) / G, fz = (pz - G0) / G, ix = Math.floor(fx), iz = Math.floor(fz);
    if (ix < 0 || iz < 0 || ix >= GN - 1 || iz >= GN - 1) return 0;
    const u = fx - ix, v = fz - iz, k = iz * GN + ix;
    return (band[k] * (1 - u) + band[k + 1] * u) * (1 - v) + (band[k + GN] * (1 - u) + band[k + GN + 1] * u) * v;
  };
  const density = (px, pz) => {
    const gauss = (ax, az, s) => Math.exp(-((px - ax) ** 2 + (pz - az) ** 2) / (2 * s * s));
    let keep = (1 - 0.95 * gauss(dx0, dz0, 1.5)) * (1 - 0.58 * gauss(cx, cz, 5.2)) * (1 - 0.3 * gauss(cx - 1, cz + 0.8, 11.5));
    for (let i = 0; i < SUBCENTRES.length; i++) { const s = SUBCENTRES[i]; keep *= 1 - s[3] * gauss(s[0], s[1], s[2]); }
    return 1 - keep * (1 - bandAt(px, pz));
  };
  const open = (px, pz) => river.bank(px, pz) > 0.035 && !inPark(px, pz);

  // 간선도로: 1 km 남짓한 격자를 휘어 놓은 것. 시가지 안에서만 그리고, 강은 몇 줄만 건넌다(다리).
  const roads = [], bridges = [], w = [0, 0], w2 = [0, 0];
  const lines = (first, lo, hi) => { const list = [first]; for (let v = first; v < hi;) { v += 0.78 + rand() * 0.6; list.push(v); } for (let v = first; v > lo;) { v -= 0.78 + rand() * 0.6; list.unshift(v); } return list; };
  const trace = (fixed, alongX, index) => {
    const major = index % 3 === 0, crosses = index % 2 === 0; // 셋 가운데 하나는 큰길, 둘 가운데 하나는 강을 건넌다
    let run = null, wet = 0;
    for (let s = -42; s <= 42; s += 0.25) {
      warp(alongX ? s : fixed, alongX ? fixed : s, w);
      const bank = river.bank(w[0], w[1]), water = bank < 0;
      const urban = density(w[0], w[1]) > (major ? 0.07 : 0.16) && !inLoop(w[0], w[1]);
      const go = urban && (!water || crosses);
      if (go) {
        if (!run) { run = { pts: [], level: major ? 2 : 1, seed: rand() }; roads.push(run); }
        run.pts.push([w[0], w[1]]);
        if (water) { if (!wet) bridges.push({ road: run, from: run.pts.length - 2 }); wet++; } else if (wet) { bridges[bridges.length - 1].to = run.pts.length - 1; wet = 0; }
      } else { if (wet) { bridges.pop(); wet = 0; } run = null; }
    }
  };
  lines(-0.47, -40, 40).forEach((z, i) => trace(z, true, i));
  lines(0.61, -40, 40).forEach((x, i) => trace(x, false, i + 1));
  for (let i = roads.length - 1; i >= 0; i--) if (roads[i].pts.length < 3) roads.splice(i, 1);
  for (const s of spurs) roads.push(s);
  // 고속도로가 강을 건너는 곳도 다리다
  for (const h of highways) {
    let from = -1;
    for (let i = 0; i < h.pts.length; i++) {
      const water = river.bank(h.pts[i][0], h.pts[i][1]) < 0;
      if (water && from < 0) from = Math.max(0, i - 1);
      if (!water && from >= 0) { bridges.push({ road: h, from, to: i }); from = -1; }
    }
  }
  for (let i = bridges.length - 1; i >= 0; i--) { const b = bridges[i]; if (b.to == null || b.from < 0 || b.to - b.from > 12) bridges.splice(i, 1); }

  // 골목: 집 둘레의 주택가 격자(집 앞길 포함)와 도심의 기울어진 격자. 가는 선으로만 그린다.
  const streets = [];
  const lane = (ax, az, bx, bz, fade) => {
    const len = Math.hypot(bx - ax, bz - az), n = Math.max(1, Math.round(len / 0.2));
    let prev = null;
    for (let i = 0; i <= n; i++) {
      warp(ax + ((bx - ax) * i) / n, az + ((bz - az) * i) / n, w2);
      const here = open(w2[0], w2[1]) ? [w2[0], w2[1], fade(w2[0], w2[1])] : null;
      if (prev && here && (prev[2] > 0.02 || here[2] > 0.02)) streets.push(prev[0], prev[1], prev[2], here[0], here[1], here[2]);
      prev = here;
    }
  };
  const nearHome = (px, pz) => 1 - smooth(1.5, 2.7, Math.hypot(px, pz));
  for (let k = -25; k <= 25; k++) { const z = CITY.streetZ + k * CITY.streetStep, half = Math.sqrt(Math.max(0, 2.7 * 2.7 - z * z)); if (half > 0.2) lane(-half, z, half, z, nearHome); }
  for (let k = -14; k <= 14; k++) { const x = -0.071 + k * CITY.crossStep, half = Math.sqrt(Math.max(0, 2.7 * 2.7 - x * x)); if (half > 0.2) lane(x, -half, x, half, nearHome); }
  const inTown = (px, pz) => 1 - smooth(1.2, 1.9, Math.hypot(px - dx0, pz - dz0));
  const plain = (ax, az, bx, bz) => { // 도심 격자는 휘지 않는다
    const n = Math.max(1, Math.round(Math.hypot(bx - ax, bz - az) / 0.14));
    let prev = null;
    for (let i = 0; i <= n; i++) {
      const x = ax + ((bx - ax) * i) / n, z = az + ((bz - az) * i) / n, here = open(x, z) ? [x, z, inTown(x, z)] : null;
      if (prev && here && (prev[2] > 0.02 || here[2] > 0.02)) streets.push(prev[0], prev[1], prev[2], here[0], here[1], here[2]);
      prev = here;
    }
  };
  for (let k = -13; k <= 13; k++) {
    const o = k * 0.14, h = Math.sqrt(Math.max(0, 1.9 * 1.9 - o * o));
    if (h < 0.15) continue;
    plain(dx0 - h * ca - o * sa, dz0 - h * sa + o * ca, dx0 + h * ca - o * sa, dz0 + h * sa + o * ca);
    plain(dx0 + o * ca + h * sa, dz0 + o * sa - h * ca, dx0 + o * ca - h * sa, dz0 + o * sa + h * ca);
  }

  // 건물: [x, z, 폭, 깊이, 높이(m 를 km 로), 회전, 씨앗]
  const buildings = [];
  const lot = HUMAN.yard, clear = (px, pz, r) => {
    if (!open(px, pz)) return false;
    if (px > -0.03 && Math.abs(pz) < 0.012 + r) return false;                                // 토큰 줄이 지나는 길목은 비운다
    return !(Math.abs(px - lot.cx / 1000) < lot.w / 2000 + r && Math.abs(pz - lot.cz / 1000) < lot.d / 2000 + r); // 우리 집 터 (집은 home 레이어가 그린다)
  };
  const put = (px, pz, bw, bd, h, rot) => { if (clear(px, pz, Math.max(bw, bd) * 0.6)) buildings.push(px, pz, bw, bd, h, rot, rand()); };
  // 도심: 기울어진 격자의 칸마다 한두 채. 가운데로 갈수록 높다.
  for (let i = -12; i <= 12; i++) for (let j = -12; j <= 12; j++) {
    const u = (i + 0.5) * 0.14, v = (j + 0.5) * 0.14, d = Math.hypot(u, v);
    if (d > 1.75) continue;
    const count = d < 0.9 ? 2 : rand() < 0.75 ? 1 : 0;
    for (let k = 0; k < count; k++) {
      const uu = u + (rand() - 0.5) * 0.07, vv = v + (rand() - 0.5) * 0.07;
      const peak = Math.exp(-(d * d) / (2 * 0.52 * 0.52)), tall = rand();
      const h = 0.018 + 0.05 * rand() * (1 - d / 1.9) + 0.25 * peak * tall * tall + (d < 0.45 && tall > 0.93 ? 0.09 : 0);
      const bw = 0.028 + rand() * 0.03, bd = 0.028 + rand() * 0.03;
      put(dx0 + uu * ca - vv * sa, dz0 + uu * sa + vv * ca, bw, bd, h, CITY.gridAngle);
    }
  }
  // 가장 높은 탑 하나 (도심 한가운데)
  const spire = { x: dx0 + 0.05, z: dz0 - 0.02, h: 0.412 };
  buildings.push(spire.x, spire.z, 0.05, 0.05, spire.h, CITY.gridAngle, 0.5);
  // 부도심: 중층 건물 무리
  for (const s of SUBCENTRES) for (let k = 0; k < 46; k++) {
    const px = s[0] + rand.normal() * s[2] * 0.38, pz = s[1] + rand.normal() * s[2] * 0.38, d = Math.hypot(px - s[0], pz - s[1]) / s[2];
    put(px, pz, 0.03 + rand() * 0.03, 0.03 + rand() * 0.03, 0.015 + 0.09 * rand() ** 2 * Math.exp(-d * d * 2.5), 0);
  }
  // 큰길가의 상가 (도시 안쪽만)
  for (const r of roads) {
    if (r.level !== 2) continue;
    for (let i = 1; i < r.pts.length; i++) {
      const a = r.pts[i - 1], b = r.pts[i], mx = (a[0] + b[0]) / 2, mz = (a[1] + b[1]) / 2;
      if (Math.hypot(mx - cx, mz - cz) > 7.5 || Math.hypot(mx, mz) < 0.45) continue;
      const len = Math.hypot(b[0] - a[0], b[1] - a[1]), nx = -(b[1] - a[1]) / len, nz = (b[0] - a[0]) / len, rot = Math.atan2(b[1] - a[1], b[0] - a[0]);
      for (let side = -1; side <= 1; side += 2) for (let k = 0; k < 2; k++) {
        if (rand() < 0.42) continue;
        const t = (k + rand() * 0.8) / 2, off = 0.034 + rand() * 0.012;
        put(a[0] + (b[0] - a[0]) * t + nx * off * side, a[1] + (b[1] - a[1]) * t + nz * off * side, 0.04 + rand() * 0.04, 0.022 + rand() * 0.014, 0.012 + rand() * 0.028, rot);
      }
    }
  }
  // 우리 동네: 골목 양쪽의 낮은 집들 (집 둘레 900 m)
  for (let k = -9; k <= 9; k++) {
    const z = CITY.streetZ + k * CITY.streetStep;
    for (let side = -1; side <= 1; side += 2) for (let x = -0.9 + rand() * 0.02; x < 0.9; x += 0.02 + rand() * 0.006) {
      const pz = z + side * (0.019 + rand() * 0.003);
      if (Math.hypot(x, pz) > 0.9 || rand() < 0.16) continue;
      const cross = Math.abs((((x + 0.071) / CITY.crossStep) % 1 + 1) % 1 - 0.5); // 가로지르는 골목 자리는 비운다
      if (cross > 0.46) continue;
      put(x, pz, 0.011 + rand() * 0.004, 0.008 + rand() * 0.003, 0.0045 + rand() * 0.0045, 0);
    }
  }
  return { highways, roads, bridges, streets, buildings, density, open, spire, inLoop };
}

let cached = null;
// 계획 전체. 한 번 만들어 두 레이어가 함께 쓴다.
export function getPlan() {
  if (cached) return cached;
  const rand = rng(SEED);
  const river = buildRiver();
  const region = buildRegion(rand);
  const city = buildCity(rand, river, region);
  cached = { seed: SEED, river, parks: PARKS, subcentres: SUBCENTRES, towns: region.towns, edges: region.edges, ...city, warp, inPark };
  return cached;
}
