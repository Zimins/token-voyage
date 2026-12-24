// 여권: 스탬프 목록 · 도안 · 그리기(가짜 캔버스) · 배지 규칙 · 글자(영어·한국어).
import test, { before } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { generateI18n } from './i18n-gen.mjs';
import { buildModel, daysBetween } from '../src/model.js';
import { makeJourney } from '../src/journey.js';
import { LADDER } from '../src/data/ladder.js';
import { FACTS } from '../src/data/facts.js';
import { buildStamps, drawStamp, init as initStamps } from '../src/passport/stamps.js';
import { STAMP_ART, artNameFor, hasOwnArt } from '../src/passport/stamps.art.js';
import { NEON, flicker, tubeWidth } from '../src/passport/stamps.neon.js';
import { evaluateBadges, BADGE_RULES, BIG_DAY_METRES, GOLD_TOP, weekendOf, addYears } from '../src/passport/badges.js';
import { BADGE_ART, drawBadge } from '../src/passport/badges.art.js';
import { stampText, stageName, tokensText, historyIncomplete } from '../src/passport/stamps.text.js';
import { badgeText } from '../src/passport/badges.text.js';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const load = (name) => JSON.parse(readFileSync(join(root, 'fixtures', `${name}.json`), 'utf8'));
const FIXTURES = ['tiny', 'small', 'medium', 'huge'];
const ISO = /^\d{4}-\d{2}-\d{2}$/;
let appModule;
before(async () => { generateI18n(root); appModule = await import('../src/app.js'); });

// ── 가짜 2D 캔버스: 부른 순서를 적고, 숫자가 아닌 인자를 잡고, save/restore 가 상태를 되돌린다.
globalThis.Path2D ??= class Path2D { constructor(d = '') { this.d = String(d); } };
const STATE = ['globalAlpha', 'lineWidth', 'strokeStyle', 'fillStyle', 'shadowBlur', 'shadowColor', 'font', 'textAlign', 'textBaseline', 'lineCap', 'lineJoin'];
function fakeCtx(alpha = 1) {
  const log = [], stack = [];
  const ctx = { globalAlpha: alpha, lineWidth: 1, strokeStyle: '#000', fillStyle: '#000', shadowBlur: 0, shadowColor: '', font: '', textAlign: '', textBaseline: '', lineCap: '', lineJoin: '', log, texts: [], maxAlpha: 0 };
  const show = (a) => (a instanceof Path2D ? `path${a.d.length}` : Array.isArray(a) ? `[${a}]` : typeof a === 'number' ? a.toFixed(3) : String(a));
  for (const name of ['beginPath', 'arc', 'moveTo', 'lineTo', 'closePath', 'stroke', 'fill', 'translate', 'scale', 'rotate', 'setLineDash', 'fillText', 'clearRect']) {
    ctx[name] = (...args) => {
      for (const a of args) if (typeof a === 'number' && !Number.isFinite(a)) throw new Error(`${name}: 숫자가 아닌 인자 (${args})`);
      if (name === 'stroke' || name === 'fill' || name === 'fillText') {
        assert.ok(Number.isFinite(ctx.globalAlpha) && ctx.globalAlpha >= 0, `${name}: globalAlpha ${ctx.globalAlpha}`);
        assert.ok(name !== 'stroke' || (Number.isFinite(ctx.lineWidth) && ctx.lineWidth > 0), `stroke: lineWidth ${ctx.lineWidth}`);
        if (ctx.globalAlpha > ctx.maxAlpha) ctx.maxAlpha = ctx.globalAlpha;
      }
      if (name === 'fillText') ctx.texts.push(args[0]);
      log.push(`${name}(${args.map(show).join(',')})|${ctx.globalAlpha.toFixed(4)}|${name === 'stroke' ? ctx.strokeStyle : name === 'fill' || name === 'fillText' ? ctx.fillStyle : ''}`);
    };
  }
  ctx.save = () => { stack.push(STATE.map((k) => ctx[k])); log.push('save'); };
  ctx.restore = () => { const s = stack.pop(); assert.ok(s, 'restore 가 save 보다 많다'); STATE.forEach((k, i) => { ctx[k] = s[i]; }); log.push('restore'); };
  ctx.depth = () => stack.length;
  return ctx;
}
const stampOf = (id, group, state = 'reached', extra = {}) => ({ id, stage: { id, group }, state, date: state === 'reached' ? '2026-10-10' : null, missingTokens: 0, progress: state === 'next' ? 0.4 : state === 'reached' ? 1 : 0, ...extra });
const colours = (ctx) => new Set(ctx.log.map((l) => l.split('|')[2]).filter(Boolean));

// ── 스탬프 목록
for (const name of FIXTURES) {
  test(`${name}: 스탬프는 단계마다 하나, 닿은 것 → 다음 → 잠긴 것 순서`, () => {
    const model = buildModel(load(name)), journey = makeJourney(model, { locale: 'ko-KR' });
    const stamps = buildStamps(journey);
    assert.equal(stamps.length, journey.stages.length);
    assert.deepEqual(stamps.map((s) => s.id), journey.stages.map((s) => s.id));
    const states = stamps.map((s) => s.state).join(' ');
    assert.match(states, /^(reached ?)*(next ?)?(locked ?)*$/);
    assert.ok(stamps[0].state === 'reached', '아주 적은 데이터도 첫 스탬프는 얻는다');
    assert.equal(stamps.filter((s) => s.current).length, 1);
    assert.equal(stamps.find((s) => s.current).stage, journey.current);
    for (const s of stamps) {
      assert.equal(s.stage, journey.stages[s.index]);
      assert.ok(s.progress >= 0 && s.progress <= 1);
      if (s.state === 'reached') { assert.match(s.date, ISO); assert.equal(s.missingTokens, 0); assert.equal(s.progress, 1); }
      else { assert.equal(s.date, null); assert.equal(s.missingTokens, s.stage.tokens - model.totals.total); assert.ok(s.missingTokens > 0); }
      if (s.state === 'next') { assert.equal(s.stage, journey.next); assert.ok(Math.abs(s.progress - model.totals.total / s.stage.tokens) < 1e-12); }
      if (s.state === 'locked') assert.equal(s.progress, 0);
    }
  });
}
test('기록이 없으면 닿은 스탬프가 없고 첫 단계가 다음 스탬프다', () => {
  const journey = makeJourney(buildModel({ today: '2026-12-23', days: {} }), { locale: 'en-US' });
  const stamps = buildStamps(journey);
  assert.equal(stamps[0].state, 'next'); assert.equal(stamps[0].progress, 0);
  assert.ok(stamps.slice(1).every((s) => s.state === 'locked'));
  assert.equal(stamps.filter((s) => s.current).length, 0);
});

