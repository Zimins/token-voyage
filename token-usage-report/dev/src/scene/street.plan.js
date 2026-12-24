// 동네의 배치를 정하는 순수 함수 (씨앗 고정, three.js 없음). home · street 레이어가 같은 배치를 그린다.
// 단위 m, 좌표계는 data/world.js 의 ①: 원점 = 내 컴퓨터, +X = 토큰 줄(동쪽), +Z = 남쪽.
// 본보기 동네다. 실제 주소나 지도가 아니고, 모든 치수는 HUMAN(대표값)에서 나온다.
//   대지 한 칸 = 마당 크기(32 × 26). 한 블록 = 대지 5 × 2 칸. 블록 사이에 길(폭 10)이 있다.
//   우리 집은 블록의 가운데 칸이고, 그 동쪽 두 칸(앞뒤 줄 모두)은 공원이다: 줄은 마당 문을 나서 공원을 가로지른다.
//   공원 동쪽의 남북 길(x = seamX) 너머는 격자가 어긋나 있어, 동서 길 하나가 z = 0 에 놓인다: 줄은 그 길 한가운데를 따라 달린다.
import { HUMAN } from '../data/world.js';
import { hash01 } from '../util/rng.js';

const Y = HUMAN.yard, ST = HUMAN.street;
const yardX0 = Y.cx - Y.w / 2, yardZ0 = Y.cz - Y.d / 2, yardZ1 = Y.cz + Y.d / 2;
export const LOT = Object.freeze({ w: Y.w, d: Y.d, cols: 5, ours: 2 });
const VERGE_Z = ST.z - yardZ1, VERGE_X = 9;        // 대지 경계에서 길 중심선까지
export const GRID = Object.freeze({
  blockW: LOT.w * LOT.cols, blockD: LOT.d * 2,
  pitchX: LOT.w * LOT.cols + 2 * VERGE_X, pitchZ: LOT.d * 2 + 2 * VERGE_Z,
  westX0: yardX0 - LOT.ours * LOT.w, westZ0: yardZ0 - LOT.d,             // 우리 블록의 북서 모서리
  seamX: yardX0 - LOT.ours * LOT.w + LOT.w * LOT.cols + VERGE_X,          // 이 남북 길의 동쪽은 격자가 어긋난다
  eastZ0: VERGE_Z,                                                        // 동쪽 블록의 북쪽 끝 (길 중심선 z = 0 에서 VERGE_Z)
  vergeX: VERGE_X, vergeZ: VERGE_Z, road: ST.width, carriage: 6, walk: 2,
});
export const PARK = Object.freeze({ x0: yardX0 + LOT.w, x1: GRID.westX0 + GRID.blockW, z0: GRID.westZ0, z1: yardZ1 });
export const DETAIL_RADIUS = 900, FAR_RADIUS = 2700;

const smooth = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
const lerp = (a, b, t) => a + (b - a) * t;
// 격자 해시를 부드럽게 이은 값 (0..1): 동네의 들쭉날쭉한 가장자리에 쓴다
function noise(x, z, seed) {
  const ix = Math.floor(x), iz = Math.floor(z), fx = x - ix, fz = z - iz, sx = fx * fx * (3 - 2 * fx), sz = fz * fz * (3 - 2 * fz);
  const h = (a, b) => hash01((a + 4096) * 8192 + (b + 4096), seed);
  return lerp(lerp(h(ix, iz), h(ix + 1, iz), sx), lerp(h(ix, iz + 1), h(ix + 1, iz + 1), sx), sz);
}
// 그 자리에 집이 들어서 있을 정도 (0..1): 가운데는 빽빽하고, 바깥으로 갈수록 드문드문하다가 끝난다
export function townDensity(x, z) {
  const d = Math.hypot(x, z);
  if (d < 420) return 1;
  const edge = 1 - smooth(1500, FAR_RADIUS, d), patchy = noise(x / 620, z / 620, 77) * 0.75 + noise(x / 210, z / 210, 78) * 0.25;
  return Math.min(1, Math.max(0, edge * (1 - smooth(420, 1500, d) * 0.85) + (patchy - 0.5) * 1.5 * smooth(420, 900, d)));
}

