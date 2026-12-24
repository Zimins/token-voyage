/** All SQL: a participant's own rows, the daily job, and the answer made from both. */
import { coarseCount, roundSig } from "./coarse";
import { estimate, groupBuckets, type Groups, type Percentile } from "./percentile";

/** A model is listed only when at least this many installs reported it. */
const MIN_GROUP = 5;
/** Rows that were not updated for this many days are deleted. */
const RETENTION_DAYS = 400;

interface ModelRow {
  model: string;
  tokens: number;
  share: number;
  users: number;
}

/** What the daily job stores. Nothing in it belongs to a single participant. */
interface Summary {
  generatedAt: string | null;
  groups: Groups;
  models: ModelRow[];
}

export interface Stats {
  generatedAt: string | null;
  participants: number;
  you: { tokens: number; percentile: Percentile };
  models: ModelRow[];
  minGroup: number;
}

/** Replaces everything stored for an id. */
export async function store(db: D1Database, id: string, models: Map<string, number>, day: number): Promise<void> {
  await db.batch([
    db.prepare("DELETE FROM usage WHERE id = ?1").bind(id),
    db
      .prepare("INSERT INTO usage (id, model, tokens, day) SELECT ?1, value ->> 0, value ->> 1, ?3 FROM json_each(?2)")
      .bind(id, JSON.stringify([...models]), day),
  ]);
}

export async function remove(db: D1Database, id: string): Promise<void> {
  await db.prepare("DELETE FROM usage WHERE id = ?1").bind(id).run();
}

/** The answer for one participant, or null when nothing is stored for the id. */
export async function readStats(db: D1Database, id: string): Promise<Stats | null> {
  const row = await db
    .prepare("SELECT (SELECT SUM(tokens) FROM usage WHERE id = ?1) AS tokens, (SELECT json FROM summary) AS json")
    .bind(id)
    .first<{ tokens: number | null; json: string | null }>();
  if (!row?.tokens) return null;
  const summary: Summary = row.json ? JSON.parse(row.json) : { generatedAt: null, groups: [], models: [] };
  const percentile = estimate(row.tokens, summary.groups);
  percentile.sample = coarseCount(percentile.sample);
  return {
    generatedAt: summary.generatedAt,
    participants: percentile.sample,
    you: { tokens: row.tokens, percentile },
    models: summary.models,
    minGroup: MIN_GROUP,
  };
}

/** Participants per tenth of a decade of their total, as bucketOf in percentile.ts. log() is base 10; D1 has no log10(). */
const BUCKETS = `
SELECT CAST(10 * log(total) AS INTEGER) AS bucket, COUNT(*) AS count
FROM (SELECT SUM(tokens) AS total FROM usage GROUP BY id)
GROUP BY bucket ORDER BY bucket`;

/**
 * Tokens per model. One participant counts for at most 10 times the total of the participant
 * in the middle; the tokens of a larger one are scaled down.
 */
const MODELS = `
WITH totals AS (SELECT id, SUM(tokens) AS total FROM usage GROUP BY id),
     cap AS (SELECT 10.0 * total AS cap FROM totals ORDER BY total LIMIT 1 OFFSET (SELECT COUNT(*) FROM totals) / 2)
SELECT model, COUNT(*) AS users, SUM(tokens * MIN(1.0, cap / total)) AS tokens
FROM usage JOIN totals USING (id) CROSS JOIN cap
GROUP BY model HAVING users >= ?1
ORDER BY tokens DESC, model LIMIT 50`;

/** The daily job: deletes old rows, then computes and stores the shared figures. */
export async function runDaily(db: D1Database, nowMs: number): Promise<void> {
  const today = Math.floor(nowMs / 86_400_000);
  const [, buckets, models] = await db.batch([
    db.prepare("DELETE FROM usage WHERE day < ?1").bind(today - RETENTION_DAYS),
    db.prepare(BUCKETS),
    db.prepare(MODELS).bind(MIN_GROUP),
  ]);
  const counts = buckets!.results as Array<{ bucket: number; count: number }>;
  const listed = models!.results as Array<{ model: string; users: number; tokens: number }>;
  const total = listed.reduce((sum, row) => sum + row.tokens, 0);
  const summary: Summary = {
    generatedAt: new Date(nowMs).toISOString(),
    groups: groupBuckets(counts.map((row) => [row.bucket, row.count]), MIN_GROUP),
    models: listed.map(({ model, users, tokens }) => ({
      model,
      tokens: roundSig(tokens),
      share: roundSig(tokens / total),
      users: coarseCount(users),
    })),
  };
  await db.prepare("INSERT OR REPLACE INTO summary (id, json) VALUES (1, ?1)").bind(JSON.stringify(summary)).run();
}
