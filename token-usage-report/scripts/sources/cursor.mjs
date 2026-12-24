// Cursor: 합계에 넣지 않고 "coverage"로만 알린다.
// 이 컴퓨터에는 일부 메시지의 토큰 수만 남아 있어서 실제보다 작은 하한값이다 (전체 기록은 Cursor 서버에 있다).
import { localDay } from '../lib/core.mjs';
import { cursorDbs, cursorInstalled } from '../lib/paths.mjs';
import { queryImmutable } from '../lib/sqlite.mjs';

// 메시지(bubble)의 토큰 수만 꺼낸다. 로그인 정보가 든 다른 키는 조회하지 않는다.
const SQL = `
select usage, bubble, input, output, created from (
  select json_extract(v, '$.usageUuid') as usage, key as bubble,
    json_extract(v, '$.tokenCount.inputTokens') as input, json_extract(v, '$.tokenCount.outputTokens') as output,
    json_extract(v, '$.createdAt') as created
  from (
    select key, case when json_valid(cast(value as text)) then cast(value as text) end as v
    from cursorDiskKV where key like 'bubbleId:%'
  )
) where coalesce(input, 0) > 0 or coalesce(output, 0) > 0`;

const count = (v) => (Number.isFinite(Number(v)) && Number(v) > 0 ? Math.round(Number(v)) : 0);

// state.vscdb와 그 백업에 같은 메시지가 들어 있으므로 usageUuid로 한 번만 센다.
// year를 주면 그 해의 메시지만 센다. 날짜를 모르는 메시지는 어느 해인지 알 수 없으므로 뺀다.
export function summarize(rows, zone, year = null) {
  const calls = new Map();
  for (const r of rows) {
    const tokens = count(r.input) + count(r.output);
    const key = r.usage || r.bubble;
    const created = /^\d+$/.test(String(r.created)) ? Number(r.created) : r.created; // ISO 글자 또는 밀리초
    if (tokens > 0 && tokens > (calls.get(key)?.tokens ?? 0)) calls.set(key, { tokens, month: localDay(created, zone)?.slice(0, 7) });
  }
  const counted = [...calls.values()].filter((c) => !year || c.month?.startsWith(`${year}-`));
  const months = counted.map((c) => c.month).filter(Boolean).sort();
  const tokens = counted.reduce((n, c) => n + c.tokens, 0);
  if (!tokens) return { id: 'cursor', status: 'unavailable' };
  const out = { id: 'cursor', status: 'partial', tokens };
  if (months.length) Object.assign(out, { from: months[0], to: months.at(-1) });
  return out;
}

export default {
  id: 'cursor',
  label: 'Cursor',
  outsideTotals: true,
  detect: (ctx) => (cursorInstalled(ctx.sys) ? { ok: true } : { ok: false, reason: 'not-found' }),
  async collect(ctx) {
    const rows = [];
    for (const db of cursorDbs(ctx.sys)) {
      try {
        // 원본을 immutable로 열어서 Cursor 폴더에 -shm, -wal 파일이 생기지 않게 한다.
        // 행이 아주 많을 수 있어서 push(...행)처럼 한꺼번에 펼치지 않고 하나씩 넣는다.
        for (const r of await queryImmutable(db, SQL, { disabled: ctx.disabled })) rows.push(r);
      } catch (e) {
        if (e.code === 'no-sqlite') return { skipped: 'no-sqlite', coverage: [{ id: 'cursor', status: 'unavailable' }] };
        if (!/no such table/i.test(e.message)) throw e;
      }
    }
    const found = summarize(rows, ctx.zone, ctx.year);
    const note = found.tokens
      ? `Cursor에 남아 있는 일부 기록 ${found.tokens.toLocaleString('en-US')} 토큰${found.from ? ` (${found.from === found.to ? found.from : `${found.from}~${found.to}`})` : ''}`
      : `이 컴퓨터에 ${ctx.year ? `${ctx.year}년 ` : ''}Cursor 토큰 기록이 없음`;
    return { coverage: [found], note };
  },
};
