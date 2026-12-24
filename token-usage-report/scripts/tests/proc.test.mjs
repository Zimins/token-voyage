import assert from 'node:assert/strict';
import { existsSync, readFileSync, readdirSync, symlinkSync, utimesSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import { killChildren, removeStale, removeTree, run } from '../lib/proc.mjs';
import { mkdir, scratch, write } from './helpers.mjs';

const posix = { skip: process.platform === 'win32' ? '셸 명령을 쓰는 시험이라 Windows에서는 건너뜀' : false };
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

test('명령을 실행하고 출력과 종료 코드를 돌려준다', posix, async () => {
  const ok = await run('/bin/sh', ['-c', 'echo out; echo err >&2']);
  assert.deepEqual([ok.code, ok.signal, ok.stdout, ok.stderr, ok.timedOut, ok.error], [0, null, 'out\n', 'err\n', false, null]);
  const bad = await run('/bin/sh', ['-c', 'exit 3']);
  assert.equal(bad.code, 3);
  const chunks = [];
  const streamed = await run('/bin/sh', ['-c', 'printf "a\\nb\\n"'], { onStdout: (c) => chunks.push(c) });
  assert.equal(chunks.join(''), 'a\nb\n');
  assert.equal(streamed.stdout, '');
});

test('없는 명령은 오류로 돌려주고 멈추지 않는다', async () => {
  const r = await run('token-usage-report-no-such-command', ['x']);
  assert.equal(r.error?.code, 'ENOENT');
  assert.equal(r.code, null);
});

test('시간 초과: 자식과 그 자식이 띄운 프로세스까지 끝낸다', posix, async (t) => {
  const pidFile = join(scratch(t), 'pid');
  const started = Date.now();
  // 셸이 sleep을 띄우고 기다린다 (npx가 ccusage를 띄우는 것과 같은 모양).
  const r = await run('/bin/sh', ['-c', `sleep 30 & echo $! > '${pidFile}'; wait`], { timeout: 300 });
  assert.equal(r.timedOut, true);
  assert.ok(Date.now() - started < 5000);
  const grandchild = Number(readFileSync(pidFile, 'utf8'));
  assert.equal(await until(() => !alive(grandchild)), true, '손자 프로세스가 남아 있음');
});

test('killChildren은 실행 중인 자식을 모두 끝낸다', posix, async (t) => {
  const pidFile = join(scratch(t), 'pid');
  const pending = run('/bin/sh', ['-c', `sleep 30 & echo $! > '${pidFile}'; wait`]);
  assert.equal(await until(() => existsSync(pidFile) && readFileSync(pidFile, 'utf8').trim() !== ''), true);
  killChildren();
  const r = await pending;
  assert.equal(r.signal, 'SIGTERM');
  assert.equal(await until(() => !alive(Number(readFileSync(pidFile, 'utf8')))), true);
  killChildren(); // 실행 중인 것이 없어도 문제없다
});

test('임시 폴더를 지울 때 링크는 따라가지 않고 링크만 뗀다', (t) => {
  const root = scratch(t);
  const real = mkdir(root, 'real-data');
  const kept = write(join(real, 'transcript.jsonl'), 'keep me');
  write(join(real, 'deep', 'more.jsonl'), 'keep me too');
  const tmp = mkdir(root, 'tmp', 'staging', 'projects');
  symlinkSync(real, join(tmp, '0__real'), 'dir'); // 사용자의 실제 폴더를 가리키는 링크
  symlinkSync(kept, join(tmp, 'file-link'));
  symlinkSync(join(root, 'gone'), join(tmp, 'dangling'));
  write(join(root, 'tmp', 'ccusage', 'ccusage.json'), '{}');
  assert.equal(removeTree(join(root, 'tmp')), true);
  assert.equal(existsSync(join(root, 'tmp')), false);
  assert.equal(readFileSync(kept, 'utf8'), 'keep me');
  assert.equal(readFileSync(join(real, 'deep', 'more.jsonl'), 'utf8'), 'keep me too');
  assert.equal(removeTree(join(root, 'tmp')), false); // 없는 폴더
});

test('예전 실행이 남긴 임시 폴더는 하루가 지난 것만, 이름이 맞는 것만 지운다', (t) => {
  const tmp = scratch(t);
  const NAME = /^token-usage-report-[A-Za-z0-9]{6}$/;
  const old = new Date(Date.now() - 3 * 24 * 60 * 60 * 1000);
  const make = (name, when) => {
    write(join(tmp, name, 'aside', 'db-1', 'bayside.sqlite'), 'copy');
    if (when) utimesSync(join(tmp, name), when, when);
  };
  make('token-usage-report-abc123', old); // 지울 것
  make('token-usage-report-NEW456', null); // 지금 실행 중일 수 있다
  make('token-usage-report-my-backup', old); // 이름이 다르다 (사람이 만든 폴더일 수 있다)
  make('other-tool-abc123', old);
  write(join(tmp, 'token-usage-report-file01'), 'not a folder');
  utimesSync(join(tmp, 'token-usage-report-file01'), old, old);
  assert.equal(removeStale(tmp, NAME), 1);
  assert.deepEqual(readdirSync(tmp).sort(), ['other-tool-abc123', 'token-usage-report-NEW456', 'token-usage-report-file01', 'token-usage-report-my-backup']);
  assert.equal(removeStale(join(tmp, 'missing'), NAME), 0);
});
