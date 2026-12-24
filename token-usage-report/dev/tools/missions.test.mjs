// 비밀 임무(MISSIONS.md): 규칙(rules.js) · 듣는 곳(missions.js, 가짜 화면) · 우표 그림 · 승무원 명단(data/crew.json)과 별자리의 자리 · 글(열네 언어).
// 손님이 언제 나오는지는 visitors 의 시험이, 진짜 브라우저에서의 흐름은 missions.e2e.mjs 가 본다.
import test, { before } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { LANG_CODES, generateI18n } from './i18n-gen.mjs';
import { createMissions, readState } from '../src/missions/store.js';
import { VISITOR_IDS } from '../src/missions/visitors.art.js';
import { drawMark } from '../src/missions/marks.art.js';
import { DESK_LOG, DOT_LABELS, DOT_LOG, EDGE_LOG, LAST, MISSIONS, TRIP_MS, VISITORS, createTrip, crewErrors, crewName, due, evaluate, findCrew, isGithubName, missionOf, started } from '../src/missions/rules.js';
import { crewSky } from '../src/scene/galaxy.crew.js';
import { VIEW_MAX, VIEW_MIN } from '../src/journey.js';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const json = (path) => JSON.parse(readFileSync(join(root, path), 'utf8'));
const CREW = json('src/data/crew.json'), LIST = [{ github: 'Ada-L', for: 'x' }, { github: 'bo', for: 'y' }];
const bus = () => { const all = new Map(); return { on(type, fn) { (all.get(type) ?? all.set(type, []).get(type)).push(fn); return () => {}; }, emit(type, value) { for (const fn of all.get(type) ?? []) fn(value); } }; };
const memory = () => { const m = new Map(); return { getItem: (k) => m.get(k) ?? null, setItem: (k, v) => m.set(k, v) }; };
const make = () => createMissions({ bus: bus() }, { storage: memory() });
const of = (list, id) => list.find((m) => m.id === id);
before(() => { generateI18n(root); });

