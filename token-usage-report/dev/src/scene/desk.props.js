// 책상 위의 물건들을 조립한다 (만들 때 한 번). 모든 치수는 미터, 빛은 desk.light.js 로 구워 넣는다.
// 그리는 순서(레이어가 renderOrder 로 정한다)와 깊이:
//   바닥의 빛 → 바닥 선 → 단단한 물체(다리·의자·스탠드·잔·책·화분: 깊이를 쓴다) → 납작한 것(상판·노트북 본체·공책: 깊이를 쓰지 않는다)
//   → 화면 → 글자 → 빛무리.  토큰 줄(reach)은 y = 0 을 지나는 띠라서, 그 띠와 겹치는 상판·노트북·바닥은 깊이를 쓰면 안 된다.
import { hash01, rng } from '../util/rng.js';
import { FaceSet, LineSet, createXf, flat, rgb } from './desk.build.js';
import { DESK, LAPTOP, LAMP, WARM, WARM_HOT, edge, lightAt, lit, screenPoint } from './desk.light.js';
import { GLYPH_COUNT, glyphUv } from './desk.glyphs.js';

export const INK = rgb('#bff3ff'), INK_GLOW = rgb('#35c9ff');
const EDGE = rgb('#414c60'), EDGE_SOFT = rgb('#2b3342'), EDGE_FLOOR = rgb('#1b2029');
const WOOD = [0.21, 0.14, 0.094], METAL = [0.16, 0.17, 0.19], METAL_DARK = [0.055, 0.058, 0.066], KEY = [0.03, 0.032, 0.036];
const CERAMIC = [0.5, 0.46, 0.41], COFFEE = [0.07, 0.035, 0.018], FABRIC = [0.075, 0.085, 0.11], FLOOR = [0.2, 0.15, 0.115];
const PAPER = [0.5, 0.47, 0.42], LEAF = rgb('#5f8f6a');
const L3 = [0, 0, 0], UV = [0, 0, 0, 0];

// 화면의 글: 줄마다 낱말(글자 묶음)을 흩어 놓는다. 마지막 STREAM_ROWS 줄은 "지금 찍히는 중"인 줄이다.
const COLS = 48, ROWS = 14, STREAM_ROWS = 4, CELL = 0.0058, CELL_H = 0.0087, ROW_PITCH = 0.0122, TEXT_X = -0.139, TEXT_TOP = 0.186;
export const CARET = Object.freeze({ w: CELL * 0.92, h: CELL_H * 1.12, drop: CELL_H * 1.06 });

// lite = 멀리서(home 레이어) 볼 때의 간추린 책상: 자판의 키, 화면의 글자, 김, 마루널 선을 뺀다. 나머지는 같은 모양이라 두 레이어가 겹쳐도 어긋나지 않는다.
export function buildDesk({ lite = false } = {}) {
  const xf = createXf();
  const S = {
    floorFill: new FaceSet(xf), floorLines: new LineSet(xf),
    solidFaces: new FaceSet(xf), solidLines: new LineSet(xf),
    flatFaces: new FaceSet(xf), flatLines: new LineSet(xf),
    screenFaces: new FaceSet(xf), screenLines: new LineSet(xf),
    glyphs: new FaceSet(xf, { uv: true }), glow: new FaceSet(xf),
    steam: new LineSet(xf), caret: new FaceSet(xf), lampHalo: new FaceSet(xf), originHalo: new FaceSet(xf),
  };
  const info = { staticQuads: 0, stream: null, mug: [-0.265, 0, 0.262] };
  floor(S, lite); frame(S); chair(S, xf); lamp(S, xf); mug(S, xf, info.mug, lite); books(S, xf); plant(S, xf);
  top(S); notebook(S, xf); mouse(S, xf); laptop(S, info, lite); screen(S, info, lite); halos(S, xf);
  return { sets: S, info };
}

