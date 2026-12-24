// ccusage 실행기: 가짜 npx·pnpm·bunx로 실행 순서, 실패 처리, 실행 폴더, 명령줄을 확인한다. 네트워크를 쓰지 않는다.
import assert from 'node:assert/strict';
import { readFileSync, realpathSync } from 'node:fs';
import { join } from 'node:path';
import { beforeEach, test } from 'node:test';
import { CCUSAGE, ccusageLaunches, childEnv, isolatedEnv, resetCcusage, runCcusage } from '../lib/ccusage.mjs';
import { ccusageDay, fakeBin, mkdir, readLines, scratch, write } from './helpers.mjs';

const posix = { skip: process.platform === 'win32' ? '가짜 실행 파일이 셸 스크립트라서 Windows에서는 건너뜀' : false };
const ARGS = ['daily', '--by-agent', '--json', '--config', 'ccusage.json'];

function setup(t, runners) {
  const root = realpathSync(scratch(t));
  const bin = fakeBin(root, { runners });
  const log = join(root, 'calls.jsonl');
  const json = write(join(root, 'out.json'), JSON.stringify({ daily: [ccusageDay('2026-12-01', 'claude', 100)] }));
  const env = { PATH: bin, FAKE_CCUSAGE_LOG: log, FAKE_CCUSAGE_JSON: json };
  return { root, bin, log, env, dir: (name = 'work') => mkdir(root, name) };
}
beforeEach(() => resetCcusage());

test('임시 폴더에서 실행하고, 명령줄에는 고정된 값만 넣는다', posix, async (t) => {
  const s = setup(t, ['npx']);
  const dir = s.dir('한글 폴더 (1) & $x');
  const config = { defaults: { timezone: 'Asia/Seoul' }, pi: { stores: [{ name: 'omo', path: '/some where/else' }] } };
  const r = await runCcusage({ dir, config, env: s.env });
  assert.equal(r.ok, true, r.message);
  assert.equal(r.data.daily[0].period, '2026-12-01');
  const [call] = readLines(s.log);
  assert.equal(call.runner, 'npx');
  assert.equal(call.cwd, dir); // 사용자의 현재 폴더(프로젝트의 .npmrc가 적용되는 곳)가 아니다
  assert.notEqual(call.cwd, process.cwd());
  assert.deepEqual(call.args, ['--yes', CCUSAGE, ...ARGS]); // 경로도 시간대도 명령줄이 아니라 설정 파일에 들어간다
  assert.deepEqual(call.config, config);
  assert.deepEqual(JSON.parse(readFileSync(join(dir, 'ccusage.json'), 'utf8')), config);
});

test('다음 실행 방법으로 넘어가는 것은 그 명령이 없을 때뿐이다', posix, async (t) => {
  const s = setup(t, ['pnpm', 'bunx']); // npx가 없는 컴퓨터
  assert.equal((await runCcusage({ dir: s.dir(), env: s.env })).ok, true);
  assert.deepEqual(readLines(s.log).map((c) => [c.runner, c.args.slice(0, 2)]), [['pnpm', ['dlx', CCUSAGE]]]);
  // 한 번 성공한 실행 방법을 다음 호출에서도 쓴다.
  assert.equal((await runCcusage({ dir: s.dir('again'), env: s.env })).ok, true);
  assert.deepEqual(readLines(s.log).map((c) => c.runner), ['pnpm', 'pnpm']);

  resetCcusage();
  const only = setup(t, ['bunx']);
  assert.equal((await runCcusage({ dir: only.dir(), env: only.env })).ok, true);
  assert.deepEqual(readLines(only.log).map((c) => [c.runner, c.args[0]]), [['bunx', CCUSAGE]]);

  resetCcusage();
  const none = setup(t, []);
  const r = await runCcusage({ dir: none.dir(), env: none.env });
  assert.equal(r.ok, false);
  assert.equal(r.reason, 'ccusage-failed');
  assert.match(r.message, /npx: 설치되어 있지 않음\npnpm: 설치되어 있지 않음\nbunx: 설치되어 있지 않음\n.*npx, pnpm, bunx가 없습니다/);
  assert.equal(ccusageLaunches(), 0);
});

