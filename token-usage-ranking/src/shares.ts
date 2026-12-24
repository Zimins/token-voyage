/** All SQL of the share links: one row per link. */
import { roundSig } from "./coarse";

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

/** Creates the link or replaces everything stored for it. */
export async function storeShare(
  db: D1Database,
  id: string,
  { name, listed, models }: { name: string | null; listed: boolean; models: Map<string, number> },
  day: number,
): Promise<void> {
  const rows = [...models].sort((a, b) => b[1] - a[1]);
  await db
    .prepare("INSERT OR REPLACE INTO shares (id, name, models, listed, day) VALUES (?1, ?2, ?3, ?4, ?5)")
    .bind(id, name, JSON.stringify(rows), listed ? 1 : 0, day)
    .run();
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

/** The listed voyages without anything that leads to a link: no name, id or day, and rounded tokens. Largest first. */
export async function readSignals(db: D1Database): Promise<Signal[]> {
  const { results } = await db
    .prepare("SELECT models FROM shares WHERE listed = 1 ORDER BY day DESC, id LIMIT ?1")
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
