import assert from 'node:assert/strict';
import { test } from 'node:test';
import { agentTotals, row } from '../lib/core.mjs';
import { ledgerDays, sessionTokens } from '../lib/ledger.mjs';
import { TABLES, bucketUsage, copyReader, dbSessions, heldByLegacy, legacyExcess, ranHere } from '../lib/multica.mjs';
import { copyBlock } from './helpers.mjs';

const KST = { zone: 'Asia/Seoul' }; // 날짜를 나눌 시간대는 이 컴퓨터의 시간대와 상관없이 정해 준다

const MACHINE = { daemonIds: new Set(['daemon-here']), host: 'test-mac.local', home: '/Users/me' };
const RUNTIMES = [
  { id: 'rt-here', daemon_id: 'daemon-here', legacy_daemon_id: null, device_info: 'Test-Mac.local · codex-cli 1.0' },
  { id: 'rt-host', daemon_id: 'daemon-old', legacy_daemon_id: null, device_info: 'test-mac · claude 2.0' },
  { id: 'rt-legacy', daemon_id: 'daemon-new', legacy_daemon_id: 'daemon-here', device_info: null },
  { id: 'rt-other', daemon_id: 'daemon-other', legacy_daemon_id: null, device_info: 'Other-PC · codex-cli 1.0' },
];
const task = (id, session, runtime = 'rt-here', extra = {}) => ({ id, runtime_id: runtime, session_id: session, retired_session_id: null, work_dir: null, ...extra });
const usage = (id, taskId, provider, tokens, at = '2026-12-01 03:00:00+00') => ({
  id, task_id: taskId, provider, model: `${provider}-model`, input_tokens: String(tokens), output_tokens: '0', cache_read_tokens: '0', cache_write_tokens: '0', created_at: at,
});
const none = () => ({ claude: new Set(), codex: new Set() });

test('COPY 블록에서 필요한 표와 열만 읽는다', () => {
  const rows = [];
  const read = copyReader(TABLES, (table, r) => rows.push([table, r]));
  const text = [
    '-- PostgreSQL database dump',
    copyBlock('agent_runtime', ['id', 'workspace_id', 'daemon_id', 'device_info'], [{ id: 'rt', workspace_id: 'w', daemon_id: 'd', device_info: 'Host · x' }]),
    copyBlock('secrets', ['id', 'value'], [{ id: '1', value: 'do-not-read' }]),
    copyBlock('task_usage', ['id', 'task_id', 'provider', 'model', 'input_tokens', 'output_tokens', 'cache_read_tokens', 'cache_write_tokens', 'created_at', 'extra'], [
      { id: 'u1', task_id: 't1', provider: 'codex', model: 'a\\tb', input_tokens: 5, output_tokens: 1, cache_read_tokens: 2, cache_write_tokens: null, created_at: '2026-12-01 00:00:00+00', extra: 'x' },
    ]),
    'COPY public.task_usage (id) FROM stdin;', 'short\textra-column', '\\.',
  ].join('\n');
  for (const line of text.split('\n')) read(line);
  assert.deepEqual(rows.map(([table]) => table), ['agent_runtime', 'task_usage']); // 열 수가 맞지 않는 마지막 줄은 읽지 않는다
  assert.deepEqual(rows[0][1], { id: 'rt', daemon_id: 'd', legacy_daemon_id: null, device_info: 'Host · x' }); // 덤프에 없는 열은 null
  assert.equal(rows[1][1].model, 'a\tb');
  assert.equal(rows[1][1].cache_write_tokens, null);
  assert.equal('extra' in rows[1][1], false);
});

test('이 컴퓨터에서 돌아간 작업만 고른다', () => {
  const [here, host, legacy, other] = RUNTIMES;
  assert.equal(ranHere(task('t', 's'), here, MACHINE), true); // 데몬 id
  assert.equal(ranHere(task('t', 's'), host, MACHINE), true); // 컴퓨터 이름 (도메인 부분은 무시)
  assert.equal(ranHere(task('t', 's'), legacy, MACHINE), true); // 예전 데몬 id
  assert.equal(ranHere(task('t', 's'), other, MACHINE), false);
  // 런타임 기록이 없으면 작업 폴더가 이 홈 아래인지로 판단한다
  assert.equal(ranHere(task('t', 's', null, { work_dir: '/Users/me/multica_workspaces/ws/task/workdir' }), undefined, MACHINE), true);
  assert.equal(ranHere(task('t', 's', null, { work_dir: '/Users/me-too/x' }), undefined, MACHINE), false);
  assert.equal(ranHere(task('t', 's', null), undefined, MACHINE), false);
});