test('실패한 실행은 거기서 멈추고, 같은 실행에서 다시 시도하지 않는다', posix, async (t) => {
  // 내려받기가 막힌 컴퓨터: 예전에는 소스 셋이 저마다 npx, pnpm, bunx를 모두 해 봐서 아홉 번을 기다렸다.
  const s = setup(t, ['npx', 'pnpm', 'bunx']);
  const env = { ...s.env, FAKE_CCUSAGE_FAIL: 'exit' };
  const first = await runCcusage({ dir: s.dir('a'), env });
  assert.equal(first.ok, false);
  assert.match(first.message, /npx: .*registry unreachable/);
  const second = await runCcusage({ dir: s.dir('b'), env });
  const third = await runCcusage({ dir: s.dir('c'), env });
  assert.deepEqual([second.ok, second.reason, third.ok], [false, 'ccusage-failed', false]);
  assert.match(second.message, /앞선 ccusage 실행이 실패해서 다시 시도하지 않았습니다 \(npx: .*registry unreachable/);
  assert.deepEqual(readLines(s.log).map((c) => c.runner), ['npx']); // 아홉 번이 아니라 한 번
  assert.equal(ccusageLaunches(), 1);
});

test('시간 초과도 거기서 멈춘다 (다른 실행 방법으로 다시 내려받지 않는다)', posix, async (t) => {
  const s = setup(t, ['npx', 'pnpm']);
  const env = { ...s.env, FAKE_CCUSAGE_FAIL: 'hang' };
  const started = Date.now();
  const r = await runCcusage({ dir: s.dir(), env, timeout: 400 });
  assert.equal(r.ok, false);
  assert.match(r.message, /npx: 시간 초과/);
  assert.ok(Date.now() - started < 5000);
  assert.equal((await runCcusage({ dir: s.dir('b'), env, timeout: 400 })).ok, false);
  assert.deepEqual(readLines(s.log).map((c) => c.runner), ['npx']);
});

test('결과가 비어 있으면 기록이 없는 것이고, 읽을 수 없는 결과는 그 호출만 실패다', posix, async (t) => {
  const s = setup(t, ['npx']);
  write(s.env.FAKE_CCUSAGE_JSON, '');
  assert.deepEqual(await runCcusage({ dir: s.dir('a'), env: s.env }), { ok: true, data: {} });
  write(s.env.FAKE_CCUSAGE_JSON, 'warning: something\n{"daily": [');
  const bad = await runCcusage({ dir: s.dir('b'), env: s.env });
  assert.equal(bad.ok, false);
  assert.match(bad.message, /결과를 읽지 못했습니다/);
  write(s.env.FAKE_CCUSAGE_JSON, 'npm warn something\n{"daily": []}'); // 앞에 붙은 경고 줄은 건너뛴다
  assert.deepEqual(await runCcusage({ dir: s.dir('c'), env: s.env }), { ok: true, data: { daily: [] } });
});

test('Windows에서는 고정된 명령 한 줄을 셸에 넘긴다', posix, async (t) => {
  // Windows 자체는 실행해 보지 못했다. 같은 코드 경로를 /bin/sh로 실행해서, 셸에 넘기는 글자가
  // 경로나 사용자 값 없이 고정값뿐이라는 것만 확인한다 (예전에는 설정 파일 경로를 따옴표로 감싸 넣었다).
  const s = setup(t, ['npx']);
  write(join(s.bin, 'npx.CMD'), ''); // Windows에서 PATH의 npx.cmd를 찾는 것을 흉내 낸다
  const dir = s.dir('C & D %TEMP% "x"');
  const r = await runCcusage({ dir, env: { ...s.env, PATHEXT: '.EXE;.CMD' }, platform: 'win32' });
  assert.equal(r.ok, true, r.message);
  const [call] = readLines(s.log);
  assert.equal(call.cwd, dir);
  assert.deepEqual(call.args, ['--yes', CCUSAGE, ...ARGS]);
});

test('자식 환경: 텔레메트리를 끄고, 한 소스만 셀 때는 다른 에이전트 폴더를 빈 폴더로 돌린다', (t) => {
  const base = { PATH: '/bin', CLAUDE_CONFIG_DIR: '/user/claude', CODEX_HOME: '/user/codex', OPENCLAW_DIR: '/user/claw', COPILOT_OTEL_FILE_EXPORTER_PATH: '/x' };
  const main = childEnv(base, { CLAUDE_CONFIG_DIR: '/a,/b', CODEX_HOME: null });
  assert.deepEqual(main, { PATH: '/bin', CLAUDE_CONFIG_DIR: '/a,/b', OPENCLAW_DIR: '/user/claw', COPILOT_OTEL_FILE_EXPORTER_PATH: '/x', CCUSAGE_TELEMETRY_DISABLED: '1' });
  const empty = join(scratch(t), 'empty');
  const only = isolatedEnv(base, empty, { CODEX_HOME: '/tasks' });
  assert.deepEqual([only.CODEX_HOME, only.CLAUDE_CONFIG_DIR, only.OPENCLAW_DIR, only.PI_AGENT_DIR], ['/tasks', empty, empty, empty]);
  assert.equal('COPILOT_OTEL_FILE_EXPORTER_PATH' in only, false);
  assert.equal(base.CODEX_HOME, '/user/codex'); // 원래 환경은 바꾸지 않는다
});
