// 데이터 패널의 계산(src/ui/panels/data.calc.js)과 문구 표를 검사한다. 브라우저 없이 돈다.
// DATA_BROWSER=1 이면 빌드한 out/medium.html · out/huge.html 을 헤드리스 Chrome 으로 열어 화면 동작도 본다(먼저 pnpm fixtures).
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildModel } from '../src/model.js';
import { AGENT_PALETTE, agentColor } from '../src/util/color.js';
import { agentName } from '../src/data/tools.js';
import { OTHER, METRICS, metricValue, buildSeries, stackOf, sumAgents, agentRows, priceState, joinPrice, sameDays, niceScale, modelSpans, agentDays, rankModels, rankByName, monthDelta, csvCell, CSV_HEAD, monthlyCsv, dailyCsv, coverageGroups, pairKey } from '../src/ui/panels/data.calc.js';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const FIXTURES = ['tiny', 'small', 'medium', 'huge'];
const load = (name) => JSON.parse(readFileSync(join(root, 'fixtures', `${name}.json`), 'utf8'));
const table = (lang) => JSON.parse(readFileSync(join(root, 'src', 'i18n', lang, 'data.json'), 'utf8'));
const near = (a, b, msg) => assert.ok(Math.abs(a - b) <= 1e-6 * Math.max(1, Math.abs(a), Math.abs(b)), `${msg}: ${a} != ${b}`);
const agent = (id, total) => ({ id, total });
// CSV 를 다시 읽는다 (따옴표 안의 쉼표·줄바꿈 포함)
function parseCsv(text) {
  const rows = [[]]; let cell = '', quoted = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (quoted) { if (ch === '"' && text[i + 1] === '"') { cell += '"'; i++; } else if (ch === '"') quoted = false; else cell += ch; }
    else if (ch === '"') quoted = true;
    else if (ch === ',') { rows.at(-1).push(cell); cell = ''; }
    else if (ch === '\r' && text[i + 1] === '\n') { rows.at(-1).push(cell); cell = ''; rows.push([]); i++; }
    else cell += ch;
  }
  assert.deepEqual(rows.pop(), [], '마지막 줄도 CRLF 로 끝난다');
  return rows;
}

test('계열: 아는 도구는 고정 색, 경로(via)는 같은 계열로 합친다', () => {
  for (const name of FIXTURES) {
    const payload = load(name), model = buildModel(payload), series = buildSeries(model.agents, payload.agentInfo);
    assert.equal(new Set(series.list.map((s) => s.slot)).size, series.list.length, `${name}: 색 칸이 겹치지 않는다`);
    assert.deepEqual(series.list.map((s) => s.slot), series.list.map((s) => s.slot).slice().sort((a, b) => a - b), `${name}: 칸 순서`);
    for (const a of model.agents) {
      const family = payload.agentInfo?.[a.id]?.family || a.id, s = series.get(series.of(a.id));
      assert.ok(s && s.agents.includes(a.id), `${name}: ${a.id} 가 계열에 들어 있다`);
      if (agentColor(family, 7) !== AGENT_PALETTE[7]) { assert.equal(s.id, family); assert.equal(s.color, agentColor(family, 7), `${name}: ${family} 고정 색`); }
    }
    assert.equal(series.list.reduce((n, s) => n + s.agents.length, 0), model.agents.length, `${name}: 에이전트는 한 계열에만 든다`);
  }
  const payload = load('huge'), series = buildSeries(buildModel(payload).agents, payload.agentInfo);
  assert.equal(series.of('claude-cowork'), 'claude'); assert.equal(series.viaOf('claude-cowork'), 'cowork');
  assert.equal(series.of('multica-codex'), 'codex'); assert.equal(series.viaOf('codex'), null);
  assert.ok(series.list.length <= AGENT_PALETTE.length, '계열은 색의 수를 넘지 않는다');
});

test('계열: 색은 기간과 필터에 따라 바뀌지 않는다 (전체 기간 모델로 정한다)', () => {
  const payload = load('huge'), full = buildModel(payload), series = buildSeries(full.agents, payload.agentInfo);
  const colorOf = (id) => series.get(series.of(id)).color;
  for (const year of ['2024', '2025', '2026']) {
    const part = buildModel(payload, { from: `${year}-01-01`, to: `${year}-12-31` });
    assert.ok(part.agents.length > 0);
    const present = new Set(part.agents.map((a) => series.of(a.id)));
    const shown = series.list.filter((s) => present.has(s.id));
    // 그 해에 없는 계열이 빠져도 남은 계열의 색과 순서는 그대로다
    assert.deepEqual(shown.map((s) => s.color), series.list.filter((s) => present.has(s.id)).map((s) => s.color));
    for (const a of part.agents) assert.equal(shown.find((s) => s.id === series.of(a.id)).color, colorOf(a.id));
  }
});