// ── 도안
test('사다리의 모든 단계에 제 도안이 있고, 모르는 단계는 group → 길잡이 순으로 대신한다', () => {
  for (const stage of LADDER) {
    assert.ok(hasOwnArt(stage.id), `단계 ${stage.id} 의 도안이 없다`);
    assert.equal(artNameFor(stage.id, stage.group), stage.id);
    // 도시 쌍이 자리를 대신하면(예: 한국의 iss = 서울–부산) 그 단계의 그림이 아니라 두 도시의 그림이다
    for (const country of Object.keys(stage.variants ?? {})) assert.equal(artNameFor(stage.id, stage.group, { country }), 'pair');
  }
  assert.ok(Object.hasOwn(STAMP_ART, 'pair'));
  // 쓰지 않는 그림이 남지 않게: 단계의 것이 아니면 대신 쓰는 그림이다
  const spare = new Set(['pair', 'waypoint', 'globe', 'star']);
  for (const name of Object.keys(STAMP_ART)) assert.ok(spare.has(name) || LADDER.some((s) => s.id === name), `쓰이지 않는 도안 ${name}`);
  for (const group of new Set(LADDER.map((s) => s.group))) assert.notEqual(artNameFor('stage-added-later', group), 'waypoint', `group ${group} 의 대신 도안`);
  assert.equal(artNameFor('stage-added-later', 'no-such-group'), 'waypoint');
  assert.equal(artNameFor(undefined, undefined), 'waypoint');
  assert.equal(artNameFor('constructor', 'toString'), 'waypoint', '객체의 기본 속성 이름에 속지 않는다');
});
test('도안의 경로 문자열은 올바른 SVG 경로다', () => {
  const check = (where, art) => {
    assert.ok(Object.hasOwn(NEON, art.p), `${where}: 색 ${art.p}`);
    assert.ok(art.a || art.b || art.f || art.g, `${where}: 빈 도안`);
    for (const key of ['a', 'b', 'f', 'g']) {
      const d = art[key];
      if (d == null) continue;
      assert.equal(typeof d, 'string', `${where}.${key}`);
      assert.match(d, /^[Mm]/, `${where}.${key} 는 M 으로 시작한다`);
      assert.match(d, /^[MmLlHhVvCcSsQqTtAaZz0-9eE .,+-]+$/, `${where}.${key} 에 경로에 쓸 수 없는 글자가 있다 (NaN · undefined?)`);
      // 좌표는 한 변 64 의 상자 안팎이다 (호의 각도까지 쳐도 360 을 넘는 수는 없다)
      for (const n of d.match(/-?\d+(\.\d+)?/g).map(Number)) assert.ok(Math.abs(n) <= 360, `${where}.${key}: ${n}`);
    }
  };
  for (const [name, art] of Object.entries(STAMP_ART)) check(`STAMP_ART.${name}`, art);
  for (const [name, art] of Object.entries(BADGE_ART)) check(`BADGE_ART.${name}`, art);
  for (const rule of BADGE_RULES) assert.ok(Object.hasOwn(BADGE_ART, rule.id), `배지 ${rule.id} 의 도안`);
});
test('점화 곡선과 관 굵기', () => {
  assert.equal(flicker(0), 0); assert.equal(flicker(1), 1); assert.equal(flicker(2), 1); assert.equal(flicker(-1), 0);
  for (let k = 0; k <= 1; k += 0.01) { const v = flicker(k); assert.ok(v >= 0 && v <= 1, `flicker(${k}) = ${v}`); }
  assert.ok(flicker(0.2) < flicker(0.1), '켜지다 한 번 깜빡인다');
  assert.ok(tubeWidth(256) > tubeWidth(64) && tubeWidth(64) > 1.5 && tubeWidth(8) === tubeWidth(24));
});

