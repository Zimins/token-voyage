// 동네를 이루는 것들을 조립한다: 나무, 가로등, 이웃집, 길, 공원. home · street 레이어가 함께 쓴다 (같은 배치, 같은 모양).
// 단위 m (레이어가 안쪽 그룹의 scale 로 자기 단위에 맞춘다). 빛은 꼭짓점 색에 굽는다: 저녁 하늘빛이 남은 지붕, 창과 가로등의 호박색.
// 모음(S): ground 바닥의 면 · solid 깊이를 쓰는 단단한 면(이웃집) · shell 반투명 면 · glow 더하는 빛 · lines 선 · leaves 잎(점) · lights 불빛(점)
import { HUMAN } from '../data/world.js';
import { rng, hash01 } from '../util/rng.js';
import { FaceSet, LineSet, PointSet, createXf, rgb } from './desk.build.js';
import { GRID, LOT } from './street.plan.js';

export const F = HUMAN.floorY;                       // 땅의 높이
export const PAL = Object.freeze({
  warm: rgb('#ffb45e'), warmHot: rgb('#ffe2b8'),
  line: rgb('#5f6d87'), lineSoft: rgb('#39424f'), lineFaint: rgb('#222833'),
  wall: [0.013, 0.015, 0.021], roof: [0.019, 0.023, 0.037], road: [0.0058, 0.0064, 0.0088],
  leaf: rgb('#6f9c7a'), leafDark: rgb('#1e3327'), trunk: rgb('#4a4037'), lawn: [0.0034, 0.0082, 0.005], hedge: [0.01, 0.026, 0.016],
  water: [0.014, 0.036, 0.062], path: rgb('#7a8291'),
});
const SKY = [-0.64, 0.64, 0.426];                    // scene/kit.js 의 LIGHT_DIR 과 같은 방향 (다른 레이어의 음영과 맞춘다)
const TAU = Math.PI * 2;

// 레이어 하나가 쓰는 모음들. xf 는 모두가 함께 쓰는 변환 스택이다.
export function createSets() {
  const xf = createXf();
  return { xf, ground: new FaceSet(xf), solid: new FaceSet(xf), shell: new FaceSet(xf), glow: new FaceSet(xf), lines: new LineSet(xf), leaves: new PointSet(xf), lights: new PointSet(xf) };
}

// 조립 문맥. dim(x, z) → 0..1 은 멀어질수록 어둠에 잠기게 하는 배율(없으면 1), lamps 는 잎에 호박색을 묻힐 가로등들.
//   lightsDim = 불빛(창·가로등)도 함께 어두워지는가. false 면 모양만 어둠에 잠기고 불빛은 남는다 (멀리 보이는 동네)
export function createContext(S, { dim = null, lamps = [], lightsDim = true } = {}) {
  const k = (x, z) => (dim ? dim(x, z) : 1);
  return {
    S, lamps, dimAt: k, lightAt: lightsDim ? k : () => 1,
    // 한 가지 색 (a = 투명도)
    flat: (c, a = 1) => (x, y, z, nx, ny, nz, out) => { const d = k(x, z); out[0] = c[0] * d; out[1] = c[1] * d; out[2] = c[2] * d; out[3] = a; },
    // 높이에 따라 투명도가 변하는 색: y0 에서 a0, y1 에서 a1
    rise: (c, y0, a0, y1, a1) => (x, y, z, nx, ny, nz, out) => { const d = k(x, z), t = Math.min(1, Math.max(0, (y - y0) / (y1 - y0))); out[0] = c[0] * d; out[1] = c[1] * d; out[2] = c[2] * d; out[3] = a0 + (a1 - a0) * t; },
    // 하늘빛을 받는 단단한 면: 법선에 따라 밝기가 달라진다
    sky: (c, lo = 0.38) => (x, y, z, nx, ny, nz, out) => { const d = k(x, z) * (lo + (1 - lo) * Math.max(0, nx * SKY[0] + ny * SKY[1] + nz * SKY[2])); out[0] = c[0] * d; out[1] = c[1] * d; out[2] = c[2] * d; out[3] = 1; },
  };
}