test('계열: 모르는 도구는 빈 칸을 사용량 순으로 받고, 모자라면 기타로 묶는다', () => {
  // 아는 계열 둘(칸 0, 1) + 모르는 계열 일곱: 빈 칸 다섯(2..6)을 큰 순으로 받고 남은 둘은 기타
  const agents = [agent('claude', 900), agent('codex', 800), ...['u1', 'u2', 'u3', 'u4', 'u5', 'u6', 'u7'].map((id, n) => agent(id, 700 - n * 100))];
  const s = buildSeries(agents);
  assert.equal(s.get('claude').slot, AGENT_PALETTE.indexOf(agentColor('claude', 7)));
  assert.deepEqual(['u1', 'u2', 'u3', 'u4', 'u5'].map((id) => s.of(id)), ['u1', 'u2', 'u3', 'u4', 'u5']);
  assert.equal(new Set(['u1', 'u2', 'u3', 'u4', 'u5'].map((id) => s.get(id).slot)).size, 5);
  assert.equal(s.of('u6'), OTHER); assert.equal(s.of('u7'), OTHER);
  assert.deepEqual(s.get(OTHER).agents, ['u6', 'u7']); assert.equal(s.get(OTHER).slot, AGENT_PALETTE.length - 1);
  assert.equal(s.get(OTHER).color, AGENT_PALETTE.at(-1));
  // 하나만 남으면 묶지 않는다: 제 이름으로 마지막 칸을 쓴다
  const one = buildSeries(agents.slice(0, 8));
  assert.equal(one.of('u6'), 'u6'); assert.equal(one.get('u6').slot, AGENT_PALETTE.length - 1); assert.equal(one.get(OTHER), null);
  // 사용량이 달라져도(다른 기간) 아는 계열의 칸은 그대로
  assert.equal(buildSeries([agent('codex', 1), agent('claude', 2)]).get('codex').color, s.get('codex').color);
  assert.deepEqual(buildSeries([]).list, []);
});

test('누적 막대: 계열 값의 합은 모델의 합계와 같다 (세 기준 모두)', () => {
  for (const name of FIXTURES) {
    const payload = load(name), model = buildModel(payload), series = buildSeries(model.agents, payload.agentInfo);
    for (const metric of METRICS) {
      const total = (rows) => rows.reduce((n, r) => n + stackOf(r.byAgent, series.list, metric).reduce((v, p) => v + p.value, 0), 0);
      near(total(model.months), metricValue(model.totals, metric), `${name} ${metric} 월`);
      near(total(model.days), metricValue(model.totals, metric), `${name} ${metric} 일`);
      for (const m of model.months) near(stackOf(m.byAgent, series.list, metric).reduce((v, p) => v + p.value, 0), metricValue(m, metric), `${name} ${m.key} ${metric}`);
    }
    // 끈 계열은 빠지고, 남은 것의 순서와 색은 그대로다
    if (series.list.length > 1) {
      const off = new Set([series.list[0].id]), month = model.months.at(-1);
      const all = stackOf(month.byAgent, series.list, 'all'), some = stackOf(month.byAgent, series.list, 'all', off);
      assert.deepEqual(some, all.slice(1));
      near(metricValue(sumAgents(month.byAgent, (id) => !off.has(series.of(id))), 'all'), some.reduce((v, p) => v + p.value, 0), `${name} 필터 합`);
    }
  }
  assert.deepEqual(stackOf(undefined, [{ id: 'a', color: '#fff', agents: ['a'] }], 'all'), [{ id: 'a', color: '#fff', value: 0 }]);
});

test('눈금: 0 에서 시작하고 꼭대기를 덮으며 칸 수가 적당하다', () => {
  for (const peak of [1, 2, 3, 7, 9, 10, 11, 42050, 99999, 100000, 630_000_000, 8.07e7, 1.2e13, 0.004, 0.37, 1.5, 269.3, 1582.07]) {
    for (const whole of [true, false]) {
      if (whole && peak < 1) continue;
      const s = niceScale(peak, { whole });
      assert.equal(s.ticks[0], 0);
      assert.ok(s.max >= peak * (1 - 1e-9), `${peak}: 꼭대기`);
      assert.ok(s.max - s.step < peak, `${peak}: 빈 칸이 한 칸을 넘지 않는다`);
      assert.ok(s.ticks.length >= 2 && s.ticks.length <= 6, `${peak}: 눈금 ${s.ticks.length}개`);
      near(s.ticks.at(-1), s.max, `${peak}: 마지막 눈금`);
      if (whole) for (const v of s.ticks) assert.ok(Number.isInteger(v), `${peak}: 정수 눈금 ${v}`);
    }
  }
  assert.deepEqual(niceScale(0), { max: 1, step: 1, ticks: [0] });
  assert.deepEqual(niceScale(NaN), { max: 1, step: 1, ticks: [0] });
  assert.deepEqual(niceScale(630_000_000).ticks, [0, 2e8, 4e8, 6e8, 8e8]);
});

