// Multica 데이터베이스 백업에서 작업별 토큰 사용량을 읽고, 이미 센 세션을 빼고 날짜별로 묶는다.
import { join, sep } from 'node:path';
import { SourceError, addDays, localDay, parsePgTimestamp, row, tokens, total } from './core.mjs';
import { ledgerDays, ledgerRows } from './ledger.mjs';
import { isFile, ls } from './paths.mjs';
import { run } from './proc.mjs';

// 읽을 표와 열. 이 밖의 열(프롬프트, 결과 등)은 줄에서 꺼내지 않고 버린다.
export const TABLES = {
  agent_runtime: ['id', 'daemon_id', 'legacy_daemon_id', 'device_info'],
  agent_task_queue: ['id', 'runtime_id', 'session_id', 'retired_session_id', 'work_dir'],
  task_usage: [
    'id', 'task_id', 'provider', 'model', 'input_tokens', 'output_tokens', 'cache_read_tokens', 'cache_write_tokens',
    'created_at',
  ],
};

const UNESCAPE = { n: '\n', t: '\t', r: '\r', b: '\b', f: '\f', v: '\v' };
const field = (text) =>
  text === '\\N' ? null : text.includes('\\') ? text.replace(/\\(.)/g, (_, ch) => UNESCAPE[ch] ?? ch) : text;

