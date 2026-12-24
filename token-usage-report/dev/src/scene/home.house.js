// 우리 집과 마당을 조립한다. home 레이어는 속(방·가구)까지, street 레이어는 겉만 그린다 (같은 모양이라 두 레이어가 겹쳐도 어긋나지 않는다).
// 본보기 집이다: 실제 사용자의 집이 아니고, 치수는 HUMAN(대표값)에서 나온다. 단위 m, 좌표계 ① (원점 = 내 컴퓨터, +X = 토큰 줄).
// 벽은 속이 비치는 껍질이다: 바깥에서 보는 면은 옅고, 안쪽에서 보는 면(카메라 맞은편 벽)은 조금 짙다. 어느 것도 깊이를 쓰지 않는다(줄을 가리지 않게).
// 줄이 지나는 길: 서재 문(x = 3) → 거실 → 동쪽 유리문(x = 8.5) → 테라스와 자갈길 → 마당 문의 아치(x = 20) → 공원.
import { HUMAN } from '../data/world.js';
import { rng } from '../util/rng.js';
import { rgb } from './desk.build.js';
import { F, PAL, addPool, addTree } from './street.build.js';

const H = HUMAN.house, R = HUMAN.room, Y = HUMAN.yard, D = HUMAN.door;
export const HOUSE = Object.freeze({ x0: H.cx - H.w / 2, x1: H.cx + H.w / 2, z0: H.cz - H.d / 2, z1: H.cz + H.d / 2, top: F + H.wallH, ridgeX: H.cx, ridgeY: F + H.ridgeH });
// 서재: 집의 남서쪽 모퉁이 방. 동쪽·북쪽 벽은 HUMAN.room 의 것, 서쪽·남쪽은 집의 바깥벽이다
export const STUDY = Object.freeze({ x0: HOUSE.x0, x1: R.cx + R.w / 2, z0: R.cz - R.d / 2, z1: HOUSE.z1, top: F + R.h });
export const YARD = Object.freeze({ x0: Y.cx - Y.w / 2, x1: Y.cx + Y.w / 2, z0: Y.cz - Y.d / 2, z1: Y.cz + Y.d / 2 });
export const GATE = Object.freeze({ x: YARD.x1, half: 1.1 });   // 줄이 마당을 나서는 문 (공원 쪽)
export const YARD_TREES = Object.freeze([
  { x: -8.8, z: -0.6, r: 3.4, h: 8.2, key: 9001 }, { x: -5.2, z: -9.6, r: 2.5, h: 6.4, key: 9002 }, { x: 15.4, z: -8.6, r: 3, h: 7.2, key: 9003 },
  { x: 10.2, z: 9.9, r: 1.8, h: 4.3, key: 9004 }, { x: 12.3, z: -6.4, r: 1.5, h: 3.5, key: 9005 },
]);
// 집 안팎의 등: 바닥에 떨어지는 빛의 자리와 크기
const DUSK = [0.075, 0.105, 0.18], SHELL = [0.1, 0.122, 0.175], FURN = [0.07, 0.08, 0.1], STONE = [0.03, 0.031, 0.035], WOODF = [0.034, 0.027, 0.022];
const WALLS = {
  S: { ax: HOUSE.x0, az: HOUSE.z1, bx: HOUSE.x1, bz: HOUSE.z1 }, E: { ax: HOUSE.x1, az: HOUSE.z1, bx: HOUSE.x1, bz: HOUSE.z0 },
  N: { ax: HOUSE.x1, az: HOUSE.z0, bx: HOUSE.x0, bz: HOUSE.z0 }, W: { ax: HOUSE.x0, az: HOUSE.z0, bx: HOUSE.x0, bz: HOUSE.z1 },
};
// 창: 벽, 벽을 따라 잰 자리 u0…u1 (벽의 시작점에서), 바닥에서 잰 높이 v0…v1, 불빛의 세기 k (0 = 꺼진 방), 세로 창살 수
const WINDOWS = [
  { wall: 'S', u0: 0.9, u1: 2.9, v0: 0.9, v1: 2.1, k: 0.62, bars: 1 }, { wall: 'S', u0: 4.1, u1: 5.7, v0: 0.9, v1: 2.1, k: 0.62, bars: 1 },
  { wall: 'S', u0: 7.1, u1: 8.5, v0: 0.9, v1: 2.1, k: 0.95, bars: 1 }, { wall: 'S', u0: 10.6, u1: 11.5, v0: 0.9, v1: 2.1, k: 0.9, bars: 0 },
  { wall: 'W', u0: 5.1, u1: 6.9, v0: 0.9, v1: 2.1, k: 0.6, bars: 1 }, { wall: 'W', u0: 1.1, u1: 2.7, v0: 0.9, v1: 2.1, k: 0.12, bars: 1 },
  { wall: 'E', u0: 1.9, u1: 4.1, v0: 0.06, v1: 2.15, k: 0.8, bars: 3 }, { wall: 'E', u0: 6.4, u1: 8, v0: 1.05, v1: 2.1, k: 0.85, bars: 1 },
  { wall: 'N', u0: 1.5, u1: 3.9, v0: 1.05, v1: 2.1, k: 0.85, bars: 2 }, { wall: 'N', u0: 6.1, u1: 6.9, v0: 1.5, v1: 2.1, k: 0.4, bars: 0 }, { wall: 'N', u0: 9.5, u1: 11.1, v0: 0.9, v1: 2.1, k: 0, bars: 1 },
];