test('모델 순위: 큰 순서, 비율의 합은 1, 처음·마지막으로 쓴 날', () => {
  for (const name of FIXTURES) {
    const payload = load(name), model = buildModel(payload), spans = modelSpans(model.days);
    for (const metric of METRICS) {
      const ranked = rankModels(model.models, metric, () => true, spans);
      assert.equal(ranked.rows.length, model.models.length, `${name}: 줄 수`);
      near(ranked.total, metricValue(model.totals, metric), `${name} ${metric}: 합`);
      near(ranked.rows.reduce((n, r) => n + r.share, 0), ranked.total > 0 ? 1 : 0, `${name} ${metric}: 비율 합`);
      for (let i = 1; i < ranked.rows.length; i++) assert.ok(ranked.rows[i - 1].value >= ranked.rows[i].value, `${name} ${metric}: 순서`);
    }
    // 쓴 날: 그 모델이 실제로 나온 날과 같아야 한다
    for (const r of rankModels(model.models, 'all', () => true, spans).rows) {
      const dates = model.days.filter((d) => d.models.some((m) => m.agent === r.agent && m.model === r.model)).map((d) => d.date);
      assert.deepEqual([r.span.first, r.span.last, r.span.days], [dates[0], dates.at(-1), dates.length], `${name}: ${r.model}`);
    }
    // 에이전트가 쓴 날 수는 모델의 것과 같다
    const counts = agentDays(model.days);
    for (const a of model.agents) assert.equal(counts.get(a.id), a.activeDays, `${name}: ${a.id} 쓴 날`);
    // 한 에이전트만: 그 에이전트의 모델만, 비율은 그 안에서 다시 센다
    const only = model.agents[0].id, part = rankModels(model.models, 'all', (id) => id === only);
    assert.ok(part.rows.every((r) => r.agent === only)); near(part.total, model.agents[0].total, `${name}: 필터 합`);
  }
  assert.deepEqual(rankModels([], 'all', () => true), { rows: [], total: 0 });
  assert.equal(pairKey('a', 'b'), 'a\nb');
});

test('모델 순위(이름으로 묶음): 같은 모델을 여러 에이전트로 썼으면 한 줄, 몫은 합친 값', () => {
  for (const name of FIXTURES) {
    const payload = load(name), model = buildModel(payload), spans = modelSpans(model.days);
    for (const metric of METRICS) {
      const pairs = rankModels(model.models, metric, () => true, spans), ranked = rankByName(model.models, metric, () => true, spans);
      assert.equal(ranked.rows.length, new Set(model.models.map((m) => m.model)).size, `${name}: 모델 이름마다 한 줄`);
      near(ranked.total, pairs.total, `${name} ${metric}: 합`);
      near(ranked.rows.reduce((n, r) => n + r.share, 0), ranked.total > 0 ? 1 : 0, `${name} ${metric}: 비율 합`);
      for (let i = 1; i < ranked.rows.length; i++) assert.ok(ranked.rows[i - 1].value >= ranked.rows[i].value, `${name} ${metric}: 순서`);
      for (const r of ranked.rows) {
        const mine = pairs.rows.filter((p) => p.model === r.model);
        assert.deepEqual(r.agents.map((a) => a.agent), mine.map((p) => p.agent), `${name}: ${r.model} 의 에이전트(큰 순)`);
        near(r.agents.reduce((n, a) => n + a.share, 0), r.share, `${name}: ${r.model} 에이전트 몫의 합`);
        near(r.value, mine.reduce((n, p) => n + p.value, 0), `${name}: ${r.model} 값`);
        // 처음·마지막 날은 그 모델이 (어느 에이전트로든) 실제로 나온 날이다
        const dates = model.days.filter((d) => d.models.some((m) => m.model === r.model)).map((d) => d.date);
        assert.deepEqual([r.span.first, r.span.last], [dates[0], dates.at(-1)], `${name}: ${r.model} 기간`);
      }
    }
  }
  // 쌍으로 세면 54% 로 보이던 모델이 합치면 제 몫(75%)으로 나온다
  const models = [{ agent: 'codex', model: 'g', total: 600, r: 0, cost: 6 }, { agent: 'multica-codex', model: 'g', total: 150, r: 0, cost: 0 }, { agent: 'claude', model: 'c', total: 250, r: 50, cost: 9 }];
  const spans = new Map([[pairKey('codex', 'g'), { first: '2026-02-01', last: '2026-03-01', days: 5 }], [pairKey('multica-codex', 'g'), { first: '2026-01-15', last: '2026-02-20', days: 3 }]]);
  const merged = rankByName(models, 'all', () => true, spans);
  assert.deepEqual(merged.rows.map((r) => [r.model, r.value, r.share]), [['g', 750, 0.75], ['c', 250, 0.25]]);
  assert.deepEqual(merged.rows[0].agents, [{ agent: 'codex', value: 600, share: 0.6 }, { agent: 'multica-codex', value: 150, share: 0.15 }]);
  assert.deepEqual(merged.rows[0].span, { first: '2026-01-15', last: '2026-03-01' }); assert.equal(merged.rows[1].span, null);
  // 끈 에이전트는 빠진다 · 비용 기준에서는 순서가 바뀐다 · 토큰 없이 비용만 있는 줄도 남는다
  assert.deepEqual(rankByName(models, 'all', (id) => id !== 'codex').rows.map((r) => [r.model, r.value]), [['c', 250], ['g', 150]]);
  assert.deepEqual(rankByName(models, 'cost', () => true).rows.map((r) => r.model), ['c', 'g']);
  assert.equal(rankByName([{ agent: 'a', model: 'm', total: 0, r: 0, cost: 2 }], 'all', () => true).rows.length, 1);
  assert.deepEqual(rankByName([], 'all', () => true), { rows: [], total: 0 });
});