// ── 그리기
test('drawStamp: 모든 단계 · 상태 · 점화 단계에서 깨지지 않고 캔버스 상태를 되돌린다', () => {
  const journey = makeJourney(buildModel(load('medium')), { locale: 'en-US' });
  const all = [...buildStamps(journey), stampOf('stage-added-later', 'solar'), stampOf('unknown', 'unknown'), stampOf(undefined, undefined), { id: 'bare' }, null];
  for (const stamp of all) {
    for (const state of ['reached', 'next', 'locked']) {
      for (const ignite of [0, 0.07, 0.31, 0.5, 1, -3, 9, NaN]) {
        for (const size of [32, 64, 128, 256]) {
          const ctx = fakeCtx(0.5);
          drawStamp(ctx, stamp ? { ...stamp, state, date: '2026-10-10', progress: 0.37 } : stamp, { x: 300, y: 200, size, ignite });
          assert.equal(ctx.depth(), 0, 'save/restore 짝');
          assert.equal(ctx.globalAlpha, 0.5, '부른 쪽의 globalAlpha 를 되돌린다');
          assert.ok(ctx.maxAlpha <= 0.5 + 1e-9, `부른 쪽의 globalAlpha 를 넘지 않는다 (${ctx.maxAlpha})`);
          assert.ok(ctx.log.some((l) => l.startsWith('stroke')), '무언가 그린다');
        }
      }
    }
  }
});
test('drawStamp: 같은 인자면 같은 그림, 닿지 않았거나 ignite 0 이면 꺼진 관, 닿았으면 그 단계의 색', () => {
  const draw = (stamp, opts) => { const ctx = fakeCtx(); drawStamp(ctx, stamp, { x: 100, y: 100, size: 128, ...opts }); return ctx; };
  const moon = stampOf('moon', 'moon'), pal = NEON[STAMP_ART.moon.p];
  assert.deepEqual(draw(moon, { ignite: 0.43 }).log, draw(moon, { ignite: 0.43 }).log);
  assert.notDeepEqual(draw(moon, { ignite: 0.43 }).log, draw(moon, { ignite: 0.44 }).log);
  assert.ok(colours(draw(moon, { ignite: 1 })).has(pal.tube));
  assert.ok(colours(draw(moon, {})).has(pal.tube), 'ignite 를 주지 않으면 켜진 모습');
  for (const ctx of [draw(moon, { ignite: 0 }), draw(stampOf('moon', 'moon', 'locked'), { ignite: 1 }), draw(stampOf('moon', 'moon', 'next', { progress: 0 }), { ignite: 1 })]) {
    assert.ok(!colours(ctx).has(pal.tube) && !colours(ctx).has(pal.glow), '꺼진 관에는 단계의 색이 없다');
  }
  // 금색은 스탬프에 쓰지 않는다
  for (const art of Object.values(STAMP_ART)) assert.notEqual(art.p, 'gold');
  // 잘못된 자리·크기는 조용히 건너뛴다
  for (const bad of [{ x: NaN, y: 0, size: 64 }, { x: 0, y: 0, size: 0 }, { x: 0, y: 0, size: -5 }, {}, undefined]) { const ctx = fakeCtx(); drawStamp(ctx, moon, bad); assert.equal(ctx.log.length, 0); }
  drawStamp(null, moon, { x: 0, y: 0, size: 64 });
});
test('drawStamp: 날짜는 app.fmt 로, 자리가 될 때만 그린다', () => {
  const moon = stampOf('moon', 'moon');
  const texts = (stamp, opts) => { const ctx = fakeCtx(); drawStamp(ctx, stamp, { x: 0, y: 0, ignite: 1, ...opts }); return ctx.texts; };
  assert.deepEqual(texts(moon, { size: 200 }), [], 'init 전에는 날짜를 그리지 않는다');
  let onLang = null, calls = 0;
  const fmt = { dateShort: (iso) => { calls++; return `D${iso.slice(5)}`; }, year: (iso) => `Y${iso.slice(0, 4)}` };
  initStamps({ fmt, bus: { on: (event, fn) => { if (event === 'lang') onLang = fn; } } });
  assert.deepEqual(texts(moon, { size: 200 }), ['D10-10', 'Y2026']);
  assert.deepEqual(texts(moon, { size: 200 }), ['D10-10', 'Y2026']);
  assert.equal(calls, 1, '같은 날짜는 한 번만 포맷한다 (프레임마다 문자열을 만들지 않는다)');
  assert.deepEqual(texts(moon, { size: 64 }), [], '작은 크기에는 날짜가 들어가지 않는다');
  assert.deepEqual(texts(moon, { size: 200, date: false }), []);
  assert.deepEqual(texts(moon, { size: 200, ignite: 0 }), []);
  assert.deepEqual(texts(stampOf('moon', 'moon', 'next'), { size: 200 }), []);
  assert.deepEqual(texts({ ...moon, date: null }, { size: 200 }), []);
  onLang(); // 언어가 바뀌면 다시 포맷한다
  texts(moon, { size: 200 });
  assert.equal(calls, 2);
  // 화면에서 작게 보이는 캔버스(고해상도 화면의 작은 스탬프)에는 날짜를 넣지 않는다: 캔버스 픽셀이 아니라 화면 픽셀로 따진다
  const on = (canvas, opts) => { const ctx = fakeCtx(); ctx.canvas = canvas; drawStamp(ctx, moon, { x: 0, y: 0, ignite: 1, ...opts }); return ctx.texts.length; };
  const phone = { width: 780, clientWidth: 390 }, detached = { width: 1080, clientWidth: 0 };
  assert.equal(on(phone, { size: 112 }), 0, '56 px 로 보이는 스탬프');
  assert.equal(on(phone, { size: 256 }), 2, '128 px 로 보이는 스탬프');
  assert.equal(on(detached, { size: 112 }), 2, '화면에 없는 캔버스는 캔버스 픽셀 그대로');
  assert.equal(on(phone, { size: 112, date: true }), 2, 'date: true 는 크기와 상관없이 넣는다');
  assert.equal(on(phone, { size: 256, date: false }), 0);
  // 3D 무대의 오버레이: 엔진의 배율로 따진다. 영상 내보내기(고정 크기)에서는 창이 작아도 같은 그림이어야 한다.
  const overlay = { canvas: { width: 1920, clientWidth: 600 }, dpr: 1 };
  initStamps({ fmt, bus: { on() {} }, engine: { overlay } });
  assert.equal(on(overlay.canvas, { size: 128 }), 2, '1920 px 영상의 128 px 스탬프는 창 크기와 무관하게 날짜가 있다');
  overlay.canvas.clientWidth = 1440;
  assert.equal(on(overlay.canvas, { size: 128 }), 2);
  overlay.dpr = 3; overlay.canvas.width = 1170; overlay.canvas.clientWidth = 390;
  assert.equal(on(overlay.canvas, { size: 168 }), 0, '전화기(배율 3)의 56 px 스탬프');
  assert.equal(on(phone, { size: 112 }), 0, '오버레이가 아닌 캔버스는 화면 크기로 잰다');
  initStamps({ fmt, bus: { on() {} } });
});
test('drawBadge: 얻은 배지만 켜지고, 금색은 gold 일 때만', () => {
  const draw = (badge, opts = {}) => { const ctx = fakeCtx(0.8); drawBadge(ctx, badge, { x: 50, y: 50, size: 96, ...opts }); assert.equal(ctx.depth(), 0); assert.equal(ctx.globalAlpha, 0.8); assert.ok(ctx.maxAlpha <= 0.8 + 1e-9); return ctx; };
  for (const rule of BADGE_RULES) {
    const pal = NEON[BADGE_ART[rule.id].p], tiers = typeof rule.tiers === 'function' ? rule.tiers({}) : rule.tiers;
    const on = draw({ id: rule.id, earned: true, gold: false, tiers, tier: 1 }), off = draw({ id: rule.id, earned: false, gold: false, tiers, tier: 0 });
    assert.ok(colours(on).has(pal.tube), `${rule.id}: 얻으면 제 색`);
    assert.ok(!colours(off).has(pal.tube) && !colours(off).has(NEON.gold.tube), `${rule.id}: 얻기 전에는 꺼진 관`);
    assert.ok(!colours(on).has(NEON.gold.tube), `${rule.id}: gold 가 아니면 금색이 없다`);
    assert.ok(colours(draw({ id: rule.id, earned: true, gold: true, tiers, tier: 1 })).has(NEON.gold.tube));
    assert.ok(!colours(draw({ id: rule.id, earned: false, gold: true, tiers, tier: 0 })).has(NEON.gold.tube), '얻지 않은 배지는 금색이 될 수 없다');
    assert.deepEqual(draw({ id: rule.id, earned: true, tiers, tier: 2 }, { ignite: 0.4 }).log, draw({ id: rule.id, earned: true, tiers, tier: 2 }, { ignite: 0.4 }).log);
    for (const ignite of [0, 0.2, 1, NaN]) for (const size of [48, 64, 160]) draw({ id: rule.id, earned: true, tiers, tier: tiers.length }, { ignite, size });
  }
  for (const badge of [{ id: 'later-badge', earned: true }, {}, null]) assert.ok(draw(badge).log.length > 0, '모르는 배지도 그려진다');
  for (const [name, art] of Object.entries(BADGE_ART)) assert.notEqual(art.p, 'gold', `${name}: 금색은 gold 변형에서만`);
});

