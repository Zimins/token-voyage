// 비밀 손님의 단위 테스트: 부르는 몸짓(적어 둔 움직임을 엔진과 같은 식으로 먹인다), 나온 손님의 시간표, 그림, 서 있는 자리와 글.
import test, { before } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { LANG_CODES, generateI18n } from './i18n-gen.mjs';
import { damp } from '../src/util/ease.js';
import { AGAIN, ENTER, HOLD_MAX, LEAVE, NOBODY, PLACES, STAY, WAVE, catchVisit, createDetector, createPatience, newVisit, placeOf, startVisit, stepVisit } from '../src/missions/visitors.calc.js';
import { VISITORS } from '../src/missions/rules.js';
import { VISITOR_IDS, drawVisitor } from '../src/missions/visitors.art.js';

const root = join(dirname(fileURLToPath(import.meta.url)), '..'), FRAME = 1000 / 60;
const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
const HOME = { lamp: -0.3, hedge: 1.1, roof: 3.6, farside: 8.7, belt: 11.6, proxima: 16.6, between: 22.6 }; // MISSIONS.md 의 표

// 엔진을 흉내 낸다: 휠은 목표를 옮기고 배율이 그 뒤를 따라간다(damp 14). 핀치 · 레일 · 스토리는 곧바로 간다.
function rider(log, { still = false } = {}) {
  const detector = createDetector(), seen = [];
  let ms = 1000, view = log, target = null;
  const feed = () => { const who = detector.feed(view, ms); if (who) seen.push(who); };
  const frame = (dt = FRAME) => {
    ms += dt;
    if (target !== null) { const next = still ? target : damp(view, target, 14, dt / 1000); if (Math.abs(next - target) < 0.0015) { view = target; target = null; } else view = next; }
    feed();
  };
  feed();
  const api = {
    seen, detector, get log() { return view; }, get ms() { return ms; },
    wait(time) { for (let t = 0; t < time; t += FRAME) frame(); return api; },
    wheel(notches, { px = 120, gap = 110 } = {}) { for (let i = 0; i < Math.abs(notches); i++) { target = clamp((target ?? view) + Math.sign(notches) * px * 0.0018, -0.5, 26.7); api.wait(gap); } return api; },
    move(to, time) { const from = view, steps = Math.max(1, Math.round(time / FRAME)); target = null; for (let i = 1; i <= steps; i++) { view = clamp(from + (to - from) * i / steps, -0.5, 26.7); frame(); } return api; },
    jump(to) { target = null; view = clamp(to, -0.5, 26.7); frame(); return api; },
  };
  return api;
}

test('자리: 일곱 손님이 규칙 · 그림과 같은 차례로 있고, 서로 겹치지 않는다', () => {
  assert.deepEqual(PLACES.map((p) => p.id), VISITORS); assert.deepEqual([...VISITOR_IDS], VISITORS);
  PLACES.forEach((p, i) => { assert.ok(HOME[p.id] >= p.from && HOME[p.id] <= p.to, p.id); if (i) assert.ok(p.from > PLACES[i - 1].to + 0.4, p.id); });
  assert.equal(placeOf('belt').id, 'belt'); assert.equal(placeOf('nobody'), null);
});