// 바닥에 떨어진 둥근 빛 (더하는 빛)
export function addPool(ctx, x, z, r, c, peak, y = F + 0.02) {
  const { S } = ctx, d = ctx.lightAt(x, z);
  if (d <= 0.01) return;
  S.xf.push().move(x, y, z);
  S.glow.disc(r, 0, 18, (px, py, pz, nx, ny, nz, out) => { const t = Math.min(1, Math.hypot(px - x, pz - z) / r); out[0] = c[0] * d; out[1] = c[1] * d; out[2] = c[2] * d; out[3] = peak * (1 - t) ** 2; }, { rings: 3 });
  S.xf.pop();
}

// 정이십면체: 잎 뭉치의 둥근 덩어리
const PHI = (1 + Math.sqrt(5)) / 2, ICO_N = Math.hypot(1, PHI);
const ICO_V = [[-1, PHI, 0], [1, PHI, 0], [-1, -PHI, 0], [1, -PHI, 0], [0, -1, PHI], [0, 1, PHI], [0, -1, -PHI], [0, 1, -PHI], [PHI, 0, -1], [PHI, 0, 1], [-PHI, 0, -1], [-PHI, 0, 1]].map((v) => v.map((c) => c / ICO_N));
const ICO_I = [0, 11, 5, 0, 5, 1, 0, 1, 7, 0, 7, 10, 0, 10, 11, 1, 5, 9, 5, 11, 4, 11, 10, 2, 10, 7, 6, 7, 1, 8, 3, 9, 4, 3, 4, 2, 3, 2, 6, 3, 6, 8, 3, 8, 9, 4, 9, 5, 2, 4, 11, 6, 2, 10, 8, 6, 7, 9, 8, 1];

