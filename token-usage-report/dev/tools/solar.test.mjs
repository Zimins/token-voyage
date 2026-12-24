// 태양계 레이어의 계산과 수치 점검: 행성 위치(JPL 근사 요소)를 춘분의 정의와 JPL Horizons 값에 맞춰 보고, 띠·탐사선·문자열이 서로 맞는지 본다.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { AU, SUN } from '../src/data/world.js';
import { LIGHT_DAY } from '../src/format.js';
import { ELEMENTS, EPOCH, J2000, craftLocal, eccentricAnomaly, eclipticAuToLocal, heliocentric, julianDay, orbitAt, pointOnOrbit, separation, toSpherical } from '../src/scene/solar.ephemeris.js';
import { ASTEROID_BELT, BODIES, HELIOSPHERE, KUIPER_BELT, SPACECRAFT_DATE, VOYAGER_1, VOYAGER_2 } from '../src/scene/solar.data.js';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const read = (path) => readFileSync(join(root, path), 'utf8');
const json = (path) => JSON.parse(read(path));

test('율리우스일: J2000 과 그림의 날(2026년 3월 춘분)', () => {
  assert.equal(julianDay(2000, 1, 1, 12), J2000);
  assert.equal(julianDay(2026, 12, 23, 0), 2461397.5);
  assert.ok(Math.abs(EPOCH.jd - 2461120.1153) < 1e-4);
  assert.equal(EPOCH.iso, '2026-03-20');
});

test('춘분에 지구의 태양 중심 황경은 180° 다 (좌표계 ②의 정의와 맞는다)', () => {
  const e = toSpherical(heliocentric('earth'));
  const ofDate = e.lon + 1.396971 * ((EPOCH.jd - J2000) / 36525); // J2000 → 그 날의 춘분점(일반 세차)
  assert.ok(Math.abs(ofDate - 180) < 0.05, `그 날 분점 기준 황경 ${ofDate}`);
  assert.ok(Math.abs(e.lon - 180) < 0.5, 'J2000 황경도 0.5° 안: 지구를 원점에 두어도 어긋남이 보이지 않는다');
  assert.ok(Math.abs(e.r - 0.9959) < 0.001);
  // 계산한 지구 자리와 원점의 차이는 0.01 AU 안
  const local = eclipticAuToLocal(heliocentric('earth'));
  assert.ok(Math.hypot(...local) < 0.01 * AU);
});

test('2026-12-23 의 지구~행성 거리가 JPL Horizons 값과 0.1% 안에서 맞는다', () => {
  const jd = julianDay(2026, 12, 23, 0);
  const horizons = { mercury: 1.435573, venus: 0.585303, mars: 0.987406, jupiter: 4.716574, saturn: 9.240501, uranus: 18.556560, neptune: 29.851560, pluto: 36.487099 };
  for (const [id, au] of Object.entries(horizons)) assert.ok(Math.abs(separation('earth', id, jd) / au - 1) < 1e-3, `${id}: ${separation('earth', id, jd)} vs ${au}`);
  assert.ok(Math.abs(toSpherical(heliocentric('earth', jd)).r / 0.983656 - 1) < 1e-3, '태양');
});

test('케플러 방정식과 궤도: 근일점·원일점, 궤도 위의 점', () => {
  for (const e of [0, 0.0167, 0.2056, 0.2488, 0.85]) for (const M of [-3, -1, 0.3, 2.9]) { const E = eccentricAnomaly(M, e); assert.ok(Math.abs(E - e * Math.sin(E) - M) < 1e-10); }
  for (const id of Object.keys(ELEMENTS)) {
    const o = orbitAt(id);
    assert.ok(Math.abs(Math.hypot(...pointOnOrbit(o, 0)) - o.q) < 1e-9 && Math.abs(Math.hypot(...pointOnOrbit(o, Math.PI)) - o.Q) < 1e-9, id);
    assert.ok(Math.abs(Math.hypot(...o.P) - 1) < 1e-12 && Math.abs(o.P[0] * o.Qv[0] + o.P[1] * o.Qv[1] + o.P[2] * o.Qv[2]) < 1e-12);
    const r = toSpherical(heliocentric(id)).r; assert.ok(r >= o.q - 1e-9 && r <= o.Q + 1e-9);
  }
});

