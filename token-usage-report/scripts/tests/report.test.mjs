// report.mjs를 가짜 홈 폴더에서 끝까지 실행해 본다. npx와 pg_restore는 가짜 스크립트라서 네트워크를 쓰지 않는다.
import assert from 'node:assert/strict';
import { existsSync, readFileSync, readdirSync, rmSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import { ccusageDay, copyBlock, fakeBin, mkdir, readJson, runReport, scratch, totals, write } from './helpers.mjs';

const posix = { skip: process.platform === 'win32' ? '가짜 실행 파일이 셸 스크립트라서 Windows에서는 건너뜀' : false };
const S1 = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const S2 = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
const HISTORY = 'history-v2.json'; // 새 누적 기록
const LEGACY = 'history.json'; // 예전 스크립트(버전 1)가 쓰던 파일

const sourceOf = (payload, id) => payload.sources.find((s) => s.id === id);

// 가짜 컴퓨터: Claude 대화 기록 하나(S1)와 Multica 백업. DB에는 S1(1000)과 이미 지워진 S2(200)가 있다.
function machine(t) {
  const root = scratch(t);
  const home = mkdir(root, 'home');
  const bin = fakeBin(root);
  const transcript = write(join(home, '.claude', 'projects', '-work', `${S1}.jsonl`), '{}\n');
  write(join(home, '.multica', 'daemon.id'), 'daemon-here\n');
  write(
    join(home, '.multica', 'backups', 'multica-test.dump'),
    [
      copyBlock('agent_runtime', ['id', 'daemon_id', 'legacy_daemon_id', 'device_info'], [{ id: 'rt', daemon_id: 'daemon-here', legacy_daemon_id: null, device_info: 'x' }]),
      copyBlock('agent_task_queue', ['id', 'runtime_id', 'session_id', 'retired_session_id', 'work_dir'], [
        { id: 't1', runtime_id: 'rt', session_id: S1, retired_session_id: null, work_dir: null },
        { id: 't2', runtime_id: 'rt', session_id: S2, retired_session_id: null, work_dir: null },
      ]),
      copyBlock('task_usage', ['id', 'task_id', 'provider', 'model', 'input_tokens', 'output_tokens', 'cache_read_tokens', 'cache_write_tokens', 'created_at'], [
        { id: 'u1', task_id: 't1', provider: 'claude', model: 'model-a', input_tokens: 1000, output_tokens: 0, cache_read_tokens: 0, cache_write_tokens: 0, created_at: '2026-12-01 03:00:00+00' },
        { id: 'u2', task_id: 't2', provider: 'claude', model: 'model-a', input_tokens: 200, output_tokens: 0, cache_read_tokens: 0, cache_write_tokens: 0, created_at: '2026-12-01 04:00:00+00' },
      ]),
    ].join('\n'),
  );
  const ccusage = join(root, 'ccusage.json');
  const setTranscripts = (present) => {
    if (present) write(ccusage, JSON.stringify({ daily: [ccusageDay('2026-12-01', 'claude', 1000)] }));
    else {
      rmSync(transcript, { force: true });
      write(ccusage, JSON.stringify({ daily: [] }));
    }
  };
  setTranscripts(true);
  const run = (dataDir, args = [], env = {}) => {
    const json = join(root, `payload-${Math.random().toString(36).slice(2)}.json`);
    const r = runReport({ home, bin, dataDir: join(root, dataDir), args: [...args, '--json', json], env: { FAKE_CCUSAGE_JSON: ccusage, ...env } });
    return { ...r, payload: existsSync(json) ? JSON.parse(readFileSync(json, 'utf8')) : null, dataDir: join(root, dataDir) };
  };
  return { root, home, bin, run, setTranscripts };
}

test('아무 기록도 없는 컴퓨터: 안내만 하고 정상 종료한다', posix, (t) => {
  const root = scratch(t);
  const r = runReport({ home: mkdir(root, 'home'), bin: fakeBin(root), dataDir: join(root, 'data') });
  assert.equal(r.code, 0, r.err);
  assert.match(r.out, /사용 기록을 찾지 못했습니다/);
  assert.equal(existsSync(join(root, 'data', HISTORY)), false);
  assert.equal(existsSync(join(root, 'data', 'report.html')), false);
  assert.match(r.err, /Claude 데스크톱 Cowork … 건너뜀: 이 컴퓨터에 없음/);
});

test('리포트 데이터: 기존 항목에 agentInfo, coverage, sources, ranking이 더해진다', posix, (t) => {
  const m = machine(t);
  mkdir(m.home, 'Library', 'Application Support', 'Windsurf');
  const r = m.run('data', [], { TOKEN_USAGE_REPORT_RANKING_URL: 'https://ranking.example/api' });
  assert.equal(r.code, 0, r.err);
  const p = r.payload;
  assert.deepEqual(Object.keys(p), ['generatedAt', 'today', 'year', 'claudeCompleteFrom', 'claudeStats', 'geminiCompleteFrom', 'days', 'agentInfo', 'coverage', 'sources', 'ranking']);
  assert.deepEqual(totals(p), { claude: 1000, 'multica-claude': 200 });
  // 데이터베이스에는 비용 기록이 없다. 그 토큰이 든 에이전트는 비용이 실제보다 적다는 표시를 달고, 요약에도 적는다.
  assert.deepEqual(p.agentInfo, { claude: { family: 'claude', via: null }, 'multica-claude': { family: 'claude', via: 'multica', costPartial: true } });
  assert.match(r.out, /주의: 비용 기록이 없는 원본\(Multica 데이터베이스\)에서 온 200 토큰은 비용에 들어 있지 않습니다 \(multica-claude 200\)/);
  assert.equal(Object.values(p.days).flatMap((d) => Object.values(d)).flat().some((x) => 'est' in x), false); // est는 토큰 추정 표시라서 쓰지 않는다
  assert.deepEqual(p.sources.map((s) => [s.id, s.status, s.reason]), [
    ['ccusage', 'ok', undefined], ['claude-cowork', 'skipped', 'not-found'], ['multica-codex', 'skipped', 'no-data'], ['multica-db', 'ok', undefined],
    ['aside', 'skipped', 'not-found'], ['paperclip', 'skipped', 'not-found'], ['cursor', 'skipped', 'not-found'], ['claude-stats', 'skipped', 'not-found'], ['unmeasured', 'ok', undefined],
  ]);
  assert.ok(p.sources.every((s) => Number.isInteger(s.ms) && s.ms >= 0));
  if (process.platform === 'darwin') assert.deepEqual(p.coverage, [{ id: 'windsurf', status: 'unavailable' }]);
  assert.deepEqual(p.ranking, { url: 'https://ranking.example/api' });
  assert.equal(m.run('data', ['--no-ranking'], { TOKEN_USAGE_REPORT_RANKING_URL: 'https://ranking.example/api' }).payload.ranking.url, '');
  // 기본값은 배포된 서버의 https 주소이고, --no-ranking 은 기본값도 뺀다.
  assert.match(m.run('data').payload.ranking.url, /^https:\/\/[a-z0-9.-]+$/);
  assert.equal(m.run('data', ['--no-ranking']).payload.ranking.url, '');

  // 출력 파일: 3D 리포트와 누적 기록, 템플릿의 자리 표시는 데이터로 바뀐다.
  const html = readFileSync(join(r.dataDir, 'report.html'), 'utf8');
  assert.equal(html.includes('__REPORT_DATA__'), false);
  assert.ok(html.includes('"multica-claude"'));
  assert.match(r.out, /2026-12\t1,200\t/);
  assert.match(r.out, /- Multica 데이터베이스 백업: 집계됨, 200 토큰/);
  assert.match(r.out, /- Aside 브라우저 에이전트: 건너뜀: 이 컴퓨터에 없음/);
  const history = readJson(join(r.dataDir, HISTORY));
  assert.equal(history.version, 2);
  assert.equal(history.timeZone, 'UTC'); // 날짜를 나눈 시간대를 적어 둔다
  assert.deepEqual(history.seen, { claudeSessions: [S1], codexThreads: [] });
  // 로그에서 센 값(days)과 데이터베이스에서 온 세션별 기록(ledgers)을 따로 둔다. 파일로 센 세션(S1)은 장부에 두지 않는다.
  assert.deepEqual(Object.keys(history.days['2026-12-01']), ['claude']);
  assert.deepEqual(history.ledgers, { 'multica-claude': { kind: 'claude', costless: true, sessions: { [S2]: { rows: [['2026-12-01', 'model-a', 200, 0, 0, 0, 0]] } } } });
  assert.deepEqual(readdirSync(r.dataDir).filter((f) => f.includes('.tmp')), []);
  assert.equal(existsSync(join(r.dataDir, LEGACY)), false); // 예전 이름의 파일은 만들지 않는다
});

test('대화 기록이 지워진 뒤 다시 실행해도 그 세션을 두 번 세지 않는다', posix, (t) => {
  const m = machine(t);
  const first = m.run('data');
  assert.deepEqual(totals(first.payload), { claude: 1000, 'multica-claude': 200 });

  m.setTranscripts(false); // S1의 대화 기록이 지워짐: 이제 S1은 DB에만 있다
  const second = m.run('data');
  assert.deepEqual(totals(second.payload), { claude: 1000, 'multica-claude': 200 }); // claude는 누적 기록에서, S1은 DB에서 다시 더하지 않음
  assert.deepEqual(totals(m.run('data').payload), { claude: 1000, 'multica-claude': 200 });

  // 누적 기록 없이 세면 S1은 DB 쪽에서 한 번만 센다. 합계는 같다.
  assert.deepEqual(totals(m.run('fresh').payload), { 'multica-claude': 1200 });
  assert.deepEqual(totals(m.run('data', ['--no-history']).payload), { 'multica-claude': 1200 });
});

test('Multica DB 소스를 뺀 실행에서 센 세션도 기억한다', posix, (t) => {
  const m = machine(t);
  assert.deepEqual(totals(m.run('data', ['--skip', 'multica-db']).payload), { claude: 1000 });
  m.setTranscripts(false);
  assert.deepEqual(totals(m.run('data').payload), { claude: 1000, 'multica-claude': 200 });
});

test('Paperclip 로그와 Claude 대화 기록에 같은 세션이 있으면 한 번만 센다', posix, (t) => {
  const m = machine(t);
  const line = (session, uuid, tokens) => `${JSON.stringify({
    ts: '2026-12-01T03:00:00Z',
    stream: 'stdout',
    chunk: `${JSON.stringify({ type: 'result', uuid, session_id: session, modelUsage: { 'model-a': { inputTokens: tokens, outputTokens: 0, cacheReadInputTokens: 0, cacheCreationInputTokens: 0, costUSD: 1 } } })}\n`,
  })}\n`;
  // S1은 대화 기록이 디스크에 있어 기본 집계가 센다. S3은 로그에만 있다.
  write(join(m.home, '.paperclip', 'instances', 'default', 'data', 'run-logs', 'co', 'agent', 'run-1.ndjson'), line(S1, 'r-1', 1000) + line('cccccccc-cccc-4ccc-8ccc-cccccccccccc', 'r-3', 30));
  const first = m.run('data', ['--skip', 'multica-db']);
  assert.equal(first.code, 0, first.err);
  assert.deepEqual(totals(first.payload), { claude: 1000, 'claude-paperclip': 30 });
  assert.match(first.out, /Paperclip 실행 로그: 집계됨, 30 토큰 \(이미 센 세션 1개는 제외\)/);
  m.setTranscripts(false); // 대화 기록이 지워진 뒤에도 그대로
  const second = m.run('data', ['--skip', 'multica-db']);
  assert.deepEqual(totals(second.payload), { claude: 1000, 'claude-paperclip': 30 });
  assert.match(second.out, /저장해 둔 결과 사용/);
  assert.deepEqual(totals(m.run('fresh', ['--skip', 'multica-db']).payload), { 'claude-paperclip': 1030 });
});

test('버전 1 누적 기록에서 넘어올 때: 날짜를 잃지 않고, 예전 기록에 든 세션을 DB에서 다시 더하지 않는다', posix, (t) => {
  const m = machine(t);
  m.setTranscripts(false); // 버전 1로 센 뒤에 S1의 대화 기록이 지워진 상태
  const v1 = {
    version: 1,
    firstRun: '2026-12-02',
    days: {
      '2026-10-05': { codex: [{ m: 'gpt', i: 77, o: 0, w: 0, r: 0, c: 0.1 }] },
      '2026-12-01': { claude: [{ m: 'model-a', i: 1000, o: 0, w: 0, r: 0, c: 1 }] },
    },
  };
  const legacyFile = write(join(m.root, 'data', LEGACY), JSON.stringify(v1));
  const before = statSync(legacyFile).mtimeMs;
  const first = m.run('data');
  assert.equal(first.code, 0, first.err);
  assert.deepEqual(totals(first.payload), { codex: 77, claude: 1000, 'multica-claude': 200 }); // S1(1000)은 예전 기록에 이미 있다
  assert.match(first.out, /참고: 예전 형식의 누적 기록\(.*history\.json\)을 새 파일\(.*history-v2\.json\)로 옮겼습니다/);
  const saved = readJson(join(first.dataDir, HISTORY));
  assert.equal(saved.version, 2);
  assert.equal(saved.firstRun, '2026-12-02');
  assert.equal(saved.legacy, undefined); // 대조를 마쳤다
  assert.deepEqual(saved.seen.claudeSessions, [S1]);
  assert.deepEqual(saved.days['2026-10-05'], v1.days['2026-10-05']);
  const second = m.run('data');
  assert.deepEqual(totals(second.payload), { codex: 77, claude: 1000, 'multica-claude': 200 });
  assert.doesNotMatch(second.out, /예전 형식의 누적 기록/);
  // 예전 파일은 옮기기 전 그대로 남는다 (되돌릴 때 쓸 수 있는 백업).
  assert.deepEqual(readJson(legacyFile), v1);
  assert.equal(statSync(legacyFile).mtimeMs, before);
});

test('예전 스크립트가 history.json을 다시 써도 새 기록은 버전 1로 되돌아가지 않는다', posix, (t) => {
  const m = machine(t);
  const v1 = { version: 1, firstRun: '2026-12-02', days: { '2026-12-01': { claude: [{ m: 'model-a', i: 1000, o: 0, w: 0, r: 0, c: 1 }] } } };
  const legacyFile = write(join(m.root, 'data', LEGACY), JSON.stringify(v1));
  assert.deepEqual(totals(m.run('data').payload), { claude: 1000, 'multica-claude': 200 });
  const kept = readFileSync(join(m.root, 'data', HISTORY), 'utf8');
  assert.deepEqual(readJson(join(m.root, 'data', HISTORY)).seen.claudeSessions, [S1]);

  // 스킬의 예전 사본이 같은 데이터 폴더에서 실행된 경우: history.json을 { version: 1, firstRun, days }로 다시 쓴다.
  // 예전에는 새 기록이 그 파일이어서 seen이 사라졌고, 다음 실행이 어림 규칙으로 다시 대조해야 했다.
  write(legacyFile, JSON.stringify({ version: 1, firstRun: '2026-12-02', days: { '2026-12-01': { claude: [{ m: 'model-a', i: 1000, o: 0, w: 0, r: 0, c: 1 }] }, '2026-12-22': { claude: [{ m: 'model-a', i: 5, o: 0, w: 0, r: 0, c: 0 }] } } }));
  assert.equal(readFileSync(join(m.root, 'data', HISTORY), 'utf8'), kept);
  m.setTranscripts(false); // 그 뒤 S1의 대화 기록이 지워진다
  const after = m.run('data');
  assert.deepEqual(totals(after.payload), { claude: 1000, 'multica-claude': 200 }); // S1은 여전히 "이미 센 세션"이다
  const history = readJson(join(m.root, 'data', HISTORY));
  assert.deepEqual([history.version, history.legacy, history.seen.claudeSessions], [2, undefined, [S1]]);
  assert.doesNotMatch(after.out, /예전 형식의 누적 기록/);
});

test('버전 1 기록이 있는데 DB를 아직 읽을 수 없으면 대조를 다음으로 미룬다', posix, (t) => {
  const m = machine(t);
  m.setTranscripts(false);
  write(join(m.root, 'data', LEGACY), JSON.stringify({ version: 1, firstRun: '2026-12-02', days: { '2026-12-01': { claude: [{ m: 'model-a', i: 1000, o: 0, w: 0, r: 0, c: 1 }] } } }));
  const without = m.run('data', [], { TOKEN_USAGE_REPORT_DISABLE: 'pg_restore' });
  assert.deepEqual(totals(without.payload), { claude: 1000 });
  assert.equal(sourceOf(without.payload, 'multica-db').reason, 'no-pg-restore');
  // 예전 기록이 지금 디스크에 남은 것보다 더 품고 있는 양은 이때(기본 집계가 처음 성공했을 때) 재어서 적어 둔다.
  const legacy = readJson(join(without.dataDir, HISTORY)).legacy;
  assert.deepEqual([legacy.firstRun, legacy.excess], ['2026-12-02', { '2026-12-01': 1000 }]);
  assert.deepEqual(totals(m.run('data').payload), { claude: 1000, 'multica-claude': 200 });
  assert.equal(readJson(join(without.dataDir, HISTORY)).legacy, undefined);
});

test('버전 1 기록이 있는데 기본 집계가 아직 성공한 적이 없으면 DB를 읽지 않고 미룬다', posix, (t) => {
  const m = machine(t);
  m.setTranscripts(false);
  write(join(m.root, 'data', LEGACY), JSON.stringify({ version: 1, firstRun: '2026-12-02', days: { '2026-12-01': { claude: [{ m: 'model-a', i: 1000, o: 0, w: 0, r: 0, c: 1 }] } } }));
  const failed = m.run('data', [], { FAKE_CCUSAGE_FAIL: 'exit' });
  assert.equal(failed.code, 0, failed.err);
  assert.deepEqual(totals(failed.payload), { claude: 1000 }); // 저장해 둔 기록만
  assert.deepEqual([sourceOf(failed.payload, 'ccusage').status, sourceOf(failed.payload, 'multica-db').reason], ['error', 'needs-ccusage']);
  assert.equal(readJson(join(failed.dataDir, HISTORY)).legacy.excess, null);
  assert.deepEqual(totals(m.run('data').payload), { claude: 1000, 'multica-claude': 200 });
});

test('깨진 누적 기록은 덮어쓰지 않고 멈춘다', posix, (t) => {
  const m = machine(t);
  for (const [name, text] of [
    [LEGACY, '{"version":1,"days":{"2026-'],
    [HISTORY, '{"version":2,"days":{"2026-'],
    [HISTORY, JSON.stringify({ version: 2, firstRun: '2026-12-01', days: { '2026-12-01': { claude: [null] } } })], // 읽히지만 빈 행이 들어 있다
    [HISTORY, JSON.stringify({ version: 2, firstRun: 'NaN-NaN-NaN', days: {} })],
    [HISTORY, JSON.stringify({ version: 9, days: {} })], // 더 새 버전이 쓴 기록
    [LEGACY, JSON.stringify({ version: 1, firstRun: '2026-12-01', days: { '2026-12-01': { claude: [{ m: 'a', i: '1' }] } } })],
  ]) {
    const dir = `data-${Math.random().toString(36).slice(2)}`;
    const file = write(join(m.root, dir, name), text);
    const before = statSync(file).mtimeMs;
    const r = m.run(dir);
    assert.equal(r.code, 1, text);
    assert.match(r.err, /누적 기록을 읽지 못했습니다: .*history/);
    assert.doesNotMatch(r.err, /\n\s+at /); // Node 오류 추적이 아니라 안내문으로 끝난다
    assert.equal(readFileSync(file, 'utf8'), text);
    assert.equal(statSync(file).mtimeMs, before);
    assert.deepEqual(readdirSync(join(m.root, dir)), [name]); // 리포트도 새 기록도 만들지 않는다
    assert.equal(m.run(dir, ['--no-history']).code, 0); // 안내대로 --no-history로는 실행된다
    assert.equal(readFileSync(file, 'utf8'), text);
  }
});

test('선택 도구가 없으면 그 소스만 건너뛴다', posix, (t) => {
  const m = machine(t);
  write(join(m.home, '.aside', 'u', '0', 'bayside.sqlite'), 'not a database');
  write(join(m.home, 'Library', 'Application Support', 'Cursor', 'User', 'globalStorage', 'state.vscdb'), 'not a database');
  const r = m.run('data', [], { TOKEN_USAGE_REPORT_DISABLE: 'pg_restore,node:sqlite,sqlite3' });
  assert.equal(r.code, 0, r.err);
  assert.deepEqual(totals(r.payload), { claude: 1000 });
  assert.deepEqual([sourceOf(r.payload, 'multica-db'), sourceOf(r.payload, 'aside')].map((s) => [s.status, s.reason]), [['skipped', 'no-pg-restore'], ['skipped', 'no-sqlite']]);
  if (process.platform === 'darwin') {
    assert.deepEqual([sourceOf(r.payload, 'cursor').status, sourceOf(r.payload, 'cursor').reason], ['skipped', 'no-sqlite']);
    assert.deepEqual(r.payload.coverage, [{ id: 'cursor', status: 'unavailable' }]);
  }
  // 깨진 데이터베이스 파일은 그 소스만 실패로 남고 나머지는 집계된다. 원본 옆에 다른 파일도 생기지 않는다.
  const broken = m.run('data2');
  assert.equal(broken.code, 0, broken.err);
  assert.equal(sourceOf(broken.payload, 'aside').status, 'error');
  assert.deepEqual(totals(broken.payload), { claude: 1000, 'multica-claude': 200 });
  assert.deepEqual(readdirSync(join(m.home, '.aside', 'u', '0')), ['bayside.sqlite']);
});

test('ccusage를 실행할 수 없고 다른 기록도 없으면 오류로 끝난다', posix, (t) => {
  const root = scratch(t);
  const bin = mkdir(root, 'empty-bin');
  const r = runReport({ home: mkdir(root, 'home'), bin, dataDir: join(root, 'data'), env: { PATH: bin } });
  assert.equal(r.code, 1);
  assert.match(r.err, /ccusage를 실행하지 못했습니다/);
});

test('--only와 --out', posix, (t) => {
  const m = machine(t);
  const out = join(m.root, 'elsewhere', 'my.html');
  const r = m.run('data', ['--only', 'ccusage', '--out', out]);
  assert.equal(r.code, 0, r.err);
  assert.ok(existsSync(out));
  assert.equal(existsSync(join(r.dataDir, 'report.html')), false);
  assert.deepEqual(r.payload.sources.filter((s) => s.reason === 'excluded').length, 8);
  assert.equal(m.run('data', ['--only', 'nope']).code, 1);
});

// ── 2026년만 센다
const usage = (tokens, m = 'model-a') => [{ m, i: tokens, o: 0, w: 0, r: 0, c: 1 }];
// report.mjs가 보는 오늘 날짜를 바꾼다.
const onDate = (iso) => ({
  NODE_OPTIONS: `--import=data:text/javascript,${encodeURIComponent(`const D = Date; globalThis.Date = class extends D { constructor(...a) { if (a.length) super(...a); else super('${iso}'); } };`)}`,
});

test('2026년만: 다른 해의 기록은 리포트와 요약에서 빠지고 누적 기록에는 그대로 남는다', posix, (t) => {
  const root = scratch(t);
  const home = mkdir(root, 'home');
  const bin = fakeBin(root);
  const dataDir = join(root, 'data');
  const ccusage = write(join(root, 'ccusage.json'), JSON.stringify({ daily: [
    ccusageDay('2025-12-31', 'codex', 7000), ccusageDay('2026-01-01', 'codex', 10), ccusageDay('2026-12-31', 'codex', 20), ccusageDay('2027-01-01', 'codex', 9000),
  ] }));
  write(join(dataDir, HISTORY), JSON.stringify({
    version: 2, firstRun: '2026-01-10', timeZone: 'UTC', seen: { claudeSessions: [], codexThreads: [] },
    days: { '2025-11-03': { claude: usage(500), gemini: usage(3) }, '2026-05-05': { claude: usage(40) } },
    ledgers: { 'multica-claude': { kind: 'claude', costless: true, sessions: { [S2]: { rows: [['2025-12-20', 'model-a', 800, 0, 0, 0, 0]] } } } },
  }));
  const json = join(root, 'payload.json');
  const r = runReport({ home, bin, dataDir, args: ['--json', json], env: { FAKE_CCUSAGE_JSON: ccusage } });
  assert.equal(r.code, 0, r.err);
  const p = readJson(json);
  assert.equal(p.year, '2026');
  assert.deepEqual(Object.keys(p.days), ['2026-01-01', '2026-05-05', '2026-12-31']);
  assert.deepEqual(totals(p), { codex: 30, claude: 40 });
  assert.deepEqual(Object.keys(p.agentInfo), ['claude', 'codex']); // 2025년에만 쓴 에이전트는 이름도 나오지 않는다
  assert.equal(p.claudeCompleteFrom, null); // 기록이 온전한 첫날(2025-12-11)이 그 해보다 앞이다
  for (const name of ['report.html', 'report-classic.html']) assert.doesNotMatch(readFileSync(join(dataDir, name), 'utf8'), /"(?:2025|2027)-\d\d-\d\d":/, name);
  assert.match(r.out, /^2026년 사용량\n월\t/);
  assert.doesNotMatch(r.out, /^(?:2025|2027)-/m);
  assert.doesNotMatch(r.out, /주의:/); // 2025년 Claude Code 기록과 비용 없는 2025년 토큰에 대한 안내도 하지 않는다
  assert.match(r.out, /기본 집계\(ccusage\): 집계됨, 30 토큰/);
  const history = readJson(join(dataDir, HISTORY));
  assert.deepEqual(Object.keys(history.days), ['2025-11-03', '2025-12-31', '2026-01-01', '2026-05-05', '2026-12-31', '2027-01-01']);
  assert.ok(history.ledgers['multica-claude'].sessions[S2]);
});

test('2026년만: 다른 해의 기록뿐이면 그렇게 알리고 리포트를 만들지 않는다', posix, (t) => {
  const root = scratch(t);
  const ccusage = write(join(root, 'ccusage.json'), JSON.stringify({ daily: [ccusageDay('2025-12-31', 'codex', 7000)] }));
  const r = runReport({ home: mkdir(root, 'home'), bin: fakeBin(root), dataDir: join(root, 'data'), env: { FAKE_CCUSAGE_JSON: ccusage } });
  assert.equal(r.code, 0, r.err);
  assert.match(r.out, /2026년 AI 에이전트 사용 기록을 찾지 못했습니다/);
  assert.match(r.out, /다른 해의 기록은 있지만, 이 리포트는 2026년만 셉니다/);
  assert.equal(existsSync(join(root, 'data', 'report.html')), false);
});

test('2026년만: 2027년에 실행해도 2026년 리포트를 만든다', posix, (t) => {
  const m = machine(t);
  const r = m.run('data', [], onDate('2027-02-03T00:00:00Z'));
  assert.equal(r.code, 0, r.err);
  assert.deepEqual([r.payload.today, r.payload.year], ['2027-02-03', '2026']);
  assert.deepEqual(totals(r.payload), { claude: 1000, 'multica-claude': 200 });
});

test('2026년만: 그 해의 기록이 없는 실행도 다른 해의 기록을 저장한다', posix, (t) => {
  const root = scratch(t);
  const ccusage = write(join(root, 'ccusage.json'), JSON.stringify({ daily: [ccusageDay('2027-01-15', 'codex', 100)] }));
  const r = runReport({ home: mkdir(root, 'home'), bin: fakeBin(root), dataDir: join(root, 'data'), env: { FAKE_CCUSAGE_JSON: ccusage, ...onDate('2027-02-03T00:00:00Z') } });
  assert.equal(r.code, 0, r.err);
  assert.match(r.out, /2026년 AI 에이전트 사용 기록을 찾지 못했습니다/);
  assert.deepEqual(Object.keys(readJson(join(root, 'data', HISTORY)).days), ['2027-01-15']);
  // --no-history 이면 저장하지 않는다
  runReport({ home: join(root, 'home'), bin: fakeBin(root), dataDir: join(root, 'other'), args: ['--no-history'], env: { FAKE_CCUSAGE_JSON: ccusage } });
  assert.equal(existsSync(join(root, 'other', HISTORY)), false);
});

test('2026년만: 2027년의 첫 실행에서 2026년 Claude Code 기록이 모두 지워졌으면 그렇게 알린다', posix, (t) => {
  const root = scratch(t);
  const ccusage = write(join(root, 'ccusage.json'), JSON.stringify({ daily: [ccusageDay('2026-07-01', 'codex', 100), ccusageDay('2027-02-20', 'claude', 5)] }));
  const json = join(root, 'payload.json');
  const r = runReport({ home: mkdir(root, 'home'), bin: fakeBin(root), dataDir: join(root, 'data'), args: ['--json', json], env: { FAKE_CCUSAGE_JSON: ccusage, ...onDate('2027-03-01T00:00:00Z') } });
  assert.equal(r.code, 0, r.err);
  assert.deepEqual(totals(readJson(json)), { codex: 100 });
  assert.equal(readJson(json).claudeCompleteFrom, '2027-01-30');
  assert.match(r.out, /주의: 2027-01-30 이전 Claude Code 사용량은/);
  assert.match(r.out, /참고: 2026년은 이미 끝났습니다. 2027년 사용량은 이 리포트에 들어 있지 않습니다/);
});
