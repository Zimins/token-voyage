import assert from 'node:assert/strict';
import { test } from 'node:test';
import { agentTotals, row } from '../lib/core.mjs';
import { decodeLedgers, decodeSessions, encodeLedgers, encodeSessions, ledgerDays, ledgerRows, mergeLedger, pruneLedger, sessionTokens } from '../lib/ledger.mjs';

const item = (day, tokens, model = 'model-a', cost = 0) => ({ day, usage: row(model, { i: tokens, c: cost }) });
const session = (ids, ...items) => ({ ids, rows: ledgerRows(items) });

test('세션의 줄은 같은 날짜·모델끼리 합치고 빈 줄은 버린다', () => {
  const rows = ledgerRows([item('2026-12-01', 10, 'a', 0.5), item('2026-12-01', 5, 'a', 0.25), item('2026-12-02', 7, 'a'), item('2026-12-01', 3, 'b'), item('2026-12-03', 0)]);
  assert.deepEqual(rows, [['2026-12-01', 'a', 15, 0, 0, 0, 0.75], ['2026-12-02', 'a', 7, 0, 0, 0, 0], ['2026-12-01', 'b', 3, 0, 0, 0, 0]]);
  assert.equal(sessionTokens({ rows }), 25);
});

test('이미 센 세션을 빼고 날짜·에이전트별로 묶는다', () => {
  const sessions = new Map([
    ['s1', session(['s1'], item('2026-12-01', 100), item('2026-12-02', 40))],
    ['s2', session(['s2', 'old-id'], item('2026-12-01', 7))], // 세션 id가 바뀐 작업: 예전 id로도 가린다
    ['', session([], item('2026-12-01', 1))], // id를 모르는 기록은 가릴 수 없다
  ]);
  const all = ledgerDays('multica-claude', sessions);
  assert.deepEqual(agentTotals(all.days), { 'multica-claude': 148 });
  assert.deepEqual([all.counted, all.skipped], [3, 0]);
  const some = ledgerDays('multica-claude', sessions, new Set(['s1', 'old-id', '']));
  assert.deepEqual(agentTotals(some.days), { 'multica-claude': 1 });
  assert.deepEqual([some.counted, some.skipped], [1, 2]);
  assert.deepEqual(Object.keys(some.days), ['2026-12-01']);
});

test('저장해 둔 세션과 새로 읽은 세션: 같은 세션은 큰 쪽, 원본에서 사라진 세션은 그대로 둔다', () => {
  const saved = new Map([
    ['a', session(['a'], item('2026-12-01', 100))],
    ['b', session(['b'], item('2026-12-01', 50))], // 새 덤프에서는 사라졌다
    ['c', session(['c'], item('2026-12-01', 30))],
    ['d-old', session(['d-old'], item('2026-12-01', 5))], // 새 덤프에서는 세션 id가 바뀌어 d-new의 예전 id로 나온다
  ]);
  const fresh = new Map([
    ['a', session(['a'], item('2026-12-01', 100), item('2026-12-02', 20))], // 작업이 더 진행됐다
    ['c', session(['c'], item('2026-12-01', 10))], // 원본이 줄었다 (있을 수 없는 일이지만 큰 쪽을 지킨다)
    ['d-new', session(['d-new', 'd-old'], item('2026-12-01', 9))],
    ['e', session(['e'], item('2026-12-03', 1))],
  ]);
  const merged = mergeLedger(saved, fresh);
  assert.deepEqual([...merged.keys()].sort(), ['a', 'b', 'c', 'd-new', 'e']);
  assert.deepEqual(Object.fromEntries([...merged].map(([k, s]) => [k, sessionTokens(s)])), { a: 120, b: 50, c: 30, 'd-new': 9, e: 1 });
  assert.deepEqual(merged.get('d-new').ids.sort(), ['d-new', 'd-old']);
  // 같은 것을 다시 합쳐도 늘지 않는다.
  assert.deepEqual(agentTotals(ledgerDays('x', mergeLedger(merged, fresh)).days), agentTotals(ledgerDays('x', merged).days));
  assert.equal(mergeLedger(undefined, undefined).size, 0);
  assert.equal(mergeLedger(saved, undefined).size, 4);
});

test('파일에서 센 것으로 확정된 세션은 장부에서 지운다', () => {
  const sessions = new Map([['a', session(['a'], item('d', 1))], ['b', session(['b', 'b0'], item('d', 2))], ['', session([], item('d', 3))]]);
  assert.deepEqual([...pruneLedger(sessions, new Set(['b0'])).keys()], ['a', '']);
  assert.equal(pruneLedger(sessions, new Set()).size, 3);
});

test('파일에 넣고 꺼내도 그대로다', () => {
  const sessions = new Map([['a', session(['a'], item('2026-12-01', 1, 'm', 0.5))], ['b', session(['b', 'b0'], item('2026-12-01', 2))], ['', session([], item('2026-12-01', 3))]]);
  const encoded = encodeSessions(sessions);
  assert.deepEqual(Object.keys(encoded.a), ['rows']); // id가 키 하나뿐이면 적지 않는다
  assert.deepEqual(encoded.b.ids, ['b', 'b0']);
  assert.deepEqual(decodeSessions(JSON.parse(JSON.stringify(encoded))), sessions);

  const ledgers = { 'multica-claude': { kind: 'claude', costless: true, sessions }, 'claude-paperclip': { kind: 'claude', costless: false, sessions: new Map() } };
  const stored = JSON.parse(JSON.stringify(encodeLedgers(ledgers)));
  assert.deepEqual(Object.keys(stored), ['multica-claude']); // 빈 장부는 적지 않는다
  assert.deepEqual(decodeLedgers(stored), { 'multica-claude': ledgers['multica-claude'] });
  assert.deepEqual(decodeLedgers(undefined), {});
});

test('모양이 맞지 않는 장부는 받지 않는다', () => {
  const rows = [['2026-12-01', 'm', 1, 0, 0, 0, 0]];
  for (const bad of [
    [], 'x', { a: null }, { a: { kind: 'claude' } }, { a: { kind: 'other', sessions: {} } },
    { a: { kind: 'claude', sessions: { s: { rows: [['2026-12-01', 'm', 1, 0, 0, 0]] } } } }, // 칸이 모자란 줄
    { a: { kind: 'claude', sessions: { s: { rows: [['2026-12-01', 'm', -1, 0, 0, 0, 0]] } } } },
    { a: { kind: 'claude', sessions: { s: { rows: [['2026-12-01', 'm', '1', 0, 0, 0, 0]] } } } },
    { a: { kind: 'claude', sessions: { s: { rows, ids: 'x' } } } },
    { a: { kind: 'claude', sessions: { s: null } } },
  ]) {
    assert.equal(decodeLedgers(bad), null, JSON.stringify(bad));
  }
});