// ── 규칙
test('아무것도 하지 않은 상태: 모두 0단계이고 시작하지 않았다', () => {
  const state = readState(null), list = evaluate(state, { crew: LIST });
  assert.deepEqual(list.map((m) => m.id), [...MISSIONS.map((m) => m.id), LAST]);
  assert.ok(list.every((m) => m.tier === 0 && !m.full && !m.keys.length));
  assert.equal(started(state), false);
  assert.deepEqual(due(list, state), []);
});
test('일곱 손님: 1 · 3 · 7명, 모르는 손님은 세지 않는다', () => {
  assert.deepEqual([...VISITORS].sort(), [...VISITOR_IDS].sort());
  const tiers = [0, 1, 1, 2, 2, 2, 2, 3];
  for (let n = 0; n <= 7; n++) assert.equal(of(evaluate(readState(JSON.stringify({ seen: ['nobody', ...VISITORS.slice(0, n)] }))), 'guests').tier, tiers[n], `${n}명`);
});
test('신호 보내기: 1 · 3 · 10번', () => {
  for (const [n, tier] of [[0, 0], [1, 1], [2, 1], [3, 2], [9, 2], [10, 3], [400, 3]]) assert.equal(of(evaluate(readState(JSON.stringify({ counts: { signal: n } }))), 'signal').tier, tier, `${n}번`);
});
test('열네 개의 인사: 다섯 가지부터', () => {
  const at = (langs) => of(evaluate(readState(JSON.stringify({ notes: { langs } }))), 'polyglot').tier;
  assert.equal(at(['ko', 'en', 'ja', 'fr']), 0); assert.equal(at(['ko', 'en', 'ja', 'fr', 'fr']), 0); assert.equal(at(['ko', 'en', 'ja', 'fr', 'de']), 1);
});
test('한 번 마친 단계는 근거가 사라져도 남는다 (승무원 이름을 지웠을 때)', () => {
  const m = make();
  m.remember('crew', '@ADA-l');
  assert.deepEqual(due(evaluate(m.state, { crew: LIST }), m.state), ['crew']);
  m.finish('crew'); m.remember('crew', '');
  assert.equal(of(evaluate(m.state, { crew: LIST }), 'crew').tier, 1);
});
test('여행자: 나머지를 끝 단계까지 모두 마쳐야 한다. 이 화면에서 할 수 없는 임무는 빠진다', () => {
  const m = make();
  for (const id of VISITORS) m.caught(id);
  for (let i = 0; i < 9; i++) m.bump('signal');
  m.remember('langs', ['ko', 'en', 'ja', 'fr', 'de']); m.finish('dot'); m.finish('trip');
  assert.equal(of(evaluate(m.state, { crew: LIST }), LAST).tier, 0);
  assert.equal(of(evaluate(m.state, { crew: LIST, only: ['guests', 'dot', 'trip', 'polyglot', 'crew', LAST] }), LAST).tier, 1);
  m.bump('signal');
  assert.equal(of(evaluate(m.state, { crew: LIST }), LAST).tier, 1, '승무원은 덤이다: 없어도 여행자가 된다');
  m.remember('crew', 'bo');
  const list = evaluate(m.state, { crew: LIST });
  assert.equal(of(list, LAST).tier, 1);
  assert.deepEqual(due(list, m.state), ['guests:1', 'guests:3', 'guests:7', 'signal:1', 'signal:3', 'signal:10', 'polyglot', 'crew', LAST]);
  assert.deepEqual([...new Set(due(list, m.state).map(missionOf))], ['guests', 'signal', 'polyglot', 'crew', LAST]);
  assert.equal(evaluate(m.state, { crew: LIST, only: ['guests', 'dot'] }).some((x) => x.id === LAST), false);
});
test('창백한 푸른 점: 60억 km 밖에서부터', () => { assert.ok(Math.abs(10 ** DOT_LOG / 6e12 - 1) < 1e-9); });

// ── 저장소
test('저장 공간이 차도 이번 화면에서 찾은 것은 남고, 자리가 나면 함께 적힌다', () => {
  const disk = memory(), write = disk.setItem; let full = false;
  disk.setItem = (k, v) => { if (full) throw new Error('QuotaExceededError'); write(k, v); };
  const m = createMissions({ bus: bus() }, { storage: disk });
  m.caught('lamp'); full = true; m.caught('hedge'); m.finish('guests:1'); m.sync();
  assert.deepEqual([m.state.seen, m.state.done], [['lamp', 'hedge'], ['guests:1']]);
  full = false; m.caught('roof');
  assert.deepEqual(createMissions({ bus: bus() }, { storage: disk }).state.seen, ['lamp', 'hedge', 'roof']);
});
test('두 탭: 다른 탭이 고친 것을 읽어 오고(sync), 고치지 않은 쪽은 새로 알리지 않는다', () => {
  const disk = memory(), heard = [], b = bus(), one = createMissions({ bus: bus() }, { storage: disk }), two = createMissions({ bus: b }, { storage: disk });
  b.on('missions', (e) => heard.push(e.type));
  one.caught('lamp'); one.remember('langs', ['ko', 'en']);
  assert.deepEqual(two.state.seen, []); two.sync();
  assert.deepEqual([two.state.seen, two.state.notes.langs, heard], [['lamp'], ['ko', 'en'], ['sync']]);
});