test('버킷 규칙: 파일에서 센 세션은 빼고, 나머지만 multica-claude / multica-codex로 더한다', () => {
  const tables = {
    agent_runtime: RUNTIMES,
    agent_task_queue: [
      task('t1', 'claude-on-disk'), task('t2', 'claude-gone'), task('t3', 'codex-on-disk'), task('t4', 'codex-gone'),
      task('t5', 'elsewhere', 'rt-other'), task('t6', null), task('t7', 'other-tool'),
      task('t8', 'new-id', 'rt-here', { retired_session_id: 'CODEX-ON-DISK' }), // 예전 세션 id가 디스크에 있다
    ],
    task_usage: [
      usage('u1', 't1', 'claude', 1000), usage('u2', 't2', 'claude', 200), usage('u3', 't3', 'codex', 3000), usage('u4', 't4', 'codex', 40),
      usage('u4', 't4', 'codex', 40), // 같은 행이 두 번 나와도 한 번만
      usage('u5', 't5', 'codex', 5000), usage('u6', 't6', 'codex', 6000), usage('u7', 't7', 'opencode', 7000),
      usage('u8', 't8', 'codex', 8000), usage('u9', 'missing-task', 'codex', 9000), usage('u10', 't4', 'codex', 5, 'broken'),
    ],
  };
  const covered = { claude: new Set(['claude-on-disk']), codex: new Set(['codex-on-disk']) };
  const { days, stats, ledgers, held } = bucketUsage(tables, MACHINE, covered, KST);
  assert.deepEqual(agentTotals(days), { 'multica-codex': 40, 'multica-claude': 200 });
  assert.deepEqual(stats, { rows: 10, added: 2, covered: 3, inHistory: 0, otherMachine: 2, otherProvider: 1, noSession: 1, unreadable: 1 });
  assert.deepEqual(days['2026-12-01']['multica-claude'], [{ m: 'claude-model', i: 200, o: 0, w: 0, r: 0, c: 0 }]);
  assert.deepEqual(held, { claude: [], codex: [] });

  // 장부에는 이 컴퓨터의 세션이 모두 들어간다. 어느 것을 합계에 넣을지는 실행할 때마다 다시 정하기 때문이다.
  assert.deepEqual([...ledgers['multica-claude'].sessions.keys()].sort(), ['claude-gone', 'claude-on-disk']);
  assert.deepEqual([...ledgers['multica-codex'].sessions.keys()].sort(), ['codex-gone', 'codex-on-disk', 'new-id']);
  assert.deepEqual(ledgers['multica-codex'].sessions.get('new-id').ids, ['new-id', 'codex-on-disk']); // id는 소문자로 맞춘다
  assert.deepEqual([ledgers['multica-claude'].kind, ledgers['multica-claude'].costless, ledgers['multica-codex'].kind], ['claude', true, 'codex']);
  // 가린 것 없이 묶으면 전부, 같은 세션 모음으로 가리면 위와 같은 값이 나온다.
  assert.deepEqual(agentTotals(ledgerDays('multica-codex', ledgers['multica-codex'].sessions).days), { 'multica-codex': 11040 });
  assert.deepEqual(agentTotals(ledgerDays('multica-codex', ledgers['multica-codex'].sessions, covered.codex).days), { 'multica-codex': 40 });
});