test('NASA 의 "지구에서 가장 가까운 거리"는 근일점·원일점의 차와 1% 안에서 같다 (띠의 가장자리가 이정표 고리와 만나는 근거)', () => {
  const earth = orbitAt('earth');
  for (const b of BODIES) {
    const o = orbitAt(b.id), closest = (o.a > 1 ? o.q - earth.Q : earth.q - o.Q) * AU;
    assert.ok(Math.abs(closest / b.minEarth - 1) < 0.01, `${b.id}: ${closest} vs ${b.minEarth}`);
  }
});

test('행성 표: 이름표 구간이 레이어 범위 안에서 늘어나고, 반지름과 색이 있다', () => {
  assert.deepEqual(BODIES.map((b) => b.id), ['mercury', 'venus', 'mars', 'jupiter', 'saturn', 'uranus', 'neptune', 'pluto']);
  for (const b of BODIES) {
    assert.ok(b.show[0] < b.show[1] && b.show[1] < b.show[2] && b.show[2] < b.show[3] && b.show[0] >= 9 && b.show[3] <= 13.6, b.id);
    assert.ok(b.radius > 1e6 && b.radius < 7.2e7 && /^#[0-9a-f]{6}$/.test(b.color) && b.size >= 8);
  }
  assert.ok(ASTEROID_BELT.inner < ASTEROID_BELT.outer && ASTEROID_BELT.gaps.every((g) => g > ASTEROID_BELT.inner && g < ASTEROID_BELT.outer));
  assert.ok(orbitAt('mars').Q < ASTEROID_BELT.inner && ASTEROID_BELT.outer < orbitAt('jupiter').q, '소행성대는 화성과 목성 사이');
  assert.ok(Math.abs(KUIPER_BELT.inner - orbitAt('neptune').a) < 0.5, '카이퍼대는 해왕성 궤도에서 시작한다');
  assert.ok(HELIOSPHERE.terminationShock < HELIOSPHERE.heliopauseVoyager2 && HELIOSPHERE.heliopauseVoyager2 < HELIOSPHERE.heliopause);
});

test('보이저: 원점(지구)에서의 거리가 Horizons 값 그대로이고, 태양 거리도 1% 안이다', () => {
  for (const [craft, sign] of [[VOYAGER_1, 1], [VOYAGER_2, -1]]) {
    const p = craftLocal(craft);
    assert.ok(Math.abs(Math.hypot(...p) / craft.fromEarth - 1) < 1e-9);
    const fromSun = Math.hypot(p[0] - SUN.position[0], p[1] - SUN.position[1], p[2] - SUN.position[2]) / AU;
    assert.ok(Math.abs(fromSun / craft.fromSunAu - 1) < 0.01, `태양 거리 ${fromSun} vs ${craft.fromSunAu}`);
    assert.equal(Math.sign(p[1]), sign, '1호는 황도 북쪽, 2호는 남쪽');
    assert.ok(fromSun > HELIOSPHERE.heliopause, '둘 다 태양권 계면 밖');
    assert.ok(Math.abs(craft.fromEarth / 299792458 / 3600 - craft.lightHours) < 0.02);
  }
  assert.ok(VOYAGER_1.fromEarth > LIGHT_DAY && VOYAGER_1.lightDay < SPACECRAFT_DATE, '1호는 그 날 이미 1광일을 넘었다');
  assert.ok(VOYAGER_2.fromEarth < LIGHT_DAY);
});

test('문자열: 이름표와 설명 키가 en · ko 에 모두 있고, 공용 수치를 베끼지 않았다', () => {
  const en = json('src/i18n/en/solar.json'), ko = json('src/i18n/ko/solar.json');
  const ids = ['sun', 'earth', 'toSun', ...BODIES.map((b) => b.id), 'asteroidBelt', 'kuiperBelt', 'terminationShock', 'heliopause', 'voyager1', 'voyager2'];
  for (const id of ids) assert.ok(en[`solar.${id}`] && ko[`solar.${id}`], id);
  for (const key of ['sun', 'earth', 'planet', 'planetMilestone', 'planetStage', 'asteroidBelt', 'kuiperBelt', 'terminationShock', 'heliopause', 'voyager1', 'voyager2']) assert.ok(en[`solar.fact.${key}`] && ko[`solar.fact.${key}`], key);
  assert.deepEqual(Object.keys(en).sort(), Object.keys(ko).sort());
  for (const file of ['solar.js', 'solar.data.js', 'solar.ephemeris.js', 'solar.glow.js']) {
    const text = read(`src/scene/${file}`);
    assert.ok(!/1\.495978707|149\s?597\s?870|6\.957e8|6\.371e6|6371|384\s?400|9\.4607/.test(text), `${file}: world.js 의 수를 베끼지 말 것`);
    assert.ok(!/Math\.random|Date\.now|performance\.now|new Date/.test(text), file);
  }
  assert.match(read('src/scene/solar.js'), /from '\.\.\/data\/world\.js'/);
});

test('검증에서 고친 것: 이름표 넘겨주기, 보이저가 켜지는 배율, 설명 문장', async () => {
  const { HANDOVER } = await import('../src/scene/solar.data.js');
  assert.ok(HANDOVER > 13.2 && HANDOVER < 13.6, '두 레이어가 엇갈리는 구간 안');
  // 두 레이어의 range 에서 밝기가 같아지는 곳이어야 넘길 때 이름표 밝기가 튀지 않고, 그 밝기가 낮지 않아야 한다
  const sm = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
  const text = read('src/scene/solar.js'), starsText = read('src/scene/stars.js');
  const out = /range: \[9, 9\.5, ([\d.]+), ([\d.]+)\]/.exec(text), into = /range: \[([\d.]+), ([\d.]+), 19\.0, 19\.6\]/.exec(starsText);
  const a = 1 - sm(Number(out[1]), Number(out[2]), HANDOVER), b = sm(Number(into[1]), Number(into[2]), HANDOVER);
  assert.ok(Math.abs(a - b) < 0.03 && a > 0.6, `넘기는 배율의 밝기 ${a} · ${b}`);
  assert.equal(Number(out[2]), 13.6); assert.equal(Number(into[1]), 13.2);
  assert.equal((text.match(/, HANDOVER, HANDOVER\]/g) ?? []).length, 5, '태양 · 말단 충격파 · 태양권 계면 · 보이저 1 · 2');
  const rise = /CRAFT_RISE = \[([\d.]+), ([\d.]+)\]/.exec(text);
  assert.ok(Number(rise[1]) >= 12.9, '보이저는 태양권 전체가 보이는 배율에서 켠다');
  const en = json('src/i18n/en/solar.json'), ko = json('src/i18n/ko/solar.json');
  for (const key of ['planet', 'planetMilestone', 'planetStage']) {
    assert.doesNotMatch(en[`solar.fact.${key}`], /ever comes|inner edge/, key);      // NASA 의 최솟값은 기하학적 한계다. 내행성은 띠의 바깥 가장자리가 지구 쪽이다.
    assert.doesNotMatch(ko[`solar.fact.${key}`], /안쪽 가장자리/, key);
    assert.match(en[`solar.fact.${key}`], /NASA lists \{min\}/); assert.match(ko[`solar.fact.${key}`], /NASA 자료표/);
  }
  assert.match(text, /b\.id !== 'pluto' &&/, '명왕성은 띠가 없으니 띠를 말하는 문장을 쓰지 않는다');
});