export function addHome(ctx, { interior = true, leaves = 1, blobs = true } = {}) {
  yard(ctx, interior, leaves, blobs);
  house(ctx, interior);
  if (interior) rooms(ctx);
}

// ── 집의 껍질: 바닥, 벽, 지붕, 창, 현관
function house(ctx, full) {
  const { S } = ctx, { x0, x1, z0, z1, top, ridgeX, ridgeY } = HOUSE;
  S.ground.quad([x0, F + 0.008, z1], [x1, F + 0.008, z1], [x1, F + 0.008, z0], [x0, F + 0.008, z0], ctx.flat(WOODF, 0.9), 4, 3);
  const out = ctx.rise(SHELL, F, 0.2, ridgeY, 0.03), inn = ctx.rise(SHELL, F, 0.36, ridgeY, 0.1);
  const edge = ctx.flat(PAL.line, 0.85), soft = ctx.flat(PAL.line, 0.4);
  for (const w of Object.values(WALLS)) {
    const a = [w.ax, F, w.az], b = [w.bx, F, w.bz], c = [w.bx, top, w.bz], d = [w.ax, top, w.az];
    S.shell.quad(a, b, c, d, out, 1, 3); S.shell.quad(b, a, d, c, inn, 1, 3);
    S.lines.seg(w.ax, F, w.az, w.bx, F, w.bz, edge, 6); S.lines.seg(w.ax, top, w.az, w.bx, top, w.bz, soft, 6); S.lines.seg(w.ax, F, w.az, w.ax, top, w.az, edge, 3);
  }
  for (const [z, s] of [[z1, 1], [z0, -1]]) { // 박공: 남·북 벽 위의 세모
    const a = [x0, top, z], b = [x1, top, z], c = [ridgeX, ridgeY, z];
    if (s > 0) { S.shell.tri(a, b, c, out); S.shell.tri(b, a, c, inn); } else { S.shell.tri(b, a, c, out); S.shell.tri(a, b, c, inn); }
  }
  // 지붕: 처마와 용마루, 서까래. 면은 아주 옅게만 (위에서 집 안이 들여다보이게)
  const ov = 0.5, og = 0.4, slope = (ridgeY - top) / (ridgeX - x0), ye = top - ov * slope, za = z0 - og, zb = z1 + og;
  const roofTop = ctx.flat(PAL.roof, 0.2), roofIn = ctx.flat(PAL.roof, 0.1), ridge = ctx.flat(PAL.line, 0.9), rafter = ctx.flat(PAL.line, 0.13);
  S.shell.quad([x0 - ov, ye, zb], [ridgeX, ridgeY, zb], [ridgeX, ridgeY, za], [x0 - ov, ye, za], roofTop, 2, 4); S.shell.quad([ridgeX, ridgeY, zb], [x0 - ov, ye, zb], [x0 - ov, ye, za], [ridgeX, ridgeY, za], roofIn, 2, 4);
  S.shell.quad([ridgeX, ridgeY, zb], [x1 + ov, ye, zb], [x1 + ov, ye, za], [ridgeX, ridgeY, za], roofTop, 2, 4); S.shell.quad([x1 + ov, ye, zb], [ridgeX, ridgeY, zb], [ridgeX, ridgeY, za], [x1 + ov, ye, za], roofIn, 2, 4);
  S.lines.seg(ridgeX, ridgeY, za, ridgeX, ridgeY, zb, ridge, 6);
  for (const xe of [x0 - ov, x1 + ov]) {
    S.lines.seg(xe, ye, za, xe, ye, zb, ridge, 6);
    for (const z of [za, zb]) S.lines.seg(xe, ye, z, ridgeX, ridgeY, z, ridge, 4);
    if (full) for (let z = za + 1.2; z < zb - 0.6; z += 1.2) S.lines.seg(xe, ye, z, ridgeX, ridgeY, z, rafter, 2);
  }
  // 굴뚝
  const cx = 5.4, cz = -3.6, cy = ridgeY - (cx - ridgeX) * slope;
  S.shell.box(cx, (cy + ridgeY + 0.55) / 2 - 0.2, cz, 0.7, ridgeY + 0.55 - cy + 0.4, 0.7, ctx.flat(SHELL, 0.3), { skip: '-y' });
  S.lines.box(cx, (cy + ridgeY + 0.55) / 2 - 0.2, cz, 0.7, ridgeY + 0.55 - cy + 0.4, 0.7, soft, { skip: '-y' });
  for (const w of WINDOWS) windowOn(ctx, w, full);
  // 현관: 문, 디딤돌 두 단, 처마, 현관등
  const dx0 = D.x - D.w / 2, dx1 = D.x + D.w / 2, door = ctx.flat([0.06, 0.036, 0.022], 0.85);
  S.shell.quad([dx0, F, z1 + 0.04], [dx1, F, z1 + 0.04], [dx1, F + D.h, z1 + 0.04], [dx0, F + D.h, z1 + 0.04], door); S.shell.quad([dx1, F, z1 - 0.04], [dx0, F, z1 - 0.04], [dx0, F + D.h, z1 - 0.04], [dx1, F + D.h, z1 - 0.04], door);
  S.lines.poly([dx0, F, z1 + 0.05, dx0, F + D.h, z1 + 0.05, dx1, F + D.h, z1 + 0.05, dx1, F, z1 + 0.05], ctx.flat(PAL.warm, 0.55));
  S.glow.quad([D.x - 0.14, F + 1.35, z1 + 0.06], [D.x + 0.14, F + 1.35, z1 + 0.06], [D.x + 0.14, F + 1.85, z1 + 0.06], [D.x - 0.14, F + 1.85, z1 + 0.06], ctx.flat(PAL.warm, 0.7)); // 문의 작은 유리
  for (const [d, h] of [[1.3, 0.14], [0.75, 0.28]]) { S.ground.box(D.x, F + h / 2, z1 + d / 2, 1.9, h, d, ctx.flat(STONE, 1), { skip: '-y' }); S.lines.box(D.x, F + h / 2, z1 + d / 2, 1.9, h, d, ctx.flat(PAL.lineSoft, 0.9), { skip: '-y' }); }
  S.shell.box(D.x, F + 2.42, z1 + 0.6, 2.1, 0.08, 1.2, ctx.flat(PAL.roof, 0.35)); S.lines.box(D.x, F + 2.42, z1 + 0.6, 2.1, 0.08, 1.2, soft);
  S.lights.pt(dx1 + 0.32, F + 2.05, z1 + 0.14, ctx.flat(PAL.warmHot, 1));
  addPool(ctx, D.x + 0.2, z1 + 1.1, 2.6, PAL.warm, 0.3, F + 0.3);
}