test('지난달 대비: 늘었다 · 줄었다 · 배수 · 비슷하다 · 견줄 달이 없다', () => {
  assert.deepEqual(monthDelta(100, 0), { kind: 'none', ratio: 0 });
  assert.deepEqual(monthDelta(0, 0), { kind: 'none', ratio: 0 });
  assert.equal(monthDelta(100, 100).kind, 'same'); assert.equal(monthDelta(1004, 1000).kind, 'same');
  const up = monthDelta(150, 100); assert.equal(up.kind, 'up'); near(up.ratio, 0.5, 'up');
  const down = monthDelta(74, 100); assert.equal(down.kind, 'down'); near(down.ratio, 0.26, 'down');
  assert.deepEqual(monthDelta(0, 100), { kind: 'down', ratio: 1 });
  assert.deepEqual(monthDelta(350, 100), { kind: 'times', ratio: 3.5 });
  assert.equal(monthDelta(199, 100).kind, 'up'); assert.equal(monthDelta(200, 100).kind, 'times');
});

test('CSV: 줄을 더하면 모델의 합계가 되고, 어느 언어에서도 같은 파일이다', () => {
  for (const name of FIXTURES) {
    const model = buildModel(load(name));
    for (const [text, first, expectRows] of [[monthlyCsv(model), 'month', model.months.reduce((n, m) => n + m.models.length, 0)], [dailyCsv(model), 'date', model.days.reduce((n, d) => n + d.models.length, 0)]]) {
      assert.ok(!text.startsWith('\uFEFF'));
      const rows = parseCsv(text), head = rows.shift();
      assert.deepEqual(head, [first, ...CSV_HEAD]);
      assert.equal(rows.length, expectRows, `${name} ${first}: 줄 수`);
      for (const r of rows) assert.equal(r.length, head.length);
      const col = (key) => rows.reduce((n, r) => n + Number(r[head.indexOf(key)]), 0);
      assert.equal(col('total_tokens'), model.totals.total, `${name} ${first}: 토큰 합`);
      assert.equal(col('input_tokens'), model.totals.i); assert.equal(col('output_tokens'), model.totals.o);
      assert.equal(col('cache_write_tokens'), model.totals.w); assert.equal(col('cache_read_tokens'), model.totals.r); assert.equal(col('unclassified_tokens'), model.totals.x);
      assert.ok(Math.abs(col('cost_usd') - model.totals.cost) < 1e-4 * Math.max(1, rows.length), `${name} ${first}: 비용 합`);
      assert.ok(rows.every((r) => (first === 'month' ? /^\d{4}-\d{2}$/ : /^\d{4}-\d{2}-\d{2}$/).test(r[0])));
      assert.ok(rows.every((r) => /^(-?\d+(\.\d{1,6})?)?$/.test(r.at(-1))), '비용은 소수 여섯 자리까지, 가격이 없으면 빈칸');
      assert.ok(rows.every((r) => !(Number(r[head.indexOf('total_tokens')]) > 0 && r.at(-1) === '0')), '쓴 토큰의 비용을 0 이라고 적지 않는다');
      assert.deepEqual(rows.map((r) => r[0]), rows.map((r) => r[0]).slice().sort(), '날짜 순');
    }
  }
  // 고른 도구만
  const payload = load('medium'), model = buildModel(payload);
  const rows = parseCsv(monthlyCsv(model, (id) => id === 'codex')); rows.shift();
  assert.ok(rows.length > 0 && rows.every((r) => r[1] === 'codex'));
  assert.equal(rows.reduce((n, r) => n + Number(r[8]), 0), model.agents.find((a) => a.id === 'codex').total);
  assert.equal(monthlyCsv(buildModel({ today: '2026-12-23', days: {} })), `month,${CSV_HEAD.join(',')}\r\n`);
});

test('CSV 칸: 따옴표 · 쉼표 · 줄바꿈을 감싸고 수식으로 읽힐 글자를 막는다', () => {
  assert.equal(csvCell('plain-model_1.5'), 'plain-model_1.5');
  assert.equal(csvCell('a,b'), '"a,b"'); assert.equal(csvCell('say "hi"'), '"say ""hi"""'); assert.equal(csvCell('two\nlines'), '"two\nlines"');
  assert.equal(csvCell('=SUM(A1)'), "'=SUM(A1)"); assert.equal(csvCell('+1'), "'+1"); assert.equal(csvCell('-cmd'), "'-cmd"); assert.equal(csvCell('@x'), "'@x");
  assert.equal(csvCell('=1,2'), '"\'=1,2"');
  assert.equal(csvCell(-5), '-5'); assert.equal(csvCell(0), '0'); assert.equal(csvCell(1234.5), '1234.5'); assert.equal(csvCell(NaN), ''); assert.equal(csvCell(null), ''); assert.equal(csvCell(undefined), '');
  const model = buildModel({ today: '2026-12-23', days: { '2026-12-01': { x: [{ m: '=evil,"m"', i: 1, o: 2, w: 3, r: 4, c: 0.1 + 0.2 }] } } });
  const rows = parseCsv(dailyCsv(model));
  assert.deepEqual(rows[1], ['2026-12-01', 'x', '\'=evil,"m"', '1', '2', '3', '4', '0', '10', '0.3']);
});

