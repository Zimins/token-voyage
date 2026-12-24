// 태양계 레이어 (view.log 9 ~ 13.6). 단위: 1 = 10^11 m. 좌표계 ②(SPEC A.6): 지구가 원점, 태양은 -X 로 1 AU, 토큰 줄은 태양 반대쪽(+X).
// 그리는 것
//   · 태양: 실제 크기의 구 + 화면 크기가 일정한 빛무리
//   · 행성(+명왕성): JPL 케플러 요소로 계산한 실제 타원 궤도와 2026년 3월 춘분(EPOCH)의 자리. 실제 크기의 구 + 찾기 쉬운 표지 점 + 이름표
//   · 궤도마다 근일점~원일점 거리 사이의 옅은 띠(가장자리가 조금 밝다). 여정의 이정표 고리(reach 레이어)는 NASA 가 적은 "지구와의 최소 거리"라서
//     지구를 향한 쪽 가장자리(외행성은 안쪽, 내행성은 바깥쪽)에 거의 닿는다(지구 궤도의 이심률만큼, 최대 0.017 AU 어긋난다). 설명 카드가 그렇게 말한다.
//   · 소행성대 · 목성 트로이군 · 카이퍼대 · 흩어진 원반: 범위만 실제인 표본 점(시드 고정)
//   · 말단 충격파 · 태양권 계면(보이저가 지나간 거리, 번진 띠와 옅은 구), 보이저 1·2호(2026-12-23 의 지구 거리)와 그 길
// 이름표는 HANDOVER 배율에서 별 레이어의 같은 이름표(태양 · 태양권 계면 · 보이저)로 끊김 없이 넘어간다.
// 지구는 좌표계 정의대로 원점에 둔다: 계산한 지구 자리(황경 179.64°, 0.996 AU)와 0.008 AU 어긋나지만 화면에서는 보이지 않는다.
import { AdditiveBlending, BufferGeometry, DoubleSide, Float32BufferAttribute, Group, Mesh, SphereGeometry } from 'three';
import { AU, EARTH, MOON, SUN, eclipticToLocal } from '../data/world.js';
import { rng } from '../util/rng.js';
import { hexToRgb } from '../util/color.js';
import { lerp, rangeFade, smoothstep } from '../util/ease.js';
import { lineMaterial, pointMaterial, points, segments, solidMaterial } from './kit.js';
import { glowDisc, glowPoints, shellDisc, worldPerPixel } from './solar.glow.js';
import { EPOCH, craftLocal, eccentricAnomaly, eclipticAuToLocal, heliocentric, orbitAt, pointOnOrbit, separation } from './solar.ephemeris.js';
import {
  ASTEROID_BELT, BODIES, EARTH_MARK, HANDOVER, HELIOPAUSE_LABEL_LON, HELIOSPHERE, KUIPER_BELT, SPACECRAFT_DATE, SRC_BELTS, SRC_ELEMENTS, SRC_FACTS, SRC_VOYAGER, SUN_MARK, VOYAGER_1, VOYAGER_2,
} from './solar.data.js';

const U = 1e11, au = AU / U, TAU = Math.PI * 2, DEG = Math.PI / 180;
const LANE = 0.075, RIBBON = 0.5; // 띠 · 태양권 경계의 기본 밝기
// 보이저는 태양권 전체가 화면에 들어오는 배율에서 켠다: 더 가까이서는 황도면의 발이 화면 밖이라 원근 때문에 카이퍼대 안에 있는 것처럼 보인다
const CRAFT_RISE = [12.95, 13.15], SUN_SUB_UNTIL = 12.45;
// 꼭짓점 색은 선형 값이라 화면에서는 훨씬 밝게 보인다(0.2 → 약 0.5). 눈에 보일 밝기 비율을 선형 값으로 바꾼다.
const seen = (v) => v ** 2.2;
const SUN_POS = [SUN.position[0] / U, SUN.position[1] / U, SUN.position[2] / U];
const AMBER = '#ffb45e', HELIO = '#6f8fd6', GUIDE = '#7388ad', EARTH_ORBIT = '#4a78d8'; // 지구 궤도는 토큰 줄의 청백색과 헷갈리지 않게 짙은 파랑

