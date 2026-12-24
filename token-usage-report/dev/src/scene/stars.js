// 별 레이어 (view.log 13.2 ~ 19.6). 단위: 1 = 10^16 m (약 1.06광년). 좌표계 ②(SPEC A.6): 지구가 원점이고 태양은 -X 로 1 AU(이 배율에서는 같은 점),
// XZ = 황도면, +Y = 황도 북극. 별의 방향은 data/world.js 의 equatorialToLocal(J2000 적경·적위)로 놓아 뒷배경의 은하수 띠 · 은하 레이어와 맞는다.
// 그리는 것 (안쪽부터)
//   · 태양권의 구와 보이저 1·2호, 세드나의 궤도: 태양계 레이어가 사라진 뒤 13.2~14.5 구간을 잇는다
//   · 오르트 구름: 2 000~100 000 AU 의 표본 점 + 바깥 가장자리의 옅은 구 껍질(관측된 적 없는 모형 추정)
//   · 광년·파섹 눈금 고리(1·10·100·1 000), 황도면 위
//   · 가까운 계와 이름난 밝은 별(stars.catalogue.js): 실제 방향과 거리, 분광형의 색. 황도면까지의 수선으로 높이를 읽는다.
//     별과 수선은 별마다 제 거리가 화면에 들어올 즈음에 켠다(화면 밖 먼 별의 수선이 화면을 가로지르지 않게).
//   · 이름 없는 배경 별: 통계적으로 뿌린 표본(목록이 아니다). 500광년 밖에서는 은하 원반을 따라 납작하다
// 태양계 레이어와 함께 쓰는 파일: solar.glow.js(빛점 셰이더) · solar.ephemeris.js(궤도·탐사선 자리) · solar.data.js(태양권·보이저 수치)와 solar.* 이름표 문자열.
import { Float32BufferAttribute, Group } from 'three';
import { AU, GALAXY, LIGHT_YEAR, SUN, eclipticToLocal, equatorialToLocal } from '../data/world.js';
import { rng } from '../util/rng.js';
import { hexToRgb } from '../util/color.js';
import { lerp, rangeFade, smoothstep } from '../util/ease.js';
import { lineMaterial, segments } from './kit.js';
import { fieldPoints, glowDisc, glowPoints, shellDisc, worldPerPixel } from './solar.glow.js';
import { ELEMENTS, craftLocal, eccentricAnomaly, eclipticAuToLocal, orbitFrom, pointOnOrbit } from './solar.ephemeris.js';
import { HANDOVER, HELIOPAUSE_LABEL_LON, HELIOSPHERE, SPACECRAFT_DATE, SRC_ELEMENTS, SRC_VOYAGER, SUN_MARK, VOYAGER_1, VOYAGER_2 } from './solar.data.js';
import { NEAREST_COUNT, OORT, PARSEC, SEDNA, SRC_BRIGHT, SRC_GAIA, SRC_NEAR, SRC_OORT, SRC_SEDNA, STARS, starLook } from './stars.catalogue.js';

const U = 1e16, LY = LIGHT_YEAR / U, au = AU / U, TAU = Math.PI * 2;
const TAKEOVER = HANDOVER + 1e-4; // 태양계 레이어의 같은 이름표가 꺼진 바로 다음부터 켠다
const SUN_POS = [SUN.position[0] / U, SUN.position[1] / U, SUN.position[2] / U];
const AMBER = '#ffb45e', HELIO = '#6f8fd6', GUIDE = '#7388ad', SCALE = '#5d7399', ICE = '#8fb0e6', SEDNA_TINT = '#d98f78';
const GAIA_IDS = new Set(['proxima', 'trappist1', 'hyades', 'pleiades']);
// 설명 문장에 들어가는 별마다의 수. (프록시마: 4.2465광년 ÷ 보이저 1호의 속력 약 3.57 AU/년 ≈ 75 000년. 바너드별: 고유 운동 10.4″/년으로 보름달 지름 31′ 를 가는 데 약 180년.)
const EXTRA = { proxima: (f) => ({ years: f.full(75000) }), alphaCentauri: (f) => ({ proxima: f.distance(4.2465 * LIGHT_YEAR, { long: true, digits: 3 }) }), barnard: (f) => ({ years: f.full(180) }), luhman16: (f) => ({ year: f.year('2013') }), vega: (f) => ({ years: f.full(12000) }), trappist1: (f) => ({ count: f.full(7) }), betelgeuse: (f) => ({ radius: f.full(760) }) };

