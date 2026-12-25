// 데이터 패널(모드): 숫자 그대로 — 합계 · 월별/일별 누적 막대 · 모델 순위 · 에이전트 표 · 집계 범위 · CSV. 예전 2D 리포트의 뒤를 잇는다.
// 3D 를 못 쓰는 기기에서는 이 화면이 리포트 전체다. 계산은 data.calc.js, 차트 부품은 data.chart.js 에 있다.
// 위쪽의 고르개(기간 · 기준 · 도구)가 그 아래 모든 것의 범위를 정한다. 고른 값(state)은 모듈에 두어 패널을 닫았다 열어도 남는다.
// 언어·기간이 바뀌면 뼈대가 update(reason) 를 부른다: 구역을 다시 만들고 포커스(data-key)와 스크롤을 되돌린다.
import { el, icon } from '../../util/dom.js';
import { daysInMonth, daysBetween } from '../../model.js';
import { agentName as nameOf, familyOf, toolName, viaOf } from '../../data/tools.js';
import { OTHER, METRICS, TYPES, metricValue, zero, addInto, stackOf, sumAgents, agentRows, priceState, joinPrice, sameDays, niceScale, modelSpans, agentDays, rankByName, monthDelta, monthlyCsv, dailyCsv, coverageGroups } from './data.calc.js';
import { createTip, columns, tableView, scrollRegion } from './data.chart.js';

const ICON = {
  prev: 'M14.5 6l-6 6 6 6', next: 'M9.5 6l6 6-6 6',
  download: 'M12 4v11M7.5 10.5L12 15l4.5-4.5M5 19.5h14',
  counted: 'M12 3a9 9 0 100 18 9 9 0 000-18zM8 12.4l2.8 2.8 5.2-5.6',
  partial: 'M12 3a9 9 0 100 18 9 9 0 000-18zM12 3v18M12 7.5h7.7M12 12h9M12 16.5h7.7',
  unavailable: 'M12 3a9 9 0 100 18 9 9 0 000-18zM5.7 5.7l12.6 12.6',
  failed: 'M12 4.5l8.5 15h-17zM12 10.5v4M12 17v.4',
  skipped: 'M12 3a9 9 0 100 18 9 9 0 000-18zM8 12h8',
};
// 토큰 종류는 에이전트와 다른 것이므로 범주 색을 쓰지 않는다: 한 색의 밝기 단계(밝을수록 새로 만든 토큰, 어두울수록 다시 읽은 토큰).
const TYPE_COLORS = { i: '#e2f6ff', o: '#8adcff', w: '#3a9ccb', r: '#24658a', x: '#6f7a8c' };
const SECTIONS = ['filters', 'totals', 'months', 'month', 'breakdown', 'coverage', 'notes'];
const TOP_MODELS = 10;
const MARK = { incomplete: '*', partial: '†' };   // 표에서 달 이름 옆에 붙이는 각주 표시
const state = { metric: 'all', off: new Set(), month: null, scope: 'period', view: { months: 'chart', days: 'chart' }, allModels: false };

export function init(app) {
  app.ui.registerPanel({ id: 'data', size: 'full', title: () => app.t('data.title'), render: (body) => mount(app, body) });
}

