#!/usr/bin/env node
// 이 컴퓨터의 AI 에이전트 사용 기록을 모아 인터랙티브 HTML 리포트를 만든다.
// 집계는 scripts/sources/ 아래의 소스가 하나씩 맡는다. 소스가 실패하거나 해당 도구가 없으면
// 그 소스만 건너뛰고 이유를 남긴다.
// 사용법: node report.mjs --help
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { FILL_LABEL, STATS_FILE, fillDays, mergeRecords } from './lib/claude-stats.mjs';
import { addDays, agentInfo, daysTotal, inYear, list, localDate, seconds, shiftDate, sum, systemZone, tokens, total } from './lib/core.mjs';
import { HISTORY_FILE, HistoryError, loadHistory, mergeDays, mergeSeen, saveHistory } from './lib/history.mjs';
import { ledgerDays, mergeLedger, pruneLedger } from './lib/ledger.mjs';
import { legacyExcess } from './lib/multica.mjs';
import { claudeConfig, oldestClaudeSession } from './lib/paths.mjs';
import { killChildren, removeStale, removeTree } from './lib/proc.mjs';
import { countedClaude, countedCodex } from './lib/seen.mjs';
import aside from './sources/aside.mjs';
import ccusage from './sources/ccusage.mjs';
import claudeCowork from './sources/claude-cowork.mjs';
import claudeStats from './sources/claude-stats.mjs';
import cursor from './sources/cursor.mjs';
import multicaCodex from './sources/multica-codex.mjs';
import multicaDb from './sources/multica-db.mjs';
import paperclip from './sources/paperclip.mjs';
import unmeasured from './sources/unmeasured.mjs';

// 순서가 중요하다: multica-db는 앞의 소스가 디스크에서 센 세션을 빼고, unmeasured는 집계된 에이전트를 뺀다.
const SOURCES = [ccusage, claudeCowork, multicaCodex, multicaDb, aside, paperclip, cursor, claudeStats, unmeasured];
// 익명 순위 서버. 리포트는 이 주소를 담기만 하고, 사용자가 화면에서 동의하기 전에는 아무것도 보내지 않는다.
// 주소가 바뀌면 예전 주소로 참여한 설치는 새 리포트에서 철회할 수 없으므로 함부로 바꾸지 않는다.
const RANKING_URL = 'https://2026tokenworld.lightsoft.dev';
// 리포트가 세는 해. 1월 1일부터 12월 31일까지만 리포트, 터미널 요약, 순위에 들어간다. 해가 바뀌어도 저절로 넘어가지 않는다.
// 누적 기록(history-v2.json)에는 다른 해의 날짜도 그대로 둔다: 이미 센 세션을 가리는 계산이 전체 기록을 쓰고, 지운 수치는 되살릴 수 없다.
const REPORT_YEAR = '2026';
const ASSETS = join(dirname(fileURLToPath(import.meta.url)), '..', 'assets');

const REASONS = {
  excluded: '옵션으로 제외함',
  'not-found': '이 컴퓨터에 없음',
  'no-data': '사용 기록 없음',
  'no-dump': '백업 파일이 없음',
  'no-pg-restore': 'pg_restore가 없음',
  'no-sqlite': 'SQLite를 읽을 수단이 없음',
  'no-symlink': '링크 폴더를 만들 수 없음',
  'volume-offline': '작업 폴더가 있는 디스크가 연결되어 있지 않음',
  'needs-ccusage': '이전 기록과 겹치는지 가리려면 기본 집계가 한 번 성공해야 함',
  'ccusage-failed': 'ccusage 실행 실패',
  'pg-restore-failed': 'pg_restore 실행 실패',
  'sqlite-failed': 'SQLite 파일을 읽지 못함',
  error: '오류',
};
const HELP = `사용법: node report.mjs [옵션]

${REPORT_YEAR}년 1월 1일부터 12월 31일까지의 사용량만 셉니다.

  --out 파일.html     3D 리포트를 다른 위치에 저장
  --no-open           브라우저를 열지 않음
  --no-history        누적 기록을 읽지도 쓰지도 않고, 지금 남은 로그만 집계 (Claude Code 통계로 채우지 않음)
  --data-dir 폴더     누적 기록(history-v2.json)과 리포트를 둘 폴더
                      (기본 ~/.token-usage-report, 환경 변수 TOKEN_USAGE_REPORT_HOME)
  --no-ranking        순위와 공유 링크를 뺀 리포트를 만듦 (서버 주소를 넣지 않음)
  --only 소스,소스    적은 소스만 집계
  --skip 소스,소스    적은 소스를 빼고 집계
  --json 파일.json    리포트에 넣는 데이터를 JSON 파일로도 저장
  --help              이 도움말

소스: ${SOURCES.map((s) => s.id).join(', ')}`;