// ── 바닥: 마루널 선과, 스탠드 불빛이 책상 너머로 떨어진 자리 (빛만 더한다)
function floor(S, lite) {
  const y = DESK.floor, cx = 0.1, cz = 0.25;
  const fade = (x, z) => { const r = Math.hypot(x - cx, (z - cz) * 1.1), t = Math.min(1, Math.max(0, (r - 1.1) / 1.5)); return 1 - t * t * (3 - 2 * t); };
  const fill = (x, yy, z, nx, ny, nz, out) => {
    lightAt(x, yy, z, 0, 1, 0, L3, 0);
    const a = fade(x, z);
    out[0] = FLOOR[0] * L3[0] * a * 0.2; out[1] = FLOOR[1] * L3[1] * a * 0.2; out[2] = FLOOR[2] * L3[2] * a * 0.2; out[3] = 1;
  };
  S.floorFill.quad([-1.9, y, 2.3], [2.3, y, 2.3], [2.3, y, -1.5], [-1.9, y, -1.5], fill, 60, 54);
  const line = (x, yy, z, nx, ny, nz, out) => {
    lightAt(x, yy, z, 0, 0, 0, L3, 0);
    for (let i = 0; i < 3; i++) out[i] = EDGE_FLOOR[i] + FLOOR[i] * L3[i] * 1.6;
    out[3] = fade(x, z);
  };
  if (lite) return;
  const rand = rng('desk-floor'), pitch = 0.14;
  for (let k = 0, z = -2.4; z <= 3.2; z += pitch, k++) {
    S.floorLines.seg(-2.7, y, z, 3.2, y, z, line, 48);
    for (let x = -2.7 + rand() * 1.6; x < 3.2; x += 0.9 + rand() * 1.5) S.floorLines.seg(x, y, z, x, y, z + pitch, line); // 널의 이음매
  }
}

// ── 책상 다리와 틀 (상판 아래)
function frame(S) {
  const top = -DESK.t, h = top - DESK.floor, leg = 0.04, face = lit(METAL_DARK), line = edge(EDGE_SOFT, { k: 0.5 });
  const xs = [DESK.x0 + 0.07, DESK.x1 - 0.07], zs = [DESK.z0 + 0.06, DESK.z1 - 0.06];
  for (const x of xs) for (const z of zs) {
    S.solidFaces.box(x, DESK.floor + h / 2, z, leg, h, leg, face, { skip: '+y-y', tess: 0.12 });
    S.solidLines.box(x, DESK.floor + h / 2, z, leg, h, leg, line, { skip: '+y', tess: 0.12 });
  }
  const rail = 0.05; // 상판 바로 아래의 가로대
  for (const z of zs) { S.solidFaces.box((xs[0] + xs[1]) / 2, top - rail / 2, z, xs[1] - xs[0] - leg, rail, 0.018, face, { skip: '+y', tess: 0.1 }); S.solidLines.seg(xs[0] + leg / 2, top - rail, z, xs[1] - leg / 2, top - rail, z, line, 12); }
  for (const x of xs) { S.solidFaces.box(x, top - rail / 2, 0, 0.018, rail, zs[1] - zs[0] - leg, face, { skip: '+y', tess: 0.1 }); S.solidLines.seg(x, top - rail, zs[0] + leg / 2, x, top - rail, zs[1] - leg / 2, line, 6); }
}

// ── 상판: 나뭇결(길이 방향의 옅은 줄무늬)과 두 빛의 웅덩이
function top(S) {
  const { x0, x1, z0, z1, t } = DESK, rows = 56;
  const wood = (x, y, z, nx, ny, nz, out) => {
    lightAt(x, y, z, nx, ny, nz, L3);
    const row = Math.round(((z - z0) / (z1 - z0)) * rows), grain = 0.86 + 0.3 * hash01(row, 31) * hash01(row >> 2, 5);
    for (let i = 0; i < 3; i++) out[i] = WOOD[i] * grain * L3[i];
    out[3] = 1;
  };
  S.flatFaces.quad([x0, -t, z0], [x0, -t, z1], [x0, 0, z1], [x0, 0, z0], lit(WOOD, { gain: 0.8 }), 8, 1);         // 옆면 (왼쪽)
  S.flatFaces.quad([x1, -t, z1], [x1, -t, z0], [x1, 0, z0], [x1, 0, z1], lit(WOOD, { gain: 0.8 }), 8, 1);
  S.flatFaces.quad([x1, -t, z0], [x0, -t, z0], [x0, 0, z0], [x1, 0, z0], lit(WOOD, { gain: 0.8 }), 16, 1);
  S.flatFaces.quad([x0, -t, z1], [x1, -t, z1], [x1, 0, z1], [x0, 0, z1], lit(WOOD, { gain: 0.8 }), 16, 1);        // 앞면
  S.flatFaces.quad([x0, 0, z1], [x1, 0, z1], [x1, 0, z0], [x0, 0, z0], wood, 96, rows);
  const rim = edge(EDGE, { k: 0.75 });
  S.flatLines.box((x0 + x1) / 2, -t / 2, (z0 + z1) / 2, x1 - x0, t, z1 - z0, rim, { tess: 0.03 });
}

