// 모듈 계약(SPEC 부록)의 단위 테스트: 버스·설정 격리, 해시, UI 창구, 휠, 좌표계, 디렉터 상태·이벤트, 카메라 한계, 화질 감시, CSS 규칙.
import test, { before } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { PerspectiveCamera, Scene, Group, Mesh, BoxGeometry, MeshBasicMaterial, PointLight, ShaderMaterial } from 'three';
import { createLayerManager } from '../src/engine/layers.js';
import { ease, rangeFade, EASES } from '../src/util/ease.js';
import { generateI18n } from './i18n-gen.mjs';
import { checkCss, checkStyles, SHARED } from './css-check.mjs';
import { createFrameMonitor } from '../src/engine/quality.js';
import { createRig, POSE_KEYS, PITCH_MIN, PITCH_MAX, YAW_LIMIT } from '../src/engine/rig.js';
import { HUMAN, EARTH, MOON, AU, SUN, GALAXY, OBLIQUITY_DEG, eclipticToLocal, equatorialToLocal, heliocentricToLocal, galacticToLocal } from '../src/data/world.js';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const load = (name) => JSON.parse(readFileSync(join(root, 'fixtures', `${name}.json`), 'utf8'));
let appModule, directorModule, labelsModule;
before(async () => {
  generateI18n(root);
  appModule = await import('../src/app.js'); directorModule = await import('../src/story/director.js'); labelsModule = await import('../src/engine/labels.js');
});
// console.error / console.warn 을 잠깐 가로챈다
function capture(fn) {
  const seen = [], error = console.error, warn = console.warn;
  console.error = (...a) => seen.push(['error', a.map(String).join(' ')]); console.warn = (...a) => seen.push(['warn', a.map(String).join(' ')]);
  try { fn(); } finally { console.error = error; console.warn = warn; }
  return seen;
}
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const close = (a, b, eps = 1e-9) => Math.abs(a - b) <= eps;

test('버스: 구독 함수 하나가 던져도 나머지가 불리고, 누구의 것인지 한 번만 알린다 (C1 · ENG-06)', () => {
  const { createBus, context } = appModule;
  const bus = createBus(), calls = [];
  bus.on('lang', () => calls.push('a'));
  context.owner = 'ui/data'; bus.on('lang', () => { throw new Error('boom'); }); context.owner = null;
  bus.on('lang', () => calls.push('c'));
  const seen = capture(() => { bus.emit('lang', {}); bus.emit('lang', {}); });
  assert.deepEqual(calls, ['a', 'c', 'a', 'c']);
  assert.equal(seen.length, 1, '같은 함수의 오류는 한 번만');
  assert.match(seen[0][1], /\[bus lang · ui\/data\].*boom/);
  // emit 도중에 구독을 떼어도 안전하다
  const order = []; let off = null;
  off = bus.on('x', () => { order.push(1); off(); }); bus.on('x', () => order.push(2));
  bus.emit('x'); bus.emit('x');
  assert.deepEqual(order, [1, 2, 2]);
});

test('설정: 구독 함수가 던져도 값은 바뀌고 다른 구독자가 불린다 (C1)', () => {
  const { createSettings, context } = appModule;
  const s = createSettings(null), seen = [];
  context.owner = 'ui/settings'; s.subscribe('distance', () => { throw new Error('bad panel'); }); context.owner = null;
  s.subscribe('distance', (v) => seen.push(v));
  const logged = capture(() => { s.set('distance', 'mi'); s.set('distance', 'km'); });
  assert.deepEqual(seen, ['mi', 'km']); assert.equal(s.get('distance'), 'km');
  assert.equal(logged.length, 1); assert.match(logged[0][1], /\[settings distance · ui\/settings\]/);
});

test('해시: 깨진 % 이스케이프에도 던지지 않는다 (ENG-17)', () => {
  const { parseParams } = appModule;
  const p = parseParams('#mode=explore&log=7&lang=%E0%A4%A&x=%&%zz=1');
  assert.equal(p.mode, 'explore'); assert.equal(p.log, 7); assert.equal(p.lang, '%E0%A4%A');
  assert.equal(parseParams('#lang=%ED%95%9C').lang, '한');
});

