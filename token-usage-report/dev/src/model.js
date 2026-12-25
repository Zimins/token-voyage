// 리포트 데이터(payload)를 화면에서 쓰는 형태로 정리한다. 화면·3D와 무관한 순수 계산만 둔다.
// payload.days = { 'YYYY-MM-DD': { agent: [{ m, i, o, w, r, c, x? }] } }
//   i 입력, o 출력, w 캐시 쓰기, r 캐시 읽기, x 분류되지 않은 토큰, c API 환산 비용(USD)

export const tokensOf = (x) => x.i + x.o + x.w + x.r + (x.x || 0);
const add = (into, x) => { into.i += x.i; into.o += x.o; into.w += x.w; into.r += x.r; into.x += x.x || 0; into.cost += x.c || 0; into.total += tokensOf(x); return into; };
// 에이전트 이름이 'constructor' 같은 낱말이어도 물려받은 속성에 더하지 않는다
const slot = (map, key) => (Object.hasOwn(map, key) ? map[key] : (map[key] = zero()));
const zero = () => ({ i: 0, o: 0, w: 0, r: 0, x: 0, cost: 0, total: 0 });
const dayNumber = (iso) => Math.round(Date.UTC(+iso.slice(0, 4), +iso.slice(5, 7) - 1, +iso.slice(8, 10)) / 864e5);
export const daysBetween = (a, b) => dayNumber(b) - dayNumber(a);
export const daysInMonth = (key) => new Date(Date.UTC(+key.slice(0, 4), +key.slice(5, 7), 0)).getUTCDate();