// ── 의자: 살짝 돌려서 뒤로 빼 둔 자리. 어둠 속에 윤곽만 남는다
function chair(S, xf) {
  const face = lit(FABRIC), wood = lit(METAL_DARK), line = edge(EDGE_SOFT, { k: 0.6 });
  xf.push().move(0.1, DESK.floor, 0.86).rotY(0.42);
  for (const x of [-0.19, 0.19]) {
    S.solidFaces.box(x, 0.225, -0.17, 0.03, 0.45, 0.03, wood, { skip: '+y-y' }); S.solidLines.box(x, 0.225, -0.17, 0.03, 0.45, 0.03, line, { skip: '+y', tess: 0.15 });
    S.solidFaces.box(x, 0.47, 0.19, 0.03, 0.94, 0.03, wood, { skip: '-y' }); S.solidLines.box(x, 0.47, 0.19, 0.03, 0.94, 0.03, line, { tess: 0.15 }); // 뒷다리가 등받이 기둥으로 이어진다
  }
  S.solidFaces.box(0, 0.47, 0.005, 0.44, 0.04, 0.41, face, { tess: 0.1 }); S.solidLines.box(0, 0.47, 0.005, 0.44, 0.04, 0.41, line, { tess: 0.1 });
  S.solidFaces.box(0, 0.8, 0.19, 0.35, 0.2, 0.022, face, { tess: 0.1 }); S.solidLines.box(0, 0.8, 0.19, 0.35, 0.2, 0.022, line, { tess: 0.1 });
  xf.pop();
}

// 두 점을 잇는 가는 막대
function bar(S, xf, a, b, th, face, line) {
  const dx = b[0] - a[0], dy = b[1] - a[1], dz = b[2] - a[2], len = Math.hypot(dx, dy, dz);
  xf.push().move(a[0], a[1], a[2]).aim(dx, dy, dz);
  S.solidFaces.box(0, len / 2, 0, th, len, th, face, { tess: 0.08 }); S.solidLines.box(0, len / 2, 0, th, len, th, line, { tess: 0.08, skip: '+y-y' });
  xf.pop();
}

// ── 스탠드: 바닥판, 두 마디 팔, 갓. 갓 안쪽과 전구는 스스로 빛난다
function lamp(S, xf) {
  const metal = lit(METAL_DARK, { gain: 1.4 }), line = edge(EDGE, { k: 0.6 });
  const { base, elbow, head, axis, shadeLength: len, shadeRadius: R, neckRadius: r } = LAMP;
  xf.push().move(base[0], base[1], base[2]);
  S.solidFaces.tube(0.08, 0.074, 0, 0.016, 36, metal); S.solidFaces.disc(0.074, 0.016, 36, metal);
  S.solidLines.circle(0.08, 0.0006, 44, line); S.solidLines.circle(0.074, 0.016, 44, line);
  xf.pop();
  const foot = [base[0], 0.016, base[2]];
  bar(S, xf, foot, elbow, 0.011, metal, line); bar(S, xf, elbow, head, 0.011, metal, line);
  for (const p of [elbow, head]) { S.solidFaces.box(p[0], p[1], p[2], 0.022, 0.022, 0.022, metal); S.solidLines.box(p[0], p[1], p[2], 0.022, 0.022, 0.022, line); }
  // 갓: 지역 +Y 가 빛이 나가는 방향
  xf.push().move(head[0], head[1], head[2]).aim(axis[0], axis[1], axis[2]);
  const inner = (x, y, z, nx, ny, nz, out) => { // 전구에 가까울수록 희고 밝다
    const d = Math.hypot(x - LAMP.bulb[0], y - LAMP.bulb[1], z - LAMP.bulb[2]), k = Math.min(1, 0.0016 / (d * d + 0.0006));
    for (let i = 0; i < 3; i++) out[i] = (WARM[i] + (WARM_HOT[i] - WARM[i]) * k) * (0.55 + 1.6 * k);
    out[3] = 1;
  };
  S.solidFaces.tube(r, R, 0, len, 32, metal, { rows: 2 });
  S.solidFaces.disc(r, 0, 20, metal, { up: false });
  S.solidFaces.tube(r * 0.9, R * 0.97, 0.004, len, 32, inner, { inside: true, rows: 3 });
  S.solidFaces.disc(r * 0.9, 0.004, 20, inner);
  S.solidFaces.disc(0.017, 0.05, 16, flat([WARM_HOT[0] * 2.4, WARM_HOT[1] * 2.4, WARM_HOT[2] * 2.4]));             // 전구
  S.solidLines.circle(R, len, 44, flat([WARM_HOT[0] * 0.95, WARM_HOT[1] * 0.8, WARM_HOT[2] * 0.6]));
  S.solidLines.circle(r, 0, 24, line);
  // 빛의 원뿔: 갓에서 책상까지 옅게
  const reach = head[1] / -axis[1] - len;
  const cone = (x, y, z, nx, ny, nz, out) => {
    const t = 1 - Math.min(1, Math.max(0, y / (head[1] - len * -axis[1])));
    out[0] = WARM[0]; out[1] = WARM[1]; out[2] = WARM[2]; out[3] = 0.085 * (1 - t) ** 1.6;
  };
  S.glow.tube(R, R + reach * 0.62, len, len + reach, 40, cone, { rows: 8 });
  xf.pop();
}