// 황도 직교 좌표(AU, 태양 중심) → 레이어 좌표
function toLayer(v, out = [0, 0, 0]) { eclipticAuToLocal(v, out); out[0] /= U; out[1] /= U; out[2] /= U; return out; }
// 태양 중심 황경·황위(도)·거리(AU) → 레이어 좌표
function fromSun(lonDeg, latDeg, distAu, out = [0, 0, 0]) {
  eclipticToLocal(lonDeg, latDeg, out, distAu * au);
  out[0] += SUN_POS[0]; out[1] += SUN_POS[1]; out[2] += SUN_POS[2];
  return out;
}
const craftPosition = (craft) => { const v = craftLocal(craft); v[0] /= U; v[1] /= U; v[2] /= U; return v; };

// 표지 점의 알파를 배율에 맞춘다. 타입 배열과 숫자만 쓰는 작은 함수로 떼어 둔다: update 안에서 객체를 읽으며 계산하면 실수가 힙에 잡힌다(프레임마다 할당).
function fadeMarks(log, spec, out) {
  for (let i = 0, n = spec.length >> 2; i < n; i++) {
    let v = (log - spec[i * 4]) * spec[i * 4 + 1];
    v = v < 0 ? 0 : v > 1 ? 1 : v;
    out[i * 4 + 3] = spec[i * 4 + 2] + spec[i * 4 + 3] * v * v * (3 - 2 * v);
  }
}
function withColors(object, colors, size = 3) { object.geometry.setAttribute('color', new Float32BufferAttribute(colors, size)); object.material.vertexColors = true; return object; }