function fail(message) {
  console.error(`오류: ${message}`);
  process.exit(1);
}
if (Number(process.versions.node.split('.')[0]) < 18) fail(`Node.js 18 이상이 필요합니다. 지금 버전은 ${process.versions.node}입니다. https://nodejs.org 에서 새 버전을 설치하세요.`);

function parseArgs(argv) {
  const opts = { open: true, history: true, ranking: true, help: false, out: null, dataDir: null, json: null, only: null, skip: [] };
  const withValue = { '--out': 'out', '--data-dir': 'dataDir', '--json': 'json', '--only': 'only', '--skip': 'skip' };
  const flags = { '--no-open': ['open', false], '--no-history': ['history', false], '--no-ranking': ['ranking', false], '--help': ['help', true], '-h': ['help', true] };
  for (let i = 0; i < argv.length; i++) {
    const eq = argv[i].startsWith('--') ? argv[i].indexOf('=') : -1;
    const name = eq === -1 ? argv[i] : argv[i].slice(0, eq);
    if (flags[name]) {
      opts[flags[name][0]] = flags[name][1];
    } else if (withValue[name]) {
      const value = eq === -1 ? argv[++i] : argv[i].slice(eq + 1);
      if (!value) fail(`${name} 뒤에 값을 적어 주세요. (예: ${name === '--only' || name === '--skip' ? `${name} aside,paperclip` : `${name} 경로`})`);
      opts[withValue[name]] = name === '--only' || name === '--skip' ? list(value) : value;
    } else {
      fail(`알 수 없는 옵션입니다: ${argv[i]}\n\n${HELP}`);
    }
  }
  const known = new Set(SOURCES.map((s) => s.id));
  const unknown = [...(opts.only ?? []), ...opts.skip].filter((id) => !known.has(id));
  if (unknown.length) fail(`알 수 없는 소스입니다: ${unknown.join(', ')}\n쓸 수 있는 소스: ${[...known].join(', ')}`);
  return opts;
}

// 템플릿의 __REPORT_DATA__ 자리에 데이터를 넣어 저장한다.
function writeReport(template, file, payload) {
  const html = readFileSync(template, 'utf8');
  if (html.split('__REPORT_DATA__').length !== 2) throw new Error(`템플릿에 __REPORT_DATA__ 자리가 정확히 하나 있어야 합니다: ${template}`);
  const data = JSON.stringify(payload).replace(/</g, '\\u003c').replace(/\u2028/g, '\\u2028').replace(/\u2029/g, '\\u2029');
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, html.replace('__REPORT_DATA__', () => data));
}

const num = (n) => n.toLocaleString('en-US');

const opts = parseArgs(process.argv.slice(2));
if (opts.help) {
  console.log(HELP);
  process.exit(0);
}

const sys = { home: homedir(), env: process.env, platform: process.platform };
const dataDir = resolve(opts.dataDir || process.env.TOKEN_USAGE_REPORT_HOME || join(sys.home, '.token-usage-report'));
const historyFile = join(dataDir, HISTORY_FILE);
const outFile = resolve(opts.out || join(dataDir, 'report.html'));
const classicFile = join(dataDir, 'report-classic.html');

// 누적 기록을 먼저 읽는다. 읽을 수 없는 파일은 덮어쓰지 않고 멈춘다.
let history = null;
if (opts.history) {
  try {
    history = loadHistory(dataDir);
  } catch (e) {
    if (!(e instanceof HistoryError)) throw e;
    fail(`누적 기록을 읽지 못했습니다: ${e.file ?? historyFile}\n(${e.message})\n파일을 확인하거나 --no-history로 실행해 주세요.`);
  }
}