function fromSun(lonDeg, latDeg, distAu, out = [0, 0, 0]) {
  eclipticToLocal(lonDeg, latDeg, out, distAu * au);
  out[0] += SUN_POS[0]; out[1] += SUN_POS[1]; out[2] += SUN_POS[2];
  return out;
}
// 별마다의 밝기(빛점 → 수선과 그 발)를 배율에 맞춘다. at = [빛점이 켜지기 시작하는 배율, 수선이 켜지기 시작하는 배율] × 별.
// 타입 배열과 숫자만 쓰는 작은 함수로 떼어 둔다: 큰 update 안에서 객체를 읽고 smoothstep 을 부르면 실수 하나하나가 힙에 잡힌다(프레임마다 수 kB).
function fadeStars(log, at, alpha, stalkColor, stalkBase) {
  for (let j = 0, n = at.length >> 1; j < n; j++) {
    let a = (log - at[j * 2]) * 2.5, b = (log - at[j * 2 + 1]) * 3.3333;
    a = a < 0 ? 0 : a > 1 ? 1 : a; b = b < 0 ? 0 : b > 1 ? 1 : b;
    a = a * a * (3 - 2 * a); b = b * b * (3 - 2 * b);
    alpha[j * 8 + 3] = a; alpha[j * 8 + 7] = 0.45 * b;
    for (let k = j * 6, e = k + 6; k < e; k++) stalkColor[k] = stalkBase[k] * b;
  }
}
function withColors(object, colors) { object.geometry.setAttribute('color', new Float32BufferAttribute(colors, 3)); object.material.vertexColors = true; return object; }

