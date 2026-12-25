// 데이터 패널의 계산(화면 없음): 계열 배정 · 눈금 · 모델 순위와 사용 기간 · 지난달 대비 · CSV · 집계 범위.
// 입력은 buildModel 의 결과(app.model)뿐이다. payload 를 다시 집계하지 않는다. Node 에서 테스트한다(tools/data.test.mjs).
export { OTHER, agentSeries as buildSeries } from '../../util/color.js'; // 계열과 색은 모든 화면이 함께 쓴다 (app.series)

export const METRICS = ['all', 'fresh', 'cost'];   // 전체 토큰 · 캐시 읽기 제외 · API 환산 비용
export const TYPES = ['i', 'o', 'w', 'r', 'x'];     // 입력 · 출력 · 캐시 쓰기 · 캐시 읽기 · 분류 안 됨
const SUM_KEYS = [...TYPES, 'cost', 'total'];

export const metricValue = (x, metric) => (!x ? 0 : metric === 'cost' ? x.cost : metric === 'fresh' ? x.total - x.r : x.total);
export const pairKey = (agent, model) => `${agent}\n${model}`;
export const zero = () => ({ i: 0, o: 0, w: 0, r: 0, x: 0, cost: 0, total: 0 });
export function addInto(into, x) { if (x) for (const k of SUM_KEYS) into[k] += x[k] || 0; return into; }

// 에이전트별 합계(byAgent) → 켜져 있는 계열별 값. 순서는 계열 순서(= 쌓는 순서, 아래부터).
export function stackOf(byAgent, seriesList, metric, off = null) {
  const out = [];
  for (const s of seriesList) {
    if (off?.has(s.id)) continue;
    let value = 0;
    for (const agent of s.agents) value += metricValue(byAgent?.[agent], metric);
    out.push({ id: s.id, color: s.color, value });
  }
  return out;
}
// 켜져 있는 에이전트만 더한 합계
export function sumAgents(byAgent, isOn) {
  const sum = zero();
  for (const [agent, v] of Object.entries(byAgent ?? {})) if (isOn(agent)) addInto(sum, v);
  return sum;
}

// ── 비용이 얼마나 다 셈해졌나. 토큰은 있는데 가격이 없는 기록이 있다: 그것을 $0 이라고 적으면 거짓이 된다.
//   'full' 다 셈했다 · 'lower' 가격 없는 기록이 섞여 있어 하한이다 · 'none' 가격이 하나도 없다 · 'empty' 쓴 것이 없다
// rows: [{ agent, total, cost }] · isPartial(agent): 수집기가 가격 없는 기록이 섞였다고 알린 에이전트 (agentInfo.costPartial)
export function priceState(rows, isPartial = () => false) {
  let tokens = 0, cost = 0, gap = false;
  for (const r of rows) { tokens += r.total; cost += r.cost; if (r.total > 0 && (isPartial(r.agent) || !(r.cost > 0))) gap = true; }
  return cost > 0 ? (gap ? 'lower' : 'full') : tokens > 0 ? 'none' : 'empty';
}
export const agentRows = (byAgent, agents = Object.keys(byAgent ?? {})) => agents.filter((a) => byAgent?.[a]).map((a) => ({ agent: a, total: byAgent[a].total, cost: byAgent[a].cost }));
// 여러 합계를 더한 것의 상태
export function joinPrice(states) {
  const used = states.filter((s) => s !== 'empty');
  if (!used.length) return 'empty';
  return used.every((s) => s === 'none') ? 'none' : used.every((s) => s === 'full') ? 'full' : 'lower';
}

// 세로축 눈금: 0 부터 꼭대기까지 깔끔한 간격 3~5칸. whole 이면 1 보다 잘게 나누지 않는다(토큰).
export function niceScale(peak, { whole = true } = {}) {
  if (!(peak > 0)) return { max: 1, step: 1, ticks: [0] };
  const raw = peak / 4, pow = 10 ** Math.floor(Math.log10(raw));
  let step = (whole && pow < 10 ? [1, 2, 5, 10] : [1, 2, 2.5, 5, 10]).map((m) => m * pow).find((s) => s >= raw * (1 - 1e-9)) ?? 10 * pow;
  if (whole && step < 1) step = 1;
  const count = Math.max(1, Math.ceil(peak / step - 1e-9));
  return { max: count * step, step, ticks: Array.from({ length: count + 1 }, (_, n) => n * step) };
}

