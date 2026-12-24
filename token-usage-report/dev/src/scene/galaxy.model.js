// 우리은하의 점 모형 (순수 계산, three 없이 node 에서 시험한다). 수치는 galaxy.data.js, 방향과 크기는 data/world.js 의 GALAXY.
// 모형 좌표: 은하 중심이 원점, 길이의 단위는 R0(태양–중심 거리). a = 태양 쪽, b = 은하 북극에서 보아 반시계로 90° 돈 쪽, z = 은하 북극.
//   그래서 태양은 (1, 0, 0), 방위 θ = atan2(b, a) 는 태양에서 0 이고 반시계 방향이 +, 은하의 회전은 θ 가 줄어드는 쪽이다.
// 은하 레이어는 이 모형을 그대로, 우주 레이어는 같은 모형을 성기게 뽑아 작은 우리은하로 쓴다(두 레이어가 겹치는 구간에서 같은 모양).
import { rng } from '../util/rng.js';
import { GALAXY, galacticToLocal } from '../data/world.js';
import { ARMS, BAR, DISC, LOCAL_ARM, R0_KPC } from './galaxy.data.js';

const DEG = Math.PI / 180, TAU = Math.PI * 2;
const kpc = (v) => v / R0_KPC;
export const PITCH_TAN = Math.tan(ARMS.pitchDeg * DEG);
const LOCAL_TAN = Math.tan(LOCAL_ARM.pitchDeg * DEG);
export const DISC_RADIUS = GALAXY.discRadius / GALAXY.centreDistance; // 원반 반경 (R0)
export const BAR_THETA = -BAR.angleDeg * DEG;                         // 막대의 가까운 쪽 끝의 방위: 은경이 + 인 쪽 = θ 가 − 인 쪽

// 팔의 중심선: 방위 θ 에서의 반경(R0), 반경 r 에서의 방위
export const armRadius = (arm, theta) => kpc(arm.r0Kpc) * Math.exp(PITCH_TAN * theta);
export const armTheta = (arm, r) => Math.log(r / kpc(arm.r0Kpc)) / PITCH_TAN;
export const localArmRadius = (theta) => kpc(LOCAL_ARM.rKinkKpc) * Math.exp(LOCAL_TAN * (theta + LOCAL_ARM.betaKinkDeg * DEG));
export const LOCAL_THETA = [-LOCAL_ARM.betaRangeDeg[1] * DEG, -LOCAL_ARM.betaRangeDeg[0] * DEG];
// 팔의 폭(가로 방향 1σ, R0): 바깥으로 갈수록 넓어진다
export const armWidth = (r) => Math.max(kpc(0.18), kpc(DISC.armWidthKpc + DISC.armWidthSlope * (r * R0_KPC - R0_KPC)));
const smooth = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
const edge = (r) => 1 - smooth(DISC_RADIUS * 0.84, DISC_RADIUS * 1.06, r);
// 바깥 원반의 휨: 태양 쪽이 마디선, 은경 90° 쪽(θ 가 − 인 쪽)이 북으로 올라간다
const warp = (r, theta) => { const d = Math.max(0, r - kpc(DISC.warpStartKpc)); return -0.24 * d * d * Math.sin(theta); };

// 원반의 빛 면(galaxy.points.js 의 glowDisc)에 넘기는 모양: 점 모형과 같은 팔·막대. 길이는 R0.
const scutum = ARMS.list.find((a) => a.id === 'scutum');
export const MILKY_WAY_GLOW = {
  root: kpc(scutum.startKpc), tan: PITCH_TAN, phase: armTheta(scutum, kpc(scutum.startKpc)),
  h: 0.46, edge: DISC_RADIUS, bulge: kpc(BAR.bulgeSigmaKpc),
  bar: [kpc(BAR.halfLengthKpc) / 2.4, kpc(BAR.sigmaShortKpc), BAR_THETA], arms: [0.6, 0.4, 0.14],
  core: [1.0, 0.8, 0.56], arm: [0.5, 0.62, 1.0],
};

