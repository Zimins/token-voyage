import assert from 'node:assert/strict';
import { test } from 'node:test';
import { toDays } from '../lib/ccusage.mjs';
import { addDays, addModels, agentInfo, agentTotals, daysTotal, isDate, isZone, list, localDate, localDay, parsePgTimestamp, row, shiftDate, sum, systemZone, total } from '../lib/core.mjs';
import { ccusageDay } from './helpers.mjs';

// 시간대를 바꿔 가며 현지 날짜로 묶이는지 본다.
function inZone(tz, fn) {
  const before = process.env.TZ;
  process.env.TZ = tz;
  try {
    return fn();
  } finally {
    if (before === undefined) delete process.env.TZ;
    else process.env.TZ = before;
  }
}

test('날짜는 UTC가 아니라 현지 달력 날짜로 묶는다', () => {
  const at = '2026-11-15T23:36:29.610Z';
  assert.equal(inZone('Asia/Seoul', () => localDay(at)), '2026-11-16');
  assert.equal(inZone('UTC', () => localDay(at)), '2026-11-15');
  assert.equal(inZone('America/Los_Angeles', () => localDay('2026-11-15T03:00:00Z')), '2026-11-14');
  assert.equal(inZone('Asia/Seoul', () => localDay(Date.UTC(2026, 11, 31, 15, 0, 0))), '2027-01-01');
});

test('시간대를 정해 주면 이 컴퓨터의 시간대와 상관없이 그 시간대의 날짜로 묶는다', () => {
  const at = '2026-11-15T23:36:29.610Z';
  for (const tz of ['UTC', 'Asia/Seoul', 'America/Los_Angeles']) {
    inZone(tz, () => {
      assert.equal(localDay(at, 'Asia/Seoul'), '2026-11-16');
      assert.equal(localDay(at, 'UTC'), '2026-11-15');
      assert.equal(localDay(Date.UTC(2026, 11, 31, 15, 0, 0), 'Asia/Seoul'), '2027-01-01');
      assert.equal(localDay('2026-03-08T09:59:59Z', 'America/Los_Angeles'), '2026-03-08'); // 서머타임이 시작되는 날
      assert.equal(localDate(new Date('2026-01-01T00:30:00+14:00'), 'Pacific/Kiritimati'), '2026-01-01');
    });
  }
  // 시간대를 주지 않으면 이 프로세스의 현지 시간과 같다.
  assert.equal(inZone('Asia/Seoul', () => localDay(at, systemZone())), inZone('Asia/Seoul', () => localDay(at)));
});

test('시간대 이름과 날짜 글자를 확인한다', () => {
  for (const ok of ['Asia/Seoul', 'UTC', 'America/Argentina/Buenos_Aires', 'Etc/GMT+9']) assert.equal(isZone(ok), true, ok);
  for (const bad of ['', null, undefined, 5, 'Mars/Olympus', 'Asia/Seoul"; rm', '../etc', ' Asia/Seoul']) assert.equal(isZone(bad), false, String(bad));
  assert.equal(isZone(systemZone()), true);
  assert.equal(isDate('2026-12-23'), true);
  for (const bad of ['2026-12', '2026-13-45', 'yesterday', null, 20261223, '2026-12-23T00:00:00Z']) assert.equal(isDate(bad), false, String(bad));
  assert.equal(shiftDate('2026-12-23', -30), '2026-11-23');
  assert.equal(shiftDate('2026-03-01', -1), '2026-02-28');
  assert.equal(shiftDate('2026-12-31', 1), '2027-01-01');
});

test('읽을 수 없는 시각은 날짜가 없다', () => {
  for (const bad of [null, undefined, '', 'not a date', NaN]) assert.equal(localDay(bad), null);
});