// 나무: 줄기와 가지는 선, 잎은 가지 끝마다 뭉친 점. blobs 면 뭉치마다 어둡고 반투명한 덩어리를 깔아 가까이서도 나무가 비어 보이지 않게 한다.
// blobs 가 'canopy' 면 수관 전체를 덩어리 하나로 그린다 (멀리 있는 나무).
// 위쪽은 하늘빛을 받아 밝고, 가로등 쪽은 호박색이 묻는다.
export function addTree(ctx, t, leaves, { branches = true, blobs = false } = {}) {
  const { S } = ctx, d = ctx.dimAt(t.x, t.z);
  if (d <= 0.01) return;
  const rand = rng(t.key * 7 + 13), top = F + t.h, ry = t.r * 0.84, cy = top - ry, fork = cy - ry * 0.62;
  const near = ctx.lamps.filter((l) => Math.hypot(l.x - t.x, l.z - t.z) < t.r + 11);
  const warmAt = (px, py, pz, ox, oy, oz) => {
    let warm = 0;
    for (const l of near) {
      const vx = l.x - px, vy = F + (l.park ? 3.4 : 5.8) - py, vz = l.z - pz, dd = vx * vx + vy * vy + vz * vz;
      warm += (9 * Math.max(0, (ox * vx + oy * vy + oz * vz) / Math.sqrt(dd))) / (dd + 6);
    }
    return Math.min(0.75, warm);
  };
  // 잎 뭉치의 중심들: 수관(타원체)의 위쪽 3/4 에 고르게
  const count = Math.max(4, Math.min(20, Math.round(leaves / 22))), clumps = [];
  for (let i = 0; i < count; i++) {
    const v = rand.sphere([0, 0, 0]);
    if (v[1] < -0.3) v[1] = -v[1] * 0.5;
    const rad = 0.42 + 0.46 * Math.sqrt(rand());
    clumps.push({ x: t.x + v[0] * t.r * rad, y: cy + v[1] * ry * rad, z: t.z + v[2] * t.r * rad, spread: t.r * (0.2 + 0.12 * rand()), tone: 0.75 + 0.5 * rand() });
  }
  if (branches) {
    const bark = ctx.flat(PAL.trunk, 0.75), twig = ctx.flat(PAL.trunk, 0.45);
    S.lines.seg(t.x, F, t.z, t.x, fork, t.z, bark);
    for (let i = 0; i < Math.min(count, leaves > 60 ? 9 : 5); i++) {
      const c = clumps[i], mx = t.x + (c.x - t.x) * 0.45, mz = t.z + (c.z - t.z) * 0.45, my = fork + (c.y - fork) * 0.62;
      S.lines.seg(t.x, fork - rand() * ry * 0.25, t.z, mx, my, mz, bark); S.lines.seg(mx, my, mz, c.x, c.y, c.z, twig);
    }
  }
  const lumps = blobs === 'canopy' ? [{ x: t.x, y: cy, z: t.z, spread: t.r * 0.5, tone: 1 }] : blobs ? clumps : [];
  for (const c of lumps) {
    const sx = c.spread * 1.75, sy = c.spread * 1.4, base = S.shell.n, spin = rand() * 6.283, cs = Math.cos(spin), sn = Math.sin(spin);
    for (const v of ICO_V) {
      const nx = v[0] * cs + v[2] * sn, nz = -v[0] * sn + v[2] * cs, px = c.x + nx * sx, py = c.y + v[1] * sy, pz = c.z + nz * sx;
      const light = 0.1 + 0.5 * Math.max(0, nx * SKY[0] + v[1] * SKY[1] + nz * SKY[2]), warm = warmAt(px, py, pz, nx, v[1], nz);
      S.shell.vert(px, py, pz, nx, v[1], nz, (x, y, z, a, b, e, out) => {
        for (let k = 0; k < 3; k++) out[k] = d * ((PAL.leafDark[k] + (PAL.leaf[k] - PAL.leafDark[k]) * light * 0.5) * c.tone + PAL.warm[k] * warm * 0.22);
        out[3] = 0.5;
      });
    }
    for (const i of ICO_I) S.shell.idx.push(base + i);
  }
  for (let i = 0; i < leaves; i++) {
    const c = clumps[i % count];
    let px, py, pz;
    if (blobs === true) { const v = rand.sphere([0, 0, 0]), k = c.spread * (1.55 + 0.4 * rand()); px = c.x + v[0] * k; py = c.y + v[1] * k * 0.8; pz = c.z + v[2] * k; } // 덩어리의 겉에
    else { px = c.x + rand.normal() * c.spread; py = c.y + rand.normal() * c.spread * 0.8; pz = c.z + rand.normal() * c.spread; }
    let ox = px - t.x, oy = (py - cy) * 1.2, oz = pz - t.z;                           // 수관의 중심에서 바깥쪽
    const on = Math.hypot(ox, oy, oz) || 1; ox /= on; oy /= on; oz /= on;
    const sky = 0.14 + 0.86 * Math.max(0, ox * SKY[0] + oy * SKY[1] + oz * SKY[2]) ** 1.1, hue = c.tone * (0.85 + 0.3 * rand()), warm = warmAt(px, py, pz, ox, oy, oz);
    S.leaves.pt(px, py, pz, (x, y, z, nx, ny, nz, out) => {
      for (let k = 0; k < 3; k++) out[k] = d * ((PAL.leafDark[k] + (PAL.leaf[k] - PAL.leafDark[k]) * sky) * hue + PAL.warm[k] * warm * 0.8);
      out[3] = 1;
    });
  }
}

// 가로등. lod 'full' = 기둥·팔·바닥의 빛·불빛, 'point' = 불빛만. 공원의 등은 낮고 팔이 없다.
export function addLamp(ctx, l, lod = 'full') {
  const { S } = ctx, d = ctx.lightAt(l.x, l.z);
  if (d <= 0.01) return;
  const h = l.park ? 3.4 : 5.9, ax = l.park ? 0 : (l.ax ?? 0) * 1.3, az = l.park ? 0 : (l.az ?? 0) * 1.3;
  const light = (x, y, z, nx, ny, nz, out) => { out[0] = PAL.warmHot[0] * d; out[1] = PAL.warmHot[1] * d; out[2] = PAL.warmHot[2] * d; out[3] = 1; };
  S.lights.pt(l.x + ax, F + h, l.z + az, light);
  if (lod !== 'full') return;
  const pole = ctx.flat(PAL.lineSoft, 0.9);
  S.lines.seg(l.x, F, l.z, l.x, F + h, l.z, pole);
  if (!l.park) S.lines.seg(l.x, F + h, l.z, l.x + ax, F + h - 0.1, l.z + az, pole);
  addPool(ctx, l.x + ax * 1.6, l.z + az * 1.6, l.park ? 6 : 10.5, PAL.warm, l.park ? 0.24 : 0.26);
}

