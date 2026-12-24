// Aside 브라우저의 내장 에이전트 → 에이전트 "aside".
// 요청 하나가 기록 하나다. bayside.sqlite의 message 이벤트와 예전 형식의 sessions/*/messages.jsonl을 읽고
// (provider, responseId)로 겹치는 것을 한 번만 센다.
import { createReadStream } from 'node:fs';
import { join } from 'node:path';
import { createInterface } from 'node:readline';
import { SourceError, addModels, localDay, row } from '../lib/core.mjs';
import { asideAccounts, claudeConfig, isDir, ls } from '../lib/paths.mjs';
import { queryCopy } from '../lib/sqlite.mjs';

// 본문(JSON)에서 필요한 숫자만 SQLite 안에서 꺼낸다. 대화 내용은 프로세스 밖으로 나오지 않는다.
const SQL = `
with m as (
  select session, seq, at, case when json_valid(body) then json_extract(body, '$.message') end as msg
  from bayside_events where kind = 'message'
)
select session, seq, at,
  json_extract(msg, '$.provider') as provider, json_extract(msg, '$.model') as model,
  json_extract(msg, '$.responseId') as responseId, json_extract(msg, '$.timestamp') as timestamp,
  json_extract(msg, '$.usage.input') as input, json_extract(msg, '$.usage.output') as output,
  json_extract(msg, '$.usage.cacheRead') as cacheRead, json_extract(msg, '$.usage.cacheWrite') as cacheWrite,
  json_extract(msg, '$.usage.cost.total') as cost
from m
where json_extract(msg, '$.role') = 'assistant' and json_type(msg, '$.usage') = 'object'`;

// 복사본이 온전한지 먼저 확인한다. 앱이 쓰는 도중에 복사하면 드물게 깨진 복사본이 나오므로 한 번 다시 해 보고,
// 그래도 온전하지 않으면 일부만 센 숫자를 내지 않고 이 소스를 실패로 남긴다.
async function dbRows(db, opts, retry = true) {
  try {
    return await queryCopy(db, SQL, { ...opts, check: true });
  } catch (e) {
    if (e.code !== 'sqlite-damaged' && /no such table/i.test(e.message)) return []; // 아직 에이전트를 쓴 적이 없는 계정
    if (e.code === 'no-sqlite' || !retry) throw new SourceError(e.code === 'no-sqlite' ? 'no-sqlite' : 'sqlite-failed', e.message);
    return dbRows(db, opts, false);
  }
}

// 기록 하나를 정리한다. key가 같은 기록은 한 번만 센다.
export function record(r, fallbackKey, zone) {
  const ts = Number(r.timestamp ?? r.at);
  const day = Number.isFinite(ts) && ts > 0 ? localDay(ts, zone) : null;
  if (!day) return null;
  const provider = r.provider || 'unknown';
  return {
    key: r.responseId ? `${provider}|${r.responseId}` : fallbackKey,
    day,
    provider,
    usage: row(r.model, { i: r.input, o: r.output, r: r.cacheRead, w: r.cacheWrite, c: r.cost }),
  };
}

async function legacyRecords(file, add, zone) {
  const lines = createInterface({ input: createReadStream(file, 'utf8'), crlfDelay: Infinity });
  let n = 0;
  for await (const line of lines) {
    n++;
    if (!line.includes('"usage"')) continue;
    let msg;
    try {
      msg = JSON.parse(line);
    } catch {
      continue; // 쓰다 만 줄
    }
    const u = msg?.usage;
    if (msg?.role !== 'assistant' || !u || typeof u !== 'object') continue;
    add(
      record(
        {
          provider: msg.provider, model: msg.model, responseId: msg.responseId, timestamp: msg.timestamp,
          input: u.input, output: u.output, cacheRead: u.cacheRead, cacheWrite: u.cacheWrite, cost: u.cost?.total,
        },
        `file|${file}|${n}`,
        zone,
      ),
    );
  }
}

export default {
  id: 'aside',
  label: 'Aside 브라우저 에이전트',
  detect(ctx) {
    const accounts = asideAccounts(ctx.sys);
    if (accounts.length) return { ok: true, accounts };
    return { ok: false, reason: isDir(join(ctx.sys.home, '.aside')) ? 'no-data' : 'not-found' };
  },
  async collect(ctx, found) {
    // Aside가 Claude Code를 거쳐 보낸 요청이 Claude 대화 기록에도 남는 경우에는 기본 집계가 세므로 여기서는 뺀다.
    const alsoInClaude = claudeConfig(ctx.sys).projectRoots.some((root) => ls(root).some((e) => e.name.includes('-aside-u-')));
    const records = new Map();
    const add = (rec) => {
      if (rec && !records.has(rec.key) && !(alsoInClaude && rec.provider === 'claude-code')) records.set(rec.key, rec);
    };
    for (const account of found.accounts) {
      if (account.db) {
        const rows = await dbRows(account.db, { tmpRoot: ctx.tmp('aside'), disabled: ctx.disabled });
        for (const r of rows) add(record(r, `db|${account.db}|${r.session}|${r.seq}`, ctx.zone));
      }
      for (const file of account.legacy) await legacyRecords(file, add, ctx.zone);
    }
    const days = {};
    for (const rec of records.values()) addModels(days, rec.day, 'aside', [rec.usage]);
    return { days, stats: { requests: records.size } };
  },
};
