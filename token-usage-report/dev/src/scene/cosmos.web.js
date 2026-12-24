// 우주 레이어의 점을 만드는 순수 계산 (three 없이 node 에서 시험한다): 작은 은하들, 가까운 은하들의 판, 거대 구조의 그물, 가장 먼 빛의 껍질.
// 모두 씨앗으로 정해진다. 점은 galaxy.cloud.js 의 cloud 에 쌓는다(자리 · 색 · 지름 · 보이는 배율).
import { rng } from '../util/rng.js';

const TAU = Math.PI * 2;
const WARM = [1.0, 0.86, 0.7], PALE = [0.86, 0.86, 1.0], LILAC = [0.74, 0.76, 1.0], EMBER = [1.0, 0.56, 0.3];
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const unit = (a) => { const l = Math.hypot(a[0], a[1], a[2]) || 1; return [a[0] / l, a[1] / l, a[2] / l]; };

// 하늘에서 본 기울기로 은하 원반의 틀을 만든다: dir = 우리에게서 은하로 가는 방향, north = 하늘의 북(적도 북극) 방향.
// 결과는 galaxy.model.js 의 틀과 같은 모양 { origin, ea(장축), eb, en(법선), scale(반경) }.
export function tiltedFrame(dir, north, dist, radius, inclDeg, paDeg) {
  const d = unit(dir), n0 = unit([north[0] - dot(north, d) * d[0], north[1] - dot(north, d) * d[1], north[2] - dot(north, d) * d[2]]);
  const east = unit(cross(north, d)), pa = (paDeg * Math.PI) / 180, i = (inclDeg * Math.PI) / 180;
  const major = unit([Math.cos(pa) * n0[0] + Math.sin(pa) * east[0], Math.cos(pa) * n0[1] + Math.sin(pa) * east[1], Math.cos(pa) * n0[2] + Math.sin(pa) * east[2]]);
  const minor = cross(d, major);
  const en = unit([Math.cos(i) * d[0] + Math.sin(i) * minor[0], Math.cos(i) * d[1] + Math.sin(i) * minor[1], Math.cos(i) * d[2] + Math.sin(i) * minor[2]]);
  return { origin: [d[0] * dist, d[1] * dist, d[2] * dist], ea: major, eb: cross(en, major), en, scale: radius };
}
const place = (f, a, b, z, out) => {
  out[0] = f.origin[0] + f.scale * (a * f.ea[0] + b * f.eb[0] + z * f.en[0]);
  out[1] = f.origin[1] + f.scale * (a * f.ea[1] + b * f.eb[1] + z * f.en[1]);
  out[2] = f.origin[2] + f.scale * (a * f.ea[2] + b * f.eb[2] + z * f.en[2]);
  return out;
};

// 작은 나선은하 / 불규칙은하. frame.scale = 은하의 반경. 마지막에 은하 전체를 대신하는 점 하나를 둔다(멀어지면 이 점만 남는다).
export function buildGalaxy(cloud, frame, { seed, kind = 'spiral', count = 400, to = 99, from = -99, pitchDeg = 16 } = {}) {
  const rand = rng(seed), p = [0, 0, 0], R = frame.scale, tan = Math.tan((pitchDeg * Math.PI) / 180);
  const light = kind === 'spiral' ? 0.62 : 1;           // 별이 많은 나선은하는 작게 보일 때 흰 덩어리로 타지 않게 낱낱의 빛을 줄인다
  for (let i = 0; i < count; i++) {
    const u = rand();
    let a, b, z, col, alpha;
    if (kind === 'spiral') {
      if (u < 0.2) {                                   // 팽대부
        const r = Math.abs(rand.normal()) * 0.09, th = rand() * TAU;
        a = r * Math.cos(th); b = r * Math.sin(th); z = rand.normal() * 0.05; col = WARM; alpha = 0.55;
      } else {                                         // 두 갈래 나선팔과 팔 사이의 별
        const r = Math.min(1.05, 0.12 - 0.3 * Math.log(1 - rand() * 0.95)), onArm = u < 0.78;
        const th = Math.log(r / 0.12) / tan + (rand() < 0.5 ? 0 : Math.PI) + rand.normal() * (onArm ? 0.2 : 1.2);
        a = r * Math.cos(th); b = r * Math.sin(th); z = rand.normal() * 0.02; col = onArm ? LILAC : PALE; alpha = onArm ? 0.5 : 0.3;
      }
    } else {                                           // 막대가 있는 불규칙은하 (마젤란 은하)
      const bar = u < 0.4;
      a = rand.normal() * (bar ? 0.36 : 0.5); b = rand.normal() * (bar ? 0.11 : 0.42); z = rand.normal() * 0.1;
      if (!bar && rand() < 0.3) { a += 0.3; b += 0.25; } // 한쪽으로 치우친 별 탄생 영역
      col = bar ? WARM : LILAC; alpha = bar ? 0.5 : 0.36;
    }
    place(frame, a, b, z, p);
    cloud.add(p[0], p[1], p[2], col[0], col[1], col[2], Math.min(1, alpha * light * (0.8 + rand() * 0.6)), R * (0.07 + 0.16 * rand() ** 2), from, to, rand());
  }
  cloud.add(frame.origin[0], frame.origin[1], frame.origin[2], 1.0, 0.92, 0.82, 0.85 * light, R * 1.1, from, 99, rand());
  return cloud;
}