// pg_restore가 내보내는 COPY 블록을 줄 단위로 읽는다. line(text)을 줄마다 부르면 onRow(표, 행)을 부른다.
export function copyReader(tables, onRow) {
  let name = null;
  let picks = null;
  let width = 0;
  return (text) => {
    if (!name) {
      const m = /^COPY (?:[\w"]+\.)?"?(\w+)"? \((.*)\) FROM stdin;$/.exec(text);
      if (!m || !tables[m[1]]) return;
      const cols = m[2].split(',').map((c) => c.trim().replace(/^"|"$/g, ''));
      const wanted = tables[m[1]].filter((c) => cols.includes(c)); // 옛 버전에 없는 열은 null로 둔다
      name = m[1];
      width = cols.length;
      picks = wanted.map((c) => [c, cols.indexOf(c)]);
      return;
    }
    if (text === '\\.') {
      name = null;
      return;
    }
    const parts = text.split('\t');
    if (parts.length !== width) return;
    const out = {};
    for (const c of tables[name]) out[c] = null;
    for (const [c, i] of picks) out[c] = field(parts[i]);
    onRow(name, out);
  };
}

// pg_restore를 찾는다. PATH에 없으면 Homebrew, Postgres.app, 리눅스 배포판의 흔한 위치를 본다.
export function findPgRestore({ env = {}, platform }) {
  const exe = platform === 'win32' ? 'pg_restore.exe' : 'pg_restore';
  const dirs = String(env.PATH ?? env.Path ?? '')
    .split(platform === 'win32' ? ';' : ':')
    .filter(Boolean);
  if (platform === 'win32') {
    const base = join(env.ProgramFiles || 'C:\\Program Files', 'PostgreSQL');
    for (const v of ls(base)) dirs.push(join(base, v.name, 'bin'));
  } else {
    dirs.push('/opt/homebrew/opt/libpq/bin', '/usr/local/opt/libpq/bin', '/opt/homebrew/bin', '/usr/local/bin');
    dirs.push('/Applications/Postgres.app/Contents/Versions/latest/bin');
    for (const base of ['/usr/lib/postgresql', '/opt/homebrew/opt', '/usr/local/opt']) {
      for (const v of ls(base)) {
        if (base === '/usr/lib/postgresql' || v.name.startsWith('postgresql')) dirs.push(join(base, v.name, 'bin'));
      }
    }
  }
  return dirs.map((d) => join(d, exe)).find(isFile) ?? null;
}

// 덤프에서 세 표를 한 번에 흘려 읽는다. 데이터베이스에 접속하지 않는다.
export async function readDump(pgRestore, dump, { timeout = 120_000 } = {}) {
  const data = { agent_runtime: [], agent_task_queue: [], task_usage: [] };
  const read = copyReader(TABLES, (table, r) => data[table].push(r));
  const args = ['-a', ...Object.keys(TABLES).flatMap((t) => ['-t', t]), '-f', '-', dump];
  let carry = '';
  const r = await run(pgRestore, args, {
    timeout,
    stderrTail: 400,
    onStdout: (chunk) => {
      const lines = (carry + chunk).split('\n');
      carry = lines.pop();
      for (const line of lines) read(line);
    },
  });
  if (carry) read(carry);
  if (r.error) throw new SourceError('pg-restore-failed', r.error.message);
  if (r.timedOut) throw new SourceError('pg-restore-failed', `pg_restore 시간 초과 (${Math.round(timeout / 1000)}초)`);
  if (r.code !== 0) throw new SourceError('pg-restore-failed', r.stderr.trim() || `pg_restore 종료 코드 ${r.code}`);
  return data;
}

// 이 컴퓨터에서 돌아간 작업인가. 런타임 기록이 있으면 데몬 id나 컴퓨터 이름으로,
// 없으면 작업 폴더가 이 홈 폴더 아래인지로 판단한다.
export function ranHere(task, runtime, machine) {
  if (runtime) {
    if (machine.daemonIds.has(runtime.daemon_id) || machine.daemonIds.has(runtime.legacy_daemon_id)) return true;
    const device = String(runtime.device_info ?? '').split('·')[0].trim().toLowerCase();
    if (!device) return false;
    return device === machine.host || device.split('.')[0] === machine.host.split('.')[0];
  }
  const dir = String(task.work_dir ?? '');
  return dir.startsWith(machine.home.endsWith(sep) ? machine.home : machine.home + sep);
}

const lower = (id) => (id ? String(id).toLowerCase() : null);
const KINDS = ['claude', 'codex'];
const DAY_MS = 24 * 60 * 60 * 1000;

// 사용량 행을 세션별로 모은다. 이 컴퓨터에서 돌아간 Claude·Codex 작업만, 세션 id가 있는 것만 남긴다.
// (세션 id가 없는 작업은 파일에서 센 것과 겹치는지 알 수 없으므로 더하지 않는다.)
// 결과: sessions = Map<'종류|세션 id', { kind, ids, items: [{ day, usage }], perDay, tokens, first, last }>
export function dbSessions({ agent_runtime, agent_task_queue, task_usage }, machine, zone) {
  const runtimes = new Map(agent_runtime.map((r) => [r.id, r]));
  const tasks = new Map(agent_task_queue.map((t) => [t.id, t]));
  const stats = { rows: 0, otherMachine: 0, otherProvider: 0, noSession: 0, unreadable: 0 };
  const sessions = new Map();
  const seenRows = new Set();
  for (const u of task_usage) {
    if (u.id && seenRows.has(u.id)) continue;
    if (u.id) seenRows.add(u.id);
    stats.rows++;
    const task = tasks.get(u.task_id);
    if (!task || !ranHere(task, runtimes.get(task.runtime_id), machine)) {
      stats.otherMachine++;
      continue;
    }
    const kind = KINDS.includes(u.provider) ? u.provider : null;
    if (!kind) {
      stats.otherProvider++;
      continue;
    }
    const ids = [lower(task.session_id), lower(task.retired_session_id)].filter(Boolean);
    if (!ids.length) {
      stats.noSession++;
      continue;
    }
    const at = parsePgTimestamp(u.created_at);
    const day = localDay(at, zone);
    if (!day) {
      stats.unreadable++;
      continue;
    }
    // 데이터베이스의 input_tokens에는 캐시된 입력이 들어 있지 않아서 네 값을 그대로 더해도 겹치지 않는다. 비용은 기록이 없다.
    const usage = row(u.model, { i: u.input_tokens, o: u.output_tokens, r: u.cache_read_tokens, w: u.cache_write_tokens });
    const key = `${kind}|${ids[0]}`;
    const session = sessions.get(key) ?? { kind, ids: new Set(), items: [], perDay: new Map(), tokens: 0, first: at, last: at };
    sessions.set(key, session);
    for (const id of ids) session.ids.add(id);
    session.items.push({ day, usage });
    session.perDay.set(day, (session.perDay.get(day) ?? 0) + tokens(usage));
    session.tokens += tokens(usage);
    session.first = Math.min(session.first, at);
    session.last = Math.max(session.last, at);
  }
  return { sessions, stats };
}

// 세션 모음을 장부 형식으로 바꾼다: { 'multica-claude': { kind, costless, sessions }, 'multica-codex': … }
export function toLedgers(sessions) {
  const out = Object.fromEntries(KINDS.map((kind) => [`multica-${kind}`, { kind, costless: true, sessions: new Map() }]));
  for (const s of sessions.values()) {
    const ids = [...s.ids];
    out[`multica-${s.kind}`].sessions.set(ids[0], { ids, rows: ledgerRows(s.items) });
  }
  return out;
}

// ── 버전 1 누적 기록과의 대조 ────────────────────────────────────────────────
// 버전 1 기록이 지금 디스크에 남은 것보다 더 많이 품고 있는 Claude 토큰 (날짜별). 그만큼은 이미 지워진 대화 기록에서
// 예전에 센 것이다. 버전 1에는 "이미 센 세션" 목록이 없어서, 옮긴 뒤 처음 기본 집계가 성공했을 때 한 번 재어 둔다.
// (Multica의 Codex 작업은 작업마다 따로 둔 홈에서 돌아서 버전 1의 기본 집계에 들어간 적이 없다. 그래서 Claude만 본다.)
export function legacyExcess(saved, current) {
  const out = {};
  const count = (models) => (Array.isArray(models) ? total(models) : 0);
  for (const [day, agents] of Object.entries(saved ?? {})) {
    const extra = count(agents?.claude) - count(current?.[day]?.claude);
    if (extra > 0) out[day] = extra;
  }
  return out;
}

// 버전 1이 실행되던 때 대화 기록이 디스크에 있었을 수 있는 세션인가.
// 대화 기록은 마지막 사용 뒤 retentionDays가 지나면 지워지므로, 버전 1의 첫 실행보다 그만큼 더 전에 끝난 세션은
// 버전 1이 셀 수 없었다. 버전 1의 마지막 실행 뒤에 시작한 세션도 마찬가지다. (시간대 차이를 감안해 하루 여유를 둔다.)
function couldBeInLegacy(session, legacy, retentionDays) {
  const firstRun = legacy.firstRun ? Date.parse(`${legacy.firstRun}T00:00:00Z`) : null;
  if (Number.isFinite(firstRun) && session.last + (retentionDays + 1) * DAY_MS < firstRun) return false;
  if (Number.isFinite(legacy.lastRun) && session.first > legacy.lastRun + DAY_MS) return false;
  return true;
}

// 버전 1 기록에 이미 들어 있는 것으로 볼 세션을 고른다. 후보는 Claude 세션 가운데 대화 기록이 지금 디스크에 없고,
// 버전 1이 실행되던 때 있었을 수 있고, 날짜별 토큰이 그날 기록이 더 품고 있는 양(excess) 안에 들어가는 것이다.
// 합계가 맞으려면 고른 세션의 토큰 합이 그 양에 가까워야 하고 넘으면 안 된다. 그래서 네 가지 순서로 채워 보고
// 가장 많이 채운 쪽을 쓴다. 첫 순서(늦은 세션부터)는 대화 기록이 오래된 순으로 지워진다는 점에 맞춘 것이다.
// 어림 규칙이다: 같은 날 지워진 다른(Multica가 아닌) 세션의 몫에 들어맞는 세션도 골라질 수 있다.
export function heldByLegacy(sessions, legacy, retentionDays = 30) {
  const excess = new Map(Object.entries(legacy?.excess ?? {}));
  const orders = [(a, b) => b.last - a.last, (a, b) => b.tokens - a.tokens, (a, b) => a.last - b.last, (a, b) => a.tokens - b.tokens];
  const candidates = sessions.filter(
    (s) => s.kind === 'claude' && s.tokens > 0 && couldBeInLegacy(s, legacy, retentionDays) && [...s.perDay.keys()].every((day) => excess.has(day)),
  );
  let best = { held: new Set(), sum: 0 };
  for (const order of orders) {
    const room = new Map(excess);
    const held = new Set();
    let sum = 0;
    for (const s of [...candidates].sort(order)) {
      // 집계 방식 차이로 생기는 작은 오차(1%)까지는 들어가는 것으로 본다.
      if (![...s.perDay].every(([day, n]) => n <= room.get(day) * 1.01)) continue;
      for (const [day, n] of s.perDay) room.set(day, Math.max(0, room.get(day) - n));
      held.add(s);
      sum += s.tokens;
    }
    if (sum > best.sum) best = { held, sum };
  }
  return best.held;
}

// 버킷 규칙을 한 번에 적용한다 (소스와 시험이 함께 쓴다).
//   covered.claude / covered.codex: 대화 기록이나 rollout 파일에서 이미 센 세션 id. 그 세션은 더하지 않는다.
//   legacy (선택): 버전 1 기록에서 넘어온 뒤 처음 읽을 때만 준다. 그 기록에 이미 든 것으로 보이는 세션을 held로 돌려준다.
//     held의 id는 다음 실행부터 "이미 센 세션"으로 다룬다. onDisk의 세션(파일이 지금 디스크에 있는 것)은 후보에서 뺀다.
// 결과의 ledgers는 누적 기록에 둘 세션별 기록(전체), days는 그중 이번에 합계에 들어가는 것을 날짜별로 묶은 것이다.
export function bucketUsage(tables, machine, covered, { zone, legacy = null, onDisk = null, retentionDays = 30 } = {}) {
  const { sessions, stats } = dbSessions(tables, machine, zone);
  const inSet = (s, sets) => [...s.ids].some((id) => sets?.[s.kind]?.has(id));
  const open = [...sessions.values()].filter((s) => !inSet(s, covered));
  const inHistory = legacy?.excess ? heldByLegacy(open.filter((s) => !inSet(s, onDisk)), legacy, retentionDays) : new Set();
  const held = { claude: [], codex: [] };
  for (const s of inHistory) held[s.kind].push(...s.ids);
  for (const ids of Object.values(held)) ids.sort();
  const ledgers = toLedgers(sessions);
  const days = {};
  const count = { added: 0, covered: 0, inHistory: 0 };
  for (const [label, ledger] of Object.entries(ledgers)) {
    const skip = new Set([...covered[ledger.kind], ...held[ledger.kind]]);
    addDays(days, ledgerDays(label, ledger.sessions, skip).days);
  }
  for (const s of sessions.values()) count[inHistory.has(s) ? 'inHistory' : inSet(s, covered) ? 'covered' : 'added'] += s.items.length;
  return { days, stats: { ...stats, ...count }, held, ledgers };
}
