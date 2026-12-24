// 시험용 도우미: 가짜 홈 폴더를 만들고, 가짜 npx·pg_restore로 report.mjs를 실행한다.
// 시험은 임시 폴더만 쓰고, 사용자의 홈 폴더나 데이터 폴더는 건드리지 않는다.
import { spawn, spawnSync } from 'node:child_process';
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

export const REPORT = join(dirname(fileURLToPath(import.meta.url)), '..', 'report.mjs');

// 시험이 끝나면 지워지는 임시 폴더.
export function scratch(t, name = 'tur-test-') {
  const dir = mkdtempSync(join(tmpdir(), name));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  return dir;
}

export function write(file, text = '') {
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, text);
  return file;
}

export const mkdir = (...parts) => {
  const dir = join(...parts);
  mkdirSync(dir, { recursive: true });
  return dir;
};

export const sysFor = (home, extra = {}) => ({ home, env: {}, platform: 'darwin', hostname: 'test-mac.local', ...extra });

// ccusage `daily --by-agent --json` 결과 모양의 한 줄.
export const ccusageDay = (period, agent, tokens, model = 'model-a') => ({
  period,
  agents: [
    {
      agent,
      inputTokens: tokens,
      outputTokens: 0,
      cacheCreationTokens: 0,
      cacheReadTokens: 0,
      totalTokens: tokens,
      totalCost: 1,
      modelBreakdowns: [{ modelName: model, inputTokens: tokens, outputTokens: 0, cacheCreationTokens: 0, cacheReadTokens: 0, cost: 1 }],
    },
  ],
});

// pg_restore가 내보내는 COPY 블록을 만든다.
export function copyBlock(table, columns, rows) {
  const lines = rows.map((r) => columns.map((c) => (r[c] == null ? '\\N' : String(r[c]))).join('\t'));
  return [`COPY public.${table} (${columns.join(', ')}) FROM stdin;`, ...lines, '\\.', ''].join('\n');
}

// 가짜 실행 파일 폴더: npx(와 고른 다른 실행 방법)는 가짜 ccusage(fake-ccusage.mjs)를, pg_restore는 "덤프" 파일 내용을 그대로 내보낸다.
export const FAKE_CCUSAGE = join(dirname(fileURLToPath(import.meta.url)), 'fake-ccusage.mjs');
const q = (text) => `'${String(text).replace(/'/g, `'\\''`)}'`;
export function fakeBin(dir, { runners = ['npx'], name = 'bin' } = {}) {
  const bin = mkdir(dir, name);
  for (const runner of runners) {
    write(join(bin, runner), `#!/bin/sh\nFAKE_RUNNER=${runner} exec ${q(process.execPath)} ${q(FAKE_CCUSAGE)} "$@"\n`);
    chmodSync(join(bin, runner), 0o755);
  }
  write(join(bin, 'pg_restore'), '#!/bin/sh\nfor last; do :; done\ncat "$last"\n');
  chmodSync(join(bin, 'pg_restore'), 0o755);
  return bin;
}

const reportEnv = ({ home, bin, env }) => ({ PATH: `${bin}:/usr/bin:/bin`, HOME: home, USERPROFILE: home, TMPDIR: tmpdir(), TZ: 'UTC', ...env });

// 가짜 홈과 가짜 도구로 report.mjs를 실행한다. 네트워크를 쓰지 않는다.
export function runReport({ home, bin, dataDir, args = [], env = {}, cwd }) {
  const r = spawnSync(process.execPath, [REPORT, '--no-open', '--data-dir', dataDir, ...args], { encoding: 'utf8', cwd, env: reportEnv({ home, bin, env }) });
  return { code: r.status, signal: r.signal, out: r.stdout, err: r.stderr };
}

// 같은 실행을 기다리지 않고 시작한다 (신호를 보내는 시험용). 끝나면 { code, signal, out, err }.
export function startReport({ home, bin, dataDir, args = [], env = {} }) {
  const child = spawn(process.execPath, [REPORT, '--no-open', '--data-dir', dataDir, ...args], { env: reportEnv({ home, bin, env }), stdio: ['ignore', 'pipe', 'pipe'] });
  let out = '';
  let err = '';
  child.stdout.on('data', (c) => (out += c));
  child.stderr.on('data', (c) => (err += c));
  const done = new Promise((resolve) => child.on('close', (code, signal) => resolve({ code, signal, out, err })));
  // stderr에 text가 나올 때까지 기다린다 (소스가 시작된 것을 확인하는 용도).
  const sees = (text) =>
    new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error(`출력에 "${text}"가 나오지 않았습니다: ${err}`)), 20_000);
      const check = () => {
        if (!err.includes(text)) return;
        clearTimeout(timer);
        child.stderr.off('data', check);
        resolve();
      };
      child.stderr.on('data', check);
      check();
    });
  return { child, done, sees };
}

export const readJson = (file) => JSON.parse(readFileSync(file, 'utf8'));
export const readLines = (file) => (existsSync(file) ? readFileSync(file, 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l)) : []);

// 리포트 데이터의 에이전트별 토큰 합계.
export function totals(payload) {
  const out = {};
  for (const agents of Object.values(payload.days)) {
    for (const [agent, models] of Object.entries(agents)) out[agent] = (out[agent] ?? 0) + models.reduce((n, x) => n + x.i + x.o + x.w + x.r + (x.x ?? 0), 0);
  }
  return out;
}
export const grand = (payload) => Object.values(totals(payload)).reduce((a, b) => a + b, 0);