test('데이터베이스 시각(UTC)은 정해 준 시간대의 날짜로 묶는다', () => {
  const tables = {
    agent_runtime: RUNTIMES,
    agent_task_queue: [task('t1', 's1')],
    task_usage: [usage('u1', 't1', 'codex', 10, '2026-11-30 14:59:59+00'), usage('u2', 't1', 'codex', 20, '2026-11-30 15:00:00.5+00')],
  };
  const { days, ledgers } = bucketUsage(tables, MACHINE, none(), KST);
  assert.deepEqual(Object.keys(days).sort(), ['2026-11-30', '2026-12-01']); // 서울 시각 23:59와 00:00
  assert.equal(days['2026-12-01']['multica-codex'][0].i, 20);
  assert.deepEqual(ledgers['multica-codex'].sessions.get('s1').rows, [['2026-11-30', 'codex-model', 10, 0, 0, 0, 0], ['2026-12-01', 'codex-model', 20, 0, 0, 0, 0]]);
  assert.deepEqual(Object.keys(bucketUsage(tables, MACHINE, none(), { zone: 'UTC' }).days), ['2026-11-30']);
});

test('같은 세션을 쓰는 작업들은 한 세션으로 모이고, 세션마다 처음·마지막 시각을 안다', () => {
  const { sessions, stats } = dbSessions({
    agent_runtime: RUNTIMES,
    agent_task_queue: [task('t1', 'S-1'), task('t2', 's-1'), task('t3', 's-2')],
    task_usage: [usage('u1', 't1', 'claude', 10, '2026-12-01 01:00:00+00'), usage('u2', 't2', 'claude', 5, '2026-12-03 01:00:00+00'), usage('u3', 't3', 'claude', 1, '2026-12-02 01:00:00+00')],
  }, MACHINE, 'UTC');
  assert.deepEqual([...sessions.keys()], ['claude|s-1', 'claude|s-2']);
  const s1 = sessions.get('claude|s-1');
  assert.deepEqual([s1.tokens, s1.first, s1.last], [15, Date.UTC(2026, 11, 1, 1), Date.UTC(2026, 11, 3, 1)]);
  assert.deepEqual([...s1.perDay], [['2026-12-01', 10], ['2026-12-03', 5]]);
  assert.equal(stats.rows, 3);
});

// ── 버전 1 누적 기록과의 대조 ────────────────────────────────────────────────
const V1_FIRST = '2026-12-05';
const legacyOf = (excess, extra = {}) => ({ firstRun: V1_FIRST, lastRun: Date.parse('2026-12-12T00:00:00Z'), excess, ...extra });

test('버전 1 기록이 지금 디스크에 남은 것보다 더 품고 있는 양은 Claude에 대해서만 잰다', () => {
  const saved = { '2026-12-09': { claude: [row('opus', { i: 1500 })], pi: [row('p', { i: 9 })], codex: [row('g', { i: 800 })] }, '2026-12-10': { claude: [row('opus', { i: 50 })] }, '2026-12-11': { claude: 'broken' } };
  const current = { '2026-12-09': { claude: [row('opus', { i: 1000 })], codex: [row('g', { i: 100 })] }, '2026-12-10': { claude: [row('opus', { i: 70 })] } };
  // Multica의 Codex 작업은 작업마다 따로 둔 홈에서 돌아 버전 1의 기본 집계에 들어간 적이 없다. 그래서 codex는 보지 않는다.
  assert.deepEqual(legacyExcess(saved, current), { '2026-12-09': 500 });
  assert.deepEqual(legacyExcess(saved, {}), { '2026-12-09': 1500, '2026-12-10': 50 });
  assert.deepEqual(legacyExcess(undefined, current), {});
});