// ── 잔: 스탠드 불빛을 받는 흰 도자기. 김은 따로 움직인다
function mug(S, xf, at, lite) {
  const body = lit(CERAMIC), line = edge(EDGE, { k: 0.9 });
  xf.push().move(at[0], at[1], at[2]);
  S.solidFaces.tube(0.039, 0.0415, 0, 0.093, 36, body, { rows: 3 });
  S.solidFaces.disc(0.0415, 0.093, 36, body, { r0: 0.036 });
  S.solidFaces.tube(0.036, 0.036, 0.072, 0.093, 36, lit(CERAMIC, { gain: 0.75 }), { inside: true });
  S.solidFaces.disc(0.036, 0.072, 36, lit(COFFEE));
  S.solidLines.circle(0.0415, 0.093, 44, line); S.solidLines.circle(0.036, 0.0928, 44, line); S.solidLines.circle(0.039, 0.0006, 44, line);
  // 손잡이: 세로로 선 고리
  xf.push().rotY(-0.55);
  const pts = (off, zz) => { const p = []; for (let i = 0; i <= 12; i++) { const a = -1.8 + (3.6 * i) / 12; p.push(0.043 + Math.cos(a) * (0.026 + off), 0.048 + Math.sin(a) * (0.026 + off), zz); } return p; };
  for (const zz of [-0.006, 0.006]) { S.solidLines.poly(pts(0.004, zz), line); S.solidLines.poly(pts(-0.004, zz), line); }
  const outer = pts(0.004, 0), innerArc = pts(-0.004, 0);
  for (let i = 0; i < 12; i++) {
    const a = [outer[i * 3], outer[i * 3 + 1], -0.006], b = [outer[i * 3 + 3], outer[i * 3 + 4], -0.006], c = [outer[i * 3 + 3], outer[i * 3 + 4], 0.006], d = [outer[i * 3], outer[i * 3 + 1], 0.006];
    S.solidFaces.quad(a, d, c, b, body);
    const e = [innerArc[i * 3], innerArc[i * 3 + 1], -0.006], f = [innerArc[i * 3 + 3], innerArc[i * 3 + 4], -0.006], g = [innerArc[i * 3 + 3], innerArc[i * 3 + 4], 0.006], h = [innerArc[i * 3], innerArc[i * 3 + 1], 0.006];
    S.solidFaces.quad(e, f, g, h, body); S.solidFaces.quad(a, b, f, e, body); S.solidFaces.quad(d, h, g, c, body);
  }
  xf.pop();
  if (lite) { xf.pop(); return; }
  // 김: 잔 위로 오르는 세 가닥 (아래와 위가 스러진다). 레이어가 두 벌을 반 박자 어긋나게 올린다
  const rand = rng('desk-steam');
  for (let w = 0; w < 3; w++) {
    const ox = (w - 1) * 0.013, oz = (rand() - 0.5) * 0.02, ph = rand() * 6.28, amp = 0.006 + rand() * 0.005, p = [], n = 18;
    const wisp = (x, y, z, nx, ny, nz, out) => { const t = Math.min(1, Math.max(0, (y - 0.08) / 0.13)); out[0] = 0.9; out[1] = 0.78; out[2] = 0.62; out[3] = Math.sin(Math.PI * t) ** 1.5 * 0.3; };
    for (let i = 0; i <= n; i++) { const t = i / n; p.push(ox + Math.sin(ph + t * 5.2) * amp * (0.4 + t), 0.08 + t * 0.13, oz + Math.cos(ph * 1.3 + t * 4.1) * amp * (0.4 + t)); }
    S.steam.poly(p, wisp);
  }
  xf.pop();
}

