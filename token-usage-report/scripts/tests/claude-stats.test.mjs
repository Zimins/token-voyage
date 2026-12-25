// Claude Code 통계로 지워진 날을 채우는 규칙. 임시 폴더와 가짜 ccusage만 쓴다.
import assert from 'node:assert/strict';
import { existsSync, readFileSync, rmSync, utimesSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import { fillDays, joinRecords, mergeRecords, statsFiles, statsRecords } from '../lib/claude-stats.mjs';
import { daysTotal, total } from '../lib/core.mjs';
import { ccusageDay, fakeBin, mkdir, readJson, runReport, scratch, sysFor, totals, write } from './helpers.mjs';

const posix = { skip: process.platform === 'win32' ? '가짜 실행 파일이 셸 스크립트라서 Windows에서는 건너뜀' : false };
const usage = (i, o, r, w) => ({ inputTokens: i, outputTokens: o, cacheReadInputTokens: r, cacheCreationInputTokens: w });
const STATS = {
  version: 2,
  lastComputedDate: '2026-03-03',
  dailyModelTokens: [
    { date: '2026-03-01', tokensByModel: { 'model-a': 100 } },
    { date: '2026-03-02', tokensByModel: { 'model-a': 300 } },
  ],
  modelUsage: { 'model-a': usage(300, 100, 3000, 600) }, // 입력+출력 400, 네 가지 합 4,000
};
const sizeOf = (rows = []) => rows.reduce((n, x) => n + x.i + x.o + x.w + x.r, 0);
const allOf = (records) => Object.values(records).reduce((n, rows) => n + sizeOf(rows), 0);
const rec = (m, n, i = n) => ({ m, n, i, o: 0, w: 0, r: 0 });
const oneModel = (days, read = 3000) => ({ // 날짜마다 입력+출력 100 만 토큰, 캐시 읽기는 read × 100 만
  version: 2, lastComputedDate: days.at(-1),
  dailyModelTokens: days.map((date) => ({ date, tokensByModel: { 'model-a': 1e6 } })),
  modelUsage: { 'model-a': usage(days.length * 1e6, 0, read * 1e6, 0) },
});

// 새 형식: 날짜별 값이 네 가지의 합이다. modelUsage 는 날짜별 값에 없는 날(지워진 날)까지 담아 훨씬 크다.
const whole = (days) => ({
  version: 5, dailyModelTokensVersion: 5, lastComputedDate: '2026-05-04',
  dailyModelTokens: Object.entries(days).map(([date, n]) => ({ date, tokensByModel: { 'model-a': n } })),
  modelUsage: { 'model-a': usage(3000, 1000, 90000, 6000) },
});

test('statsRecords: 날짜별 값이 캐시까지 담는 형식은 그 값을 나누기만 한다 (기간 전체의 비율을 곱하지 않는다)', () => {
  const records = statsRecords(whole({ '2026-05-04': 5000 }));
  assert.deepEqual(records['2026-05-04'], [{ m: 'model-a', n: 5000, i: 150, o: 50, w: 300, r: 4500, whole: true }]);
});

test('mergeRecords: 형식이 바뀌면 나눈 값의 합이 큰 쪽을 남긴다 (다시 만든 통계에는 남은 기록만 있을 수 있다)', () => {
  const old = { m: 'model-a', n: 1000, i: 750, o: 250, w: 1500, r: 7500 }; // 예전 형식: 합 10,000
  const rebuilt = (n) => ({ '2026-05-04': [{ m: 'model-a', n, i: n, o: 0, w: 0, r: 0, whole: true }] });
  const merged = (n) => mergeRecords({ '2026-05-04': [old] }, rebuilt(n))['2026-05-04'];
  assert.deepEqual(merged(5000), [old]); // 일부만 남은 날을 다시 만든 값
  assert.equal(merged(16000)[0].n, 16000);
  assert.deepEqual(mergeRecords({ '2026-05-04': [old] }, {})['2026-05-04'], [old]); // 다시 만들며 빠진 날
});

test('statsRecords: 기간 전체의 네 가지 토큰을 날짜별 값의 비율대로 나눈다', () => {
  const records = statsRecords(STATS);
  assert.deepEqual(records['2026-03-01'], [{ m: 'model-a', n: 100, i: 75, o: 25, w: 150, r: 750 }]);
  assert.equal(sizeOf(records['2026-03-02']), 3000);
  assert.equal(allOf(records), 4000); // modelUsage의 전체와 같다
});

test('statsRecords: 날짜별 값이 캐시까지 담는 형식이어도 전체 값을 넘지 않는다', () => {
  const records = statsRecords({ ...STATS, dailyModelTokens: [{ date: '2026-03-01', tokensByModel: { 'model-a': 1000 } }, { date: '2026-03-02', tokensByModel: { 'model-a': 3000 } }] });
  assert.equal(allOf(records), 4000);
  assert.equal(sizeOf(records['2026-03-01']), 1000);
});

test('statsRecords: 날짜별 값이 일부 날짜만 있으면 그 날짜의 몫만 채운다', () => {
  assert.equal(allOf(statsRecords({ ...STATS, dailyModelTokens: STATS.dailyModelTokens.slice(0, 1) })), 1000); // 400 가운데 100
});

test('statsRecords: 모르는 모양은 건너뛰고, 기간 합계가 없는 모델은 입력으로 센다', () => {
  assert.deepEqual(statsRecords(null), {});
  assert.deepEqual(statsRecords({ dailyModelTokens: 'x' }), {});
  const records = statsRecords({ dailyModelTokens: [{ date: 'nope', tokensByModel: { a: 1 } }, { date: '2026-03-01', tokensByModel: { b: 7, c: -1, d: 'x' } }] });
  assert.deepEqual(records, { '2026-03-01': [{ m: 'b', n: 7, i: 7, o: 0, w: 0, r: 0 }] });
});

test('joinRecords: 값까지 같은 기록은 복사본이라 한 번만, 다른 기록은 더한다', () => {
  const a = { '2026-03-01': [rec('model-a', 100)], '2026-03-02': [rec('model-a', 30)] };
  const b = { '2026-03-01': [rec('model-a', 100)], '2026-03-02': [rec('model-a', 50)], '2026-03-03': [rec('model-b', 7)] };
  assert.deepEqual(joinRecords([a, b]), { '2026-03-01': [rec('model-a', 100)], '2026-03-02': [rec('model-a', 80)], '2026-03-03': [rec('model-b', 7)] });
});

test('mergeRecords: 날짜 값이 줄지 않았으면 지금의 나눈 값을, 줄었거나 없으면 저장한 값을 쓴다', () => {
  const saved = { '2026-03-01': [rec('model-a', 100, 5000)], '2026-03-02': [rec('model-a', 100, 5000)], '2026-03-03': [rec('model-a', 9, 90)] };
  const fresh = { '2026-03-01': [rec('model-a', 100, 3000)], '2026-03-02': [rec('model-a', 40, 1000)] };
  assert.deepEqual(mergeRecords(saved, fresh), {
    '2026-03-01': [rec('model-a', 100, 3000)], // 비율이 바뀌어 작아진 값도 받아들인다: 큰 쪽을 고르면 부풀어 오른다
    '2026-03-02': [rec('model-a', 100, 5000)], // 파일이 다시 만들어져 그 날이 줄었다
    '2026-03-03': [rec('model-a', 9, 90)],
  });
});

test('fillDays: 지워진 날은 통계까지 채우고, 이미 읽은 날은 건드리지 않는다', () => {
  const stats = {};
  for (const date of ['2026-03-01', '2026-03-02', '2026-03-03', '2026-05-01', '2026-05-02', '2026-07-01']) stats[date] = [rec('model-a', 1000)];
  const have = (n) => new Map([['model-a', n]]);
  const known = new Map([['2026-03-02', have(400)], ['2026-03-03', have(1500)], ['2026-05-01', have(400)]]);
  const days = fillDays(stats, { known, covered: (date) => date >= '2026-04-01', recent: '2026-06-01' });
  const got = Object.fromEntries(Object.entries(days).map(([d, a]) => [d, total(a['claude-stats'])]));
  assert.deepEqual(got, {
    '2026-03-01': 1000, // 하나도 남지 않은 날
    '2026-03-02': 600, // 일부만 남은 날은 모자란 만큼
    // 2026-03-03: 이미 통계보다 많이 셌다
    // 2026-05-01: 지워지기 전에 읽은 날은 일부라도 센 것이 있으면 그대로
    '2026-05-02': 1000, // 읽은 날이라도 하나도 세지 못했으면 채운다
    // 2026-07-01: 대화 기록이 아직 남아 있는 최근
  });
});

test('fillDays: 일부만 남은 날은 모델마다 이미 센 것을 빼고 채운다', () => {
  const known = new Map([['2026-03-01', new Map([['small', 500]])]]);
  const days = fillDays({ '2026-03-01': [rec('big', 1000), rec('small', 500)] }, { known, covered: () => false, recent: '2026-06-01' });
  assert.deepEqual(days['2026-03-01']['claude-stats'].map((x) => [x.m, x.i]), [['big', 1000]]);
});

test('statsFiles: 설정 폴더가 여럿이면 모두 읽고, 없는 것은 넘어간다', (t) => {
  const home = scratch(t);
  assert.deepEqual(statsFiles(sysFor(home)), []);
  write(join(home, '.claude', 'stats-cache.json'), '{}');
  const other = join(home, 'work-claude');
  mkdir(other, 'projects');
  write(join(other, 'stats-cache.json'), '{}');
  assert.equal(statsFiles(sysFor(home, { env: { CLAUDE_CONFIG_DIR: other } })).length, 2);
});

// 대화 기록 파일을 하나 만든다. 고친 시각이 그 날짜다.
function transcript(home, date) {
  const file = write(join(home, '.claude', 'projects', 'p', `${date}.jsonl`), '{}');
  utimesSync(file, new Date(`${date}T12:00:00Z`), new Date(`${date}T12:00:00Z`));
}

const TODAY = new Date().toISOString().slice(0, 10); // 시험은 TZ=UTC 로 돈다
const ago = (days) => new Date(Date.parse(TODAY) - days * 86_400_000).toISOString().slice(0, 10);

function machine(t, { logs = [], stats = STATS, gemini = null, oldest = '2026-01-05' } = {}) {
  const root = scratch(t);
  const home = mkdir(root, 'home');
  const bin = fakeBin(root);
  const statsFile = join(home, '.claude', 'stats-cache.json');
  if (oldest) transcript(home, oldest);
  if (stats) write(statsFile, JSON.stringify(stats));
  if (gemini) write(join(home, '.gemini', 'settings.json'), gemini);
  const ccusage = write(join(root, 'ccusage.json'), JSON.stringify({ daily: logs }));
  let n = 0;
  const run = (args = [], env = {}) => {
    const json = join(root, `payload-${n++}.json`);
    const r = runReport({ home, bin, dataDir: join(root, 'data'), args: [...args, '--json', json], env: { FAKE_CCUSAGE_JSON: ccusage, ...env } });
    return { ...r, payload: existsSync(json) ? JSON.parse(readFileSync(json, 'utf8')) : null };
  };
  return { run, home, root, statsFile, history: () => readJson(join(root, 'data', 'history-v2.json')) };
}

test('리포트: 지워진 날은 통계로 채우고 알린다. 다시 실행해도 같고, 통계 파일이 없어져도 남는다', posix, (t) => {
  const m = machine(t, { logs: [ccusageDay('2026-03-02', 'claude', 500), ccusageDay('2026-03-05', 'claude', 70)] });
  const first = m.run();
  assert.equal(first.code, 0, first.err);
  assert.deepEqual(totals(first.payload), { claude: 570, 'claude-stats': 1000 + 2500 });
  assert.deepEqual(first.payload.claudeStats, { from: '2026-03-01', to: '2026-03-02', tokens: 3500 });
  assert.deepEqual(first.payload.agentInfo['claude-stats'], { family: 'claude', via: 'stats', costPartial: true });
  assert.match(first.out, /2026-03-01~2026-03-02의 지워진 Claude Code 기록은 Claude Code 통계\(stats-cache\.json\)로 채웠습니다 \(3,500 토큰, 합계에 포함\)\. 부정확할 수 있습니다/);
  assert.match(first.out, /통계에도 없는 날은 빠져 있을 수 있습니다/);
  // 누적 기록: 통계는 따로 두고, 채운 값은 days에 넣지 않는다.
  const history = m.history();
  assert.deepEqual(Object.keys(history.stats), ['2026-03-01', '2026-03-02']);
  assert.equal(history.runs.length, 1);
  assert.deepEqual(history.runs, [{ dir: '.claude', day: TODAY, from: ago(29) }]); // 보관 기간의 첫날(30일 전)은 일부가 지워졌을 수 있어 뺀다
  assert.equal(JSON.stringify(history.days).includes('claude-stats'), false);

  assert.deepEqual(totals(m.run().payload), totals(first.payload));
  const skipped = m.run(['--skip', 'claude-stats']).payload;
  assert.deepEqual([totals(skipped), skipped.claudeStats], [{ claude: 570 }, null]);
  rmSync(m.statsFile);
  assert.deepEqual(totals(m.run().payload), totals(first.payload));
});

test('리포트: 통계에만 기록이 남은 컴퓨터도 리포트를 만든다', posix, (t) => {
  const m = machine(t);
  const r = m.run();
  assert.equal(r.code, 0, r.err);
  assert.deepEqual(totals(r.payload), { 'claude-stats': 4000 });
  assert.notEqual(r.payload.claudeCompleteFrom, null);
});

test('리포트: 읽을 수 없는 통계 파일은 실패로 알리고 나머지는 그대로 센다', posix, (t) => {
  const m = machine(t, { logs: [ccusageDay('2026-03-02', 'claude', 500)], stats: null });
  write(m.statsFile, '{');
  const r = m.run();
  assert.equal(r.code, 0, r.err);
  assert.deepEqual(totals(r.payload), { claude: 500 });
  assert.equal(r.payload.sources.find((s) => s.id === 'claude-stats').status, 'error');
});

test('리포트: 설정 폴더를 복사해 둔 컴퓨터는 통계를 한 번만 센다', posix, (t) => {
  const m = machine(t);
  mkdir(m.home, '.claude', 'projects');
  mkdir(m.home, '.config', 'claude', 'projects');
  write(join(m.home, '.config', 'claude', 'stats-cache.json'), JSON.stringify(STATS));
  assert.deepEqual(totals(m.run().payload), { 'claude-stats': 4000 });
});

test('리포트: 통계의 비율이 오르내려도 저장한 값이 통계 파일보다 커지지 않는다', posix, (t) => {
  const m = machine(t, { stats: oneModel(['2026-03-01'], 20) });
  assert.deepEqual(totals(m.run().payload), { 'claude-stats': 21e6 });
  write(m.statsFile, JSON.stringify(oneModel(['2026-03-01', '2026-03-02'], 100)));
  assert.deepEqual(totals(m.run().payload), { 'claude-stats': 102e6 });
  write(m.statsFile, JSON.stringify(oneModel(['2026-03-01', '2026-03-02', '2026-03-03'], 101)));
  assert.deepEqual(totals(m.run().payload), { 'claude-stats': 104e6 });
});

test('리포트: 지워지기 전에 읽지 못한 날은 조금 남은 기록이 있어도 통계까지 채운다', posix, (t) => {
  const stats = { version: 2, dailyModelTokens: [{ date: '2026-05-04', tokensByModel: { 'model-a': 5000 } }], modelUsage: { 'model-a': usage(5000, 0, 0, 0) } };
  const past = (runs) => JSON.stringify({ version: 2, firstRun: '2026-03-01', timeZone: null, days: {}, seen: { claudeSessions: [], codexThreads: [] }, ledgers: {}, ...(runs ? { runs } : {}) });
  const run = (runs, savedAt) => {
    const m = machine(t, { logs: [ccusageDay('2026-05-04', 'claude', 20)], stats });
    const file = write(join(m.root, 'data', 'history-v2.json'), past(runs?.map((r) => ({ dir: '.claude', ...r }))));
    if (savedAt) utimesSync(file, new Date(savedAt), new Date(savedAt));
    return totals(m.run().payload);
  };
  const march = { day: '2026-03-01', from: '2026-01-31' };
  assert.deepEqual(run([march]), { claude: 20, 'claude-stats': 4980 }); // 3월에 돌리고 오랫동안 돌리지 않았다
  assert.deepEqual(run([march, { day: '2026-05-20', from: '2026-04-21' }]), { claude: 20 }); // 지워지기 전에 읽었다
  assert.deepEqual(run([]), { claude: 20, 'claude-stats': 4980 }); // 이 칸을 쓰는 버전이지만 아직 한 번도 읽지 못했다
  // 읽은 날을 적기 전의 기록: 처음 실행(03-01)과 마지막으로 저장한 때의 보관 기간만 센 것으로 본다.
  assert.deepEqual(run(null, '2026-06-01'), { claude: 20 }); // 05-04 뒤에도 저장했다
  assert.deepEqual(run(null, '2026-04-01'), { claude: 20, 'claude-stats': 4980 }); // 05-04 전에 마지막으로 돌렸다
  assert.deepEqual(run(null, '2026-09-01'), { claude: 20, 'claude-stats': 4980 }); // 그 사이에 돌렸는지는 알 수 없다: 채운다
});

test('리포트: 보관 기간을 바꿔도 이미 정한 날은 달라지지 않는다', posix, (t) => {
  const stats = { version: 2, dailyModelTokens: [{ date: '2026-05-04', tokensByModel: { 'model-a': 5000 } }], modelUsage: { 'model-a': usage(5000, 0, 0, 0) } };
  const m = machine(t, { logs: [ccusageDay('2026-05-04', 'claude', 20)], stats, oldest: ago(10) }); // 30일 넘은 기록은 지워졌다
  const settings = (days) => write(join(m.home, '.claude', 'settings.json'), JSON.stringify({ cleanupPeriodDays: days }));
  const first = totals(m.run().payload); // 처음 실행: 05-04 는 보관 기간(30일)보다 오래됐다
  assert.deepEqual(first, { claude: 20, 'claude-stats': 4980 });
  settings(3650);
  assert.deepEqual(totals(m.run().payload), first); // 늘려도 지워진 기록은 돌아오지 않는다
  settings(1);
  assert.deepEqual(totals(m.run().payload), first);
});

test('리포트: 첫 실행에서 기본 집계가 실패해도 다음 실행에서 지워진 날을 채운다', posix, (t) => {
  const stats = { version: 2, dailyModelTokens: [{ date: '2026-05-04', tokensByModel: { 'model-a': 5000 } }], modelUsage: { 'model-a': usage(5000, 0, 0, 0) } };
  const m = machine(t, { logs: [ccusageDay('2026-05-04', 'claude', 20)], stats });
  m.run(['--skip', 'ccusage']);
  assert.deepEqual(m.history().runs, []);
  assert.deepEqual(totals(m.run().payload), { claude: 20, 'claude-stats': 4980 });
});

test('리포트: 처음 적는 실행은 디스크에 남은 가장 오래된 대화 기록보다 앞선 날을 읽은 것으로 치지 않는다', posix, (t) => {
  const stats = { version: 2, dailyModelTokens: [{ date: '2026-05-04', tokensByModel: { 'model-a': 5000 } }], modelUsage: { 'model-a': usage(5000, 0, 0, 0) } };
  const first = (oldest) => {
    const m = machine(t, { logs: [ccusageDay('2026-05-04', 'claude', 20)], stats, oldest });
    write(join(m.home, '.claude', 'settings.json'), JSON.stringify({ cleanupPeriodDays: 3650 })); // 보관 기간을 뒤늦게 늘렸다
    mkdir(m.home, '.claude', 'projects'); // 대화 기록이 모두 지워져도 폴더는 남는다
    const got = totals(m.run().payload);
    return [got, m.history().runs];
  };
  // 05-04 의 기록은 늘리기 전에 지워졌고 조금만 남았다.
  assert.deepEqual(first('2026-06-01'), [{ claude: 20, 'claude-stats': 4980 }, [{ dir: '.claude', day: TODAY, from: '2026-06-01' }]]);
  // 처음부터 지우지 않은 컴퓨터: 05-04 보다 앞선 기록이 남아 있다.
  assert.deepEqual(first('2026-01-05'), [{ claude: 20 }, [{ dir: '.claude', day: TODAY, from: '2026-01-05' }]]);
  // 대화 기록이 하나도 없으면 얼마나 앞까지 있었는지 알 수 없어 최근만 친다.
  assert.deepEqual(first(null), [{ claude: 20, 'claude-stats': 4980 }, [{ dir: '.claude', day: TODAY, from: ago(29) }]]);
});

test('리포트: 설정 폴더가 여럿이면 모두 읽은 날만 센 것으로 친다', posix, (t) => {
  const stats = { version: 2, dailyModelTokens: [{ date: '2026-05-04', tokensByModel: { 'model-a': 5000 } }], modelUsage: { 'model-a': usage(5000, 0, 0, 0) } };
  const m = machine(t, { logs: [ccusageDay('2026-05-04', 'claude', 20)], stats: null, oldest: '2026-01-05' });
  write(join(m.home, '.claude', 'settings.json'), JSON.stringify({ cleanupPeriodDays: 3650 }));
  // 다른 셸에서만 CLAUDE_CONFIG_DIR 로 쓰는 폴더: 보관 기간이 기본값(30일)이고 05-04 의 기록은 지워졌다.
  const work = mkdir(m.root, 'work');
  mkdir(work, 'projects');
  write(join(work, 'stats-cache.json'), JSON.stringify(stats));
  const env = { CLAUDE_CONFIG_DIR: work };
  assert.deepEqual(totals(m.run().payload), { claude: 20 }); // 그 폴더를 아직 모른다
  const both = { claude: 20, 'claude-stats': 4980 };
  assert.deepEqual(totals(m.run([], env).payload), both); // 한 폴더의 긴 보관 기간이 다른 폴더의 날을 읽은 것으로 만들지 않는다
  assert.deepEqual(totals(m.run().payload), both); // 그 폴더가 안 보이는 셸에서 돌려도 같다
});

test('리포트: --no-history 는 통계로 채우지 않는다', posix, (t) => {
  const m = machine(t, { logs: [ccusageDay('2026-03-02', 'claude', 500)] });
  const r = m.run(['--no-history']);
  assert.deepEqual([totals(r.payload), r.payload.claudeStats], [{ claude: 500 }, null]);
});

test('리포트: Gemini CLI 기록이 있으면 30일 삭제를 알리고, 삭제를 껐으면 알리지 않는다', posix, (t) => {
  const logs = [ccusageDay('2026-03-02', 'gemini', 500)];
  const on = machine(t, { logs, stats: null }).run();
  assert.match(on.payload.geminiCompleteFrom, /^2026-\d\d-\d\d$/);
  assert.match(on.out, /이전 Gemini CLI 사용량은 실제보다 적을 수 있습니다/);
  const off = machine(t, { logs, stats: null, gemini: JSON.stringify({ general: { sessionRetention: { enabled: false } } }) }).run();
  assert.equal(off.payload.geminiCompleteFrom, null);
  assert.equal(off.out.includes('Gemini CLI 사용량은'), false);
});