// 날짜를 나누는 시간대. 누적 기록이 있으면 그 기록을 처음 만든 시간대를 계속 쓴다: 날짜별로 큰 쪽을 남기는 규칙은
// 같은 시간대로 나눈 값끼리만 맞기 때문이다.
const systemTimeZone = systemZone();
const zone = history?.timeZone ?? systemTimeZone;

// 링크 폴더, 설정 파일, DB 복사본을 두는 임시 폴더. 끝나면 지운다 (안에 든 링크는 따라가지 않고 링크만 뗀다).
const TMP_NAME = /^token-usage-report-[A-Za-z0-9]{6}$/;
let tmpRoot = null;
process.on('exit', () => {
  if (tmpRoot) removeTree(tmpRoot);
});
// Ctrl-C, 종료 요청, 터미널 닫힘: 실행 중인 ccusage·pg_restore를 끝내고 임시 폴더를 지운 뒤 멈춘다.
const SIGNALS = { SIGHUP: 1, SIGINT: 2, SIGTERM: 15, ...(process.platform === 'win32' ? { SIGBREAK: 21 } : {}) };
for (const [signal, number] of Object.entries(SIGNALS)) {
  process.on(signal, () => {
    killChildren();
    process.exit(128 + number);
  });
}

function cleanupDays(dir) {
  try {
    const n = JSON.parse(readFileSync(join(dir, 'settings.json'), 'utf8')).cleanupPeriodDays;
    if (Number.isFinite(n) && n > 0) return n;
  } catch {} // 설정 파일이 없거나 읽을 수 없다
  return null;
}
// 설정 파일이 없으면 다음 위치를 보고, 끝까지 없으면 기본값을 쓴다.
const retentionDays = [...claudeConfig(sys).dirs, join(sys.home, '.claude')].reduce((found, dir) => found ?? cleanupDays(dir), null) ?? 30;
// 그 설정 폴더의 대화 기록이 지워지는 기간. ~/.config/claude 는 ~/.claude 의 설정도 본다.
const folderRetentionDays = (dir) =>
  cleanupDays(dir) ?? (dir === join(sys.env?.XDG_CONFIG_HOME || join(sys.home, '.config'), 'claude') ? cleanupDays(join(sys.home, '.claude')) : null) ?? 30;

// Gemini CLI도 기본 설정에서 30일이 지난 대화를 지운다 (general.sessionRetention). 지우지 않게 해 두었으면 null.
function geminiRetentionDays() {
  let set = {};
  try {
    set = JSON.parse(readFileSync(join(sys.home, '.gemini', 'settings.json'), 'utf8')).general?.sessionRetention ?? {};
  } catch {} // 설정 파일이 없거나 읽을 수 없으면 기본값으로 본다
  if (set.enabled === false) return null;
  const m = /^(\d+)([hdwm])$/.exec(String(set.maxAge ?? '30d'));
  return m ? Math.ceil(Number(m[1]) * { h: 1 / 24, d: 1, w: 7, m: 30 }[m[2]]) : 30;
}

const now = new Date();
const days = {}; // 로그 파일에서 센 값 (날짜 → 에이전트 → 행)
const ctx = {
  sys,
  dataDir,
  zone,
  year: REPORT_YEAR, // 소스가 화면에 알리는 토큰 수도 이 해의 것만 센다. 모으는 기록 자체는 거르지 않는다.
  retentionDays,
  // ccusage에 넘기는 환경. ccusage의 가격표 캐시를 홈 폴더(~/.cache)가 아니라 데이터 폴더에 두게 한다.
  childEnv: { ...sys.env, XDG_CACHE_HOME: join(dataDir, 'cache') },
  days, // 앞선 소스까지 모인 결과
  status: {}, // 소스 id → 'ok' | 'skipped' | 'error'
  memo: {}, // 소스들이 함께 쓰는 폴더 조사 결과 (lib/seen.mjs)
  seen: { claudeSessions: new Set(history?.seen.claudeSessions), codexThreads: new Set(history?.seen.codexThreads) },
  legacy: history?.legacy ? { ...history.legacy } : null, // 버전 1에서 넘어온 기록 (아직 Multica DB와 대조하지 않음)
  disabled: new Set(list(process.env.TOKEN_USAGE_REPORT_DISABLE)), // 시험용: 없는 셈 칠 도구 (pg_restore, node:sqlite, sqlite3, symlink)
  tmp(name) {
    if (!tmpRoot) {
      removeStale(tmpdir(), TMP_NAME); // 예전 실행이 갑자기 끝나서 남긴 폴더
      tmpRoot = mkdtempSync(join(tmpdir(), 'token-usage-report-'));
    }
    const dir = join(tmpRoot, name);
    mkdirSync(dir, { recursive: true });
    return dir;
  },
};