function windowOn(ctx, w, full) {
  const { S } = ctx, wall = WALLS[w.wall], len = Math.hypot(wall.bx - wall.ax, wall.bz - wall.az), ux = (wall.bx - wall.ax) / len, uz = (wall.bz - wall.az) / len, nx = -uz, nz = ux;
  const P = (u, v, o) => [wall.ax + ux * u + nx * o, F + v, wall.az + uz * u + nz * o];
  const lit = w.k > 0.2, k = w.k;
  // 밖에서 보면 불 켜진 방의 창은 따뜻하게 빛나고, 안에서 내다보면 저녁 하늘이 비친다
  const glass = lit
    ? (x, y, z, a, b, c, out) => { const t = (y - F - w.v0) / (w.v1 - w.v0); out[0] = PAL.warm[0] + (PAL.warmHot[0] - PAL.warm[0]) * 0.3; out[1] = PAL.warm[1] + (PAL.warmHot[1] - PAL.warm[1]) * 0.3; out[2] = PAL.warm[2] + (PAL.warmHot[2] - PAL.warm[2]) * 0.3; out[3] = k * (0.58 - 0.22 * t); }
    : ctx.flat(DUSK, 0.2 + k);
  const dusk = (x, y, z, a, b, c, out) => { const t = (y - F - w.v0) / (w.v1 - w.v0); out[0] = DUSK[0]; out[1] = DUSK[1]; out[2] = DUSK[2]; out[3] = 0.2 + 0.3 * t; };
  S.glow.quad(P(w.u0, w.v0, 0.03), P(w.u1, w.v0, 0.03), P(w.u1, w.v1, 0.03), P(w.u0, w.v1, 0.03), glass, 1, 2);
  S.glow.quad(P(w.u1, w.v0, -0.03), P(w.u0, w.v0, -0.03), P(w.u0, w.v1, -0.03), P(w.u1, w.v1, -0.03), dusk, 1, 2);
  const frame = lit ? ctx.flat(PAL.warmHot, 0.35 + 0.3 * k) : ctx.flat(PAL.line, 0.6);
  S.lines.poly([...P(w.u0, w.v0, 0.04), ...P(w.u1, w.v0, 0.04), ...P(w.u1, w.v1, 0.04), ...P(w.u0, w.v1, 0.04)], frame, true);
  for (let i = 1; i <= w.bars; i++) { const u = w.u0 + ((w.u1 - w.u0) * i) / (w.bars + 1); S.lines.seg(...P(u, w.v0, 0.04), ...P(u, w.v1, 0.04), frame); }
  if (!lit) return;
  // 창밖 땅에 떨어진 빛: 벽에서 멀어지며 퍼지고 부드럽게 스러진다
  const reach = 2 + 2.6 * k, spread = 1.3, mid = (w.u0 + w.u1) / 2, half = (w.u1 - w.u0) / 2;
  const fall = (x, y, z, a, b, c, out) => {
    const off = (x - wall.ax) * nx + (z - wall.az) * nz, u = (x - wall.ax) * ux + (z - wall.az) * uz, t = Math.min(1, Math.max(0, off / reach));
    const side = Math.min(1, Math.abs(u - mid) / (half + spread * t + 0.001));
    out[0] = PAL.warm[0]; out[1] = PAL.warm[1]; out[2] = PAL.warm[2]; out[3] = 0.17 * k * (1 - t) ** 2 * (1 - side ** 3);
  };
  S.glow.quad(P(w.u1 + spread, 0.02, 0.06), P(w.u0 - spread, 0.02, 0.06), P(w.u0 - spread, 0.02, reach), P(w.u1 + spread, 0.02, reach), fall, 6, 5);
  if (full && k > 0.5) addPool(ctx, wall.ax + ux * mid - nx * 1.3, wall.az + uz * mid - nz * 1.3, 2.2, PAL.warm, 0.1 * k, F + 0.03); // 방 안쪽 바닥
}