// 이웃집: 박공지붕을 얹은 상자. 벽과 지붕은 어둡고 단단하다(깊이를 쓴다). 불 켜진 창은 호박색 사각형이다.
//   quads = 창을 사각형으로 그릴지 (가까운 집), points = 창마다 넣을 점 모음 (멀리서도 불빛이 보이게)
//   lot = 대지의 경계(낮은 울타리)를 옅은 선으로 그릴지
export function addHouse(ctx, h, { quads = true, points = null, spill = true, lot = false } = {}) {
  const { S } = ctx, xf = S.xf, shape = ctx.dimAt(h.x, h.z), d = ctx.lightAt(h.x, h.z), solid = shape > 0.01;
  if (!solid && d <= 0.01) return;
  if (lot && solid && h.lot) { const q = h.lot, y = F + 0.5, i = 0.5; S.lines.poly([q.x0 + i, y, q.z0 + i, q.x0 + LOT.w - i, y, q.z0 + i, q.x0 + LOT.w - i, y, q.z0 + LOT.d - i, q.x0 + i, y, q.z0 + LOT.d - i], ctx.flat(PAL.leaf, 0.13), true); }
  const along = h.ridge === 'x', a = (along ? h.w : h.d) / 2, b = (along ? h.d : h.w) / 2;     // a = 용마루 방향의 반 길이, b = 그와 직각
  const y1 = F + h.wallH, yr = y1 + h.rise, ov = 0.45, og = 0.3, ye = y1 - (ov * h.rise) / b;
  const tone = 0.82 + h.tone * 0.36, wall = ctx.sky([PAL.wall[0] * tone, PAL.wall[1] * tone, PAL.wall[2] * tone]), roof = ctx.sky(PAL.roof, 0.3);
  const edge = ctx.flat(PAL.line, 0.5), soft = ctx.flat(PAL.lineSoft, 0.8);
  xf.push().move(h.x, 0, h.z);
  if (!along) xf.rotY(Math.PI / 2);
  if (solid) {
  // 벽 네 면과 박공
  S.solid.quad([-a, F, b], [a, F, b], [a, y1, b], [-a, y1, b], wall); S.solid.quad([a, F, -b], [-a, F, -b], [-a, y1, -b], [a, y1, -b], wall);
  S.solid.quad([a, F, b], [a, F, -b], [a, y1, -b], [a, y1, b], wall); S.solid.quad([-a, F, -b], [-a, F, b], [-a, y1, b], [-a, y1, -b], wall);
  S.solid.tri([a, y1, b], [a, y1, -b], [a, yr, 0], wall); S.solid.tri([-a, y1, -b], [-a, y1, b], [-a, yr, 0], wall);
  // 지붕 두 면
  S.solid.quad([-a - og, ye, b + ov], [a + og, ye, b + ov], [a + og, yr, 0], [-a - og, yr, 0], roof);
  S.solid.quad([a + og, ye, -b - ov], [-a - og, ye, -b - ov], [-a - og, yr, 0], [a + og, yr, 0], roof);
  // 윤곽선
  S.lines.seg(-a - og, yr, 0, a + og, yr, 0, edge);
  for (const s of [-1, 1]) {
    S.lines.seg(-a - og, ye, s * (b + ov), a + og, ye, s * (b + ov), edge);
    for (const e of [-1, 1]) { S.lines.seg(e * (a + og), ye, s * (b + ov), e * (a + og), yr, 0, edge); S.lines.seg(e * a, F, s * b, e * a, y1, s * b, soft); }
    S.lines.seg(-a, F, s * b, a, F, s * b, soft);
  }
  for (const e of [-1, 1]) S.lines.seg(e * a, F, -b, e * a, F, b, soft);
  }
  // 창: 긴 벽에는 2.6 m 마다, 박공벽에는 가운데 하나. 저녁이라 절반쯤 불이 켜져 있다
  const lit = (i) => hash01(h.key * 64 + i, 201) < 0.52;
  const glass = (k) => (x, y, z, nx, ny, nz, out) => { const m = k * 0.45; out[0] = (PAL.warm[0] + (PAL.warmHot[0] - PAL.warm[0]) * m) * d; out[1] = (PAL.warm[1] + (PAL.warmHot[1] - PAL.warm[1]) * m) * d; out[2] = (PAL.warm[2] + (PAL.warmHot[2] - PAL.warm[2]) * m) * d; out[3] = 0.42 + 0.4 * k; };
  let slot = 0;
  const windowAt = (u, side, gable, level) => {
    const i = slot++;
    if (!lit(i)) return;
    const k = hash01(h.key * 64 + i, 202), v0 = F + 0.95 + level * 2.7, v1 = v0 + 1.15, hw = 0.62, off = 0.07;
    const P = gable ? (uu, vv, o) => [side * (a + o), vv, uu] : (uu, vv, o) => [uu, vv, side * (b + o)];
    if (quads) {
      const q = [P(u - hw, v0, off), P(u + hw, v0, off), P(u + hw, v1, off), P(u - hw, v1, off)];
      if ((gable ? -side : side) > 0) S.glow.quad(q[0], q[1], q[2], q[3], glass(k)); else S.glow.quad(q[1], q[0], q[3], q[2], glass(k));
      if (spill && level === 0) { // 창 아래 땅에 번진 빛
        const g0 = P(u - hw, F + 0.03, off), g1 = P(u + hw, F + 0.03, off), g2 = P(u + hw + 0.9, F + 0.03, 2.6), g3 = P(u - hw - 0.9, F + 0.03, 2.6);
        const fall = (x, y, z, nx, ny, nz, out) => { out[0] = PAL.warm[0] * d; out[1] = PAL.warm[1] * d; out[2] = PAL.warm[2] * d; out[3] = 0; };
        const hot = (x, y, z, nx, ny, nz, out) => { out[0] = PAL.warm[0] * d; out[1] = PAL.warm[1] * d; out[2] = PAL.warm[2] * d; out[3] = 0.11; };
        const n = S.glow.n, flip = (gable ? -side : side) > 0;
        S.glow.vert(g0[0], g0[1], g0[2], 0, 1, 0, hot); S.glow.vert(g1[0], g1[1], g1[2], 0, 1, 0, hot); S.glow.vert(g2[0], g2[1], g2[2], 0, 1, 0, fall); S.glow.vert(g3[0], g3[1], g3[2], 0, 1, 0, fall);
        if (flip) S.glow.idx.push(n, n + 2, n + 1, n, n + 3, n + 2); else S.glow.idx.push(n, n + 1, n + 2, n, n + 2, n + 3); // 위를 보게
      }
    }
    if (points) { const c = P(u, (v0 + v1) / 2, off + 0.05), m = (0.55 + 0.4 * k) * d; points.pt(c[0], c[1], c[2], (x, y, z, nx, ny, nz, out) => { out[0] = PAL.warm[0] * m; out[1] = PAL.warm[1] * m; out[2] = PAL.warm[2] * m; out[3] = 1; }); }
  };
  for (let level = 0; level < h.storeys; level++) {
    for (const side of [-1, 1]) {
      for (let u = -a + 1.6; u <= a - 1.6; u += 2.6) windowAt(u, side, false, level);
      windowAt(0, side, true, level);
    }
  }
  xf.pop();
  // 차고: 납작한 상자
  if (h.annex && solid) {
    const g = h.annex;
    S.solid.box(g.x, F + g.h / 2, g.z, g.w, g.h, g.d, ctx.sky(PAL.wall, 0.4), { skip: '-y' });
    S.lines.box(g.x, F + g.h / 2, g.z, g.w, g.h, g.d, soft, { skip: '-y' });
  }
}

