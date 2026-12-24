// 장부(ledger): 로그 파일이 아니라 다른 도구가 따로 적어 둔 세션별 사용 기록 (Multica 데이터베이스, Paperclip 실행 로그).
//
// 같은 세션이 대화 기록·rollout 파일로도 세어질 수 있어서, 장부는 날짜별 합계가 아니라 세션 단위로 들고 있는다.
// 실행할 때마다 "지금 디스크에 있거나 예전에 파일에서 센 세션"을 뺀 나머지만 합계에 넣는다. 그래서
//   - 대화 기록이 나중에 지워져도 그 세션이 장부 쪽에서 한 번 더 세어지지 않고 (seen으로 가린다),
//   - 장부에서 먼저 센 세션의 파일이 나중에 보이면 (꺼져 있던 외장 디스크 등) 장부 쪽에서 빠진다.
// 날짜·에이전트별로 큰 쪽을 남기는 규칙은 로그에서 센 값에만 쓰고, 장부에는 쓰지 않는다.
//
// 세션 모음: Map<키, { ids: [세션 id…], rows: [[날짜, 모델, i, o, w, r, c]…] }>
//   키는 대표 세션 id, ids는 그 세션을 가리키는 모든 id(키 포함). id를 모르는 기록은 키 ''에 모으고 ids를 비운다.
import { addModels, row } from './core.mjs';

const isObject = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const rowTokens = (r) => r[2] + r[3] + r[4] + r[5];
export const sessionTokens = (s) => s.rows.reduce((n, r) => n + rowTokens(r), 0);

// 같은 날짜·모델의 줄을 합쳐 [날짜, 모델, i, o, w, r, c] 줄 목록으로 만든다.
export function ledgerRows(items) {
  const byKey = new Map();
  for (const { day, usage } of items) {
    const key = `${day}\n${usage.m}`;
    const cur = byKey.get(key);
    if (!cur) byKey.set(key, [day, usage.m, usage.i, usage.o, usage.w, usage.r, usage.c ?? 0]);
    else {
      cur[2] += usage.i;
      cur[3] += usage.o;
      cur[4] += usage.w;
      cur[5] += usage.r;
      cur[6] += usage.c ?? 0;
    }
  }
  return [...byKey.values()].filter((r) => rowTokens(r) > 0 || r[6] > 0);
}

// 저장해 둔 세션과 이번에 읽은 세션을 합친다. 같은 세션이면 토큰이 많은 쪽(같으면 새 것)을 쓰고,
// 이번에 읽지 못한 세션(원본에서 지워졌거나 원본을 읽지 못한 실행)은 저장해 둔 것을 그대로 둔다.
export function mergeLedger(saved, fresh) {
  const out = new Map(fresh ?? []);
  const keyOf = new Map(); // 세션 id → out의 키. 키와 같은 id가 먼저다.
  for (const key of out.keys()) keyOf.set(key, key);
  const index = (key, s) => {
    for (const id of s.ids) if (!keyOf.has(id)) keyOf.set(id, key);
  };
  for (const [key, s] of out) index(key, s);
  for (const [key, s] of saved ?? []) {
    const match = out.has(key) ? key : s.ids.map((id) => keyOf.get(id)).find((k) => k !== undefined);
    if (match === undefined) {
      out.set(key, s);
      keyOf.set(key, key);
      index(key, s);
      continue;
    }
    const cur = out.get(match);
    const merged = { ids: [...new Set([...cur.ids, ...s.ids])], rows: sessionTokens(s) > sessionTokens(cur) ? s.rows : cur.rows };
    out.set(match, merged);
    index(match, merged);
  }
  return out;
}

const hits = (s, set) => s.ids.some((id) => set.has(id));

// 이미 센 세션(covered)을 빼고 날짜·에이전트별 행으로 바꾼다.
export function ledgerDays(label, sessions, covered = new Set()) {
  const days = {};
  let skipped = 0;
  let counted = 0;
  for (const s of sessions.values()) {
    if (hits(s, covered)) {
      skipped++;
      continue;
    }
    counted++;
    for (const [day, m, i, o, w, r, c] of s.rows) addModels(days, day, label, [row(m, { i, o, w, r, c })]);
  }
  return { days, skipped, counted };
}

// 파일에서 센 것으로 확정된 세션(seen)은 장부에 더 둘 필요가 없다.
export function pruneLedger(sessions, seen) {
  return new Map([...sessions].filter(([, s]) => !hits(s, seen)));
}

// ── 파일에 넣고 꺼내기 ───────────────────────────────────────────────────────
// 세션 모음 ↔ { <키>: { ids?: [...], rows: [...] } }. ids는 키 하나뿐이면 적지 않는다.
const validRow = (r) =>
  Array.isArray(r) && r.length === 7 && typeof r[0] === 'string' && typeof r[1] === 'string' && r.slice(2).every((n) => Number.isFinite(n) && n >= 0);

export function encodeSessions(sessions) {
  const out = {};
  for (const [key, s] of sessions) {
    const plain = key ? s.ids.length === 1 && s.ids[0] === key : s.ids.length === 0;
    out[key] = { ...(plain ? {} : { ids: s.ids }), rows: s.rows };
  }
  return out;
}

// 형식이 맞지 않으면 null (부르는 쪽이 오류로 알리거나 다시 계산한다).
export function decodeSessions(raw) {
  if (!isObject(raw)) return null;
  const sessions = new Map();
  for (const [key, s] of Object.entries(raw)) {
    if (!isObject(s) || !Array.isArray(s.rows) || !s.rows.every(validRow)) return null;
    if (s.ids !== undefined && !(Array.isArray(s.ids) && s.ids.every((id) => typeof id === 'string'))) return null;
    sessions.set(key, { ids: s.ids ?? (key ? [key] : []), rows: s.rows });
  }
  return sessions;
}

// 누적 기록의 ledgers 항목: { <에이전트 이름>: { kind: 'claude'|'codex', costless?: true, sessions: {…} } }
//   kind: 세션 id가 Claude 세션 id인지 Codex 스레드 id인지. costless: 원본에 비용 기록이 없다.
export function encodeLedgers(ledgers) {
  const out = {};
  for (const [label, { kind, costless, sessions }] of Object.entries(ledgers)) {
    if (sessions.size) out[label] = { kind, ...(costless ? { costless: true } : {}), sessions: encodeSessions(sessions) };
  }
  return out;
}

export function decodeLedgers(raw) {
  if (raw === undefined) return {};
  if (!isObject(raw)) return null;
  const out = {};
  for (const [label, entry] of Object.entries(raw)) {
    const sessions = isObject(entry) && ['claude', 'codex'].includes(entry.kind) ? decodeSessions(entry.sessions) : null;
    if (!sessions) return null;
    out[label] = { kind: entry.kind, costless: entry.costless === true, sessions };
  }
  return out;
}