for (const id of VISITORS) {
  const at = HOME[id], from = Math.max(-0.45, at - 0.25);
  test(`${id}: 휠 두 칸씩 오르내리면 나온다 (느리게도 빠르게도, 움직임 줄이기에서도)`, () => {
    for (const still of [false, true]) for (const rest of [0, 250, 900]) {
      const r = rider(from, { still });
      for (let i = 0; i < 2; i++) r.wheel(2).wait(rest).wheel(-2).wait(rest);
      assert.deepEqual(r.seen, [id], `쉬는 시간 ${rest} · 줄이기 ${still}`);
    }
  });
  test(`${id}: 글쇠 +/− · 핀치 · 레일을 끌어도 나온다`, () => {
    const keys = rider(from); for (const n of [1, -1, 1, -1]) keys.wheel(n * 1, { px: 250 / 1.8, gap: 420 });
    const pinch = rider(from); for (const k of [0.4, 0, 0.4, 0]) pinch.move(from + k, 450);
    const rail = rider(from); for (const k of [0.3, 0.02, 0.36, 0]) rail.move(from + k, 220).wait(80);
    for (const r of [keys, pinch, rail]) assert.deepEqual(r.seen, [id]);
  });
}
test('트랙패드: 자리를 가운데 두고 크게 오가도(폭 1 안팎) 나온다. 폭이 너무 크면 아무도 아니다', () => {
  const r = rider(8.2); for (const to of [9.25, 8.2, 9.2, 8.25]) r.move(to, 500);
  assert.deepEqual(r.seen, ['farside']);
  const wide = rider(7.5); for (const to of [9.9, 7.5, 9.9, 7.5]) wide.move(to, 700);
  assert.deepEqual(wide.seen, [NOBODY]);
});
test('잔떨림은 방향을 바꾼 것이 아니다', () => {
  const r = rider(3.6); for (let i = 0; i < 80; i++) r.move(3.6 + (i % 2 ? 0.045 : -0.045), 60);
  const drift = rider(3.2); for (let i = 1; i <= 60; i++) drift.move(3.2 + i * 0.015 + (i % 2 ? 0.03 : -0.03), 50); // 떨면서 한쪽으로 간다
  assert.deepEqual([r.seen, drift.seen], [[], []]);
});
test('곧은 길: 아무리 빠르거나 느려도, 어디서 쉬어도 아무도 나오지 않고 귀띔도 없다', () => {
  for (const speed of [30, 110, 400]) {
    const r = rider(-0.5); r.wheel(126, { gap: speed }).wait(1000); r.wheel(-126, { gap: speed }); // 끝에서 한 번 돌아온다
    assert.ok(r.log < 0); assert.deepEqual(r.seen, [], `${speed}ms`);
  }
  const flights = rider(0); for (const to of [4.4, 8.6, 16.6, 0]) flights.move(to, 1500).wait(3000);
  assert.deepEqual(flights.seen, []);
});
test('지나쳤다가 한 번 되돌아온 것은 세 번이 아니다', () => {
  const r = rider(6); r.wheel(14).wheel(-2).wheel(8);
  assert.deepEqual(r.seen, []);
});
test('6초를 넘겨 띄엄띄엄 돌아선 것은 세지 않는다. 쉬는 동안은 조금만 센다', () => {
  const slow = rider(3.4); for (const to of [3.8, 3.4, 3.8, 3.4, 3.8]) slow.move(to, 3400);
  assert.deepEqual(slow.seen, []);
  const pause = rider(3.4); for (const to of [3.8, 3.4, 3.8, 3.4]) { pause.move(to, 500); pause.detector.feed(pause.log, pause.ms); pause.wait(4000); }
  assert.deepEqual(pause.seen, ['roof']);
});
test('아무도 살지 않는 데서 세 번 돌아서면 NOBODY, 이웃한 자리 사이는 섞이지 않는다', () => {
  const r = rider(6); for (const to of [6.5, 6, 6.5, 6]) r.move(to, 500);
  assert.deepEqual(r.seen, [NOBODY]);
});
test('나온 뒤에는 처음부터 다시 세고, 시계가 거꾸로 가거나 이상한 값이 와도 탈이 없다', () => {
  const r = rider(1); for (const to of [1.3, 1, 1.3, 1]) r.move(to, 300);
  assert.deepEqual(r.seen, ['hedge']);
  r.move(1.3, 300); r.move(1, 300); assert.equal(r.seen.length, 1);
  r.move(1.3, 300); r.move(1, 300); assert.deepEqual(r.seen, ['hedge', 'hedge']);
  const d = createDetector();
  assert.equal(d.feed(NaN, 0), null); assert.equal(d.feed(1, NaN), null); d.feed(1, 500); assert.equal(d.feed(2, 10), null); assert.equal(d.feed(1, 20), null);
});

let director = null;
before(async () => { generateI18n(root); director = { app: await import('../src/app.js'), director: await import('../src/story/director.js') }; });
for (const name of ['tiny', 'small', 'medium', 'huge']) test(`스토리 ${name}: 끝까지 틀어도 아무도 나오지 않는다. 책상의 두 장면을 오가면 등불 손님이 나온다`, () => {
  const { createApp, parseParams } = director.app;
  const app = createApp({ payload: JSON.parse(readFileSync(join(root, 'fixtures', `${name}.json`), 'utf8')), params: parseParams('#lang=en&rm=0'), env: { languages: ['en'], timeZone: 'Asia/Seoul' } });
  const warn = console.warn; console.warn = () => {};
  const story = director.director.createDirector(app); console.warn = warn;
  const state = story.createState(), at = (time) => story.state(time, state).camera.log;
  const r = rider(at(0)); for (let t = 0; t < story.duration; t += 1 / 60) r.jump(at(t));
  assert.deepEqual(r.seen, []);
  const [intro, total] = story.timeline.slides, back = rider(at(intro.start + intro.settle));
  for (const s of [total, intro, total, intro]) back.jump(at(s.start + s.settle)).wait(400);
  assert.deepEqual(back.seen, ['lamp']);
});

