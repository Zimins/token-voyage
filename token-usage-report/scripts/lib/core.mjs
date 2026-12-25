// 토큰 행 계산과 날짜 버킷처럼 파일·프로세스를 건드리지 않는 순수 함수 모음.
// 행 형식: { m 모델, i 입력, o 출력, w 캐시 쓰기, r 캐시 읽기, c 비용(USD), x? 분류되지 않은 토큰 }

export const sum = (list, key) => list.reduce((n, x) => n + (x[key] ?? 0), 0);
export const tokens = (x) => x.i + x.o + x.w + x.r + (x.x ?? 0);
export const total = (models) => models.reduce((n, x) => n + tokens(x), 0);

const pad = (n) => String(n).padStart(2, '0');

// ── 날짜 ─────────────────────────────────────────────────────────────────────
// 모든 소스를 같은 시간대의 달력 날짜로 묶는다. zone은 IANA 이름('Asia/Seoul')이고, 없으면 이 프로세스의 현지 시간이다.
// 누적 기록은 처음 만든 시간대를 기억해 두고 계속 그 시간대로 묶는다 (lib/history.mjs).
const formatters = new Map();
function dayParts(zone) {
  let f = formatters.get(zone);
  if (!f) {
    f = new Intl.DateTimeFormat('en-US', { timeZone: zone, calendar: 'gregory', numberingSystem: 'latn', year: 'numeric', month: '2-digit', day: '2-digit' });
    formatters.set(zone, f);
  }
  return f;
}

export function localDate(d, zone) {
  if (!zone) return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  const parts = {};
  for (const p of dayParts(zone).formatToParts(d)) parts[p.type] = p.value;
  return `${parts.year.padStart(4, '0')}-${parts.month}-${parts.day}`;
}

// 밀리초 시각, ISO 문자열, Date를 달력 날짜(YYYY-MM-DD)로 바꾼다. 읽을 수 없으면 null.
export function localDay(value, zone) {
  if (value == null || value === '') return null;
  const d = value instanceof Date ? value : new Date(value);
  return Number.isNaN(d.getTime()) ? null : localDate(d, zone);
}

// 쓸 수 있는 IANA 시간대 이름인가. 이름은 설정 파일과 누적 기록에 들어가므로 글자도 제한한다.
export function isZone(zone) {
  if (typeof zone !== 'string' || !/^[A-Za-z][A-Za-z0-9_+\-/]{0,63}$/.test(zone)) return false;
  try {
    new Intl.DateTimeFormat('en-US', { timeZone: zone });
    return true;
  } catch {
    return false;
  }
}

// 이 컴퓨터의 시간대. 알 수 없으면 UTC.
export function systemZone() {
  try {
    const zone = Intl.DateTimeFormat().resolvedOptions().timeZone;
    return isZone(zone) ? zone : 'UTC';
  } catch {
    return 'UTC';
  }
}

export const isDate = (text) => typeof text === 'string' && /^\d{4}-\d\d-\d\d$/.test(text) && !Number.isNaN(Date.parse(`${text}T00:00:00Z`));