test('Postgres 시각 글자를 읽는다', () => {
  assert.equal(parsePgTimestamp('2026-11-15 23:36:29.610166+00'), Date.UTC(2026, 10, 15, 23, 36, 29, 610));
  assert.equal(parsePgTimestamp('2026-11-15 23:36:29+09'), Date.UTC(2026, 10, 15, 14, 36, 29));
  assert.equal(parsePgTimestamp('2026-11-15 23:36:29-05:30'), Date.UTC(2026, 10, 16, 5, 6, 29));
  assert.equal(parsePgTimestamp('2026-11-15T23:36:29Z'), Date.UTC(2026, 10, 15, 23, 36, 29));
  assert.equal(parsePgTimestamp('2026-11-15 23:36:29'), Date.UTC(2026, 10, 15, 23, 36, 29)); // 표기가 없으면 UTC
  assert.equal(parsePgTimestamp('2026-11-15 23:36:29.5+00'), Date.UTC(2026, 10, 15, 23, 36, 29, 500));
  for (const bad of ['', null, '\\N', '2026-11-15', 'yesterday']) assert.equal(parsePgTimestamp(bad), null);
});

test('데이터베이스 시각은 현지 날짜로 바뀐다', () => {
  const at = parsePgTimestamp('2026-11-30 15:30:00+00'); // 서울에서는 12월 1일 00:30
  assert.equal(inZone('Asia/Seoul', () => localDay(at)), '2026-12-01');
  assert.equal(inZone('UTC', () => localDay(at)), '2026-11-30');
});

test('행은 0 이상의 정수로 정리된다', () => {
  assert.deepEqual(row('m', { i: '12', o: 3.6, w: -5, r: null, c: '0.25' }), { m: 'm', i: 12, o: 4, w: 0, r: 0, c: 0.25 });
  assert.deepEqual(row('', {}), { m: '(모델 미상)', i: 0, o: 0, w: 0, r: 0, c: 0 });
  assert.equal(row('m', { x: 7 }).x, 7);
});

test('같은 날짜·에이전트·모델은 더해지고, 토큰도 비용도 없는 행은 빠진다', () => {
  const days = {};
  addModels(days, '2026-12-01', 'aside', [row('a', { i: 10, c: 1 }), row('b', { o: 5 })]);
  addModels(days, '2026-12-01', 'aside', [row('a', { i: 1, r: 2, c: 0.5 }), row('zero', {})]);
  addModels(days, null, 'aside', [row('a', { i: 99 })]);
  assert.deepEqual(days, {
    '2026-12-01': { aside: [{ m: 'a', i: 11, o: 0, w: 0, r: 2, c: 1.5 }, { m: 'b', i: 0, o: 5, w: 0, r: 0, c: 0 }] },
  });
  assert.equal(daysTotal(days), 18);
});

test('여러 소스가 같은 에이전트에 더할 수 있다 (multica-codex: 작업 폴더 + 데이터베이스)', () => {
  const days = {};
  addDays(days, { '2026-12-01': { 'multica-codex': [row('gpt', { i: 100 })] } });
  addDays(days, { '2026-12-01': { 'multica-codex': [row('gpt', { i: 40 })] }, '2026-12-02': { 'multica-claude': [row('opus', { o: 7 })] } });
  assert.deepEqual(agentTotals(days), { 'multica-codex': 140, 'multica-claude': 7 });
});

test('agentInfo는 모든 에이전트의 바탕 에이전트와 실행 경로를 알려 준다', () => {
  const days = { d: Object.fromEntries(['claude', 'claude-cowork', 'claude-paperclip', 'multica-claude', 'multica-codex', 'multica-pi', 'omo', 'aside'].map((a) => [a, []])) };
  assert.deepEqual(agentInfo(days), {
    aside: { family: 'aside', via: null },
    claude: { family: 'claude', via: null },
    'claude-cowork': { family: 'claude', via: 'cowork' },
    'claude-paperclip': { family: 'claude', via: 'paperclip' },
    'multica-claude': { family: 'claude', via: 'multica' },
    'multica-codex': { family: 'codex', via: 'multica' },
    'multica-pi': { family: 'pi', via: 'multica' },
    omo: { family: 'omo', via: null },
  });
});

