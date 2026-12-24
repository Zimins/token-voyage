// 습관·기록 배지 규칙 (순수 함수, 테스트 대상). 화면·글자와 무관하다: 글자는 badges.text.js, 그림은 badges.art.js.
// 데이터에는 날짜만 있고 시각이 없다 → 시간대 배지(올빼미·아침형)는 증명할 수 없으므로 만들지 않는다.
//
// evaluateBadges(model, journey, { rank, agentInfo, whole }) → 배지 목록 (규칙 순서 그대로).
//   rank      app.rank?.stats (동의한 사람의 실제 랭킹 통계) 또는 null
//   agentInfo payload.agentInfo (없어도 된다). 같은 도구를 다른 경로로 쓴 것(claude 와 claude-cowork)은 family 로 묶어 에이전트 하나로 센다.
// "토큰을 쓴 날"만 센다: 비용만 적히고 토큰이 0 인 날은 날 수 · 연속 · 첫 토큰에서 뺀다.
//   { id, unit, tiers, tier, value, earned, gold, date, next, progress, missing, nextDate, estimate, extra }
//     tiers    단계 기준값들 (쉬운 것부터)            tier     넘은 단계 수 (0 = 아직)
//     value    잰 값 (unit 단위)                      unit     'day' | 'month' | 'year' | 'count' | 'token' | 'share' | 'novel' | 'top'
//     date     지금 단계를 얻은 날 (YYYY-MM-DD). 알 수 없는 규칙(비율처럼 오르내리는 값)은 null
//     next     다음 단계의 기준값 (맨 위 단계면 null)  progress 다음 단계까지 0..1 (맨 위 단계면 1)
//     missing  다음 단계까지 모자란 양 (unit 단위)     nextDate 다음 단계를 얻게 될 날 (기념일만. 그 밖에는 null)
//     gold     금색 변형. 참여자의 실제 자료가 섞인 순위(basis 'blend' · 'empirical')이고, 그 불확실 구간 전체가 상위 10% 안일 때만 true.
//              공개 수치만으로 어림한 순위(basis 'prior')는 금색이 될 수 없다 (공유 카드도 같다)
//     closed   기간이 끝나기 전에는 다음 단계에 닿을 수 없다. 이미 얻은 배지는 next 가 null 이 되고, 아직 얻지 못한 배지는 조건만 남고 missing 이 0 이다
//     estimate 어림값에 기댄 배지 (소설 환산, 추정 순위)  extra  규칙마다 덧붙이는 값
//   whole     리포트의 가장 넓은 기간을 보고 있는가. 주지 않으면 기간이 없는 모델일 때 참이다. 한 해만 담은 리포트에서는 그 해가 가장 넓은 기간이다.
// 기간이 있는 모델(model.from / to)에서는 '첫 토큰' · '기념일' 을 내지 않는다: 그 기간의 첫날은 첫 토큰이 아니다. 그 기간 안에서 닿을 수 없는 단계(1년에 24달)도 뺀다.
// '순위' 는 고른 기간의 값이 아니므로, 리포트보다 좁은 기간을 골랐을 때만 내지 않는다.
import { FACTS } from '../data/facts.js';
import { daysBetween, daysInMonth } from '../model.js';
import { familyOf } from '../data/tools.js';
import { percentView } from '../rank/view.js';

const dayNumber = (iso) => Math.round(Date.UTC(+iso.slice(0, 4), +iso.slice(5, 7) - 1, +iso.slice(8, 10)) / 864e5);
// 그 날짜가 속한 주말의 번호(토요일의 날짜 번호). 평일이면 -1. 1970-01-01 은 목요일이다.
export function weekendOf(iso) {
  const n = dayNumber(iso), dow = (((n + 4) % 7) + 7) % 7; // 0 = 일요일
  return dow === 6 ? n : dow === 0 ? n - 1 : -1;
}
const isLeap = (y) => (y % 4 === 0 && y % 100 !== 0) || y % 400 === 0;
// n 년 뒤의 같은 날. 2월 29일은 평년에 2월 28일로 친다.
export function addYears(iso, n) {
  const y = +iso.slice(0, 4) + n, md = iso.slice(5);
  return `${String(y).padStart(4, '0')}-${md === '02-29' && !isLeap(y) ? '02-28' : md}`;
}

