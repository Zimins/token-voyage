// 각 도구가 사용 기록을 두는 폴더를 찾는다. 읽기만 하고, 없으면 빈 결과를 돌려준다.
// sys = { home, env, platform } 를 받아서 가짜 홈 폴더로도 시험할 수 있다.
import { accessSync, constants, lstatSync, readdirSync, readFileSync, realpathSync, statSync } from 'node:fs';
import { hostname } from 'node:os';
import { basename, join, resolve, sep } from 'node:path';

export const isDir = (p) => {
  try {
    return statSync(p).isDirectory();
  } catch {
    return false;
  }
};
export const isFile = (p) => {
  try {
    return statSync(p).isFile();
  } catch {
    return false;
  }
};
export const ls = (p) => {
  try {
    return readdirSync(p, { withFileTypes: true });
  } catch {
    return [];
  }
};
export const isLink = (p) => {
  try {
    return lstatSync(p).isSymbolicLink();
  } catch {
    return false;
  }
};
export const real = (p) => {
  try {
    return realpathSync(p);
  } catch {
    return null;
  }
};
// 심볼릭 링크로 걸린 폴더도 폴더로 본다.
const entryIsDir = (dir, e) => e.isDirectory() || (e.isSymbolicLink() && isDir(join(dir, e.name)));
export const within = (child, parent) => child === parent || child.startsWith(parent.endsWith(sep) ? parent : parent + sep);

function uniqueReal(paths) {
  const seen = new Set();
  const out = [];
  for (const p of paths) {
    const r = real(p);
    if (!r || seen.has(r) || !isDir(r)) continue;
    seen.add(r);
    out.push(p);
  }
  return out;
}