const sources = []; // 리포트에 넣는 소스별 결과
const lines = []; // 터미널 요약에 쓰는 설명
const warnings = [];
const coverage = [];
const freshLedgers = {}; // 장부 소스가 이번에 읽은 세션별 기록 (에이전트 이름 → { kind, costless, sessions })
const freshSeen = { claudeSessions: [], codexThreads: [] };
let freshStats = {}; // Claude Code 통계 파일의 날짜별 값
let ccusageError = null;
let reconciled = false;
const keepSeen = (seen) => {
  for (const key of Object.keys(freshSeen)) freshSeen[key].push(...(seen?.[key] ?? []));
};

for (const [index, source] of SOURCES.entries()) {
  const started = performance.now();
  const result = { id: source.id, status: 'ok' };
  let detail = '';
  process.stderr.write(`[${index + 1}/${SOURCES.length}] ${source.label} … `);
  // --no-history 는 남은 로그만 센다는 뜻이라 통계로 채우는 것도 하지 않는다.
  if ((opts.only && !opts.only.includes(source.id)) || opts.skip.includes(source.id) || (!opts.history && source.id === claudeStats.id)) {
    Object.assign(result, { status: 'skipped', reason: 'excluded' });
  } else {
    try {
      const found = await source.detect(ctx);
      const out = found.ok ? await source.collect(ctx, found) : { skipped: found.reason };
      if (out.skipped) Object.assign(result, { status: 'skipped', reason: out.skipped });
      if (out.days) {
        addDays(days, out.days);
        detail = `${num(daysTotal(inYear(out.days, REPORT_YEAR)))} 토큰`;
      }
      if (out.ledgers) {
        Object.assign(freshLedgers, out.ledgers);
        detail = `${num(out.tokens ?? 0)} 토큰`;
      }
      if (out.coverage) coverage.push(...out.coverage);
      if (out.note) detail = detail ? `${detail} (${out.note})` : out.note;
      keepSeen(out.seen);
      if (out.claudeStats) freshStats = out.claudeStats;
      if (out.reconciled) reconciled = true;
    } catch (e) {
      // 도구가 없어서 못 읽은 것(no-…)은 건너뜀으로, 그 밖은 실패로 남긴다.
      const reason = String(e.reason ?? e.code ?? 'error').toLowerCase();
      Object.assign(result, { status: /^no[t]?-/.test(reason) ? 'skipped' : 'error', reason });
      detail = String(e.message ?? e).trim().split('\n').slice(-3).join(' / ').slice(0, 300);
      if (source.id === 'ccusage') ccusageError = String(e.message ?? e);
    }
  }
  result.ms = Math.round(performance.now() - started);
  ctx.status[source.id] = result.status;
  sources.push(result);
  // 버전 1 기록에서 넘어온 뒤 기본 집계가 처음 성공했을 때, 그 기록이 지금 디스크에 남은 것보다 더 품고 있는 양을 재어 둔다.
  if (source.id === 'ccusage' && result.status === 'ok' && ctx.legacy && !ctx.legacy.excess) {
    ctx.legacy.excess = legacyExcess(history.days, days);
  }
  const why = REASONS[result.reason] ?? result.reason;
  const text =
    result.status === 'ok' ? (source.outsideTotals ? `확인함(합계에 넣지 않음): ${detail}` : `집계됨${detail ? `, ${detail}` : ''}`)
    : result.status === 'skipped' ? `건너뜀: ${why}${detail ? ` (${detail})` : ''}`
    : `실패: ${why}${detail ? ` (${detail})` : ''}`;
  lines.push(`- ${source.label}: ${text} [${seconds(result.ms)}]`);
  process.stderr.write(`${text} [${seconds(result.ms)}]\n`);
}