// 블록 (east: 어긋난 동쪽 격자인가, ix · iz: 격자 번호) → { x0, x1, z0, z1 } (대지의 범위)
export function blockRect(east, ix, iz) {
  const x0 = east ? GRID.seamX + GRID.vergeX + ix * GRID.pitchX : GRID.westX0 + ix * GRID.pitchX;
  const z0 = east ? GRID.eastZ0 + iz * GRID.pitchZ : GRID.westZ0 + iz * GRID.pitchZ;
  return { x0, x1: x0 + GRID.blockW, z0, z1: z0 + GRID.blockD };
}
const blockKey = (east, ix, iz) => ((east ? 1 : 0) * 4096 + (ix + 64)) * 4096 + (iz + 64);

// 블록 하나의 가로등 7개: 보도 위, 블록 둘레를 따라
function blockLamps(b, out, extra) {
  const zs = b.z1 + GRID.vergeZ - GRID.carriage / 2 - 1, zn = b.z0 - GRID.vergeZ + GRID.carriage / 2 + 1;
  const xw = b.x0 - GRID.vergeX + GRID.carriage / 2 + 1, xe = b.x1 + GRID.vergeX - GRID.carriage / 2 - 1;
  // ax · az = 등의 팔이 뻗는 쪽 (길 쪽)
  for (let k = 0; k < 3; k++) out.push({ x: b.x0 + 16 + 64 * k, z: zs, ax: 0, az: 1, ...extra });
  for (let k = 0; k < 2; k++) out.push({ x: b.x0 + 48 + 64 * k, z: zn, ax: 0, az: -1, ...extra });
  out.push({ x: xw, z: b.z0 + 13, ax: -1, az: 0, ...extra }, { x: xe, z: b.z0 + 45, ax: 1, az: 0, ...extra }); // 동쪽 등은 줄(z=0)을 비켜 선다
}

// 집 한 채: 대지 (x0, z0) 의 길 쪽으로 붙여 짓는다. front = +1(남쪽 길을 본다) | -1(북쪽 길)
function houseOn(x0, z0, front, key) {
  const h = (i) => hash01(key, 100 + i);
  const w = 9.5 + h(0) * 4, d = 7.5 + h(1) * 2.5, storeys = h(2) < 0.3 ? 2 : 1;
  const x = x0 + LOT.w / 2 + (h(3) - 0.5) * (LOT.w - w - 9), setback = 5.5 + h(4) * 3;
  const z = front > 0 ? z0 + LOT.d - setback - d / 2 : z0 + setback + d / 2;
  const house = { lot: { x0, z0 }, x, z, w, d, ridge: h(5) < 0.62 ? 'x' : 'z', wallH: storeys === 2 ? 5.5 : 3, rise: 1.7 + h(6) * 0.8, storeys, front, key, annex: null, tone: h(9) };
  if (h(7) < 0.42) { // 옆에 붙은 차고
    const side = h(8) < 0.5 ? -1 : 1, aw = 3.4, ad = 5.6;
    house.annex = { x: x + side * (w / 2 + aw / 2), z: front > 0 ? z + d / 2 - ad / 2 : z - d / 2 + ad / 2, w: aw, d: ad, h: 2.6 };
  }
  return house;
}