test('app.t 와 app.fmt 는 언어·단위를 바꿔도 같은 객체다 (C14 · C18)', () => {
  const { createApp, parseParams } = appModule;
  const app = createApp({ payload: load('small'), params: parseParams('#lang=en'), env: { languages: ['en-US'], timeZone: 'Asia/Seoul' } });
  const { t, fmt } = app; // 모듈이 init 때 잡아 두는 꼴
  app.settings.set('distance', 'km');
  assert.equal(t('shell.mode.story'), 'Story'); assert.match(fmt.distance(5000), /km$/);
  app.settings.set('lang', 'ko'); app.settings.set('distance', 'mi');
  assert.equal(app.t, t); assert.equal(app.fmt, fmt);
  assert.equal(t('shell.mode.story'), '스토리', '잡아 둔 t 가 새 언어로 답한다');
  assert.match(fmt.distance(5000), /mi$/, '잡아 둔 fmt 가 새 단위로 답한다');
  assert.equal(t.has('shell.title'), true); assert.equal(fmt.distanceUnit, 'mi');
  const warned = capture(() => { t('no.such.key'); t('no.such.key'); t('shell.scaleNow'); });
  assert.equal(warned.filter(([, m]) => /missing key: no\.such\.key/.test(m)).length, 1, '없는 키는 한 번 경고');
  assert.ok(warned.some(([, m]) => /shell\.scaleNow/.test(m)), '채우지 않은 {칸} 도 경고');
});

test('UI 창구: shell 보다 먼저 등록한 패널을 잃지 않는다 (C18)', () => {
  const { createUiPort } = appModule;
  const port = createUiPort(), got = [];
  port.registerPanel({ id: 'data' }); port.registerPanel({ id: 'rank' });
  assert.equal(port.ready, false); assert.equal(port.panelOpen(), null);
  const warned = capture(() => { assert.equal(port.openPanel('data'), false); port.toast('x'); });
  assert.equal(warned.length, 2);
  port.attach({ registerPanel: (d) => got.push(d.id), openPanel: (id) => id === 'data', closePanel() {}, panelOpen: () => 'data', toast() {}, announce() {} });
  assert.deepEqual(got, ['data', 'rank']);
  port.registerPanel({ id: 'late' });
  assert.deepEqual(got, ['data', 'rank', 'late']); assert.equal(port.openPanel('data'), true); assert.equal(port.panelOpen(), 'data'); assert.equal(port.ready, true);
});

test('휠: 한 번 밀면 한 장 — 트랙패드 관성으로 두 장 넘어가지 않는다 (ENG-08)', () => {
  const { createWheelGate } = directorModule;
  // 트랙패드 한 번 밀기: 16ms 간격으로 1.6초 동안 줄어드는 delta (관성)
  const flick = (t0, peak = 120) => Array.from({ length: 100 }, (_, i) => [t0 + i * 16, peak * Math.exp(-i / 22) + 1]);
  const run = (gate, events) => events.reduce((n, [t, d]) => n + Math.abs(gate(t, d)), 0);
  assert.equal(run(createWheelGate(), flick(0)), 1, '관성까지 포함해 한 장');
  // 고치기 전의 규칙(넘긴 뒤 650ms 동안만 막기)은 같은 입력에 두 장을 넘겼다
  const oldRule = () => { let last = -Infinity; return (t, d) => (Math.abs(d) < 12 || t - last < 650 ? 0 : ((last = t), Math.sign(d))); };
  assert.equal(run(oldRule(), flick(0)), 2, '기준선: 옛 규칙은 두 장');
  const gate = createWheelGate();
  assert.equal(run(gate, [...flick(0), ...flick(2500)]), 2, '쉬었다 다시 밀면 한 장 더');
  // 마우스 휠: 딸깍 한 번에 한 장 (400ms 간격), 방향도 따른다
  const mouse = createWheelGate();
  assert.deepEqual([[0, 100], [400, 100], [800, -100]].map(([t, d]) => mouse(t, d)), [1, 1, -1]);
  // 관성이 잦아든 뒤(0.6초) 같은 손짓 안에서 힘껏 다시 밀면 넘어간다
  const again = createWheelGate();
  const stream = [...flick(0).slice(0, 40), ...flick(640, 160).slice(0, 30)];
  assert.equal(run(again, stream), 2);
  // 아주 약한 스침은 무시한다
  assert.equal(run(createWheelGate(), [[0, 3], [16, 5], [32, 8]]), 0);
});