// 왜소은하들: 큰 은하 둘(중심 a, b) 둘레와 그 사이에 흩어진 작은 점. 자리는 절차적으로 만든 것이다(실제 목록이 아니다).
export function buildDwarfs(cloud, hosts, { seed, count = 54, spread = 0.0035, size = 0.00004, from = -99, to = 99 } = {}) {
  const rand = rng(seed), c = [0, 0, 0];
  for (let i = 0; i < count; i++) {
    const host = hosts[i % hosts.length], r = spread * (0.12 + 1.6 * rand() ** 1.6) * (i % 5 === 4 ? 3.2 : 1);
    rand.sphere(c);
    cloud.add(host[0] + c[0] * r, host[1] + c[1] * r, host[2] + c[2] * r, 0.86 + 0.14 * rand(), 0.84, 0.82 + 0.18 * rand(), 0.55 + rand() * 0.35, size * (0.6 + 1.6 * rand() ** 2), from, to, 0.5 + 0.5 * rand());
  }
  return cloud;
}

// 가까운 은하들의 판: 초은하면을 따라 납작하게, 처녀자리 은하단 쪽으로 짙어진다. pole = 초은하면의 법선, toward = 은하단 중심(레이어 좌표).
export function buildSheet(cloud, { seed, pole, toward, radius, groups: groupCount = 46, count = 900, hole = 0, dot = radius * 0.004, pull: pullMax = 0.55, from = -99, to = 99, avoid = null, knots = null }) {
  const rand = rng(seed), n = unit(pole), ex = unit(cross(n, [0.31, 0.72, 0.62])), ey = cross(n, ex), groups = [];
  for (let g = 0; g < groupCount * 3 && groups.length < groupCount * 4; g++) { // 은하군: 판 위의 작은 무리들
    const r = radius * Math.sqrt(rand()) * 1.1, th = rand() * TAU, pull = rand() ** 2 * pullMax;
    const x = r * Math.cos(th), y = r * Math.sin(th), z = rand.normal() * radius * 0.06;
    const q = [x * ex[0] + y * ey[0] + z * n[0], x * ex[1] + y * ey[1] + z * n[1], x * ex[2] + y * ey[2] + z * n[2]];
    for (let k = 0; k < 3; k++) q[k] += (toward[k] - q[k]) * pull;
    if (avoid && Math.hypot(q[0] - avoid.pos[0], q[1] - avoid.pos[1], q[2] - avoid.pos[2]) < avoid.radius) continue;
    if (Math.hypot(q[0], q[1], q[2]) < hole) continue;         // 안쪽은 비워 둔다(더 가까운 겹이 따로 그린다)
    groups.push(q[0], q[1], q[2], radius * (0.012 + 0.03 * rand()));
    if (knots) knots.add(q[0], q[1], q[2], 0.9, 0.86, 1.0, 0.1 + 0.1 * rand(), dot * 5, from, to, 0.6); // 은하군마다 옅은 빛
  }
  for (let i = 0; i < count; i++) {
    const g = rand.int(groups.length / 4) * 4, s = groups[g + 3] * (rand() < 0.75 ? 1 : 3.5);
    const x = groups[g] + rand.normal() * s, y = groups[g + 1] + rand.normal() * s, z = groups[g + 2] + rand.normal() * s;
    const warm = rand() < 0.3, col = warm ? WARM : rand() < 0.5 ? PALE : LILAC, bright = rand() ** 3;
    cloud.add(x, y, z, col[0], col[1], col[2], 0.4 + bright * 0.5, dot * (0.75 + bright * 2.2), from, to, rand());
  }
  return cloud;
}
// 은하단: 둥근 무리. 가운데는 늙은 타원은하들의 따뜻한 색.
export function buildCluster(cloud, pos, size, { seed, count = 120, dot = size * 0.06, from = -99, to = 99, alpha = 1, knots = null } = {}) {
  const rand = rng(seed), c = [0, 0, 0];
  for (let i = 0; i < count; i++) {
    rand.sphere(c);
    const r = size * Math.abs(rand.normal()) * (0.35 + 0.65 * rand()), core = r < size * 0.4, col = core ? WARM : PALE, bright = rand() ** 3;
    cloud.add(pos[0] + c[0] * r, pos[1] + c[1] * r, pos[2] + c[2] * r, col[0], col[1], col[2], Math.min(1, (0.42 + bright * 0.5) * alpha), dot * (0.8 + bright * 2.2), from, to, rand());
  }
  (knots ?? cloud).add(pos[0], pos[1], pos[2], WARM[0], WARM[1], WARM[2], 0.3 * alpha, dot * 8, from, to, 1); // 은하단 전체의 부드러운 빛
  return cloud;
}