// ── 배지 규칙
const day = (date, agent = 'a', m = 'x', tokens = {}) => ({ [date]: { [agent]: [{ m, i: 1, o: 0, w: 0, r: 0, c: 0, ...tokens }] } });
const run = (list, today = null) => {
  const days = Object.assign({}, ...list.map((d) => (typeof d === 'string' ? day(d) : d)));
  return buildModel({ today: today ?? Object.keys(days).sort().at(-1), days });
};
const dates = (start, n) => Array.from({ length: n }, (_, i) => new Date(Date.UTC(+start.slice(0, 4), +start.slice(5, 7) - 1, +start.slice(8, 10) + i)).toISOString().slice(0, 10));
const badge = (list, id) => list.find((b) => b.id === id);

for (const name of FIXTURES) {
  test(`${name}: 배지의 불변식`, () => {
    const model = buildModel(load(name)), journey = makeJourney(model, { locale: 'en-US' });
    const list = evaluateBadges(model, journey);
    assert.deepEqual(list.map((b) => b.id), BADGE_RULES.filter((r) => r.id !== 'rank').map((r) => r.id), '랭킹 통계가 없으면 순위 배지가 없다');
    assert.deepEqual(evaluateBadges(model, journey, { rank: null }), list);
    assert.deepEqual(evaluateBadges(model), list, 'journey 없이도 같다');
    for (const b of list) {
      assert.ok(Array.isArray(b.tiers) && b.tiers.length > 0);
      for (let i = 1; i < b.tiers.length; i++) assert.ok(b.tiers[i] > b.tiers[i - 1], `${b.id}: 단계는 오름차순`);
      assert.equal(b.tier, b.tiers.filter((t) => b.value >= t).length, `${b.id}: tier`);
      assert.equal(b.earned, b.tier > 0);
      assert.equal(b.gold, false, '랭킹 데이터가 없으면 금색이 없다');
      assert.equal(b.next, b.tiers[b.tier] ?? null);
      assert.ok(b.progress >= 0 && b.progress <= 1, `${b.id}: progress ${b.progress}`);
      if (b.next === null) assert.equal(b.progress, 1);
      else if (b.id !== 'anniversary') assert.ok(Math.abs(b.missing - (b.next - b.value)) < 1e-9, `${b.id}: missing`);
      if (b.date !== null) { assert.match(b.date, ISO); assert.ok(b.earned); assert.ok(b.date >= model.firstDate && b.date <= model.today, `${b.id}: ${b.date}`); }
      if (!b.earned) assert.equal(b.date, null);
    }
    assert.ok(badge(list, 'first').earned, '아주 적은 데이터도 첫 배지는 얻는다');
    assert.equal(badge(list, 'first').date, model.firstDate);
    assert.equal(badge(list, 'streak').value, model.records.longestStreak.days);
    assert.equal(badge(list, 'activeDays').value, model.activeDays);
    assert.equal(badge(list, 'months').value, new Set(model.days.map((d) => d.month)).size);
    assert.equal(badge(list, 'bigDay').value, model.records.busiestDay.total);
    assert.equal(badge(list, 'bigDay').extra.recordDate, model.records.busiestDay.date);
    assert.equal(badge(list, 'models').value, model.records.distinctModels);
    assert.equal(badge(list, 'agents').value, model.records.distinctAgents, 'agentInfo 가 없으면 id 그대로 센다');
    // agentInfo 를 주면 같은 도구의 다른 경로를 하나로 센다
    const payload = load(name), info = payload.agentInfo ?? {};
    const families = new Set(model.agents.filter((a) => a.total > 0).map((a) => info[a.id]?.family ?? a.id));
    const merged = badge(evaluateBadges(model, journey, { agentInfo: info }), 'agents');
    assert.equal(merged.value, families.size);
    assert.equal(merged.extra.routes, model.records.distinctAgents);
    assert.ok(merged.value <= merged.extra.routes);
    assert.deepEqual(evaluateBadges(model, journey, { agentInfo: info }).filter((b) => b.id !== 'agents'), list.filter((b) => b.id !== 'agents'), 'agentInfo 는 에이전트 배지만 바꾼다');
    assert.ok(Math.abs(badge(list, 'cache').value - model.totals.r / model.totals.total) < 1e-12);
    assert.equal(badge(list, 'cache').date, null, '오르내리는 값에는 얻은 날이 없다');
    assert.ok(Math.abs(badge(list, 'author').value - model.totals.o * FACTS.wordsPerToken.value / FACTS.wordsPerNovel.value) < 1e-6);
    assert.equal(badge(list, 'author').estimate, true);
    assert.equal(badge(list, 'anniversary').extra.days, daysBetween(model.firstDate, model.today));
  });
}
for (const name of ['small', 'medium']) {
  test(`${name}: 얻은 날은 그 값을 처음 넘은 날이다`, () => {
    const payload = load(name), model = buildModel(payload);
    const prevDay = (iso) => new Date(Date.UTC(+iso.slice(0, 4), +iso.slice(5, 7) - 1, +iso.slice(8, 10) - 1)).toISOString().slice(0, 10);
    for (const b of evaluateBadges(model)) {
      if (!b.earned || b.date === null || b.id === 'first' || b.id === 'anniversary') continue;
      const need = b.tiers[b.tier - 1];
      const on = badge(evaluateBadges(buildModel(payload, { to: b.date })), b.id), before = badge(evaluateBadges(buildModel(payload, { to: prevDay(b.date) })), b.id);
      assert.ok(on.value >= need, `${b.id}: ${b.date} 에는 ${need} 를 넘었다 (${on.value})`);
      assert.ok(before.value < need, `${b.id}: 그 전날에는 아직 (${before.value} < ${need})`);
    }
  });
}
test('연속 사용 단계: 경계값 · 얻은 날 · 끊기면 처음부터', () => {
  const two = badge(evaluateBadges(run(dates('2026-03-01', 2))), 'streak');
  assert.deepEqual([two.tier, two.earned, two.value, two.next, two.missing, two.date], [0, false, 2, 3, 1, null]);
  assert.ok(Math.abs(two.progress - 2 / 3) < 1e-12);
  const three = badge(evaluateBadges(run(dates('2026-03-01', 3))), 'streak');
  assert.deepEqual([three.tier, three.earned, three.date, three.next], [1, true, '2026-03-03', 7]);
  assert.equal(three.progress, 0);
  const seven = badge(evaluateBadges(run([...dates('2026-02-25', 7)])), 'streak'); // 2월 말을 넘는 연속
  assert.deepEqual([seven.tier, seven.date, seven.missing], [2, '2026-03-03', 7]);
  const broken = badge(evaluateBadges(run([...dates('2026-03-01', 2), ...dates('2026-03-04', 2), ...dates('2026-03-10', 4)])), 'streak');
  assert.deepEqual([broken.value, broken.tier, broken.date], [4, 1, '2026-03-12']);
  const year = badge(evaluateBadges(run(dates('2025-01-01', 400))), 'streak');
  assert.deepEqual([year.tier, year.next, year.progress, year.date], [7, null, 1, '2025-12-31']);
});
test('주말 · 활동한 달 · 모델 · 에이전트는 서로 다른 것만 센다', () => {
  assert.equal(weekendOf('2026-12-19'), weekendOf('2026-12-20'), '토요일과 일요일은 같은 주말');
  assert.notEqual(weekendOf('2026-12-19'), weekendOf('2026-12-26'));
  for (const weekday of ['2026-12-21', '2026-12-22', '2026-12-23', '2026-12-24', '2026-12-25']) assert.equal(weekendOf(weekday), -1);
  assert.equal(weekendOf('1970-01-03'), weekendOf('1970-01-04')); assert.equal(weekendOf('1970-01-01'), -1);
  const model = run(['2026-12-05', '2026-12-06', '2026-12-08', '2026-12-12', '2026-12-18', '2026-12-20', day('2026-12-26', 'b', 'y'), '2026-12-27', day('2026-12-28', 'a', 'z')], '2026-12-30');
  const list = evaluateBadges(model);
  const weekend = badge(list, 'weekend');
  assert.deepEqual([weekend.value, weekend.tier, weekend.date, weekend.missing], [4, 1, '2026-12-26', 8]);
  assert.deepEqual([badge(list, 'months').value, badge(list, 'months').tier], [1, 0]);
  assert.deepEqual([badge(list, 'models').value, badge(list, 'models').tier, badge(list, 'models').date], [3, 2, '2026-12-28']);
  assert.deepEqual([badge(list, 'agents').value, badge(list, 'agents').tier, badge(list, 'agents').date], [2, 1, '2026-12-26']);
  assert.deepEqual([badge(list, 'activeDays').value, badge(list, 'activeDays').tier, badge(list, 'activeDays').date], [9, 1, '2026-12-26']);
});
test('가장 바빴던 하루 · 소설 · 캐시 비율', () => {
  const tiers = badge(evaluateBadges(run(['2026-01-01'])), 'bigDay').tiers;
  assert.deepEqual(tiers, BIG_DAY_METRES.map((m) => m * 100), '단계는 줄의 길이(m)로 정하고 토큰으로 견준다');
  const at = (tokens) => badge(evaluateBadges(run([day('2026-01-01', 'a', 'x', { i: 5 }), day('2026-01-02', 'a', 'x', { i: tokens }), day('2026-01-03', 'a', 'x', { i: 7 })])), 'bigDay');
  assert.deepEqual([at(9999).tier, at(9999).earned], [0, false]);
  assert.ok(at(9999).progress > 0.99 && at(9999).progress < 1 && at(2000).progress < at(5000).progress, '진행률은 로그 눈금');
  assert.deepEqual([at(10000).tier, at(10000).date, at(10000).extra.recordDate, at(10000).extra.metres], [1, '2026-01-02', '2026-01-02', 100]);
  assert.equal(at(1e12).tier, tiers.length);
  const novel = (o) => badge(evaluateBadges(run([day('2026-01-01', 'a', 'x', { i: 0, o: o / 2 }), day('2026-01-05', 'a', 'x', { i: 0, o: o / 2 })])), 'author');
  assert.deepEqual([novel(120000).tier, novel(120000).date, novel(120000).value], [1, '2026-01-05', 1]);
  assert.deepEqual([novel(119000).tier, novel(119000).date], [0, null]);
  assert.equal(novel(1200000).tier, 2);
  const cache = (r) => badge(evaluateBadges(run([day('2026-01-01', 'a', 'x', { i: 100 - r, r })])), 'cache');
  assert.deepEqual([cache(49).tier, cache(50).tier, cache(75).tier, cache(90).tier, cache(95).tier, cache(100).tier], [0, 1, 2, 3, 4, 4]);
  assert.ok(Math.abs(cache(60).progress - 0.4) < 1e-9); assert.equal(cache(60).date, null);
});
test('에이전트 배지는 도구(family)로 묶어 센다', () => {
  const agentInfo = { claude: { family: 'claude' }, 'claude-cowork': { family: 'claude', via: 'cowork' }, codex: { family: 'codex' }, 'multica-codex': { family: 'codex', via: 'multica' }, odd: { family: 7 }, bare: {} };
  const model = run([day('2026-01-01', 'claude'), day('2026-01-02', 'claude-cowork'), day('2026-01-03', 'multica-codex'), day('2026-01-04', 'codex'), day('2026-01-05', 'not-listed'), day('2026-01-06', 'odd'), day('2026-01-07', 'bare')]);
  const by = (info) => badge(evaluateBadges(model, null, info === undefined ? {} : { agentInfo: info }), 'agents');
  assert.deepEqual([by(undefined).value, by(null).value, by({}).value], [7, 7, 7]);
  const merged = by(agentInfo);
  assert.deepEqual([merged.value, merged.extra.routes, merged.tier], [5, 7, 3], 'claude 2 → 1, codex 2 → 1, 나머지는 id 그대로 (목록에 없거나 family 가 글자가 아니어도)');
  assert.equal(merged.date, '2026-01-07', '다섯 번째 도구가 처음 쓰인 날');
  assert.equal(by({ __proto__: { claude: { family: 'x' }, 'claude-cowork': { family: 'x' } } }).value, 7, '물려받은 속성은 agentInfo 로 보지 않는다');
  const two = badge(evaluateBadges(run([day('2026-01-01', 'claude'), day('2026-01-02', 'claude-cowork')]), null, { agentInfo }), 'agents');
  assert.deepEqual([two.value, two.earned, two.extra.routes], [1, false, 2], '같은 도구의 두 경로만으로는 배지가 없다');
});
test('토큰이 없는 날(비용만 적힌 날)은 날 수 · 연속 · 첫 토큰에 넣지 않는다', () => {
  const model = buildModel({ today: '2026-03-10', days: {
    '2026-03-01': { a: [{ m: 'x', i: 0, o: 0, w: 0, r: 0, c: 2 }] },
    '2026-03-02': { a: [{ m: 'x', i: 5, o: 0, w: 0, r: 0, c: 0 }] },
    '2026-03-03': { b: [{ m: 'y', i: 0, o: 0, w: 0, r: 0, c: 1 }] },
    '2026-03-04': { a: [{ m: 'x', i: 5, o: 0, w: 0, r: 0, c: 0 }] },
  } });
  assert.equal(model.days.length, 4, '모델은 비용만 있는 날도 담는다');
  const list = evaluateBadges(model);
  assert.equal(badge(list, 'first').date, '2026-03-02');
  assert.deepEqual([badge(list, 'activeDays').value, badge(list, 'streak').value, badge(list, 'models').value, badge(list, 'agents').value], [2, 1, 1, 1]);
  assert.equal(badge(list, 'anniversary').extra.days, 8);
  assert.equal(badge(list, 'bigDay').extra.recordDate, '2026-03-02', '같은 기록이면 먼저 세운 날');
});
test('첫 토큰 기념일: 햇수 · 다음 기념일 · 2월 29일', () => {
  assert.equal(addYears('2024-02-29', 1), '2025-02-28'); assert.equal(addYears('2024-02-29', 4), '2028-02-29'); assert.equal(addYears('2026-06-01', 10), '2036-06-01');
  const at = (first, today) => badge(evaluateBadges(run([first], today)), 'anniversary');
  let b = at('2024-02-29', '2025-02-27');
  assert.deepEqual([b.value, b.tier, b.earned, b.date, b.next, b.nextDate, b.missing], [0, 0, false, null, 1, '2025-02-28', 1]);
  assert.ok(b.progress > 0.99 && b.progress < 1);
  b = at('2024-02-29', '2025-02-28');
  assert.deepEqual([b.value, b.tier, b.date, b.next, b.nextDate, b.progress], [1, 1, '2025-02-28', 2, '2026-02-28', 0]);
  b = at('2024-02-29', '2028-02-29');
  assert.deepEqual([b.value, b.tier, b.date, b.next, b.nextDate], [4, 3, '2027-02-28', 5, '2029-02-28']);
  b = at('2010-05-05', '2026-12-23');
  assert.deepEqual([b.value, b.tier, b.date, b.next, b.nextDate, b.progress, b.missing], [16, 5, '2020-05-05', null, null, 1, 0]);
  b = at('2026-12-23', '2026-12-23');
  assert.deepEqual([b.value, b.extra.days, b.progress, b.nextDate], [0, 0, 0, '2027-12-23']);
});
test('기간을 고르면 첫 토큰 · 기념일 배지를 내지 않는다', () => {
  const payload = load('huge');
  const rank = { top: 0.03, lo: 0.01, hi: 0.08, basis: 'empirical', participants: 500 };
  const year = evaluateBadges(buildModel(payload, { from: '2025-01-01', to: '2025-12-31' }), null, { rank });
  const ids = year.map((b) => b.id);
  assert.ok(!ids.includes('first') && !ids.includes('anniversary'));
  assert.ok(!ids.includes('rank') && year.every((b) => !b.gold), '순위는 그해의 값이 아니다: 기간 화면에는 순위 배지도 금색도 없다');
  assert.equal(evaluateBadges(buildModel(payload), null, { rank })[0].id, 'rank');
  assert.ok(ids.includes('streak') && ids.includes('bigDay'));
});
test('한 해만 담은 리포트: 순위 배지는 나오고, 한 해 안에 닿을 수 없는 단계는 없다', () => {
  const rank = { top: 0.03, lo: 0.01, hi: 0.08, basis: 'empirical', participants: 500 };
  const model = buildModel(load('huge'), { from: '2026-01-01', to: '2026-12-31' });
  const list = evaluateBadges(model, null, { rank, whole: true });
  assert.equal(list[0].id, 'rank'); assert.equal(list[0].gold, true);
  assert.ok(!list.some((b) => b.id === 'first' || b.id === 'anniversary'));
  const tiers = (id) => badge(list, id).tiers;
  assert.deepEqual([tiers('streak').at(-1), tiers('activeDays').at(-1), tiers('months').at(-1), tiers('weekend').at(-1)], [365, 365, 12, 52]);
  const months = badge(list, 'months');
  assert.deepEqual([months.value, months.tier, months.next, months.progress, months.missing], [12, 3, null, 1, 0]); // 맨 위 단계
  assert.equal(badge(evaluateBadges(buildModel(load('huge'))), 'months').tiers.at(-1), 60);
});
test('기록이 없어도 깨지지 않고 모두 아직이다', () => {
  const list = evaluateBadges(buildModel({ today: '2026-12-23', days: {} }));
  assert.ok(list.length >= 10);
  for (const b of list) { assert.equal(b.earned, false); assert.equal(b.tier, 0); assert.equal(b.value, 0); assert.equal(b.date, null); assert.equal(b.gold, false); assert.ok(b.progress >= 0 && b.progress <= 1); }
});
test('순위 배지와 금색은 랭킹 통계가 있을 때만', () => {
  const model = buildModel(load('medium'));
  const stats = (top, basis = 'prior') => ({ top, lo: top / 2, hi: Math.min(1, top * 2), basis, participants: basis === 'prior' ? 0 : 1200, models: [], agents: [], asOf: null });
  const withRank = evaluateBadges(model, null, { rank: stats(0.03) });
  assert.equal(withRank[0].id, 'rank', '순위 배지가 맨 앞');
  const r = withRank[0];
  assert.deepEqual([r.tier, r.earned, r.gold, r.estimate, r.next, r.date], [4, true, false, true, 0.01, null], '참가자 없이 어림만 한 순위(prior)에는 금색을 주지 않는다');
  assert.deepEqual([r.extra.place.lo, r.extra.place.hi, r.extra.basis, r.extra.participants], [0.02, 0.06, 'prior', 0], '화면에 적는 숫자 그대로(정수 퍼센트)');
  assert.ok(r.progress > 0 && r.progress < 1);
  assert.ok(withRank.slice(1).every((b) => b.gold === false), '금색은 순위 배지에서만');
  assert.deepEqual(withRank.slice(1), evaluateBadges(model), '다른 배지는 랭킹과 무관하다');
  const tierOf = (top) => evaluateBadges(model, null, { rank: stats(top) })[0];
  assert.deepEqual([0.9, 0.5, 0.3, 0.1, 0.05, 0.01, 0.001, 0.0001].map((x) => tierOf(x).tier), [0, 1, 1, 3, 4, 5, 5, 5], '표시가 1% 에서 멈추므로 그보다 높은 단계는 없다');
  assert.ok([0.05, 0.01, 0.0001].every((x) => tierOf(x).gold === false));
  assert.deepEqual([0.9, 0.3, 0.11, GOLD_TOP, GOLD_TOP / 2, 0.0001].map((x) => evaluateBadges(model, null, { rank: stats(x, 'blend') })[0].gold), [false, false, false, false, true, true], '구간의 위 끝(hi = top × 2)까지 상위 10% 안이어야 금색');
  const band = (top, hi) => evaluateBadges(model, null, { rank: { ...stats(top, 'empirical'), hi } })[0].gold;
  assert.deepEqual([band(0.05, 0.1), band(0.05, 0.11), band(0.12, 0.05)], [true, false, false]);
  assert.equal(tierOf(0.9).earned, false); assert.ok(tierOf(0.9).progress > 0 && tierOf(0.9).progress < 1);
  assert.equal(tierOf(0.0001).progress, 1);
  assert.equal(evaluateBadges(model, null, { rank: stats(0.03, 'empirical') })[0].estimate, false);
  for (const bad of [null, undefined, {}, { top: NaN }, { top: 0 }, { top: -0.2 }, { top: 1.5 }, { ...stats(0.05, 'empirical'), hi: undefined }, { ...stats(0.05, 'empirical'), lo: NaN }]) {
    const list = evaluateBadges(model, null, { rank: bad });
    assert.ok(!list.some((b) => b.id === 'rank'), `rank=${JSON.stringify(bad)}`);
    assert.ok(list.every((b) => b.gold === false));
  }
});