test('좌표계: 기준 방향이 서로 맞는다 (C10 · SPEC §5.3)', () => {
  // 태양은 -X 로 1 AU. 지구의 태양 중심 황경 180° 가 원점(지구)이다.
  assert.deepEqual(SUN.position, [-AU, 0, 0]);
  const e = heliocentricToLocal(180, 0, AU); assert.ok(Math.hypot(...e) < AU * 1e-12);
  const sunDir = eclipticToLocal(0, 0); assert.ok(close(sunDir[0], -1) && close(sunDir[1], 0) && close(sunDir[2], 0), '황경 0° = 태양 쪽');
  assert.ok(close(dot(eclipticToLocal(0, 90), [0, 1, 0]), 1), '황도 북극 = +Y');
  // 적도 좌표: 춘분점(RA 0h)은 황경 0° 와 같은 방향, 천구 북극은 황도 북극에서 23.44° 기운다
  assert.ok(close(dot(equatorialToLocal(0, 0), sunDir), 1));
  assert.ok(close(Math.acos(dot(equatorialToLocal(0, 90), [0, 1, 0])) * 180 / Math.PI, OBLIQUITY_DEG, 1e-9));
  // 은하 좌표: 중심 방향과 북극이 직교하고 단위 벡터다. 은하 북극은 RA 12h51m, Dec +27.13° (J2000)
  assert.ok(close(Math.hypot(...GALAXY.centreDir), 1, 1e-9) && close(Math.hypot(...GALAXY.northDir), 1, 1e-9));
  assert.ok(Math.abs(dot(GALAXY.centreDir, GALAXY.northDir)) < 1e-3);
  assert.ok(dot(GALAXY.northDir, equatorialToLocal(12 + 51.4 / 60, 27.13)) > 0.9999);
  assert.ok(dot(GALAXY.centreDir, equatorialToLocal(17 + 45.6 / 60, -28.94)) > 0.9999, '은하 중심 = 궁수자리 A* 쪽');
  assert.ok(dot(galacticToLocal(0, 0), GALAXY.centreDir) > 0.999999 && dot(galacticToLocal(0, 90), GALAXY.northDir) > 0.999999);
  // 사람 눈높이 세계: 방 안에 책상, 집 안에 방, 마당 안에 집, 길은 마당 밖
  const inside = (a, b) => Math.abs(a.cx - b.cx) + a.w / 2 <= b.w / 2 + 1e-9 && Math.abs(a.cz - b.cz) + a.d / 2 <= b.d / 2 + 1e-9;
  assert.ok(inside(HUMAN.desk, HUMAN.room) && inside(HUMAN.room, HUMAN.house) && inside(HUMAN.house, HUMAN.yard));
  assert.ok(HUMAN.street.z - HUMAN.street.width / 2 >= HUMAN.yard.cz + HUMAN.yard.d / 2);
  assert.ok(Object.isFrozen(HUMAN) && Object.isFrozen(EARTH) && Object.isFrozen(GALAXY));
  assert.ok(EARTH.radius > 6.3e6 && EARTH.radius < 6.4e6 && MOON.distance > 3.8e8 && MOON.distance < 3.9e8);
});