// 가구 하나: 옅은 면과 윤곽선
function furn(ctx, cx, cz, w, d, h, { y = F, face = 0.3, line = 0.5 } = {}) {
  ctx.S.shell.box(cx, y + h / 2, cz, w, h, d, ctx.flat(FURN, face), { skip: '-y' });
  ctx.S.lines.box(cx, y + h / 2, cz, w, h, d, ctx.flat(PAL.line, line), { skip: '-y' });
}
// 천장에서 내려온 등이나 스탠드: 불빛(점)과 바닥의 빛
function lampAt(ctx, x, y, z, r, peak, { from = null, poolY = F + 0.03 } = {}) {
  ctx.S.lights.pt(x, y, z, ctx.flat(PAL.warmHot, 1));
  if (from != null) ctx.S.lines.seg(x, from, z, x, y, z, ctx.flat(PAL.lineSoft, 0.9));
  addPool(ctx, x, z, r, PAL.warm, peak, poolY);
}

// ── 집 안: 방을 나누는 벽과 가구
function rooms(ctx) {
  const { S } = ctx, top = STUDY.top;
  const face = ctx.rise(SHELL, F, 0.2, top, 0.03), base = ctx.flat(PAL.line, 0.7), cap = ctx.flat(PAL.line, 0.22), post = ctx.flat(PAL.line, 0.3);
  const wall = (ax, az, bx, bz) => {
    S.shell.quad([ax, F, az], [bx, F, bz], [bx, top, bz], [ax, top, az], face, 1, 2); S.shell.quad([bx, F, bz], [ax, F, az], [ax, top, az], [bx, top, bz], face, 1, 2);
    S.lines.seg(ax, F + 0.01, az, bx, F + 0.01, bz, base, 3); S.lines.seg(ax, top, az, bx, top, bz, cap, 3);
    S.lines.seg(ax, F, az, ax, top, az, post); S.lines.seg(bx, F, bz, bx, top, bz, post);
  };
  const sx = STUDY.x1, sz = STUDY.z0, { x0, x1, z0, z1 } = HOUSE;
  wall(sx, z0, sx, -0.45); wall(sx, 0.45, sx, z1);                       // 서재의 동쪽 벽: 줄이 지나는 문
  wall(x0, sz, -3, sz); wall(-2.2, sz, 4.6, sz); wall(7, sz, x1, sz);    // 북쪽 방들과의 벽: 침실 문, 부엌으로 트인 자리
  wall(1, z0, 1, -3.4); wall(1, -2.6, 1, sz);                            // 침실 | 욕실
  // 서재: 책장(북쪽 벽), 긴 의자(서쪽 벽), 화분
  furn(ctx, -0.2, sz + 0.18, 3, 0.32, 2, { face: 0.34 });
  const rand = rng('home-books');
  for (let row = 0; row < 5; row++) {
    const y = F + 0.12 + row * 0.38;
    S.lines.seg(-1.7, y, sz + 0.345, 1.3, y, sz + 0.345, ctx.flat(PAL.line, 0.45));
    for (let x = -1.66; x < 1.26; x += 0.045 + rand() * 0.05) {
      if (rand() < 0.16) { x += 0.12; continue; }
      const tone = rand(), c = tone < 0.5 ? [0.3, 0.2, 0.13] : tone < 0.8 ? [0.16, 0.2, 0.28] : [0.34, 0.3, 0.24];
      S.lines.seg(x, y + 0.02, sz + 0.35, x, y + 0.2 + rand() * 0.12, sz + 0.35, ctx.flat(c, 0.8));
    }
  }
  furn(ctx, x0 + 0.5, 1.6, 0.9, 1.9, 0.42); furn(ctx, x0 + 0.12, 1.6, 0.2, 1.9, 0.82, { face: 0.2 });
  addTree(ctx, { x: 2.45, z: -1.45, r: 0.42, h: 1.5, key: 9101 }, 60, { branches: true, blobs: true });
  // 거실: 긴 의자, 탁자, 깔개, 스탠드
  furn(ctx, sx + 0.55, 1.85, 0.9, 2, 0.42); furn(ctx, sx + 0.16, 1.85, 0.2, 2, 0.82, { face: 0.2 });
  furn(ctx, 4.75, 1.85, 0.6, 1.1, 0.36);
  S.lines.poly([3.95, F + 0.012, 0.85, 5.5, F + 0.012, 0.85, 5.5, F + 0.012, 2.85, 3.95, F + 0.012, 2.85], ctx.flat(PAL.lineSoft, 0.9), true);
  furn(ctx, x1 - 0.27, 2.05, 0.42, 1.5, 0.5);
  lampAt(ctx, sx + 0.42, F + 1.55, 2.72, 2.7, 0.3, { from: F });
  // 식탁과 의자 넷, 그 위의 등
  furn(ctx, 5.8, -1.05, 1.8, 0.9, 0.74, { face: 0.36 });
  for (const [cx, cz] of [[5.3, -1.72], [6.3, -1.72], [5.3, -0.4], [6.3, -0.4]]) furn(ctx, cx, cz, 0.42, 0.42, 0.45, { line: 0.35 });
  lampAt(ctx, 5.8, F + 1.6, -1.05, 1.5, 0.34, { from: top, poolY: F + 0.76 }); addPool(ctx, 5.8, -1.05, 2.6, PAL.warm, 0.16);
  // 부엌: 벽을 따라 조리대, 가운데 작업대
  furn(ctx, 5.75, z0 + 0.34, 5.1, 0.62, 0.9); furn(ctx, x1 - 0.33, -3.95, 0.6, 2.7, 0.9); furn(ctx, 5.5, -3.9, 2, 0.9, 0.9, { face: 0.36 });
  for (const x of [5, 6]) lampAt(ctx, x, F + 1.7, -3.9, 1.7, 0.22, { from: top, poolY: F + 0.92 });
  // 침실: 침대, 옷장, 머리맡의 작은 등
  furn(ctx, -2.3, -4.9, 2, 1.6, 0.45); furn(ctx, -3.05, -4.9, 0.45, 1.3, 0.56, { face: 0.2, line: 0.3 }); furn(ctx, 0.68, -4.75, 0.6, 2.3, 2, { face: 0.2 });
  furn(ctx, -3.2, -3.8, 0.42, 0.42, 0.5); lampAt(ctx, -3.2, F + 0.72, -3.8, 1.2, 0.14);
  // 욕실: 욕조와 세면대
  furn(ctx, 1.48, -5.1, 0.8, 1.6, 0.55); furn(ctx, 2.7, -4.1, 0.5, 0.6, 0.85);
  // 서재의 불빛: 스탠드(따뜻한 빛)와 화면(차가운 빛)이 바닥에 번진다
  addPool(ctx, -0.3, 0.3, 2.4, PAL.warm, 0.13); addPool(ctx, 0.1, 0.75, 1.5, [0.2, 0.6, 0.9], 0.07);
}