// 공원: 구불구불한 길 두 갈래, 연못, 가로등, 나무, 긴 의자. 줄(z = 0)은 서쪽 문에서 동쪽 문으로 곧게 가로지른다.
export function planPark() {
  const { x0, x1, z0, z1 } = PARK, w = x1 - x0;
  const main = [], cross = [];
  for (let i = 0; i <= 32; i++) { const t = i / 32; main.push([x0 + w * t, Math.sin(t * Math.PI * 2) * 5.2 * Math.sin(Math.PI * t) ** 0.6]); }
  for (let i = 0; i <= 32; i++) { const t = i / 32; cross.push([x0 + w * 0.36 + Math.sin(t * Math.PI * 1.5 + 0.4) * 6.5 - 4, z1 + (z0 - z1) * t]); }
  const pond = { x: x0 + w * 0.68, z: -21, rx: 11.5, rz: 7.5 };
  const near = (path, x, z, r) => path.some((p) => Math.hypot(p[0] - x, p[1] - z) < r);
  const lamps = [];
  for (const t of [0.12, 0.37, 0.63, 0.88]) { const p = main[Math.round(t * 32)]; lamps.push({ x: p[0], z: p[1] + (p[1] > 0 ? 1.8 : -1.8), park: true }); }
  for (const t of [0.3, 0.72]) { const p = cross[Math.round(t * 32)]; lamps.push({ x: p[0] + 1.8, z: p[1], park: true }); }
  const trees = [];
  for (let i = 0, n = 0; i < 400 && n < 46; i++) {
    const x = x0 + 3 + hash01(i, 301) * (w - 6), z = z0 + 3 + hash01(i, 302) * (z1 - z0 - 6), r = 2 + hash01(i, 303) * 2.4;
    if (Math.abs(z) < r + 2.2) continue;                                                        // 줄이 지나는 자리는 비운다
    if (near(main, x, z, r + 1.6) || near(cross, x, z, r + 1.6)) continue;
    if (((x - pond.x) / (pond.rx + r)) ** 2 + ((z - pond.z) / (pond.rz + r)) ** 2 < 1) continue;
    if (lamps.some((l) => Math.hypot(l.x - x, l.z - z) < r + 1) || trees.some((t) => Math.hypot(t.x - x, t.z - z) < (t.r + r) * 0.72)) continue;
    trees.push({ x, z, r, h: r * 1.5 + 2.5 + hash01(i, 304) * 2, key: 5000 + i }); n++;
  }
  const benches = [{ x: lamps[1].x + 2.4, z: lamps[1].z + 0.6, rot: 0.25 }, { x: lamps[2].x - 2.6, z: lamps[2].z - 0.5, rot: -0.2 }, { x: pond.x - 4, z: pond.z + pond.rz + 2.2, rot: 0.1 }];
  return { x0, x1, z0, z1, paths: [main, cross], pond, lamps, trees, benches, gates: [{ x: x0, z: 0 }, { x: x1, z: 0 }] };
}