test('디렉터: state(time, out) 은 순수하고 서로의 상태를 건드리지 않는다. 이벤트와 자세 덮어쓰기 (C11 · C9 · C20)', () => {
  const { createApp, parseParams } = appModule;
  const app = createApp({ payload: load('medium'), params: parseParams('#lang=en&rm=0'), env: { languages: ['en-US'], timeZone: 'Asia/Seoul' } });
  const d = directorModule.createDirector(app);
  const zoom = d.timeline.slides.find((s) => s.id === 'zoom');
  const mine = d.createState(), frame = d.state(zoom.start + 3, mine);
  const snapshot = JSON.stringify({ id: frame.id, local: frame.local, log: frame.camera.log, lines: frame.lines });
  // 내보내기·공유 카드처럼 다른 모듈이 프레임 도중에 다른 시각을 물어도 내 상태는 그대로다
  const other = d.state(0.5);
  assert.notEqual(other, mine); assert.equal(other.id, 'intro');
  assert.equal(JSON.stringify({ id: mine.id, local: mine.local, log: mine.camera.log, lines: mine.lines }), snapshot);
  assert.equal(d.state(zoom.start + 3, mine), mine, '같은 객체를 다시 채운다(할당 없음)');
  // 이벤트: 진행 중인 것만. 같은 시각이면 같은 값
  const stamp = zoom.events.find((e) => e.type === 'stamp');
  assert.ok(stamp, 'zoom 슬라이드에 스탬프 이벤트가 있다'); assert.equal(stamp.id, app.journey.current.id);
  assert.equal(d.state(zoom.start + stamp.at - 0.01, mine).events.length, 0);
  const during = d.state(zoom.start + stamp.at + 0.9, mine).events;
  assert.equal(during.length, 1); assert.equal(during[0].type, 'stamp'); assert.equal(during[0].id, stamp.id);
  assert.ok(close(during[0].age, 0.9, 1e-9) && close(during[0].k, 0.9 / stamp.duration, 1e-9));
  assert.equal(d.state(zoom.start + stamp.at + stamp.duration, mine).events.length, 0);
  // 자세 덮어쓰기: 들어오고 풀리는 동안 mix 가 0 → 1 → 0, 슬라이드 경계에서 튀지 않는다
  zoom.camera.poseOverride = { yaw: 1, pitch: 0.5, fadeIn: 1, fadeOut: 1 };
  const mix = (local) => d.state(zoom.start + local, mine).camera.poseOverride.mix;
  assert.equal(mix(0), 0); assert.ok(mix(0.5) > 0.4 && mix(0.5) < 0.6); assert.equal(mix(1.5), 1);
  assert.ok(mix(zoom.duration - 0.5) > 0.4 && mix(zoom.duration - 0.5) < 0.6); assert.ok(mix(zoom.duration - 0.001) < 0.001);
  assert.equal(d.state(zoom.start - 0.01, mine).camera.poseOverride, null, '덮어쓰기가 없는 슬라이드는 null');
  // 줄이 자라는 장면
  assert.equal(d.state(zoom.start + 1, mine).reachTokens, null);
  zoom.reachTokens = (progress) => progress * 1000;
  assert.ok(close(d.state(zoom.start + zoom.duration / 2, mine).reachTokens, 500, 1e-6));
  // 움직임 줄이기: 컷 (mix 1, 도착 배율)
  app.settings.set('reducedMotion', true);
  const cut = d.state(zoom.start + 0.1, mine);
  assert.equal(cut.camera.poseOverride.mix, 1); assert.equal(cut.camera.log, zoom.camera.toLog);
});