test('비용의 상태: 가격 없는 기록이 있으면 하한, 하나도 없으면 $0 이 아니라 "가격 없음"', () => {
  const partial = (a) => a === 'multica-codex', row = (agent, total, cost) => ({ agent, total, cost });
  assert.equal(priceState([row('claude', 10, 1)], partial), 'full');
  assert.equal(priceState([row('claude', 10, 1), row('multica-codex', 5, 2)], partial), 'lower');
  assert.equal(priceState([row('claude', 10, 1), row('multica-codex', 0, 0)], partial), 'full', '이 달에 쓰지 않았으면 상관없다');
  assert.equal(priceState([row('claude', 10, 1), row('codex', 5, 0)]), 'lower', '수집기가 알리지 않아도 가격이 0 인 토큰은 구멍이다');
  assert.equal(priceState([row('codex', 5, 0)]), 'none'); assert.equal(priceState([]), 'empty'); assert.equal(priceState([row('codex', 0, 0)]), 'empty');
  assert.equal(joinPrice(['full', 'empty']), 'full'); assert.equal(joinPrice(['none', 'empty']), 'none'); assert.equal(joinPrice(['full', 'none']), 'lower'); assert.equal(joinPrice(['lower']), 'lower'); assert.equal(joinPrice([]), 'empty');
  // huge: multica-codex 를 쓴 달 · 날 · 모델은 모두 하한이다
  const payload = load('huge'), model = buildModel(payload), isPartial = (a) => Boolean(payload.agentInfo[a]?.costPartial);
  let lower = 0;
  for (const m of model.months) { const used = (m.byAgent['multica-codex']?.total ?? 0) > 0; assert.equal(priceState(agentRows(m.byAgent), isPartial), used ? 'lower' : 'full', m.key); lower += used; }
  assert.ok(lower > 0);
  for (const r of rankByName(model.models, 'cost', () => true, null, isPartial).rows) assert.equal(r.price, r.agents.some((a) => a.agent === 'multica-codex') ? 'lower' : 'full', r.model);
  assert.equal(rankByName(model.models, 'cost', () => true).rows[0].price, undefined);
  assert.equal(rankByName([{ agent: 'codex', model: 'g', total: 9, r: 0, cost: 0 }], 'cost', () => true, null, isPartial).rows[0].price, 'none');
});

test('진행 중인 달은 지난달의 같은 날수와 견준다', () => {
  const model = buildModel(load('huge')), now = model.months.at(-1), prev = model.months.at(-2);
  assert.equal(now.partial, true);
  const same = sameDays(prev, model.today), sum = same.days.reduce((n, d) => n + d.total, 0);
  assert.equal(same.n, 23); assert.ok(same.days.every((d) => d.date <= '2026-11-23')); assert.ok(sum < prev.total);
  // 한 달 전체와 견주면 줄어든 것처럼 보이지만, 같은 날수로는 늘었다
  assert.equal(monthDelta(now.total, prev.total).kind, 'down'); assert.notEqual(monthDelta(now.total, sum).kind, 'down');
});

test('하한: 이번에 읽지 못한 소스가 있으면 합계는 "적어도"다', () => {
  const base = load('tiny');
  assert.equal(buildModel(base).lowerBound, false);
  assert.equal(buildModel({ ...base, sources: [...(base.sources ?? []), { id: 'claude-cowork', status: 'error' }] }).lowerBound, true);
  assert.equal(buildModel({ ...base, sources: [...(base.sources ?? []), { id: 'x', status: 'skipped' }] }).lowerBound, false);
});

test('집계 범위: 센 곳 · 일부만 잰 곳 · 읽을 수 없는 곳 · 실패 · 건너뜀', () => {
  const medium = load('medium'), g = coverageGroups(medium, buildModel(medium));
  assert.equal(g.known, true);
  assert.deepEqual(g.counted.map((s) => s.id), ['ccusage', 'aside']); // cursor · unmeasured 는 합계가 아니라 coverage 를 채운다
  assert.deepEqual(g.partial, [{ id: 'cursor', tokens: 2213708, from: '2026-08', to: '2026-10' }]);
  assert.deepEqual(g.unavailable.map((u) => u.id), ['grok-bot', 'antigravity']);
  assert.deepEqual(g.failed, []);
  assert.deepEqual(g.skipped.find((s) => s.id === 'multica-db'), { id: 'multica-db', reason: 'no-pg-restore' });
  assert.deepEqual(g.costPartial, []);
  const huge = load('huge'), h = coverageGroups(huge, buildModel(huge));
  assert.deepEqual(h.failed.map((s) => s.id), ['paperclip']);
  assert.deepEqual(h.costPartial, ['multica-codex']);
  assert.equal(h.unavailable.length, 5);
  const tiny = load('tiny'), t = coverageGroups(tiny, buildModel(tiny));
  assert.equal(t.known, true); assert.deepEqual(t.partial, []); assert.deepEqual(t.unavailable, []); assert.deepEqual(t.counted.map((s) => s.id), ['ccusage']);
  // 예전 수집기의 payload: 아무 정보가 없으면 구역을 그리지 않는다. 모양이 틀린 항목은 버린다.
  assert.equal(coverageGroups({}, null).known, false); assert.equal(coverageGroups(null, null).known, false);
  const odd = coverageGroups({ sources: [null, { id: 3 }, { id: 'ccusage', status: 'ok' }], coverage: [{ id: 'cursor', status: 'partial', tokens: 0 }, 'x'] }, null);
  assert.deepEqual(odd.counted, [{ id: 'ccusage' }]); assert.deepEqual(odd.partial, [{ id: 'cursor', tokens: null, from: null, to: null }]);
});