// from / to (YYYY-MM-DD, 양 끝 포함)를 주면 그 기간의 기록만으로 모델을 만든다. 누적 값도 그 기간 안에서 0부터 센다.
export function buildModel(payload, { from = null, to = null } = {}) {
  const dates = Object.keys(payload.days ?? {}).sort().filter((d) => (!from || d >= from) && (!to || d <= to));
  const today = payload.today ?? dates.at(-1);
  const undated = Boolean(payload.web);
  const periodEnd = to && today && to < today ? to : today; // 지난 기간이면 그 기간의 끝까지만 달을 채운다
  const agentMap = new Map(), modelMap = new Map(), monthMap = new Map();
  const days = [];
  const totals = zero();
  let cumulative = 0;

  for (const date of dates) {
    const day = { date, month: date.slice(0, 7), ...zero(), byAgent: {}, models: [], cumulativeStart: cumulative, cumulativeEnd: 0 };
    for (const [agent, models] of Object.entries(payload.days[date])) {
      for (const m of models) {
        if (tokensOf(m) <= 0 && !(m.c > 0)) continue;
        add(day, m); add(totals, m);
        add(slot(day.byAgent, agent), m);
        day.models.push({ agent, model: m.m, ...add(zero(), m) });
        const a = agentMap.get(agent) ?? agentMap.set(agent, { id: agent, ...zero(), firstDate: date, lastDate: date, activeDays: 0, models: new Map() }).get(agent);
        add(a, m); a.lastDate = date;
        add(a.models.get(m.m) ?? a.models.set(m.m, { agent, model: m.m, ...zero() }).get(m.m), m);
        const key = `${agent}\n${m.m}`;
        add(modelMap.get(key) ?? modelMap.set(key, { agent, model: m.m, ...zero() }).get(key), m);
      }
    }
    if (day.total <= 0 && day.cost <= 0) continue;
    for (const agent of Object.keys(day.byAgent)) agentMap.get(agent).activeDays++;
    cumulative += day.total;
    day.cumulativeEnd = cumulative;
    days.push(day);
    const month = monthMap.get(day.month) ?? monthMap.set(day.month, { key: day.month, ...zero(), byAgent: {}, days: [], models: new Map(), cumulativeStart: day.cumulativeStart, cumulativeEnd: 0 }).get(day.month);
    for (const k of ['i', 'o', 'w', 'r', 'x', 'cost', 'total']) month[k] += day[k];
    for (const [agent, v] of Object.entries(day.byAgent)) { const t = slot(month.byAgent, agent); for (const k of ['i', 'o', 'w', 'r', 'x', 'cost', 'total']) t[k] += v[k]; }
    for (const m of day.models) { const key = `${m.agent}\n${m.model}`; const t = month.models.get(key) ?? month.models.set(key, { agent: m.agent, model: m.model, ...zero() }).get(key); for (const k of ['i', 'o', 'w', 'r', 'x', 'cost', 'total']) t[k] += m[k]; }
    month.days.push(day);
    month.cumulativeEnd = cumulative;
  }

  const byTotal = (a, b) => b.total - a.total || (a.id ?? a.model ?? '').localeCompare(b.id ?? b.model ?? '');
  const agents = [...agentMap.values()].map((a) => ({ ...a, models: [...a.models.values()].sort(byTotal) })).sort(byTotal);
  const models = [...modelMap.values()].sort(byTotal);
  // 모델 이름으로 합친 목록: 같은 모델을 여러 에이전트로 썼으면 한 줄이다 (models 는 에이전트 × 모델 쌍이라 몫이 나뉜다)
  const nameMap = new Map();
  for (const m of models) {
    const row = nameMap.get(m.model) ?? nameMap.set(m.model, { model: m.model, ...zero(), agents: [] }).get(m.model);
    for (const k of ['i', 'o', 'w', 'r', 'x', 'cost', 'total']) row[k] += m[k];
    row.agents.push({ agent: m.agent, total: m.total });
  }
  const modelNames = [...nameMap.values()].sort(byTotal);

  // 기록이 없는 달도 빈 달로 채워, 시간 간격이 그대로 보이게 한다.
  const months = [];
  if (days.length) {
    let [y, m] = days[0].month.split('-').map(Number);
    const last = [periodEnd.slice(0, 7), days.at(-1).month].sort().at(-1);
    let carried = 0;
    for (;;) {
      const key = `${y}-${String(m).padStart(2, '0')}`;
      const month = monthMap.get(key) ?? { key, ...zero(), byAgent: {}, days: [], models: new Map(), cumulativeStart: carried, cumulativeEnd: carried };
      carried = month.cumulativeEnd;
      months.push({
        ...month,
        models: [...month.models.values()].sort(byTotal),
        activeDays: month.days.length,
        busiestDay: month.days.reduce((best, d) => (!best || d.total > best.total ? d : best), null),
        partial: key === today.slice(0, 7), // 아직 끝나지 않은 달
        incomplete: Boolean(payload.claudeCompleteFrom && `${key}-01` < payload.claudeCompleteFrom), // 오래된 Claude Code 기록이 (일부라도) 지워졌을 수 있는 달
      });
      if (key >= last) break;
      if (++m > 12) { m = 1; y++; }
    }
  }

  // 연속 사용일
  let longest = null, run = null;
  for (const d of days) {
    run = run && daysBetween(run.end, d.date) === 1 ? { ...run, end: d.date, days: run.days + 1 } : { start: d.date, end: d.date, days: 1 };
    if (!longest || run.days > longest.days) longest = run;
  }
  const currentStreak = run && daysBetween(run.end, today) <= 1 ? run : null;

  const best = (list) => list.reduce((b, x) => (!b || x.total > b.total ? x : b), null);
  // Claude Code 통계로 채운 날이 이 기간에 있으면 합계는 "약"이다: 채운 값은 실제보다 클 수 있어서 "적어도"라고 할 수 없다.
  const stats = payload.claudeStats;
  const claudeStats = stats && (!from || stats.to >= from) && (!to || stats.from <= to) ? stats : null;
  const geminiCompleteFrom = payload.geminiCompleteFrom ?? null;
  const model = {
    generatedAt: payload.generatedAt ?? null,
    today, from, to,
    claudeCompleteFrom: payload.claudeCompleteFrom ?? null,
    claudeStats, geminiCompleteFrom,
    approximate: Boolean(claudeStats),
    days, months, agents, models, modelNames, totals,
    // 합계가 하한인가: 지워진 기록이 있을 수 있는 달이 들어 있거나, 이 컴퓨터의 도구 가운데 세지 못한 것이 있거나, 이번에 읽지 못한 소스가 있다 (SPEC §4 coverage · sources)
    lowerBound: !claudeStats && (months.some((m) => m.incomplete) || Boolean(geminiCompleteFrom && days.length) || (Array.isArray(payload.coverage) && payload.coverage.some((c) => c?.status === 'partial' || c?.status === 'unavailable')) || (Array.isArray(payload.sources) && payload.sources.some((x) => x?.status === 'error'))),
    firstDate: days[0]?.date ?? null,
    lastDate: days.at(-1)?.date ?? null,
    activeDays: days.length,
    spanDays: days.length ? daysBetween(days[0].date, days.at(-1).date) + 1 : 0,
    records: {
      busiestDay: best(days), busiestMonth: best(months),
      longestStreak: longest, currentStreak,
      topAgent: agents[0] ?? null, topModel: modelNames[0] ?? null,
      distinctAgents: agents.length, distinctModels: modelNames.length,
    },
    undated, // 날짜를 모르는 자료 (웹에서 보는 남의 여행: 모델별 합계뿐이다). 날짜 · 연속 · 하루 기록을 말하지 않는다
    // 누적 토큰이 처음으로 amount 이상이 된 날. 아직 못 미쳤거나 날짜를 모르면 null.
    dateReached(amount) {
      if (undated) return null;
      if (amount <= 0) return days[0]?.date ?? null;
      let lo = 0, hi = days.length - 1, hit = -1;
      while (lo <= hi) { const mid = (lo + hi) >> 1; if (days[mid].cumulativeEnd >= amount) { hit = mid; hi = mid - 1; } else lo = mid + 1; }
      return hit === -1 ? null : days[hit].date;
    },
    // 그 날짜가 끝난 시점의 누적 토큰
    cumulativeOn(date) {
      let lo = 0, hi = days.length - 1, hit = -1;
      while (lo <= hi) { const mid = (lo + hi) >> 1; if (days[mid].date <= date) { hit = mid; lo = mid + 1; } else hi = mid - 1; }
      return hit === -1 ? 0 : days[hit].cumulativeEnd;
    },
  };
  return model;
}
