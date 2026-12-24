import assert from 'node:assert/strict';
import { existsSync, lstatSync, readdirSync, readlinkSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import { agentTotals } from '../lib/core.mjs';
import { ledgerDays } from '../lib/ledger.mjs';
import { record } from '../sources/aside.mjs';
import { linkAll, stage } from '../sources/claude-cowork.mjs';
import { summarize } from '../sources/cursor.mjs';
import { LABEL, addResult, readRunLog, toSessions } from '../sources/paperclip.mjs';
import { mkdir, scratch } from './helpers.mjs';

const KST = 'Asia/Seoul'; // 날짜를 나눌 시간대는 이 컴퓨터의 시간대와 상관없이 정해 준다

const logLine = (ts, chunk, stream = 'stdout') => JSON.stringify({ ts, stream, chunk });
const result = (uuid, modelUsage, session = 'sess-1') => JSON.stringify({ type: 'result', uuid, session_id: session, modelUsage });

test('Paperclip 로그: 조각난 stdout을 이어 result 이벤트를 읽고, 같은 result는 한 번만 센다', async () => {
  const usageA = { 'claude-opus-4-6[1m]': { inputTokens: 10, outputTokens: 20, cacheReadInputTokens: 300, cacheCreationInputTokens: 4, costUSD: 1.5 } };
  const usageB = { 'claude-haiku-4-5': { inputTokens: 1, outputTokens: 2, cacheReadInputTokens: 0, cacheCreationInputTokens: 0, costUSD: 0.01 } };
  const first = result('r-1', usageA);
  const lines = [
    logLine('2026-03-10T14:00:00Z', '{"type":"system","subtype":"init"}\n'),
    logLine('2026-03-10T14:59:00Z', first.slice(0, 25)), // 한 줄이 여러 조각으로 나뉘어 온다
    logLine('2026-03-10T15:00:01Z', `${first.slice(25)}\n{"type":"assistant","message":"result"}\n`),
    logLine('2026-03-10T15:00:02Z', `${result('r-1', usageA)}\n`), // 같은 result가 다시 나옴
    logLine('2026-03-10T15:00:03Z', '{"type":"result"', 'stderr'), // stderr는 보지 않는다
    'not json',
    logLine('2026-03-11T01:00:00Z', result('r-2', usageB, 'sess-2')), // 마지막 줄에 줄바꿈이 없어도 읽는다
  ];
  const bySession = {};
  const seen = new Set();
  await readRunLog(lines, (ts, event) => addResult(bySession, seen, 'run.ndjson', ts, event, KST));
  assert.deepEqual(Object.keys(bySession), ['sess-1', 'sess-2']);
  const sessions = toSessions(bySession);
  assert.deepEqual(sessions.get('sess-1'), { ids: ['sess-1'], rows: [['2026-03-11', 'claude-opus-4-6', 10, 20, 4, 300, 1.5]] });
  const all = ledgerDays(LABEL, sessions);
  assert.deepEqual(all.days, {
    '2026-03-11': {
      'claude-paperclip': [
        { m: 'claude-opus-4-6', i: 10, o: 20, w: 4, r: 300, c: 1.5 }, // UTC 15:00 = 서울 다음 날 00:00, [1m] 표시는 뗀다
        { m: 'claude-haiku-4-5', i: 1, o: 2, w: 0, r: 0, c: 0.01 },
      ],
    },
  });
  assert.deepEqual(agentTotals(all.days), { 'claude-paperclip': 337 });

  // 대화 기록으로 이미 센 세션은 뺀다.
  const some = ledgerDays(LABEL, sessions, new Set(['sess-1']));
  assert.equal(some.skipped, 1);
  assert.deepEqual(agentTotals(some.days), { 'claude-paperclip': 3 });

  // 다른 시간대로 나누면 날짜가 달라진다. 세션 id가 없는 결과는 한데 모이고 가려지지 않는다.
  const utc = {};
  await readRunLog(lines, (ts, event) => addResult(utc, new Set(), 'run.ndjson', ts, { ...event, session_id: undefined }, 'UTC'));
  assert.deepEqual(Object.keys(utc), ['']);
  assert.deepEqual(toSessions(utc).get('').ids, []);
  assert.deepEqual(Object.keys(ledgerDays(LABEL, toSessions(utc), new Set([''])).days).sort(), ['2026-03-10', '2026-03-11']);
});

test('Aside 기록: (provider, responseId)가 같으면 같은 요청이다', () => {
  const base = { provider: 'openai', model: 'gpt-x', responseId: 'resp-1', timestamp: Date.UTC(2026, 11, 1, 16, 0, 0), input: 10, output: 5, cacheRead: 100, cacheWrite: 0, cost: 0.02 };
  const a = record(base, 'db|1', KST);
  assert.equal(a.key, 'openai|resp-1');
  assert.equal(a.day, '2026-12-02'); // 현지 날짜
  assert.deepEqual(a.usage, { m: 'gpt-x', i: 10, o: 5, w: 0, r: 100, c: 0.02 });
  assert.equal(record(base, 'db|1', 'UTC').day, '2026-12-01');
  assert.equal(record({ ...base, provider: 'anthropic' }, 'db|2', KST).key, 'anthropic|resp-1');
  assert.equal(record({ ...base, responseId: null }, 'db|3', KST).key, 'db|3'); // id가 없으면 위치로 구분
  assert.equal(record({ ...base, timestamp: null, at: 1796140800000 }, 'x', KST).day, '2026-12-02'); // 메시지에 시각이 없으면 이벤트 시각
  assert.equal(record({ ...base, timestamp: null, at: null }, 'x', KST), null);
});

test('Cursor: 원본과 백업에 같은 메시지가 있어도 한 번만 세고, 합계가 아니라 하한값으로 알린다', () => {
  const rows = [
    { usage: 'u-1', bubble: 'bubbleId:a:1', input: 1000, output: 200, created: '2025-12-03T10:00:00Z' },
    { usage: 'u-1', bubble: 'bubbleId:a:1', input: 1000, output: 200, created: '2025-12-03T10:00:00Z' }, // 백업
    { usage: null, bubble: 'bubbleId:a:2', input: 50, output: 0, created: 1764900000000 },
    { usage: null, bubble: 'bubbleId:a:3', input: 0, output: 0, created: '2025-11-01T00:00:00Z' },
  ];
  assert.deepEqual(summarize(rows, KST), { id: 'cursor', status: 'partial', tokens: 1250, from: '2025-12', to: '2025-12' });
  assert.deepEqual(summarize([], KST), { id: 'cursor', status: 'unavailable' });
  // 해를 주면 그 해의 메시지만 센다. 날짜를 모르는 메시지는 뺀다.
  const mixed = [...rows, { usage: 'y26', bubble: 'b', input: 7, output: 0, created: '2026-02-01T00:00:00Z' }, { usage: 'none', bubble: 'b', input: 9, output: 0, created: null }];
  assert.deepEqual(summarize(mixed, KST, '2026'), { id: 'cursor', status: 'partial', tokens: 7, from: '2026-02', to: '2026-02' });
  assert.deepEqual(summarize(rows, KST, '2026'), { id: 'cursor', status: 'unavailable' });
  // 달이 바뀌는 순간의 메시지는 정해 준 시간대의 달로 간다.
  const edge = [{ usage: 'u', bubble: 'b', input: 1, output: 0, created: '2025-11-30T15:30:00Z' }];
  assert.equal(summarize(edge, KST).from, '2025-12');
  assert.equal(summarize(edge, 'UTC').from, '2025-11');
});

test('링크 폴더: Windows에서는 정션으로, 그 밖에서는 폴더 링크로 만든다', (t) => {
  const root = scratch(t);
  const dirs = [{ dir: mkdir(root, 'real', 'a'), name: 'a' }, { dir: mkdir(root, 'real', 'b'), name: 'b' }];
  const calls = [];
  const link = (target, path, type) => calls.push({ target, path, type });
  assert.equal(linkAll(join(root, 'w'), dirs, { platform: 'win32', link }), true);
  assert.deepEqual(calls.map((c) => c.type), ['junction', 'junction']);
  assert.deepEqual(calls.map((c) => c.path), [join(root, 'w', '0__a'), join(root, 'w', '1__b')]);
  calls.length = 0;
  assert.equal(linkAll(join(root, 'm'), dirs, { platform: 'darwin', link }), true);
  assert.deepEqual(calls.map((c) => c.type), ['dir', 'dir']);

  // 소스가 넘기는 것과 같은 모양의 ctx로 불러도 운영 체제가 전해진다 (예전에는 ctx.platform을 읽어 늘 'dir'이었다).
  const real = join(root, 'staging');
  const ctx = { sys: { platform: process.platform }, disabled: new Set() };
  assert.equal(stage(ctx, real, 'projects', dirs, dirs.map((d) => d.dir)), real);
  assert.deepEqual(readdirSync(join(real, 'projects')), ['0__a', '1__b']);
  assert.equal(lstatSync(join(real, 'projects', '0__a')).isSymbolicLink(), true);
  assert.equal(readlinkSync(join(real, 'projects', '0__a')).replace(/[\\/]$/, ''), dirs[0].dir);

  // 링크를 만들 수 없으면 폴더 목록을 넘기고, 그것도 안 되면 이유를 알린다.
  const noLink = { sys: { platform: 'win32' }, disabled: new Set(['symlink']) };
  assert.equal(stage(noLink, join(root, 's2'), 'projects', dirs, ['C:\\a', 'C:\\b']), 'C:\\a,C:\\b');
  assert.equal(existsSync(join(root, 's2')), false);
  assert.throws(() => stage(noLink, join(root, 's3'), 'projects', dirs, ['C:\\a,b']), (e) => e.reason === 'no-symlink');
  assert.throws(() => stage(noLink, join(root, 's4'), 'projects', dirs, ['x'.repeat(30_001)]), (e) => e.reason === 'no-symlink');
  assert.equal(linkAll(join(root, 'f'), dirs, { platform: 'linux', link: () => { throw new Error('EPERM'); } }), false);
});

test('Cursor: 메시지가 아주 많아도 센다', async (t) => {
  // 예전에는 조회 결과를 push(...rows)로 펼쳐 넣다가 12만 행쯤에서 "Maximum call stack size exceeded"로 실패했다.
  const { default: cursor } = await import('../sources/cursor.mjs');
  let sqlite;
  try {
    sqlite = await import('node:sqlite');
  } catch {
    return t.skip('이 Node에는 node:sqlite가 없음');
  }
  const home = scratch(t);
  const dir = mkdir(home, 'Library', 'Application Support', 'Cursor', 'User', 'globalStorage');
  const db = new sqlite.DatabaseSync(join(dir, 'state.vscdb'));
  db.exec('create table cursorDiskKV (key text primary key, value blob)');
  db.exec('begin');
  const insert = db.prepare('insert into cursorDiskKV values (?, ?)');
  const N = 130_000;
  for (let i = 0; i < N; i++) insert.run(`bubbleId:c:${i}`, JSON.stringify({ usageUuid: `u-${i}`, tokenCount: { inputTokens: 2, outputTokens: 1 }, createdAt: '2025-12-03T10:00:00Z' }));
  db.exec('commit');
  db.close();
  const ctx = { sys: { home, env: {}, platform: 'darwin' }, zone: KST, disabled: new Set() };
  const out = await cursor.collect(ctx);
  assert.deepEqual(out.coverage, [{ id: 'cursor', status: 'partial', tokens: N * 3, from: '2025-12', to: '2025-12' }]);
  assert.deepEqual(readdirSync(dir), ['state.vscdb']); // 원본 옆에 다른 파일이 생기지 않는다
});