// 동네 전체. detail 안쪽은 집·나무·가로등을 하나하나, 그 밖(far 까지)은 불빛만.
export function planNeighbourhood({ detail = DETAIL_RADIUS, far = FAR_RADIUS } = {}) {
  const blocks = [], houses = [], lamps = [], trees = [], farLights = [];
  const park = planPark();
  for (const east of [false, true]) {
    const nx = Math.ceil(far / GRID.pitchX) + 1, nz = Math.ceil(far / GRID.pitchZ) + 1;
    for (let ix = east ? 0 : -nx; ix <= (east ? nx : 0); ix++) for (let iz = -nz; iz <= nz; iz++) {
      const b = blockRect(east, ix, iz), cx = (b.x0 + b.x1) / 2, cz = (b.z0 + b.z1) / 2, dist = Math.hypot(cx, cz);
      if (dist > far) continue;
      const key = blockKey(east, ix, iz), home = !east && ix === 0 && iz === 0, density = home ? 1 : townDensity(cx, cz);
      if (density < 0.12) continue;                                                             // 들판
      const kind = home ? 'home' : hash01(key, 11) < 0.045 && dist > 260 ? 'green' : 'houses';
      if (dist > detail) { // 멀리: 불빛만
        // 집이 있을 자리마다 창 두세 개: 가까운 동네의 불빛과 같은 결로 이어진다
        if (kind !== 'green') for (let c = 0; c < LOT.cols; c++) for (let r = 0; r < 2; r++) {
          const lk = key * 16 + c * 2 + r;
          if (hash01(lk, 51) > density + 0.08 || hash01(lk, 52) < 0.05) continue;
          const hx = b.x0 + (c + 0.5) * LOT.w + (hash01(lk, 21) - 0.5) * 8, hz = b.z0 + (r + 0.5) * LOT.d + (hash01(lk, 22) - 0.5) * 6, n = 2 + Math.floor(hash01(lk, 23) * 1.7);
          for (let i = 0; i < n; i++) farLights.push({ x: hx + (hash01(lk * 8 + i, 24) - 0.5) * 7, z: hz + (hash01(lk * 8 + i, 25) - 0.5) * 5, lamp: false, tone: hash01(lk * 8 + i, 26) });
        }
        if (density > 0.25) { const at = farLights.length; blockLamps(b, farLights, { lamp: true, tone: 0 }); for (let i = at; i < farLights.length; i++) { farLights[i].x += farLights[i].ax * 1.3; farLights[i].z += farLights[i].az * 1.3; } }
        continue;
      }
      blocks.push({ ...b, kind, key, dist });
      blockLamps(b, lamps, {});
      // 길가 나무: 남북 두 변의 풀밭 띠에 16 m 마다 (가로등 자리는 건너뛴다)
      for (let k = 0; k < 10; k++) for (const south of [true, false]) {
        const tk = key * 32 + k * 2 + (south ? 1 : 0);
        if (hash01(tk, 31) < 0.22) continue;
        const x = b.x0 + 8 + 16 * k + (hash01(tk, 32) - 0.5) * 2, z = south ? b.z1 + 4.6 : b.z0 - 4.6;
        if (home && south && Math.abs(x - HUMAN.door.x) < 5) continue;                             // 우리 집 대문 앞은 비운다
        trees.push({ x, z, r: 2.1 + hash01(tk, 33) * 1.2, h: 5.5 + hash01(tk, 34) * 2.5, key: tk, street: true });
      }
      if (kind === 'green') { // 작은 숲
        for (let i = 0; i < 34; i++) { const tk = key * 64 + i; trees.push({ x: b.x0 + 4 + hash01(tk, 41) * (GRID.blockW - 8), z: b.z0 + 4 + hash01(tk, 42) * (GRID.blockD - 8), r: 2.2 + hash01(tk, 43) * 2.6, h: 6 + hash01(tk, 44) * 4, key: tk }); }
        continue;
      }
      for (let c = 0; c < LOT.cols; c++) for (let r = 0; r < 2; r++) {
        const x0 = b.x0 + c * LOT.w, z0 = b.z0 + r * LOT.d, lk = key * 16 + c * 2 + r;
        if (home && (c > LOT.ours || (c === LOT.ours && r === 1))) continue;                      // 공원과 우리 집
        if (hash01(lk, 51) > density + 0.08 || hash01(lk, 52) < 0.05) continue;                   // 빈 터
        const house = houseOn(x0, z0, r === 1 ? 1 : -1, lk);
        house.dist = Math.hypot(house.x, house.z);
        houses.push(house);
        // 마당 나무 0~2 그루: 집의 뒤쪽이나 옆
        for (let i = 0; i < 2; i++) {
          if (hash01(lk * 4 + i, 61) < 0.45) continue;
          const tx = x0 + 3.5 + hash01(lk * 4 + i, 62) * (LOT.w - 7), tz = house.front > 0 ? z0 + 3 + hash01(lk * 4 + i, 63) * 5 : z0 + LOT.d - 3 - hash01(lk * 4 + i, 63) * 5;
          trees.push({ x: tx, z: tz, r: 1.8 + hash01(lk * 4 + i, 64) * 1.8, h: 4.5 + hash01(lk * 4 + i, 65) * 3.5, key: lk * 4 + i });
        }
      }
    }
  }
  for (const t of trees) t.dist = Math.hypot(t.x, t.z);
  for (const l of lamps) l.dist = Math.hypot(l.x, l.z);
  return { blocks, houses, lamps, trees, park, farLights };
}

// 기본 배치는 한 번만 계산해 두 레이어가 함께 쓴다 (순수 함수의 결과라 언제 불러도 같다)
let memo = null;
export function neighbourhood() { return memo ?? (memo = planNeighbourhood()); }