// (에이전트, 모델)마다 처음·마지막으로 쓴 날과 쓴 날 수. days 는 model.days 또는 한 달의 days.
export function modelSpans(days) {
  const spans = new Map();
  for (const day of days) {
    for (const m of day.models) {
      const key = pairKey(m.agent, m.model), hit = spans.get(key);
      if (!hit) spans.set(key, { first: day.date, last: day.date, days: 1 });
      else if (hit.last !== day.date) { hit.last = day.date; hit.days++; }
    }
  }
  return spans;
}
// 에이전트마다 쓴 날 수 (한 달 범위에서는 모델의 agents 에 없으므로 날에서 센다)
export function agentDays(days) {
  const count = new Map();
  for (const day of days) for (const agent of Object.keys(day.byAgent)) count.set(agent, (count.get(agent) ?? 0) + 1);
  return count;
}

// 모델 순위: 값이 큰 순. share 는 켜져 있는 것들의 합에 대한 비율(0..1).
export function rankModels(models, metric, isOn, spans = null) {
  const rows = models.filter((m) => isOn(m.agent)).map((m) => ({ agent: m.agent, model: m.model, value: metricValue(m, metric), tokens: m.total, cost: m.cost, span: spans?.get(pairKey(m.agent, m.model)) ?? null }));
  const total = rows.reduce((n, r) => n + r.value, 0);
  rows.sort((a, b) => b.value - a.value || b.tokens - a.tokens || a.model.localeCompare(b.model) || a.agent.localeCompare(b.agent));
  for (const r of rows) r.share = total > 0 ? r.value / total : 0;
  return { rows: rows.filter((r) => r.value > 0 || r.tokens > 0 || r.cost > 0), total };
}
// 모델 이름으로 묶은 순위: 같은 모델을 여러 에이전트로 썼으면 한 줄로 합친다(쌍마다 따로 세면 그 모델의 몫이 실제보다 작아 보인다).
// agents 는 그 모델을 돌린 에이전트들(큰 순, share 는 전체에 대한 몫). 처음·마지막 날은 모든 에이전트에 걸친 것이다.
// isPartial 을 주면 줄마다 비용의 상태(price)를 붙인다 (priceState)
export function rankByName(models, metric, isOn, spans = null, isPartial = null) {
  const pairs = rankModels(models, metric, isOn, spans);
  const byName = new Map();
  for (const p of pairs.rows) {
    const row = byName.get(p.model) ?? byName.set(p.model, { model: p.model, value: 0, tokens: 0, share: 0, agents: [], span: null }).get(p.model);
    row.value += p.value; row.tokens += p.tokens;
    row.agents.push({ agent: p.agent, value: p.value, share: p.share });
    if (p.span) row.span = row.span ? { first: p.span.first < row.span.first ? p.span.first : row.span.first, last: p.span.last > row.span.last ? p.span.last : row.span.last } : { first: p.span.first, last: p.span.last };
  }
  const rows = [...byName.values()];
  if (isPartial) for (const r of rows) r.price = priceState(models.filter((m) => m.model === r.model && isOn(m.agent)).map((m) => ({ agent: m.agent, total: m.total, cost: m.cost })), isPartial);
  for (const r of rows) r.share = pairs.total > 0 ? r.value / pairs.total : 0;
  rows.sort((a, b) => b.value - a.value || b.tokens - a.tokens || a.model.localeCompare(b.model));
  return { rows, total: pairs.total };
}

// 지난달과 견주기. 두 배 이상이면 배수로, 아니면 증감 비율로 말한다.
export function monthDelta(now, before) {
  if (!(before > 0)) return { kind: 'none', ratio: 0 };
  if (now >= before * 2) return { kind: 'times', ratio: now / before };
  const change = now / before - 1;
  if (Math.abs(change) < 0.005) return { kind: 'same', ratio: 0 };
  return { kind: change > 0 ? 'up' : 'down', ratio: Math.abs(change) };
}