// 모형 좌표 → 레이어 좌표로 옮기는 틀. unit = 레이어 단위의 길이(m).
export function galaxyFrame(unit) {
  const c = GALAXY.centreDir, l90 = galacticToLocal(90, 0), n = GALAXY.northDir, d = GALAXY.centreDistance / unit;
  return { origin: [c[0] * d, c[1] * d, c[2] * d], ea: [-c[0], -c[1], -c[2]], eb: [-l90[0], -l90[1], -l90[2]], en: [n[0], n[1], n[2]], scale: d };
}
export function toLayer(frame, a, b, z, out = [0, 0, 0]) {
  const { origin: o, ea, eb, en, scale: s } = frame;
  out[0] = o[0] + s * (a * ea[0] + b * eb[0] + z * en[0]);
  out[1] = o[1] + s * (a * ea[1] + b * eb[1] + z * en[1]);
  out[2] = o[2] + s * (a * ea[2] + b * eb[2] + z * en[2]);
  return out;
}
// 로그 나선 위의 점 (r, θ) 에서 가로(across: 바깥이 +)·세로(along: θ 가 느는 쪽이 +)로 비낀 자리
export function onSpiral(r, theta, tan, across, along, out) {
  const cp = 1 / Math.sqrt(1 + tan * tan), sp = tan * cp, ct = Math.cos(theta), st = Math.sin(theta);
  out[0] = r * ct + across * (cp * ct + sp * st) + along * (-cp * st + sp * ct);
  out[1] = r * st + across * (cp * st - sp * ct) + along * (cp * ct + sp * st);
  return out;
}

// 색 (화면에 그대로 나가는 sRGB 값). 토큰 줄의 청백색(#bff3ff)과 겹치지 않게 푸른 쪽은 보랏빛 도는 파랑으로 둔다.
const BLUE = [0.62, 0.73, 1.0], WHITE = [0.86, 0.89, 1.0], WARM = [1.0, 0.93, 0.82], CORE = [1.0, 0.84, 0.62], DEEP = [1.0, 0.74, 0.5], PINK = [1.0, 0.52, 0.68];
const STARS = [[0.64, 0.74, 1.0, 0.16], [0.86, 0.9, 1.0, 0.26], [1.0, 0.95, 0.86, 0.3], [1.0, 0.83, 0.64, 0.2], [1.0, 0.7, 0.52, 0.08]]; // 별의 색과 몫 (청백 · 백 · 황백 · 주황 · 적)
function starColour(rand, out) {
  let u = rand(), i = 0;
  while (i < STARS.length - 1 && u > STARS[i][3]) { u -= STARS[i][3]; i++; }
  out[0] = STARS[i][0]; out[1] = STARS[i][1]; out[2] = STARS[i][2];
  return out;
}