// 블록 하나의 길: 남쪽과 동쪽 길의 바닥, 블록을 두른 연석과 보도, 길 가운데의 점선.
//   detail = 점선과 보도 안쪽 선까지 그릴지
export function addBlockRoads(ctx, b, { detail = true } = {}) {
  const { S } = ctx, d = ctx.dimAt((b.x0 + b.x1) / 2, (b.z0 + b.z1) / 2);
  if (d <= 0.01) return;
  const kx = GRID.vergeX - GRID.carriage / 2, kz = GRID.vergeZ - GRID.carriage / 2, y = F + 0.004;
  const X0 = b.x0 - kx, X1 = b.x1 + kx, Z0 = b.z0 - kz, Z1 = b.z1 + kz;                          // 연석(차도의 가장자리)
  const road = ctx.flat(PAL.road, 1), kerb = ctx.flat(PAL.lineSoft, 0.85), walk = ctx.flat(PAL.lineFaint, 0.9), dash = ctx.flat(PAL.line, 0.32);
  // 차도: 남쪽 길(모퉁이 포함)과 동쪽 길
  S.ground.quad([X0, y, Z1 + GRID.carriage], [X1 + GRID.carriage, y, Z1 + GRID.carriage], [X1 + GRID.carriage, y, Z1], [X0, y, Z1], road, 6, 1);
  S.ground.quad([X1, y, Z1], [X1 + GRID.carriage, y, Z1], [X1 + GRID.carriage, y, Z0], [X1, y, Z0], road, 1, 3);
  // 연석: 모서리를 둥글린 사각형
  const r = 3.5, pts = [];
  for (const [cx, cz, a0] of [[X1 - r, Z1 - r, 0], [X0 + r, Z1 - r, 0.25], [X0 + r, Z0 + r, 0.5], [X1 - r, Z0 + r, 0.75]]) for (let i = 0; i <= 4; i++) { const a = (a0 + i / 16) * TAU; pts.push(cx + Math.cos(a) * r, y, cz + Math.sin(a) * r); }
  S.lines.poly(pts, kerb, true, 3);
  if (!detail) return;
  const w = GRID.walk, inner = [X0 + w, y, Z0 + w, X1 - w, y, Z0 + w, X1 - w, y, Z1 - w, X0 + w, y, Z1 - w];
  S.lines.poly(inner, walk, true, 4);
  const zc = b.z1 + GRID.vergeZ, xc = b.x1 + GRID.vergeX;
  for (let x = b.x0 - GRID.vergeX + 4; x < b.x1 + GRID.vergeX - 6; x += 9) S.lines.seg(x, y, zc, x + 3, y, zc, dash);
  for (let z = b.z0 - GRID.vergeZ + 6; z < b.z1 + GRID.vergeZ - 6; z += 9) S.lines.seg(xc, y, z, xc, y, z + 3, dash);
}