export function createLayer(app) {
  const object = new Group();
  const p = [0, 0, 0], q = [0, 0, 0];

  // ── 행성의 자리와 궤도
  const bodies = BODIES.map((b) => {
    const orbit = orbitAt(b.id), E = eccentricAnomaly(orbit.M, orbit.e);
    return { ...b, orbit, E, pos: toLayer(pointOnOrbit(orbit, E)), rgb: hexToRgb(b.color), fromEarthNow: separation('earth', b.id) * AU };
  });
  const byId = Object.fromEntries(bodies.map((b) => [b.id, b]));

  // 궤도선: 행성에서 뒤쪽으로 갈수록 어두워지는 한 바퀴. 묶음(안쪽·바깥·명왕성)마다 그리기 한 번.
  const N = 240;
  const orbitLine = (list, extra) => {
    const pos = [], col = [];
    for (const b of list) {
      for (let k = 0; k < N; k++) {
        for (let s = 0; s < 2; s++) {
          const f = (k + s) / N, v = 0.2 + 0.8 * (1 - f) ** 2.4;
          toLayer(pointOnOrbit(b.orbit, b.E - f * TAU, p), q);
          pos.push(q[0], q[1], q[2]); col.push(b.rgb[0] * v, b.rgb[1] * v, b.rgb[2] * v);
        }
      }
    }
    extra?.(pos, col);
    return withColors(segments(pos, lineMaterial(app, '#ffffff', 1, { additive: true })), col);
  };
  const earthRgb = hexToRgb(EARTH_MARK.color), earthOrbitRgb = hexToRgb(EARTH_ORBIT), guideRgb = hexToRgb(GUIDE);
  const innerLines = orbitLine([byId.mercury, byId.venus, byId.mars], (pos, col) => {
    for (let k = 0; k < N; k++) {                                   // 지구 궤도: 태양 둘레 1 AU 의 원(원점을 지난다). 지구는 황경이 느는 쪽(-Z)으로 돈다.
      for (let s = 0; s < 2; s++) {
        const f = (k + s) / N, v = 0.2 + 0.8 * (1 - f) ** 2.4;
        fromSun(180 - f * 360, 0, 1, q);
        pos.push(q[0], q[1], q[2]); col.push(earthOrbitRgb[0] * v, earthOrbitRgb[1] * v, earthOrbitRgb[2] * v);
      }
    }
    const moonR = MOON.distance / U, y = -EARTH.radius / U;          // 달 궤도: 달 레이어와 같은 자리(지구 중심 둘레)
    for (let k = 0; k < 48; k++) {
      for (let s = 0; s < 2; s++) { const a = ((k + s) / 48) * TAU; pos.push(Math.cos(a) * moonR, y, Math.sin(a) * moonR); col.push(0.3, 0.33, 0.38); }
    }
    for (let k = 0; k < 30; k++) {                                   // 태양 → 지구 점선: 토큰 줄이 태양 반대쪽으로 뻗는다는 것을 보여 준다
      const a = (k + 0.2) / 30, b = (k + 0.65) / 30;
      pos.push(SUN_POS[0] * (1 - a), 0, 0, SUN_POS[0] * (1 - b), 0, 0);
      for (let s = 0; s < 2; s++) col.push(guideRgb[0] * 0.42, guideRgb[1] * 0.42, guideRgb[2] * 0.42);
    }
  });
  const outerLines = orbitLine([byId.jupiter, byId.saturn, byId.uranus, byId.neptune]);
  const plutoLine = orbitLine([byId.pluto]);

  // 근일점~원일점 띠: 궤도면 위, 태양을 중심으로 한 고리. 명왕성은 카이퍼대 전체를 덮으므로 뺀다.
  const lanePos = [], laneCol = [], laneIdx = [];
  for (const b of bodies) {
    if (b.id === 'pluto') continue;
    // 넓게 칠하면 탁한 판처럼 보인다: 두 가장자리만 밝히고 속은 거의 비운다
    const S = 144, base = lanePos.length / 3, o = b.orbit, w = (o.Q - o.q) * 0.2, radii = [o.q, o.q + w, o.Q - w, o.Q];
    for (let j = 0; j <= S; j++) {
      const a = (j / S) * TAU, c = Math.cos(a), s = Math.sin(a);
      for (let k = 0; k < 4; k++) {
        const r = radii[k], v = k === 0 || k === 3 ? 1 : seen(0.22);
        p[0] = (o.P[0] * c + o.Qv[0] * s) * r; p[1] = (o.P[1] * c + o.Qv[1] * s) * r; p[2] = (o.P[2] * c + o.Qv[2] * s) * r;
        toLayer(p, q); lanePos.push(q[0], q[1], q[2]); laneCol.push(b.rgb[0] * v, b.rgb[1] * v, b.rgb[2] * v);
      }
      if (j < S) { const i = base + j * 4; for (let k = 0; k < 3; k++) laneIdx.push(i + k, i + k + 1, i + k + 4, i + k + 1, i + k + 5, i + k + 4); }
    }
  }
  const laneGeo = new BufferGeometry();
  laneGeo.setAttribute('position', new Float32BufferAttribute(lanePos, 3)); laneGeo.setAttribute('color', new Float32BufferAttribute(laneCol, 3)); laneGeo.setIndex(laneIdx);
  const laneMat = solidMaterial(app, '#ffffff', LANE, { depthWrite: false });
  laneMat.vertexColors = true; laneMat.blending = AdditiveBlending; laneMat.side = DoubleSide; laneMat.depthTest = false;
  laneMat.forceSinglePass = true; // 투명한 양면 재질은 three 가 뒷면·앞면 두 번에 나눠 그리며 매번 프로그램 키를 다시 만든다(프레임마다 할당)
  const lanes = new Mesh(laneGeo, laneMat); lanes.frustumCulled = false; lanes.renderOrder = -2;

  // ── 띠의 표본 점. 범위·틈·두께만 실제이고 점 하나하나는 실제 천체가 아니다.
  const belt = (seed, fill) => {
    const rand = rng(seed), pos = [], col = [];
    fill(rand, (lon, lat, r, rgb, v) => { fromSun(lon, lat, r, q); pos.push(q[0], q[1], q[2]); col.push(rgb[0] * v, rgb[1] * v, rgb[2] * v); });
    return points(pos, pointMaterial(app, '#ffffff', 1.6, 1, { colors: true, additive: true }), col);
  };
  const rock = hexToRgb('#c8a67a'), ice = hexToRgb('#8fb0e6');
  const asteroids = belt('solar:asteroids', (rand, put) => {
    const { inner, outer, gaps } = ASTEROID_BELT;
    for (let i = 0; i < 4200; i++) {
      const r = rand.range(inner, outer);
      if (gaps.some((g) => Math.abs(r - g) < 0.022) && rand() < 0.88) continue; // 커크우드 틈
      put(rand() * 360, rand.normal() * 5.5, r, rock, rand.range(0.35, 1));
    }
    const j = byId.jupiter, jLon = Math.atan2(heliocentric('jupiter', EPOCH.jd, p)[1], p[0]) / DEG;
    for (let i = 0; i < 520; i++) put(jLon + (i % 2 ? 60 : -60) + rand.normal() * 9, rand.normal() * 9, j.orbit.a + rand.normal() * 0.12, rock, rand.range(0.3, 0.8)); // 트로이군(L4 · L5)
  });
  const kuiper = belt('solar:kuiper', (rand, put) => {
    const { inner, outer, scattered } = KUIPER_BELT;
    for (let i = 0; i < 5200; i++) {
      const pick = rand();
      const r = pick < 0.16 ? 39.4 + rand.normal() * 0.35 : pick < 0.72 ? 45 + rand.normal() * 1.7 : rand.range(inner, outer); // 명왕성족(3:2 공명) · 고전 카이퍼대 · 나머지
      if (r < inner || r > outer + 2) continue;
      put(rand() * 360, rand.normal() * (pick < 0.72 && pick >= 0.16 ? 4 : 11), r, ice, rand.range(0.3, 0.95));
    }
    for (let i = 0; i < 900; i++) put(rand() * 360, rand.normal() * 17, outer * (scattered / outer) ** (rand() ** 1.7), ice, rand.range(0.2, 0.6)); // 흩어진 원반
  });

  // ── 태양권과 보이저
  const v1 = craftPosition(VOYAGER_1), v2 = craftPosition(VOYAGER_2);
  const helioRgb = hexToRgb(HELIO), amberRgb = hexToRgb(AMBER);
  const farPos = [], farCol = [];
  const push = (a, b, rgb, va, vb = va) => { farPos.push(a[0], a[1], a[2], b[0], b[1], b[2]); farCol.push(rgb[0] * va, rgb[1] * va, rgb[2] * va, rgb[0] * vb, rgb[1] * vb, rgb[2] * vb); };
  const a3 = [0, 0, 0], b3 = [0, 0, 0];
  // 경계는 또렷한 선이 아니라 번진 리본으로 그린다(움직이는 경계이고, 여정의 점선 고리와 헷갈리지 않게). 황도면 위, 태양 중심.
  const ribbonPos = [], ribbonCol = [], ribbonIdx = [];
  // 단면: 가는 밝은 심 + 안쪽(태양 쪽)으로 길게 번지는 옅은 자락. 넓고 고르게 칠하면 굵은 테처럼 보인다.
  const RIBBON_R = [0.95, 0.99, 0.997, 1, 1.003, 1.008], RIBBON_V = [0, 0.1, 0.4, 1, 0.4, 0].map(seen), K = RIBBON_R.length;
  const ribbon = (radius, v) => {
    const S = 200, base = ribbonPos.length / 3;
    for (let j = 0; j <= S; j++) {
      for (let k = 0; k < K; k++) { fromSun((j / S) * 360, 0, radius * RIBBON_R[k], a3); ribbonPos.push(a3[0], a3[1], a3[2]); const w = RIBBON_V[k] * v; ribbonCol.push(helioRgb[0] * w, helioRgb[1] * w, helioRgb[2] * w); }
      if (j < S) for (let k = 0; k < K - 1; k++) { const i = base + j * K + k; ribbonIdx.push(i, i + 1, i + K, i + 1, i + K + 1, i + K); }
    }
  };
  ribbon(HELIOSPHERE.heliopause, 1);
  ribbon(HELIOSPHERE.terminationShock, seen(0.62));
  const ribbonGeo = new BufferGeometry();
  ribbonGeo.setAttribute('position', new Float32BufferAttribute(ribbonPos, 3)); ribbonGeo.setAttribute('color', new Float32BufferAttribute(ribbonCol, 3)); ribbonGeo.setIndex(ribbonIdx);
  const ribbonMat = solidMaterial(app, '#ffffff', RIBBON, { depthWrite: false });
  ribbonMat.vertexColors = true; ribbonMat.blending = AdditiveBlending; ribbonMat.side = DoubleSide; ribbonMat.depthTest = false; ribbonMat.forceSinglePass = true;
  const ribbons = new Mesh(ribbonGeo, ribbonMat); ribbons.frustumCulled = false; ribbons.renderOrder = -1;
  // 태양권 계면의 구: 카메라를 향한 원판에 껍질의 밝기를 그린다
  const bubble = shellDisc(app, HELIO, { opacity: 0.075 });
  bubble.position.set(SUN_POS[0], SUN_POS[1], SUN_POS[2]); bubble.scale.setScalar(HELIOSPHERE.heliopause * au * 2); bubble.renderOrder = -3;
  const crafts = [{ c: VOYAGER_1, pos: v1 }, { c: VOYAGER_2, pos: v2 }];
  for (const { c, pos } of crafts) {
    push(fromSun(c.lon, c.lat, c.pathFromAu, a3), pos, amberRgb, 0.12, 0.95);                                  // 지나온 길(마지막 행성을 지난 뒤로는 거의 직선)
    for (let k = 0; k < 24; k++) { a3[0] = b3[0] = pos[0]; a3[2] = b3[2] = pos[2]; a3[1] = pos[1] * (k / 24); b3[1] = pos[1] * ((k + 0.5) / 24); push(a3, b3, guideRgb, 0.6); } // 황도면까지의 수선(점선)
  }
  const farLines = withColors(segments(farPos, lineMaterial(app, '#ffffff', 1, { additive: true })), farCol);

  // ── 실제 크기의 천체: 구 하나씩을 한 지오메트리로 합친다. 태양을 향한 쪽이 밝다(꼭짓점 색에 구워 넣음).
  const bodyPos = [], bodyCol = [], bodyIdx = [];
  const sphere = (c, r, rgb, lit) => {
    const g = new SphereGeometry(r, 20, 12), src = g.attributes.position.array, base = bodyPos.length / 3;
    const sx = SUN_POS[0] - c[0], sy = SUN_POS[1] - c[1], sz = SUN_POS[2] - c[2], sn = Math.hypot(sx, sy, sz) || 1;
    for (let i = 0; i < src.length; i += 3) {
      const v = lit ? 0.22 + 0.78 * Math.max(0, (src[i] * sx + src[i + 1] * sy + src[i + 2] * sz) / (r * sn)) : 1;
      bodyPos.push(src[i] + c[0], src[i + 1] + c[1], src[i + 2] + c[2]); bodyCol.push(rgb[0] * v, rgb[1] * v, rgb[2] * v);
    }
    for (const i of g.index.array) bodyIdx.push(i + base);
    g.dispose();
  };
  sphere(SUN_POS, SUN.radius / U, hexToRgb(SUN_MARK.core), false);
  sphere([0, -EARTH.radius / U, 0], EARTH.radius / U, hexToRgb('#3f78c9'), true); // 지구·달 레이어와 같은 자리
  for (const b of bodies) sphere(b.pos, b.radius / U, b.rgb, true);
  const bodyGeo = new BufferGeometry();
  bodyGeo.setAttribute('position', new Float32BufferAttribute(bodyPos, 3)); bodyGeo.setAttribute('color', new Float32BufferAttribute(bodyCol, 3)); bodyGeo.setIndex(bodyIdx);
  const bodyMat = solidMaterial(app, '#ffffff', 1); bodyMat.vertexColors = true;
  const bodyMesh = new Mesh(bodyGeo, bodyMat); bodyMesh.frustumCulled = false;

  // ── 표지 점: 행성 · 지구 · 탐사선 · 태양권 계면을 지난 자리 · 수선의 발. 알파는 배율에 따라 update 에서 바꾼다.
  const marks = [];
  for (const b of bodies) marks.push({ pos: b.pos, size: b.size, rgb: b.rgb, a: 1, fade: [b.show[2] + 0.1, b.show[3] + 0.4] });
  marks.push({ pos: [0, 0, 0], size: EARTH_MARK.size, rgb: earthRgb, a: 1, fade: [11.9, 12.5] });
  for (const { c, pos } of crafts) {
    marks.push({ pos, size: 10, rgb: amberRgb, a: 1, rise: CRAFT_RISE });
    marks.push({ pos: fromSun(c.lon, c.lat, c === VOYAGER_1 ? HELIOSPHERE.heliopause : HELIOSPHERE.heliopauseVoyager2), size: 6, rgb: helioRgb, a: 0.9, rise: CRAFT_RISE });
    marks.push({ pos: [pos[0], 0, pos[2]], size: 5, rgb: guideRgb, a: 0.7, rise: CRAFT_RISE });
  }
  const markColors = new Float32Array(marks.length * 4);
  marks.forEach((m, i) => { markColors[i * 4] = m.rgb[0]; markColors[i * 4 + 1] = m.rgb[1]; markColors[i * 4 + 2] = m.rgb[2]; markColors[i * 4 + 3] = m.a; });
  const markPoints = glowPoints(app, marks.flatMap((m) => m.pos), marks.map((m) => m.size), markColors);
  markPoints.renderOrder = 3;
  const markAlpha = markPoints.geometry.attributes.aColor;
  // [시작 배율, 1/폭, 알파 = c0 + c1 × smoothstep] × 표지. fade 는 0.15 까지만 어두워지고, rise 는 0 에서 켜진다.
  const markSpec = Float32Array.from(marks.flatMap((m) => { const r = m.fade ?? m.rise; return [r[0], 1 / (r[1] - r[0]), m.fade ? m.a : 0, m.fade ? -0.85 * m.a : m.a]; }));

  const sunGlow = glowDisc(app, SUN_MARK.core, SUN_MARK.halo, { core: 0.15 });
  sunGlow.position.set(SUN_POS[0], SUN_POS[1], SUN_POS[2]); sunGlow.renderOrder = 2;

  object.add(bubble, lanes, ribbons, kuiper, asteroids, plutoLine, outerLines, innerLines, farLines, bodyMesh, markPoints, sunGlow);

  // ── 이름표. show = 보이는 배율 구간. 글자는 언어·단위가 바뀔 때만 다시 만든다.
  let lastLog = NaN;
  const label = (id, pos, priority, show, anchor, fill) => ({ id: `solar:${id}`, pos, text: '', sub: '', kind: 'place', priority, anchor, opacity: 0, fact: null, names: id, show, fill });
  const auText = (n) => app.fmt.decimal(n, n < 10 ? 2 : 1);
  const src = `${SRC_FACTS}; ${SRC_ELEMENTS}`;
  const planetFact = (b) => {
    const { fmt } = app, found = app.journey?.stage?.(b.id), stage = found && found.m > 0 && Number.isFinite(found.m) ? found : null; // 거리가 없는 단계는 없는 것으로 친다
    const vars = { mean: fmt.distance(b.orbit.a * AU), au: auText(b.orbit.a), min: fmt.distance(b.minEarth), date: fmt.date(EPOCH.iso), now: fmt.distance(b.fromEarthNow), stage: stage ? fmt.distance(stage.m) : '' };
    const key = !stage ? 'solar.fact.planet' : b.id !== 'pluto' && Math.abs(stage.m - b.minEarth) / b.minEarth < 0.02 ? 'solar.fact.planetMilestone' : 'solar.fact.planetStage'; // 명왕성은 띠를 그리지 않는다
    return { key, vars, source: src };
  };
  const craftFill = (key, craft) => (l) => {
    const { t, fmt } = app, auNow = auText(craft.fromEarth / AU);
    l.text = t(`solar.${key}`); l.sub = t('solar.sub.craft', { au: auNow, date: fmt.date(SPACECRAFT_DATE) });
    l.fact = { key: `solar.fact.${key}`, vars: { date: fmt.date(SPACECRAFT_DATE), au: auNow, distance: fmt.distance(craft.fromEarth, { long: true, digits: 4 }), hours: fmt.decimal(craft.lightHours, 1), lightDay: craft.lightDay ? fmt.date(craft.lightDay) : '' }, source: SRC_VOYAGER };
  };
  const labels = [
    label('sun', SUN_POS, 90, [10.8, 11.0, HANDOVER, HANDOVER], 'top', (l) => {
      const { t, fmt } = app;
      l.text = t('solar.sun'); l.near = t('solar.sub.sun', { distance: fmt.distance(AU) }); l.sub = l.near; lastLog = NaN; // 둘째 줄은 update 가 배율에 따라 켜고 끈다
      l.fact = { key: 'solar.fact.sun', vars: { distance: fmt.distance(AU, { long: true }), minutes: fmt.decimal(AU / 299792458 / 60, 1) }, source: SRC_FACTS };
    }),
    label('toSun', [0, 0, 0], 64, [9.4, 9.7, 10.7, 10.95], 'top', (l) => { // 태양이 화면 밖에 있을 때 방향을 알려 준다. 자리는 update 가 화면 왼쪽 가장자리 근처로 옮긴다.
      const { t, fmt } = app;
      l.text = t('solar.toSun'); l.sub = t('solar.sub.sun', { distance: fmt.distance(AU) });
      l.fact = { key: 'solar.fact.sun', vars: { distance: fmt.distance(AU, { long: true }), minutes: fmt.decimal(AU / 299792458 / 60, 1) }, source: SRC_FACTS };
    }),
    label('earth', [0, 0, 0], 66, [9.2, 9.5, 11.5, 11.8], 'bottom', (l) => {
      const { t, fmt } = app;
      l.text = t('solar.earth'); l.sub = t('solar.sub.earth');
      l.fact = { key: 'solar.fact.earth', vars: { distance: fmt.distance(AU, { long: true }), date: fmt.date(EPOCH.iso) }, source: SRC_ELEMENTS };
    }),
    ...bodies.map((b) => label(b.id, b.pos, b.priority, b.show, 'right', (l) => {
      l.text = app.t(`solar.${b.id}`); l.sub = app.t('solar.sub.mean', { au: auText(b.orbit.a) });
      l.fact = planetFact(b);
    })),
    label('asteroidBelt', fromSun(222, 0, 2.7), 44, [11.25, 11.5, 12.2, 12.45], 'top', (l) => {
      const { t, fmt } = app, vars = { inner: fmt.decimal(ASTEROID_BELT.inner, 2), outer: fmt.decimal(ASTEROID_BELT.outer, 2) };
      l.text = t('solar.asteroidBelt'); l.sub = t('solar.sub.range', vars); l.fact = { key: 'solar.fact.asteroidBelt', vars, source: SRC_BELTS };
    }),
    label('kuiperBelt', fromSun(236, 0, 46), 46, [12.4, 12.65, 13.15, 13.35], 'top', (l) => {
      const { t, fmt } = app, vars = { inner: fmt.decimal(KUIPER_BELT.inner, 0), outer: fmt.decimal(KUIPER_BELT.outer, 0) };
      l.text = t('solar.kuiperBelt'); l.sub = t('solar.sub.range', vars); l.fact = { key: 'solar.fact.kuiperBelt', vars, source: SRC_BELTS };
    }),
    label('terminationShock', fromSun(74, 0, HELIOSPHERE.terminationShock), 40, [12.95, 13.1, HANDOVER, HANDOVER], 'bottom', (l) => {
      const { t, fmt } = app, shock = auText(HELIOSPHERE.terminationShock);
      l.text = t('solar.terminationShock'); l.sub = t('solar.sub.boundary', { au: shock });
      l.fact = { key: 'solar.fact.terminationShock', vars: { au: shock, month: fmt.month('2004-12') }, source: SRC_VOYAGER };
    }),
    label('heliopause', fromSun(HELIOPAUSE_LABEL_LON, 0, HELIOSPHERE.heliopause), 68, [12.8, 13.0, HANDOVER, HANDOVER], 'top', (l) => {
      const { t, fmt } = app;
      l.text = t('solar.heliopause'); l.sub = t('solar.sub.boundary', { au: auText(HELIOSPHERE.heliopause) });
      l.fact = { key: 'solar.fact.heliopause', vars: { date1: fmt.date(HELIOSPHERE.crossed1), au1: auText(HELIOSPHERE.heliopause), date2: fmt.date(HELIOSPHERE.crossed2), au2: auText(HELIOSPHERE.heliopauseVoyager2) }, source: SRC_VOYAGER };
    }),
    label('voyager1', v1, 84, [13.0, 13.15, HANDOVER, HANDOVER], 'right', craftFill('voyager1', VOYAGER_1)),
    label('voyager2', v2, 60, [13.0, 13.15, HANDOVER, HANDOVER], 'left', craftFill('voyager2', VOYAGER_2)),
  ];
  const toSun = labels.find((l) => l.id === 'solar:toSun'), sunLabel = labels[0];
  const refresh = () => { for (const l of labels) l.fill(l); };
  refresh();
  const offLang = app.bus.on('lang', refresh), offPeriod = app.bus.on('period', refresh);

  // 밝기를 정하고, 0 이면 아예 그리지 않는다(그릴 목록이 짧을수록 three 의 정렬이 프레임마다 잡는 메모리가 준다)
  const dim = (o, base) => { o.material.userData.fadeBase = base; o.visible = base > 0.002; };
  return {
    id: 'solar', unitLog: 11, range: [9, 9.5, 13.3, 13.6], object, // 별 레이어(13.2~13.5 에 켜진다)와 13.4 에서 0.74 씩으로 엇갈린다: 둘 다 어두워지는 순간이 없다
    // 둘째 자세: 태양권 배율에서는 조금 물러나 먼 쪽 위를 본다. 보이저 1호가 황도 북쪽 35° 로 먼 쪽에 있어서 기본 자세로는 화면 위로 벗어난다.
    poses: [{ log: 11.3, yaw: -0.12, pitch: 0.98, dist: 3.5, target: [0, 0, 0] }, { log: 13.15, yaw: -0.05, pitch: 0.86, dist: 5, target: [0, 0.22, -0.4] }],
    animated: () => !app.reducedMotion,
    update(frame) {
      const log = frame.view.log, scale = object.scale.x;
      // 배율에 따른 밝기: 멀어지면 안쪽 궤도는 태양 둘레의 한 점으로 모이므로 줄이고, 바깥 구조는 가까워질 때 켠다
      const far = smoothstep(12.2, 13.0, log), helio = smoothstep(12.3, 12.9, log);
      innerLines.material.userData.fadeBase = lerp(0.95, 0.3, far);
      outerLines.material.userData.fadeBase = lerp(0.9, 0.6, smoothstep(13.0, 13.5, log));
      const small = Math.min(1, Math.max(0.62, Math.min(frame.size.w, frame.size.h) / 800)); // 좁은 화면: 표지를 줄이고, 촘촘해지는 띠를 어둡게
      asteroids.material.userData.fadeBase = (0.05 + 0.6 * (1 - smoothstep(11.9, 12.8, log))) * small;
      kuiper.material.userData.fadeBase = lerp(0.75, 0.24, smoothstep(12.7, 13.3, log)) * small * small;
      dim(plutoLine, 0.55 * smoothstep(11.7, 12.3, log));
      dim(lanes, LANE * lerp(0.6, 1, smoothstep(10.6, 11.5, log)) * (1 - smoothstep(12.9, 13.4, log))); // 가까이서는 띠가 화면을 넓게 덮으므로 더 옅게
      dim(farLines, 0.85 * smoothstep(CRAFT_RISE[0], CRAFT_RISE[1], log));
      dim(ribbons, RIBBON * helio); dim(bubble, 0.075 * helio);
      bubble.quaternion.copy(frame.camera.quaternion);
      if (log !== lastLog) {
        lastLog = log;
        fadeMarks(log, markSpec, markAlpha.array);
        markAlpha.needsUpdate = true;
        for (let i = 0; i < labels.length; i++) labels[i].opacity = rangeFade(labels[i].show, log);
        toSun.pos[0] = -0.82 * 10 ** (log - 11);
        sunLabel.sub = log < SUN_SUB_UNTIL ? sunLabel.near : ''; // 멀리서는 가운데가 붐빈다: 지구까지의 거리 줄을 뺀다(미리 만든 글자를 바꿔 낄 뿐이다)
      }
      markPoints.material.uniforms.uDpr.value = frame.dpr; markPoints.material.uniforms.uGrow.value = small;
      // 태양의 빛무리: 화면에서 일정한 크기(멀어지면 조금 작게), 실제 크기보다 작아지지는 않는다. 느리게 숨 쉰다.
      const breathe = app.reducedMotion ? 1 : 1 + Math.sin(frame.time * 0.9) * 0.035;
      const px = lerp(150, 84, smoothstep(11.6, 13.3, log)) * breathe * small;
      const world = Math.max(px * worldPerPixel(frame.camera, SUN_POS[0] * scale, SUN_POS[1] * scale, SUN_POS[2] * scale, frame.size.h), (SUN.radius / U) * scale * 7);
      sunGlow.scale.setScalar(world / scale);
      sunGlow.quaternion.copy(frame.camera.quaternion);
    },
    labels: () => labels,
    dispose() {
      offLang(); offPeriod();
      object.traverse((o) => { o.geometry?.dispose(); o.material?.dispose?.(); });
    },
  };
}