// 날짜순으로 하루씩 먹이면 "그날까지의 값"을 돌려주는 누적기들. 값은 줄어들지 않는다 → 기준값을 처음 넘은 날을 알 수 있다.
const RUNNING = {
  streak: () => { let prev = null, run = 0, best = 0; return (d) => { run = prev !== null && daysBetween(prev, d.date) === 1 ? run + 1 : 1; prev = d.date; if (run > best) best = run; return best; }; },
  activeDays: () => { let n = 0; return () => ++n; },
  months: () => { let n = 0, last = ''; return (d) => { if (d.month !== last) { last = d.month; n++; } return n; }; },
  weekends: () => { let n = 0, last = -1; return (d) => { const w = weekendOf(d.date); if (w !== -1 && w !== last) { last = w; n++; } return n; }; },
  bigDay: () => { let best = 0; return (d) => { if (d.total > best) best = d.total; return best; }; },
  output: () => { let sum = 0; return (d) => (sum += d.o); },
  models: () => { const seen = new Set(); return (d) => { for (const m of d.models) if (m.total > 0) seen.add(m.model); return seen.size; }; },
  agents: (family) => { const seen = new Set(); return (d) => { for (const a in d.byAgent) if (d.byAgent[a].total > 0) seen.add(family(a)); return seen.size; }; },
};
// 누적기를 끝까지 돌린 값과, 기준값을 처음 넘은 날을 찾는 함수. convert 는 누적값의 단위 환산.
const same = (x) => x;
function running(days, name, convert = same, arg = undefined) {
  const step = RUNNING[name](arg);
  let value = 0;
  for (const d of days) value = step(d);
  return {
    value: convert(value),
    dateAt(threshold) { const again = RUNNING[name](arg); for (const d of days) if (convert(again(d)) >= threshold) return d.date; return null; },
  };
}

const novels = (outputTokens) => (outputTokens * FACTS.wordsPerToken.value) / FACTS.wordsPerNovel.value; // 곱한 뒤 나눈다: 경계값이 딱 떨어진다
export const BIG_DAY_METRES = [1e2, 1e3, 1e4, 1e5, 1e6, 1e7, 1e8, 1e9, 1e10]; // 하루에 찍은 줄의 길이: 100 m … 1천만 km
const REAL_BASIS = ['blend', 'empirical'];
export const GOLD_TOP = 0.1; // 상위 10% 안이면 금색. 어림값의 구간(hi)까지 모두 그 안이어야 한다: "아마 10% 안" 으로는 금색을 주지 않는다.

export const rankIsGold = (rank) => Boolean(rank) && REAL_BASIS.includes(rank.basis) && Math.max(rank.top, rank.lo ?? 0, rank.hi ?? 1) <= GOLD_TOP; // 요약 카드도 이 규칙을 쓴다