// 'YYYY-MM-DD'에 날 수를 더한다 (달력 계산만 하므로 시간대와 무관하다).
export function shiftDate(date, days) {
  const d = new Date(`${date}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

// Postgres timestamptz 글자('2026-11-15 23:36:29.610166+00')를 밀리초 시각으로 바꾼다.
// 시간대 표기가 없으면 UTC로 본다.
export function parsePgTimestamp(text) {
  const m = /^(\d{4})-(\d\d)-(\d\d)[ T](\d\d):(\d\d):(\d\d)(?:\.(\d+))?(?:([+-])(\d\d)(?::?(\d\d))?(?::?\d\d)?|Z)?$/.exec(
    String(text ?? '').trim(),
  );
  if (!m) return null;
  const ms = Number((m[7] ?? '').padEnd(3, '0').slice(0, 3));
  const utc = Date.UTC(+m[1], +m[2] - 1, +m[3], +m[4], +m[5], +m[6], ms);
  if (!m[8]) return utc;
  const offset = (+m[9] * 60 + +(m[10] ?? 0)) * 60_000;
  return m[8] === '+' ? utc - offset : utc + offset;
}

const int = (v) => {
  const n = Math.round(Number(v));
  return Number.isFinite(n) && n > 0 ? n : 0;
};
const money = (v) => {
  const n = Number(v);
  return Number.isFinite(n) && n > 0 ? n : 0;
};

// 여러 소스가 같은 형식으로 행을 만들도록 숫자를 정리한다.
export const row = (m, v = {}) => {
  const out = { m: String(m || '(모델 미상)'), i: int(v.i), o: int(v.o), w: int(v.w), r: int(v.r), c: money(v.c) };
  if (int(v.x)) out.x = int(v.x);
  return out;
};

// 같은 모델의 행을 하나로 합친다.
export function combine(models) {
  const byName = new Map();
  for (const x of models) {
    const cur = byName.get(x.m);
    if (!cur) {
      byName.set(x.m, { ...x });
      continue;
    }
    for (const k of ['i', 'o', 'w', 'r', 'c']) cur[k] += x[k] ?? 0;
    if (x.x || cur.x) cur.x = (cur.x ?? 0) + (x.x ?? 0);
  }
  return [...byName.values()];
}

// days[date][agent]에 행을 더한다. 여러 소스가 같은 에이전트 이름을 쓸 수 있다.
export function addModels(days, date, agent, models) {
  const usable = models.filter((x) => tokens(x) > 0 || x.c > 0);
  if (!date || !usable.length) return;
  const day = (days[date] ??= {});
  day[agent] = combine([...(day[agent] ?? []), ...usable]);
}

export function addDays(target, source) {
  for (const [date, agents] of Object.entries(source ?? {})) {
    for (const [agent, models] of Object.entries(agents)) addModels(target, date, agent, models);
  }
  return target;
}

// 그 해의 날짜만 남긴다. year를 주지 않으면 그대로 돌려준다.
export function inYear(days, year) {
  if (!year) return days ?? {};
  return Object.fromEntries(Object.entries(days ?? {}).filter(([date]) => date.startsWith(`${year}-`)));
}

export function daysTotal(days) {
  let n = 0;
  for (const agents of Object.values(days ?? {})) for (const models of Object.values(agents)) n += total(models);
  return n;
}

export function agentTotals(days) {
  const out = {};
  for (const agents of Object.values(days ?? {})) {
    for (const [agent, models] of Object.entries(agents)) out[agent] = (out[agent] ?? 0) + total(models);
  }
  return out;
}

// 에이전트 이름으로 바탕 에이전트(family)와 실행 경로(via)를 알려 준다.
const AGENT_INFO = {
  'claude-cowork': { family: 'claude', via: 'cowork' },
  'claude-paperclip': { family: 'claude', via: 'paperclip' },
  'claude-stats': { family: 'claude', via: 'stats' },
  'multica-claude': { family: 'claude', via: 'multica' },
  'multica-codex': { family: 'codex', via: 'multica' },
  'multica-pi': { family: 'pi', via: 'multica' },
};
// costPartial: 비용 기록이 없는 원본에서 온 토큰이 섞여 있어 비용이 실제보다 적게 잡힌 에이전트 이름 모음.
export function agentInfo(days, costPartial = new Set()) {
  const out = {};
  for (const agents of Object.values(days ?? {})) {
    for (const agent of Object.keys(agents)) {
      out[agent] ??= { ...(AGENT_INFO[agent] ?? { family: agent, via: null }), ...(costPartial.has(agent) ? { costPartial: true } : {}) };
    }
  }
  return Object.fromEntries(Object.entries(out).sort(([a], [b]) => a.localeCompare(b)));
}

// 'a, b,c' 같은 목록 인자를 배열로.
export const list = (text) =>
  String(text ?? '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);

export const seconds = (ms) => `${(ms / 1000).toFixed(1)}초`;

// 소스가 "집계하지 못한 이유"를 짧은 코드로 알릴 때 던진다.
export class SourceError extends Error {
  constructor(reason, message) {
    super(message ?? reason);
    this.reason = reason;
  }
}
