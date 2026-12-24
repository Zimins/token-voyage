// 도시 레이어 (view.log 2.8 … 4.8): 동네에서 대도시까지. 블록과 골목, 높은 건물이 모인 도심, 다리가 걸린 강, 불빛이 흐르는 큰길, 밤 불빛.
// 실제 도시의 지도가 아니다. 씨앗 하나에서 나오는 "어느 도시"다(scene/region.plan.js): 집의 위치는 추정일 뿐이라 가까운 세계는 원형으로만 그린다.
// 단위: 1 = 1 km. 원점 = 내 컴퓨터, +X = 토큰 줄. 지면은 방바닥 높이(HUMAN.floorY), 집 앞길은 HUMAN.street 자리에 X 축과 나란히 있다.
// 그리기 호출 7번: 강 · 길(띠) · 골목(선) · 건물(인스턴스) · 불빛(점) · 눈금(선) · 공원 테두리는 골목 선에 함께 넣는다.
import { DynamicDrawUsage, Group } from 'three';
import { THEME, hexToRgb } from '../util/color.js';
import { rng } from '../util/rng.js';
import { smoothstep } from '../util/ease.js';
import { HUMAN } from '../data/world.js';
import { CITY, edgePoint, getPlan } from './region.plan.js';
import { MARKS, clashes } from './city.marks.js';
import { blockMaterial, blockMesh, glowMaterial, glowMesh, lightBatch, lightMaterial, ribbonBatch, ribbonMaterial, setDash, stripMaterial, stripMesh, tintedLines } from './city.fx.js';

const DEG = Math.PI / 180;
const GROUND = HUMAN.floorY / 1000;
const RANGE = [2.8, 3.2, 4.4, 4.8];
// 불빛의 색: 나트륨등 주황 · 호박색 · 따뜻한 흰색 · 드문 흰색 LED · 탑 꼭대기의 붉은 표지등
const AMBER = hexToRgb(THEME.amber), SODIUM = [1, 0.6, 0.27], WARM = [1, 0.86, 0.68], COOL = [0.86, 0.91, 1], RED = [1, 0.25, 0.18];