// 아직 끝나지 않은 달은 지난달 전체와 견주지 않는다: 한 달을 스무날과 견주면 늘어난 것도 줄어 보인다. 오늘까지와 같은 날수만 더한다.
export function sameDays(month, today) {
  const day = Number(today.slice(8, 10));
  return { n: day, days: month.days.filter((d) => Number(d.date.slice(8, 10)) <= day) };
}

// ── CSV (RFC 4180). 열 이름은 번역하지 않는 식별자다: 어느 언어로 내려받아도 같은 파일이 나온다.
export const CSV_HEAD = ['agent', 'model', 'input_tokens', 'output_tokens', 'cache_write_tokens', 'cache_read_tokens', 'unclassified_tokens', 'total_tokens', 'cost_usd'];
// 글자 칸: 따옴표·쉼표·줄바꿈은 감싸고, 스프레드시트가 수식으로 읽을 첫 글자(= + - @ 탭 CR)는 작은따옴표로 막는다.
export function csvCell(value) {
  if (typeof value === 'number') return Number.isFinite(value) ? String(value) : '';
  let text = String(value ?? '');
  if (/^[=+\-@\t\r]/.test(text)) text = `'${text}`;
  return /[",\r\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}
// 떠 있는 소수 꼬리(1582.0661999999988)를 정리한다. 토큰은 있는데 가격이 없으면 빈칸이다: 0 이라고 적으면 공짜였다는 뜻이 된다 (화면은 "가격 없음")
const csvCost = (m) => (m.total > 0 && !(m.cost > 0) ? '' : Number((m.cost || 0).toFixed(6)));
const csvRow = (first, m) => [first, m.agent, m.model, m.i, m.o, m.w, m.r, m.x, m.total, csvCost(m)];
function toCsv(first, rows) {
  return `${[[first, ...CSV_HEAD], ...rows].map((cells) => cells.map(csvCell).join(',')).join('\r\n')}\r\n`;
}
// 한 줄 = 달(또는 날) × 에이전트 × 모델. 합치면 화면의 표가 된다.
export function monthlyCsv(model, isOn = () => true) {
  return toCsv('month', model.months.flatMap((month) => month.models.filter((m) => isOn(m.agent)).map((m) => csvRow(month.key, m))));
}
export function dailyCsv(model, isOn = () => true) {
  return toCsv('date', model.days.flatMap((day) => day.models.filter((m) => isOn(m.agent)).map((m) => csvRow(day.date, m))));
}

// ── 집계 범위: 수집기가 남긴 sources · coverage · agentInfo 를 화면에 쓸 묶음으로 (셋 다 없을 수 있다).
const FEEDS_COVERAGE = ['cursor', 'unmeasured']; // 숫자를 합계에 넣지 않고 coverage 만 채우는 소스
export function coverageGroups(payload, model) {
  const sources = Array.isArray(payload?.sources) ? payload.sources.filter((s) => s && typeof s.id === 'string') : null;
  const coverage = Array.isArray(payload?.coverage) ? payload.coverage.filter((c) => c && typeof c.id === 'string') : null;
  const info = payload?.agentInfo ?? {};
  return {
    known: Boolean(sources || coverage),
    // 통계 파일은 읽었어도 채운 날이 없으면 "센 곳"에 올리지 않는다.
    counted: (sources ?? []).filter((s) => s.status === 'ok' && !FEEDS_COVERAGE.includes(s.id) && (s.id !== 'claude-stats' || payload?.claudeStats)).map((s) => ({ id: s.id })),
    failed: (sources ?? []).filter((s) => s.status === 'error').map((s) => ({ id: s.id })),
    skipped: (sources ?? []).filter((s) => s.status === 'skipped').map((s) => ({ id: s.id, reason: s.reason ?? null })),
    partial: (coverage ?? []).filter((c) => c.status === 'partial').map((c) => ({ id: c.id, tokens: c.tokens > 0 ? c.tokens : null, from: c.from ?? null, to: c.to ?? null })),
    unavailable: (coverage ?? []).filter((c) => c.status === 'unavailable').map((c) => ({ id: c.id })),
    costPartial: (model?.agents ?? []).filter((a) => info[a.id]?.costPartial).map((a) => a.id),
  };
}
