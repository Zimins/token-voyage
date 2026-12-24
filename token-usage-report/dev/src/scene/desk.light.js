// 책상 장면의 치수와 "구워 넣는 빛". 장면에는 조명이 없으므로(SPEC A.3) 빛은 만들 때 한 번 계산해 꼭짓점 색에 넣는다.
// 빛은 둘이다: 스탠드(따뜻한 호박색, 원뿔)와 노트북 화면(차가운 청백색, 넓은 면). 책상 아래는 상판의 그림자가 진다.
// 단위는 미터, 좌표계는 data/world.js 의 ①: 원점 = 컴퓨터(노트북 경첩의 한가운데), +X = 토큰 줄, +Z = 앉은 사람 쪽.
import { HUMAN } from '../data/world.js';
import { rgb } from './desk.build.js';

const D = HUMAN.desk;
export const DESK = Object.freeze({ x0: D.cx - D.w / 2, x1: D.cx + D.w / 2, z0: D.cz - D.d / 2, z1: D.cz + D.d / 2, t: D.thickness, floor: HUMAN.floorY });

// 노트북: 경첩이 X 축 위(z = 0)에 있고 화면은 +Z(앉은 사람)를 본다. 화면의 글은 +X 로 흐르고, 토큰 줄이 그 방향 그대로 화면 밖으로 이어진다.
export const LAPTOP = Object.freeze({ w: 0.312, d: 0.221, t: 0.012, back: -0.005, tilt: 0.3, sh: 0.206 });
const ST = Math.sin(LAPTOP.tilt), CT = Math.cos(LAPTOP.tilt);
export const SCREEN_NORMAL = Object.freeze([0, ST, CT]);
// 화면 위의 점: x = 가로, s = 경첩에서 화면을 따라 올라간 길이, lift = 화면에서 앞으로 띄운 거리
export function screenPoint(x, s, lift = 0, out = [0, 0, 0]) {
  out[0] = x; out[1] = LAPTOP.t + s * CT + lift * ST; out[2] = -s * ST + lift * CT;
  return out;
}

// 스탠드: 바닥판 → 팔꿈치 → 머리. 갓은 aim(책상 위의 점)을 향한다.
const unit = (v) => { const n = Math.hypot(v[0], v[1], v[2]); return [v[0] / n, v[1] / n, v[2] / n]; };
const HEAD = [-0.3, 0.42, -0.19], AIM = [-0.385, 0, 0.12];
const AXIS = unit([AIM[0] - HEAD[0], AIM[1] - HEAD[1], AIM[2] - HEAD[2]]);
export const LAMP = Object.freeze({
  base: [-0.44, 0, -0.255], elbow: [-0.49, 0.3, -0.285], head: HEAD, aim: AIM, axis: AXIS,
  shadeLength: 0.088, shadeRadius: 0.06, neckRadius: 0.024,
  bulb: [HEAD[0] + AXIS[0] * 0.05, HEAD[1] + AXIS[1] * 0.05, HEAD[2] + AXIS[2] * 0.05],
});

export const WARM = rgb('#ffb45e'), WARM_HOT = rgb('#ffe2b8'), COOL = rgb('#a8e6ff');
// 빛의 세기. FILL 은 방 안에 감도는 저녁 빛: 카메라 쪽 위에서 오는 옅고 푸른 빛으로, 불빛을 등진 면에도 모양을 준다.
const AMBIENT = [0.006, 0.0075, 0.011], FILL = [0.03, 0.04, 0.06], FILL_DIR = unit([-0.5, 0.5, 0.7]);
const LAMP_I = 0.4, SPILL_I = 0.006, SCREEN_I = 0.0105, BOUNCE_I = 0.0055;
const COS_IN = Math.cos(0.4), COS_OUT = Math.cos(0.84);
const SCREEN_SAMPLES = [];
for (const x of [-0.1, 0, 0.1]) for (const s of [0.06, 0.15]) SCREEN_SAMPLES.push(screenPoint(x, s));
const BULB_JITTER = [[0.07, 0, 0.02], [-0.06, 0, 0.05], [0.02, 0, -0.07], [-0.03, 0, -0.03], [0.11, 0, -0.05], [-0.1, 0, -0.02], [0.04, 0, 0.1], [-0.02, 0, 0.12]]; // 바닥 그림자의 가장자리를 무르게
// 스탠드 불빛이 상판에서 되튀는 빛: 불빛 웅덩이 위의 세 점이 위쪽으로 따뜻한 빛을 낸다
const BOUNCE = [[AIM[0], 0.004, AIM[2]], [AIM[0] + 0.1, 0.004, AIM[2] + 0.06], [AIM[0] - 0.06, 0.004, AIM[2] + 0.1]];
const smooth = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };

// 책상 아래의 점 p 에서 광원 q 로 가는 길이 상판에 막히는가
function underDesk(px, py, pz, qx, qy, qz) {
  if (py >= -0.002 || qy <= 0) return false;
  const t = -py / (qy - py), x = px + (qx - px) * t, z = pz + (qz - pz) * t;
  return x > DESK.x0 && x < DESK.x1 && z > DESK.z0 && z < DESK.z1;
}

// 점 (x, y, z), 법선 n 이 받는 빛 → out = [r, g, b]. 법선이 0 이면(선·점) 방향과 무관한 값을 준다. ambient = 0 이면 두 광원의 빛만.
export function lightAt(x, y, z, nx, ny, nz, out, ambient = 1) {
  const omni = nx === 0 && ny === 0 && nz === 0;
  // 스탠드
  const B = LAMP.bulb;
  let vx = B[0] - x, vy = B[1] - y, vz = B[2] - z;
  let d2 = vx * vx + vy * vy + vz * vz + 0.0008, d = Math.sqrt(d2);
  const cs = -(vx * AXIS[0] + vy * AXIS[1] + vz * AXIS[2]) / d;
  const spot = smooth(COS_OUT, COS_IN, cs);
  const ndl = omni ? 0.6 : Math.max(0, (nx * vx + ny * vy + nz * vz) / d);
  let lit = 1;
  if (y < -0.002) { lit = 0; for (const j of BULB_JITTER) if (!underDesk(x, y, z, B[0] + j[0], B[1], B[2] + j[2])) lit += 1 / BULB_JITTER.length; }
  const lamp = (LAMP_I * spot * ndl * lit) / d2;
  const spill = (SPILL_I * (omni ? 0.6 : 0.3 + 0.7 * ndl) * lit) / d2;
  const hot = spot * spot;
  // 상판에서 되튄 빛 (상판 위의 물건만 받는다)
  let bounce = 0;
  if (y > 0.002) for (const s of BOUNCE) {
    vx = s[0] - x; vy = s[1] - y; vz = s[2] - z;
    d2 = vx * vx + vy * vy + vz * vz + 0.004; d = Math.sqrt(d2);
    bounce += (BOUNCE_I * (-vy / d) * (omni ? 0.6 : Math.max(0, (nx * vx + ny * vy + nz * vz) / d))) / d2;
  }
  // 화면
  let screen = 0;
  for (const s of SCREEN_SAMPLES) {
    vx = s[0] - x; vy = s[1] - y; vz = s[2] - z;
    d2 = vx * vx + vy * vy + vz * vz + 0.0006; d = Math.sqrt(d2);
    const out2 = -(vx * SCREEN_NORMAL[0] + vy * SCREEN_NORMAL[1] + vz * SCREEN_NORMAL[2]) / d; // 화면이 그 점을 얼마나 바로 보는가
    if (out2 <= 0 || underDesk(x, y, z, s[0], s[1], s[2])) continue;
    screen += (SCREEN_I * out2 * (omni ? 0.6 : Math.max(0, (nx * vx + ny * vy + nz * vz) / d))) / d2;
  }
  const fill = ambient * (omni ? 0.5 : Math.max(0, nx * FILL_DIR[0] + ny * FILL_DIR[1] + nz * FILL_DIR[2]));
  for (let i = 0; i < 3; i++) out[i] = (lamp + spill) * (WARM[i] + (WARM_HOT[i] - WARM[i]) * hot) + bounce * WARM[i] + screen * COOL[i] + AMBIENT[i] * ambient + FILL[i] * fill;
  return out;
}

const L = [0, 0, 0];
// 빛을 받는 면: 색 = 바탕색(albedo) × 빛 + 스스로 내는 빛(emit)
export function lit(albedo, { alpha = 1, emit = null, gain = 1 } = {}) {
  return (x, y, z, nx, ny, nz, out) => {
    lightAt(x, y, z, nx, ny, nz, L);
    for (let i = 0; i < 3; i++) out[i] = albedo[i] * L[i] * gain + (emit ? emit[i] : 0);
    out[3] = alpha;
  };
}
// 모서리 선: 어둠 속에서도 보이는 바탕색(base)에 그 자리의 빛을 더한다 → 불빛 속의 선은 밝고 따뜻하다
export function edge(base, { k = 0.35, alpha = 1 } = {}) {
  return (x, y, z, nx, ny, nz, out) => {
    lightAt(x, y, z, 0, 0, 0, L);
    for (let i = 0; i < 3; i++) out[i] = base[i] + L[i] * k;
    out[3] = alpha;
  };
}
