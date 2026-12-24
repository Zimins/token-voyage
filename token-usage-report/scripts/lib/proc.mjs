// 자식 프로세스와 임시 폴더 뒷정리.
import { spawn } from 'node:child_process';
import { lstatSync, readdirSync, rmdirSync, unlinkSync } from 'node:fs';
import { join } from 'node:path';

// ── 자식 프로세스 ────────────────────────────────────────────────────────────
// 실행 중인 자식을 기억해 두었다가, 사용자가 Ctrl-C를 누르거나 터미널을 닫으면 함께 끝낸다.
const running = new Set();
const posix = process.platform !== 'win32';

// 자식과 그 자식이 띄운 프로세스(npx가 띄운 ccusage 등)까지 끝낸다.
// POSIX에서는 자식을 따로 프로세스 그룹으로 띄워 두고 그룹 전체에 신호를 보낸다.
function stop(child, signal) {
  try {
    if (posix && child.pid) process.kill(-child.pid, signal);
    else child.kill(signal);
  } catch {
    try {
      child.kill(signal);
    } catch {} // 이미 끝난 프로세스
  }
}

export function killChildren(signal = 'SIGTERM') {
  for (const child of running) stop(child, signal);
}

// 명령을 실행하고 끝날 때까지 기다린다. 기다리는 동안에도 신호 처리기가 돌 수 있게 비동기로 실행한다.
// 결과: { code, signal, stdout, stderr, error?, timedOut }. onStdout을 주면 stdout을 모으지 않고 조각마다 넘긴다.
export function run(command, args, { timeout = 0, onStdout = null, stderrTail = 4000, ...options } = {}) {
  return new Promise((resolve) => {
    let child;
    try {
      child = spawn(command, args, { stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true, detached: posix, ...options });
    } catch (error) {
      resolve({ code: null, signal: null, stdout: '', stderr: '', error, timedOut: false });
      return;
    }
    running.add(child);
    const out = [];
    let stderr = '';
    let timedOut = false;
    let error = null;
    let hardKill = null;
    let done = false;
    const timer = timeout
      ? setTimeout(() => {
          timedOut = true;
          stop(child, 'SIGTERM');
          hardKill = setTimeout(() => stop(child, 'SIGKILL'), 2000);
        }, timeout)
      : null;
    const finish = (code, signal) => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      clearTimeout(hardKill);
      running.delete(child);
      resolve({ code, signal, stdout: out.join(''), stderr, error, timedOut });
    };
    child.stdout.setEncoding('utf8');
    child.stdout.on('data', (chunk) => (onStdout ? onStdout(chunk) : out.push(chunk)));
    child.stderr.setEncoding('utf8');
    child.stderr.on('data', (chunk) => {
      stderr = (stderr + chunk).slice(-stderrTail);
    });
    child.on('error', (e) => {
      error = e;
      if (child.pid === undefined) finish(null, null); // 실행 파일이 없어 시작하지 못한 경우
    });
    child.on('close', finish);
  });
}

// ── 임시 폴더 ────────────────────────────────────────────────────────────────
// 폴더를 통째로 지운다. 링크(심볼릭 링크, Windows 정션)는 따라 들어가지 않고 링크만 떼어 낸다:
// 임시 폴더에는 사용자의 실제 폴더를 가리키는 링크가 들어 있기 때문이다. 다 지웠으면 true.
export function removeTree(dir) {
  let entries;
  try {
    entries = readdirSync(dir, { withFileTypes: true });
  } catch {
    return false;
  }
  let clean = true;
  for (const e of entries) {
    const p = join(dir, e.name);
    let isLink = e.isSymbolicLink();
    let isDir = e.isDirectory();
    try {
      const st = lstatSync(p); // 폴더 목록이 알려 준 종류를 한 번 더 확인한다
      isLink = st.isSymbolicLink();
      isDir = st.isDirectory();
    } catch {
      continue; // 그사이에 없어졌다
    }
    if (isLink || !isDir) {
      try {
        unlinkSync(p);
      } catch {
        try {
          if (isLink) rmdirSync(p); // 폴더 링크를 unlink로 지울 수 없는 시스템: 빈 폴더 지우기로 링크만 뗀다
          else clean = false;
        } catch {
          clean = false;
        }
      }
    } else if (!removeTree(p)) clean = false;
  }
  if (!clean) return false; // 못 지운 것이 있으면 그 위 폴더는 건드리지 않는다
  try {
    rmdirSync(dir);
    return true;
  } catch {
    return false;
  }
}

// 예전 실행이 갑자기 끝나서 남은 임시 폴더(하루 넘은 것)를 지운다. pattern은 폴더 이름에 맞출 정규식이다.
export function removeStale(tmp, pattern, { maxAgeMs = 24 * 60 * 60 * 1000, now = Date.now() } = {}) {
  let entries;
  try {
    entries = readdirSync(tmp, { withFileTypes: true });
  } catch {
    return 0;
  }
  let removed = 0;
  for (const e of entries) {
    if (!pattern.test(e.name) || !e.isDirectory()) continue;
    const p = join(tmp, e.name);
    try {
      const st = lstatSync(p);
      if (st.isDirectory() && now - st.mtimeMs > maxAgeMs && removeTree(p)) removed++;
    } catch {} // 다른 실행이 먼저 지웠다
  }
  return removed;
}