// 공원: 울타리, 구불구불한 길, 연못, 나무, 등, 긴 의자. leaves = 나무 한 그루의 잎 수
export function addPark(ctx, park, { leaves = 120, lod = 'full', blobs = false } = {}) {
  const { S } = ctx, y = F + 0.006;
  // 풀밭
  S.ground.quad([park.x0, y, park.z1], [park.x1, y, park.z1], [park.x1, y, park.z0], [park.x0, y, park.z0], ctx.flat(PAL.lawn, 0.9), 8, 6);
  // 울타리: 낮은 가로대 두 줄. 문 자리는 비운다
  const rail = ctx.flat(PAL.lineSoft, 0.9), post = ctx.flat(PAL.lineSoft, 0.6);
  const fence = (ax, az, bx, bz) => {
    const len = Math.hypot(bx - ax, bz - az), n = Math.max(1, Math.round(len / 4));
    for (const h of [0.45, 0.95]) S.lines.seg(ax, F + h, az, bx, F + h, bz, rail, n);
    if (lod === 'full') for (let i = 0; i <= n; i++) { const t = i / n; S.lines.seg(ax + (bx - ax) * t, F, az + (bz - az) * t, ax + (bx - ax) * t, F + 1.05, az + (bz - az) * t, post); }
  };
  const gate = 1.4, midX = park.paths[1][0][0], endX = park.paths[1][park.paths[1].length - 1][0];
  fence(park.x0, park.z0, park.x0, -gate); fence(park.x0, gate, park.x0, park.z1);
  fence(park.x1, park.z0, park.x1, -gate); fence(park.x1, gate, park.x1, park.z1);
  fence(park.x0, park.z1, midX - gate, park.z1); fence(midX + gate, park.z1, park.x1, park.z1);
  fence(park.x0, park.z0, endX - gate, park.z0); fence(endX + gate, park.z0, park.x1, park.z0);
  // 길: 양쪽 가장자리 선과 옅은 바닥
  const sand = ctx.flat([0.024, 0.022, 0.019], 0.9), side = ctx.flat(PAL.path, 0.42);
  for (const path of park.paths) {
    const L = [], R = [];
    for (let i = 0; i < path.length; i++) {
      const p = path[i], q = path[Math.min(path.length - 1, i + 1)], o = path[Math.max(0, i - 1)], dx = q[0] - o[0], dz = q[1] - o[1], n = Math.hypot(dx, dz) || 1;
      L.push(p[0] - (dz / n) * 0.95, y + 0.004, p[1] + (dx / n) * 0.95); R.push(p[0] + (dz / n) * 0.95, y + 0.004, p[1] - (dx / n) * 0.95);
    }
    for (let i = 0; i < path.length - 1; i++) {
      const k = i * 3, a = [L[k], L[k + 1], L[k + 2]], b2 = [L[k + 3], L[k + 4], L[k + 5]], c = [R[k + 3], R[k + 4], R[k + 5]], e = [R[k], R[k + 1], R[k + 2]];
      S.ground.quad(a, b2, c, e, sand); S.ground.quad(e, c, b2, a, sand);
    }
    S.lines.poly(L, side); S.lines.poly(R, side);
  }
  // 연못: 하늘빛이 남은 물과 물가, 잔물결 몇 줄
  const pond = park.pond, water = (x, yy, z, nx, ny, nz, out) => { const t = Math.hypot((x - pond.x) / pond.rx, (z - pond.z) / pond.rz), k = 1.25 - 0.55 * t; out[0] = PAL.water[0] * k; out[1] = PAL.water[1] * k; out[2] = PAL.water[2] * k; out[3] = 0.95; };
  S.xf.push().move(pond.x, y + 0.006, pond.z).scale(pond.rx, 1, pond.rz);
  S.ground.disc(1, 0, 40, water, { rings: 3 });
  S.lines.circle(1, 0.004, 56, ctx.flat(rgb('#55708c'), 0.75));
  const rand = rng('park-pond');
  for (let i = 0; i < 9; i++) { const a = rand() * TAU, rr = Math.sqrt(rand()) * 0.78, cx = Math.cos(a) * rr, cz = Math.sin(a) * rr, len = 0.08 + rand() * 0.16; S.lines.seg(cx - len, 0.006, cz, cx + len, 0.006, cz, ctx.flat(rgb('#7da2c4'), 0.35)); }
  S.xf.pop();
  for (const t of park.trees) addTree(ctx, t, leaves, { branches: lod === 'full', blobs });
  for (const l of park.lamps) addLamp(ctx, l, lod);
  if (lod !== 'full') return;
  for (const bench of park.benches) {
    S.xf.push().move(bench.x, F, bench.z).rotY(bench.rot);
    S.lines.box(0, 0.42, 0, 1.7, 0.06, 0.5, ctx.flat(PAL.line, 0.55)); S.lines.box(0, 0.72, -0.25, 1.7, 0.5, 0.05, ctx.flat(PAL.line, 0.4), { skip: '-y' });
    for (const s of [-0.7, 0.7]) S.lines.seg(s, 0, 0, s, 0.42, 0, ctx.flat(PAL.lineSoft, 0.8));
    S.xf.pop();
  }
}
