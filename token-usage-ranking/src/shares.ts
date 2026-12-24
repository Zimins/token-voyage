/** All SQL of the share links: one row per link. */
import { roundSig } from "./coarse";
import { ApiError } from "./http";

/** Links that were not changed for this many days are deleted. */
const RETENTION_DAYS = 400;
const MAX_SIGNALS = 300;
const SIGNAL_MODELS = 3;

export interface ModelTokens {
  model: string;
  tokens: number;
}

/** What a page shows. */
export interface Share {
  name: string | null;
  /** Largest first. */
  models: ModelTokens[];
}

interface Signal {
  tokens: number;
  models: string[];
}

const parseModels = (json: string): ModelTokens[] =>
  (JSON.parse(json) as Array<[string, number]>).map(([model, tokens]) => ({ model, tokens }));

/** Creates the link or replaces everything stored for it, unless the operator took it down. */
export async function storeShare(
  db: D1Database,
  id: string,
  { name, listed, models }: { name: string | null; listed: boolean; models: Map<string, number> },
  day: number,
): Promise<void> {
  const rows = [...models].sort((a, b) => b[1] - a[1]);
  const { meta } = await db
    .prepare(
      `INSERT OR REPLACE INTO shares (id, name, models, listed, day)
       SELECT ?1, ?2, ?3, ?4, ?5 WHERE NOT EXISTS (SELECT 1 FROM blocked WHERE id = ?1)`,
    )
    .bind(id, name, JSON.stringify(rows), listed ? 1 : 0, day)
    .run();
  if (meta.changes === 0) throw new ApiError(403, "link_blocked", "The operator took this link down.");
}

export async function removeShare(db: D1Database, id: string): Promise<void> {
  await db.prepare("DELETE FROM shares WHERE id = ?1").bind(id).run();
}

export async function readShare(db: D1Database, id: string): Promise<Share | null> {
  const row = await db
    .prepare("SELECT name, models FROM shares WHERE id = ?1")
    .bind(id)
    .first<{ name: string | null; models: string }>();
  return row && { name: row.name, models: parseModels(row.models) };
}

/**
 * The listed voyages without anything that leads to a link: no name, id or day, and rounded tokens. Largest first.
 * When there are many, chance decides: nobody can push the others out by adding voyages of their own.
 */
export async function readSignals(db: D1Database): Promise<Signal[]> {
  const { results } = await db
    .prepare("SELECT models FROM shares WHERE listed = 1 ORDER BY random() LIMIT ?1")
    .bind(MAX_SIGNALS)
    .all<{ models: string }>();
  return results
    .map((row) => parseModels(row.models))
    .map((models) => ({
      tokens: roundSig(models.reduce((sum, m) => sum + m.tokens, 0)),
      models: models.slice(0, SIGNAL_MODELS).map((m) => m.model),
    }))
    .sort((a, b) => b.tokens - a.tokens);
}

/** Part of the daily job. */
export async function expireShares(db: D1Database, nowMs: number): Promise<void> {
  await db.prepare("DELETE FROM shares WHERE day < ?1").bind(Math.floor(nowMs / 86_400_000) - RETENTION_DAYS).run();
}
