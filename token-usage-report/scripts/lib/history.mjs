// 누적 기록. 도구들이 오래된 로그를 지워도 지난 수치가 줄지 않게 실행할 때마다 쌓아 둔다.
//
// 파일: <데이터 폴더>/history-v2.json (버전 2). 예전 스크립트가 쓰던 history.json(버전 1)은 처음 한 번 읽어서
// 옮기기만 하고 고치지 않는다. 그래서 예전 스크립트가 다시 실행되어도 새 기록이 버전 1로 되돌아가지 않고,
// history.json은 옮기기 전 상태 그대로 남는다.
//
// 버전 2 형식:
//   { version: 2, firstRun: 'YYYY-MM-DD', timeZone: 'Asia/Seoul',
//     days:    { 'YYYY-MM-DD': { <에이전트>: [ { m, i, o, w, r, c, x? } ] } },   로그 파일에서 센 값. 날짜·에이전트별로 큰 쪽을 남긴다.
//     seen:    { claudeSessions: [세션 id], codexThreads: [스레드 id] },        대화 기록·rollout 파일에서 이미 센 세션.
//     ledgers: { <에이전트>: { kind, sessions: { <세션 id>: { ids?, rows } } } }, 장부에서 온 세션별 기록 (lib/ledger.mjs).
//     stats?:  { 'YYYY-MM-DD': [ { m, n, i, o, w, r } ] },                   Claude Code 통계 파일의 값 (lib/claude-stats.mjs). days와 섞지 않는다.
//     runs?:   [ { dir, day, from } ],                                      Claude Code 대화 기록을 읽은 실행: day 에 설정 폴더 dir(홈에서의 상대 경로)의 from 부터의 기록이 온전히 있었다
//                                                                           통계로 채울 날을 가릴 때 본다. 비어 있어도 적는다: 칸이 없으면 이 칸이 생기기 전의 기록이다.
//     legacy?: { firstRun, lastRun, excess } }                                   버전 1에서 넘어온 뒤 아직 Multica DB와 대조하지 않았다는 표시.
//
// timeZone: 날짜를 나눈 시간대. 날짜별로 큰 쪽을 남기는 규칙은 같은 시간대로 나눈 값끼리만 맞으므로,
//   처음 기록을 만든 시간대를 적어 두고 다른 시간대의 컴퓨터(또는 TZ가 다른 셸)에서 실행해도 그 시간대로 나눈다.
// seen: 그 파일이 나중에 지워져도 장부(Multica DB 등) 쪽에서 같은 세션을 다시 더하지 않도록 기억해 둔다.
// legacy: 버전 1에는 seen이 없다. 그래서 버전 1 기록이 지금 디스크에 남은 것보다 더 품고 있는 양(excess)을
//   옮길 때 한 번 재어 두고, Multica DB를 처음 읽을 때 그 양에 들어맞는 세션을 "이미 센 것"으로 가린다 (lib/multica.mjs).
import { existsSync, mkdirSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { isDate, isZone, total } from './core.mjs';
import { decodeLedgers, encodeLedgers } from './ledger.mjs';

export const HISTORY_VERSION = 2;
export const HISTORY_FILE = 'history-v2.json';
export const LEGACY_FILE = 'history.json';

export class HistoryError extends Error {}

const isObject = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const idList = (v) => (Array.isArray(v) ? v.filter((s) => typeof s === 'string' && s) : []);
const count = (v) => Number.isFinite(v) && v >= 0;

// days의 모양을 확인한다. 잘못된 행이 그대로 다시 저장되거나 합계 계산에서 멈추지 않게, 읽을 때 걸러 낸다.
function checkDays(days) {
  if (days === undefined) return {};
  if (!isObject(days)) throw new HistoryError('days 항목이 올바르지 않습니다');
  for (const [date, agents] of Object.entries(days)) {
    if (!isDate(date) || !isObject(agents)) throw new HistoryError(`days 항목이 올바르지 않습니다 (${date})`);
    for (const [agent, models] of Object.entries(agents)) {
      const ok =
        Array.isArray(models) &&
        models.every((x) => isObject(x) && typeof x.m === 'string' && ['i', 'o', 'w', 'r', 'c'].every((k) => Number.isFinite(x[k])) && (x.x === undefined || Number.isFinite(x.x)));
      if (!ok) throw new HistoryError(`days 항목이 올바르지 않습니다 (${date}, ${agent})`);
    }
  }
  return days;
}

const isRun = (x) => isObject(x) && typeof x.dir === 'string' && isDate(x.day) && isDate(x.from);

function checkStats(stats) {
  if (!isObject(stats)) throw new HistoryError('stats 항목이 올바르지 않습니다');
  for (const [date, list] of Object.entries(stats)) {
    const ok = isDate(date) && Array.isArray(list) && list.every((x) => isObject(x) && typeof x.m === 'string' && ['n', 'i', 'o', 'w', 'r'].every((k) => count(x[k])));
    if (!ok) throw new HistoryError(`stats 항목이 올바르지 않습니다 (${date})`);
  }
  return stats;
}

function checkFirstRun(value) {
  if (value == null) return null;
  if (!isDate(value)) throw new HistoryError('firstRun 항목이 날짜가 아닙니다');
  return value;
}

// 예전 스크립트의 history.json(버전 1)을 지금 형식으로 바꾼다. 날짜 데이터는 그대로 옮긴다.
// lastRun: 그 파일이 마지막으로 쓰인 시각(밀리초). 버전 1이 마지막으로 실행된 때다.
export function migrateV1(raw, { lastRun = null } = {}) {
  if (!isObject(raw)) throw new HistoryError('형식이 올바르지 않습니다');
  const version = raw.version ?? 1;
  if (version !== 1) throw new HistoryError(`${LEGACY_FILE}이 버전 1 형식이 아닙니다 (버전 ${JSON.stringify(raw.version)})`);
  const firstRun = checkFirstRun(raw.firstRun);
  return {
    version: HISTORY_VERSION,
    firstRun,
    timeZone: null, // 버전 1은 시간대를 적어 두지 않았다. 옮기는 컴퓨터의 시간대로 본다.
    days: checkDays(raw.days),
    seen: { claudeSessions: [], codexThreads: [] },
    ledgers: {},
    legacy: { firstRun, lastRun: Number.isFinite(lastRun) ? lastRun : null, excess: null },
  };
}

// history-v2.json의 내용을 확인해서 돌려준다.
export function parseHistory(raw) {
  if (!isObject(raw)) throw new HistoryError('형식이 올바르지 않습니다');
  if (!Number.isInteger(raw.version) || raw.version < 1) throw new HistoryError(`알 수 없는 버전입니다 (${JSON.stringify(raw.version)})`);
  if (raw.version > HISTORY_VERSION) throw new HistoryError(`이 스크립트보다 새 버전(${raw.version})으로 저장된 기록입니다`);
  if (raw.version !== HISTORY_VERSION) throw new HistoryError(`${HISTORY_FILE}이 버전 ${HISTORY_VERSION} 형식이 아닙니다 (버전 ${raw.version})`);
  if (raw.timeZone != null && !isZone(raw.timeZone)) throw new HistoryError('timeZone 항목이 올바르지 않습니다');
  const ledgers = decodeLedgers(raw.ledgers);
  if (!ledgers) throw new HistoryError('ledgers 항목이 올바르지 않습니다');
  let legacy = null;
  if (raw.legacy != null) {
    const l = raw.legacy;
    const excessOk = (e) => e == null || (isObject(e) && Object.entries(e).every(([d, n]) => isDate(d) && count(n)));
    if (!isObject(l) || !excessOk(l.excess)) throw new HistoryError('legacy 항목이 올바르지 않습니다');
    legacy = { firstRun: checkFirstRun(l.firstRun), lastRun: Number.isFinite(l.lastRun) ? l.lastRun : null, excess: l.excess ?? null };
  }
  return {
    version: HISTORY_VERSION,
    firstRun: checkFirstRun(raw.firstRun),
    timeZone: raw.timeZone ?? null,
    days: checkDays(raw.days),
    seen: { claudeSessions: idList(raw.seen?.claudeSessions), codexThreads: idList(raw.seen?.codexThreads) },
    ledgers,
    ...(raw.stats === undefined ? {} : { stats: checkStats(raw.stats) }),
    ...(Array.isArray(raw.runs) ? { runs: raw.runs.filter(isRun).sort((a, b) => a.day.localeCompare(b.day)) } : {}),
    legacy,
  };
}

function readJson(file) {
  try {
    return JSON.parse(readFileSync(file, 'utf8'));
  } catch (e) {
    throw new HistoryError(e.message);
  }
}

// 데이터 폴더의 누적 기록을 읽는다. 없으면 null.
// 읽을 수 없는 파일은 덮어쓰지 않도록 HistoryError를 던진다 (e.file에 그 파일 경로).
export function loadHistory(dataDir) {
  const file = join(dataDir, HISTORY_FILE);
  const legacyFile = join(dataDir, LEGACY_FILE);
  const current = existsSync(file);
  if (!current && !existsSync(legacyFile)) return null;
  const from = current ? file : legacyFile;
  try {
    // savedAt: 그 파일을 마지막으로 쓴 시각. 읽은 날(runs)을 적지 않던 버전의 기록이 언제까지의 것인지 알려 준다.
    if (current) return { ...parseHistory(readJson(file)), file, savedAt: statSync(file).mtimeMs, migratedFrom: null };
    const lastRun = statSync(legacyFile).mtimeMs;
    return { ...migrateV1(readJson(legacyFile), { lastRun }), file, savedAt: lastRun, migratedFrom: legacyFile };
  } catch (e) {
    throw e instanceof HistoryError ? Object.assign(e, { file: from }) : Object.assign(new HistoryError(e.message), { file: from });
  }
}

// 저장된 날짜·에이전트 값이 새로 센 값보다 크면 저장된 쪽을 쓴다. days를 직접 고친다.
export function mergeDays(days, saved) {
  for (const [date, agents] of Object.entries(saved ?? {})) {
    if (!isObject(agents)) continue;
    for (const [agent, models] of Object.entries(agents)) {
      if (!Array.isArray(models) || !models.length) continue;
      const current = days[date]?.[agent];
      if (!current || total(models) > total(current)) (days[date] ??= {})[agent] = models;
    }
  }
  return days;
}

export const mergeSeen = (saved, fresh) => [...new Set([...(saved ?? []), ...(fresh ?? [])])].sort();

// 임시 파일에 쓴 다음 이름을 바꿔서, 쓰다가 멈춰도 기존 기록이 깨지지 않게 한다.
export function saveHistory(file, { firstRun, timeZone, days, seen, ledgers = {}, legacy = null, stats = {}, runs = null }) {
  mkdirSync(dirname(file), { recursive: true });
  const tmp = `${file}.${process.pid}.tmp`;
  const data = { version: HISTORY_VERSION, firstRun, timeZone, days, seen, ledgers: encodeLedgers(ledgers),  ...(Object.keys(stats).length ? { stats } : {}), ...(runs ? { runs } : {}), ...(legacy ? { legacy } : {}) };
  try {
    writeFileSync(tmp, JSON.stringify(data));
    renameSync(tmp, file);
  } catch (e) {
    rmSync(tmp, { force: true }); // 쓰다 만 임시 파일은 남기지 않는다
    throw e;
  }
}