// 파일에서 이미 센 세션. 장부(Multica 데이터베이스, Paperclip 로그)가 같은 세션을 한 번 더 더하지 않도록 기억해 둔다.
// 장부를 쓰는 도구가 있는 컴퓨터에서만 남긴다 (--no-history에서는 이번에 읽은 장부가 있을 때만 필요하다).
const savedLedgers = history?.ledgers ?? {};
const tracks = (source) => {
  try {
    return Boolean(source.tracksSessions?.(ctx));
  } catch {
    return false;
  }
};
if (Object.keys(savedLedgers).length || Object.keys(freshLedgers).length || (opts.history && SOURCES.some(tracks))) {
  keepSeen({ claudeSessions: countedClaude(ctx), codexThreads: countedCodex(ctx) });
}
const seen = {
  claudeSessions: mergeSeen(history?.seen.claudeSessions, freshSeen.claudeSessions),
  codexThreads: mergeSeen(history?.seen.codexThreads, freshSeen.codexThreads),
};
const seenByKind = { claude: new Set(seen.claudeSessions), codex: new Set(seen.codexThreads) };

// 로그에서 센 값: 에이전트가 오래된 로그를 지워도 지난달 수치가 줄지 않도록, 날짜·에이전트별로 큰 쪽을 남긴다.
const byDate = (obj) => Object.fromEntries(Object.entries(obj).sort(([a], [b]) => a.localeCompare(b)));
mergeDays(days, history?.days);
const logDays = byDate(days);

// 장부에서 온 값: 저장해 둔 세션과 이번에 읽은 세션을 합친 다음, 파일에서 이미 센 세션을 빼고 날짜별로 묶는다.
const ledgers = {};
const ledgerCells = {};
const noCost = {}; // 비용 기록이 없는 원본에서 온 토큰 (에이전트 이름 → 토큰)
for (const label of new Set([...Object.keys(savedLedgers), ...Object.keys(freshLedgers)])) {
  const { kind, costless } = freshLedgers[label] ?? savedLedgers[label];
  const sessions = pruneLedger(mergeLedger(savedLedgers[label]?.sessions, freshLedgers[label]?.sessions), seenByKind[kind]);
  ledgers[label] = { kind, costless, sessions };
  const own = ledgerDays(label, sessions).days;
  addDays(ledgerCells, own);
  const tokens = daysTotal(inYear(own, REPORT_YEAR));
  if (costless && tokens > 0) noCost[label] = tokens;
}
const today = localDate(now, zone);
const firstRun = history?.firstRun ?? today;

// Claude Code 통계: 대화 기록이 지워진 날에 통계가 더 많은 만큼만 채운다. 읽은 값은 따로 저장해 두고(파일이 다시
// 만들어져도 남게), 채운 값은 저장하지 않고 실행할 때마다 다시 계산한다.
const statsAll = mergeRecords(history?.stats, freshStats);
const knownClaude = new Map(); // 날짜 → Map(모델 → 이미 센 토큰)
for (const [source, isClaude] of [[logDays, (agent) => agent === 'claude'], [ledgerCells, (agent) => ledgers[agent]?.kind === 'claude']]) {
  for (const [date, agents] of Object.entries(source)) {
    for (const [agent, models] of Object.entries(agents)) {
      if (!isClaude(agent)) continue;
      const known = knownClaude.get(date) ?? new Map();
      for (const x of models) known.set(x.m, (known.get(x.m) ?? 0) + tokens(x));
      knownClaude.set(date, known);
    }
  }
}
// 어느 날의 대화 기록을 지워지기 전에 읽었는지는 실행할 때마다 설정 폴더별로 적어 둔다: day 에 실행해서 dir 의 from 부터의
// 기록이 온전히 있었다. 지난 실행의 구간은 고치지 않는다. 그래서 나중에 보관 기간을 바꿔도 이미 정한 것은 달라지지 않는다.
const readLogs = sources.some((s) => s.id === ccusage.id && s.status === 'ok');
const runs = [...(history?.runs ?? [])];
const { dirs, projectRoots } = claudeConfig(sys);
const known = new Set(runs.map((r) => r.dir)); // 한 번 적은 폴더는 비어도 계속 적는다: 안 적으면 그 뒤의 날이 모두 덜 읽은 것이 된다
const folders = dirs
  .map((dir, i) => ({ dir: relative(sys.home, dir), keep: folderRetentionDays(dir), oldest: oldestClaudeSession([projectRoots[i]]), stats: existsSync(join(dir, STATS_FILE)) }))
  .filter((f) => f.oldest !== null || f.stats || known.has(f.dir));