// ── 글자: 스탬프와 배지마다 영어·한국어 글자가 있고, 번역 경고가 없다
const clean = (text, where) => { assert.equal(typeof text, 'string', where); assert.ok(!/[{}]|undefined|NaN|^passport\.|journey\.stage\./.test(text), `${where}: "${text}"`); };
for (const lang of ['en', 'ko']) {
  test(`${lang}: 모든 스탬프와 배지에 글자가 있다 (네 픽스처 · 순위 포함)`, () => {
    const { createApp, parseParams } = appModule;
    const warnings = [], original = console.warn;
    console.warn = (...args) => warnings.push(args.join(' '));
    try {
      for (const name of FIXTURES) {
        const app = createApp({ payload: load(name), params: parseParams(`#lang=${lang}`), env: { languages: ['en-US'], timeZone: 'Asia/Seoul' } });
        const approx = historyIncomplete(app.model);
        for (const s of buildStamps(app.journey)) {
          for (const flag of [approx, !approx]) {
            const text = stampText(app, s, { approx: flag }), where = `${name} ${s.id} (${s.state})`;
            for (const part of Object.values(text)) clean(part, where);
            assert.ok(text.name.length > 0, where);
            if (s.state === 'reached') { assert.ok(text.sr.includes(app.fmt.date(s.date)), where); assert.equal(text.detail, app.fmt.date(s.date)); }
            if (s.state === 'next') { assert.ok(text.detail.length > 0 && text.extra.length > 0 && text.sr.length > 0, where); assert.equal(text.name, stageName(app, s.stage)); }
            if (s.state === 'locked') { assert.ok(text.sr.length > text.name.length, where); assert.equal(text.name, app.fmt.distance(s.stage.m, { digits: s.stage.digits }), '잠긴 스탬프는 이름 대신 거리만 보인다'); }
          }
        }
        const ranks = [null, { top: 0.03, lo: 0.01, hi: 0.08, basis: 'prior', participants: 0 }, { top: 0.4, lo: 0.3, hi: 0.5, basis: 'blend', participants: 80 }, { top: 0.0004, lo: 0.0002, hi: 0.0009, basis: 'empirical', participants: 9000 }, { top: 0.8, lo: 0.7, hi: 0.9, basis: 'later-basis', participants: 1 }];
        for (const rank of ranks) {
          for (const b of evaluateBadges(app.model, app.journey, { rank })) {
            const text = badgeText(app, b, { approx }), where = `${name} ${b.id}`;
            for (const part of Object.values(text)) clean(part, where);
            assert.ok(text.name.length > 0 && text.value.length > 0, `${where}: 이름과 값`);
            assert.ok(text.tier.length > 0 || b.tiers.length === 1, `${where}: 단계 줄`);
            assert.ok(text.next.length > 0 || b.tiers.length === 1 || (b.closed && b.earned), `${where}: 다음 단계 줄`);
            assert.equal(text.gold.length > 0, b.gold, where);
            if (b.id === 'rank') { assert.ok(text.detail.length > 0, '순위는 언제나 구간과 함께'); assert.ok(text.note.length > 0, '순위는 근거를 밝힌다'); }
            if (b.earned && b.date && b.id !== 'first') assert.ok(text.date.includes(app.fmt.date(b.date)), where);
            if (!b.earned) assert.equal(text.date, '');
          }
        }
        // 기간을 고른 모델과 빈 모델
        app.settings.set('period', app.periods.at(-1));
        for (const b of evaluateBadges(app.model, app.journey)) for (const part of Object.values(badgeText(app, b))) clean(part, `${name} 기간 ${b.id}`);
        clean(tokensText(app, 1), 'tokens'); clean(tokensText(app, 2.77e9, true), 'tokens');
      }
      const empty = createApp({ payload: { today: '2026-12-23', days: {} }, params: parseParams(`#lang=${lang}`), env: { languages: ['en-US'] } });
      for (const s of buildStamps(empty.journey)) for (const part of Object.values(stampText(empty, s))) clean(part, `빈 데이터 ${s.id}`);
      for (const b of evaluateBadges(empty.model, empty.journey)) { const text = badgeText(empty, b); for (const part of Object.values(text)) clean(part, `빈 데이터 ${b.id}`); assert.ok(text.name.length > 0 && text.tier.length > 0 && text.next.length > 0); }
      // 사다리에 나중에 생긴 단계: 문자열이 없으면 거리로 대신한다
      assert.equal(stageName(empty, { id: 'stage-added-later', m: 5e6, labelKey: 'journey.stage.stage-added-later' }), empty.fmt.distance(5e6, { long: true }));
      for (const rule of BADGE_RULES) assert.ok(empty.t.has(`passport.badge.${rule.id}.name`), `passport.badge.${rule.id}.name`);
    } finally { console.warn = original; }
    assert.deepEqual(warnings, [], '번역 경고가 없어야 한다');
  });
}
test('글자: 소설 한 권이 안 되면 낱말 수로, 묶어 센 에이전트는 까닭을 밝히고, 기간 안내문이 있다', () => {
  const { createApp, parseParams } = appModule;
  for (const lang of ['en', 'ko']) {
    const app = createApp({ payload: load('huge'), params: parseParams(`#lang=${lang}`), env: { languages: ['en-US'] } });
    const list = (model, info) => evaluateBadges(model, null, { agentInfo: info });
    const agents = badge(list(app.model, app.payload.agentInfo), 'agents');
    assert.ok(agents.extra.routes > agents.value, 'huge 픽스처에는 같은 도구의 다른 경로가 있다');
    const detail = badgeText(app, agents).detail;
    assert.ok(detail.includes(app.fmt.full(agents.extra.routes)), detail);
    assert.ok(badgeText(app, agents).value.includes(app.fmt.full(agents.value)));
    assert.equal(badgeText(app, badge(list(app.model, null), 'agents')).detail, '', '묶인 것이 없으면 덧붙이지 않는다');
    // 출력 1,200 토큰 = 900 낱말 = 소설 0.01 권
    const small = badge(evaluateBadges(run([day('2026-01-01', 'a', 'x', { i: 0, o: 1200 })])), 'author');
    const words = badgeText(app, small).value;
    assert.ok(words.includes(app.fmt.approx(900, 2)) && !words.includes('0.01') && !words.includes('0,01'), words);
    assert.notEqual(words, badgeText(app, badge(evaluateBadges(run([day('2026-01-01', 'a', 'x', { i: 0, o: 240000 })])), 'author')).value);
    const one = badgeText(app, badge(evaluateBadges(run([day('2026-01-01', 'a', 'x', { i: 1 })])), 'bigDay')).value;
    assert.ok(one.includes(app.fmt.compact(1)) && !/[{}]/.test(one), one);
    for (const key of ['passport.cover.eyebrow.period', 'passport.period.note']) {
      const text = app.t(key, { year: app.fmt.year('2025') });
      assert.ok(text.includes(app.fmt.year('2025')) && !/[{}]/.test(text), `${key}: ${text}`);
    }
    assert.ok(!/first stamp|첫 스탬프/.test(app.t('passport.empty')), '첫 스탬프는 토큰 100개부터다: 첫 토큰이 스탬프를 준다고 말하지 않는다');
  }
});
test('오래된 기록이 지워졌을 수 있으면 날짜를 "늦어도 그날"로 말한다', () => {
  const { createApp, parseParams } = appModule;
  assert.equal(historyIncomplete(buildModel(load('tiny'))), false);
  assert.equal(historyIncomplete(buildModel(load('medium'))), true);
  assert.equal(historyIncomplete(buildModel({ today: '2026-12-23', days: {} })), false);
  const app = createApp({ payload: load('medium'), params: parseParams('#lang=en'), env: { languages: ['en-US'] } });
  const first = buildStamps(app.journey)[0];
  assert.match(stampText(app, first, { approx: true }).sr, /^Reached by /);
  assert.match(stampText(app, first, { approx: false }).sr, /^Reached on /);
  const streak = badge(evaluateBadges(app.model, app.journey), 'streak');
  assert.match(badgeText(app, streak, { approx: true }).date, /^Earned by /);
  assert.match(badgeText(app, streak).date, /^Earned on /);
});

