import assert from 'node:assert/strict';
import { chmodSync, readdirSync, readFileSync, statSync, utimesSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import { row } from '../lib/core.mjs';
import { HISTORY_FILE, HISTORY_VERSION, HistoryError, LEGACY_FILE, loadHistory, mergeDays, mergeSeen, migrateV1, parseHistory, saveHistory } from '../lib/history.mjs';
import { mkdir, scratch, write } from './helpers.mjs';

const V1 = {
  version: 1,
  firstRun: '2026-12-01',
  days: {
    '2026-11-30': { claude: [{ m: 'opus', i: 1, o: 2, w: 3, r: 4, c: 0.5 }] },
    '2026-12-01': { codex: [{ m: 'gpt', i: 10, o: 0, w: 0, r: 0, c: 0, x: 5 }] },
  },
};
const SEEN = { claudeSessions: ['s1'], codexThreads: [] };
const LEDGERS = { 'multica-claude': { kind: 'claude', costless: true, sessions: new Map([['s9', { ids: ['s9'], rows: [['2026-12-01', 'm', 5, 0, 0, 0, 0]] }]]) } };

test('버전 1 기록은 날짜를 잃지 않고 버전 2로 바뀐다', () => {
  const h = migrateV1(structuredClone(V1), { lastRun: 1798017560000 });
  assert.equal(h.version, HISTORY_VERSION);
  assert.equal(h.firstRun, '2026-12-01');
  assert.deepEqual(h.days, V1.days);
  assert.deepEqual(h.seen, { claudeSessions: [], codexThreads: [] });
  assert.deepEqual(h.ledgers, {});
  assert.equal(h.timeZone, null); // 버전 1은 시간대를 적지 않았다. 옮기는 쪽이 지금 시간대를 적는다.
  // 예전 기록과 Multica DB를 아직 대조하지 않았다는 표시. 버전 1이 처음·마지막으로 실행된 때를 함께 둔다.
  assert.deepEqual(h.legacy, { firstRun: '2026-12-01', lastRun: 1798017560000, excess: null });
});

test('버전 표시가 없는 옛 파일도 버전 1로 읽는다', () => {
  const h = migrateV1({ firstRun: '2026-12-01', days: V1.days });
  assert.deepEqual(h.days, V1.days);
  assert.deepEqual(h.legacy, { firstRun: '2026-12-01', lastRun: null, excess: null });
});

test('버전 2 기록은 그대로 읽고, 이상한 id는 버린다', () => {
  const raw = { version: 2, firstRun: '2026-12-01', timeZone: 'Asia/Seoul', days: V1.days, seen: { claudeSessions: ['a', '', 3, 'b'], codexThreads: 'x' } };
  const h = parseHistory(raw);
  assert.deepEqual(h.seen, { claudeSessions: ['a', 'b'], codexThreads: [] });
  assert.equal(h.timeZone, 'Asia/Seoul');
  assert.equal(h.legacy, null);
  assert.deepEqual(h.ledgers, {});
  const legacy = { firstRun: '2026-11-01', lastRun: 5, excess: { '2026-11-30': 12 } };
  assert.deepEqual(parseHistory({ ...raw, legacy }).legacy, legacy);
});

test('읽을 수 없는 기록은 오류로 알린다', () => {
  for (const bad of [null, [], 'text', { version: 3, days: {} }, { version: 'x' }, { version: 0 }, { version: 1, days: {} }, { days: {} }]) {
    assert.throws(() => parseHistory(bad), HistoryError, JSON.stringify(bad));
  }
  for (const bad of [null, [], 'text', { version: 2, days: {} }, { version: 'x' }, { version: 1, days: [] }, { version: 0 }]) {
    assert.throws(() => migrateV1(bad), HistoryError, JSON.stringify(bad));
  }
});

test('모양이 맞지 않는 날짜·행·항목은 다시 저장되기 전에 오류로 알린다', () => {
  const good = { m: 'a', i: 1, o: 0, w: 0, r: 0, c: 0 };
  const badDays = [
    { '2026-12-01': { claude: [null] } }, // 빈 행
    { '2026-12-01': { claude: [{ ...good, i: '1' }] } },
    { '2026-12-01': { claude: [{ ...good, c: null }] } },
    { '2026-12-01': { claude: [{ ...good, x: 'many' }] } },
    { '2026-12-01': { claude: [{ i: 1, o: 0, w: 0, r: 0, c: 0 }] } }, // 모델 이름이 없다
    { '2026-12-01': { claude: 'x' } },
    { '2026-12-01': null },
    { 'not-a-date': { claude: [good] } },
  ];
  for (const days of badDays) {
    assert.throws(() => migrateV1({ version: 1, firstRun: '2026-12-01', days }), HistoryError, JSON.stringify(days));
    assert.throws(() => parseHistory({ version: 2, firstRun: '2026-12-01', days }), HistoryError, JSON.stringify(days));
  }
  const base = { version: 2, firstRun: '2026-12-01', days: {} };
  for (const extra of [
    { firstRun: 'yesterday' }, { firstRun: 20261201 }, { timeZone: 'Mars/Olympus' }, { timeZone: 9 }, { ledgers: [] },
    { ledgers: { x: { kind: 'claude', sessions: { s: { rows: [[1]] } } } } }, { legacy: 'yes' }, { legacy: { excess: { '2026-12-01': 'much' } } },
  ]) {
    assert.throws(() => parseHistory({ ...base, ...extra }), HistoryError, JSON.stringify(extra));
  }
  assert.throws(() => migrateV1({ version: 1, firstRun: 'NaN-NaN-NaN', days: {} }), HistoryError);
  assert.equal(parseHistory({ ...base, firstRun: null }).firstRun, null);
});

test('날짜·에이전트별로 큰 쪽을 남긴다', () => {
  const days = {
    '2026-12-01': { claude: [row('opus', { i: 100 })], codex: [row('gpt', { i: 5 })] },
    '2026-12-02': { claude: [row('opus', { i: 7 })] },
  };
  mergeDays(days, {
    '2026-11-01': { claude: [row('opus', { i: 50 })] }, // 지금은 로그가 없는 날: 기록에서 살린다
    '2026-12-01': { claude: [row('opus', { i: 90 })], codex: [row('gpt', { i: 9 })], pi: [row('p', { o: 1 })] },
    '2026-12-02': { claude: [row('opus', { i: 7 })], broken: 'x', empty: [] },
    '2026-12-03': null,
  });
  assert.equal(days['2026-11-01'].claude[0].i, 50);
  assert.equal(days['2026-12-01'].claude[0].i, 100); // 새로 센 값이 더 크다
  assert.equal(days['2026-12-01'].codex[0].i, 9); // 저장된 값이 더 크다
  assert.equal(days['2026-12-01'].pi[0].o, 1);
  assert.deepEqual(Object.keys(days['2026-12-02']), ['claude']);
  assert.equal(days['2026-12-03'], undefined);
});

test('같은 결과를 다시 합쳐도 늘어나지 않는다', () => {
  const fresh = () => ({ '2026-12-01': { claude: [row('opus', { i: 100, c: 2 })], 'multica-codex': [row('gpt', { r: 30 })] } });
  const once = mergeDays(fresh(), undefined);
  const twice = mergeDays(fresh(), JSON.parse(JSON.stringify(once)));
  assert.deepEqual(twice, once);
});

test('이미 센 세션 목록은 겹치지 않게 합친다', () => {
  assert.deepEqual(mergeSeen(['b', 'a'], ['c', 'a']), ['a', 'b', 'c']);
  assert.deepEqual(mergeSeen(undefined, undefined), []);
});

test('저장하고 다시 읽는다 (임시 파일이 남지 않는다)', (t) => {
  const dir = join(scratch(t), 'data');
  const file = join(dir, HISTORY_FILE);
  assert.equal(loadHistory(dir), null);
  saveHistory(file, { firstRun: '2026-12-01', timeZone: 'Asia/Seoul', days: V1.days, seen: SEEN, ledgers: LEDGERS });
  assert.deepEqual(readdirSync(dir), [HISTORY_FILE]);
  const { savedAt, ...h } = loadHistory(dir);
  assert.ok(Math.abs(Date.now() - savedAt) < 60_000, '파일을 마지막으로 쓴 시각');
  assert.deepEqual(h, { version: 2, firstRun: '2026-12-01', timeZone: 'Asia/Seoul', days: V1.days, seen: SEEN, ledgers: LEDGERS, legacy: null, file, migratedFrom: null });
  const legacy = { firstRun: '2026-12-01', lastRun: 7, excess: { '2026-11-30': 3 } };
  saveHistory(file, { firstRun: '2026-12-01', timeZone: 'UTC', days: {}, seen: h.seen, legacy });
  assert.deepEqual(JSON.parse(readFileSync(file, 'utf8')), { version: 2, firstRun: '2026-12-01', timeZone: 'UTC', days: {}, seen: SEEN, ledgers: {}, legacy });
});

test('예전 history.json은 한 번 읽어 옮기기만 하고 고치지 않는다', (t) => {
  const dir = scratch(t);
  const old = write(join(dir, LEGACY_FILE), JSON.stringify(V1));
  utimesSync(old, new Date('2026-12-20T00:00:00Z'), new Date('2026-12-20T00:00:00Z'));
  const before = { text: readFileSync(old, 'utf8'), mtime: statSync(old).mtimeMs };

  const h = loadHistory(dir);
  assert.equal(h.migratedFrom, old);
  assert.equal(h.file, join(dir, HISTORY_FILE));
  assert.deepEqual(h.days, V1.days);
  assert.equal(h.legacy.lastRun, Date.parse('2026-12-20T00:00:00Z')); // 버전 1이 마지막으로 실행된 때 = 그 파일이 쓰인 때
  saveHistory(h.file, { firstRun: h.firstRun, timeZone: 'Asia/Seoul', days: h.days, seen: SEEN, legacy: h.legacy });
  assert.deepEqual({ text: readFileSync(old, 'utf8'), mtime: statSync(old).mtimeMs }, before);
  assert.deepEqual(readdirSync(dir).sort(), [HISTORY_FILE, LEGACY_FILE].sort());

  // 새 파일이 생긴 뒤에는 예전 파일을 보지 않는다. 예전 스크립트가 history.json을 다시 써도 (깨뜨려도) 새 기록은 그대로다.
  write(old, JSON.stringify({ version: 1, firstRun: '2020-01-01', days: {} }));
  const again = loadHistory(dir);
  assert.equal(again.migratedFrom, null);
  assert.equal(again.firstRun, '2026-12-01');
  assert.deepEqual(again.seen, SEEN);
  write(old, '{"version":1,"days":{');
  assert.deepEqual(loadHistory(dir).days, V1.days);
});

test('깨진 파일은 오류로 알리고 건드리지 않는다', (t) => {
  const dir = scratch(t);
  // 새 파일이 깨졌으면 예전 파일이 멀쩡해도 그쪽으로 돌아가지 않는다 (그러면 그사이 기록을 잃는다).
  write(join(dir, LEGACY_FILE), JSON.stringify(V1));
  const file = write(join(dir, HISTORY_FILE), '{"version":2,"days":{');
  assert.throws(() => loadHistory(dir), (e) => e instanceof HistoryError && e.file === file);
  assert.equal(readFileSync(file, 'utf8'), '{"version":2,"days":{');

  const other = scratch(t);
  const legacy = write(join(other, LEGACY_FILE), '{"version":1,"days":{');
  assert.throws(() => loadHistory(other), (e) => e instanceof HistoryError && e.file === legacy);
  write(legacy, JSON.stringify({ version: 2, days: {} })); // history.json인데 버전 1이 아니다
  assert.throws(() => loadHistory(other), HistoryError);
  const asDir = scratch(t); // 파일 자리에 폴더가 있는 경우
  mkdir(asDir, HISTORY_FILE);
  assert.throws(() => loadHistory(asDir), HistoryError);
});

test('저장하지 못하면 오류를 던지고 임시 파일을 남기지 않는다', { skip: process.platform === 'win32' || process.getuid?.() === 0 }, (t) => {
  const dir = scratch(t);
  const file = write(join(dir, HISTORY_FILE), JSON.stringify({ version: 2, firstRun: '2026-12-01', days: {} }));
  chmodSync(dir, 0o555);
  try {
    assert.throws(() => saveHistory(file, { firstRun: '2026-12-01', timeZone: 'UTC', days: V1.days, seen: SEEN }), /EACCES|EPERM/);
    assert.deepEqual(readdirSync(dir), [HISTORY_FILE]);
    assert.deepEqual(JSON.parse(readFileSync(file, 'utf8')).days, {});
  } finally {
    chmodSync(dir, 0o755); // 시험 폴더를 지울 수 있게 되돌린다
  }
});