// ── 마당: 잔디, 생울타리, 현관 앞 디딤돌 길, 테라스와 자갈길, 나무, 텃밭, 창고, 차
function yard(ctx, full, leaves, blobs) {
  const { S } = ctx, { x0, x1, z0, z1 } = YARD, y = F + 0.004;
  S.ground.quad([x0, y, z1], [x1, y, z1], [x1, y, z0], [x0, y, z0], ctx.flat(PAL.lawn, 1), 6, 5);
  // 생울타리: 낮은 초록 담. 남쪽에는 대문과 차 들어오는 길, 동쪽에는 공원으로 난 문이 있다
  const hedgeFace = ctx.rise(PAL.hedge, F, 0.75, F + 1.15, 0.5), hedgeLine = ctx.flat(PAL.leaf, 0.34), t = 0.7, hh = 1.15;
  const hedge = (ax, az, bx, bz) => {
    const cx = (ax + bx) / 2, cz = (az + bz) / 2, w = Math.abs(bx - ax) + t, d = Math.abs(bz - az) + t;
    S.shell.box(cx, F + hh / 2, cz, w, hh, d, hedgeFace, { skip: '-y' }); S.lines.box(cx, F + hh / 2, cz, w, hh, d, hedgeLine, { skip: '-y', tess: 4 });
  };
  hedge(x0, z0, x1, z0); hedge(x0, z0, x0, z1); hedge(x1, z0, x1, -GATE.half - 0.4); hedge(x1, GATE.half + 0.4, x1, z1);
  hedge(x0, z1, D.x - 1.2, z1); hedge(D.x + 1.2, z1, 12.6, z1); hedge(17.4, z1, x1, z1);
  // 공원으로 난 문: 덩굴 아치. 줄이 그 밑을 지난다
  const arch = ctx.flat(PAL.line, 0.8), pts = [];
  for (let i = 0; i <= 14; i++) { const a = (i / 14) * Math.PI; pts.push(GATE.x, F + 1.9 + Math.sin(a) * 0.75, -Math.cos(a) * GATE.half); }
  for (const dx of [-0.3, 0.3]) { S.xf.push().move(dx, 0, 0); S.lines.poly(pts, arch); for (const s of [-1, 1]) S.lines.seg(GATE.x, F, s * GATE.half, GATE.x, F + 1.9, s * GATE.half, arch, 2); S.xf.pop(); }
  for (let i = 0; i <= 14; i += 2) S.lines.seg(GATE.x - 0.3, pts[i * 3 + 1], pts[i * 3 + 2], GATE.x + 0.3, pts[i * 3 + 1], pts[i * 3 + 2], ctx.flat(PAL.line, 0.4));
  const vine = rng('home-arch');
  for (let i = 0; i < (full ? 150 : 40); i++) {
    const a = vine() * Math.PI, rr = GATE.half + (vine() - 0.5) * 0.3, low = vine() < 0.4;
    const py = low ? F + vine() * 1.9 : F + 1.9 + Math.sin(a) * 0.75 * (rr / GATE.half), pz = low ? (vine() < 0.5 ? -1 : 1) * rr : -Math.cos(a) * rr, k = 0.5 + vine() * 0.6;
    S.leaves.pt(GATE.x + (vine() - 0.5) * 0.7, py, pz, ctx.flat([PAL.leaf[0] * k, PAL.leaf[1] * k, PAL.leaf[2] * k], 1));
  }
  // 현관에서 대문까지: 디딤돌과 낮은 정원등
  const stone = ctx.flat(STONE, 1), stoneLine = ctx.flat(PAL.lineSoft, 0.8), step = rng('home-path');
  for (let z = HOUSE.z1 + 1.75; z < z1 - 0.2; z += 0.86) {
    S.xf.push().move(D.x + (step() - 0.5) * 0.16, 0, z).rotY((step() - 0.5) * 0.14);
    S.ground.quad([-0.5, y + 0.01, 0.27], [0.5, y + 0.01, 0.27], [0.5, y + 0.01, -0.27], [-0.5, y + 0.01, -0.27], stone);
    S.lines.poly([-0.5, y + 0.012, 0.27, 0.5, y + 0.012, 0.27, 0.5, y + 0.012, -0.27, -0.5, y + 0.012, -0.27], stoneLine, true);
    S.xf.pop();
  }
  for (const [lx, lz] of [[D.x - 1, 5.6], [D.x + 1, 8.4], [D.x - 1, 11.2]]) { S.lines.seg(lx, F, lz, lx, F + 0.55, lz, ctx.flat(PAL.lineSoft, 1)); S.lights.pt(lx, F + 0.6, lz, ctx.flat(PAL.warm, 0.9)); addPool(ctx, lx, lz, 1.9, PAL.warm, 0.26); }
  for (const s of [-1, 1]) S.lines.seg(D.x + s * 1.2, F, z1 - 0.35, D.x + s * 1.2, F + 1.35, z1 - 0.35, ctx.flat(PAL.line, 0.8)); // 대문 기둥
  // 차 들어오는 길과 차
  const drive = ctx.flat([0.0095, 0.01, 0.012], 1);
  S.ground.quad([13, y + 0.004, z1 + 9], [17, y + 0.004, z1 + 9], [17, y + 0.004, 4.6], [13, y + 0.004, 4.6], drive, 1, 4);
  for (const x of [13, 17]) S.lines.seg(x, y + 0.008, 4.6, x, y + 0.008, z1 + 9, ctx.flat(PAL.lineSoft, 0.7), 6);
  S.lines.seg(13, y + 0.008, 4.6, 17, y + 0.008, 4.6, ctx.flat(PAL.lineSoft, 0.7));
  car(ctx, 15, 8.1);
  // 테라스(유리문 앞)와, 줄을 따라 마당 문까지 가는 자갈길
  const pave = ctx.flat([0.021, 0.021, 0.024], 1), joint = ctx.flat(PAL.lineFaint, 1), tx0 = HOUSE.x1, tx1 = 12;
  S.ground.quad([tx0, y + 0.004, 2.7], [tx1, y + 0.004, 2.7], [tx1, y + 0.004, -2.7], [tx0, y + 0.004, -2.7], pave);
  if (full) { for (let x = tx0 + 0.875; x < tx1; x += 0.875) S.lines.seg(x, y + 0.008, -2.7, x, y + 0.008, 2.7, joint); for (let z = -1.8; z < 2.7; z += 0.9) S.lines.seg(tx0, y + 0.008, z, tx1, y + 0.008, z, joint); }
  S.lines.poly([tx0, y + 0.008, 2.7, tx1, y + 0.008, 2.7, tx1, y + 0.008, -2.7, tx0, y + 0.008, -2.7], ctx.flat(PAL.lineSoft, 0.9));
  S.ground.quad([tx1, y + 0.004, 0.75], [x1 + 0.35, y + 0.004, 0.75], [x1 + 0.35, y + 0.004, -0.75], [tx1, y + 0.004, -0.75], ctx.flat([0.024, 0.022, 0.019], 1), 4, 1);
  for (const s of [-1, 1]) S.lines.seg(tx1, y + 0.008, s * 0.75, x1 - 0.35, y + 0.008, s * 0.75, ctx.flat(PAL.path, 0.4), 4);
  if (full) {
    furn(ctx, 10.4, 1.75, 0.9, 0.9, 0.72, { line: 0.4 }); for (const [cx, cz] of [[9.65, 1.75], [11.15, 1.75]]) furn(ctx, cx, cz, 0.45, 0.45, 0.44, { line: 0.3 });
    lampAt(ctx, 10.4, F + 0.9, 1.75, 1.7, 0.24, { poolY: F + 0.74 });
    // 줄전구: 처마에서 기둥으로, 기둥에서 기둥으로. 줄은 그 아래를 지난다
    const ye = HOUSE.top - 0.18, posts = [[12.3, 3.3], [12.3, -3.3]], string = ctx.flat(PAL.lineSoft, 0.8), bulb = ctx.flat(PAL.warm, 0.95);
    for (const [px, pz] of posts) S.lines.seg(px, F, pz, px, F + 2.75, pz, ctx.flat(PAL.lineSoft, 1), 2);
    const strings = [[HOUSE.x1 + 0.5, ye, 2.9, 12.3, F + 2.75, 3.3], [HOUSE.x1 + 0.5, ye, -2.9, 12.3, F + 2.75, -3.3], [12.3, F + 2.75, 3.3, 12.3, F + 2.75, -3.3]];
    for (const [ax, ay, az, bx, by, bz] of strings) {
      const n = Math.round(Math.hypot(bx - ax, bz - az) / 0.36), line = [];
      for (let i = 0; i <= n; i++) { const u = i / n, sag = 4 * u * (1 - u) * 0.42; line.push(ax + (bx - ax) * u, ay + (by - ay) * u - sag, az + (bz - az) * u); if (i > 0 && i < n) S.leaves.pt(ax + (bx - ax) * u, ay + (by - ay) * u - sag - 0.05, az + (bz - az) * u, bulb); }
      S.lines.poly(line, string);
    }
  }
  // 텃밭: 테두리와 줄지어 선 포기들
  S.lines.poly([12.9, y + 0.01, -2.3, 18.7, y + 0.01, -2.3, 18.7, y + 0.01, -4.5, 12.9, y + 0.01, -4.5], ctx.flat(PAL.lineSoft, 0.9), true);
  const bed = rng('home-bed');
  for (let row = 0; row < 4; row++) for (let x = 13.2; x < 18.5; x += full ? 0.24 : 0.7) {
    const k = 0.45 + bed() * 0.7, pale = bed() < 0.12;
    S.leaves.pt(x + (bed() - 0.5) * 0.1, F + 0.12 + bed() * 0.22, -2.65 - row * 0.52 + (bed() - 0.5) * 0.08, ctx.flat(pale ? [0.5, 0.48, 0.42] : [PAL.leaf[0] * k, PAL.leaf[1] * k, PAL.leaf[2] * k], 1));
  }
  // 창고
  S.shell.box(16.4, F + 1.05, -10.5, 2.6, 2.1, 2, ctx.flat(SHELL, 0.34), { skip: '-y' }); S.lines.box(16.4, F + 1.05, -10.5, 2.6, 2.1, 2, ctx.flat(PAL.line, 0.6), { skip: '-y' });
  S.lines.poly([15, F + 2.1, -9.4, 15, F + 2.45, -11.6, 17.8, F + 2.45, -11.6, 17.8, F + 2.1, -9.4], ctx.flat(PAL.line, 0.6), true);
  // 긴 의자 (큰 나무 아래)
  S.xf.push().move(-7.4, F, 2.6).rotY(-0.62);
  furn(ctx, 0, 0, 1.6, 0.48, 0.44, { face: 0.28, line: 0.42 }); furn(ctx, 0, -0.26, 1.6, 0.07, 0.86, { face: 0.2, line: 0.3 });
  S.xf.pop();
  for (const t of YARD_TREES) addTree(ctx, t, Math.round(120 * t.r * t.r * leaves), { branches: true, blobs });
}