// 읽은 날을 적기 전의 기록(예전 버전): 알 수 있는 실행은 처음과 마지막으로 저장한 때뿐이다. 그 사이는 모르므로 센 것으로
// 치지 않는다 (덜 세는 것보다 통계까지 더 채우는 쪽이 낫다).
if (history && !history.runs) {
  const saved = [history.legacy?.lastRun, history.savedAt].filter(Number.isFinite).map((at) => localDate(new Date(at), zone));
  for (const day of [...new Set([firstRun, ...saved])].sort()) for (const { dir, keep } of folders) runs.push({ dir, day, from: shiftDate(day, 1 - Math.min(keep, 30)) });
}
for (const { dir, keep, oldest } of readLogs ? folders : []) {
  // 보관 기간의 첫날은 시각에 따라 일부가 이미 지워졌을 수 있어 뺀다. 보관 기간을 방금 늘렸어도 지워진 기록은 돌아오지
  // 않으므로, 남은 가장 오래된 대화 기록보다 앞선 날도 읽은 것으로 치지 않는다. 남은 것이 하나도 없으면 최근만 친다.
  const kept = shiftDate(today, 1 - (oldest === null ? Math.min(keep, 30) : keep));
  const onDisk = oldest === null ? kept : localDate(new Date(oldest), zone);
  const from = onDisk > kept ? onDisk : kept;
  const same = runs.findIndex((r) => r.dir === dir && r.day === today);
  if (same < 0) runs.push({ dir, day: today, from });
  else if (from < runs[same].from) runs[same] = { dir, day: today, from };
}
// 기록이 있을 수 있는 폴더를 모두 읽은 날만 센 것이다. 이번에는 안 보여도(다른 셸의 CLAUDE_CONFIG_DIR) 남아 있는 폴더는 넣는다.
const recorded = [...new Set(runs.map((r) => r.dir))];
const present = recorded.filter((dir) => existsSync(resolve(sys.home, dir)));
const needed = present.length ? present : recorded;
const covered = (date) => needed.length > 0 && needed.every((dir) => runs.some((r) => r.dir === dir && r.from <= date && date < r.day));
const useStats = sources.find((s) => s.id === claudeStats.id)?.reason !== 'excluded';
const filled = useStats
  ? fillDays(inYear(statsAll, REPORT_YEAR), { known: knownClaude, covered, recent: shiftDate(today, -Math.min(retentionDays, 30)) })
  : {};
const filledDates = Object.keys(filled).sort();
const statsFill = filledDates.length ? { from: filledDates[0], to: filledDates.at(-1), tokens: daysTotal(filled) } : null;
const allDays = byDate(addDays(addDays(structuredClone(logDays), ledgerCells), filled));
const sortedDays = inYear(allDays, REPORT_YEAR); // 여기부터 리포트에 들어가는 것은 모두 이 해의 기록이다

