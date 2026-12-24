// 지방 레이어 (view.log 4.4 … 6.2): 도시를 둘러싼 나라. 불빛의 무리로 보이는 이웃 도시들, 그 사이를 잇는 길, 그리고 곧은 토큰 줄 아래로 땅이 굽어 내려가기 시작하는 모습.
// 단위: 1 = 100 km. 지구는 (0, -R, 0) 에 중심을 둔 구이고, 줄은 원점에서 +X 로 곧게 나간다: 1,000 km 지점에서 줄은 지면보다 약 78 km 높다.
// 도시와 길은 도시 레이어와 같은 설계(scene/region.plan.js)를 쓴다: 실제 지도가 아니라 씨앗에서 나온 "어느 나라"다. 경위선만 app.home 의 실제 위도 · 경도를 따른다.
// 실제 육지 마스크(data/landmask.js)로 바다에 놓인 마을과 길을 지우고 해안선을 점으로 찍는다.
import { DynamicDrawUsage, Group } from 'three';
import { THEME, hexToRgb } from '../util/color.js';
import { rng } from '../util/rng.js';
import { smoothstep } from '../util/ease.js';
import { EARTH } from '../data/world.js';
import { FACTS } from '../data/facts.js';
import { isLand } from '../data/landmask.js';
import { geoToLocal, pointMaterial, points } from './kit.js';
import { CITY, edgePoint, getPlan } from './region.plan.js';
import { MARKS, clashes, heightAbove } from './city.marks.js';
import { glowMaterial, glowMesh, lightBatch, lightMaterial, ribbonBatch, ribbonMaterial, setDash, tintedLines } from './city.fx.js';

const DEG = Math.PI / 180;
const R = EARTH.radius / 1e5;
const RANGE = [4.4, 4.8, 5.8, 6.2];
const AMBER = hexToRgb(THEME.amber), SODIUM = [1, 0.6, 0.27], WARM = [1, 0.86, 0.68], COOL = [0.86, 0.91, 1];
const GRID = [0.3, 0.4, 0.58], PLUMB = [0.46, 0.58, 0.78];
const CAP = 34;                   // 경위선을 그리는 범위 (집에서 잰 각거리, 도)
const DROPS = [1000, 2000];       // "지면은 … 아래" 라벨을 붙이는 거리 (km)
const ROUND = FACTS.earthRadius.source;   // 굽은 땅의 높이는 지구 반경에서 계산한다

// 설계 좌표(km, 동쪽 x · 남쪽 z) → 지구 곡면 위의 점. 원점에서 잰 거리와 방위를 지킨다. lift = 지면 위 높이(단위).
export function place(x, z, out, lift = 0) {
  const d = Math.hypot(x, z), a = d / 100 / R, r = R + lift;
  if (d < 1e-9) { out[0] = 0; out[1] = lift; out[2] = 0; return out; }
  const h = r * Math.sin(a);
  out[0] = (h * x) / d; out[1] = r * Math.cos(a) - R; out[2] = (h * z) / d;
  return out;
}
// 줄 위의 점 (d, 0, 0) 바로 아래(지구 중심 쪽)의 지면
export function below(d, out, lift = 0) {
  const n = Math.hypot(d, R), r = R + lift;
  out[0] = (r * d) / n; out[1] = (r * R) / n - R; out[2] = 0;
  return out;
}
// 설계 좌표 → 위도 · 경도 (geoToLocal 의 역). out = [위도, 경도] (도)
export function toGeo(x, z, home, out) {
  const d = Math.hypot(x, z), a = d / 100 / R, s = d > 1e-9 ? Math.sin(a) / d : 0;
  const e = x * s, n = -z * s, u = Math.cos(a), la0 = home.lat * DEG, lo0 = home.lon * DEG;
  const gx = -Math.sin(lo0) * e - Math.sin(la0) * Math.cos(lo0) * n + Math.cos(la0) * Math.cos(lo0) * u;
  const gy = Math.cos(lo0) * e - Math.sin(la0) * Math.sin(lo0) * n + Math.cos(la0) * Math.sin(lo0) * u;
  const gz = Math.cos(la0) * n + Math.sin(la0) * u;
  out[0] = Math.asin(Math.max(-1, Math.min(1, gz))) / DEG; out[1] = Math.atan2(gy, gx) / DEG;
  return out;
}
// 사다리에서 "나라 안의 두 도시" 단계(나라마다 어느 일반 단계의 자리를 대신한다)를 찾는다. 이름과 거리는 사다리가 정한다.
// 이 레이어가 보여 줄 수 있는 거리일 때만 돌려준다: 없거나 더 먼 나라(미국 · 일본 …)에서는 건너편 도시를 그리지 않는다.
export function pairStage(journey) {
  const s = journey?.stages?.find((q) => q.variant) ?? null;
  return s && s.m >= 5e4 && s.m <= 1.6e6 ? s : null;
}