test('간 손님: 처음 놓쳤으면 곧 다시 나오고, 이미 인사했거나 두 번 모른 척했으면 한동안 쉰다', () => {
  const p = createPatience();
  assert.ok(p.ready('lamp', 0));
  p.left('lamp', false, 1000); assert.ok(p.ready('lamp', 1000), '놓친 사람은 곧바로 다시 부를 수 있다');
  p.left('lamp', false, 9000); assert.equal(p.ready('lamp', 9000 + AGAIN - 1), false); assert.ok(p.ready('lamp', 9000 + AGAIN));
  p.left('roof', true, 0); assert.equal(p.ready('roof', 1), false, '인사한 손님'); assert.ok(p.ready('hedge', 1), '다른 손님은 쉬지 않는다');
  p.reset(); assert.ok(p.ready('roof', 1), '모두 잊으면 처음부터');
});
test('시간표: 나와서 7초 동안 보고 숨는다. 잡히면 손을 흔들고, 두 번 잡히지 않는다', () => {
  const v = newVisit(); assert.equal(stepVisit(v, 16), false); assert.equal(catchVisit(v), false);
  startVisit(v, 'belt'); let time = 0, full = 0;
  while (stepVisit(v, 10)) { time += 10; if (v.out === 1) full += 10; assert.ok(v.out >= 0 && v.out <= 1 && v.wave === 0); }
  assert.ok(Math.abs(time - (ENTER + STAY + LEAVE)) <= 20, String(time)); assert.ok(Math.abs(full - STAY) <= 20, String(full)); assert.equal(v.id, null);
  startVisit(v, 'roof'); stepVisit(v, 1000); assert.equal(catchVisit(v), true); assert.equal(catchVisit(v), false);
  time = 0; let waved = 0; while (stepVisit(v, 10)) { time += 10; if (v.wave > 0) waved += 10; }
  assert.ok(Math.abs(waved - WAVE) <= 20 && time > WAVE && time < 7000, `${waved} ${time}`);
});
test('시간표: 움직임 줄이기에서는 미끄러지지 않고, 초점이 와 있으면 기다리되 한없이 기다리지는 않는다', () => {
  const v = startVisit(newVisit(), 'lamp'), outs = new Set();
  while (stepVisit(v, 16, true)) outs.add(v.out);
  assert.deepEqual([...outs], [1]);
  startVisit(v, 'lamp'); stepVisit(v, 100, true); catchVisit(v); stepVisit(v, 16, true); const w = v.wave; stepVisit(v, 200, true); assert.ok(w > 0 && v.wave === w);
  startVisit(v, 'lamp'); let time = 0; while (stepVisit(v, 50, false, true)) time += 50;
  assert.ok(time > 25000 && time < HOLD_MAX + 3000, String(time));
});

// ── 그림: 가짜 캔버스로 부름을 센다
function fakeContext() {
  const calls = { save: 0, restore: 0, draws: 0, bad: 0 }, state = { globalAlpha: 1 };
  const ctx = new Proxy(state, {
    get(target, key) {
      if (key in target) return target[key];
      return (...args) => { if (key === 'save' || key === 'restore') calls[key]++; if (key === 'fill' || key === 'stroke') calls.draws++; if (args.some((a) => typeof a === 'number' && !Number.isFinite(a))) calls.bad++; return key.startsWith('create') ? { addColorStop() {} } : undefined; };
    },
    set(target, key, value) { if (typeof value === 'number' && !Number.isFinite(value)) calls.bad++; target[key] = value; return true; },
  });
  return { ctx, calls };
}
test('그림: 일곱 모두 어느 순간에도 그려지고, 상태를 되돌려 놓고, 모르는 이름은 조용히 넘어간다', () => {
  globalThis.Path2D ??= class { addPath() {} };
  for (const id of VISITOR_IDS) for (const out of [0.05, 0.3, 0.6, 1]) for (const wave of [0, 0.36, 0.95]) for (const time of [0, 2.3, 61]) {
    const { ctx, calls } = fakeContext();
    drawVisitor(ctx, id, { x: 50, y: 50, size: 100, out, wave, time, edge: id === 'lamp' ? 0.1 : null });
    assert.ok(calls.draws > 3 && calls.save === calls.restore && calls.bad === 0, `${id} ${out} ${wave} ${time} ${JSON.stringify(calls)}`);
  }
  const { ctx, calls } = fakeContext();
  for (const [id, opt] of [['clippy', { x: 0, y: 0, size: 90 }], ['lamp', { x: 0, y: 0, size: 0 }], ['lamp', { x: NaN, y: 0, size: 90 }], ['lamp', { x: 0, y: 0, size: 90, out: 0 }], ['toString', { x: 0, y: 0, size: 9 }]]) assert.doesNotThrow(() => drawVisitor(ctx, id, opt));
  assert.doesNotThrow(() => drawVisitor(null, 'lamp', { x: 0, y: 0, size: 9 })); assert.equal(calls.draws, 0);
});

test('글: 손님마다 이름과 한 줄이 있고, 보는 사람을 리포트의 주인으로 부르지 않는다 (/s 와 /signals 에도 산다)', () => {
  for (const lang of LANG_CODES) {
    const texts = JSON.parse(readFileSync(join(root, `src/i18n/${lang}/missions.json`), 'utf8'));
    for (const id of VISITOR_IDS) for (const part of ['name', 'line']) { const text = texts[`missions.visitor.${id}.${part}`]; assert.ok(text, `${lang} ${id} ${part}`); assert.ok(!/[!！¡]|\p{Extended_Pictographic}/u.test(text) && !/당신|\byour?\b/i.test(text), text); }
  }
});