// 규칙. measure(ctx) → { value, dateAt?(기준값), extra?, finish?(결과) }.  ctx = { model, journey, rank, days(토큰을 쓴 날들), first(첫 토큰 날), family(id) }
//   scope 'all' 은 전체 기록이 있어야 말이 되는 규칙, 'report' 는 가장 넓은 기간에서만 내는 규칙. most(날 수) 는 그만큼의 기간에서 나올 수 있는 가장 큰 값.
//   scale 'log' 는 진행률을 로그 눈금으로 잰다(자릿수로 오르는 값). lower 는 값이 작을수록 좋은 규칙(상위 비율).
export const BADGE_RULES = [
  {
    // 전 세계 순위. 랭킹 통계가 있을 때만 생기고, 금색은 여기서만 나온다. 순위는 고른 기간과 무관한 값이라 리포트보다 좁은 기간을 고르면 내지 않는다.
    id: 'rank', unit: 'top', scale: 'log', lower: true, scope: 'report', tiers: [0.5, 0.25, 0.1, 0.05, 0.01], // 화면의 순위는 1% 에서 멈춘다(rank/view.js): 더 높은 단계는 증명할 수 없다
    when: ({ rank }) => percentView(rank) !== null && rank.top > 0 && rank.top <= 1,
    measure: ({ rank, place = percentView(rank) }) => ({
      value: place.top, // 화면에 적는 바로 그 숫자로 단계를 정한다
      extra: { place, basis: rank.basis, participants: rank.participants },
      finish(b) { b.gold = b.earned && rankIsGold(rank); b.estimate = rank.basis !== 'empirical'; },
    }),
  },
  {
    id: 'first', unit: 'count', scope: 'all', tiers: [1],
    measure: ({ first }) => ({ value: first ? 1 : 0, dateAt: () => first }),
  },
  {
    // 첫 토큰 기념일: 햇수. 얻은 날과 다음에 얻을 날을 모두 알 수 있다.
    id: 'anniversary', unit: 'year', scope: 'all', tiers: [1, 2, 3, 5, 10],
    measure({ model, first }) {
      const today = model.today ?? model.lastDate;
      if (!first || !today || today < first) return { value: 0, extra: { days: null } };
      let years = 0;
      while (years < 200 && addYears(first, years + 1) <= today) years++;
      return {
        value: years, extra: { days: daysBetween(first, today) }, dateAt: (n) => addYears(first, n),
        finish(b) {
          if (b.next === null) return;
          const from = b.tier > 0 ? addYears(first, b.tiers[b.tier - 1]) : first;
          b.nextDate = addYears(first, b.next);
          b.missing = Math.max(0, daysBetween(today, b.nextDate)); // 남은 날 수
          b.progress = clamp01(daysBetween(from, today) / Math.max(1, daysBetween(from, b.nextDate)));
        },
      };
    },
  },
  { id: 'streak', unit: 'day', open: 'streak', most: (n) => n, tiers: [3, 7, 14, 30, 60, 100, 365], measure: ({ days }) => running(days, 'streak') },
  { id: 'activeDays', unit: 'day', open: 'activeDays', most: (n) => n, tiers: [7, 30, 100, 200, 365, 730, 1000], measure: ({ days }) => running(days, 'activeDays') },
  { id: 'months', unit: 'month', open: 'months', most: (n) => Math.ceil(n / 31), tiers: [3, 6, 12, 24, 36, 60], measure: ({ days }) => running(days, 'months') },
  { id: 'weekend', unit: 'count', open: 'weekends', most: (n) => Math.ceil(n / 7), tiers: [4, 12, 26, 52, 104], measure: ({ days }) => running(days, 'weekends') },
  {
    // 가장 바빴던 하루: 그날 찍은 줄의 길이로 단계를 나눈다.
    id: 'bigDay', unit: 'token', scale: 'log',
    tiers: () => BIG_DAY_METRES.map((m) => Math.round(m / FACTS.metresPerToken.value)),
    measure({ days }) {
      const m = running(days, 'bigDay');
      m.extra = { recordDate: m.value > 0 ? m.dateAt(m.value) : null, metres: m.value * FACTS.metresPerToken.value }; // 기록을 세운 날 = 그 값에 처음 닿은 날
      return m;
    },
  },
  {
    // 출력 토큰을 소설 권수로 (어림: 토큰당 낱말 수 × 소설 한 권의 낱말 수)
    id: 'author', unit: 'novel', scale: 'log', estimate: true, tiers: [1, 10, 100, 1e3, 1e4, 1e5],
    measure: ({ days }) => running(days, 'output', novels),
  },
  {
    // 캐시에서 다시 읽은 토큰의 비율. 오르내리는 값이라 "얻은 날"은 없다.
    id: 'cache', unit: 'share', tiers: [0.5, 0.75, 0.9, 0.95],
    measure: ({ model }) => ({ value: model.totals.total > 0 ? model.totals.r / model.totals.total : 0 }),
  },
  { id: 'models', unit: 'count', tiers: [2, 3, 5, 10, 20, 40], measure: ({ days }) => running(days, 'models') },
  {
    // 서로 다른 도구의 수. 같은 도구의 다른 경로(Cowork · Multica …)는 하나로 센다. extra.routes = 경로까지 따로 센 수.
    id: 'agents', unit: 'count', tiers: [2, 3, 5, 8, 12],
    measure({ days, family }) { const m = running(days, 'agents', same, family); m.extra = { routes: running(days, 'agents', same, same).value }; return m; },
  },
];