// 이 날 이전의 Claude Code 기록은 지워졌을 수 있다. 그 해가 시작되기 전이면 이 리포트의 수치와는 관계없다.
// 그 해의 Claude Code 기록이 하나도 남지 않았을 때가 가장 많이 빠진 때이므로, 모든 해의 기록에서 Claude Code를 썼는지 본다.
const claudeFrom = Object.values(allDays).some((d) => d.claude || d[FILL_LABEL]) ? shiftDate(firstRun, -retentionDays) : null;
const geminiDays = geminiRetentionDays();
const geminiFrom = geminiDays !== null && Object.values(allDays).some((d) => d.gemini) ? shiftDate(firstRun, -geminiDays) : null;
const rankingUrl = opts.ranking ? String(process.env.TOKEN_USAGE_REPORT_RANKING_URL ?? RANKING_URL).trim() : '';
const payload = {
  generatedAt: now.toISOString(),
  today,
  year: REPORT_YEAR,
  claudeCompleteFrom: claudeFrom > `${REPORT_YEAR}-01-01` ? claudeFrom : null,
  claudeStats: statsFill, // 통계로 채운 날의 범위와 토큰 수. 없으면 null
  geminiCompleteFrom: geminiFrom > `${REPORT_YEAR}-01-01` ? geminiFrom : null,
  days: sortedDays,
  agentInfo: agentInfo(sortedDays, new Set([...Object.keys(noCost), ...(statsFill ? [FILL_LABEL] : [])])),
  coverage,
  sources,
  ranking: { url: rankingUrl },
};
let exitCode = 0;
if (opts.json) {
  try {
    mkdirSync(dirname(resolve(opts.json)), { recursive: true });
    writeFileSync(resolve(opts.json), JSON.stringify(payload));
  } catch (e) {
    warnings.push(`--json 파일을 쓰지 못했습니다: ${resolve(opts.json)} (${e.message})`);
    exitCode = 1;
  }
}

// 그 해의 기록이 없어도 다른 해의 기록은 저장한다. 원본 로그가 지워지면 되살릴 수 없다.
let migrated = null;
if (opts.history && (Object.keys(allDays).length || Object.keys(statsAll).length)) {
  try {
    saveHistory(historyFile, { firstRun, timeZone: zone, days: logDays, seen, ledgers, legacy: reconciled ? null : ctx.legacy, stats: statsAll, runs });
    migrated = history?.migratedFrom ?? null;
  } catch (e) {
    warnings.push(`누적 기록을 저장하지 못했습니다: ${historyFile} (${e.message})\n      다음 실행은 이번 결과를 기억하지 못합니다.`);
  }
}

if (!Object.keys(sortedDays).length) {
  if (ccusageError) fail(`ccusage를 실행하지 못했습니다.\n${ccusageError}`);
  console.log(`이 컴퓨터에서 집계할 수 있는 ${REPORT_YEAR}년 AI 에이전트 사용 기록을 찾지 못했습니다.`);
  if (Object.keys(allDays).length) console.log(`다른 해의 기록은 있지만, 이 리포트는 ${REPORT_YEAR}년만 셉니다.`);
  for (const w of warnings) console.error(`주의: ${w}`);
  process.exit(exitCode);
}

try {
  writeReport(join(ASSETS, 'template.html'), outFile, payload);
} catch (e) {
  fail(`리포트 파일을 만들지 못했습니다.\n${e.message}`);
}
// 2D 리포트는 데이터 폴더에 둔다. --out으로 3D 리포트를 다른 곳에 썼는데 데이터 폴더에는 쓸 수 없는 경우에도 멈추지 않는다.
let hasClassic = existsSync(join(ASSETS, 'classic.html'));
if (hasClassic) {
  try {
    writeReport(join(ASSETS, 'classic.html'), classicFile, payload);
  } catch (e) {
    hasClassic = false;
    warnings.push(`2D 리포트를 만들지 못했습니다: ${classicFile} (${e.message})`);
  }
}