const expandHome = (p, home) => (p === '~' ? home : p.startsWith('~/') ? join(home, p.slice(2)) : p);
const envList = (value, home) =>
  String(value ?? '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean)
    .map((s) => expandHome(s, home));

// PATH에서 실행 파일을 찾는다 (Windows에서는 PATHEXT의 확장자를 붙여 본다). 없으면 null.
export function findOnPath(name, { env = {}, platform }) {
  const win = platform === 'win32';
  const value = (key) => env[key] ?? env[Object.keys(env).find((k) => k.toUpperCase() === key) ?? ''];
  const dirs = String(value('PATH') ?? '').split(win ? ';' : ':').filter(Boolean);
  const exts = win ? String(value('PATHEXT') || '.COM;.EXE;.BAT;.CMD').split(';').filter(Boolean) : [''];
  for (const dir of dirs) {
    for (const ext of exts) {
      const file = join(dir, name + ext);
      if (!isFile(file)) continue;
      if (win) return file;
      try {
        accessSync(file, constants.X_OK);
        return file;
      } catch {} // 실행 권한이 없는 파일은 건너뛴다
    }
  }
  return null;
}

// 앱이 데이터를 두는 기본 폴더 (macOS: Application Support, Windows: AppData, Linux: ~/.config).
export function appDataDirs({ home, env = {}, platform }) {
  if (platform === 'darwin') return [join(home, 'Library', 'Application Support')];
  if (platform === 'win32') {
    return [env.APPDATA || join(home, 'AppData', 'Roaming'), env.LOCALAPPDATA || join(home, 'AppData', 'Local')];
  }
  return [env.XDG_CONFIG_HOME || join(home, '.config')];
}

// ── Claude Code ──────────────────────────────────────────────────────────────
// ccusage는 CLAUDE_CONFIG_DIR가 있으면 기본 위치를 보지 않고, 쓸 수 있는 폴더가 하나도 없으면 전체가 실패한다.
// 이 리포트는 "이 컴퓨터에서 쓴 것 전부"를 세므로, 사용자가 정한 값과 기본 위치를 모두 넘긴다 (있는 것만).
// 같은 요청이 두 폴더에 있어도 ccusage가 id로 한 번만 세므로 겹쳐 세지 않는다.
// 다만 Cowork 세션의 설정 폴더는 넣지 않는다 (Cowork 세션 안에서 이 스크립트를 실행하면 변수가 그 폴더를 가리킨다).
// 그 폴더는 claude-cowork 소스가 세고, 실행할 때마다 다른 이름으로 세면 누적 기록에 두 번 남기 때문이다.
function claudeDirs(candidates, allowProjectsDir) {
  const out = [];
  for (const dir of candidates) {
    if (isDir(join(dir, 'projects'))) out.push({ dir, root: join(dir, 'projects') });
    else if (allowProjectsDir && basename(dir) === 'projects' && isDir(dir)) out.push({ dir: join(dir, '..'), root: dir }); // projects 폴더를 직접 적은 경우
  }
  return out;
}

export function claudeConfig(sys) {
  const { home, env = {} } = sys;
  const found = [
    ...claudeDirs(envList(env.CLAUDE_CONFIG_DIR, home), true),
    ...claudeDirs([join(env.XDG_CONFIG_HOME || join(home, '.config'), 'claude'), join(home, '.claude')], false),
  ];
  const cowork = coworkRoots(sys).map(real).filter(Boolean);
  const seen = new Set();
  const kept = found.filter(({ root }) => {
    const r = real(root);
    if (!r || seen.has(r) || cowork.some((c) => within(r, c))) return false;
    seen.add(r);
    return true;
  });
  const dirs = kept.map((k) => k.dir);
  return { dirs, projectRoots: kept.map((k) => k.root) };
}

// 폴더 목록을 쉼표로 이어 환경 변수 값으로 만든다. 쉼표가 든 경로는 목록에 넣을 수 없어서 따로 돌려준다.
// 넘길 폴더가 없으면 value는 null (변수를 지워서 ccusage가 기본 위치를 보게 한다).
export function envListValue(dirs) {
  const listed = dirs.filter((d) => !d.includes(','));
  return { value: listed.length ? listed.join(',') : null, unlisted: dirs.filter((d) => d.includes(',')) };
}

// 디스크에 남아 있는 대화 기록 가운데 가장 오래전에 고친 것의 시각(ms). 하나도 없으면 null.
export function oldestClaudeSession(projectRoots) {
  let oldest = null;
  for (const root of projectRoots) {
    for (const project of ls(root)) {
      if (!entryIsDir(root, project)) continue;
      for (const f of ls(join(root, project.name))) {
        if (!f.name.endsWith('.jsonl')) continue;
        try {
          const at = statSync(join(root, project.name, f.name)).mtimeMs;
          if (oldest === null || at < oldest) oldest = at;
        } catch {} // 그사이에 지워진 파일은 건너뛴다
      }
    }
  }
  return oldest;
}

// <projects>/<프로젝트>/<세션 id>.jsonl 의 세션 id 모음.
export function claudeSessionIds(projectRoots) {
  const ids = new Set();
  for (const root of projectRoots) {
    for (const project of ls(root)) {
      if (!entryIsDir(root, project)) continue;
      for (const f of ls(join(root, project.name))) {
        if (f.name.endsWith('.jsonl')) ids.add(f.name.slice(0, -6));
      }
    }
  }
  return ids;
}

// ── Codex ────────────────────────────────────────────────────────────────────
const hasCodexSessions = (dir) => isDir(join(dir, 'sessions')) || isDir(join(dir, 'archived_sessions'));

// Codex 홈 = 사용자가 정한 CODEX_HOME + 기본 홈(~/.codex) + 세션이 들어 있는 ~/.codex-* 폴더.
// CODEX_HOME은 기본 위치를 대신하는 변수라서, 값이 있어도 기본 홈을 함께 넘겨야 빠지지 않는다
// (예: 셸 래퍼가 Codex를 다른 홈으로 실행하고, 그 안에서 이 스크립트가 불린 경우).
// 다만 Multica 작업 폴더 안의 홈은 넣지 않는다 (Multica가 실행한 Codex 안에서 이 스크립트를 실행하면 변수가 그 홈을
// 가리킨다). 그 홈은 multica-codex 소스가 세고, 실행할 때마다 다른 이름으로 세면 누적 기록에 두 번 남기 때문이다.
export function codexHomes(sys) {
  const { home, env = {} } = sys;
  const workspaces = multicaWorkspaces(sys).roots;
  const own = envList(env.CODEX_HOME, home).filter((h) => {
    const r = real(h);
    return r && !workspaces.some((w) => within(r, w));
  });
  const extra = ls(home)
    .filter((e) => e.name.startsWith('.codex-') && entryIsDir(home, e))
    .map((e) => join(home, e.name))
    .filter(hasCodexSessions)
    .sort();
  const homes = uniqueReal([...own, join(home, '.codex'), ...extra]);
  const dirs = [];
  for (const h of homes) {
    const found = ['sessions', 'archived_sessions'].map((n) => join(h, n)).filter(isDir);
    dirs.push(...(found.length ? found : [h])); // 세션 폴더가 없으면 ccusage처럼 폴더 자체를 읽는다
  }
  return { homes, dirs: uniqueReal(dirs) };
}

const ROLLOUT = /^rollout-.*-([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})\.jsonl(?:\.zst)?$/;

// 폴더 아래 rollout 파일 이름에서 Codex 스레드 id를 모은다. 링크로 걸린 폴더도 따라가되 한 번씩만 본다.
export function codexThreadIds(dirs) {
  const ids = new Set();
  const visited = new Set();
  const walk = (dir, depth) => {
    const r = real(dir);
    if (!r || visited.has(r) || depth > 12) return;
    visited.add(r);
    for (const e of ls(r)) {
      if (e.isFile() || e.isSymbolicLink()) {
        const m = ROLLOUT.exec(e.name);
        if (m) {
          ids.add(m[1]);
          continue;
        }
      }
      if (entryIsDir(r, e)) walk(join(r, e.name), depth + 1);
    }
  };
  for (const d of dirs) walk(d, 0);
  return ids;
}

// ── pi 형식 저장소 (ccusage 설정의 pi.stores로 넘긴다) ───────────────────────
const PI_STORES = [
  { name: 'omo', path: ['.omo', 'agent', 'sessions'] },
  { name: 'multica-pi', path: ['.multica', 'pi-sessions'] },
];
const STORE_NAME = /^[a-z][a-z0-9_-]{0,31}$/;

// ccusage가 이미 쓰는 에이전트 이름. 저장소 이름이 이와 같으면 ccusage가 설정 전체를 거부한다.
const BUILTIN_AGENTS = new Set([
  'all', 'amp', 'antigravity', 'claude', 'cline', 'codebuff', 'codex', 'copilot', 'droid', 'dsh', 'gemini', 'goose', 'grok',
  'hermes', 'kilo', 'kimi', 'openclaw', 'opencode', 'pi', 'qwen', 'zcode',
]);
const realOrResolved = (p) => real(p) ?? resolve(p);
const overlaps = (a, b) => within(a, b) || within(b, a);

// pi 형식 기록을 ccusage에 넘기는 방법: { stores, agentDirs }.
//   stores     설정 파일의 pi.stores에 적을 이름 붙인 저장소
//   agentDirs  자식 프로세스의 PI_AGENT_DIR에 적을 폴더. null이면 변수를 지워 ccusage가 기본 위치(~/.pi/agent/sessions)를 읽게 한다.
// ccusage 20.1.4를 실행해 확인한 규칙:
//   - PI_AGENT_DIR가 있으면 기본 위치 대신 거기 적힌 폴더들(쉼표 목록)을 "pi"로 센다. 없는 폴더는 그냥 넘어간다.
//   - pi.stores의 경로가 기본 pi 폴더나 다른 저장소와 겹치면(같거나, 안에 있거나, 감싸면), 또는 이름이 이미 있는 에이전트
//     이름이면 설정 전체를 거부하고 아무것도 세지 않는다.
// 그래서 (1) 이 스크립트가 이름을 붙여 세는 저장소(omo 등)와 겹치는 PI_AGENT_DIR 항목은 자식에게 넘기지 않는다.
// omo 안에서 이 스크립트를 실행하면 변수가 omo 폴더를 가리키는데, 그대로 두면 같은 기록이 그 실행에서만 "pi"로 세어져
// 누적 기록에 "omo"와 "pi" 두 이름으로 남는다. (2) 남은 항목이 있으면 기본 위치도 함께 넘긴다 (CODEX_HOME과 같은 이유).
// (3) 사용자가 적어 둔 저장소 가운데 겹치는 것은 뺀다. 기본 pi 폴더 안에 있는 것은 기본 집계가 이미 읽는다.
export function piLayout(sys) {
  const { home, env = {} } = sys;
  const fallback = join(home, '.pi', 'agent', 'sessions');
  const known = PI_STORES.map((s) => ({ name: s.name, path: join(home, ...s.path) }));
  const knownReal = known.map((s) => (isDir(s.path) ? real(s.path) : null)).filter(Boolean);
  const user = envList(env.PI_AGENT_DIR, home).filter((d) => !knownReal.some((k) => overlaps(realOrResolved(d), k)));
  let agentDirs = null;
  if (user.length) {
    const covered = user.some((d) => overlaps(realOrResolved(d), realOrResolved(fallback)));
    agentDirs = covered || !isDir(fallback) ? user : [...user, fallback];
  }

  const stores = [];
  // 사용자가 자기 ccusage.json에 적어 둔 저장소는 그대로 살린다. --config를 넘기면 ccusage가 그 파일을 읽지 않기 때문이다.
  for (const dir of claudeConfig(sys).dirs) {
    let own;
    try {
      own = JSON.parse(readFileSync(join(dir, 'ccusage.json'), 'utf8'))?.pi?.stores;
    } catch {
      continue; // 파일이 없거나 읽을 수 없으면 다음 위치를 본다
    }
    for (const s of Array.isArray(own) ? own : []) {
      if (typeof s?.name === 'string' && STORE_NAME.test(s.name) && typeof s.path === 'string' && s.path.trim()) {
        stores.push({ name: s.name, path: expandHome(s.path.trim(), home) });
      }
    }
    break;
  }
  stores.push(...known);
  const taken = (agentDirs ?? [fallback]).map(realOrResolved);
  const names = new Set();
  const kept = stores.filter((s) => {
    const r = real(s.path);
    if (!r || !isDir(r) || names.has(s.name) || BUILTIN_AGENTS.has(s.name) || taken.some((t) => overlaps(r, t))) return false;
    names.add(s.name);
    taken.push(r);
    return true;
  });
  return { stores: kept, agentDirs };
}
export const piStores = (sys) => piLayout(sys).stores;

// ── Claude 데스크톱 앱: Cowork / 로컬 에이전트 모드 ──────────────────────────
// <앱 데이터>/Claude/local-agent-mode-sessions/<계정>/<조직>/[agent/]local_*/.claude/projects/<프로젝트>
const coworkRoots = (sys) => appDataDirs(sys).map((d) => join(d, 'Claude', 'local-agent-mode-sessions')).filter(isDir);

export function coworkProjects(sys) {
  const root = coworkRoots(sys)[0];
  if (!root) return { root: null, configDirs: [], projects: [] };
  const configDirs = [];
  const walk = (dir, depth) => {
    for (const e of ls(dir)) {
      if (!entryIsDir(dir, e) || e.name === '.claude') continue;
      const child = join(dir, e.name);
      if (isDir(join(child, '.claude', 'projects'))) configDirs.push(join(child, '.claude'));
      else if (depth < 4) walk(child, depth + 1);
    }
  };
  walk(root, 1);
  configDirs.sort();
  const projects = [];
  for (const dir of uniqueReal(configDirs)) {
    const projectsDir = join(dir, 'projects');
    for (const e of ls(projectsDir)) {
      if (entryIsDir(projectsDir, e)) projects.push({ dir: join(projectsDir, e.name), name: e.name });
    }
  }
  return { root, configDirs, projects };
}

// ── Multica ──────────────────────────────────────────────────────────────────
export const multicaHome = (sys) => join(sys.home, '.multica');

// 작업 폴더: ~/multica_workspaces*/<워크스페이스>/<작업>/codex-home. 다른 디스크로 건 링크일 수 있다.
// offline: 링크는 있는데 가리키는 곳이 없는 것 (외장 디스크가 연결되지 않은 경우).
export function multicaWorkspaces(sys) {
  const roots = [];
  const offline = [];
  for (const e of ls(sys.home).sort((a, b) => a.name.localeCompare(b.name))) {
    if (!e.name.startsWith('multica_workspaces')) continue;
    const p = join(sys.home, e.name);
    if (entryIsDir(sys.home, e)) roots.push(p);
    else if (isLink(p) && real(p) === null) offline.push(e.name);
  }
  return { roots: uniqueReal(roots).map(real), offline };
}
export const multicaWorkspaceRoots = (sys) => multicaWorkspaces(sys).roots;

// Multica가 실행한 Codex 작업의 rollout 폴더. 같은 폴더가 여러 경로로 보이므로 실제 경로로 하나씩만 남기고,
// 다른 후보 안에 들어 있거나 기본 집계가 이미 읽는 폴더(mainDirs)는 뺀다.
export function multicaCodexDirs(sys, main = codexHomes(sys)) {
  const candidates = [];
  for (const h of main.homes) candidates.push(join(h, 'multica-sessions'));
  for (const root of multicaWorkspaceRoots(sys)) {
    for (const ws of ls(root)) {
      if (!entryIsDir(root, ws)) continue;
      const wsDir = join(root, ws.name);
      for (const task of ls(wsDir)) {
        if (!entryIsDir(wsDir, task)) continue;
        const codexHome = join(wsDir, task.name, 'codex-home');
        for (const sub of ['sessions', 'archived_sessions', 'multica-sessions']) candidates.push(join(codexHome, sub));
      }
    }
  }
  const reals = [...new Set(candidates.map((p) => (isDir(p) ? real(p) : null)).filter(Boolean))].sort(
    (a, b) => a.length - b.length || a.localeCompare(b),
  );
  const mainReal = main.dirs.map(real).filter(Boolean);
  const kept = [];
  for (const p of reals) {
    if (mainReal.some((m) => within(p, m)) || kept.some((k) => within(p, k))) continue;
    kept.push(p);
  }
  return kept;
}

// 가장 최근 야간 백업 덤프 (multica-*.dump). 같은 폴더의 다른 파일(서버 환경 파일 등)은 열지 않는다.
export function multicaDump(sys) {
  const dir = join(multicaHome(sys), 'backups');
  let best = null;
  for (const e of ls(dir)) {
    if (!/^multica-.*\.dump$/.test(e.name)) continue;
    const file = join(dir, e.name);
    try {
      const st = statSync(file);
      if (st.isFile() && (!best || st.mtimeMs > best.mtimeMs)) best = { file, mtimeMs: st.mtimeMs };
    } catch {} // 읽을 수 없는 파일은 건너뛴다
  }
  return best?.file ?? null;
}

// 이 컴퓨터에서 돌아간 작업만 고르기 위한 식별자 (데몬 id와 컴퓨터 이름).
export function multicaMachine(sys) {
  const base = multicaHome(sys);
  const files = [join(base, 'daemon.id'), ...ls(join(base, 'profiles')).map((e) => join(base, 'profiles', e.name, 'daemon.id'))];
  const daemonIds = new Set();
  for (const f of files) {
    try {
      const id = readFileSync(f, 'utf8').trim();
      if (id) daemonIds.add(id);
    } catch {} // 없는 프로필은 건너뛴다
  }
  return { daemonIds, host: (sys.hostname ?? hostname()).toLowerCase(), home: sys.home };
}

// ── Aside 브라우저 에이전트 ──────────────────────────────────────────────────
export function asideAccounts(sys) {
  const base = join(sys.home, '.aside', 'u');
  const accounts = [];
  for (const e of ls(base).sort((a, b) => a.name.localeCompare(b.name))) {
    if (!entryIsDir(base, e)) continue;
    const dir = join(base, e.name);
    const db = isFile(join(dir, 'bayside.sqlite')) ? join(dir, 'bayside.sqlite') : null;
    const sessions = join(dir, 'sessions');
    const legacy = ls(sessions)
      .filter((s) => entryIsDir(sessions, s))
      .map((s) => join(sessions, s.name, 'messages.jsonl'))
      .filter(isFile)
      .sort();
    if (db || legacy.length) accounts.push({ dir, db, legacy });
  }
  return accounts;
}

// ── Paperclip 실행 로그 ──────────────────────────────────────────────────────
// ~/.paperclip/instances/<인스턴스>/data/run-logs/<회사>/<에이전트>/<실행>.ndjson
export function paperclipLogs(sys) {
  const base = join(sys.home, '.paperclip', 'instances');
  const files = [];
  const walk = (dir, depth) => {
    for (const e of ls(dir)) {
      const p = join(dir, e.name);
      if (e.isFile() && e.name.endsWith('.ndjson')) files.push(p);
      else if (e.isDirectory() && depth < 4) walk(p, depth + 1);
    }
  };
  for (const inst of ls(base)) {
    if (entryIsDir(base, inst)) walk(join(base, inst.name, 'data', 'run-logs'), 0);
  }
  return files.sort();
}

// ── 합계에 넣지 않는 도구 ────────────────────────────────────────────────────
export function cursorDbs(sys) {
  const out = [];
  for (const base of appDataDirs(sys)) {
    const dir = join(base, 'Cursor', 'User', 'globalStorage');
    for (const name of ['state.vscdb', 'state.vscdb.backup']) if (isFile(join(dir, name))) out.push(join(dir, name));
  }
  return out;
}
export const cursorInstalled = (sys) =>
  appDataDirs(sys).some((d) => isDir(join(d, 'Cursor'))) || isDir(join(sys.home, '.cursor'));

// 설치는 되어 있지만 이 컴퓨터에 토큰 수를 남기지 않는 도구. 폴더가 있는지만 보고 안은 열지 않는다.
const UNMEASURED = [
  { id: 'grok-bot', app: ['Grok Bot'], home: ['.grokbot'] },
  { id: 'antigravity', app: ['Antigravity'], home: ['.gemini/antigravity', '.antigravity'] },
  { id: 'windsurf', app: ['Windsurf'], home: ['.codeium/windsurf'] },
  { id: 'copilot-chat', app: ['Code/User/globalStorage/github.copilot-chat'], home: [] },
  { id: 'devin', app: ['Devin'], home: [] },
  { id: 'kiro', app: ['Kiro'], home: [] },
];
export function unmeasuredTools(sys) {
  const bases = appDataDirs(sys);
  return UNMEASURED.filter(
    (t) =>
      t.app.some((name) => bases.some((b) => isDir(join(b, ...name.split('/'))))) ||
      t.home.some((name) => isDir(join(sys.home, ...name.split('/')))),
  ).map((t) => t.id);
}