// ── 책 세 권: 줄 뒤편, 불빛이 닿지 않는 자리
function books(S, xf) {
  const line = edge(EDGE, { k: 0.7 });
  const stack = [[0.215, 0.03, 0.15, 0.06, [0.2, 0.065, 0.05]], [0.19, 0.024, 0.135, -0.05, [0.06, 0.1, 0.17]], [0.165, 0.02, 0.118, 0.13, [0.19, 0.15, 0.08]]];
  let y = 0;
  xf.push().move(0.5, 0, -0.215);
  for (const [w, h, d, rot, cover] of stack) {
    xf.push().rotY(rot);
    S.solidFaces.box(0, y + h / 2, 0, w, h, d, lit(cover, { gain: 1.3 }), { skip: '-y' });
    S.solidFaces.box(0.004, y + h / 2, 0.003, w - 0.006, h - 0.006, d - 0.002, lit(PAPER, { gain: 0.7 }), { skip: '-y+y-x' }); // 책배(종이)
    S.solidLines.box(0, y + h / 2, 0, w, h, d, line);
    xf.pop(); y += h;
  }
  xf.pop();
}

// ── 화분: 잎은 선으로만
function plant(S, xf) {
  const pot = lit([0.2, 0.12, 0.08], { gain: 1.2 }), line = edge(EDGE, { k: 0.7 });
  const leaf = (x, y, z, nx, ny, nz, out) => { lightAt(x, y, z, 0, 0, 0, L3); for (let i = 0; i < 3; i++) out[i] = LEAF[i] * (0.42 + L3[i] * 2.2); out[3] = 1; };
  xf.push().move(0.715, 0, -0.2);
  S.solidFaces.tube(0.036, 0.048, 0, 0.078, 28, pot, { rows: 2 }); S.solidFaces.disc(0.045, 0.07, 28, lit([0.03, 0.022, 0.016]));
  S.solidLines.circle(0.048, 0.078, 36, line); S.solidLines.circle(0.036, 0.0006, 36, line);
  const rand = rng('desk-plant');
  for (let i = 0; i < 11; i++) {
    const a = (i / 11) * 6.2832 + rand() * 0.4, len = 0.085 + rand() * 0.075, lean = 0.35 + rand() * 0.75, wide = 0.011 + rand() * 0.008;
    xf.push().rotY(a);
    const mid = [], left = [], right = [], n = 9;
    for (let k = 0; k <= n; k++) {
      const t = k / n, bend = lean * t * t, x = Math.sin(bend) * len * t * 1.15, y = 0.07 + Math.cos(bend * 0.9) * len * t, w = Math.sin(Math.PI * t ** 0.8) * wide;
      mid.push(x, y, 0); left.push(x, y, w); right.push(x, y, -w);
    }
    S.solidLines.poly(mid, leaf); S.solidLines.poly(left, leaf); S.solidLines.poly(right, leaf);
    xf.pop();
  }
  xf.pop();
}

// ── 공책과 펜: 스탠드 불빛 한가운데
function notebook(S, xf) {
  const line = edge(EDGE, { k: 1 });
  xf.push().move(-0.39, 0, 0.105).rotY(0.14);
  S.flatFaces.box(0, 0.006, 0, 0.15, 0.012, 0.21, lit([0.028, 0.036, 0.062]), { skip: '-y', tess: 0.03 });
  S.flatFaces.box(0.0025, 0.006, 0, 0.147, 0.008, 0.204, lit(PAPER, { gain: 0.8 }), { skip: '-y+y-x', tess: 0.05 });
  S.flatLines.box(0, 0.006, 0, 0.15, 0.012, 0.21, line, { tess: 0.03, skip: '-y' });
  S.flatLines.seg(0.052, 0.0124, -0.105, 0.052, 0.0124, 0.105, line, 6);                                              // 고무 밴드
  xf.push().move(-0.01, 0.0165, 0.012).rotY(0.62);
  S.flatFaces.box(0, 0, 0, 0.0085, 0.0085, 0.142, lit([0.32, 0.3, 0.27]), { tess: 0.03 }); S.flatLines.box(0, 0, 0, 0.0085, 0.0085, 0.142, line, { tess: 0.03 });
  xf.pop(); xf.pop();
}