// 거대 구조의 그물: 마디(은하단)를 흩뿌리고, 가까운 마디끼리 휜 필라멘트로 잇는다. 필라멘트는 옅은 실(선)과 그 둘레에 흩어진 은하 무리(점)다.
//   radius = 채우는 반경 · cell = 그물눈 · dot = 점의 기본 지름(그 겹을 보는 배율에서 2 px 쯤이 되게 준다)
//   fixed = 꼭 들어가야 하는 마디 [{ pos, weight }] · voids = 비워 둘 곳 [{ pos, radius }] · inner = 이 반경 안에는 절차적 마디를 두지 않는다
//   knots = 마디의 부드러운 빛을 쌓을 cloud (없으면 cloud 에 함께 쌓는다) · threads = 실의 선분을 쌓을 cloud (두 점이 한 선분)
//   rim = 바깥 가장자리에서 흐려지며 붉어지기 시작하는 반경의 몫(1 이면 끄기): 가장 먼 겹에만 쓴다
//   taper = 색은 그대로 두고 흐려지기 시작하는 반경의 몫(1 이면 끄기): 안쪽 겹의 가장자리가 공의 테두리로 보이지 않게 한다
//   link = 잇는 마디 사이의 최대 거리(그물눈의 배수) · bow = 필라멘트가 휘는 정도(길이의 몫) · thread = 실의 밝기
// 돌려주는 값: { nodes, edges } (시험과 통계용)
export function buildWeb(cloud, { seed, radius, cell, dot = cell * 0.006, from = -99, to = 99, fixed = [], voids = [], inner = 0, fill = 0.5, beads = 14, rim = 1, taper = 1, link = 2.1, bow: bowMax = 0.3, thread = 0.45, alpha = 1, threads = null, threadFrom = from, knots = null }) {
  const rand = rng(seed), nodes = [], grid = new Map(), n = Math.ceil(radius / cell);
  const key = (i, j, k) => (i + 512) * 1048576 + (j + 512) * 1024 + (k + 512);
  const inVoid = (x, y, z) => { for (const v of voids) if (Math.hypot(x - v.pos[0], y - v.pos[1], z - v.pos[2]) < v.radius) return true; return false; };
  const addNode = (x, y, z, weight) => {
    const id = nodes.length / 4, k = key(Math.floor(x / cell), Math.floor(y / cell), Math.floor(z / cell));
    nodes.push(x, y, z, weight);
    if (grid.has(k)) grid.get(k).push(id); else grid.set(k, [id]);
  };
  for (const f of fixed) addNode(f.pos[0], f.pos[1], f.pos[2], f.weight ?? 1);
  for (let i = -n; i < n; i++) for (let j = -n; j < n; j++) for (let k = -n; k < n; k++) {
    const x = (i + rand()) * cell, y = (j + rand()) * cell, z = (k + rand()) * cell, keep = rand() < fill, w = 0.35 + rand() ** 2.5 * 0.9;
    const r = Math.hypot(x, y, z);
    if (!keep || r > radius || r < inner || inVoid(x, y, z)) continue;
    addNode(x, y, z, w);
  }
  const count = nodes.length / 4, near = [], seen = new Set(), edges = [], c = [0, 0, 0], c2 = [0, 0, 0], col = [0, 0, 0];
  const edge = rim < 1 ? rim : taper;
  // 가장자리에서의 밝기(1 → 0). rim 은 곧게, taper 는 부드럽게 줄인다.
  const fade = (x, y, z) => {
    if (edge >= 1) return 1;
    const f = Math.min(1, Math.max(0, (1 - Math.hypot(x, y, z) / radius) / (1 - edge)));
    return rim < 1 ? f : f * f * (3 - 2 * f);
  };
  // rim: 가장자리로 갈수록 가장 먼 빛의 색에 가까워진다
  const tint = (base, f) => { const e = rim >= 1 ? 0 : (1 - f) * 0.8; for (let k = 0; k < 3; k++) col[k] = base[k] + (EMBER[k] - base[k]) * e; return col; };
  const add = (x, y, z, base, a, d) => {
    const f = fade(x, y, z);
    if (f <= 0.02) return;
    tint(base, f);
    cloud.add(x, y, z, col[0], col[1], col[2], Math.min(1, a * alpha * (rim < 1 ? 0.35 + 0.65 * f : f)), d, from, to, rand());
  };
  for (let a = 0; a < count; a++) {
    const ax = nodes[a * 4], ay = nodes[a * 4 + 1], az = nodes[a * 4 + 2], ci = Math.floor(ax / cell), cj = Math.floor(ay / cell), ck = Math.floor(az / cell);
    near.length = 0;
    for (let i = -2; i <= 2; i++) for (let j = -2; j <= 2; j++) for (let k = -2; k <= 2; k++) {
      const list = grid.get(key(ci + i, cj + j, ck + k));
      if (!list) continue;
      for (const b of list) if (b !== a) near.push(Math.hypot(nodes[b * 4] - ax, nodes[b * 4 + 1] - ay, nodes[b * 4 + 2] - az), b);
    }
    // 가장 가까운 둘(가끔 셋)과 잇는다
    const links = 2 + (rand() < 0.45 ? 1 : 0);
    for (let l = 0; l < links; l++) {
      let best = -1;
      for (let m = 0; m < near.length; m += 2) if (near[m] >= 0 && (best < 0 || near[m] < near[best])) best = m;
      if (best < 0 || near[best] > cell * link) break;
      const b = near[best + 1], id = a < b ? a * 65536 + b : b * 65536 + a;
      near[best] = -1;
      if (seen.has(id)) continue;
      seen.add(id); edges.push(a, b);
    }
  }
  const SEG = 9, prev = [0, 0, 0], cur = [0, 0, 0];
  for (let e = 0; e < edges.length; e += 2) {
    const a = edges[e] * 4, b = edges[e + 1] * 4, dx = nodes[b] - nodes[a], dy = nodes[b + 1] - nodes[a + 1], dz = nodes[b + 2] - nodes[a + 2];
    const len = Math.hypot(dx, dy, dz), steps = Math.max(5, Math.round((len / cell) * beads)), w = (nodes[a + 3] + nodes[b + 3]) / 2;
    rand.sphere(c); rand.sphere(c2);
    const bow = len * bowMax * (0.3 + 0.7 * rand()), sway = len * bowMax * 0.35 * rand();   // 필라멘트는 곧지 않다: 큰 휨 하나와 작은 굽이 하나
    const curve = (t, out) => {
      const k = Math.sin(Math.PI * t) * bow, k2 = Math.sin(2 * Math.PI * t) * sway;
      out[0] = nodes[a] + dx * t + c[0] * k + c2[0] * k2; out[1] = nodes[a + 1] + dy * t + c[1] * k + c2[1] * k2; out[2] = nodes[a + 2] + dz * t + c[2] * k + c2[2] * k2;
      return out;
    };
    if (threads) {
      const strength = (0.16 + 0.2 * rand()) * (0.6 + 0.5 * w) * thread * alpha;
      for (let s = 0; s <= SEG; s++) {
        curve(s / SEG, cur);
        if (s > 0) {
          const f0 = fade(prev[0], prev[1], prev[2]), f1 = fade(cur[0], cur[1], cur[2]);
          if (f0 > 0.02 || f1 > 0.02) {
            tint(LILAC, f0); threads.add(prev[0], prev[1], prev[2], col[0], col[1], col[2], strength * f0, 0, threadFrom, to, 0);
            tint(LILAC, f1); threads.add(cur[0], cur[1], cur[2], col[0], col[1], col[2], strength * f1, 0, threadFrom, to, 0);
          }
        }
        prev[0] = cur[0]; prev[1] = cur[1]; prev[2] = cur[2];
      }
    }
    let t = rand() * 0.04;
    for (let s = 0; s < steps; s++) {
      t += (0.3 + 1.4 * rand() ** 2) / steps;          // 고르지 않은 간격: 은하들이 뭉친다
      if (t >= 1) break;
      // 넷에 하나는 실에서 멀리 흩어진 옅은 은하: 필라멘트가 철사가 아니라 띠로 보이게 한다
      const loose = rand() < 0.26, sigma = cell * (loose ? 0.05 + 0.07 * rand() : 0.012 + 0.04 * rand() ** 3), bright = rand() ** 3, base = rand() < 0.22 ? WARM : rand() < 0.55 ? PALE : LILAC;
      curve(t, cur);
      add(cur[0] + rand.normal() * sigma, cur[1] + rand.normal() * sigma, cur[2] + rand.normal() * sigma,
        base, (loose ? 0.2 + bright * 0.3 : 0.3 + bright * 0.55) * (0.6 + 0.5 * w), dot * (0.75 + bright * 1.9));
    }
  }
  for (let a = 0; a < count; a++) {                     // 마디의 은하단: 은하 여럿과, 그 위에 얹는 부드러운 빛 하나
    const w = nodes[a * 4 + 3], m = Math.round(5 + 14 * w);
    for (let i = 0; i < m; i++) {
      rand.sphere(c);
      const r = cell * 0.045 * Math.abs(rand.normal()) * (0.5 + w), bright = rand() ** 2;
      add(nodes[a * 4] + c[0] * r, nodes[a * 4 + 1] + c[1] * r, nodes[a * 4 + 2] + c[2] * r, i < m * 0.55 ? WARM : PALE, 0.42 + bright * 0.5, dot * (0.9 + bright * 2.2) * (0.8 + 0.4 * w));
    }
    const f = fade(nodes[a * 4], nodes[a * 4 + 1], nodes[a * 4 + 2]);
    if (f > 0.02) { tint(WARM, f); (knots ?? cloud).add(nodes[a * 4], nodes[a * 4 + 1], nodes[a * 4 + 2], col[0], col[1], col[2], (0.2 + 0.2 * Math.min(1.5, w)) * f * alpha, dot * 7 * (0.7 + 0.5 * w), from, to, 1); }
  }
  return { nodes: count, edges: edges.length / 2 };
}