// ── 왕복 여행
const drive = (trip, steps) => steps.reduce((took, [ms, log]) => { trip.hand(ms); return trip.view(log) || took; }, 0);
test('왕복 여행: 책상 → 우주 끝 → 책상을 20초 안에', () => {
  assert.equal(TRIP_MS, 20000);
  assert.ok(VIEW_MIN < DESK_LOG && EDGE_LOG < VIEW_MAX);
  assert.equal(drive(createTrip(), [[0, 7], [500, -0.5], [1000, 3], [5000, 26.7], [9000, 12], [12000, -0.5]]), 11000);
  assert.equal(drive(createTrip(), [[0, -0.5], [0, -0.5], [1000, 3], [5000, 26.7], [21500, 0]]), 0, '20.5초');
  assert.equal(drive(createTrip(), [[0, 7], [5000, 26.7], [9000, -0.5]]), 0, '책상에서 떠나지 않았다');
  assert.equal(drive(createTrip(), [[0, 7], [500, -0.5], [1000, 3], [5000, 26.2], [9000, -0.5]]), 0, '끝에 닿지 않았다');
  assert.equal(drive(createTrip(), [[0, -0.5], [1, -0.5], [1000, 26.7], [40000, -0.5], [41000, 26.7], [45000, -0.5]]), 4000, '늦었으면 그 자리에서 다시');
});
test('왕복 여행: 데려다 주는 단추를 쓰면 처음부터다', () => {
  const trip = createTrip();
  drive(trip, [[0, 5], [100, -0.5], [1000, 26.7]]);
  trip.ride(); assert.equal(trip.view(10), 0); assert.equal(trip.view(-0.5), 0, '타고 돌아왔다');
  assert.equal(drive(trip, [[6000, 3], [9000, 26.7], [12000, -0.5]]), 6000, '그 뒤에 손으로 다녀온 것은 센다');
  const still = createTrip();
  assert.equal(still.view(-0.5) + still.view(26.7) + still.view(-0.5), 0, '손을 대기 전에는 아무것도 세지 않는다');
});

// ── 승무원 명단
test('data/crew.json: 이름은 GitHub 의 규칙을 지키고 겹치지 않으며, 무엇을 했는지가 있다', () => { assert.deepEqual(crewErrors(CREW), []); });
test('명단 검사는 잘못을 잡는다', () => {
  for (const bad of ['', '-a', 'a-', 'a--b', 'a_b', '@a', 'a b', 'é', 'a'.repeat(40)]) assert.equal(isGithubName(bad), false, bad);
  for (const good of ['a', 'Zimins', 'a-b-c', '0x1', 'a'.repeat(39)]) assert.equal(isGithubName(good), true, good);
  const say = (...list) => crewErrors(list).join('\n');
  assert.match(say({ github: 'a', for: 'x' }, { github: 'A', for: 'y' }), /twice/);
  assert.match(say({ github: '@a', for: 'x' }), /not a GitHub name/);
  assert.match(say({ github: 'a', for: ' ' }), /"for"/); assert.match(say({ github: 'a', for: 'x'.repeat(81) }), /"for"/); assert.match(say({ github: 'a', for: 'x‮y' }), /invisible/);
  assert.match(say({ github: 'a', for: 'x', url: 'https://example.com' }), /unknown field "url"/);
  assert.equal(crewErrors([]).length, 1); assert.equal(crewErrors(null).length, 1);
});
test('이름은 @ 와 대소문자, 앞뒤의 빈칸을 가리지 않고 찾는다', () => {
  assert.equal(crewName('  @Ada-L '), 'Ada-L');
  for (const text of ['ada-l', '@ADA-L', ' Ada-L ']) assert.equal(findCrew(text, LIST), LIST[0], text);
  for (const text of ['', '@', 'ada', 'ada-l-', null]) assert.equal(findCrew(text, LIST), null, String(text));
});
test('별자리: 자리는 차례만으로 정해지고, 서로 떨어져 있으며, 앞선 별과 이어진다', () => {
  const sky = crewSky(60);
  assert.deepEqual(crewSky(7), sky.slice(0, 7), '뒤에 누가 와도 앞사람의 별은 그대로다');
  sky.forEach((s, i) => {
    assert.ok(i === 0 ? s.link === -1 : s.link >= 0 && s.link < i);
    for (let j = 0; j < i; j++) assert.ok(Math.hypot(s.x - sky[j].x, s.y - sky[j].y) > 0.06, `${j} 와 ${i}`);
  });
});