// ── 마우스: 낮은 돔
function mouse(S, xf) {
  const body = lit(METAL, { gain: 0.8 }), line = edge(EDGE, { k: 0.8 });
  xf.push().move(0.265, 0, 0.158).rotY(-0.12).scale(0.031, 0.034, 0.054);
  const n = 5;
  for (let j = 0; j < n; j++) { const a = (j / n) * 1.5708, b = ((j + 1) / n) * 1.5708; S.solidFaces.tube(Math.cos(a), Math.cos(b), Math.sin(a), Math.sin(b), 28, body); }
  S.solidLines.circle(1, 0.02, 40, line);
  const seam = []; for (let k = 0; k <= 8; k++) { const a = (k / 8) * 1.2; seam.push(0, Math.cos(a) * 1.005, -Math.sin(a) * 1.005); }
  S.solidLines.poly(seam, line);
  xf.pop();
}

// ── 노트북 본체: 화면 빛을 받는 알루미늄 판, 뒤에서 빛이 새는 자판, 트랙패드
function laptop(S, info, lite) {
  const { w, d, t, back } = LAPTOP, z0 = back, z1 = back + d, y = t;
  S.flatFaces.box(0, t / 2, (z0 + z1) / 2, w, t, d, lit(METAL), { skip: '-y', tess: 0.018 });
  const rim = edge(EDGE, { k: 1.1 });
  S.flatLines.box(0, t / 2, (z0 + z1) / 2, w, t, d, rim, { tess: 0.02, skip: '-y' });
  // 자판: 뒤에서 비추는 판 위에 어두운 키. 틈으로 빛이 샌다
  const U = 0.01865, kx0 = -7.25 * U, gap = 0.0011, ky = y + 0.0004;
  const rowsUnits = [
    [14, Array(14).fill(14.5 / 14), 0.0115],
    [0, [...Array(13).fill(1), 1.5], 0.0172], [0, [1.5, ...Array(12).fill(1), 1], 0.0172], [0, [1.75, ...Array(11).fill(1), 1.75], 0.0172],
    [0, [2.25, ...Array(10).fill(1), 2.25], 0.0172], [0, [1, 1, 1, 1.25, 5, 1.25, 1, 1, 1, 1], 0.0172],
  ];
  const kz0 = 0.03, kz1 = kz0 + 0.0115 + 0.0018 + 5 * 0.0186;
  const bed = [INK[0] * 0.3, INK[1] * 0.3, INK[2] * 0.3];
  S.flatFaces.quad([kx0 - 0.001, ky, kz1], [-kx0 + 0.001, ky, kz1], [-kx0 + 0.001, ky, kz0 - 0.001], [kx0 - 0.001, ky, kz0 - 0.001], flat(bed));
  const cap = lit(KEY, { emit: [0.0016, 0.002, 0.0026] });
  const rand = rng('desk-keys');
  let z = kz0;
  for (let r = 0; r < (lite ? 0 : rowsUnits.length); r++) {
    const [, units, h] = rowsUnits[r];
    let x = kx0;
    for (const u of units) {
      const a = x + gap, b = x + u * U - gap, c = z + gap, e = z + h - gap;
      S.flatFaces.quad([a, ky + 0.0003, e], [b, ky + 0.0003, e], [b, ky + 0.0003, c], [a, ky + 0.0003, c], cap);
      if (u < 4) { // 글자 (스페이스바는 비워 둔다)
        const gw = r === 0 ? 0.0036 : 0.0048, gh = gw * 1.5, gx = u > 1.2 ? a + 0.002 : (a + b) / 2 - gw / 2, gz = (c + e) / 2 + gh / 2;
        const k = 0.5 + rand() * 0.35;
        S.glyphs.quad([gx, ky + 0.0005, gz], [gx + gw, ky + 0.0005, gz], [gx + gw, ky + 0.0005, gz - gh], [gx, ky + 0.0005, gz - gh], flat([INK[0] * k, INK[1] * k, INK[2] * k]), 1, 1, glyphUv(rand.int(GLYPH_COUNT), UV));
      }
      x += u * U;
    }
    z += h + (r === 0 ? 0.0018 : 0.0014);
  }
  // 트랙패드
  const tx = 0.062, tz0 = 0.152, tz1 = 0.209;
  S.flatFaces.quad([-tx, ky, tz1], [tx, ky, tz1], [tx, ky, tz0], [-tx, ky, tz0], lit(METAL, { gain: 1.25 }), 4, 2);
  S.flatLines.poly([-tx, ky, tz0, tx, ky, tz0, tx, ky, tz1, -tx, ky, tz1], edge(EDGE_SOFT, { k: 0.9 }), true, 4);
  info.staticQuads = S.glyphs.idx.length / 6;
}