test('문구: en · ko 에 화면이 만들어 쓰는 키와 픽스처의 이름이 모두 있다', () => {
  const en = table('en'), ko = table('ko');
  assert.deepEqual(Object.keys(ko).sort(), Object.keys(en).sort());
  const need = new Set();
  for (const m of METRICS) for (const prefix of ['metric', 'months', 'days', 'models', 'col']) need.add(`data.${prefix}.${m}`);
  for (const k of ['i', 'o', 'w', 'r', 'x']) need.add(`data.type.${k}`);
  for (const k of ['zero', 'first', 'none', 'same', 'up', 'down', 'times']) need.add(`data.delta.${k}`);
  for (const k of ['counted', 'partial', 'unavailable', 'failed', 'skipped']) need.add(`data.cov.${k}`);
  for (const k of ['none', 'same', 'up', 'down', 'times']) need.add(`data.delta.soFar.${k}`);
  need.add('data.bar.both');
  for (const k of ['partial', 'incomplete']) { need.add(`data.flag.${k}`); need.add(`data.tag.${k}`); need.add(`data.bar.${k}`); }
  for (const k of ['chart', 'table']) need.add(`data.view.${k}`);
  for (const k of ['months', 'days']) need.add(`data.csv.${k}`);
  for (const k of ['prev', 'next']) need.add(`data.month.${k}`);
  for (const name of FIXTURES) {
    const p = load(name);
    // 도구의 이름은 고유 명사라 표가 아니라 data/tools.js 에 있다: 픽스처의 모든 도구와 거친 앱이 id 그대로 나오지 않는다
    for (const a of buildModel(p).agents) for (const word of agentName(a.id, p.agentInfo).split(' · ')) assert.match(word, /^[A-Z]/, `${name}: ${a.id}`);
    for (const s of p.sources ?? []) { need.add(`data.source.${s.id}`); if (s.status === 'skipped') need.add(`data.skip.${s.reason}`); }
    for (const c of p.coverage ?? []) need.add(`data.tool.${c.id}`);
  }
  for (const key of need) { assert.ok(key in en, `en: ${key}`); assert.ok(key in ko, `ko: ${key}`); }
  // 소스에서 만들어 쓰는 키의 머리말이 표에 실제로 있는지(오타 방지)
  const source = readFileSync(join(root, 'src', 'ui', 'panels', 'data.js'), 'utf8');
  for (const [, prefix] of source.matchAll(/t\(`(data\.[a-zA-Z.]*)\$\{/g)) assert.ok(Object.keys(en).some((k) => k.startsWith(prefix)), `data.js: ${prefix}…`);
  for (const [, key] of source.matchAll(/(?:\bt|\bhas)\('(data\.[^']+)'/g)) assert.ok(key in en, `data.js: ${key}`);
  // 쓰지 않는 문구가 남지 않게: 표의 모든 키는 소스에 글자 그대로 있거나 만들어 쓰는 머리말에 맞는다
  const prefixes = [...source.matchAll(/`data\.([a-zA-Z.]*)\$\{/g)].map((m) => `data.${m[1]}`);
  for (const key of Object.keys(en)) assert.ok(source.includes(`'${key}'`) || prefixes.some((p) => key.startsWith(p)), `쓰지 않는 문구: ${key}`);
  // 복수형 문장은 숫자 count 와 함께 쓴다
  for (const [key, value] of Object.entries(en)) if (typeof value === 'object') assert.match(source, new RegExp(`'${key.replaceAll('.', '\\.')}', \\{ count:`), `${key}: count`);
});

// ── 화면 (선택): DATA_BROWSER=1 node --test tools/data.test.mjs
const browserTest = process.env.DATA_BROWSER === '1' ? test : test.skip;
browserTest('화면: 표로 보기 · 달 고르기 · 화살표 키 · CSV · 기간과 언어', async () => {
  const { chromium } = await import('playwright-core');
  const { NO_WEBGL_ARGS, watch, ready } = await import('./browser.mjs');
  for (const name of ['medium', 'huge']) assert.ok(existsSync(join(root, 'out', `${name}.html`)), `out/${name}.html 이 없습니다: pnpm fixtures`);
  const browser = await chromium.launch({ channel: 'chrome', headless: true, args: NO_WEBGL_ARGS });
  try {
    const context = await browser.newContext({ viewport: { width: 1100, height: 900 }, locale: 'en-US', acceptDownloads: true });
    const page = await context.newPage();
    const problems = watch(page, []);
    await page.goto(`file://${join(root, 'out', 'huge.html')}#mode=data&freeze=1`);
    await ready(page, problems);
    const payload = load('huge'), model = buildModel(payload);
    // WebGL 이 없으면 이 화면이 리포트 전체다
    assert.equal(await page.locator('.data').count(), 1);
    assert.equal(await page.locator('.data__notice').count(), 1);
    assert.equal((await page.locator('.data__hero').textContent()).replace(/\D/g, ''), String(model.totals.total));
    // 달 고르기: 막대를 누르면 그 달의 날짜가 아래에 나온다
    const months = page.locator('.data__card--months .data-chart__col');
    assert.equal(await months.count(), model.months.length);
    await months.nth(3).click();
    assert.equal(await months.nth(3).getAttribute('aria-pressed'), 'true');
    assert.equal(await page.locator('.data__card--days .data-chart__col').count(), 30); // 2024년 4월
    assert.ok(await months.nth(3).evaluate((n) => n === document.activeElement), '다시 그린 뒤에도 포커스가 같은 막대에 있다');
    // 화살표로 옮기고 Enter 로 고른다
    await page.keyboard.press('ArrowRight');
    assert.ok(await months.nth(4).evaluate((n) => n === document.activeElement));
    assert.equal(await page.locator('.data__tip:not([hidden])').count(), 1, '키보드 포커스에도 툴팁이 뜬다');
    await page.keyboard.press('Enter');
    assert.equal(await months.nth(4).getAttribute('aria-pressed'), 'true');
    assert.equal(await page.locator('.data__card--days .data-chart__col').count(), 31);
    // 표로 보기: 진짜 표, 합계 줄은 모델의 합계
    await page.locator('.data__card--months [data-key="view:months:table"]').click();
    assert.equal(await page.locator('.data__card--months table tbody tr').count(), model.months.length);
    // 칸에는 정확한 값과 줄인 값이 함께 있다: 낭독기가 읽는 것은 정확한 값이다
    const sumCell = page.locator('.data__card--months table tfoot td').last();
    assert.equal((await sumCell.locator('.data__num-full').textContent()).replace(/\D/g, ''), String(model.totals.total));
    assert.equal(await sumCell.locator('.data__num-short').getAttribute('aria-hidden'), 'true');
    assert.equal(await page.locator('.data__card--months table th[scope="col"]').count() > 2, true);
    // CSV: 페이지 안에서 만든 파일 (네트워크 없음)
    const [download] = await Promise.all([page.waitForEvent('download'), page.locator('[data-key="csv:months"]').click()]);
    assert.equal(download.suggestedFilename(), 'token-usage-monthly-all.csv');
    assert.equal(readFileSync(await download.path(), 'utf8'), monthlyCsv(model));
    // 도구를 끄면 합계가 줄고 남은 계열의 색은 그대로다
    const colors = () => page.locator('.data__chip').evaluateAll((list) => list.map((n) => [n.dataset.key, n.querySelector('.data__key').style.background]));
    const before = await colors();
    await page.locator('.data__chip').first().click();
    assert.deepEqual(await colors(), before);
    const firstSeries = buildSeries(model.agents, payload.agentInfo).list[0];
    const rest = model.agents.filter((a) => !firstSeries.agents.includes(a.id)).reduce((n, a) => n + a.total, 0);
    assert.equal((await page.locator('.data__hero').textContent()).replace(/\D/g, ''), String(rest));
    await page.locator('.data__chip').first().click();
    // 기간: 한 해만 보면 그 해의 달만, 색은 그대로
    await page.locator('[data-key="period:2025"]').click();
    const y2025 = buildModel(payload, { from: '2025-01-01', to: '2025-12-31' });
    assert.equal((await page.locator('.data__hero').textContent()).replace(/\D/g, ''), String(y2025.totals.total));
    const now = Object.fromEntries(await colors());
    for (const [key, color] of before) if (key in now) assert.equal(now[key], color);
    // 언어를 바꾸면 고른 것은 그대로 두고 글자만 다시 쓴다
    await page.locator('[data-key="metric:cost"]').click();
    await page.evaluate(() => { const select = document.querySelector('select'); select.value = 'ko'; select.dispatchEvent(new Event('change', { bubbles: true })); });
    await page.waitForFunction(() => document.documentElement.lang === 'ko');
    assert.equal(await page.locator('[data-key="metric:cost"]').getAttribute('aria-pressed'), 'true');
    assert.equal(await page.locator('[data-key="period:2025"]').getAttribute('aria-pressed'), 'true');
    assert.deepEqual(problems, []);
    // 모델 순위: 모델 이름마다 한 줄 (같은 모델을 여러 에이전트로 썼으면 에이전트를 한 칸에 나열한다)
    await page.locator('[data-key="models:more"]').click();
    assert.equal(await page.locator('.data__rank tbody tr').count(), new Set(y2025.models.map((m) => m.model)).size);
    assert.equal(await page.locator('.data__rank tbody .data__rank-via').count(), y2025.models.length);
    await page.locator('[data-key="models:more"]').click();
    // 좁은 화면: 가로로 넘치지 않고, 순위의 날짜와 에이전트 표의 모든 값이 카드 안에 보인다 (잘리지 않는다)
    await page.setViewportSize({ width: 360, height: 740 });
    await page.waitForTimeout(200);
    assert.equal(await page.evaluate(() => { const p = document.querySelector('.data').closest('.panel'); return p.scrollWidth <= p.clientWidth; }), true, '360px 에서 가로 스크롤이 없다');
    const clipped = await page.evaluate(() => [...document.querySelectorAll('.data__rank tbody td, .data__rank tbody th, .data__agents td, .data__agents th[scope="row"]')].filter((n) => {
      const a = n.getBoundingClientRect(), b = n.closest('.data__card').getBoundingClientRect();
      return a.width === 0 || a.left < b.left - 0.5 || a.right > b.right + 0.5;
    }).length);
    assert.equal(clipped, 0, '좁은 화면에서 잘리는 칸이 없다');
    assert.equal(await page.locator('.data__card--agents .data__scroll').evaluate((n) => n.scrollWidth <= n.clientWidth + 1), true, '에이전트 표는 좁은 화면에서 가로로 밀지 않는다');
    // 표로 보기: 가로로 밀어도 달 이름과 합계 칸은 남는다
    await page.locator('[data-key="view:months:table"]').click();
    const sticky = await page.locator('.data__card--months .data__scroll').evaluate((box) => {
      box.scrollLeft = box.dir === 'rtl' ? -9999 : 9999;
      const b = box.getBoundingClientRect(), row = box.querySelector('tbody tr'), name = row.firstElementChild.getBoundingClientRect(), sum = row.lastElementChild.getBoundingClientRect();
      return { scrolls: box.scrollWidth > box.clientWidth + 1, name: name.left >= b.left - 1 && name.right <= b.right + 1, sum: sum.left >= b.left - 1 && sum.right <= b.right + 1, gap: sum.left - name.right };
    });
    assert.ok(!sticky.scrolls || (sticky.name && sticky.sum && sticky.gap > 40), `붙박이 칸: ${JSON.stringify(sticky)}`);
    assert.deepEqual(problems, []);
  } finally { await browser.close(); }
});

// 표시가 붙는 달(통계로 채운 달 · 지워졌을 수 있는 달)에서도 화면이 그려지는지: 달 머리의 표시를 그리다 멈춘 적이 있다.
browserTest('화면: 채운 달과 지워졌을 수 있는 달을 골라도 그려지고, 표시의 말이 맞다', async () => {
  const { chromium } = await import('playwright-core');
  const { execFileSync } = await import('node:child_process');
  const { mkdtempSync, rmSync, writeFileSync } = await import('node:fs');
  const { tmpdir } = await import('node:os');
  const { NO_WEBGL_ARGS, watch, ready } = await import('./browser.mjs');
  const dir = mkdtempSync(join(tmpdir(), 'tur-data-'));
  const open = async (context, name, payload, want) => {
    const json = join(dir, `${name}.json`), html = join(dir, `${name}.html`);
    writeFileSync(json, JSON.stringify(payload));
    execFileSync(process.execPath, [join(root, 'build.mjs'), '--quiet', '--data', json, '--out', html]);
    const page = await context.newPage(), problems = watch(page, []);
    await page.goto(`file://${html}#mode=data&freeze=1&lang=en`);
    await ready(page, problems);
    const months = page.locator('.data__card--months .data-chart__col'), tags = [];
    for (let i = (await months.count()) - 1; i >= 0; i--) {
      await months.nth(i).click();
      assert.equal(await page.locator('.data__month-title').count(), 1, `${name}: ${i} 번째 달`);
      tags.push(...await page.locator('.data__month-head .data__tag').allTextContents());
    }
    assert.ok(tags.includes(want), `${name}: ${JSON.stringify(tags)}`);
    assert.deepEqual(problems, [], name);
    await page.close();
  };
  const browser = await chromium.launch({ channel: 'chrome', headless: true, args: NO_WEBGL_ARGS });
  try {
    const context = await browser.newContext({ viewport: { width: 1100, height: 900 }, locale: 'en-US' });
    const incomplete = load('medium'), dates = Object.keys(incomplete.days).sort(), middle = dates[Math.floor(dates.length / 2)];
    incomplete.claudeCompleteFrom = middle;
    await open(context, 'incomplete', incomplete, 'May be undercounted');
    const filled = load('medium');
    for (const date of dates.filter((d) => d < middle)) filled.days[date]['claude-stats'] = [{ m: 'claude-opus-4-6', i: 1000, o: 100, w: 0, r: 0, c: 0 }];
    filled.agentInfo = { ...filled.agentInfo, 'claude-stats': { family: 'claude', via: 'stats', costPartial: true } };
    filled.claudeStats = { from: dates[0], to: middle, tokens: 1000 };
    await open(context, 'filled', filled, 'May be inaccurate');
  } finally { await browser.close(); rmSync(dir, { recursive: true, force: true }); }
});
