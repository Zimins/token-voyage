// 다른 앱의 SQLite 파일을 안전하게 읽는다.
// 원본 옆에 -shm, -wal 파일이 생기지 않도록 두 가지 방법만 쓴다:
//   immutable: 원본을 file:…?immutable=1 로 연다 (WAL에만 있는 최근 내용은 안 보인다)
//   copy:      원본과 -wal을 임시 폴더로 복사한 다음 복사본을 연다
// 실행 수단은 node:sqlite(있으면) → sqlite3 명령 순서다. 둘 다 없으면 code가 'no-sqlite'인 오류를 던진다.
import { spawnSync } from 'node:child_process';
import { chmodSync, constants, copyFileSync, existsSync, mkdtempSync, rmSync } from 'node:fs';
import { basename, join } from 'node:path';
import { pathToFileURL } from 'node:url';

export class SqliteError extends Error {
  constructor(code, message) {
    super(message);
    this.code = code;
  }
}

let nodeSqlite; // undefined: 아직 확인 안 함, null: 없음
async function loadNodeSqlite() {
  if (nodeSqlite !== undefined) return nodeSqlite;
  const emit = process.emitWarning;
  // node:sqlite는 불러올 때 실험 기능 경고를 낸다. 요약 출력이 어지러워지지 않게 그 경고만 가린다.
  process.emitWarning = (warning, ...rest) => {
    const type = typeof rest[0] === 'string' ? rest[0] : rest[0]?.type;
    if (type === 'ExperimentalWarning' || warning?.name === 'ExperimentalWarning') return;
    return emit.call(process, warning, ...rest);
  };
  try {
    nodeSqlite = await import('node:sqlite');
  } catch {
    nodeSqlite = null; // 이 Node 버전에는 없음
  } finally {
    process.emitWarning = emit;
  }
  return nodeSqlite;
}

function cliQuery(location, sql, readOnly) {
  const args = ['-init', process.platform === 'win32' ? 'NUL' : '/dev/null', '-batch'];
  if (readOnly) args.push('-readonly');
  const r = spawnSync('sqlite3', [...args, '-json', location, sql], {
    encoding: 'utf8',
    maxBuffer: 512 * 1024 * 1024,
    windowsHide: true,
  });
  if (r.error?.code === 'ENOENT') throw new SqliteError('no-sqlite', 'sqlite3 명령이 없습니다');
  if (r.status !== 0) throw new SqliteError('sqlite-failed', (r.stderr || r.error?.message || '실패').trim().slice(-300));
  const text = r.stdout.trim();
  return text ? JSON.parse(text) : [];
}

// disabled: 시험용으로 없는 셈 칠 수단 이름('node:sqlite', 'sqlite3').
// location은 immutable URI이거나 복사본 경로뿐이다. 원본을 그냥 여는 길은 없다.
async function run(location, sql, { readOnly, disabled = new Set() }) {
  let first = null;
  const mod = disabled.has('node:sqlite') ? null : await loadNodeSqlite();
  if (mod?.DatabaseSync) {
    let db;
    try {
      db = new mod.DatabaseSync(location, { readOnly });
      return db.prepare(sql).all();
    } catch (e) {
      first = new SqliteError('sqlite-failed', e.message); // 오래된 Node는 URI를 못 열 수 있어 sqlite3 명령으로 한 번 더 해 본다
    } finally {
      try {
        db?.close();
      } catch {} // 이미 닫힌 경우
    }
  }
  if (disabled.has('sqlite3')) throw first ?? new SqliteError('no-sqlite', 'SQLite를 읽을 수단이 없습니다');
  try {
    return cliQuery(location, sql, readOnly);
  } catch (e) {
    throw first && e.code === 'no-sqlite' ? first : e;
  }
}

// 원본을 바꾸지 않는 스냅숏으로 열어 조회한다.
export async function queryImmutable(file, sql, opts = {}) {
  const url = pathToFileURL(file);
  url.searchParams.set('mode', 'ro');
  url.searchParams.set('immutable', '1');
  return run(url.href, sql, { ...opts, readOnly: true });
}

// 복사본을 만들어 조회한다. tmpRoot 아래에 임시 폴더를 만들고 끝나면 지운다.
// check: 조회하기 전에 복사본이 온전한지 확인한다. 앱이 쓰는 도중에 복사했거나 잘린 파일이면 일부 행만 조용히
//        읽힐 수 있어서, 온전하지 않으면 오류로 알린다.
export async function queryCopy(file, sql, { tmpRoot, check = false, ...opts }) {
  const dir = mkdtempSync(join(tmpRoot, 'db-'));
  try {
    const copy = join(dir, basename(file));
    copyFileSync(file, copy, constants.COPYFILE_FICLONE);
    if (existsSync(`${file}-wal`)) copyFileSync(`${file}-wal`, `${copy}-wal`, constants.COPYFILE_FICLONE);
    for (const f of [copy, `${copy}-wal`]) {
      try {
        chmodSync(f, 0o600);
      } catch {} // -wal이 없으면 건너뛴다
    }
    if (check) {
      const result = await run(copy, 'pragma quick_check', { ...opts, readOnly: false });
      const verdict = String(Object.values(result[0] ?? {})[0] ?? '');
      if (result.length !== 1 || verdict !== 'ok') throw new SqliteError('sqlite-damaged', `복사본이 온전하지 않습니다 (${verdict.slice(0, 120) || '확인 결과 없음'})`);
    }
    return await run(copy, sql, { ...opts, readOnly: false });
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}