test('카메라: 회전은 한계에서 바로 멈추고(숨은 여분 없음), 레이어가 자세 키를 바꿔 끼울 수 있다 (ENG-16 · C3)', () => {
  const camera = new PerspectiveCamera();
  const rig = createRig(camera);
  rig.apply(7, 1.6, null, true);
  const base = rig.current.pitch;
  for (let i = 0; i < 50; i++) rig.orbit(0, 0.2); // 위로 한참 더 끈다
  rig.apply(7, 1.6, null, true);
  assert.ok(close(rig.current.pitch, PITCH_MAX, 1e-9));
  rig.orbit(0, -0.05); rig.apply(7, 1.6, null, true);
  assert.ok(close(rig.current.pitch, PITCH_MAX - 0.05, 1e-9), '반대로 끌면 곧바로 움직인다');
  for (let i = 0; i < 50; i++) rig.orbit(0, -0.2);
  rig.apply(7, 1.6, null, true);
  assert.ok(close(rig.current.pitch, PITCH_MIN, 1e-9));
  for (let i = 0; i < 50; i++) rig.orbit(0.2, 0);
  assert.ok(close(rig.user.yaw, YAW_LIMIT));
  // 배율이 바뀌어 기준 pitch 가 달라져도 한계 안
  for (const log of [-0.5, 3, 11, 20, 26.7]) { rig.apply(log, 1.6, null, true); assert.ok(rig.current.pitch >= PITCH_MIN - 1e-9 && rig.current.pitch <= PITCH_MAX + 1e-9); }
  rig.resetOrbit(); rig.apply(7, 1.6, null, true); assert.ok(close(rig.current.pitch, base, 1e-9));
  // 자세 키: owner 의 기본 키를 대신한다. 잘못된 키는 버리고 알린다. 비우면 기본값으로.
  const owner = POSE_KEYS.find((k) => k.log > 6 && k.log < 8.4)?.owner ?? POSE_KEYS[3].owner;
  const before = rig.keys.length, mine = POSE_KEYS.filter((k) => k.owner === owner).length;
  const logged = capture(() => rig.setPoses(owner, [{ log: 7, yaw: 0.9, pitch: 0.7, dist: 3 }, { log: 99, yaw: 0, pitch: 0 }, { log: 7.5, yaw: NaN, pitch: 0 }], [5.6, 6, 8, 8.4]));
  assert.equal(logged.length, 2);
  assert.equal(rig.keys.length, before - mine + 1);
  assert.ok(close(rig.pose(7, { target: [0, 0, 0] }).yaw, 0.9, 1e-9));
  for (let i = 1; i < rig.keys.length; i++) assert.ok(rig.keys[i].log >= rig.keys[i - 1].log, '키는 배율 순');
  rig.setPoses(owner, null); assert.equal(rig.keys.length, before);
});

test('화질 감시: 한 번의 멈칫으로는 내려가지 않고, 계속 느리면 내려간다 (ENG-03)', () => {
  const feed = (m, list) => list.map((ms) => m.push(ms)).filter(Boolean);
  const many = (n, ms) => Array.from({ length: n }, () => ms);
  assert.deepEqual(feed(createFrameMonitor(), many(600, 16.7)), [], '60fps 는 그대로');
  // 시작 직후의 셰이더 컴파일(느린 프레임 12장) + 가끔의 멈칫: 내려가지 않는다
  assert.deepEqual(feed(createFrameMonitor(), [...many(12, 45), ...many(200, 16.7), 400, ...many(100, 16.7), 60, 60, 60, ...many(100, 16.7)]), []);
  // 계속 30fps: 두 묶음(10 + 50 + 50 장) 뒤에 내려간다
  const slow = createFrameMonitor(), out = many(110, 33.3).map((ms) => slow.push(ms));
  assert.equal(out.indexOf('low'), 109);
  // 느린 묶음 하나 뒤에 빠른 묶음이 오면 다시 센다
  const mixed = createFrameMonitor();
  assert.deepEqual(feed(mixed, [...many(60, 33.3), ...many(50, 16.7), ...many(50, 33.3)]), []);
  assert.equal(mixed.strikes, 1);
  // 처음엔 빠르다가 나중에 느려지는 기기(책상 → 은하)도 내려간다
  assert.deepEqual(feed(createFrameMonitor(), [...many(300, 16.7), ...many(120, 40)]), ['low']);
  // reset(): 모으던 묶음을 버리고 다시 데운다
  const m = createFrameMonitor(); feed(m, many(40, 33.3)); m.reset();
  assert.deepEqual(feed(m, many(59, 33.3)), []);
});