// ── 듣는 곳: 화면 없이 (WebGL 없는 기기와 같은 길) 언어 · 이름 · 공유 단추만
async function listen({ web = null, frozen = false, url = 'http://x/s/1' } = {}) {
  const { init } = await import('../src/missions/missions.js');
  const app = { bus: bus(), web, frozen, engine: null, lang: { code: 'ko' }, share: { client: { available: true, url: () => url } }, fmt: { full: String }, t: (key, vars) => `${key}${vars?.name ? ` ${vars.name}` : ''}${vars?.n ? ` ${vars.n}` : ''}` };
  const toasts = [], clicks = [];
  let busy = false;
  app.ui = { toast: (text) => toasts.push(text), announce() {} };
  app.dom = { ui: { querySelector: () => (busy ? {} : null), addEventListener: (type, fn) => { assert.equal(type, 'click'); clicks.push(fn); } } };
  app.missions = createMissions(app, { storage: memory() });
  init(app);
  const inLinks = { contains: (n) => Boolean(n) };
  const press = (key, at, box = '.share__links') => { for (const fn of clicks) fn({ timeStamp: at, target: { closest: (s) => (s === '.share__links' ? (box === '.share__links' ? inLinks : null) : s.includes(`"${key}"`) ? {} : null) } }); };
  return { app, toasts, press, speak(code) { app.lang.code = code; app.bus.emit('lang'); }, wait: (on) => { busy = on; }, clicks };
}
const pause = (ms) => new Promise((done) => setTimeout(done, ms));
test('공유 서랍의 복사 · 이메일 · 공유만, 20초에 한 번만 센다', async () => {
  const { app, press } = await listen();
  press('copy', 1000); press('copy', 1100); press('mail', 15000);
  assert.equal(app.missions.count('signal'), 1);
  press('mail', 21100); assert.equal(app.missions.count('signal'), 2);
  press('send', 50000); assert.equal(app.missions.count('signal'), 3);
  press('make', 90000); press('open', 120000); press('copy', 150000, '.share__images');
  assert.equal(app.missions.count('signal'), 3, '링크 만들기 · 열어 보기 · 그림 복사는 아니다');
  const none = await listen({ url: null }); none.press('copy', 1000); assert.equal(none.app.missions.count('signal'), 0, '링크가 없다');
  assert.equal((await listen({ web: { kind: 'share' } })).clicks.length, 0, '웹 페이지에는 공유 서랍이 없다');
});
test('여럿이 함께 끝나도 토스트는 하나이고, 다른 알림이 끝나기를 기다린다', async () => {
  const { app, toasts, speak, press, wait } = await listen();
  wait(true);
  for (const code of ['en', 'ja', 'fr', 'de']) speak(code);
  press('copy', 1000);
  app.missions.remember('crew', CREW[0].github);
  assert.deepEqual(app.missions.state.done.toSorted(), ['crew', 'polyglot', 'signal:1']);
  await pause(1000); assert.deepEqual(toasts, []);
  wait(false); await pause(600);
  assert.deepEqual(toasts, ['missions.toast.many 3']);
  press('copy', 60000); press('copy', 90000); await pause(1000);
  assert.deepEqual(toasts.slice(1), ['missions.toast.tier missions.m.signal.name']);
});
test('처음 마친 임무는 어디에 적혔는지도 말한다. 웹 페이지에는 여권이 없으니 말하지 않는다', async () => {
  const here = await listen(); here.press('copy', 1000); await pause(900);
  assert.deepEqual(here.toasts, ['missions.toast.first missions.m.signal.name']);
  const there = await listen({ web: { kind: 'share' } }); for (const code of ['en', 'ja', 'fr', 'de']) there.speak(code); await pause(900);
  assert.deepEqual(there.toasts, ['missions.toast.one missions.m.polyglot.name']);
});
test('고정 화면에서는 아무것도 듣지 않지만, 여권이 그릴 목록은 있다', async () => {
  const { app, speak, clicks } = await listen({ frozen: true });
  for (const code of ['en', 'ja', 'fr', 'de', 'es']) speak(code);
  assert.equal(clicks.length, 0); assert.deepEqual(app.missions.state.done, []); assert.equal(app.missions.shimmer, false); assert.ok(app.missions.list().length > 0);
});