// 터미널/에이전트용 요약
const months = {};
for (const [date, agents] of Object.entries(sortedDays)) {
  const m = (months[date.slice(0, 7)] ??= { tokens: 0, cost: 0, agents: {} });
  for (const [agent, models] of Object.entries(agents)) {
    const n = total(models);
    m.tokens += n;
    m.cost += sum(models, 'c');
    m.agents[agent] = (m.agents[agent] ?? 0) + n;
  }
}
console.log(`${REPORT_YEAR}년 사용량`);
console.log('월\t전체 토큰\tAPI 환산 비용(USD)\t에이전트별 토큰');
for (const [month, m] of Object.entries(months).sort()) {
  const detail = Object.entries(m.agents)
    .sort((a, b) => b[1] - a[1])
    .map(([a, n]) => `${a} ${num(n)}`)
    .join(', ');
  console.log(`${month}\t${num(m.tokens)}\t${m.cost.toFixed(2)}\t${detail}`);
}
const year = Object.values(months);
const byAgent = {};
for (const m of year) for (const [agent, n] of Object.entries(m.agents)) byAgent[agent] = (byAgent[agent] ?? 0) + n;
if (year.length) console.log(`합계\t${num(sum(year, 'tokens'))}\t${sum(year, 'cost').toFixed(2)}\t${Object.entries(byAgent).sort((a, b) => b[1] - a[1]).map(([a, n]) => `${a} ${num(n)}`).join(', ')}`);
console.log(`\n소스별 집계 (전체 ${seconds(sum(sources, 'ms'))})`);
for (const line of lines) console.log(line);
if (ccusageError) console.log('\n주의: ccusage를 실행하지 못해 Claude Code, Codex 등 기본 집계가 이번 실행에서 빠졌습니다. 저장해 둔 누적 기록만 반영했습니다.');
if (statsFill) {
  console.log(`\n주의: ${statsFill.from}~${statsFill.to}의 지워진 Claude Code 기록은 Claude Code 통계(stats-cache.json)로 채웠습니다 (${num(statsFill.tokens)} 토큰, 합계에 포함). 부정확할 수 있습니다. 같은 응답을 여러 번 센 값이 있어 실제보다 많을 수 있습니다.`);
}
if (payload.claudeCompleteFrom) console.log(`\n주의: ${payload.claudeCompleteFrom} 이전 Claude Code 사용량은 로그가 이미 지워져 ${statsFill ? '통계에도 없는 날은 빠져 있을 수 있습니다' : '실제보다 적을 수 있습니다'}.`);
if (payload.geminiCompleteFrom) console.log(`\n주의: ${payload.geminiCompleteFrom} 이전 Gemini CLI 사용량은 실제보다 적을 수 있습니다. Gemini CLI는 기본 설정에서 30일이 지난 대화 기록을 지웁니다.`);
if (Object.keys(noCost).length) {
  const labels = Object.entries(noCost).map(([label, n]) => `${label} ${num(n)}`).join(', ');
  console.log(`\n주의: 비용 기록이 없는 원본(Multica 데이터베이스)에서 온 ${num(Object.values(noCost).reduce((a, n) => a + n, 0))} 토큰은 비용에 들어 있지 않습니다 (${labels}). 실제 API 환산 비용은 표보다 큽니다.`);
}
if (statsFill) console.log(`\n주의: 통계로 채운 ${num(statsFill.tokens)} 토큰은 비용에 들어 있지 않습니다.`);
if (today > `${REPORT_YEAR}-12-31`) console.log(`\n참고: ${REPORT_YEAR}년은 이미 끝났습니다. ${today.slice(0, 4)}년 사용량은 이 리포트에 들어 있지 않습니다.`);
if (zone !== systemTimeZone) {
  console.log(`\n참고: 날짜는 누적 기록을 처음 만든 시간대(${zone})로 나눴습니다. 이 컴퓨터의 지금 시간대는 ${systemTimeZone}입니다.`);
}
if (migrated) console.log(`\n참고: 예전 형식의 누적 기록(${migrated})을 새 파일(${historyFile})로 옮겼습니다. 예전 파일은 고치지 않고 그대로 둡니다.`);
for (const w of warnings) console.log(`\n주의: ${w}`);
console.log(`\n리포트: ${outFile}`);
if (hasClassic) console.log(`2D 리포트: ${classicFile}`);

if (opts.open) {
  const [cmd, argv] =
    process.platform === 'darwin' ? ['open', [outFile]]
    : process.platform === 'win32' ? ['explorer.exe', [outFile]]
    : ['xdg-open', [outFile]];
  const r = spawnSync(cmd, argv, { stdio: 'ignore' });
  if (r.error) console.log('브라우저를 자동으로 열지 못했습니다. 위 파일을 직접 열어 주세요.');
}
process.exitCode = exitCode;