export function createLayer(app) {
  const plan = getPlan(), object = new Group();
  let home = app.home ?? { lat: 0, lon: 0 };
  const ll = [0, 0], q = [0, 0, 0], q2 = [0, 0, 0];
  const onLand = (x, z) => { toGeo(x, z, home, ll); return isLand(ll[0], ll[1]); };

  const lightMat = lightMaterial(app, { minPx: 1.4, maxPx: 7, twinkle: 0.1 });
  const roadMat = ribbonMaterial(app, { flow: 0.5 });
  const hazeMat = glowMaterial(app, [1, 0.62, 0.3]);
  const coastMat = pointMaterial(app, '#5d83b5', 1.5, 0.55);
  lightMat.uniforms.uGlobe.value = R; roadMat.uniforms.uGlobe.value = R; hazeMat.uniforms.uGlobe.value = R;

  // ── 땅 위의 것들: 불빛 · 길 · 빛무리. (집이 바뀌면 다시 짓는다)
  let lights = null, roads = null, haze = null, coast = null, lightCount = 0;
  function buildGround() {
    for (const o of [lights, roads, haze, coast]) if (o) { object.remove(o); o.geometry.dispose(); }
    const rand = rng('region:lights'), L = lightBatch(rand), glow = [];
    const tint = () => { const u = rand(); return u < 0.48 ? AMBER : u < 0.75 ? SODIUM : u < 0.94 ? WARM : COOL; };
    const dot = (x, z, size, rank, bright) => { place(x, z, q, 0.008); L.add(q[0], q[1], q[2], size, rank, bright, tint()); };
    // 우리 도시: 도시 레이어와 같은 분포 (도심 · 시가지 · 교외 · 부도심), 강은 비운다
    const blob = (n, cx, cz, sigma, rankLo) => {
      for (let i = 0; i < n; i++) {
        const x = cx + rand.normal() * sigma, z = cz + rand.normal() * sigma;
        if (plan.river.bank(x, z) > 0.06) dot(x, z, 0.003, rankLo + (1 - rankLo) * rand(), 0.6 + 0.4 * rand());
      }
    };
    blob(420, CITY.downtown[0], CITY.downtown[1], 1.25, 0);
    blob(1100, CITY.centre[0], CITY.centre[1], 4.6, 0);
    blob(950, CITY.centre[0] - 1, CITY.centre[1] + 0.8, 10.5, 0.1);
    for (const s of plan.subcentres) blob(70, s[0], s[1], s[2] * 0.85, 0);
    glow.push(CITY.centre[0], 0, CITY.centre[1], 13, 0.26, CITY.centre[0], 0, CITY.centre[1], 34, 0.1);
    // 이웃 도시와 마을: 등급이 높을수록 불빛이 많고 끝까지 남는다
    const kept = new Set([0]);
    for (const t of plan.towns) {
      if (t.id === 0 || (Math.hypot(t.x, t.z) > 150 && !onLand(t.x, t.z))) continue;
      kept.add(t.id);
      const n = [5, 18, 80, 360][t.tier], lo = [0.45, 0.2, 0, 0][t.tier];
      const turn = t.seed * Math.PI, c = Math.cos(turn), s = Math.sin(turn), long = 1 + 0.7 * ((t.seed * 7.31) % 1);
      for (let i = 0; i < n; i++) {
        const core = t.tier >= 2 && rand() < 0.3 ? 0.35 : 1, u = rand.normal() * t.r * 0.5 * core * long, v = rand.normal() * t.r * 0.5 * core;
        dot(t.x + u * c - v * s, t.z + u * s + v * c, 0.003, lo + (1 - lo) * rand() ** (core < 1 ? 2 : 1.2), 0.55 + 0.45 * rand());
      }
      // 한가운데의 큰 불빛 몇 개: 멀리서도 도시가 한 덩어리의 빛으로 보인다
      for (let i = 0; i < t.tier + 1; i++) { place(t.x + rand.normal() * t.r * 0.14, t.z + rand.normal() * t.r * 0.14, q, 0.008); L.add(q[0], q[1], q[2], t.r * 0.012, 0, 0.9, WARM); }
      if (t.tier >= 1) glow.push(t.x, 0, t.z, t.r * 3.1, [0, 0.14, 0.27, 0.38][t.tier]);
    }
    lights = L.build(lightMat); lights.renderOrder = 10; lightCount = L.count;

    // 길: 도시 사이의 고속도로와 국도, 마을로 가는 샛길. 헤드라이트와 미등이 길을 따라 흐른다.
    const B = ribbonBatch(), p2 = [0, 0];
    const LOOK = [
      { half: 0.0002, minPx: 1.0, bright: 0.11, flow: 0.22, tone: 0, stretch: 1.5 },
      { half: 0.0003, minPx: 1.35, bright: 0.24, flow: 0.55, tone: 0.12, stretch: 1.1 },
      { half: 0.0004, minPx: 1.8, bright: 0.34, flow: 1, tone: 0.28, stretch: 0.7 }];
    for (const e of plan.edges) {
      if (!kept.has(e.a) || !kept.has(e.b)) continue;
      const pts = [], w = [];
      for (let k = 0, n = Math.max(2, Math.ceil(e.length / 4)); k <= n; k++) {
        edgePoint(e, k / n, p2); place(p2[0], p2[1], q, 0.004); pts.push(q[0], q[1], q[2]);
        w.push(onLand(p2[0], p2[1]) ? 1 : 0);
      }
      B.add(pts, { ...LOOK[e.level], seed: e.seed }, w);
    }
    for (const h of plan.highways) if (h.ring) { const pts = []; for (const c of h.pts) { place(c[0], c[1], q, 0.004); pts.push(q[0], q[1], q[2]); } B.add(pts, { ...LOOK[1], seed: h.seed }); }
    // 강: 도시를 지나 양쪽으로 흘러 나가다 흐려진다
    const river = plan.river, bank = [], fade = [];
    for (let i = 0; i < river.n; i += 2) {
      place(river.x[i], river.z[i], q, 0.003); bank.push(q[0], q[1], q[2]);
      fade.push(1 - smoothstep(90, 205, Math.hypot(river.x[i], river.z[i])));
    }
    B.add(bank, { half: 0.0016, minPx: 1.5, bright: 0.55, flow: 0, tone: 2 }, fade);
    roads = B.build(roadMat); roads.renderOrder = -10;
    haze = glowMesh(glow, hazeMat, (x, z, out) => place(x, z, out, 0.002)); haze.renderOrder = -15;
    object.add(haze, roads, lights);

    // 해안선: 바다와 맞닿은 육지 칸에 점을 찍는다.
    {
      const pos = [], step = 0.25, land = (la, lo) => isLand(la, ((lo + 540) % 360) - 180);
      for (let la = Math.max(-89, home.lat - 27); la <= Math.min(89, home.lat + 27); la += step) {
        for (let lo = home.lon - 40; lo <= home.lon + 40; lo += step) {
          if (!land(la, lo) || (land(la + step, lo) && land(la - step, lo) && land(la, lo + step) && land(la, lo - step))) continue;
          geoToLocal(la, lo, home, R, q, 0.003);
          if (Math.hypot(q[0], q[1] + R, q[2]) > 0 && Math.acos(Math.max(-1, Math.min(1, (q[1] + R) / (R + 0.003)))) < 27 * DEG) pos.push(q[0], q[1], q[2]);
        }
      }
      coast = points(pos, coastMat); coast.renderOrder = -12; coast.frustumCulled = false;
      object.add(coast);
    }
  }

  // ── 경위선: 집의 실제 위도 · 경도에 맞춘 1° 와 5° 격자. 땅이 굽은 것이 이 선들에서 먼저 보인다.
  const FINE = 15000, COARSE = 4200;
  const fine = tintedLines(app, new Float32Array(FINE * 6), new Float32Array(FINE * 6)), coarse = tintedLines(app, new Float32Array(COARSE * 6), new Float32Array(COARSE * 6));
  fine.renderOrder = -30; coarse.renderOrder = -29;
  const fineMat = fine.material, coarseMat = coarse.material;
  fineMat.uniforms.uGlobe.value = R; coarseMat.uniforms.uGlobe.value = R;
  function buildGrid() {
    const used = [0, 0], sets = [fine, coarse], caps = [FINE, COARSE];
    const cosCap = Math.cos(CAP * DEG);
    const seg = (la1, lo1, la2, lo2, which, gain) => {
      geoToLocal(la1, lo1, home, R, q, 0.0015); geoToLocal(la2, lo2, home, R, q2, 0.0015);
      const c1 = (q[1] + R) / (R + 0.0015), c2 = (q2[1] + R) / (R + 0.0015);
      if (c1 < cosCap || c2 < cosCap || used[which] >= caps[which]) return;
      const P = sets[which].geometry.attributes.position.array, C = sets[which].geometry.attributes.color.array, j = used[which]++ * 6;
      const near = which ? 14 : 5, far = which ? CAP : 15;
      const f1 = gain * (1 - smoothstep(near, far, Math.acos(Math.min(1, c1)) / DEG)), f2 = gain * (1 - smoothstep(near, far, Math.acos(Math.min(1, c2)) / DEG));
      if (f1 + f2 < 0.004) return;
      P[j] = q[0]; P[j + 1] = q[1]; P[j + 2] = q[2]; P[j + 3] = q2[0]; P[j + 4] = q2[1]; P[j + 5] = q2[2];
      for (let k = 0; k < 3; k++) { C[j + k] = GRID[k] * f1; C[j + 3 + k] = GRID[k] * f2; }
    };
    const la0 = Math.round(home.lat), lo0 = Math.round(home.lon);
    for (let la = Math.max(-89, la0 - CAP); la <= Math.min(89, la0 + CAP); la++) {
      const which = la % 5 === 0 ? 1 : 0;
      for (let lo = -180; lo < 180; lo++) seg(la, lo, la, lo + 1, which, which ? 0.62 : 0.3);
    }
    for (let lo = lo0 - 180; lo < lo0 + 180; lo++) {
      const which = lo % 5 === 0 ? 1 : 0;
      for (let la = Math.max(-89, la0 - CAP); la < Math.min(89, la0 + CAP); la++) seg(la, lo, la + 1, lo, which, which ? 0.62 : 0.3);
    }
    for (let i = 0; i < 2; i++) {
      const g = sets[i].geometry;
      g.setDrawRange(0, used[i] * 2); g.attributes.position.needsUpdate = true; g.attributes.color.needsUpdate = true;
    }
  }

  // ── 빗: 줄의 그림자(줄 바로 아래의 지면을 따라가는 선)와, 줄에서 지면까지 내린 수직선. 멀어질수록 이빨이 길어진다 = 땅이 굽어 내려간다.
  const combPos = [], combCol = [], combAt = [], push = (a, b, ga, gb, at) => { combPos.push(a[0], a[1], a[2], b[0], b[1], b[2]); for (let k = 0; k < 3; k++) combCol.push(PLUMB[k] * ga); for (let k = 0; k < 3; k++) combCol.push(PLUMB[k] * gb); combAt.push(at, at); };
  for (let d = 0; d < 26; d += 0.1) { below(d, q, 0.002); below(d + 0.05, q2, 0.002); push(q, q2, 0.42, 0.42, d + 0.05); }
  for (let d = 1; d <= 26; d++) { below(d, q, 0.002); q2[0] = d; q2[1] = 0; q2[2] = 0; push(q2, q, d % 5 === 0 ? 0.75 : 0.42, d % 5 === 0 ? 0.5 : 0.22, d); }
  const comb = tintedLines(app, combPos, combCol); comb.renderOrder = 18;
  const combMat = comb.material;
  combMat.uniforms.uGlobe.value = R;
  // 빗은 내 줄이 닿은 데까지만 그린다: 줄이 없는 곳에 수직선만 떠 있으면 안 된다
  const combColAttr = comb.geometry.attributes.color;
  function tintComb(reachM) {
    const C = combColAttr.array;
    for (let v = 0; v < combAt.length; v++) { const on = combAt[v] * 1e5 <= reachM ? 1 : 0; for (let k = 0; k < 3; k++) C[v * 3 + k] = combCol[v * 3 + k] * on; }
    combColAttr.needsUpdate = true;
  }

  // ── 줄 위의 눈금 (이름난 길이) 과 두 도시 단계의 수직선: 보기 배율을 따라가므로 매 프레임 고쳐 쓴다
  const marks = MARKS.filter((m) => m.layer === 'region');
  const ticks = tintedLines(app, new Float32Array((marks.length * 2 + 2) * 6), new Float32Array((marks.length * 2 + 2) * 6)); ticks.renderOrder = 20;
  const tickPosAttr = ticks.geometry.attributes.position, tickColAttr = ticks.geometry.attributes.color;
  tickPosAttr.setUsage(DynamicDrawUsage); tickColAttr.setUsage(DynamicDrawUsage);
  const tickPos = tickPosAttr.array, tickCol = tickColAttr.array;
  object.add(fine, coarse, comb, ticks);

  // ── 두 도시 단계 (예: 서울에서 부산까지): 그 거리만큼 간 줄 아래에 "건너편 도시"의 불빛과, 거기까지 굽이굽이 가는 길
  let pair = null, pairX = 0, pairLights = null, pairRoad = null, pairHaze = null, pairCity = false, pairAhead = false;
  function buildPair() {
    for (const o of [pairLights, pairRoad, pairHaze]) if (o) { object.remove(o); o.geometry.dispose(); }
    pairLights = pairRoad = pairHaze = null;
    pair = pairStage(app.journey); pairX = pair ? pair.m / 1e5 : 0;
    pairCity = !!pair && onLand(pair.m / 1000, 0);
    if (!pairCity) return;
    const rand = rng('region:pair'), L = lightBatch(rand), fx = pair.m / 1000;
    const tint = () => { const u = rand(); return u < 0.48 ? AMBER : u < 0.75 ? SODIUM : u < 0.94 ? WARM : COOL; };
    for (let i = 0; i < 620; i++) {
      const core = rand() < 0.3 ? 0.35 : 1, x = fx + rand.normal() * 5.2 * core, z = rand.normal() * 3.6 * core;
      place(x, z, q, 0.008); L.add(q[0], q[1], q[2], 0.003, rand() ** (core < 1 ? 2 : 1.2), 0.55 + 0.45 * rand(), tint());
    }
    for (let i = 0; i < 4; i++) { place(fx + rand.normal(), rand.normal(), q, 0.008); L.add(q[0], q[1], q[2], 0.09, 0, 0.9, WARM); }
    pairLights = L.build(lightMat); pairLights.renderOrder = 10;
    pairHaze = glowMesh([fx, 0, 0, 26, 0.3], hazeMat, (x, z, out) => place(x, z, out, 0.002)); pairHaze.renderOrder = -15;
    // 길: 우리 도시에서 동쪽에 가장 가까운 고속도로에서 갈라져, 건너편 도시로 휘어 들어간다. 곧은 줄과 달리 땅 위의 길은 굽는다.
    let best = null, bestTurn = 9;
    for (const h of plan.highways) {
      if (h.ring || h.pts.length < 40) continue;
      let i = 0; while (i < h.pts.length - 2 && Math.hypot(h.pts[i][0], h.pts[i][1]) < Math.min(48, fx * 0.3)) i++;
      const turn = Math.abs(Math.atan2(h.pts[i][1], h.pts[i][0]));
      if (turn < bestTurn) { bestTurn = turn; best = [h, i]; }
    }
    if (best) {
      const [h, i] = best, a = h.pts[i], b = h.pts[i + 1], len = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1, reach = Math.hypot(fx - a[0], a[1]);
      const c1x = a[0] + ((b[0] - a[0]) / len) * reach * 0.22, c1z = a[1] + ((b[1] - a[1]) / len) * reach * 0.22;
      const lean = Math.atan2(-a[1], fx - a[0]) * 0.35 + (rand() - 0.5) * 0.3, c2x = fx - Math.cos(lean) * reach * 0.36, c2z = -Math.sin(lean) * reach * 0.36;
      const pts = [];
      for (let k = 0, n = Math.ceil(reach / 4); k <= n; k++) {
        const t = k / n, u = 1 - t, x = u * u * u * a[0] + 3 * u * u * t * c1x + 3 * u * t * t * c2x + t * t * t * fx, z = u * u * u * a[1] + 3 * u * u * t * c1z + 3 * u * t * t * c2z;
        place(x, z, q, 0.004); pts.push(q[0], q[1], q[2]);
      }
      const B = ribbonBatch(); B.add(pts, { half: 0.0004, minPx: 1.9, bright: 0.4, flow: 1, tone: 0.28, stretch: 0.7, seed: 0.613 });
      pairRoad = B.build(roadMat); pairRoad.renderOrder = -10;
      object.add(pairRoad);
    }
    object.add(pairHaze, pairLights);
  }

  // ── 라벨
  const cityLabel = { id: 'region:city', names: 'here', pos: [0, 0.03, 0], text: '', kind: 'place', priority: 60, anchor: 'top', opacity: 1, fact: null };
  const pairLabel = { id: 'region:pair', pos: [0, 0, 0], text: '', sub: '', kind: 'place', priority: 56, anchor: 'bottom', opacity: 0, fact: null };
  const dropLabels = DROPS.map((km) => ({ id: `region:drop${km}`, pos: below(km / 100, [0, 0, 0]), text: '', kind: 'place', priority: 44, anchor: 'bottom', opacity: 0, fact: null, km, hidden: false }));
  const markLabels = marks.map((m) => ({ id: `region:${m.id}`, pos: [m.m / 1e5, 0, 0], text: '', sub: '', kind: 'place', priority: 40, anchor: 'top', opacity: 0, fact: null, mark: m, hidden: false }));
  const out = [];
  function refresh() {
    const { t, fmt, journey } = app, reachM = journey.reach.m;
    tintComb(reachM);
    cityLabel.text = t('region.city');
    cityLabel.fact = { key: 'region.fact.city', vars: { width: fmt.distance(CITY.extent * 2000) }, source: t('region.source') };
    if (pair) {
      const h = heightAbove(pair.m, EARTH.radius);
      pairAhead = !(reachM >= pair.m);   // 내 줄이 아직 거기까지 가지 않았다: 도시는 보이되 "줄 아래" 라는 말과 수직선은 뺀다
      below(pairX, pairLabel.pos);
      pairLabel.text = pairCity ? t('region.pair') : t('region.drop', { height: fmt.distance(h) });
      pairLabel.sub = pairCity && !pairAhead ? t('region.pair.sub', { height: fmt.distance(h) }) : '';
      pairLabel.fact = { key: pairAhead ? 'region.fact.pairAhead' : 'region.fact.pair', title: pair.labelKey ? t(pair.labelKey) : pairLabel.text, vars: { distance: fmt.distance(pair.m), height: fmt.distance(h) }, source: pair.source ? `${pair.source}; ${ROUND}` : ROUND };
    }
    for (const label of dropLabels) {
      const m = label.km * 1000, h = heightAbove(m, EARTH.radius);
      label.hidden = !(reachM >= m) || (!!pair && Math.abs(Math.log10(m / pair.m)) < 0.12);
      label.text = t('region.drop', { height: fmt.distance(h) });
      label.fact = { key: 'region.fact.drop', vars: { distance: fmt.distance(m), height: fmt.distance(h) }, source: ROUND };
    }
    for (const label of markLabels) {
      const m = label.mark;
      label.hidden = clashes(m.m, journey.stages) || !(reachM >= m.m);   // 내 줄이 아직 닿지 않은 곳에는 눈금을 긋지 않는다
      label.text = t(`region.mark.${m.id}`);
      label.sub = fmt.distance(m.m, { digits: 3 });
      label.fact = { key: `region.fact.${m.id}`, vars: { length: fmt.distance(m.m, { digits: m.digits }), tokens: fmt.full(journey.tokensFor(m.m)) }, source: m.source };
    }
  }
  const sameHome = (a, b) => a === b || (!!a && !!b && a.lat === b.lat && a.lon === b.lon);
  function sync() {
    const next = app.home ?? home, moved = !sameHome(next, home), was = pair ? pair.m : 0;
    home = next;
    if (moved) { buildGrid(); buildGround(); }
    const now = pairStage(app.journey);
    if ((now ? now.m : 0) !== was || moved) buildPair(); else pair = now;
    refresh();
    app.engine.requestRender?.();
  }
  buildGround(); buildGrid(); buildPair(); refresh();
  const offLang = app.bus.on('lang', sync), offPeriod = app.bus.on('period', sync);

  return {
    id: 'region',
    unitLog: 5,
    range: RANGE,
    object,
    // 카메라: 처음에는 위에서 이웃 도시들의 그물을 내려다보고, 끝으로 갈수록 낮게 내려와 줄과 지면 사이가 벌어지는 것을 옆에서 본다.
    poses: [
      { log: 5.1, yaw: -0.27, pitch: 0.9, dist: 3.4, target: [0.08, 0, 0] },
      { log: 5.95, yaw: -0.46, pitch: 0.5, dist: 3.4, target: [0.3, -0.06, 0] },
    ],
    animated: () => !app.reducedMotion,
    update(frame) {
      const log = frame.view.log, cam = frame.camera, still = app.reducedMotion, low = frame.quality === 'low';
      const pixel = (2 * Math.tan((cam.fov * DEG) / 2)) / frame.size.h, unit = object.scale.x, time = still ? 0 : frame.time;
      const lod = Math.min(1, 10 ** (-0.55 * (log - 5.25))) * (low ? 0.6 : 1);
      let u = lightMat.uniforms;
      u.uDpr.value = frame.dpr; u.uPixel.value = pixel; u.uUnit.value = unit; u.uTime.value = time; u.uTwinkle.value = still ? 0 : 0.1; u.uLod.value = lod;
      u.uGain.value = 1 - 0.15 * smoothstep(5.3, 6.1, log);
      lights.geometry.setDrawRange(0, Math.min(lightCount, lights.userData.limit(lod)));
      u = roadMat.uniforms;
      u.uPixel.value = pixel; u.uUnit.value = unit; u.uTime.value = time; u.uTraffic.value = still ? 0.6 : 1;
      u.uMinor.value = 1 - 0.65 * smoothstep(5.35, 6.0, log);
      setDash(roadMat, (36 * pixel * cam.position.length()) / unit); // 빛줄기 한 칸 = 화면에서 약 36px
      haze.visible = !low; if (pairHaze) pairHaze.visible = !low;
      fineMat.userData.fadeBase = smoothstep(4.7, 5.2, log) * (1 - 0.7 * smoothstep(5.5, 5.95, log));
      coarseMat.userData.fadeBase = smoothstep(4.9, 5.4, log);
      combMat.userData.fadeBase = smoothstep(5.2, 5.65, log);

      // 라벨과 눈금
      const radius = 10 ** (log - 5); // 보기 반경 (단위 = 100 km)
      const span = Math.min(1, Math.max(0.52, (frame.size.w / frame.size.h) * 0.75)); // 세로 화면에서는 줄이 일찍 화면을 벗어난다
      cityLabel.opacity = smoothstep(4.6, 4.8, log) * (1 - smoothstep(5.35, 5.6, log));
      for (let i = 0; i < dropLabels.length; i++) {
        const label = dropLabels[i], rs = label.km / 100 / radius;
        label.opacity = label.hidden ? 0 : smoothstep(0.3, 0.42, rs) * (1 - smoothstep(1.1, 1.4, rs));
      }
      const leadV = Math.max(0.075, 24 * pixel * cam.position.length()), tick = radius * 0.014, lead = radius * leadV; // 이끎선은 화면에서 적어도 24px
      const explore = frame.mode !== 'story';   // 스토리에서는 화면의 글이 주인공이다: 줄 위의 자 눈금은 탐색에서만 보인다
      for (let i = 0; i < markLabels.length; i++) {
        const label = markLabels[i], x = label.mark.m / 1e5, rs = x / radius, j = i * 12;
        const a = label.hidden || !explore ? 0 : smoothstep(0.22, 0.34, rs) * (1 - smoothstep(1.05 * span, 1.5 * span, rs));
        label.opacity = a; label.pos[2] = -lead;   // 줄의 북쪽(화면에서는 위)
        tickPos[j] = x; tickPos[j + 1] = 0; tickPos[j + 2] = tick; tickPos[j + 3] = x; tickPos[j + 4] = 0; tickPos[j + 5] = -tick;
        tickPos[j + 6] = x; tickPos[j + 7] = 0; tickPos[j + 8] = -tick; tickPos[j + 9] = x; tickPos[j + 10] = 0; tickPos[j + 11] = -lead;
        for (let k = 0; k < 12; k += 3) { const dim = k < 6 ? a : a * 0.45; tickCol[j + k] = AMBER[0] * dim; tickCol[j + k + 1] = AMBER[1] * dim; tickCol[j + k + 2] = AMBER[2] * dim; }
      }
      // 두 도시 단계: 줄을 가로지르는 눈금과, 줄에서 건너편 도시까지 내린 수직선
      const j = markLabels.length * 12, rs = pair ? pairX / radius : 0;
      const seen = pair ? smoothstep(0.14, 0.24, rs) * (1 - smoothstep(1.25, 1.7, rs)) : 0, a = pairAhead ? 0 : seen;
      pairLabel.opacity = pairCity || !pairAhead ? seen : 0;
      below(pairX, q, 0.002);
      tickPos[j] = pairX; tickPos[j + 1] = 0; tickPos[j + 2] = tick; tickPos[j + 3] = pairX; tickPos[j + 4] = 0; tickPos[j + 5] = -tick;
      tickPos[j + 6] = pairX; tickPos[j + 7] = 0; tickPos[j + 8] = 0; tickPos[j + 9] = q[0]; tickPos[j + 10] = q[1]; tickPos[j + 11] = q[2];
      for (let k = 0; k < 12; k += 3) { tickCol[j + k] = PLUMB[0] * a; tickCol[j + k + 1] = PLUMB[1] * a; tickCol[j + k + 2] = PLUMB[2] * a; }
      tickPosAttr.needsUpdate = true; tickColAttr.needsUpdate = true;
    },
    labels() {
      out.length = 0;
      if (cityLabel.opacity > 0.02) out.push(cityLabel);
      if (pairLabel.opacity > 0.02) out.push(pairLabel);
      for (let i = 0; i < dropLabels.length; i++) if (dropLabels[i].opacity > 0.02) out.push(dropLabels[i]);
      for (let i = 0; i < markLabels.length; i++) if (markLabels[i].opacity > 0.02) out.push(markLabels[i]);
      return out;
    },
    dispose() { offLang(); offPeriod(); },
  };
}