export function createLayer(app) {
  const plan = getPlan(), rand = rng('city:lights');
  const object = new Group();
  const tint = () => { const u = rand(); return u < 0.48 ? AMBER : u < 0.75 ? SODIUM : u < 0.94 ? WARM : COOL; };
  const w = [0, 0];

  // ── 강 (도시 둘레 70 km 까지. 더 멀리는 지방 레이어가 잇는다)
  const river = plan.river, banks = [];
  for (let i = 0; i < river.n; i++) {
    if (Math.hypot(river.x[i], river.z[i]) > 70) continue;
    const a = Math.max(0, i - 1), b = Math.min(river.n - 1, i + 1), tx = river.x[b] - river.x[a], tz = river.z[b] - river.z[a], len = Math.hypot(tx, tz) || 1;
    const nx = (-tz / len) * river.half[i], nz = (tx / len) * river.half[i];
    banks.push(river.x[i] + nx, GROUND, river.z[i] + nz, river.x[i] - nx, GROUND, river.z[i] - nz);
  }
  const water = stripMesh(banks, stripMaterial(app)); water.renderOrder = -20;

  // ── 길: 고속도로 · 큰길 · 간선도로를 띠 하나로. 밝기는 그 자리의 시가지 밀도를 따른다: 변두리로 갈수록 어두워진다.
  const roads = ribbonBatch(), flat = (pts) => { const out = []; for (const q of pts) out.push(q[0], GROUND, q[1]); return out; };
  const busy = (pts, lo) => pts.map((q) => Math.min(1, lo + 1.15 * plan.density(q[0], q[1]) ** 0.7));
  const LOOK = [null,
    { half: 0.005, minPx: 1.0, bright: 0.2, flow: 0.3, tone: 0, stretch: 1.5 },
    { half: 0.008, minPx: 1.3, bright: 0.34, flow: 0.55, tone: 0.1, stretch: 1.15 },
    { half: 0.012, minPx: 1.9, bright: 0.4, flow: 1, tone: 0.28, stretch: 0.7 }];
  for (const r of plan.roads) roads.add(flat(r.pts), { ...LOOK[r.level], seed: r.seed }, busy(r.pts, 0.12));
  for (const h of plan.highways) roads.add(flat(h.pts), { ...LOOK[3], seed: h.seed, bright: h.ring ? 0.22 : 0.4, half: h.ring ? 0.007 : 0.012 }, busy(h.pts, 0.5));
  // 다리: 물 위에서는 길이 더 밝다
  for (const b of plan.bridges) roads.add(flat(b.road.pts.slice(b.from, b.to + 1)), { half: 0.009, minPx: 1.7, bright: 0.4, flow: 0, tone: 0.7, seed: 0.5 });
  // 이웃 도시로 가는 길 (지방 레이어와 같은 곡선)
  const p2 = [0, 0];
  for (const e of plan.edges) {
    if (e.a === 0 || e.b === 0) continue;
    const pts = [];
    for (let k = 0, n = Math.max(2, Math.ceil(e.length / 2.5)); k <= n; k++) { edgePoint(e, k / n, p2); if (Math.hypot(p2[0], p2[1]) < 135) pts.push(p2[0], GROUND, p2[1]); else if (pts.length) break; }
    if (pts.length >= 6) roads.add(pts, { ...LOOK[e.level === 0 ? 1 : 2], minPx: e.level === 0 ? 1.05 : 1.8, bright: e.level === 0 ? 0.1 : 0.22, seed: e.seed });
  }
  const roadMaterial = ribbonMaterial(app, { flow: 0.5 });
  const roadMesh = roads.build(roadMaterial); roadMesh.renderOrder = -10;

  // ── 골목(가는 선)과 공원 테두리
  const lanePos = [], laneCol = [];
  for (let i = 0; i < plan.streets.length; i += 6) {
    const s = plan.streets, a = s[i + 2] * 0.17, b = s[i + 5] * 0.17;
    lanePos.push(s[i], GROUND, s[i + 1], s[i + 3], GROUND, s[i + 4]);
    laneCol.push(0.42 * a, 0.5 * a, 0.72 * a, 0.42 * b, 0.5 * b, 0.72 * b);
  }
  for (const park of plan.parks) {
    const c = Math.cos(park[4]), s = Math.sin(park[4]);
    for (let k = 0; k < 40; k++) for (let e = 0; e < 2; e++) {
      const a = ((k + e) / 40) * Math.PI * 2, u = Math.cos(a) * park[2], v = Math.sin(a) * park[3];
      lanePos.push(park[0] + u * c - v * s, GROUND, park[1] + u * s + v * c); laneCol.push(0.07, 0.2, 0.12);
    }
  }
  const lanes = tintedLines(app, lanePos, laneCol); lanes.renderOrder = -12;
  const laneMaterial = lanes.material;

  // ── 건물
  const blocks = blockMesh(plan.buildings, blockMaterial(app, { ground: GROUND })); blocks.renderOrder = 0;

  // ── 불빛
  const L = lightBatch(rand), lampY = GROUND + 0.008;
  // 우리 동네의 가로등: 골목을 따라 양쪽에 번갈아. 가까이에서만 보이도록 순위를 높게(먼저 솎인다) 준다.
  for (let k = -15; k <= 15; k++) {
    const z = CITY.streetZ + k * CITY.streetStep;
    for (let i = -41; i <= 41; i++) {
      plan.warp(i * 0.04, z + ((i + k) & 1 ? 0.006 : -0.006), w);
      const d = Math.hypot(w[0], w[1]);
      if (d < 1.65 && rand() > smoothstep(0.8, 1.65, d) * 0.8 && plan.open(w[0], w[1])) L.add(w[0], lampY, w[1], 0.02, 0.42 + 0.58 * rand(), 0.85, SODIUM);
    }
  }
  for (let k = -8; k <= 8; k++) {
    const x = -0.071 + k * CITY.crossStep;
    for (let i = -30; i <= 30; i++) {
      plan.warp(x + (i & 1 ? 0.006 : -0.006), i * 0.054 + 0.027, w);
      const d = Math.hypot(w[0], w[1]);
      if (d < 1.65 && rand() > smoothstep(0.8, 1.65, d) * 0.8 && plan.open(w[0], w[1])) L.add(w[0], lampY, w[1], 0.02, 0.42 + 0.58 * rand(), 0.85, SODIUM);
    }
  }
  // 시가지의 불빛: 도심 · 시가지 · 교외 · 부도심에 가우스 분포로 뿌리고, 열에 여섯은 골목 격자에 붙여 줄지어 서게 한다.
  const scatter = (count, cx, cz, sigma, size, bright, rankLo = 0, rankHi = 1) => {
    for (let i = 0; i < count; i++) {
      let u = cx + rand.normal() * sigma, v = cz + rand.normal() * sigma;
      const snap = rand();
      if (snap < 0.34) v = CITY.streetZ + Math.round((v - CITY.streetZ) / CITY.streetStep) * CITY.streetStep + (rand() - 0.5) * 0.02;
      else if (snap < 0.6) u = -0.071 + Math.round((u + 0.071) / CITY.crossStep) * CITY.crossStep + (rand() - 0.5) * 0.02;
      plan.warp(u, v, w);
      if (!plan.open(w[0], w[1]) || Math.hypot(w[0], w[1]) < 0.05) continue;
      L.add(w[0], GROUND + 0.004 + rand() * 0.008, w[1], size * (0.8 + rand() * 0.5), rankLo + (rankHi - rankLo) * rand(), bright * (0.6 + rand() * 0.5), tint());
    }
  };
  scatter(2600, CITY.downtown[0], CITY.downtown[1], 1.25, 0.018, 1, 0, 0.9);
  scatter(7200, CITY.centre[0], CITY.centre[1], 4.6, 0.017, 0.9);
  scatter(6400, CITY.centre[0] - 1, CITY.centre[1] + 0.8, 10.5, 0.017, 0.85);
  scatter(1500, 0, 0, 0.9, 0.014, 0.8, 0.35, 1);
  for (const s of plan.subcentres) scatter(520, s[0], s[1], s[2] * 0.85, 0.018, 0.95, 0, 0.9);
  // 길가의 가로등: 길을 따라 일정한 간격으로. 고속도로는 더 밝고 끝까지 남는다.
  const along = (pts, step, offset, size, bright, rankHi, color, limit) => {
    let carry = step * rand(), side = 1;
    for (let i = 1; i < pts.length; i++) {
      const a = pts[i - 1], b = pts[i], len = Math.hypot(b[0] - a[0], b[1] - a[1]);
      if (!(len > 0)) continue;
      const nx = -(b[1] - a[1]) / len, nz = (b[0] - a[0]) / len;
      for (; carry < len; carry += step) {
        const t = carry / len, x = a[0] + (b[0] - a[0]) * t + nx * offset * side, z = a[1] + (b[1] - a[1]) * t + nz * offset * side;
        side = -side;
        const far = Math.hypot(x - CITY.centre[0], z - CITY.centre[1]);
        if (far > limit || rand() < smoothstep(limit * 0.45, limit, far)) continue;
        L.add(x, lampY + 0.003, z, size, rankHi * rand(), bright, color);
      }
      carry -= len;
    }
  };
  for (const r of plan.roads) along(r.pts, r.level === 2 ? 0.11 : 0.15, 0.012, 0.022, r.level === 2 ? 0.95 : 0.8, 1, rand() < 0.5 ? SODIUM : AMBER, 30);
  // 고리 도로는 한 단계 낮춘다: 닫힌 고리에 흰 가로등이 촘촘하면 길이 아니라 경기장 테두리처럼 보인다
  for (const h of plan.highways) along(h.pts, h.ring ? 0.12 : 0.085, 0.02, h.ring ? 0.023 : 0.028, h.ring ? 0.72 : 1, 0.55, h.ring ? SODIUM : WARM, h.ring ? 99 : 46);
  for (const b of plan.bridges) along(b.road.pts.slice(b.from, b.to + 1), 0.035, 0.014, 0.024, 1.15, 0.3, WARM, 99);
  // 건물의 불빛: 높은 건물은 층층이 켜진 창, 아주 높은 탑은 꼭대기에 붉은 표지등
  const B = plan.buildings;
  for (let i = 0; i < B.length; i += 7) {
    const h = B[i + 4];
    if (h < 0.03) continue;
    const c = Math.cos(B[i + 5]), s = Math.sin(B[i + 5]);
    for (let k = 0, n = Math.min(14, Math.floor(h / 0.02)); k < n; k++) {
      const face = rand.int(4), u = (rand() - 0.5) * 0.9, lx = face < 2 ? u * B[i + 2] : (face === 2 ? 0.52 : -0.52) * B[i + 2], lz = face < 2 ? (face === 0 ? 0.52 : -0.52) * B[i + 3] : u * B[i + 3];
      L.add(B[i] + lx * c - lz * s, GROUND + h * (0.12 + 0.86 * rand()), B[i + 1] + lx * s + lz * c, 0.016, 0.75 * rand(), 0.9, rand() < 0.75 ? WARM : AMBER);
    }
    if (h > 0.17) L.add(B[i], GROUND + h + 0.006, B[i + 1], 0.03, 0.02 * rand(), 1.2, RED, 1);
  }
  // 이웃 마을과 도시: 멀리 보이는 불빛 무리 (지방 레이어와 같은 자리)
  for (const t of plan.towns) {
    const d = Math.hypot(t.x, t.z);
    if (t.id === 0 || d > 135) continue;
    const n = t.tier === 0 ? 14 : t.tier === 1 ? 70 : 380;
    for (let i = 0; i < n; i++) {
      const x = t.x + rand.normal() * t.r * 0.55, z = t.z + rand.normal() * t.r * 0.55;
      if (river.bank(x, z) > 0.03) L.add(x, lampY, z, 0.03, rand() ** 1.5 * 0.95, 0.9, tint());
    }
  }
  const lightMat = lightMaterial(app, { minPx: 1.5, maxPx: 9, twinkle: 0.16 });
  const lights = L.build(lightMat); lights.renderOrder = 10;
  const lightCount = L.count;

  // ── 빛무리: 불빛이 몰린 곳(도심 · 시가지 · 부도심 · 이웃 도시) 위로 옅게 번지는 빛
  const haze = [CITY.downtown[0], GROUND, CITY.downtown[1], 3.4, 0.2, CITY.centre[0], GROUND, CITY.centre[1], 11, 0.11, CITY.centre[0] - 1, GROUND, CITY.centre[1] + 0.8, 24, 0.05];
  for (const s of plan.subcentres) haze.push(s[0], GROUND, s[1], s[2] * 2.3, 0.1);
  for (const t of plan.towns) if (t.id && t.tier >= 1 && Math.hypot(t.x, t.z) < 135) haze.push(t.x, GROUND, t.z, t.r * 2.2, t.tier === 1 ? 0.09 : 0.14);
  const hazeMaterial = glowMaterial(app, [1, 0.62, 0.3]);
  const glow = glowMesh(haze, hazeMaterial); glow.renderOrder = -15;

  // ── 줄 위의 눈금: 이름난 길이를 줄에 눕혀 본 자리. 눈금과 이끎선의 길이는 보기 배율을 따라가므로 꼭짓점을 매 프레임 고쳐 쓴다.
  const marks = MARKS.filter((m) => m.layer === 'city');
  const ticks = tintedLines(app, new Float32Array(marks.length * 12), new Float32Array(marks.length * 12)); ticks.renderOrder = 20;
  const tickPosAttr = ticks.geometry.attributes.position, tickColAttr = ticks.geometry.attributes.color;
  tickPosAttr.setUsage(DynamicDrawUsage); tickColAttr.setUsage(DynamicDrawUsage);
  const tickPos = tickPosAttr.array, tickCol = tickColAttr.array;

  object.add(water, glow, lanes, roadMesh, blocks, lights, ticks);

  // ── 라벨
  const spire = plan.spire;
  let ri = 0; // 강 라벨을 붙일 자리: 집 남쪽 굽이에서 가장 가까운 중심선 위의 점
  for (let i = 0, best = 1e9; i < river.n; i++) { const d = Math.hypot(river.x[i] - 1.4, river.z[i] - 4.5); if (d < best) { best = d; ri = i; } }
  const downtown = { id: 'city:downtown', pos: [spire.x, GROUND + spire.h + 0.03, spire.z], text: '', kind: 'place', priority: 58, anchor: 'top', opacity: 0, fact: null };
  const riverLabel = { id: 'city:river', pos: [river.x[ri], GROUND, river.z[ri]], text: '', kind: 'place', priority: 34, anchor: 'bottom', opacity: 0, fact: null };
  const markLabels = marks.map((m) => ({ id: `city:${m.id}`, pos: [m.m / 1000, 0, 0], text: '', sub: '', kind: 'place', priority: 46, anchor: 'top', opacity: 0, fact: null, mark: m, hidden: false }));
  const out = [];
  function refresh() {
    const { t, fmt, journey } = app, source = t('city.source');
    downtown.text = t('city.downtown');
    downtown.fact = { key: 'city.fact.downtown', vars: { height: fmt.distance(spire.h * 1000), tokens: fmt.full(journey.tokensFor(spire.h * 1000)) }, source };
    riverLabel.text = t('city.river');
    riverLabel.fact = { key: 'city.fact.river', vars: { width: fmt.distance(river.half[ri] * 2000, { digits: 2 }), tokens: fmt.full(journey.tokensFor(Math.round(river.half[ri] * 2000))) }, source };
    for (const label of markLabels) {
      const m = label.mark;
      label.hidden = clashes(m.m, journey.stages) || !(journey.reach.m >= m.m);   // 내 줄이 아직 닿지 않은 곳에는 눈금을 긋지 않는다
      label.text = t(`city.mark.${m.id}`);
      label.sub = fmt.distance(m.m);
      label.fact = { key: `city.fact.${m.id}`, vars: { length: fmt.distance(m.m, { digits: m.digits }), tokens: fmt.full(journey.tokensFor(m.m)) }, source: m.source };
    }
  }
  refresh();
  const offLang = app.bus.on('lang', refresh), offPeriod = app.bus.on('period', refresh);

  return {
    id: 'city',
    unitLog: 3,
    range: RANGE,
    object,
    // 카메라: 동네를 벗어날 때는 낮게 깔려 도심의 스카이라인을 보고, 도시 전체가 들어오면 올라가 강과 길의 얼개를 내려다본다.
    poses: [
      { log: 3.3, yaw: -0.44, pitch: 0.6, dist: 3.4, target: [0.08, 0, 0] },
      { log: 4.3, yaw: -0.32, pitch: 0.8, dist: 3.4, target: [0.05, 0, 0] },
    ],
    animated: () => !app.reducedMotion,
    update(frame) {
      const log = frame.view.log, cam = frame.camera, still = app.reducedMotion;
      const pixel = (2 * Math.tan((cam.fov * DEG) / 2)) / frame.size.h, unit = object.scale.x, time = still ? 0 : frame.time;
      // 불빛: 멀어질수록 순위가 낮은 것부터 솎아 화면의 밀도를 지킨다
      const low = frame.quality === 'low';
      const lod = Math.min(1, 10 ** (-0.62 * (log - 3.95))) * (low ? 0.6 : 1);
      let u = lightMat.uniforms;
      u.uDpr.value = frame.dpr; u.uPixel.value = pixel; u.uUnit.value = unit; u.uTime.value = time; u.uTwinkle.value = still ? 0 : 0.16; u.uLod.value = lod;
      u.uGain.value = 1 - 0.22 * smoothstep(3.9, 4.6, log);
      lights.geometry.setDrawRange(0, Math.min(lightCount, lights.userData.limit(lod)));
      u = roadMaterial.uniforms;
      u.uPixel.value = pixel; u.uUnit.value = unit; u.uTime.value = time; u.uTraffic.value = still ? 0.6 : 1;
      u.uMinor.value = 1 - 0.7 * smoothstep(3.9, 4.6, log);
      setDash(roadMaterial, (36 * pixel * cam.position.length()) / unit); // 빛줄기 한 칸 = 화면에서 약 36px
      laneMaterial.userData.fadeBase = 1 - smoothstep(3.55, 4.05, log);
      lanes.visible = laneMaterial.userData.fadeBase > 0.01;
      glow.visible = !low;
      hazeMaterial.userData.fadeBase = 0.55 + 0.45 * smoothstep(3.4, 4.3, log);

      // 라벨과 눈금
      downtown.opacity = smoothstep(3.3, 3.55, log) * (1 - smoothstep(4.35, 4.6, log));
      const explore = frame.mode !== 'story';   // 스토리에서는 화면의 글이 주인공이다: 곁가지 라벨은 탐색에서만 보인다
      riverLabel.opacity = explore ? smoothstep(3.55, 3.8, log) * (1 - smoothstep(4.25, 4.5, log)) : 0;
      const radius = 10 ** (log - 3); // 보기 반경 (km)
      const span = Math.min(1, Math.max(0.52, (frame.size.w / frame.size.h) * 0.75)); // 세로 화면에서는 줄이 일찍 화면을 벗어난다
      for (let i = 0; i < markLabels.length; i++) {
        const label = markLabels[i], x = label.mark.m / 1000, rs = x / radius, j = i * 12;
        const leadV = Math.max(0.07, 24 * pixel * cam.position.length()), tick = radius * 0.014, lead = radius * leadV; // 이끎선은 화면에서 적어도 24px
        const a = label.hidden || !explore ? 0 : smoothstep(0.22, 0.34, rs) * (1 - smoothstep(1.05 * span, 1.5 * span, rs));
        label.opacity = a; label.pos[2] = -lead;   // 줄의 북쪽(화면에서는 위): 거리 고리의 라벨과 반대편
        tickPos[j] = x; tickPos[j + 2] = tick; tickPos[j + 3] = x; tickPos[j + 5] = -tick;                // 줄을 가로지르는 눈금
        tickPos[j + 6] = x; tickPos[j + 8] = -tick; tickPos[j + 9] = x; tickPos[j + 11] = -lead; // 라벨까지의 이끎선
        for (let k = 0; k < 12; k += 3) { const dim = k < 6 ? a : a * 0.45; tickCol[j + k] = AMBER[0] * dim; tickCol[j + k + 1] = AMBER[1] * dim; tickCol[j + k + 2] = AMBER[2] * dim; }
      }
      tickPosAttr.needsUpdate = true; tickColAttr.needsUpdate = true;
    },
    labels() {
      out.length = 0;
      if (downtown.opacity > 0.02) out.push(downtown);
      for (let i = 0; i < markLabels.length; i++) if (markLabels[i].opacity > 0.02) out.push(markLabels[i]);
      if (riverLabel.opacity > 0.02) out.push(riverLabel);
      return out;
    },
    dispose() { offLang(); offPeriod(); },
  };
}