// ── 우표 그림
globalThis.Path2D ??= class Path2D { constructor(d = '') { this.d = String(d); } };
test('우표: 모든 임무에 자기 그림이 있고, 같은 인자면 같은 그림이며, 마치기 전에는 모두 같은 물음표다', () => {
  const draw = (id, tier, ignite = 1) => {
    const log = [], ctx = { globalAlpha: 1, save() {}, restore() {} };
    for (const name of ['translate', 'scale', 'rotate', 'beginPath', 'arc', 'stroke', 'fill']) ctx[name] = (...a) => { for (const v of a) assert.ok(typeof v !== 'number' || Number.isFinite(v), name); log.push(`${name}${a.map((v) => v?.d ?? v)}|${ctx.globalAlpha}|${ctx.strokeStyle}|${ctx.fillStyle}`); };
    drawMark(ctx, { id, tier, tiers: 1 }, { x: 50, y: 50, size: 90, ignite });
    return log.join('\n');
  };
  const ids = [...MISSIONS.map((m) => m.id), LAST];
  assert.equal(new Set(ids.map((id) => draw(id, 1))).size, ids.length);
  assert.equal(new Set(ids.map((id) => draw(id, 0))).size, 1);
  for (const id of ids) { assert.equal(draw(id, 1), draw(id, 1)); assert.notEqual(draw(id, 1), draw(id, 0)); draw(id, 1, 0); draw(id, 1, 0.3); }
});

// ── 글
test('임무마다 수수께끼 · 이름 · 설명이 있고, 수수께끼는 이름을 말해 버리지 않는다', () => {
  for (const lang of LANG_CODES) {
    const T = json(`src/i18n/${lang}/missions.json`);
    for (const { id, goals } of [...MISSIONS, { id: LAST, goals: [1] }]) {
      for (const key of [`missions.riddle.${id}`, `missions.m.${id}.name`, `missions.m.${id}.text`]) assert.ok(T[key], `${lang} ${key}`);
      if (goals.length > 1) assert.ok(T[`missions.m.${id}.target`] && T[`missions.m.${id}.have`], `${lang} ${id}: 단계의 글`);
      assert.ok(!T[`missions.riddle.${id}`].toLowerCase().includes(T[`missions.m.${id}.name`].toLowerCase()), `${lang} ${id}: 수수께끼가 답을 말한다`);
    }
    const all = JSON.stringify(Object.fromEntries(Object.entries(T).filter(([k]) => !k.startsWith('missions.visitor.'))));
    assert.ok(!/[!！¡]/.test(all), `${lang}: 느낌표`);
    assert.ok(!/\p{Extended_Pictographic}/u.test(all), `${lang}: 이모지`);
  }
  assert.ok(DOT_LABELS.includes('solar:earth'));
});
test('건넨 것은 횟수로만 말한다: 사람 수는 세지 않는다', () => {
  assert.doesNotMatch(JSON.stringify([json('src/i18n/ko/missions.json')['missions.m.signal.have'], json('src/i18n/ko/missions.json')['missions.m.signal.target']]), /명|사람/);
  assert.doesNotMatch(JSON.stringify([json('src/i18n/en/missions.json')['missions.m.signal.have'], json('src/i18n/en/missions.json')['missions.m.signal.target']]), /people|person/i);
});
test('CONTRIBUTING.md 에 승무원이 되는 법이 있다', () => {
  const text = readFileSync(join(root, '../../CONTRIBUTING.md'), 'utf8');
  assert.match(text, /## Join the crew/); assert.match(text, /src\/data\/crew\.json/);
});