// 벽: 두 방향 사이의 호를 따라 늘어선 은하 무리 (슬론 장성). a, b = 양 끝의 자리.
export function buildWall(cloud, a, b, { seed, count = 420, thickness, dot = thickness * 0.07, from = -99, to = 99 }) {
  const rand = rng(seed), ra = Math.hypot(a[0], a[1], a[2]), rb = Math.hypot(b[0], b[1], b[2]);
  for (let i = 0; i < count; i++) {
    const t = rand(), x = a[0] + (b[0] - a[0]) * t, y = a[1] + (b[1] - a[1]) * t, z = a[2] + (b[2] - a[2]) * t;
    const l = Math.hypot(x, y, z), r = (ra + (rb - ra) * t) / l, s = thickness * (0.5 + Math.sin(Math.PI * t)), bright = rand() ** 3, col = rand() < 0.3 ? WARM : PALE;
    cloud.add(x * r + rand.normal() * s, y * r + rand.normal() * s * 1.6, z * r + rand.normal() * s, col[0], col[1], col[2], 0.36 + bright * 0.5, dot * (0.75 + bright * 2.0), from, to, rand());
  }
  return cloud;
}

// 가장 먼 빛의 껍질: 구면에 흩뿌린 점에 얼룩을 입힌다 — 우주배경복사의 온도 무늬를 본뜬 것(무늬 자체는 절차적이다).
// dot = 점의 기본 지름.
export function buildShell(cloud, radius, { seed, count = 12000, dot = radius * 0.005, from = -99, to = 99 }) {
  const rand = rng(seed), waves = [], c = [0, 0, 0];
  for (let i = 0; i < 11; i++) { rand.sphere(c); waves.push(c[0], c[1], c[2], 2.5 + rand() * 11, rand() * TAU); }
  for (let i = 0; i < count; i++) {
    rand.sphere(c);
    let v = 0;
    for (let w = 0; w < waves.length; w += 5) v += Math.sin((c[0] * waves[w] + c[1] * waves[w + 1] + c[2] * waves[w + 2]) * waves[w + 3] + waves[w + 4]);
    const m = 0.5 + 0.5 * Math.tanh(v * 0.6), r = radius * (1 + rand.normal() * 0.006), bright = rand() ** 2;
    cloud.add(c[0] * r, c[1] * r, c[2] * r, 1.0, 0.42 + 0.34 * m, 0.16 + 0.3 * m, 0.05 + 0.62 * m * m, dot * (0.7 + 1.5 * bright), from, to, rand());
  }
  return cloud;
}