// 우리은하 전체를 cloud 에 쌓는다.
//   fraction: 점 수의 배율(1 = 은하 레이어) · size, alpha: 점의 지름·밝기에 곱하는 값 · from, to: 보이는 배율 구간
//   dust: 먼지 띠를 따로 쌓을 cloud (없으면 만들지 않는다)
export function buildMilkyWay(cloud, frame, { seed = 'milky-way', fraction = 1, size = 1, alpha = 1, from = -99, to = 99, dust = null, dustFrom = 19.9 } = {}) {
  const rand = rng(seed), p = [0, 0, 0], q = [0, 0], c = [0, 0, 0];
  const count = (n) => Math.max(1, Math.round(n * fraction));
  const S = frame.scale;
  const put = (a, b, z, col, al, diameter, mix = 0) => {
    toLayer(frame, a, b, z, p);
    const k = 0.92 + rand() * 0.16; // 조금씩 다른 밝기
    cloud.add(p[0], p[1], p[2], (col[0] + (WHITE[0] - col[0]) * mix) * k, (col[1] + (WHITE[1] - col[1]) * mix) * k, (col[2] + (WHITE[2] - col[2]) * mix) * k, Math.min(1, al * alpha), diameter * size * S, from, to, rand());
  };
  const hArm = kpc(DISC.armScaleLengthKpc), hOld = kpc(DISC.scaleLengthKpc), zYoung = kpc(DISC.youngHeightKpc), zThin = kpc(DISC.thinHeightKpc);
  // 잘린 지수 분포에서 반경을 뽑는다
  const radius = (lo, hi, h) => { const e0 = Math.exp(-lo / h), e1 = Math.exp(-hi / h); return -h * Math.log(e0 - rand() * (e0 - e1)); };
  const total = ARMS.list.reduce((s, a) => s + a.weight, 0);

  // ── 나선팔: 젊은 별(푸름) · 조금 퍼진 별(흼) · 별 탄생 매듭(분홍)
  for (const arm of ARMS.list) {
    const lo = kpc(arm.startKpc), hi = DISC_RADIUS * 1.06, share = arm.weight / total;
    // 매듭: 팔을 따라 띄엄띄엄 놓인 별 탄생 영역. 팔이 구슬 꿴 듯 보이게 한다.
    const knots = [];
    for (let i = 0, n = count(54 * arm.weight); i < n; i++) {
      const r = radius(lo, hi, hArm * 1.15);
      if (rand() > edge(r)) continue;
      const w = armWidth(r);
      onSpiral(r, armTheta(arm, r), PITCH_TAN, rand.normal() * w * 0.35 + w * 0.1, 0, q);
      knots.push(q[0], q[1], w);
    }
    for (let i = 0, n = count(30000 * share); i < n; i++) {
      const kind = rand();
      if (kind < 0.2 && knots.length) {                                  // 매듭 둘레의 별
        const k = rand.int(knots.length / 3) * 3, s = knots[k + 2] * (0.35 + rand() * 0.5);
        const a = knots[k] + rand.normal() * s, b = knots[k + 1] + rand.normal() * s, r = Math.hypot(a, b);
        put(a, b, rand.normal() * zYoung + warp(r, Math.atan2(b, a)), BLUE, 0.3 + rand() * 0.45, 0.007 + 0.016 * rand() ** 3, rand() * 0.5);
        continue;
      }
      const r = radius(lo, hi, hArm);
      if (rand() > edge(r) * smooth(lo, lo + 0.07, r + 0.035)) continue; // 원반 끝과 팔의 뿌리에서 성기게
      const w = armWidth(r), theta = armTheta(arm, r), young = kind < 0.68;
      onSpiral(r, theta, PITCH_TAN, young ? rand.normal() * w * 0.8 + w * 0.15 : rand.normal() * w * 1.9, rand.normal() * w, q);
      const rr = Math.hypot(q[0], q[1]);
      if (young) put(q[0], q[1], rand.normal() * zYoung + warp(rr, theta), BLUE, 0.22 + rand() ** 2 * 0.5, 0.006 + 0.02 * rand() ** 3, rand() * 0.6);
      else put(q[0], q[1], rand.normal() * zThin * 0.7 + warp(rr, theta), WARM, 0.16 + rand() * 0.2, 0.008 + 0.018 * rand() ** 2, 0.5 + rand() * 0.5);
    }
    for (let k = 0; k < knots.length; k += 3) {
      if (rand() < 0.55) put(knots[k], knots[k + 1], rand.normal() * zYoung * 0.5 + warp(Math.hypot(knots[k], knots[k + 1]), Math.atan2(knots[k + 1], knots[k])), PINK, 0.42 + rand() * 0.3, 0.02 + rand() * 0.022, rand() * 0.25);
      else put(knots[k], knots[k + 1], rand.normal() * zYoung * 0.5, BLUE, 0.6 + rand() * 0.3, 0.016 + rand() * 0.014, 0.55);
    }
    if (dust) {                                                          // 먼지 띠: 팔의 안쪽 가장자리
      for (let i = 0, n = count(4600 * share); i < n; i++) {
        const r = radius(lo + 0.02, hi, hArm * 0.8);
        if (rand() > edge(r)) continue;
        const w = armWidth(r);
        onSpiral(r, armTheta(arm, r), PITCH_TAN, -w * 0.95 + rand.normal() * w * 0.42, rand.normal() * w, q);
        toLayer(frame, q[0], q[1], rand.normal() * zYoung * 0.4 + warp(Math.hypot(q[0], q[1]), Math.atan2(q[1], q[0])), p);
        dust.add(p[0], p[1], p[2], 0.03, 0.018, 0.014, (0.14 + rand() * 0.3) * (arm.major ? 1 : 0.75), (0.026 + rand() * 0.05) * S, dustFrom, to, rand());
      }
    }
  }
  // ── 국부 팔: 페르세우스 팔과 궁수 팔 사이의 짧은 가지 (태양이 그 안쪽 가장자리에 있다)
  for (let i = 0, n = count(1500); i < n; i++) {
    const t = rand(), theta = LOCAL_THETA[0] + (LOCAL_THETA[1] - LOCAL_THETA[0]) * t;
    if (rand() > Math.sin(Math.PI * Math.min(1, t * 1.25 + 0.06)) ** 0.6) continue; // 양 끝에서 가늘어진다
    const r = localArmRadius(theta), w = kpc(LOCAL_ARM.widthKpc);
    onSpiral(r, theta, LOCAL_TAN, rand.normal() * w, rand.normal() * w, q);
    put(q[0], q[1], rand.normal() * zYoung, BLUE, 0.22 + rand() ** 2 * 0.45, 0.006 + 0.016 * rand() ** 3, rand() * 0.6);
  }
  // ── 고른 원반: 나이 든 별 (따뜻한 흰색), 팔 사이를 채운다
  for (let i = 0, n = count(11000); i < n; i++) {
    const r = radius(0.1, DISC_RADIUS * 1.06, hOld * 1.25);
    if (rand() > edge(r)) continue;
    const theta = rand() * TAU;
    put(r * Math.cos(theta), r * Math.sin(theta), rand.normal() * zThin * (0.7 + 0.5 * r) + warp(r, theta), WARM, 0.12 + rand() * 0.2, 0.008 + 0.02 * rand() ** 2, rand() * 0.4);
  }
  // ── 막대와 팽대부, 중심의 별 무리
  const cb = Math.cos(BAR_THETA), sb = Math.sin(BAR_THETA), sLong = kpc(BAR.halfLengthKpc) / 2.4, sShort = kpc(BAR.sigmaShortKpc), sZ = kpc(BAR.sigmaZKpc), sBulge = kpc(BAR.bulgeSigmaKpc);
  for (let i = 0, n = count(4600); i < n; i++) {
    const u = rand.normal() * sLong;
    if (Math.abs(u) > kpc(BAR.halfLengthKpc) * 1.08) continue;
    const taper = 1 - 0.45 * Math.min(1, Math.abs(u) / kpc(BAR.halfLengthKpc)), v = rand.normal() * sShort * taper;
    put(u * cb - v * sb, u * sb + v * cb, rand.normal() * sZ * taper, CORE, 0.14 + rand() * 0.2, 0.009 + 0.018 * rand() ** 2, rand() * 0.25);
  }
  for (let i = 0, n = count(3300); i < n; i++) {
    rand.sphere(c);
    const r = Math.abs(rand.normal()) * sBulge * (0.25 + rand());
    put(c[0] * r, c[2] * r, c[1] * r * 0.72, rand() < 0.5 ? CORE : DEEP, 0.14 + rand() * 0.22, 0.009 + 0.02 * rand() ** 2, rand() * 0.2);
  }
  for (let i = 0, n = count(240); i < n; i++) {
    rand.sphere(c);
    const r = Math.abs(rand.normal()) * 0.03;
    put(c[0] * r, c[2] * r, c[1] * r * 0.8, WARM, 0.2 + rand() * 0.25, 0.007 + 0.012 * rand(), 0.2);
  }
  // ── 헤일로의 구상 성단: 원반을 둥글게 감싼다
  for (let i = 0, n = count(170); i < n; i++) {
    rand.sphere(c);
    const r = Math.min(2.6, 0.07 / (rand() ** 0.75 + 0.025));
    put(c[0] * r, c[2] * r, c[1] * r * 0.85, WARM, 0.5 + rand() * 0.3, 0.012 + rand() * 0.008, 0.1);
  }
  return cloud;
}