const clamp01 = (x) => (x > 1 ? 1 : x > 0 ? x : 0);

// 기간의 끝까지 남은 날들(오늘 아직 쓰지 않았으면 오늘부터). 날마다 쓴다고 치고 누적기에 이어 먹이면 닿을 수 있는 가장 큰 값이 나온다.
function daysAhead(model, days) {
  const today = model.today ?? model.lastDate, out = [];
  if (!model.to || !today) return null;
  const last = days.at(-1)?.date ?? '';
  let month = today.slice(0, 7), day = +today.slice(8, 10) + (last >= today ? 1 : 0);
  for (;; day++) {
    if (day > daysInMonth(month)) { day = 1; month = +month.slice(5) < 12 ? `${month.slice(0, 5)}${String(+month.slice(5) + 1).padStart(2, '0')}` : `${+month.slice(0, 4) + 1}-01`; }
    const date = `${month}-${String(day).padStart(2, '0')}`;
    if (date > model.to) break;
    out.push({ date, month, total: 1 });
  }
  return out;
}

export function evaluateBadges(model, journey = null, { rank = null, agentInfo = null, whole = !(model.from || model.to) } = {}) {
  const days = model.days.every((d) => d.total > 0) ? model.days : model.days.filter((d) => d.total > 0);
  const ctx = { model, journey, rank, days, first: days[0]?.date ?? null, family: familyOf(agentInfo) };
  const limited = Boolean(model.from || model.to);
  const span = model.from && model.to ? daysBetween(model.from, model.to) + 1 : Infinity;
  const ahead = daysAhead(model, days);
  const out = [];
  for (const rule of BADGE_RULES) {
    if ((rule.scope === 'all' && limited) || (rule.scope === 'report' && !whole)) continue;
    if (rule.when && !rule.when(ctx)) continue;
    const tiers = (typeof rule.tiers === 'function' ? rule.tiers(ctx) : rule.tiers).filter((t) => !rule.most || t <= rule.most(span));
    const m = rule.measure(ctx);
    const value = Number.isFinite(m.value) ? m.value : 0;
    const passed = (t) => (rule.lower ? value <= t : value >= t);
    let tier = 0;
    while (tier < tiers.length && passed(tiers[tier])) tier++;
    const next = tier < tiers.length ? tiers[tier] : null;
    let progress = 1, missing = 0;
    if (next !== null) {
      if (rule.lower) {
        const from = tier > 0 ? tiers[tier - 1] : 1;
        progress = clamp01(Math.log(from / value) / Math.log(from / next));
      } else if (rule.scale === 'log') {
        const from = tier > 0 ? tiers[tier - 1] : next / 10; // 첫 단계 전에는 한 자릿수 아래에서부터 잰다
        progress = value > 0 ? clamp01(Math.log(value / from) / Math.log(next / from)) : 0;
        missing = Math.max(0, next - value);
      } else {
        const from = tier > 0 ? tiers[tier - 1] : 0;
        progress = clamp01((value - from) / (next - from));
        missing = Math.max(0, next - value);
      }
    }
    const badge = {
      id: rule.id, unit: rule.unit, tiers, tier, value, earned: tier > 0, gold: false,
      date: tier > 0 && m.dateAt ? m.dateAt(tiers[tier - 1]) ?? null : null,
      next, progress, missing, nextDate: null, closed: false,
      estimate: Boolean(rule.estimate), extra: m.extra ?? null,
    };
    m.finish?.(badge);
    if (ahead && next !== null && !rule.lower) { // 순위는 남은 날과 관계없다
      const possible = rule.open ? running([...days, ...ahead], rule.open).value : ahead.length ? Infinity : value;
      if (possible < next) { badge.closed = true; badge.missing = 0; if (badge.earned) badge.next = null; }
    }
    if (!rank) badge.gold = false; // 금색은 실제 랭킹 데이터가 있을 때만
    out.push(badge);
  }
  return out;
}
