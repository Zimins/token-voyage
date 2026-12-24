// Paperclip이 실행한 Claude Code의 실행 로그 → 에이전트 "claude-paperclip".
// 로그 한 줄은 { ts, stream, chunk }이고, stdout 조각을 이으면 Claude Code의 stream-json 줄이 된다.
// 프로세스가 끝날 때 나오는 result 이벤트의 modelUsage를 result uuid마다 한 번씩 더한다.
// 지난 기록이라 바뀌지 않으므로, 한 번 계산한 결과를 데이터 폴더에 저장해 두고 다시 쓴다.
// 같은 세션의 대화 기록이 Claude 폴더에도 있을 수 있어서, 날짜별 합계가 아니라 세션별 기록(장부)을 돌려준다.
// 어느 세션을 합계에 넣을지는 report.mjs가 "대화 기록에서 이미 센 세션"을 빼고 정한다 (lib/ledger.mjs).
import { createReadStream, mkdirSync, readFileSync, renameSync, statSync, writeFileSync } from 'node:fs';
import { createInterface } from 'node:readline';
import { join } from 'node:path';
import { daysTotal, inYear, localDay, row } from '../lib/core.mjs';
import { decodeSessions, encodeSessions, ledgerDays, ledgerRows } from '../lib/ledger.mjs';
import { isDir, paperclipLogs } from '../lib/paths.mjs';
import { countedClaude } from '../lib/seen.mjs';

const CACHE_VERSION = 3;
export const LABEL = 'claude-paperclip';

// 로그 파일 목록이 그대로인지 알아보는 지문 (개수, 전체 크기, 가장 늦은 수정 시각, 날짜를 나눈 시간대).
function fingerprint(files, zone) {
  let size = 0;
  let mtime = 0;
  for (const f of files) {
    const st = statSync(f);
    size += st.size;
    mtime = Math.max(mtime, Math.floor(st.mtimeMs));
  }
  return `${files.length}:${size}:${mtime}:${zone}`;
}

// 파일 하나에서 result 이벤트를 꺼낸다. onResult(시각, 이벤트)
export async function readRunLog(lines, onResult) {
  let buffer = '';
  let last = null;
  const flush = (text, ts) => {
    const t = text.trim();
    if (!t.startsWith('{') || !t.includes('"result"')) return;
    try {
      const event = JSON.parse(t);
      if (event?.type === 'result') onResult(ts, event);
    } catch {} // 잘린 줄
  };
  for await (const line of lines) {
    let entry;
    try {
      entry = JSON.parse(line);
    } catch {
      continue;
    }
    if (entry?.stream !== 'stdout' || typeof entry.chunk !== 'string') continue;
    buffer += entry.chunk;
    last = entry.ts;
    let at;
    while ((at = buffer.indexOf('\n')) >= 0) {
      flush(buffer.slice(0, at), entry.ts);
      buffer = buffer.slice(at + 1);
    }
  }
  if (buffer) flush(buffer, last);
}

// result 이벤트 하나를 세션별 목록(bySession[세션 id] = [{ day, usage }…])에 더한다. 같은 result는 한 번만.
export function addResult(bySession, seen, file, ts, event, zone) {
  const key = event.uuid || `${file}|${ts}`;
  const day = localDay(ts, zone);
  if (seen.has(key) || !day) return;
  seen.add(key);
  const items = (bySession[typeof event.session_id === 'string' ? event.session_id : ''] ??= []);
  for (const [model, u] of Object.entries(event.modelUsage ?? {})) {
    // 'claude-opus-4-6[1m]'의 [1m]은 컨텍스트 크기 표시라서 모델 이름에서는 뗀다.
    const usage = row(model.replace(/\[[^\]]*\]$/, ''), {
      i: u?.inputTokens, o: u?.outputTokens, r: u?.cacheReadInputTokens, w: u?.cacheCreationInputTokens, c: u?.costUSD,
    });
    items.push({ day, usage });
  }
}

// 세션별 목록을 장부의 세션 모음으로 바꾼다. 세션 id가 없는 결과는 키 ''에 모인다 (어느 대화 기록과도 겹치지 않는다).
export function toSessions(bySession) {
  const sessions = new Map();
  for (const [id, items] of Object.entries(bySession)) {
    const rows = ledgerRows(items);
    if (rows.length) sessions.set(id, { ids: id ? [id] : [], rows });
  }
  return sessions;
}

async function readAll(ctx, files) {
  const cacheFile = join(ctx.dataDir, 'cache', 'paperclip.json');
  const key = fingerprint(files, ctx.zone);
  try {
    const cached = JSON.parse(readFileSync(cacheFile, 'utf8'));
    const sessions = cached.version === CACHE_VERSION && cached.key === key ? decodeSessions(cached.sessions) : null;
    if (sessions) return { sessions, cached: true };
  } catch {} // 저장해 둔 결과가 없거나 읽을 수 없으면 새로 계산한다
  const bySession = {};
  const seen = new Set();
  for (const file of files) {
    const lines = createInterface({ input: createReadStream(file, 'utf8'), crlfDelay: Infinity });
    await readRunLog(lines, (ts, event) => addResult(bySession, seen, file, ts, event, ctx.zone));
  }
  const sessions = toSessions(bySession);
  try {
    mkdirSync(join(ctx.dataDir, 'cache'), { recursive: true });
    writeFileSync(`${cacheFile}.tmp`, JSON.stringify({ version: CACHE_VERSION, key, sessions: encodeSessions(sessions) }));
    renameSync(`${cacheFile}.tmp`, cacheFile);
  } catch {} // 저장하지 못해도 결과는 쓴다
  return { sessions, cached: false };
}

const exists = (ctx) => isDir(join(ctx.sys.home, '.paperclip'));

export default {
  id: 'paperclip',
  label: 'Paperclip 실행 로그',
  // 이 도구가 있는 컴퓨터에서는 파일에서 센 세션을 누적 기록에 남긴다 (이 소스를 옵션으로 뺀 실행에서도).
  tracksSessions: exists,
  detect(ctx) {
    const files = paperclipLogs(ctx.sys);
    if (files.length) return { ok: true, files };
    return { ok: false, reason: exists(ctx) ? 'no-data' : 'not-found' };
  },
  async collect(ctx, found) {
    const { sessions, cached } = await readAll(ctx, found.files);
    const covered = new Set([...ctx.seen.claudeSessions, ...countedClaude(ctx)]);
    const { days, skipped } = ledgerDays(LABEL, sessions, covered);
    const notes = [cached ? '저장해 둔 결과 사용' : '', skipped ? `이미 센 세션 ${skipped}개는 제외` : ''].filter(Boolean);
    return { ledgers: { [LABEL]: { kind: 'claude', costless: false, sessions } }, tokens: daysTotal(inYear(days, ctx.year)), note: notes.join(', ') };
  },
};