test('agentInfo는 비용 기록이 없는 토큰이 섞인 에이전트를 costPartial로 표시한다', () => {
  const days = { d: { claude: [], 'multica-claude': [], 'multica-codex': [] } };
  assert.deepEqual(agentInfo(days, new Set(['multica-claude'])), {
    claude: { family: 'claude', via: null },
    'multica-claude': { family: 'claude', via: 'multica', costPartial: true },
    'multica-codex': { family: 'codex', via: 'multica' },
  });
});

test('ccusage 결과 변환: 이름을 바꾸거나 다른 에이전트를 뺄 수 있다', () => {
  const first = ccusageDay('2026-12-01', 'claude', 100);
  first.agents.push(...ccusageDay('2026-12-01', 'pi', 5).agents);
  const rows = [first, ccusageDay('2026-12-02', 'claude', 7)];
  assert.deepEqual(agentTotals(toDays(rows)), { claude: 107, pi: 5 });
  const cowork = toDays(rows, (agent) => (agent === 'claude' ? 'claude-cowork' : null));
  assert.deepEqual(agentTotals(cowork), { 'claude-cowork': 107 });
  assert.deepEqual(Object.keys(cowork['2026-12-01']), ['claude-cowork']);
  assert.deepEqual(toDays(undefined), {});
});

test('모델별로 나뉘지 않은 토큰은 따로 남겨 합계를 맞춘다', () => {
  const days = toDays([
    { period: '2026-12-01', agents: [{ agent: 'codex', inputTokens: 10, outputTokens: 5, cacheCreationTokens: 0, cacheReadTokens: 0, totalTokens: 21, modelBreakdowns: [{ modelName: '[openai] gpt', inputTokens: 10, outputTokens: 2, cacheCreationTokens: 0, cacheReadTokens: 0, cost: 0.1 }] }] },
  ]);
  const models = days['2026-12-01'].codex;
  assert.equal(models[0].m, 'gpt');
  assert.deepEqual(models[1], { m: '(모델 미상)', i: 0, o: 3, w: 0, r: 0, c: 0, x: 6 });
  assert.equal(total(models), 21);
});

test('모델별로 나뉘지 않은 비용도 따로 남겨 비용 합계를 맞춘다', () => {
  const agent = (extra) => ({
    agent: 'pi', inputTokens: 10, outputTokens: 0, cacheCreationTokens: 0, cacheReadTokens: 0, totalTokens: 10,
    modelBreakdowns: [{ modelName: 'm', inputTokens: 10, outputTokens: 0, cacheCreationTokens: 0, cacheReadTokens: 0, cost: 0.19327 }], ...extra,
  });
  // ccusage가 에이전트 비용을 모델 비용의 합보다 크게 알려 준 경우 (실제 데이터의 2026-10-27 pi와 같은 모양)
  const models = toDays([{ period: '2026-10-27', agents: [agent({ totalCost: 0.20639 })] }])['2026-10-27'].pi;
  assert.equal(models.length, 2);
  assert.deepEqual({ ...models[1], c: undefined }, { m: '(모델 미상)', i: 0, o: 0, w: 0, r: 0, c: undefined, x: 0 });
  assert.ok(Math.abs(sum(models, 'c') - 0.20639) < 1e-12);
  assert.equal(total(models), 10);
  // 비용이 같거나(소수 오차 포함) 에이전트 비용이 없으면 남는 행을 만들지 않는다.
  assert.equal(toDays([{ period: 'd', agents: [agent({ totalCost: 0.19327 + 1e-13 })] }]).d.pi.length, 1);
  assert.equal(toDays([{ period: 'd', agents: [agent({})] }]).d.pi.length, 1);
  assert.equal(toDays([{ period: 'd', agents: [agent({ totalCost: 0.1 })] }]).d.pi.length, 1); // 모델 합보다 작으면 깎지 않는다
});

test('목록 인자', () => {
  assert.deepEqual(list(' aside, ,cursor,'), ['aside', 'cursor']);
  assert.deepEqual(list(undefined), []);
});