// 태양 둘레의 별: 은하 전체 모형만으로는 태양 가까이가 비므로(점 하나가 수백만 개의 별이다) 배율마다 따로 뽑아 겹쳐 둔다.
// 세 겹이 view.log 에 따라 차례로 나타났다 사라진다: 가까운 별 → 국부 팔의 띠 → 이웃한 궁수 팔·페르세우스 팔까지.
export const NEIGHBOURHOOD = [
  { id: 'near', count: 4200, sigma: 0.046, from: -99, to: 19.3 },
  { id: 'arm', count: 4600, sigma: 0.12, from: 18.95, to: 19.85 },
  { id: 'region', count: 5200, sigma: 0.3, from: 19.4, to: 20.45 },
];
export function buildNeighbourhood(cloud, frame, { seed = 'sun-neighbourhood', fraction = 1 } = {}) {
  const rand = rng(seed), p = [0, 0, 0], q = [0, 0], col = [0, 0, 0], S = frame.scale;
  const zYoung = kpc(DISC.youngHeightKpc), w = kpc(LOCAL_ARM.widthKpc);
  const sagittarius = ARMS.list.find((a) => a.id === 'sagittarius'), perseus = ARMS.list.find((a) => a.id === 'perseus');
  for (const level of NEIGHBOURHOOD) {
    const n = Math.round(level.count * fraction), s = level.sigma;
    for (let i = 0; i < n; i++) {
      const kind = rand();
      let a, b, z = rand.normal() * zYoung * (level.id === 'near' ? 0.9 : 1.1);
      if (level.id === 'near' || kind > (level.id === 'arm' ? 0.56 : 0.8)) {           // 사방으로 고른 별
        a = 1 + rand.normal() * s; b = rand.normal() * s;
        if (level.id !== 'near') z *= 1.5;
      } else if (level.id === 'arm' || kind < 0.42) {                                  // 국부 팔을 따라
        const theta = level.id === 'arm' ? rand.normal() * s * 1.5 : LOCAL_THETA[0] + (LOCAL_THETA[1] - LOCAL_THETA[0]) * rand();
        onSpiral(localArmRadius(theta), theta, LOCAL_TAN, rand.normal() * w, rand.normal() * w * 0.5, q);
        a = q[0]; b = q[1];
      } else {                                                                         // 이웃 팔의 가까운 토막
        const arm = kind < 0.63 ? sagittarius : perseus, theta = rand.normal() * 0.28, r = armRadius(arm, theta);
        onSpiral(r, theta, PITCH_TAN, rand.normal() * armWidth(r) * 0.9, rand.normal() * armWidth(r), q);
        a = q[0]; b = q[1];
      }
      toLayer(frame, a, b, z, p);
      starColour(rand, col);
      const bright = rand() ** 4;
      // 지름: 그 겹이 보이는 구간의 한가운데 배율에서 2 px 남짓, 밝은 별은 더 크게
      cloud.add(p[0], p[1], p[2], col[0], col[1], col[2], 0.34 + bright * 0.6, s * S * (0.0045 + bright * 0.012), level.from, level.to, rand());
    }
  }
  return cloud;
}