// ── 화면: 어두운 바탕에 줄지어 선 글. 글은 줄과 같은 색이다 (화면의 글이 곧 토큰 줄이 된다)
function screen(S, info, lite) {
  const { w, sh } = LAPTOP, hw = w / 2, ax = hw - 0.006, s0 = 0.013, s1 = sh - 0.006;
  const SP = (x, s, lift = 0) => screenPoint(x, s, lift);
  S.screenFaces.quad(SP(hw, 0, -0.005), SP(-hw, 0, -0.005), SP(-hw, sh, -0.005), SP(hw, sh, -0.005), lit(METAL, { gain: 1.2 }), 6, 4); // 덮개 뒷면
  S.screenFaces.quad(SP(-hw, 0), SP(hw, 0), SP(hw, sh), SP(-hw, sh), flat([0.0018, 0.002, 0.0026]));                              // 테두리(베젤)
  const glass = (x, y, z, nx, ny, nz, out) => { // 화면 바탕: 아래(지금 찍히는 줄)가 조금 더 밝다
    const v = (y - LAPTOP.t) / (sh * Math.cos(LAPTOP.tilt)), u = Math.abs(x) / ax, k = (0.8 + 0.5 * (1 - v)) * (1 - 0.22 * u * u);
    out[0] = 0.0075 * k; out[1] = 0.03 * k; out[2] = 0.05 * k; out[3] = 1;
  };
  S.screenFaces.quad(SP(-ax, s0, 0.0002), SP(ax, s0, 0.0002), SP(ax, s1, 0.0002), SP(-ax, s1, 0.0002), glass, 10, 8);
  S.screenFaces.quad(SP(-ax, s1 - 0.0085, 0.0003), SP(ax, s1 - 0.0085, 0.0003), SP(ax, s1, 0.0003), SP(-ax, s1, 0.0003), flat([0.014, 0.045, 0.07])); // 창의 머리띠
  const rim = edge(EDGE, { k: 0.9 });
  S.screenLines.poly([...SP(-hw, 0), ...SP(hw, 0), ...SP(hw, sh), ...SP(-hw, sh)], rim, true, 6);
  S.screenLines.poly([...SP(-ax, s0, 0.0004), ...SP(ax, s0, 0.0004), ...SP(ax, s1, 0.0004), ...SP(-ax, s1, 0.0004)], flat([INK_GLOW[0] * 0.2, INK_GLOW[1] * 0.2, INK_GLOW[2] * 0.2]), true);
  // 화면에서 번지는 빛: 화면 둘레로 스러지는 옅은 빛 (화면 안쪽은 글이 또렷하도록 아주 조금만)
  const m = 0.06, cosT = Math.cos(LAPTOP.tilt);
  const bloom = (x, y, z, nx, ny, nz, out) => {
    const s = (y - LAPTOP.t) / cosT, dx = Math.max(0, Math.abs(x) - ax), ds = Math.max(0, s0 - s, s - s1), k = Math.max(0, 1 - Math.hypot(dx, ds) / m);
    out[0] = INK_GLOW[0]; out[1] = INK_GLOW[1]; out[2] = INK_GLOW[2]; out[3] = dx + ds > 0 ? 0.2 * k * k * k : 0.03;
  };
  S.glow.quad(SP(-ax - m, s0 - m, 0.0006), SP(ax + m, s0 - m, 0.0006), SP(ax + m, s1 + m, 0.0006), SP(-ax - m, s1 + m, 0.0006), bloom, 42, 32);

  // 글: 줄마다 낱말을 놓는다. 앞의 줄들은 이미 찍힌 것(어둡게), 마지막 줄들은 지금 찍히는 것
  const rand = rng('desk-screen');
  const cellsOf = (indent, length) => { // 한 줄의 칸들: 글자 번호 또는 -1(빈칸)
    const cells = Array(indent).fill(-1);
    let word = 0;
    while (cells.length < indent + length) {
      if (word === 0) { word = 1 + rand.int(8); if (cells.length > indent) { cells.push(-1); continue; } }
      cells.push(rand.int(GLYPH_COUNT)); word--;
    }
    return cells;
  };
  const put = (col, sTop, glyph, ink) => {
    const x = TEXT_X + col * CELL;
    if (lite) { const p = SP(x, sTop - CELL_H / 2, 0.0005), q = SP(x + CELL, sTop - CELL_H / 2, 0.0005); S.screenLines.seg(p[0], p[1], p[2], q[0], q[1], q[2], ink); return; } // 멀리서는 글줄이 선으로 보인다
    S.glyphs.quad(SP(x, sTop - CELL_H, 0.0005), SP(x + CELL, sTop - CELL_H, 0.0005), SP(x + CELL, sTop, 0.0005), SP(x, sTop, 0.0005), ink, 1, 1, glyphUv(glyph, UV));
  };
  const first = ROWS - STREAM_ROWS;
  for (let r = 0; r < first; r++) {
    if (r === 3 || r === 7) continue; // 문단 사이의 빈 줄
    const indent = r > 0 && rand() < 0.35 ? 2 + rand.int(3) * 2 : 0, tone = r === 0 ? 0.8 : 0.26 + rand() * 0.2;
    const ink = flat([INK[0] * tone, INK[1] * tone, INK[2] * tone]);
    cellsOf(indent, 8 + rand.int(COLS - 12 - indent)).forEach((g, col) => { if (g >= 0) put(col, TEXT_TOP - r * ROW_PITCH, g, ink); });
  }
  info.staticQuads = S.glyphs.idx.length / 6;
  // 찍히는 줄: 글자를 c 개 찍었을 때 보일 사각형 수(quads[c])와 캐럿의 자리(x[c], s[c])
  const stream = { quads: [0], x: [TEXT_X], s: [TEXT_TOP - first * ROW_PITCH] }, live = flat([INK[0] * 0.95, INK[1] * 0.95, INK[2] * 0.95]);
  let shown = 0;
  for (let r = first; r < ROWS; r++) {
    const sTop = TEXT_TOP - r * ROW_PITCH, last = r === ROWS - 1;
    cellsOf(0, last ? 19 + rand.int(8) : COLS - 2 - rand.int(7)).forEach((g, col) => {
      if (g >= 0) { put(col, sTop, g, live); shown++; }
      stream.quads.push(shown); stream.x.push(TEXT_X + (col + 1) * CELL); stream.s.push(sTop);
    });
    if (!last) { stream.quads.push(shown); stream.x.push(TEXT_X); stream.s.push(sTop - ROW_PITCH); } // 줄바꿈
  }
  info.stream = { quads: Uint16Array.from(stream.quads), x: Float32Array.from(stream.x), s: Float32Array.from(stream.s), chars: stream.quads.length - 1 };
  // 깜박이는 글자 자리(캐럿): 원점에 만들어 두고 레이어가 옮긴다
  const c0 = screenPoint(0, 0, 0), c1 = screenPoint(CARET.w, 0, 0), c2 = screenPoint(CARET.w, CARET.h, 0), c3 = screenPoint(0, CARET.h, 0);
  const o = screenPoint(0, 0, 0), rel = (p) => [p[0] - o[0], p[1] - o[1], p[2] - o[2]];
  S.caret.quad(rel(c0), rel(c1), rel(c2), rel(c3), flat(INK));
}

// ── 빛무리: 전구와, 줄이 시작하는 경첩 한가운데. 카메라를 보도록 레이어가 돌린다 (XY 평면에 만든다)
function halos(S, xf) {
  const halo = (c, peak) => (x, y, z, nx, ny, nz, out) => { const d = Math.min(1, Math.hypot(x, y)); out[0] = c[0]; out[1] = c[1]; out[2] = c[2]; out[3] = peak * (1 - d) ** 2 * (0.3 + 0.7 * Math.exp(-d * d * 12)); };
  xf.push().rotX(Math.PI / 2);
  S.lampHalo.disc(1, 0, 28, halo(WARM, 0.55), { rings: 7 });
  S.originHalo.disc(1, 0, 24, halo(INK_GLOW, 0.5), { rings: 6 });
  xf.pop();
}
