// 리뷰에서 나온 상황을 가짜 홈 폴더에서 끝까지 따라 해 본다. 가짜 ccusage(fake-ccusage.mjs)가 가짜 홈의 파일을 실제로 읽어 세므로,
// 파일을 지우거나 옮기면 집계도 그대로 바뀐다. npx와 pg_restore는 가짜 스크립트라서 네트워크를 쓰지 않는다.
import assert from 'node:assert/strict';
import { chmodSync, existsSync, readFileSync, readdirSync, realpathSync, renameSync, rmSync, statSync, symlinkSync, truncateSync, utimesSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import { copyBlock, fakeBin, grand, mkdir, readJson, readLines, runReport, scratch, startReport, totals, write } from './helpers.mjs';

const posix = { skip: process.platform === 'win32' ? '가짜 실행 파일이 셸 스크립트라서 Windows에서는 건너뜀' : false };
const HISTORY = 'history-v2.json';
const uuid = (c) => `${c.repeat(8)}-${c.repeat(4)}-4${c.repeat(3)}-8${c.repeat(3)}-${c.repeat(12)}`;
const [A, B, C, X] = ['a', 'b', 'c', 'e'].map(uuid);
const sourceOf = (payload, id) => payload.sources.find((s) => s.id === id);
const cells = (payload) => Object.fromEntries(Object.entries(payload.days).map(([day, agents]) => [day, totals({ days: { [day]: agents } })]));
const alive = (pid) => {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
};
const until = async (check, ms = 5000) => {
  const end = Date.now() + ms;
  while (!check() && Date.now() < end) await new Promise((r) => setTimeout(r, 20));
  return check();
};

// 가짜 컴퓨터. 사용 기록 한 줄은 { day 또는 ts, tokens }이고, 가짜 ccusage가 같은 형식을 읽는다.
function world(t, { runners = ['npx'] } = {}) {
  const root = realpathSync(scratch(t));
  const home = mkdir(root, 'home');
  const bin = fakeBin(root, { runners });
  const tmp = mkdir(root, 'tmp');
  const log = join(root, 'calls.jsonl');
  write(join(home, '.multica', 'daemon.id'), 'daemon-here\n');
  const text = (key, items) => `${items.map((x, i) => JSON.stringify({ id: `${key}-${i}`, ...x })).join('\n')}\n`;
  let n = 0;
  const w = {
    root, home, bin, tmp, log,
    // Claude 대화 기록: <설정 폴더>/projects/-work/<세션 id>.jsonl
    transcript: (session, items, dir = join(home, '.claude')) => write(join(dir, 'projects', '-work', `${session}.jsonl`), text(session, items)),
    // Codex rollout: <Codex 홈>/sessions/2026/rollout-…-<스레드 id>.jsonl
    rollout: (thread, items, codexHome = join(home, '.codex')) => write(join(codexHome, 'sessions', '2026', `rollout-2026-12-01T00-00-00-${thread}.jsonl`), text(thread, items)),
    // Multica가 기본 Codex 홈 아래에 두는 rollout: ~/.codex/multica-sessions/<워크스페이스>/…
    multicaSession: (thread, items) => write(join(home, '.codex', 'multica-sessions', 'ws', `rollout-2026-12-01T00-00-00-${thread}.jsonl`), text(thread, items)),
    // Multica 작업 폴더의 Codex 홈
    taskHome: (task, base = join(home, 'multica_workspaces')) => join(base, 'ws', task, 'codex-home'),
    // Multica 야간 백업: sessions = [{ id, provider, rows: [[시각, 토큰]…] }]
    dump(sessions) {
      const tasks = sessions.map((s, i) => ({ id: `t${i}`, runtime_id: 'rt', session_id: s.id, retired_session_id: null, work_dir: null }));
      const usage = sessions.flatMap((s, i) =>
        s.rows.map(([at, tokens], j) => ({
          id: `u-${s.id}-${j}`, task_id: `t${i}`, provider: s.provider, model: 'model-a', input_tokens: tokens, output_tokens: 0, cache_read_tokens: 0, cache_write_tokens: 0, created_at: at,
        })),
      );
      write(
        join(home, '.multica', 'backups', 'multica-test.dump'),
        [
          copyBlock('agent_runtime', ['id', 'daemon_id', 'legacy_daemon_id', 'device_info'], [{ id: 'rt', daemon_id: 'daemon-here', legacy_daemon_id: null, device_info: 'x' }]),
          copyBlock('agent_task_queue', ['id', 'runtime_id', 'session_id', 'retired_session_id', 'work_dir'], tasks),
          copyBlock('task_usage', ['id', 'task_id', 'provider', 'model', 'input_tokens', 'output_tokens', 'cache_read_tokens', 'cache_write_tokens', 'created_at'], usage),
        ].join('\n'),
      );
    },
    args: (dataDir, args = []) => ({ home, bin, dataDir: join(root, dataDir), args, env: { TMPDIR: tmp, FAKE_CCUSAGE_LOG: log } }),
    run(dataDir, args = [], env = {}, cwd) {
      const json = join(root, `payload-${n++}.json`);
      const base = w.args(dataDir, [...args, '--json', json]);
      const r = runReport({ ...base, env: { ...base.env, ...env }, cwd });
      return { ...r, payload: existsSync(json) ? readJson(json) : null, dataDir: join(root, dataDir), history: () => readJson(join(root, dataDir, HISTORY)) };
    },
    calls: () => readLines(log),
  };
  return w;
}

// ── 시간대 ───────────────────────────────────────────────────────────────────
test('다른 시간대에서 다시 실행해도 누적 기록이 부풀지 않는다', posix, (t) => {
  const w = world(t);
  // 자정 무렵의 사용: 서울에서는 모두 12월 2일, UTC에서는 1일과 2일로 갈린다.
  w.transcript('s1', [{ ts: '2026-12-01T16:00:00Z', tokens: 100 }, { ts: '2026-12-02T03:00:00Z', tokens: 50 }]);
  w.dump([{ id: 'db-only', provider: 'claude', rows: [['2026-12-01 16:30:00+00', 200], ['2026-12-02 04:00:00+00', 30]] }]);
  const result = JSON.stringify({ type: 'result', uuid: 'r1', session_id: 'pc-1', modelUsage: { 'model-a': { inputTokens: 7, outputTokens: 0, cacheReadInputTokens: 0, cacheCreationInputTokens: 0, costUSD: 1 } } });
  write(join(w.home, '.paperclip', 'instances', 'default', 'data', 'run-logs', 'co', 'agent', 'run-1.ndjson'), `${JSON.stringify({ ts: '2026-12-01T17:00:00Z', stream: 'stdout', chunk: `${result}\n` })}\n`);

  const seoul = w.run('data', [], { TZ: 'Asia/Seoul' });
  assert.equal(seoul.code, 0, seoul.err);
  const expected = { '2026-12-02': { claude: 150, 'multica-claude': 230, 'claude-paperclip': 7 } };
  assert.deepEqual(cells(seoul.payload), expected);
  assert.equal(seoul.history().timeZone, 'Asia/Seoul');
  assert.equal(seoul.payload.today.length, 10);
  assert.doesNotMatch(seoul.out, /시간대/);

  // 같은 데이터 폴더를 UTC인 셸(또는 다른 나라로 가져간 노트북)에서 실행. 예전에는 날짜를 다시 나눈 값과 저장해 둔 값 중
  // 큰 쪽이 날짜마다 남아서 합계가 늘었고(실제 데이터에서 +16.9%), 저장되어 되돌릴 수 없었다.
  for (const tz of ['UTC', 'America/Los_Angeles', 'Asia/Seoul']) {
    const again = w.run('data', [], { TZ: tz });
    assert.equal(again.code, 0, again.err);
    assert.deepEqual(cells(again.payload), expected, tz);
    assert.equal(grand(again.payload), 387);
    assert.equal(again.history().timeZone, 'Asia/Seoul');
    assert.equal(/참고: 날짜는 누적 기록을 처음 만든 시간대\(Asia\/Seoul\)로 나눴습니다. 이 컴퓨터의 지금 시간대는 /.test(again.out), tz !== 'Asia/Seoul', tz);
  }
  // 모든 ccusage 호출이 저장해 둔 시간대를 설정 파일로 받는다.
  assert.deepEqual([...new Set(w.calls().map((c) => c.config.defaults.timezone))], ['Asia/Seoul']);

  // 누적 기록이 없으면 지금 시간대로 나눈다 (UTC에서는 날짜가 갈린다). 합계는 같다.
  const fresh = w.run('fresh', [], { TZ: 'UTC' });
  assert.deepEqual(cells(fresh.payload), { '2026-12-01': { claude: 100, 'multica-claude': 200, 'claude-paperclip': 7 }, '2026-12-02': { claude: 50, 'multica-claude': 30 } });
  assert.equal(fresh.history().timeZone, 'UTC');
  assert.deepEqual(cells(w.run('data', ['--no-history'], { TZ: 'UTC' }).payload), cells(fresh.payload));
});

test('버전 1 기록을 옮길 때는 지금 시간대를 적어 두고 그 뒤로 계속 쓴다', posix, (t) => {
  const w = world(t);
  w.transcript('s1', [{ ts: '2026-12-01T16:00:00Z', tokens: 100 }]);
  write(join(w.root, 'data', 'history.json'), JSON.stringify({ version: 1, firstRun: '2026-12-02', days: { '2026-12-02': { claude: [{ m: 'model-a', i: 100, o: 0, w: 0, r: 0, c: 1 }] } } }));
  const first = w.run('data', [], { TZ: 'Asia/Seoul' });
  assert.deepEqual(cells(first.payload), { '2026-12-02': { claude: 100 } });
  assert.equal(first.history().timeZone, 'Asia/Seoul');
  assert.deepEqual(cells(w.run('data', [], { TZ: 'UTC' }).payload), { '2026-12-02': { claude: 100 } });
});

// ── 읽는 폴더 ────────────────────────────────────────────────────────────────
test('CODEX_HOME이나 CLAUDE_CONFIG_DIR가 정해져 있어도 기본 홈을 빼놓지 않는다', posix, (t) => {
  const w = world(t);
  w.rollout(A, [{ day: '2026-12-01', tokens: 1000 }]); // ~/.codex
  w.rollout(B, [{ day: '2026-12-01', tokens: 300 }], join(w.home, '.codex-second'));
  w.multicaSession(C, [{ day: '2026-12-01', tokens: 20 }]); // ~/.codex/multica-sessions (Multica가 실행한 Codex 작업)
  w.transcript('main', [{ day: '2026-12-01', tokens: 50 }]); // ~/.claude
  w.transcript('profile', [{ day: '2026-12-01', tokens: 4 }], join(w.home, 'other-profile'));

  const plain = w.run('plain', ['--no-history']);
  assert.deepEqual(totals(plain.payload), { claude: 50, codex: 1300, 'multica-codex': 20 });

  // ~/.zshrc가 Codex를 `env CODEX_HOME="$HOME/.codex-second" codex`로 실행하면, 그 안에서 실행한 스크립트가 이 값을 물려받는다.
  // 예전에는 ~/.codex(1,000)와 그 아래 multica-sessions가 아무 경고 없이 빠졌다.
  const wrapped = w.run('wrapped', ['--no-history'], { CODEX_HOME: join(w.home, '.codex-second'), CLAUDE_CONFIG_DIR: join(w.home, 'other-profile') });
  assert.equal(wrapped.code, 0, wrapped.err);
  assert.deepEqual(totals(wrapped.payload), { claude: 54, codex: 1300, 'multica-codex': 20 });
  const main = w.calls().filter((c) => c.cwd.endsWith('/ccusage')).at(-1);
  assert.deepEqual(main.CODEX_HOME.split(','), [join(w.home, '.codex-second'), join(w.home, '.codex')]);
  assert.deepEqual(main.CLAUDE_CONFIG_DIR.split(','), [join(w.home, 'other-profile'), join(w.home, '.claude')]);
});

test('PI_AGENT_DIR가 omo 폴더를 가리켜도 기본 집계가 실패하지 않고, omo 기록이 다른 이름으로 세어지지 않는다', posix, (t) => {
  const w = world(t);
  w.transcript('s1', [{ day: '2026-12-01', tokens: 10 }]);
  mkdir(w.home, '.omo', 'agent', 'sessions');
  mkdir(w.home, '.multica', 'pi-sessions');
  mkdir(w.home, '.pi', 'agent', 'sessions');
  const custom = mkdir(w.home, 'custom-pi');
  const call = (env) => {
    const r = w.run('data', ['--no-history', '--only', 'ccusage'], env);
    assert.equal(r.code, 0, r.err);
    const last = w.calls().at(-1);
    return [last.config.pi.stores.map((s) => s.name), last.PI_AGENT_DIR];
  };
  assert.deepEqual(call({}), [['omo', 'multica-pi'], null]);
  // omo 안에서 실행한 경우. 진짜 ccusage는 이 변수와 omo 저장소가 겹치면 설정을 통째로 거부하고("pi.stores name 'omo' paths
  // overlap default pi store") 기본 집계 전체가 빠진다. 저장소를 빼기만 하면 omo 기록이 그 실행에서만 "pi"로 세어진다.
  assert.deepEqual(call({ PI_AGENT_DIR: join(w.home, '.omo', 'agent') }), [['omo', 'multica-pi'], null]);
  // 다른 폴더를 가리키면 그 폴더와 기본 위치를 함께 넘긴다.
  assert.deepEqual(call({ PI_AGENT_DIR: custom }), [['omo', 'multica-pi'], `${custom},${join(w.home, '.pi', 'agent', 'sessions')}`]);
});

// ── 장부(Multica 데이터베이스)와 파일 사이를 오가는 세션 ─────────────────────
test('데이터베이스에서 먼저 센 세션의 대화 기록이 나중에 보이면 한쪽에서만 센다', posix, (t) => {
  const w = world(t);
  w.transcript('other', [{ day: '2026-12-01', tokens: 5 }]);
  w.dump([{ id: 's-late', provider: 'claude', rows: [['2026-12-01 03:00:00+00', 200]] }, { id: 's-db-only', provider: 'claude', rows: [['2026-12-01 05:00:00+00', 30]] }]);
  const first = w.run('data'); // s-late의 대화 기록이 아직 안 보인다 (다른 프로필 폴더에 있었거나, 복원 전)
  assert.deepEqual(totals(first.payload), { claude: 5, 'multica-claude': 230 });
  assert.deepEqual(Object.keys(first.history().ledgers['multica-claude'].sessions).sort(), ['s-db-only', 's-late']);

  w.transcript('s-late', [{ day: '2026-12-01', tokens: 200 }]); // 대화 기록이 디스크에 나타난다
  // 예전에는 저장해 둔 multica-claude 값(230)이 새 값(30)보다 커서 그대로 남고, 대화 기록은 claude로 또 세어졌다 (435).
  for (const run of [1, 2]) {
    const r = w.run('data');
    assert.deepEqual(totals(r.payload), { claude: 205, 'multica-claude': 30 }, `실행 ${run}`);
    assert.equal(grand(r.payload), 235);
    assert.deepEqual(Object.keys(r.history().ledgers['multica-claude'].sessions), ['s-db-only']); // 파일로 센 세션은 장부에서 지운다
    assert.deepEqual(r.history().seen.claudeSessions, ['other', 's-late']);
  }
  assert.deepEqual(totals(w.run('fresh').payload), { claude: 205, 'multica-claude': 30 });

  rmSync(join(w.home, '.claude', 'projects', '-work', 's-late.jsonl')); // 그 대화 기록이 다시 지워져도
  assert.deepEqual(totals(w.run('data').payload), { claude: 205, 'multica-claude': 30 });
});

test('작업 폴더가 회수되고 새 데이터베이스 전용 세션이 생겨도 빠지는 것이 없다', posix, (t) => {
  const w = world(t);
  // 실행 1: rollout A(100, 아직 야간 백업에 없다) + 데이터베이스에만 있는 B(500)
  const rolloutA = w.rollout(A, [{ day: '2026-12-01', tokens: 100 }], w.taskHome('task-a'));
  w.dump([{ id: B, provider: 'codex', rows: [['2026-12-01 03:00:00+00', 500]] }]);
  const first = w.run('data');
  assert.deepEqual(totals(first.payload), { 'multica-codex': 600 });
  assert.deepEqual(first.history().seen.codexThreads, [A]);

  // 실행 2 전에 A의 작업 폴더가 회수되고, 다음 백업에는 A, B와 새 데이터베이스 전용 세션 C(300)가 들어 있다.
  rmSync(rolloutA);
  w.dump([
    { id: A, provider: 'codex', rows: [['2026-12-01 02:00:00+00', 100]] },
    { id: B, provider: 'codex', rows: [['2026-12-01 03:00:00+00', 500]] },
    { id: C, provider: 'codex', rows: [['2026-12-01 04:00:00+00', 300]] },
  ]);
  // 예전에는 한 칸에 두 소스를 합쳐 두고 큰 쪽을 남겨서 800이 나왔다 (rollout 100이 빠지거나 C가 빠짐). 맞는 값은 900.
  for (const run of [2, 3]) {
    const r = w.run('data');
    assert.deepEqual(totals(r.payload), { 'multica-codex': 900 }, `실행 ${run}`);
    assert.deepEqual(Object.keys(r.history().days['2026-12-01']), ['multica-codex']); // rollout에서 센 100은 로그 쪽 칸에 남는다
    assert.equal(r.history().days['2026-12-01']['multica-codex'][0].i, 100);
    assert.deepEqual(Object.keys(r.history().ledgers['multica-codex'].sessions).sort(), [B, C]);
  }
  assert.deepEqual(totals(w.run('fresh').payload), { 'multica-codex': 900 });
  // rollout으로 센 값에는 비용이 있고 데이터베이스에서 온 값에는 없다: 섞여 있으면 표시한다.
  assert.equal(w.run('data').payload.agentInfo['multica-codex'].costPartial, true);
});

test('작업 폴더가 있는 디스크가 빠진 채로 실행했다가 다시 연결해도 두 번 세지 않는다', posix, (t) => {
  const w = world(t);
  // ~/multica_workspaces 는 외장 디스크로 건 링크다. 작업 하나가 자정을 넘겨 이틀에 걸쳐 있고(60 + 40),
  // 데이터베이스는 그 사용량을 둘째 날에 적었다.
  const volume = mkdir(w.root, 'volume');
  symlinkSync(join(volume, 'multica_workspaces'), join(w.home, 'multica_workspaces'), 'dir');
  w.rollout(X, [{ day: '2026-12-06', tokens: 60 }, { day: '2026-12-07', tokens: 40 }], w.taskHome('task-x', join(volume, 'multica_workspaces')));
  w.dump([{ id: X, provider: 'codex', rows: [['2026-12-07 01:00:00+00', 100]] }]);

  renameSync(volume, join(w.root, 'unmounted')); // 디스크가 빠져 있다
  const offline = w.run('data');
  assert.equal(offline.code, 0, offline.err);
  assert.deepEqual(cells(offline.payload), { '2026-12-07': { 'multica-codex': 100 } }); // 데이터베이스 기록으로 센다
  assert.deepEqual([sourceOf(offline.payload, 'multica-codex').status, sourceOf(offline.payload, 'multica-codex').reason], ['skipped', 'volume-offline']);
  assert.match(offline.out, /Multica Codex 작업\(작업 폴더\): 건너뜀: 작업 폴더가 있는 디스크가 연결되어 있지 않음/);

  renameSync(join(w.root, 'unmounted'), volume); // 다시 연결
  // 예전에는 첫날 60이 새로 더해지고 둘째 날은 저장해 둔 100이 남아 160이 됐다. 날짜가 통째로 다르면 두 배가 됐다.
  for (const run of [2, 3]) {
    const r = w.run('data');
    assert.deepEqual(cells(r.payload), { '2026-12-06': { 'multica-codex': 60 }, '2026-12-07': { 'multica-codex': 40 } }, `실행 ${run}`);
    assert.equal(r.history().ledgers['multica-codex'], undefined);
  }
  assert.deepEqual(cells(w.run('fresh').payload), { '2026-12-06': { 'multica-codex': 60 }, '2026-12-07': { 'multica-codex': 40 } });

  // 디스크가 다시 빠져도, 이미 rollout으로 센 세션은 데이터베이스 쪽에서 더하지 않는다.
  renameSync(volume, join(w.root, 'unmounted'));
  assert.equal(grand(w.run('data').payload), 100);
  // 다른 작업 폴더는 남아 있는 경우에는 읽지 못한 폴더를 알려 준다.
  mkdir(w.home, '.codex', 'sessions');
  w.multicaSession(B, [{ day: '2026-12-08', tokens: 9 }]);
  const partial = w.run('data');
  assert.match(partial.out, /Multica Codex 작업\(작업 폴더\): 집계됨, 9 토큰 \(연결되지 않은 작업 폴더\(multica_workspaces\)는 읽지 못함\)/);
  assert.equal(grand(partial.payload), 109);
});

// ── 버전 1 기록과의 대조 ─────────────────────────────────────────────────────
const v1History = (w, days, { firstRun = '2026-12-05', lastRun = '2026-12-10T00:00:00Z' } = {}) => {
  const file = write(join(w.root, 'data', 'history.json'), JSON.stringify({ version: 1, firstRun, days }));
  utimesSync(file, new Date(lastRun), new Date(lastRun)); // 버전 1이 마지막으로 실행된 때
};
const claudeRow = (tokens) => [{ m: 'model-a', i: tokens, o: 0, w: 0, r: 0, c: 1 }];

test('버전 1이 셀 수 없었던 세션은 예전 기록에 든 것으로 치지 않는다', posix, (t) => {
  const w = world(t);
  // 버전 1 기록의 11월 1일 값 1,000은 평범한(Multica가 아닌) 세션에서 온 것이고 그 대화 기록은 지워졌다.
  // 데이터베이스에는 같은 날의 다른 세션(200)이 있는데, 버전 1이 처음 실행(12-05)되기 전에 보존 기간(30일)이 지나 이미 지워졌었다.
  v1History(w, { '2026-11-01': { claude: claudeRow(1000) } });
  w.dump([{ id: 'never-counted', provider: 'claude', rows: [['2026-11-01 03:00:00+00', 200]] }]);
  for (const run of [1, 2]) {
    const r = w.run('data');
    assert.deepEqual(totals(r.payload), { claude: 1000, 'multica-claude': 200 }, `실행 ${run}`); // 예전에는 200을 가려서 1,000이었다
    assert.deepEqual(r.history().seen.claudeSessions, []);
    assert.equal(r.history().legacy, undefined);
  }
});

test('버전 1 기록과의 대조를 미룬 사이에 지워진 대화 기록 때문에 다른 세션이 가려지지 않는다', posix, (t) => {
  const w = world(t);
  // 버전 1 기록의 12월 1일 값 1,000은 세션 A에서 왔고, A의 대화 기록은 아직 디스크에 있다.
  v1History(w, { '2026-12-01': { claude: claudeRow(1000) } });
  const transcript = w.transcript('sess-a', [{ day: '2026-12-01', tokens: 1000 }]);
  w.dump([{ id: 'sess-a', provider: 'claude', rows: [['2026-12-01 03:00:00+00', 1000]] }, { id: 'sess-b', provider: 'claude', rows: [['2026-12-01 04:00:00+00', 200]] }]);

  // 첫 실행에서는 pg_restore가 없어 데이터베이스를 읽지 못한다. 예전 기록이 더 품고 있는 양은 이때 잰다: 없다.
  const first = w.run('data', [], { TOKEN_USAGE_REPORT_DISABLE: 'pg_restore' });
  assert.deepEqual(totals(first.payload), { claude: 1000 });
  assert.deepEqual(first.history().legacy.excess, {});
  rmSync(transcript); // 그 뒤 A의 대화 기록이 지워진다
  // 예전에는 이때 "저장된 값 − 지금 디스크"를 다시 재서 1,000이 남았고, B(200)가 거기에 들어맞아 영영 빠졌다.
  for (const run of [2, 3]) {
    const r = w.run('data');
    assert.deepEqual(totals(r.payload), { claude: 1000, 'multica-claude': 200 }, `실행 ${run}`);
    assert.deepEqual(r.history().seen.claudeSessions, ['sess-a']);
    assert.equal(r.history().legacy, undefined);
  }
});

// ── ccusage 실행 ─────────────────────────────────────────────────────────────
function busyHome(t, options) {
  const w = world(t, options);
  w.transcript('s1', [{ day: '2026-12-01', tokens: 10 }]);
  w.transcript('cw', [{ day: '2026-12-01', tokens: 20 }], join(w.home, 'Library', 'Application Support', 'Claude', 'local-agent-mode-sessions', 'acct', 'org', 'local_1', '.claude'));
  w.rollout(A, [{ day: '2026-12-01', tokens: 30 }], w.taskHome('task-a'));
  return w;
}
const mac = { skip: process.platform === 'darwin' ? false : 'Cowork 폴더 위치가 macOS 기준인 시험' };

test('ccusage는 사용자의 현재 폴더가 아니라 임시 폴더에서 실행하고, 캐시는 데이터 폴더에 둔다', mac, (t) => {
  const w = busyHome(t);
  const project = mkdir(w.root, 'user-project');
  write(join(project, '.npmrc'), 'omit=optional\nregistry=https://registry.invalid/\n'); // 프로젝트 설정이 ccusage 내려받기에 끼어들면 안 된다
  const r = w.run('data', [], {}, project);
  assert.equal(r.code, 0, r.err);
  assert.deepEqual(totals(r.payload), { claude: 10, 'claude-cowork': 20, 'multica-codex': 30 });
  const calls = w.calls();
  assert.equal(calls.length, 3);
  for (const call of calls) {
    assert.ok(call.cwd.startsWith(join(w.tmp, 'token-usage-report-')), call.cwd);
    assert.deepEqual(call.args, ['--yes', 'ccusage@20.1.4', 'daily', '--by-agent', '--json', '--config', 'ccusage.json']);
    assert.equal(call.XDG_CACHE_HOME, join(r.dataDir, 'cache')); // ccusage의 가격표 캐시가 ~/.cache가 아니라 데이터 폴더로 간다
    assert.equal(call.config.defaults.timezone, 'UTC');
  }
  assert.deepEqual(readdirSync(w.tmp), []); // 임시 폴더는 남지 않는다
  assert.deepEqual(readdirSync(project), ['.npmrc']);
});

test('ccusage를 내려받을 수 없으면 한 번만 시도하고 나머지 소스는 바로 넘어간다', mac, (t) => {
  const w = busyHome(t, { runners: ['npx', 'pnpm', 'bunx'] });
  const r = w.run('data', [], { FAKE_CCUSAGE_FAIL: 'exit' });
  assert.equal(r.code, 1);
  assert.match(r.err, /ccusage를 실행하지 못했습니다/);
  assert.deepEqual(w.calls().map((c) => c.runner), ['npx']); // 예전에는 소스 셋 × 실행 방법 셋 = 아홉 번
  assert.deepEqual(['ccusage', 'claude-cowork', 'multica-codex'].map((id) => [sourceOf(r.payload, id).status, sourceOf(r.payload, id).reason]), [
    ['error', 'ccusage-failed'], ['error', 'ccusage-failed'], ['error', 'ccusage-failed'],
  ]);
  assert.match(r.err, /Claude 데스크톱 Cowork … 실패: ccusage 실행 실패 \(앞선 ccusage 실행이 실패해서 다시 시도하지 않았습니다/);
  assert.deepEqual(readdirSync(w.tmp), []);
});

for (const [signal, code] of [['SIGINT', 130], ['SIGTERM', 143], ['SIGHUP', 129]]) {
  test(`${signal}: 실행 중인 ccusage를 끝내고, 임시 폴더를 지우고, 바로 멈춘다`, mac, async (t) => {
    const w = busyHome(t, { runners: ['npx', 'pnpm', 'bunx'] });
    const pidFile = join(w.root, 'fake.pid');
    const base = w.args('data');
    const run = startReport({ ...base, env: { ...base.env, FAKE_CCUSAGE_FAIL: 'hang', FAKE_CCUSAGE_PID: pidFile } });
    t.after(() => run.child.kill('SIGKILL'));
    assert.equal(await until(() => existsSync(pidFile) && readFileSync(pidFile, 'utf8') !== ''), true, '가짜 ccusage가 시작되지 않음');
    const fake = Number(readFileSync(pidFile, 'utf8'));
    assert.equal(readdirSync(w.tmp).length, 1); // 실행 중에는 임시 폴더가 있다
    const sent = Date.now();
    run.child.kill(signal);
    const r = await run.done;
    assert.ok(Date.now() - sent < 3000, `멈추는 데 ${Date.now() - sent}ms`);
    assert.equal(r.code, code);
    // 예전에는 신호로 끝난 npx를 "실패한 실행 방법"으로 보고 pnpm dlx를 시작했고, 이어서 다른 소스까지 돌았다.
    assert.deepEqual(w.calls().map((c) => c.runner), ['npx']);
    assert.equal(await until(() => !alive(fake)), true, '가짜 ccusage가 남아 있음');
    assert.deepEqual(readdirSync(w.tmp), []);
    assert.equal(existsSync(join(w.root, 'data', HISTORY)), false);
  });
}

test('예전 실행이 갑자기 끝나서 남긴 임시 폴더는 다음 실행이 지운다', posix, (t) => {
  const w = world(t);
  w.transcript('s1', [{ day: '2026-12-01', tokens: 10 }]);
  const old = new Date(Date.now() - 2 * 24 * 60 * 60 * 1000);
  const stale = join(w.tmp, 'token-usage-report-Ab12Cd');
  write(join(stale, 'aside', 'db-x', 'bayside.sqlite'), 'left-over copy');
  utimesSync(stale, old, old);
  const recent = mkdir(w.tmp, 'token-usage-report-Zz99Yy'); // 지금 돌고 있는 다른 실행의 폴더일 수 있다
  const unrelated = mkdir(w.tmp, 'something-else');
  utimesSync(unrelated, old, old);
  assert.equal(w.run('data').code, 0);
  assert.deepEqual(readdirSync(w.tmp).sort(), ['something-else', 'token-usage-report-Zz99Yy']);
  assert.equal(existsSync(recent), true);
});

// ── 쓰기 실패 ────────────────────────────────────────────────────────────────
const writable = { skip: process.platform === 'win32' || process.getuid?.() === 0 ? '쓰기 권한 시험을 할 수 없는 환경' : false };

test('데이터 폴더에 쓸 수 없어도 안내문으로 끝나고, 리포트를 다른 곳에 쓰게 하면 리포트는 만든다', writable, (t) => {
  const w = world(t);
  w.transcript('s1', [{ day: '2026-12-01', tokens: 10 }]);
  const data = mkdir(w.root, 'data');
  chmodSync(data, 0o555);
  try {
    // 리포트도 데이터 폴더에 쓰는 기본 실행: 예전에는 EACCES 오류 추적이 그대로 나왔다.
    const plain = w.run('data');
    assert.equal(plain.code, 1);
    assert.match(plain.err, /오류: 리포트 파일을 만들지 못했습니다/);
    assert.doesNotMatch(plain.err, /\n\s+at /);

    const out = join(w.root, 'out', 'report.html');
    const elsewhere = w.run('data', ['--out', out]);
    assert.equal(elsewhere.code, 0, elsewhere.err);
    assert.equal(existsSync(out), true);
    assert.match(elsewhere.out, /주의: 누적 기록을 저장하지 못했습니다: .*history-v2\.json/);
    assert.match(elsewhere.out, /주의: 2D 리포트를 만들지 못했습니다: .*report-classic\.html/);
    assert.doesNotMatch(elsewhere.out, /\n2D 리포트: /);
    assert.match(elsewhere.out, /2026-12\t10\t/); // 요약은 그대로 나온다
    assert.doesNotMatch(elsewhere.err, /\n\s+at /);
    assert.deepEqual(readdirSync(data), []);
  } finally {
    chmodSync(data, 0o755);
  }
});

test('--json 파일을 쓸 수 없으면 알리고 종료 코드 1로 끝나지만 리포트는 만든다', writable, (t) => {
  const w = world(t);
  w.transcript('s1', [{ day: '2026-12-01', tokens: 10 }]);
  const locked = mkdir(w.root, 'locked');
  chmodSync(locked, 0o555);
  try {
    const base = w.args('data', ['--json', join(locked, 'sub', 'payload.json')]);
    const r = runReport(base);
    assert.equal(r.code, 1);
    assert.match(r.out, /주의: --json 파일을 쓰지 못했습니다: .*payload\.json/);
    assert.doesNotMatch(r.err, /\n\s+at /);
    assert.equal(existsSync(join(w.root, 'data', 'report.html')), true);
    assert.equal(existsSync(join(w.root, 'data', HISTORY)), true);
  } finally {
    chmodSync(locked, 0o755);
  }
});

test('데이터 폴더 자리에 파일이 있으면 안내문으로 끝난다', posix, (t) => {
  const w = world(t);
  w.transcript('s1', [{ day: '2026-12-01', tokens: 10 }]);
  write(join(w.root, 'data'), 'this is a file');
  const r = w.run('data');
  assert.equal(r.code, 1);
  assert.match(r.err, /오류: 리포트 파일을 만들지 못했습니다/);
  assert.doesNotMatch(r.err, /\n\s+at /);
  assert.equal(readFileSync(join(w.root, 'data'), 'utf8'), 'this is a file');
});

// ── Aside 데이터베이스 ───────────────────────────────────────────────────────
test('Aside 데이터베이스 복사본이 온전하지 않으면 일부만 센 숫자를 내지 않는다', posix, async (t) => {
  let sqlite;
  try {
    sqlite = await import('node:sqlite');
  } catch {
    return t.skip('이 Node에는 node:sqlite가 없음');
  }
  const w = world(t);
  const account = mkdir(w.home, '.aside', 'u', '0');
  const dbFile = join(account, 'bayside.sqlite');
  const db = new sqlite.DatabaseSync(dbFile);
  db.exec('create table bayside_events (session text, seq integer, at integer, kind text, body text)');
  const insert = db.prepare('insert into bayside_events values (?, ?, ?, ?, ?)');
  const message = (id, tokens) => JSON.stringify({ message: { role: 'assistant', provider: 'openai', model: 'gpt-x', responseId: id, timestamp: Date.UTC(2026, 11, 1, 3), usage: { input: tokens, output: 0, cacheRead: 0, cacheWrite: 0, cost: { total: 0.1 } } } });
  insert.run('s1', 1, Date.UTC(2026, 11, 1, 3), 'message', message('resp-1', 1111));
  for (let i = 0; i < 200; i++) insert.run('s1', 2 + i, 1, 'other', 'x'.repeat(500)); // 파일이 여러 쪽에 걸치게
  db.close();
  // 예전 형식의 기록 파일에는 다른 요청(555)이 있다.
  write(join(account, 'sessions', 'old', 'messages.jsonl'), `${JSON.stringify({ role: 'assistant', provider: 'openai', model: 'gpt-x', responseId: 'resp-old', timestamp: Date.UTC(2026, 11, 1, 4), usage: { input: 555, output: 0, cacheRead: 0, cacheWrite: 0 } })}\n`);

  // node:sqlite로도, sqlite3 명령으로도 같은 결과여야 한다.
  const modes = ['', ...(existsSync('/usr/bin/sqlite3') ? ['node:sqlite'] : [])];
  for (const disable of modes) {
    const whole = w.run('data', ['--no-history'], { TOKEN_USAGE_REPORT_DISABLE: disable });
    assert.deepEqual(totals(whole.payload), { aside: 1666 }, disable);
    assert.equal(sourceOf(whole.payload, 'aside').status, 'ok');
  }

  truncateSync(dbFile, 5000); // 잘린 파일 (앱이 쓰는 도중에 복사된 경우도 같은 모양이 될 수 있다)
  for (const disable of modes) {
    const r = w.run('data', ['--no-history'], { TOKEN_USAGE_REPORT_DISABLE: disable });
    // 예전에는 "집계됨, 555 토큰"으로 끝나서 데이터베이스의 1,111이 아무 표시 없이 빠졌다.
    assert.deepEqual([sourceOf(r.payload, 'aside').status, sourceOf(r.payload, 'aside').reason], ['error', 'sqlite-failed'], disable);
    assert.deepEqual(totals(r.payload), {}, disable);
    assert.match(r.err, /Aside 브라우저 에이전트 … 실패: SQLite 파일을 읽지 못함/);
  }
  assert.deepEqual(readdirSync(account).sort(), ['bayside.sqlite', 'sessions']); // 원본 옆에 다른 파일이 생기지 않는다
  assert.equal(statSync(dbFile).size, 5000);
  assert.deepEqual(readdirSync(w.tmp), []);
});