export function createLayer(app) {
  const object = new Group();
  const a3 = [0, 0, 0], b3 = [0, 0, 0];
  const lines = (pos, col) => withColors(segments(pos, lineMaterial(app, '#ffffff', 1, { additive: true })), col);
  const pushSeg = (pos, col, a, b, rgb, va, vb = va) => { pos.push(a[0], a[1], a[2], b[0], b[1], b[2]); col.push(rgb[0] * va, rgb[1] * va, rgb[2] * va, rgb[0] * vb, rgb[1] * vb, rgb[2] * vb); };

  // ── 태양권 · 보이저 · 세드나 (13.2 ~ 15)
  const helioRgb = hexToRgb(HELIO), amberRgb = hexToRgb(AMBER), guideRgb = hexToRgb(GUIDE), sednaRgb = hexToRgb(SEDNA_TINT);
  const nearPos = [], nearCol = [];
  for (let k = 0; k < 160; k++) { fromSun((k / 160) * 360, 0, HELIOSPHERE.heliopause, a3); fromSun(((k + 1) / 160) * 360, 0, HELIOSPHERE.heliopause, b3); pushSeg(nearPos, nearCol, a3, b3, helioRgb, 0.6); }
  const crafts = [VOYAGER_1, VOYAGER_2].map((c) => { const v = craftLocal(c); return { c, pos: [v[0] / U, v[1] / U, v[2] / U] }; });
  for (const { c, pos } of crafts) {
    pushSeg(nearPos, nearCol, fromSun(c.lon, c.lat, c.pathFromAu, a3), pos, amberRgb, 0.12, 0.95);
    for (let k = 0; k < 16; k++) { a3[0] = b3[0] = pos[0]; a3[2] = b3[2] = pos[2]; a3[1] = pos[1] * (k / 16); b3[1] = pos[1] * ((k + 0.5) / 16); pushSeg(nearPos, nearCol, a3, b3, guideRgb, 0.6); }
  }
  const sedna = orbitFrom(SEDNA.a, SEDNA.e, SEDNA.i, SEDNA.node, SEDNA.peri, SEDNA.M), sednaE = eccentricAnomaly(sedna.M, sedna.e);
  const onSedna = (E, out) => { eclipticAuToLocal(pointOnOrbit(sedna, E, out), out); out[0] /= U; out[1] /= U; out[2] /= U; return out; };
  for (let k = 0; k < 360; k++) {                                     // 근일점 근처는 빠르게 지나므로 이심 이각으로 고르게 나눈다
    const f0 = k / 360, f1 = (k + 1) / 360;
    pushSeg(nearPos, nearCol, onSedna(sednaE - f0 * TAU, a3), onSedna(sednaE - f1 * TAU, b3), sednaRgb, 0.25 + 0.75 * (1 - f0) ** 2.4, 0.25 + 0.75 * (1 - f1) ** 2.4);
  }
  const sednaPos = onSedna(sednaE, [0, 0, 0]), sednaFar = onSedna(Math.PI, [0, 0, 0]);
  const nearLines = lines(nearPos, nearCol);
  const bubble = shellDisc(app, HELIO, { opacity: 0.09 });
  bubble.position.set(SUN_POS[0], SUN_POS[1], SUN_POS[2]); bubble.scale.setScalar(HELIOSPHERE.heliopause * au * 2); bubble.renderOrder = -3;
  const nearMarks = glowPoints(app,
    [...crafts[0].pos, ...crafts[1].pos, ...sednaPos],
    [10, 10, 9],
    [...amberRgb, 1, ...amberRgb, 1, ...sednaRgb, 1]);

  // ── 오르트 구름: 표본 점. 안쪽(힐스 구름)은 황도면 쪽으로 납작하고 바깥은 구에 가깝다는 모형을 따른다.
  const iceRgb = hexToRgb(ICE);
  let oort;
  {
    const rand = rng('stars:oort'), pos = [], size = [], col = [], d = [0, 0, 0];
    for (let i = 0; i < 11000; i++) {
      const r = OORT.inner * (OORT.outer / OORT.inner) ** (rand() ** 0.85), flat = lerp(0.22, 1, smoothstep(OORT.inner, OORT.innerEdgeOuter, r));
      rand.sphere(d); d[1] *= flat; const n = Math.hypot(d[0], d[1], d[2]) || 1, k = (r * au) / n;
      pos.push(SUN_POS[0] + d[0] * k, SUN_POS[1] + d[1] * k, SUN_POS[2] + d[2] * k);
      size.push(rand.range(2.6, 5)); col.push(iceRgb[0], iceRgb[1], iceRgb[2], rand.range(0.3, 0.9));
    }
    oort = glowPoints(app, pos, size, col, { soft: true });
  }
  const oortShell = shellDisc(app, ICE, { opacity: 0.07 });
  oortShell.position.set(SUN_POS[0], SUN_POS[1], SUN_POS[2]); oortShell.scale.setScalar(OORT.outer * au * 2); oortShell.renderOrder = -3;

  // ── 눈금 고리: 광년(1·10·100·1 000)과 파섹(1·10·100·1 000). 황도면 위, 태양 중심.
  const scaleRgb = hexToRgb(SCALE), ringPos = [], ringCol = [];
  const rings = [];
  for (const n of [1, 10, 100, 1000]) { rings.push({ n, unit: 'ly', m: n * LIGHT_YEAR, v: 0.85, lon: 52 }); rings.push({ n, unit: 'pc', m: n * PARSEC, v: 0.5, lon: 24 }); }
  for (const ring of rings) {
    const r = ring.m / U;
    for (let k = 0; k < 240; k++) {
      const a = (k / 240) * TAU, b = ((k + 1) / 240) * TAU;
      a3[0] = Math.cos(a) * r; a3[1] = 0; a3[2] = Math.sin(a) * r; b3[0] = Math.cos(b) * r; b3[1] = 0; b3[2] = Math.sin(b) * r;
      pushSeg(ringPos, ringCol, a3, b3, scaleRgb, ring.v);
    }
    for (let k = 0; k < 36; k++) {                                   // 10° 마다 짧은 눈금: 여정의 고리(지구 중심 점선)와 구별된다
      const a = (k / 36) * TAU, c = Math.cos(a), s = Math.sin(a), t = ring.unit === 'ly' ? 0.035 : 0.02;
      a3[0] = c * r; a3[1] = 0; a3[2] = s * r; b3[0] = c * r * (1 - t); b3[1] = 0; b3[2] = s * r * (1 - t);
      pushSeg(ringPos, ringCol, a3, b3, scaleRgb, ring.v);
    }
  }
  const ringLines = lines(ringPos, ringCol);

  // ── 목록의 별: 거리로 네 묶음(9광년 안 · 나머지 가까운 계 · 200광년 안 · 그 밖). 묶음마다 빛점 한 번 + 수선 한 번.
  //    묶음은 보이지 않는 배율에서 통째로 그리지 않기 위한 것이고, 켜지는 때는 별마다 다르다(markAt · stalkAt, update 가 알파를 바꾼다).
  const stars = STARS.map((s, i) => {
    const look = starLook(s.type), m = s.ly * LIGHT_YEAR, logM = Math.log10(m), pos = equatorialToLocal(s.ra, s.dec, [0, 0, 0], s.ly * LY);
    // 수선: 황도면 위쪽 별은 카메라에 가까워 화면 밖으로 더 빨리 벗어나므로 높이 올라간 별일수록 늦게 켠다
    const stalkAt = logM - 0.42 + (pos[1] > 0 ? 0.17 + 0.25 * (pos[1] / (s.ly * LY)) : 0);
    return { ...s, m, logM, pos, rgb: hexToRgb(look.color), size: look.size, markAt: logM - 0.8, stalkAt, tier: s.ly < 9 ? 0 : i < NEAREST_COUNT ? 1 : s.ly < 200 ? 2 : 3 };
  });
  const tiers = [0, 1, 2, 3].map((tier) => {
    const list = stars.filter((s) => s.tier === tier), pos = [], size = [], col = [], stalkPos = [], stalkCol = [];
    for (const s of list) {
      pos.push(s.pos[0], s.pos[1], s.pos[2]); size.push(s.size); col.push(s.rgb[0], s.rgb[1], s.rgb[2], 1);
      pos.push(s.pos[0], 0, s.pos[2]); size.push(4.5); col.push(s.rgb[0], s.rgb[1], s.rgb[2], 0.45);          // 수선의 발
      a3[0] = b3[0] = s.pos[0]; a3[2] = b3[2] = s.pos[2]; a3[1] = s.pos[1]; b3[1] = 0;
      pushSeg(stalkPos, stalkCol, a3, b3, s.rgb, 0.36, 0.07);
    }
    const marks = glowPoints(app, pos, size, col), stalks = lines(stalkPos, stalkCol);
    return { marks, stalks, alpha: marks.geometry.attributes.aColor, stalkColor: stalks.geometry.attributes.color, stalkBase: Float32Array.from(stalkCol), at: Float32Array.from(list.flatMap((s) => [s.markAt, s.stalkAt])), from: Math.min(...list.map((s) => s.markAt)) };
  });

  // ── 이름 없는 배경 별의 표본 (20 ~ 6 000광년). 가까이는 사방으로 고르고, 500광년 밖은 은하 원반(두께 약 ±500광년)을 따른다.
  let field;
  {
    const rand = rng('stars:field'), pos = [], size = [], col = [], logR = [], phase = [], d = [0, 0, 0], n = GALAXY.northDir;
    const tints = [[0.5, hexToRgb('#ffb48a')], [0.72, hexToRgb('#ffd3a3')], [0.88, hexToRgb('#fff0d8')], [0.95, hexToRgb('#f3f3ff')], [1, hexToRgb('#c3d2ff')]];
    for (let i = 0; i < 7000; i++) {
      const ly = 20 * 300 ** rand(), r = ly * LY;
      rand.sphere(d);
      const up = d[0] * n[0] + d[1] * n[1] + d[2] * n[2], squash = Math.min(1, 500 / ly) - 1; // 원반 법선 쪽 성분을 줄인다
      d[0] += n[0] * up * squash; d[1] += n[1] * up * squash; d[2] += n[2] * up * squash;
      const len = Math.hypot(d[0], d[1], d[2]) || 1;
      pos.push((d[0] / len) * r, (d[1] / len) * r, (d[2] / len) * r);
      const pick = rand(), tint = tints.find((t) => pick <= t[0])[1], bright = pick > 0.88, v = rand.range(0.35, 0.8) * (bright ? 1.25 : 1);
      col.push(tint[0] * v, tint[1] * v, tint[2] * v); size.push(bright ? rand.range(4, 6.5) : rand.range(2.4, 4.4));
      logR.push(Math.log10(ly * LIGHT_YEAR)); phase.push(rand());
    }
    field = fieldPoints(app, pos, size, col, logR, phase, { opacity: 0.8 });
  }

  const sunGlow = glowDisc(app, SUN_MARK.core, SUN_MARK.halo, { core: 0.15 });
  sunGlow.position.set(SUN_POS[0], SUN_POS[1], SUN_POS[2]); sunGlow.renderOrder = 2;
  for (const t of tiers) { t.marks.renderOrder = 3; }
  object.add(oortShell, bubble, field, oort, ringLines, nearLines, ...tiers.map((t) => t.stalks), ...tiers.map((t) => t.marks), nearMarks, sunGlow);

  // ── 이름표. show = 보이는 배율 구간. 글자는 언어·단위가 바뀔 때만 다시 만든다.
  const label = (id, pos, priority, show, anchor, fill) => ({ id: `stars:${id}`, pos, text: '', sub: '', kind: 'place', priority, anchor, opacity: 0, fact: null, names: id, show, fill, hidden: false });
  const auText = (n) => app.fmt.decimal(n, n < 10 ? 2 : 1);
  const stageNear = (m) => (app.journey?.stages ?? []).some((s) => Math.abs(s.m / m - 1) < 0.03); // 여정의 이정표 고리가 같은 거리에 있으면 이름표를 겹쳐 달지 않는다
  const bigUnit = (m) => { const mi = app.fmt.distanceUnit === 'mi'; return app.fmt.unit(m / (mi ? 1609.344 : 1000), mi ? 'mile' : 'kilometer', { compact: true, long: true }); };
  const labels = [
    label('sun', SUN_POS, 94, [TAKEOVER, TAKEOVER, 19.0, 19.6], 'top', (l) => {
      l.text = app.t('stars.sun'); l.sub = app.t('stars.sub.sun');
      l.fact = { key: 'stars.fact.sun', vars: { distance: app.fmt.distance(ELEMENTS.neptune[0] * AU, { long: true }) }, source: SRC_ELEMENTS };
    }),
    label('heliopause', fromSun(HELIOPAUSE_LABEL_LON, 0, HELIOSPHERE.heliopause), 60, [TAKEOVER, TAKEOVER, 14.1, 14.35], 'top', (l) => {
      const { t, fmt } = app;
      l.text = t('solar.heliopause'); l.sub = t('solar.sub.boundary', { au: auText(HELIOSPHERE.heliopause) });
      l.fact = { key: 'solar.fact.heliopause', vars: { date1: fmt.date(HELIOSPHERE.crossed1), au1: auText(HELIOSPHERE.heliopause), date2: fmt.date(HELIOSPHERE.crossed2), au2: auText(HELIOSPHERE.heliopauseVoyager2) }, source: SRC_VOYAGER };
    }),
    ...crafts.map(({ c, pos }, i) => label(`voyager${i + 1}`, pos, i ? 58 : 84, [TAKEOVER, TAKEOVER, i ? 14.15 : 14.3, i ? 14.4 : 14.6], i ? 'left' : 'right', (l) => {
      const { t, fmt } = app, auNow = auText(c.fromEarth / AU);
      l.text = t(`solar.voyager${i + 1}`); l.sub = t('solar.sub.craft', { au: auNow, date: fmt.date(SPACECRAFT_DATE) });
      l.fact = { key: `solar.fact.voyager${i + 1}`, vars: { date: fmt.date(SPACECRAFT_DATE), au: auNow, distance: fmt.distance(c.fromEarth, { long: true, digits: 4 }), hours: fmt.decimal(c.lightHours, 1), lightDay: c.lightDay ? fmt.date(c.lightDay) : '' }, source: SRC_VOYAGER };
    })),
    label('sedna', sednaFar, 66, [13.75, 14.0, 14.75, 15.05], 'left', (l) => {
      const { t, fmt } = app, vars = { near: fmt.decimal(sedna.q, 0), far: fmt.full(Math.round(sedna.Q / 10) * 10), years: fmt.full(SEDNA.periodYears) };
      l.text = t('stars.sedna'); l.sub = t('stars.sub.sedna', vars); l.fact = { key: 'stars.fact.sedna', vars, source: SRC_SEDNA };
    }),
    label('oort', fromSun(300, 18, 42000), 82, [14.4, 14.7, 16.25, 16.6], 'top', (l) => { // 자리는 update 가 구름 안에서 화면에 보이는 곳으로 옮긴다
      const { t, fmt } = app, vars = { inner: fmt.full(OORT.inner), outer: fmt.full(OORT.outer), distance: fmt.distance(OORT.outer * AU, { long: true }) };
      l.text = t('stars.oort'); l.sub = t('stars.sub.oort', vars); l.fact = { key: 'stars.fact.oort', vars, source: SRC_OORT };
    }),
    ...rings.map((ring) => {
      const r = ring.m / U, lr = Math.log10(ring.m), pos = eclipticToLocal(ring.lon, 0, [0, 0, 0], r);
      return label(`${ring.unit}${ring.n}`, pos, ring.unit === 'ly' ? 46 : 42, [lr - 0.1, lr + 0.02, lr + 0.5, lr + 0.66], 'bottom', (l) => {
        const { t, fmt } = app;
        l.hidden = ring.unit === 'ly' && stageNear(ring.m);
        if (ring.unit === 'ly') { l.text = fmt.distance(ring.m, { long: true }); l.sub = ''; l.fact = { key: 'stars.fact.lightYear', vars: { distance: bigUnit(LIGHT_YEAR), au: fmt.full(Math.round(LIGHT_YEAR / AU / 10) * 10) }, source: 'IAU' }; }
        else { l.text = t('stars.scale.pc', { count: ring.n, n: fmt.full(ring.n) }); l.sub = fmt.distance(ring.m); l.fact = { key: 'stars.fact.parsec', vars: { distance: fmt.distance(PARSEC, { long: true }) }, source: 'IAU' }; }
      });
    }),
    ...stars.filter((s) => s.priority > 0).map((s) => {
      const far = s.logM + 0.2 + ((s.priority - 50) / 50) * 0.65; // 이름난 별일수록 멀리서도 이름표가 남는다
      const show = s.id === 'proxima' ? [s.logM - 0.5, s.logM - 0.3, s.logM + 0.12, s.logM + 0.3] : [s.logM - 0.3, s.logM - 0.1, far, far + 0.25];
      return label(s.id, s.pos, s.priority, show, 'right', (l) => {
        const { t, fmt } = app, digits = s.uncertain ? 2 : 3, distance = fmt.distance(s.m, { digits }); // 불확실한 거리는 두 자리까지만
        l.text = t(`stars.${s.id}`); l.sub = s.uncertain ? t('stars.sub.about', { distance }) : distance;
        const own = `stars.fact.${s.id}`, vars = { distance: fmt.distance(s.m, { long: true, digits }), type: s.type, ...EXTRA[s.id]?.(fmt) };
        l.fact = { key: t.has(own) ? own : s.uncertain ? 'stars.fact.starAbout' : 'stars.fact.star', vars, source: GAIA_IDS.has(s.id) ? SRC_GAIA : s.tier < 2 ? SRC_NEAR : SRC_BRIGHT };
      });
    }),
  ];
  const refresh = () => { for (const l of labels) l.fill(l); };
  refresh();
  const offLang = app.bus.on('lang', refresh), offPeriod = app.bus.on('period', refresh);

  const oortLabel = labels.find((l) => l.id === 'stars:oort'), oortDir = eclipticToLocal(300, 18);
  // 밝기를 정하고, 0 이면 아예 그리지 않는다(그릴 목록이 짧을수록 three 의 정렬이 프레임마다 잡는 메모리가 준다)
  const dim = (o, base) => { o.material.userData.fadeBase = base; o.visible = base > 0.002; };
  const setTier = (i, log, out) => { const t = tiers[i], v = smoothstep(t.from - 0.05, t.from + 0.1, log) * out; dim(t.marks, v); dim(t.stalks, v * 0.85); };
  let lastLog = NaN;
  return {
    id: 'stars', unitLog: 16, range: [13.2, 13.5, 19.0, 19.6], object, // 태양계 레이어(13.3~13.6 에 꺼진다)와 HANDOVER 에서 같은 밝기로 엇갈린다
    animated: () => !app.reducedMotion,
    update(frame) {
      const log = frame.view.log, scale = object.scale.x, cam = frame.camera;
      // 배율에 따른 밝기: 안쪽 구조는 멀어지면 태양의 한 점으로 모이므로 끄고, 먼 별 묶음은 가까워질 때 켠다
      const nearOut = 1 - smoothstep(14.6, 15.4, log);
      dim(nearLines, 0.85 * nearOut); dim(nearMarks, nearOut);
      dim(bubble, 0.09 * (1 - smoothstep(14.2, 14.9, log)));
      const small = Math.min(1, Math.max(0.62, Math.min(frame.size.w, frame.size.h) / 800)); // 좁은 화면에서는 표지를 줄인다
      const oortOut = 1 - smoothstep(16.5, 17.4, log);
      // 구름이 화면 가운데로 줄어들면 점이 겹쳐 하얗게 뭉친다: 멀어질수록, 좁은 화면일수록 어둡게
      dim(oort, smoothstep(13.8, 14.35, log) * oortOut * lerp(1, 0.4 * small, smoothstep(15.5, 16.3, log)));
      dim(oortShell, 0.07 * smoothstep(14.8, 15.6, log) * oortOut);
      dim(ringLines, 0.6 * smoothstep(14.6, 15.4, log));
      const out0 = 1 - smoothstep(17.9, 18.7, log);
      setTier(0, log, out0); setTier(1, log, out0); setTier(2, log, lerp(1, 0.35, smoothstep(18.9, 19.5, log))); setTier(3, log, 1);
      dim(field, 0.8 * smoothstep(16.3, 17.1, log));
      const fu = field.material.uniforms;
      fu.uLog.value = log; fu.uDpr.value = frame.dpr; fu.uTime.value = app.reducedMotion ? 0 : frame.time;
      oort.material.uniforms.uDpr.value = frame.dpr; nearMarks.material.uniforms.uDpr.value = frame.dpr; nearMarks.material.uniforms.uGrow.value = small;
      for (let i = 0; i < tiers.length; i++) { const u = tiers[i].marks.material.uniforms; u.uDpr.value = frame.dpr; u.uGrow.value = small; }
      if (log !== lastLog) {
        lastLog = log;
        for (let i = 0; i < labels.length; i++) labels[i].opacity = labels[i].hidden ? 0 : rangeFade(labels[i].show, log);
        for (let i = 0; i < tiers.length; i++) {                       // 별마다: 빛점 → 수선과 그 발
          const t = tiers[i];
          if (!t.marks.visible) continue;
          fadeStars(log, t.at, t.alpha.array, t.stalkColor.array, t.stalkBase);
          t.alpha.needsUpdate = true; t.stalkColor.needsUpdate = true;
        }
        const r = Math.min(Math.max(0.62 * 10 ** (log - 16), OORT.inner * 1.6 * au), OORT.outer * 0.45 * au); // 화면 반지름의 0.62배, 구름 안쪽으로 제한
        oortLabel.pos[0] = SUN_POS[0] + oortDir[0] * r; oortLabel.pos[1] = SUN_POS[1] + oortDir[1] * r; oortLabel.pos[2] = SUN_POS[2] + oortDir[2] * r;
      }
      bubble.quaternion.copy(cam.quaternion); oortShell.quaternion.copy(cam.quaternion);
      // 태양: 화면에서 일정한 크기의 빛무리(멀어질수록 조금 작게). 느리게 숨 쉰다.
      const breathe = app.reducedMotion ? 1 : 1 + Math.sin(frame.time * 0.9) * 0.035;
      const px = lerp(84, 46, smoothstep(13.6, 15.5, log)) * breathe * small;
      sunGlow.scale.setScalar((px * worldPerPixel(cam, SUN_POS[0] * scale, SUN_POS[1] * scale, SUN_POS[2] * scale, frame.size.h)) / scale);
      sunGlow.quaternion.copy(cam.quaternion);
    },
    labels: () => labels,
    dispose() {
      offLang(); offPeriod();
      object.traverse((o) => { o.geometry?.dispose(); o.material?.dispose?.(); });
    },
  };
}