// 차 한 대: 낮은 몸통과 지붕, 바퀴 넷. 앞머리가 길 쪽(+Z)을 본다
function car(ctx, x, z) {
  const { S } = ctx, body = ctx.flat([0.03, 0.036, 0.05], 0.85), line = ctx.flat(PAL.line, 0.7), glass = ctx.flat(rgb('#5d7ea0'), 0.5);
  S.xf.push().move(x, F, z);
  S.shell.box(0, 0.52, 0, 1.8, 0.56, 4.4, body, { skip: '-y' }); S.lines.box(0, 0.52, 0, 1.8, 0.56, 4.4, line);
  const cabin = [[-0.82, 0.8, 1.05], [0.82, 0.8, 1.05], [0.72, 1.36, 0.45], [-0.72, 1.36, 0.45], [-0.72, 1.36, -1.25], [0.72, 1.36, -1.25], [0.82, 0.8, -1.9], [-0.82, 0.8, -1.9]];
  S.shell.quad(cabin[3], cabin[2], cabin[5], cabin[4], body);
  const seg = (a, b, sh) => S.lines.seg(cabin[a][0], cabin[a][1], cabin[a][2], cabin[b][0], cabin[b][1], cabin[b][2], sh);
  for (const [a, b] of [[0, 3], [1, 2], [4, 7], [5, 6], [3, 4], [2, 5]]) seg(a, b, line);
  for (const [a, b] of [[2, 3], [4, 5]]) seg(a, b, glass);
  for (const sx of [-0.9, 0.9]) for (const sz of [1.4, -1.4]) { S.xf.push().move(sx, 0.33, sz).rotZ(Math.PI / 2); S.lines.circle(0.33, 0, 12, ctx.flat(PAL.lineSoft, 1)); S.xf.pop(); }
  S.xf.pop();
}