test('기간이 끝나기 전에 닿을 수 없는 목표는 권하지 않는다', () => {
  const row = [{ m: 'claude-opus-5-5', i: 1000, o: 10, w: 0, r: 0, c: 0 }];
  const span = (from, count) => Object.fromEntries(Array.from({ length: count }, (_, i) => [new Date(Date.parse(`${from}T00:00:00Z`) + i * 864e5).toISOString().slice(0, 10), { claude: row }]));
  const at = (today, days) => evaluateBadges(buildModel({ year: '2026', today, days }, { from: '2026-01-01', to: '2026-12-31' }), null, { whole: true });
  // 11월 24일부터 12월 24일까지 날마다 (31일 · 두 달 · 주말 네 번), 7일 남음
  let list = at('2026-12-24', span('2026-11-24', 31));
  const months = badge(list, 'months');
  assert.deepEqual([months.value, months.earned, months.closed, months.next, months.missing], [2, false, true, 3, 0]); // 조건은 알리되 "1개월 남음" 이라고 하지 않는다
  const weekend = badge(list, 'weekend');
  assert.deepEqual([weekend.value, weekend.earned, weekend.closed, weekend.next], [4, true, true, null]);
  assert.deepEqual([badge(list, 'streak').closed, badge(list, 'streak').next], [true, null]); // 31 + 7 < 60
  assert.equal(badge(list, 'bigDay').closed, false);
  // 닿을 수 있으면 그대로 권한다: 24일째, 7일 뒤면 31일
  list = at('2026-12-24', span('2026-12-01', 24));
  assert.deepEqual([badge(list, 'streak').next, badge(list, 'streak').missing, badge(list, 'streak').closed], [30, 6, false]);
  // 오늘 아직 쓰지 않았으면 오늘도 남은 날이다
  list = at('2026-12-25', span('2026-12-02', 23));
  assert.deepEqual([badge(list, 'streak').value, badge(list, 'streak').next, badge(list, 'streak').closed], [23, 30, false]);
  // 해가 끝났다: 어느 배지도 더 오르지 않는다
  list = at('2027-02-01', span('2026-12-01', 24));
  assert.ok(list.every((b) => b.next === null || !b.earned) && list.every((b) => b.missing === 0));
  // 기간이 없으면 전과 같다
  assert.ok(evaluateBadges(buildModel(load('medium'))).every((b) => !b.closed));
});