test('라벨의 설명(fact): 키 문자열 또는 { key, vars, title, source } (C9)', () => {
  const { labelFact, PER_LAYER, MAX_PLACED } = labelsModule;
  const table = { 'x.fact': 'Fact about {name}.', 'x.plain': 'Plain.' };
  const t = Object.assign((k, v = {}) => table[k].replace(/\{(\w+)\}/g, (_, n) => v[n]), { has: (k) => k in table });
  assert.equal(labelFact({ text: 'A' }, t), null);
  assert.deepEqual(labelFact({ text: 'A', fact: 'x.plain' }, t), { title: 'A', body: 'Plain.', source: null });
  assert.deepEqual(labelFact({ text: 'A', fact: { key: 'x.fact', vars: { name: 'Moon' }, title: 'The Moon', source: 'NASA' } }, t), { title: 'The Moon', body: 'Fact about Moon.', source: 'NASA' });
  assert.equal(labelFact({ text: 'A', fact: 'x.nope' }, t), null, '번역이 없으면 카드도 없다');
  assert.ok(PER_LAYER * 2 <= MAX_PLACED + PER_LAYER && PER_LAYER > 0);
});

test('CSS 이름 규칙 검사기 (C2 · C3)', () => {
  assert.deepEqual(checkStyles(join(root, 'src/styles')), [], '지금의 스타일은 규칙을 지킨다');
  const ok = `.rank { color: red; }\n.rank__row:hover > .rank__cell--wide, html[data-mode="rank"] .rank .btn { margin: 0; }\n[dir="rtl"] .rank__row.is-open { top: 0; }\n@media (max-width: 600px) { .rank-chart { display: none; } }\n@keyframes rank-pulse { from { opacity: 0; } to { opacity: 1; } }\n.panel[data-panel="rank"] .rank__x::after { content: ".stats { }"; } /* .card { } */`;
  assert.deepEqual(checkCss('rank', ok), []);
  const bad = (css, pattern) => { const e = checkCss('rank', css); assert.equal(e.length >= 1, true, css); assert.match(e.join('\n'), pattern); };
  bad('.card { color: red; }', /\.card 는 이 모듈의 클래스가 아닙니다/);
  bad('.stat { color: red; }', /이 모듈의 클래스.*하나는 있어야/);          // 공통 부품을 모듈 밖에서 다시 꾸미면 안 된다
  bad('h2 { margin: 0; }', /하나는 있어야/);
  bad('.rank__a, .data__row { margin: 0; }', /\.data__row/);
  bad('#ui .rank { margin: 0; }', /#id/);
  bad('@keyframes pulse { from { opacity: 0; } }', /rank-/);
  bad('@font-face { font-family: x; }', /@font-face/);
  bad('@import url("x.css");', /@import/);
  bad('.rank { .rank__a { margin: 0; } }', /중첩/);
  bad('.rank { color: red;', /중괄호/);
  assert.match(checkCss('rank', '\n\n.ranking { }')[0], /^src\/styles\/rank\.css:3: /, '줄 번호를 알려 준다');
  assert.deepEqual(checkCss('rank', '.rank-x { }'), []);
  // 엔진 파일은 공통 부품만 정의한다
  assert.deepEqual(checkCss('panels', '.panel__body > .stats .stat--wide { } .field__label, .tv-note { }'), []);
  assert.match(checkCss('base', '.hero { }')[0], /공통 부품 목록/);
  assert.ok(SHARED.includes('panel') && SHARED.includes('btn'));
});

test('레이어 관리자: 조명 제거, fade 가 붙는 곳, 살아나기, 움직이는 레이어 표시, 자세 키 (C5 · C12 · C3 · ENG-04)', () => {
  const scene = new Scene(), rig = createRig(new PerspectiveCamera());
  const layers = createLayerManager({ scene, app: {}, rig });
  const frame = { view: { log: 1 }, opacity: 1, story: null };
  let late = null, calls = 0, moving = false;
  const logged = capture(() => layers.register(() => {
    const object = new Group();
    object.add(new Mesh(new BoxGeometry(1, 1, 1), layers.fade(new MeshBasicMaterial({ opacity: 0.8 }))), new PointLight(0xffffff, 3));
    return { id: 'probe', unitLog: 1, range: [0, 1, 2, 4], object, poses: [{ log: 1.5, yaw: 0.3, pitch: 0.4, dist: 3 }], animated: () => moving,
      update(f) { calls++; if (f.story?.id === 'boom') throw new Error('probe failed'); } };
  }));
  assert.equal(logged.length, 1); assert.match(logged[0][1], /\[layer probe\] three\.js lights are not allowed/);
  let lights = 0; scene.traverse((o) => { if (o.isLight) lights++; });
  assert.equal(lights, 0, '조명은 장면에 들어가지 않는다');
  assert.ok(rig.keys.some((k) => k.owner === 'probe' && k.log === 1.5), 'layer.poses 가 카메라 키가 된다');
  // 이벤트 구독 안에서 만든 재질: layerId 를 주거나 within 으로 감싸면 그 레이어와 함께 흐려진다
  const byId = layers.fade(new MeshBasicMaterial(), 0.9, 'probe');
  const wrapped = layers.within('probe', () => layers.fade(new ShaderMaterial({ uniforms: { uOpacity: { value: 1 } } }), 0.5));
  const warned = capture(() => { late = layers.fade(new MeshBasicMaterial(), 0.9); layers.fade(new MeshBasicMaterial(), 0.9); });
  assert.equal(warned.length, 1, '레이어 없이 부르면 한 번 경고'); assert.match(warned[0][1], /layers\.within/);
  frame.view.log = 3; layers.update(frame); // range 의 c..d 한가운데: 투명도 0.5
  assert.ok(close(layers.opacityOf('probe'), 0.5, 1e-9));
  assert.ok(close(byId.opacity, 0.45, 1e-9) && close(wrapped.uniforms.uOpacity.value, 0.25, 1e-9));
  assert.equal(late.opacity, 0.9, '붙을 곳이 없는 재질은 흐려지지 않는다(그래서 경고한다)');
  assert.equal(layers.records[0].materials.length, 3); layers.unfade(byId); assert.equal(layers.records[0].materials.length, 2);
  assert.equal(layers.animated, false); moving = true; layers.update(frame); assert.equal(layers.animated, true);
  // 한 번 던진 레이어는 꺼지고, revive() 뒤에 다시 그려진다
  frame.story = { id: 'boom' };
  const broke = capture(() => { layers.update(frame); layers.update(frame); });
  assert.equal(broke.length, 1); assert.equal(layers.opacityOf('probe'), 0); assert.equal(layers.animated, false);
  frame.story = null; layers.revive(); const n = calls; layers.update(frame);
  assert.equal(calls, n + 1); assert.ok(layers.opacityOf('probe') > 0);
  // 보이지 않는 구간에서는 update 를 부르지 않는다. dispose 는 지오메트리·재질까지 해제한다
  frame.view.log = 9; layers.update(frame); assert.equal(calls, n + 1);
  let disposed = 0; layers.records[0].layer.object.children[0].geometry.addEventListener('dispose', () => disposed++);
  layers.dispose(); assert.equal(disposed, 1); assert.equal(scene.children.length, 0); assert.equal(layers.records.length, 0);
});

test('이징: 모르는 이름은 한 번 경고하고 inOutCubic 으로, rangeFade 는 배열을 만들지 않고 읽는다 (C20 · ENG-18)', () => {
  const warned = capture(() => { assert.equal(ease('inOutQubic'), EASES.inOutCubic); ease('inOutQubic'); assert.equal(ease('outExpo'), EASES.outExpo); });
  assert.equal(warned.length, 1); assert.match(warned[0][1], /inOutQubic/);
  assert.equal(rangeFade([2, 3, 5, 6], 2.5), 0.5); assert.equal(rangeFade([2, 3, 5, 6], 4), 1); assert.equal(rangeFade([2, 3, 5, 6], 7), 0); assert.equal(rangeFade(null, 7), 1);
  assert.equal(rangeFade([-0.5, -0.5, 0.6, 1], -0.5), 1, '시작이 a = b 인 구간은 처음부터 보인다');
});