test('버전 1 기록에서 넘어올 때: 예전 기록이 이미 품고 있는 세션은 더하지 않는다', () => {
  // 버전 1 기록에는 "이미 센 세션" 목록이 없다. 12월 9일의 claude 값에 지금은 지워진 세션 둘(300, 200)이 들어 있다.
  const legacy = legacyOf({ '2026-12-09': 500 });
  const tables = {
    agent_runtime: RUNTIMES,
    agent_task_queue: [task('t1', 'early-gone'), task('t2', 'late-a'), task('t3', 'late-b'), task('t4', 'other-day'), task('t5', 'codex-gone')],
    task_usage: [
      usage('u1', 't1', 'claude', 400, '2026-12-09 01:00:00+00'), // 같은 날의 다른 세션: 여유분에 함께 들어가지 않는다
      usage('u2', 't2', 'claude', 300, '2026-12-09 05:00:00+00'),
      usage('u3', 't3', 'claude', 200, '2026-12-09 06:00:00+00'),
      usage('u4', 't4', 'claude', 60, '2026-12-10 06:00:00+00'), // 예전 기록이 더 품고 있지 않은 날
      usage('u5', 't5', 'codex', 500, '2026-12-09 06:00:00+00'), // Codex 세션은 대조하지 않는다
    ],
  };
  const { days, stats, held } = bucketUsage(tables, MACHINE, none(), { ...KST, legacy });
  assert.deepEqual(held, { claude: ['late-a', 'late-b'], codex: [] }); // 품고 있는 양(500)을 정확히 채우는 조합
  assert.deepEqual(agentTotals(days), { 'multica-claude': 460, 'multica-codex': 500 });
  assert.equal(stats.inHistory, 2);

  // 큰 세션 하나가 예전 기록에 든 경우에는 큰 것부터 채운 쪽이 더 많이 채운다.
  const big = bucketUsage(
    { agent_runtime: RUNTIMES, agent_task_queue: [task('t1', 'in-history'), task('t2', 'gone-before')], task_usage: [usage('u1', 't1', 'claude', 480, '2026-12-09 01:00:00+00'), usage('u2', 't2', 'claude', 100, '2026-12-09 05:00:00+00')] },
    MACHINE, none(), { ...KST, legacy },
  );
  assert.deepEqual(big.held.claude, ['in-history']);
  assert.deepEqual(agentTotals(big.days), { 'multica-claude': 100 });

  // 여유분이 없으면(버전 2 기록, 또는 아직 재지 못한 경우) 모두 더한다.
  assert.deepEqual(agentTotals(bucketUsage(tables, MACHINE, none(), KST).days), { 'multica-claude': 960, 'multica-codex': 500 });
  assert.deepEqual(agentTotals(bucketUsage(tables, MACHINE, none(), { ...KST, legacy: legacyOf(null) }).days), { 'multica-claude': 960, 'multica-codex': 500 });
  // 대화 기록이 지금 디스크에 있는 세션은 "예전에 세고 지워진 세션"일 수 없으므로 후보가 아니다.
  const present = bucketUsage(tables, MACHINE, none(), { ...KST, legacy, onDisk: { claude: new Set(['late-a']), codex: new Set() } });
  assert.deepEqual(present.held.claude, ['early-gone']); // 남은 후보 중 가장 많이 채우는 것
});

test('버전 1이 실행되던 때 대화 기록이 있었을 수 없는 세션은 예전 기록에 든 것으로 보지 않는다', () => {
  // 예전 기록이 12월 1일과 11월 1일에 각각 1,000을 더 품고 있다 (다른 세션의 대화 기록이 지워져서 생긴 양).
  const legacy = legacyOf({ '2026-11-01': 1000, '2026-12-01': 1000, '2026-12-20': 1000 });
  const s = (id, tokens, at) => {
    const { sessions } = dbSessions({ agent_runtime: RUNTIMES, agent_task_queue: [task('t', id)], task_usage: [usage('u', 't', 'claude', tokens, at)] }, MACHINE, 'UTC');
    return [...sessions.values()][0];
  };
  const inWindow = s('in-window', 200, '2026-12-01 03:00:00+00'); // 첫 실행(12-05) 때 대화 기록이 남아 있었을 수 있다
  const expired = s('expired', 200, '2026-11-01 03:00:00+00'); // 보존 기간 30일이 지나 첫 실행 전에 이미 지워졌다
  const later = s('later', 200, '2026-12-20 03:00:00+00'); // 버전 1의 마지막 실행(12-12)보다 뒤에 시작했다
  assert.deepEqual([...heldByLegacy([inWindow, expired, later], legacy, 30)].map((x) => [...x.ids][0]), ['in-window']);
  // 보존 기간이 더 길면 11월 1일 세션도 버전 1이 셌을 수 있다.
  assert.deepEqual([...heldByLegacy([inWindow, expired, later], legacy, 60)].map((x) => [...x.ids][0]).sort(), ['expired', 'in-window']);
  // 버전 1이 언제 실행됐는지 모르면 날짜로는 가리지 않는다.
  assert.equal(heldByLegacy([inWindow, expired, later], { firstRun: null, lastRun: null, excess: legacy.excess }, 30).size, 3);
  assert.equal(sessionTokens({ rows: [['d', 'm', 1, 2, 3, 4, 0]] }), 10);
});