function mount(app, body) {
  const { t, fmt } = app;
  const root = el('div', { class: 'data' });
  const slots = Object.fromEntries(SECTIONS.map((name) => [name, el('div', { class: `data__slot data__slot--${name}` })]));
  const tip = createTip();
  const live = new Map();   // 폭을 따라가야 하는 부품: node → { relayout, reveal? }
  const resize = new ResizeObserver((entries) => { for (const e of entries) live.get(e.target)?.relayout(); });
  const watch = (part) => { live.set(part.node, part); return part.node; };
  let c = null;             // 이번 그리기의 값들 (compute 가 채운다)

  // ── 이름과 숫자
  const brand = (kind, id) => (t.has(`data.${kind}.${id}`) ? t(`data.${kind}.${id}`) : id);
  // 다른 앱의 이름은 고유 명사라 그대로 두지만, "통계"는 말이라서 번역한다.
  const agentName = (id) => (viaOf(app.payload?.agentInfo)(id) === 'stats' ? `${toolName(familyOf(app.payload?.agentInfo)(id))} · ${t('data.via.stats')}` : nameOf(id, app.payload?.agentInfo));
  const seriesName = (id) => (id === OTHER ? t('data.other') : toolName(id));
  // 줄인 숫자: 만 아래는 그대로 적는다("1.2천"보다 "1,200"이 읽기 쉽다)
  const few = (v) => (Math.abs(v) < 10000 ? fmt.full(v) : fmt.compact(v));
  // 비용: 가격 없는 기록이 섞였으면 "이상", 가격이 하나도 없으면 $0 이 아니라 "가격 없음" (price 는 priceState 의 값)
  const money = (v, price = 'full') => (price === 'none' ? t('data.noPrice') : price === 'lower' ? t('data.atLeast', { value: fmt.usd(v) }) : fmt.usd(v));
  const short = (v, price) => (c.isCost ? money(v, price) : few(v));
  const tick = (v) => (c.isCost ? fmt.usdTick(v) : few(v));
  const exact = (v, price) => (c.isCost ? money(v, price) : fmt.full(v));
  const say = (v, price) => (c.isCost ? money(v, price) : t('data.tokens', { count: v, n: fmt.full(v) }));
  // 표의 토큰 수: 정확한 값과 줄인 값을 함께 넣는다. 표가 자리를 넘칠 때만 줄인 값이 보인다(CSS .is-tight). 낭독기는 늘 정확한 값을 읽는다.
  const cell = (v) => (Math.abs(v) < 10000 ? fmt.full(v) : el('span', { class: 'data__num', title: fmt.full(v) }, el('span', { class: 'data__num-full', text: fmt.full(v) }), el('span', { class: 'data__num-short', 'aria-hidden': 'true', text: fmt.compact(v) })));
  const longName = (text) => (text.length > 24 ? ' is-long' : '');
  const exactCell = (v, price) => (c.isCost ? money(v, price) : cell(v));
  const pct = (x) => (x > 0 && x < 0.001 ? t('data.under', { percent: fmt.percent(0.001) }) : fmt.percent(x));
  const dayLabel = (iso) => t('data.dayLabel', { date: fmt.dateShort(iso), weekday: fmt.weekday(iso) });
  const periodName = () => { const p = app.settings.get('period'); return p === 'all' ? t('data.period.all') : fmt.year(p); };
  const swatch = (color) => el('span', { class: 'swatch', style: { background: color } });
  const colorOf = (agent) => c.series.get(c.series.of(agent))?.color ?? 'transparent';

  function compute() {
    const model = app.model;
    const series = app.series;
    const present = new Set(model.agents.map((a) => series.of(a.id)));
    const shown = series.list.filter((s) => present.has(s.id));   // 이 기간에 기록이 있는 계열
    const on = (agent) => !state.off.has(series.of(agent));
    const isPartial = (agent) => Boolean(app.payload?.agentInfo?.[agent]?.costPartial);
    if (!model.months.some((m) => m.key === state.month)) state.month = (model.months.filter((m) => m.total > 0 || m.cost > 0).at(-1) ?? model.months.at(-1))?.key ?? null;
    const filtered = shown.some((s) => state.off.has(s.id));
    const sum = model.agents.reduce((into, a) => (on(a.id) ? addInto(into, a) : into), zero());
    c = {
      model, series, shown, on, filtered, sum,
      isCost: state.metric === 'cost',
      hasData: model.totals.total > 0 || model.totals.cost > 0,
      anyOn: shown.some((s) => !state.off.has(s.id)),
      month: model.months.find((m) => m.key === state.month) ?? null,
      claudeOn: model.agents.some((a) => (a.id === 'claude' || a.id === 'claude-stats') && on(a.id)),
      stack: (byAgent) => {
        const parts = stackOf(byAgent, shown, state.metric, state.off);
        if (state.metric === 'cost') for (const p of parts) p.price = priceState(agentRows(byAgent, series.get(p.id).agents), isPartial);
        return parts;
      },
      isPartial, priceOf: (byAgent) => priceState(agentRows(byAgent).filter((r) => on(r.agent)), isPartial),
    };
    c.price = priceState(model.agents.filter((a) => on(a.id)).map((a) => ({ agent: a.id, total: a.total, cost: a.cost })), isPartial);
  }

  // ── 작은 부품
  const seg = (name, labelKey, options, current, pick) => el('div', { class: 'data__filter' },
    el('span', { class: 'data__filter-label', id: `data-filter-${name}`, text: t(labelKey) }),
    el('div', { class: 'data__seg', role: 'group', 'aria-labelledby': `data-filter-${name}` }, options.map(([value, text]) =>
      el('button', { type: 'button', class: 'data__seg-btn', 'aria-pressed': String(value === current), dataset: { key: `${name}:${value}` }, onclick: () => { if (value !== current) pick(value); }, text }))));
  const card = ({ title, level = 'h3', hint = null, tools = null, name = '' }, ...content) => el('section', { class: `data__card${name ? ` data__card--${name}` : ''}` },
    el('header', { class: 'data__card-head' }, el('div', { class: 'data__card-title' }, el(level, { class: 'data__h', text: title }), hint ? el('p', { class: 'data__hint', text: hint }) : null), tools ? el('div', { class: 'data__tools' }, tools) : null),
    content);
  const viewToggle = (which) => el('div', { class: 'data__seg', role: 'group', 'aria-label': t('data.view') }, ['chart', 'table'].map((v) =>
    el('button', { type: 'button', class: 'data__seg-btn', 'aria-pressed': String(state.view[which] === v), dataset: { key: `view:${which}:${v}` }, onclick: () => { if (state.view[which] !== v) { state.view[which] = v; paint(which === 'months' ? 'months' : 'month'); } }, text: t(`data.view.${v}`) })));
  const csvButton = (which) => el('button', { type: 'button', class: 'btn data__csv', dataset: { key: `csv:${which}` }, 'aria-label': t(`data.csv.${which}`), title: t(`data.csv.${which}`), onclick: () => download(which) }, icon(ICON.download), el('span', { text: t('data.csv') }));
  // 숫자는 타일 폭에 맞춰 줄어든다(--chars: 글자 수). 모델 이름 같은 글(mod 'text')은 줄을 바꾼다.
  const stat = (label, value, sub = null, mod = '') => el('div', { class: `stat data__stat${mod ? ` data__stat--${mod}` : ''}`, style: `--chars:${String(value).length}` }, el('dt', { class: 'stat__label', text: label }), el('dd', { class: 'stat__value', text: value }), [sub].flat().filter(Boolean).map((text) => el('dd', { class: 'data__stat-sub', text })));
  // 막대 하나의 툴팁: 합계 한 줄 + 계열별(큰 순)
  const tipOf = (title, parts, total, note = null) => {
    const rows = parts.filter((p) => p.value > 0 || p.price === 'none').sort((a, b) => b.value - a.value).map((p) => ({ color: p.color, value: exact(p.value, p.price), label: p.name }));
    if (rows.length !== 1) rows.unshift({ value: exact(total, priceOfParts(parts)), label: t('data.sum') });
    return { title, rows, note };
  };
  const partsOf = (stack) => stack.map((p) => ({ color: p.color, value: p.value, price: p.price, name: seriesName(p.id) }));
  const priceOfParts = (parts) => (c.isCost ? joinPrice(parts.map((p) => p.price)) : undefined);
  const totalOf = (stack) => stack.reduce((n, p) => n + p.value, 0);
  const costNote = (price) => t(price === 'lower' ? 'data.cost.lower' : price === 'none' ? 'data.cost.none' : 'data.cost.estimate');
  // 가격 없는 기록이 있는 에이전트들의 이름을 밝히는 각주 (없으면 null)
  const lowerNote = (rows) => {
    const names = rows.filter((a) => a.total > 0 && ['lower', 'none'].includes(priceState([{ agent: a.id, total: a.total, cost: a.cost }], c.isPartial))).map((a) => agentName(a.id));
    return names.length ? el('p', { class: 'data__footnote', text: t('data.note.costLower', { agents: fmt.list(names) }) }) : null;
  };
  const agentsOf = (byAgent) => Object.entries(byAgent).filter(([id]) => c.on(id)).map(([id, v]) => ({ id, total: v.total, cost: v.cost }));
  // 달의 표시: 진행 중이면서 기록이 빠졌을 수도 있다. 하나가 다른 하나를 가리지 않는다.
  // 통계로 채운 날이 있는 달은 "부정확할 수 있음"(처음 실행한 뒤의 빈 곳이어도 표시한다), 그 밖의 지워진 달은 "실제보다 적을 수 있음".
  const filledMonth = (m) => Boolean(m.byAgent?.['claude-stats']);
  const flagsOf = (m) => [m.partial ? 'partial' : null, (m.incomplete || filledMonth(m)) && c.claudeOn ? 'incomplete' : null].filter(Boolean);
  const flagText = (flag, m) => (flag === 'partial' ? t('data.flag.partial', { date: fmt.date(c.model.today) }) : t(filledMonth(m) ? 'data.flag.stats' : 'data.flag.incomplete'));

  function download(which) {
    const text = which === 'months' ? monthlyCsv(c.model, c.on) : dailyCsv(c.model, c.on);
    const file = `token-usage-${which === 'months' ? 'monthly' : 'daily'}-${app.settings.get('period')}.csv`;
    const url = URL.createObjectURL(new Blob([text], { type: 'text/csv;charset=utf-8' }));
    const link = el('a', { href: url, download: file, hidden: true });
    root.append(link); link.click(); link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 4000);
    app.ui.toast(t('data.csv.saved', { file }));
  }

  // ── 구역: 고르개
  function filters() {
    const { model } = c;
    const rows = [];
    // 집계 시각이 깨져 있어도(예전 수집기 · 손댄 파일) 패널은 열려야 한다
    let stamp = null;
    try { stamp = model.generatedAt ? fmt.dateTime(model.generatedAt) : null; } catch { stamp = null; }
    if (app.periods.length > 2) rows.push(seg('period', 'data.filter.period', app.periods.map((p) => [p, p === 'all' ? t('data.period.all') : fmt.year(p)]), app.settings.get('period'), (p) => app.settings.set('period', p)));
    if (c.hasData) rows.push(seg('metric', 'data.filter.metric', METRICS.map((m) => [m, t(`data.metric.${m}`)]), state.metric, (m) => { state.metric = m; paint(); }));
    // 도구 고르개는 차트의 범례이기도 하다. 계열이 하나면 범례가 필요 없다.
    const chips = c.hasData && c.shown.length > 1 ? el('div', { class: 'data__filter data__filter--tools' },
      el('span', { class: 'data__filter-label', id: 'data-filter-tools', text: t('data.filter.tools') }),
      el('div', { class: 'data__chips', role: 'group', 'aria-labelledby': 'data-filter-tools' }, c.shown.map((s) => el('button', {
        type: 'button', class: 'data__chip', 'aria-pressed': String(!state.off.has(s.id)), dataset: { key: `series:${s.id}` },
        onclick: () => { if (state.off.has(s.id)) state.off.delete(s.id); else state.off.add(s.id); paint(); },
      }, el('span', { class: 'data__key', style: { background: s.color } }), seriesName(s.id))))) : null;
    return [
      app.engine?.ok ? null : el('p', { class: 'panel__note data__notice', text: t('shell.noWebgl') }),
      rows.length || chips ? el('div', { class: 'data__filters' }, rows, chips) : null,
      el('p', { class: 'data__basis', text: stamp ? t('data.basis', { time: stamp }) : t('data.basisNoTime') }),
      !c.hasData ? el('p', { class: 'panel__text data__empty', text: t('data.empty') }) : null,
      c.hasData && !c.anyOn ? el('div', { class: 'data__empty' }, el('p', { class: 'panel__text', text: t('data.emptyFilter') }),
        el('button', { type: 'button', class: 'btn', dataset: { key: 'series:all' }, onclick: () => { state.off.clear(); paint(); }, text: t('data.showAll') })) : null,
    ];
  }

  // ── 구역: 합계 (기준과 무관하게 여섯 숫자를 모두 보여 준다)
  function totals() {
    const { model, sum } = c;
    const agents = model.agents.filter((a) => c.on(a.id)), tools = new Set(agents.map((a) => c.series.familyOf(a.id))).size; // 다른 앱을 거쳐 쓴 것도 같은 도구로 센다
    const first = agents.reduce((d, a) => (!d || a.firstDate < d ? a.firstDate : d), null), last = agents.reduce((d, a) => (!d || a.lastDate > d ? a.lastDate : d), null);
    const activeDays = c.filtered ? model.days.filter((d) => Object.keys(d.byAgent).some(c.on)).length : model.activeDays;
    const days = t('data.daysActive', { count: activeDays, n: fmt.full(activeDays) });
    const heroText = fmt.full(sum.total);
    const types = TYPES.filter((k) => k !== 'x' || sum.x > 0);
    const typeTip = (k) => ({ title: t(`data.type.${k}`), rows: [{ color: TYPE_COLORS[k], value: fmt.full(sum[k]), label: pct(sum.total ? sum[k] / sum.total : 0) }] });
    const split = el('div', { class: 'data__split', 'aria-hidden': 'true' }, types.filter((k) => sum[k] > 0).map((k) => el('span', { class: 'data__split-part', dataset: { type: k }, style: { flexGrow: String(sum[k] / sum.total), background: TYPE_COLORS[k] } })));
    split.addEventListener('pointermove', (e) => { const k = e.target.dataset?.type; if (k) tip.show(typeTip(k), { x: e.clientX, y: e.clientY }); else tip.hide(); });
    split.addEventListener('pointerleave', () => tip.hide());
    const ranked = rankByName(model.models, 'all', c.on);
    const top = ranked.rows[0];
    const span = last ? daysBetween(first, last) + 1 : 0;
    return el('section', { class: 'data__card data__card--totals' },
      el('h3', { class: 'data__eyebrow', text: t('data.total') }),
      el('p', { class: 'data__hero', style: `--chars:${heroText.length}`, text: heroText }),
      el('p', { class: 'data__hero-sub', text: first === last ? t('data.heroDay', { date: fmt.date(first), days }) : t('data.heroSpan', { from: fmt.date(first), to: fmt.date(last), days }) }),
      sum.total > 0 ? split : null,
      el('dl', { class: 'data__types' }, types.map((k) => el('div', { class: 'data__type' },
        el('dt', { class: 'data__type-label' }, swatch(TYPE_COLORS[k]), t(`data.type.${k}`)),
        el('dd', { class: 'data__type-value', title: fmt.full(sum[k]), text: few(sum[k]) }),
        el('dd', { class: 'data__type-share', text: pct(sum.total ? sum[k] / sum.total : 0) })))),
      el('dl', { class: 'stats data__facts' },
        stat(t('data.cost'), money(sum.cost, c.price), costNote(c.price)),
        stat(t('data.activeDays'), fmt.full(activeDays), span > activeDays ? t('data.ofDays', { n: fmt.full(span) }) : null),
        stat(t('data.models'), fmt.full(ranked.rows.length), t('data.agentsCount', { count: tools, n: fmt.full(tools) })),
        top ? stat(t('data.topModel'), top.model, t('data.shareOfTokens', { share: pct(top.share) }), 'text') : null));
  }

  // ── 구역: 월별
  function months() {
    const { model } = c;
    const list = model.months;
    const stacks = list.map((m) => c.stack(m.byAgent)), sums = stacks.map(totalOf), prices = stacks.map(priceOfParts);
    const single = list.length < 2;   // 막대 하나짜리 차트는 그리지 않는다: 표로 보여 준다
    const view = single ? 'table' : state.view.months;
    const stated = (m) => filledMonth(m) && flagsOf(m).includes('incomplete'); // 낭독기의 말도 눈에 보이는 말과 같게
    const barKey = (m) => (flagsOf(m).length > 1 ? (stated(m) ? 'data.bar.bothStats' : 'data.bar.both') : stated(m) ? 'data.bar.stats' : flagsOf(m).length ? `data.bar.${flagsOf(m)[0]}` : 'data.bar');
    const noteOf = (m) => flagsOf(m).map((flag) => flagText(flag, m)).join(' · ') || null;
    let content;
    if (view === 'chart') {
      const scale = niceScale(Math.max(...sums, 0), { whole: !c.isCost });
      // 가로축 이름 솎기: 한 해 안이면 끝(이번 달)에서부터, 여러 해면 1월에 맞춰서
      const long = list.length > 12;
      const stepOf = (every) => [1, 2, 3, 4, 6].find((n) => n >= every) ?? 12;
      const chart = columns({
        label: t(`data.months.${state.metric}`), scale, tickText: tick, height: 216, selected: state.month, onSelect: pickMonth, tip, names: c.shown.length > 1,
        labelWidth: 38, capsFrom: 50, minBand: 20,
        pickLabel: (i, every) => (long ? (Number(list[i].key.slice(5)) - 1) % stepOf(every) === 0 : (list.length - 1 - i) % every === 0),
        cols: list.map((m, i) => ({
          id: m.key, key: `month:${m.key}`, label: fmt.monthShort(m.key), sub: fmt.year(m.key), group: m.key.slice(0, 4),
          aria: t(barKey(m), { name: fmt.month(m.key), value: say(sums[i], prices[i]) }),
          cap: short(sums[i]), total: sums[i], parts: partsOf(stacks[i]), marked: flagsOf(m).includes('incomplete'),
          tip: () => tipOf(fmt.monthTitle(m.key), partsOf(stacks[i]), sums[i], noteOf(m)),
        })),
      });
      content = watch(chart);
    } else {
      const many = c.shown.length > 1;
      // 달 이름 옆에는 짧은 표시만 둔다(긴 꼬리표는 좁은 화면에서 이름 칸이 표를 다 차지한다). 뜻은 표 아래 각주와 낭독기용 글자에 있다.
      const ref = (m) => flagsOf(m).map((flag) => [el('span', { class: 'data__ref', 'aria-hidden': 'true', text: MARK[flag] }), el('span', { class: 'sr-only', text: t(flag === 'incomplete' && filledMonth(m) ? 'data.tag.stats' : `data.tag.${flag}`) })]);
      const rows = list.map((m, i) => ({ cells: [[fmt.monthTitle(m.key), ref(m)], ...(many ? stacks[i].map((p) => exactCell(p.value, p.price)) : []), exactCell(sums[i], prices[i])] })).reverse();
      const foot = { sum: true, cells: [t('data.sum'), ...(many ? stacks[0].map((_, n) => exactCell(stacks.reduce((v, s) => v + s[n].value, 0), c.isCost ? joinPrice(stacks.map((s) => s[n].price)) : undefined)) : []), exactCell(sums.reduce((a, b) => a + b, 0), c.isCost ? joinPrice(prices) : undefined)] };
      content = watch(tableView({
        caption: t(`data.months.${state.metric}`), className: many ? 'data__table--matrix' : '',
        head: [{ text: t('data.col.month') }, ...(many ? stacks[0].map((p) => ({ text: seriesName(p.id), num: true })) : []), { text: many ? t('data.sum') : t(`data.col.${state.metric}`), num: true }],
        rows, foot: list.length > 1 ? foot : null,
      }));
    }
    // 각주: 차트에서는 점선이, 표에서는 달 이름 옆의 표시가 가리킨다
    const notes = [];
    const note = (flag, text) => el('p', { class: view === 'chart' && flag === 'partial' ? 'data__footnote' : 'data__footnote data__footnote--key' },
      view === 'chart' ? (flag === 'incomplete' ? el('span', { class: 'data__mark-key', 'aria-hidden': 'true' }) : null) : el('span', { class: 'data__ref', 'aria-hidden': 'true', text: MARK[flag] }), el('span', { class: 'data__footnote-text', text }));
    if (model.claudeStats && c.claudeOn) notes.push(note('incomplete', t('data.note.stats', { from: fmt.date(model.claudeStats.from), to: fmt.date(model.claudeStats.to), tokens: fmt.compactLong(model.claudeStats.tokens) })));
    else if (list.some((m) => flagsOf(m).includes('incomplete')) && model.claudeCompleteFrom) notes.push(note('incomplete', t('data.note.incomplete', { date: fmt.date(model.claudeCompleteFrom) })));
    if (model.geminiCompleteFrom && model.agents.some((a) => a.id === 'gemini' && c.on(a.id))) notes.push(el('p', { class: 'data__footnote' }, el('span', { class: 'data__footnote-text', text: t('data.note.gemini', { date: fmt.date(model.geminiCompleteFrom) }) })));
    if (list.at(-1)?.partial) notes.push(note('partial', t('data.note.partial', { month: fmt.month(list.at(-1).key), date: fmt.date(model.today) })));
    if (c.isCost) notes.push(lowerNote(model.agents.filter((a) => c.on(a.id))));
    return card({ title: t(`data.months.${state.metric}`), hint: view === 'chart' ? t('data.months.hint') : null, name: 'months', tools: [single ? null : viewToggle('months'), csvButton('months')] }, content, notes);
  }

  function pickMonth(key) {
    if (key === state.month || !c.model.months.some((m) => m.key === key)) return;
    state.month = key;
    paint('months', 'month', 'breakdown');
    const m = c.month;
    app.ui.announce(t('data.bar', { name: fmt.month(m.key), value: say(metricValue(sumAgents(m.byAgent, c.on), state.metric), c.priceOf(m.byAgent)) }));
  }

  // ── 구역: 고른 달
  const SO_FAR = {
    none: (n) => t('data.delta.soFar.none', { count: n, n: fmt.full(n) }),
    same: (n) => t('data.delta.soFar.same', { count: n, n: fmt.full(n) }),
    up: (n, ratio) => t('data.delta.soFar.up', { count: n, n: fmt.full(n), percent: fmt.percent(ratio, 0) }),
    down: (n, ratio) => t('data.delta.soFar.down', { count: n, n: fmt.full(n), percent: fmt.percent(ratio, 0) }),
    times: (n, ratio) => t('data.delta.soFar.times', { count: n, n: fmt.full(n), times: fmt.decimal(ratio, 1) }),
  };
  function month() {
    const { model, month: m } = c;
    if (!m) return null;
    const list = model.months, idx = list.indexOf(m), prev = list[idx - 1] ?? null, next = list[idx + 1] ?? null;
    const mSum = sumAgents(m.byAgent, c.on), now = metricValue(mSum, state.metric);
    const empty = mSum.total <= 0 && mSum.cost <= 0;   // 기록이 없는 달(앞뒤 달 사이의 빈 달)
    const price = c.priceOf(m.byAgent);
    // 진행 중인 달은 지난달의 같은 날수와 견주고 문장도 "지금까지"라고 말한다. 비용은 두 달 다 가격이 있을 때만 견준다(하한끼리는 견줄 수 없다).
    const same = m.partial && prev ? sameDays(prev, model.today) : null;
    const before = !prev ? 0 : same ? same.days.reduce((n, d) => n + metricValue(sumAgents(d.byAgent, c.on), state.metric), 0) : metricValue(sumAgents(prev.byAgent, c.on), state.metric);
    const comparable = !c.isCost || (['full', 'empty'].includes(price) && ['full', 'empty'].includes(prev ? c.priceOf(prev.byAgent) : 'empty'));
    const delta = empty ? { kind: 'zero' } : idx === 0 ? { kind: 'first' } : comparable ? monthDelta(now, before) : null;
    const deltaText = !delta ? null : same && SO_FAR[delta.kind] ? SO_FAR[delta.kind](same.n, delta.ratio)
      : delta.kind === 'up' || delta.kind === 'down' ? t(`data.delta.${delta.kind}`, { percent: fmt.percent(delta.ratio, 0) }) : delta.kind === 'times' ? t('data.delta.times', { times: fmt.decimal(delta.ratio, 1) }) : t(`data.delta.${delta.kind}`);
    const byDate = new Map(m.days.map((d) => [d.date, d]));
    const dates = Array.from({ length: daysInMonth(m.key) }, (_, i) => `${m.key}-${String(i + 1).padStart(2, '0')}`);
    const stacks = dates.map((d) => c.stack(byDate.get(d)?.byAgent)), sums = stacks.map(totalOf), prices = stacks.map(priceOfParts);
    const best = sums.reduce((b, v, i) => (v > (b?.v ?? 0) ? { v, i } : b), null);
    const nav = (dir, to) => el('button', { type: 'button', class: 'icon-btn data__nav', dataset: { key: `nav:${dir}` }, disabled: !to, 'aria-label': t(`data.month.${dir}`), title: t(`data.month.${dir}`), onclick: () => to && pickMonth(to.key) }, icon(ICON[dir]));
    const view = state.view.days;
    let content;
    if (empty) content = el('p', { class: 'data__hint', text: t('data.empty.month') });
    else if (view === 'chart') {
      const scale = niceScale(Math.max(...sums, 0), { whole: !c.isCost });
      content = watch(columns({
        label: t(`data.days.${state.metric}`), scale, tickText: tick, height: 168, tip, labelWidth: 20,
        pickLabel: (i, every) => every === 1 || i === 0 || (i + 1) % (every <= 5 ? 5 : 10) === 0,
        cols: dates.map((d, i) => ({
          id: d, key: `day:${d}`, label: fmt.full(i + 1), aria: t('data.bar', { name: dayLabel(d), value: say(sums[i], prices[i]) }),
          cap: short(sums[i]), total: sums[i], parts: partsOf(stacks[i]), tip: () => tipOf(dayLabel(d), partsOf(stacks[i]), sums[i]),
        })),
      }));
    } else {
      const many = c.shown.length > 1, used = dates.map((d, i) => i).filter((i) => sums[i] > 0 || prices[i] === 'none');
      content = used.length ? watch(tableView({
        caption: t(`data.days.${state.metric}`), className: many ? 'data__table--matrix' : '',
        head: [{ text: t('data.col.date') }, ...(many ? stacks[0].map((p) => ({ text: seriesName(p.id), num: true })) : []), { text: many ? t('data.sum') : t(`data.col.${state.metric}`), num: true }],
        rows: used.map((i) => ({ cells: [dayLabel(dates[i]), ...(many ? stacks[i].map((p) => exactCell(p.value, p.price)) : []), exactCell(sums[i], prices[i])] })),
        foot: used.length > 1 ? { sum: true, cells: [t('data.sum'), ...(many ? stacks[0].map((_, n) => exactCell(used.reduce((v, i) => v + stacks[i][n].value, 0), c.isCost ? joinPrice(used.map((i) => stacks[i][n].price)) : undefined)) : []), exactCell(now, price)] } : null,
      })) : el('p', { class: 'data__hint', text: t('data.empty.month') });
    }
    return el('section', { class: 'data__month' },
      el('header', { class: list.length > 1 ? 'data__month-head' : 'data__month-head data__month-head--single' }, list.length > 1 ? nav('prev', prev) : null, el('h3', { class: 'data__month-title', text: fmt.monthTitle(m.key) }), list.length > 1 ? nav('next', next) : null, flagsOf(m).map((flag) => el('span', { class: 'data__tag', text: flagText(flag, m) }))),
      el('dl', { class: 'stats data__month-stats' },
        stat(t(`data.metric.${state.metric}`), short(now, price), c.isCost ? [deltaText, costNote(price)] : deltaText),
        c.isCost ? stat(t('data.metric.all'), few(mSum.total), t('data.withCache')) : stat(t('data.cost'), money(mSum.cost, price), costNote(price)),
        stat(t('data.busiestDay'), best ? short(best.v, prices[best.i]) : t('data.none'), best ? dayLabel(dates[best.i]) : null),
        stat(t('data.cacheShare'), mSum.total > 0 ? pct(mSum.r / mSum.total) : t('data.none'), mSum.total > 0 ? t('data.ofAllTokens') : null)),
      card({ title: t(`data.days.${state.metric}`), level: 'h4', name: 'days', tools: [empty ? null : viewToggle('days'), csvButton('days')] }, content, c.isCost ? lowerNote(agentsOf(m.byAgent)) : null));
  }

  // ── 구역: 모델 순위와 에이전트 표 (범위: 기간 전체 또는 고른 달)
  function breakdown() {
    const { model, month: m } = c;
    const canScope = model.months.length > 1 && m;
    const inMonth = canScope && state.scope === 'month';
    const scopeName = inMonth ? fmt.month(m.key) : periodName();
    const days = inMonth ? m.days : model.days;
    const ranked = rankByName(inMonth ? m.models : model.models, state.metric, c.on, modelSpans(days), c.isPartial);
    // 한 해 안의 기록이면 짧은 날짜로 충분하다. 여러 해에 걸치면 연도를 붙인다(긴 날짜는 표에서 자리를 너무 차지한다).
    const sameYear = days.length > 0 && days[0].date.slice(0, 4) === days.at(-1).date.slice(0, 4);
    const date = (iso) => (!iso ? '' : sameYear ? fmt.dateShort(iso) : fmt.dateMedium(iso));
    const visible = state.allModels ? ranked.rows : ranked.rows.slice(0, TOP_MODELS);
    const rest = ranked.rows.length - TOP_MODELS;
    // 좁은 폭에서 줄을 카드로 다시 짤 때 칸마다 보이는 이름표 (넓은 표에서는 머리줄이 그 일을 한다)
    const labelled = (key, content) => [el('span', { class: 'data__cell-label', 'aria-hidden': 'true', text: t(key) }), content];
    const head = [['data.col.rank', 'num'], ['data.col.model', ''], ['data.col.agent', ''], ['data.col.share', ''], [`data.col.${state.metric}`, 'num'], ['data.col.first', ''], ['data.col.last', '']];
    // 몫 막대는 도구 계열별 조각으로 나눈다: 순서와 색은 계열의 것이다(순위가 아니다)
    const meter = (r) => {
      const by = new Map();
      for (const a of r.agents) by.set(c.series.of(a.agent), (by.get(c.series.of(a.agent)) ?? 0) + a.share);
      return el('span', { class: 'data__meter', 'aria-hidden': 'true' }, c.shown.filter((x) => by.get(x.id) > 0).map((x) => el('span', { class: 'data__meter-fill', style: { flexBasis: `${Math.min(100, by.get(x.id) * 100)}%`, background: x.color } })));
    };
    // 그 모델을 돌린 에이전트: 한 줄에 하나. 둘 이상이면 저마다의 몫을 곁에 적는다.
    const ranUnder = (r) => r.agents.map((a) => el('span', { class: `data__rank-via${longName(agentName(a.agent))}` }, swatch(colorOf(a.agent)), el('span', { class: 'data__rank-via-name', text: agentName(a.agent) }), r.agents.length > 1 ? el('span', { class: 'data__rank-part', text: pct(a.share) }) : null));
    // 좁은 폭에서는 줄을 다시 짠다: display 를 바꿔도 표로 읽히도록 역할을 직접 적는다.
    const rankCaption = t('data.models.caption', { title: t(`data.models.${state.metric}`), scope: scopeName });
    const rankTable = el('table', { class: 'table data__rank', role: 'table' },
      el('caption', { class: 'sr-only', text: rankCaption }),
      el('thead', { role: 'rowgroup' }, el('tr', { role: 'row' }, head.map(([key, cls]) => el('th', { role: 'columnheader', scope: 'col', class: cls || null, text: t(key) })))),
      el('tbody', { role: 'rowgroup' }, visible.map((r, i) => el('tr', { role: 'row' },
        el('td', { role: 'cell', class: 'num data__rank-n', text: fmt.full(i + 1) }),
        el('th', { role: 'rowheader', scope: 'row', class: `data__rank-model${longName(r.model)}`, text: r.model }),
        el('td', { role: 'cell', class: 'data__rank-agent' }, ranUnder(r)),
        el('td', { role: 'cell', class: 'data__rank-share' }, el('span', { class: 'data__rank-bar' }, meter(r), el('span', { class: 'data__rank-pct', text: c.isCost && r.price === 'none' ? '–' : pct(r.share) }))),
        el('td', { role: 'cell', class: 'num data__rank-value', title: exact(r.value, r.price), text: short(r.value, r.price) }),
        el('td', { role: 'cell', class: 'data__rank-date' }, labelled('data.col.first', date(r.span?.first))),
        el('td', { role: 'cell', class: 'data__rank-date' }, labelled('data.col.last', date(r.span?.last)))))));
    const more = rest > 0 ? el('button', { type: 'button', class: 'btn data__more', 'aria-expanded': String(state.allModels), dataset: { key: 'models:more' }, onclick: () => { state.allModels = !state.allModels; paint('breakdown'); },
      text: state.allModels ? t('data.models.less', { n: fmt.full(TOP_MODELS) }) : t('data.models.more', { count: rest, n: fmt.full(rest) }) }) : null;

    // 에이전트 표: 토큰 종류별 구성. 넓으면 표, 좁으면 줄마다 카드(이름 + 합계, 그 아래 종류별 값)로 다시 짠다.
    const aDays = inMonth ? agentDays(days) : null;
    const rows = (inMonth ? Object.entries(m.byAgent).map(([id, v]) => ({ id, ...v, activeDays: aDays.get(id) ?? 0 })) : model.agents).filter((a) => c.on(a.id)).sort((a, b) => b.total - a.total || a.id.localeCompare(b.id));
    const sum = rows.reduce((into, a) => addInto(into, a), zero());
    const typeKeys = TYPES.filter((k) => k !== 'x' || sum.x > 0);
    const priceOfAgent = (a) => priceState([{ agent: a.id, total: a.total, cost: a.cost }], c.isPartial);
    const gaps = c.isCost && ranked.rows.some((r) => r.price === 'lower' || r.price === 'none');
    const dayCount = days.filter((d) => Object.keys(d.byAgent).some(c.on)).length;
    const agentCaption = t('data.agents.caption', { scope: scopeName });
    const agentLine = (name, a, price, dayN, isSum = false) => el('tr', { role: 'row', class: isSum ? 'data__sum' : null },
      el('th', { role: 'rowheader', scope: 'row', class: 'data__agents-name' }, name),
      typeKeys.map((k) => el('td', { role: 'cell', class: 'num data__agents-part' }, labelled(`data.type.${k}`, cell(a[k])))),
      el('td', { role: 'cell', class: 'num data__agents-total' }, cell(a.total)),
      el('td', { role: 'cell', class: 'num data__agents-part data__agents-part--wide' }, labelled('data.col.cost', money(a.cost, price))),
      el('td', { role: 'cell', class: 'num data__agents-part data__agents-part--wide' }, labelled('data.col.days', fmt.full(dayN))));
    const agentTable = el('table', { class: 'table data__table data__agents', role: 'table' },
      el('caption', { class: 'sr-only', text: agentCaption }),
      el('thead', { role: 'rowgroup' }, el('tr', { role: 'row' }, [[t('data.col.agent'), null], ...typeKeys.map((k) => [t(`data.type.${k}`), 'num']), [t('data.sum'), 'num'], [t('data.col.cost'), 'num'], [t('data.col.days'), 'num']].map(([text, cls]) => el('th', { role: 'columnheader', scope: 'col', class: cls, text })))),
      el('tbody', { role: 'rowgroup' }, rows.map((a) => agentLine(el('span', { class: `data__agent${longName(agentName(a.id))}` }, swatch(colorOf(a.id)), agentName(a.id)), a, priceOfAgent(a), a.activeDays))),
      rows.length > 1 ? el('tfoot', { role: 'rowgroup' }, agentLine(t('data.sum'), sum, joinPrice(rows.map(priceOfAgent)), dayCount, true)) : null);
    return [
      canScope ? el('div', { class: 'data__filters data__filters--scope' }, seg('scope', 'data.filter.scope', [['period', periodName()], ['month', fmt.monthTitle(m.key)]], inMonth ? 'month' : 'period', (v) => { state.scope = v; paint('breakdown'); })) : null,
      card({ title: t(`data.models.${state.metric}`), hint: t('data.models.hint'), name: 'models' }, ranked.rows.length ? [watch(scrollRegion(rankTable, rankCaption)), gaps ? el('p', { class: 'data__footnote', text: t('data.note.sharePriced') }) : null, more] : el('p', { class: 'data__hint', text: t('data.empty.month') })),
      card({ title: t('data.agents.title'), hint: rows.some((a) => ![null, 'stats'].includes(c.series.viaOf(a.id) ?? null)) ? t('data.agents.hint') : null, name: 'agents' }, rows.length ? watch(scrollRegion(agentTable, agentCaption)) : el('p', { class: 'data__hint', text: t('data.empty.month') }),
        lowerNote(rows)),
    ];
  }

  // ── 구역: 무엇을 셌고 무엇을 세지 못했나
  function coverage() {
    const g = coverageGroups(app.payload, app.model);
    if (!g.known) return null;
    const monthOf = (key) => (/^\d{4}-(0[1-9]|1[0-2])$/.test(key ?? '') ? fmt.month(key) : null);   // 달이 아닌 값(깨진 payload)은 버린다
    // 설명이 붙지 않는 이름들은 한 줄에 늘어놓는다
    const group = (kind, items, lead = null) => (items.length ? el('div', { class: `data__cov data__cov--${kind}` },
      el('h4', { class: 'data__cov-title' }, icon(ICON[kind]), el('span', { text: t(`data.cov.${kind}`) })),
      lead ? el('p', { class: 'data__cov-lead', text: lead }) : null,
      el('ul', { class: items.some(([, detail]) => detail) || items.some(([name]) => name.length > 28) ? 'data__cov-list' : 'data__cov-list data__cov-list--inline' }, items.map(([name, detail]) => el('li', { class: 'data__cov-item' }, el('span', { class: 'data__cov-name', text: name }), detail ? el('span', { class: 'data__cov-detail', text: detail }) : null)))) : null);
    const partialText = (p) => {
      const from = monthOf(p.from), to = monthOf(p.to), tokens = p.tokens ? fmt.full(p.tokens) : null;
      if (!tokens) return t('data.cov.partial.unknown');
      if (from && to && from !== to) return t('data.cov.partial.range', { tokens, from, to });
      if (from || to) return t('data.cov.partial.month', { tokens, month: from ?? to });
      return t('data.cov.partial.tokens', { tokens });
    };
    const skipText = (reason) => (reason && t.has(`data.skip.${reason}`) ? t(`data.skip.${reason}`) : t('data.skip.other'));
    return card({ title: t('data.cov.title'), hint: t('data.cov.hint'), name: 'coverage' },
      group('failed', g.failed.map((s) => [brand('source', s.id), t('data.cov.failed.detail')])),
      group('counted', g.counted.map((s) => [brand('source', s.id), null])),
      group('partial', g.partial.map((p) => [brand('tool', p.id), partialText(p)]), t('data.cov.partial.lead')),
      group('unavailable', g.unavailable.map((u) => [brand('tool', u.id), null]), t('data.cov.unavailable.lead')),
      g.skipped.length ? el('details', { class: 'data__cov data__cov--skipped' },
        el('summary', { class: 'data__cov-summary', dataset: { key: 'cov:skipped' } }, icon(ICON.skipped), el('span', { text: t('data.cov.skipped', { count: g.skipped.length, n: fmt.full(g.skipped.length) }) })),
        el('ul', { class: 'data__cov-list' }, g.skipped.map((s) => el('li', { class: 'data__cov-item' }, el('span', { class: 'data__cov-name', text: brand('source', s.id) }), el('span', { class: 'data__cov-detail', text: skipText(s.reason) }))))) : null);
  }

  function notes() {
    return el('div', { class: 'data__notes' }, el('p', { class: 'data__footnote', text: t('data.note.cost') }), el('p', { class: 'data__footnote', text: t('data.note.cache') }));
  }

  const BUILD = { filters, totals, months, month, breakdown, coverage, notes };
  // 구역을 다시 만든다(이름을 주지 않으면 전부). 쓰던 컨트롤의 포커스와 스크롤 위치는 지킨다.
  function paint(...names) {
    const panel = root.closest('.panel');
    const scrollTop = panel?.scrollTop ?? 0;
    const active = document.activeElement;
    const key = active && root.contains(active) ? active.dataset?.key ?? null : null;
    tip.hide();
    compute();
    const showAll = c.hasData && c.anyOn;
    const todo = names.length ? names : SECTIONS;
    // 차트 안에서 가로로 밀어 둔 자리도 지킨다 (좁은 화면에서 막대를 누를 때 차트가 튀지 않게)
    const charts = (name) => [...slots[name].querySelectorAll('.data-chart__scroll')];
    const lefts = new Map(todo.map((name) => [name, charts(name).map((n) => n.scrollLeft)]));
    for (const name of todo) {
      const content = name === 'filters' || name === 'coverage' || showAll ? BUILD[name]() : null;
      slots[name].replaceChildren(...[content].flat(Infinity).filter(Boolean));
      slots[name].hidden = !slots[name].firstChild;
    }
    for (const [node] of live) if (!node.isConnected) { resize.unobserve(node); live.delete(node); }
    for (const [node, part] of live) { resize.observe(node); part.relayout(); }
    for (const name of todo) charts(name).forEach((n, i) => { const left = lefts.get(name)[i]; if (left) n.scrollLeft = left; });
    for (const part of live.values()) part.reveal?.();
    if (panel) panel.scrollTop = scrollTop;
    if (key != null && !root.contains(document.activeElement)) {
      const find = (k) => [...root.querySelectorAll('[data-key]')].find((n) => n.dataset.key === k && !n.disabled);
      // 끝 달에 닿아 단추가 꺼졌으면 반대쪽 단추로, '모든 도구 보기'가 사라졌으면 첫 도구 칩으로
      (find(key) ?? (key === 'nav:next' ? find('nav:prev') : key === 'nav:prev' ? find('nav:next') : key === 'series:all' ? root.querySelector('.data__chip') : null))?.focus({ preventScroll: true });
    }
  }

  root.append(...SECTIONS.map((name) => slots[name]), tip.node);
  body.append(root);
  paint();
  const panel = root.closest('.panel');
  // 화면을 밀면 툴팁을 치운다. 키보드로 보고 있는 막대의 것만 따라간다(탭으로 옮기면 브라우저가 화면을 민다).
  const hideTip = () => { let kept = false; for (const part of live.values()) kept = part.retip?.() || kept; if (!kept) tip.hide(); };
  panel?.addEventListener('scroll', hideTip, { passive: true });
  // 터치: 막대 밖을 누르면 툴팁을 치운다
  root.addEventListener('pointerdown', (e) => { if (!(e.target instanceof Element && e.target.closest('.data-chart__col, .data__split'))) tip.hide(); });
  return {
    update(reason) { if (reason !== 'rank') paint(); },
    cleanup() { resize.disconnect(); live.clear(); panel?.removeEventListener('scroll', hideTip); },
  };
}
