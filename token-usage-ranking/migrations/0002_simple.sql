-- The service keeps token totals per model, and nothing else about a participant.
-- The two tables of 0001 are dropped; neither holds participant data.
DROP TABLE installs;
DROP TABLE agg_state;

CREATE TABLE usage (
  id     TEXT    NOT NULL, -- lowercase hex SHA-256 of the random install id
  model  TEXT    NOT NULL, -- public model name (src/names.ts) or "other"
  tokens INTEGER NOT NULL, -- tokens of the last 30 days
  day    INTEGER NOT NULL, -- UTC day (days since 1970-01-01) of the last update; only for expiry
  PRIMARY KEY (id, model)
) WITHOUT ROWID, STRICT;

-- One row: the shared figures as the daily job last computed them (src/stats.ts "Summary").
CREATE TABLE summary (
  id   INTEGER PRIMARY KEY CHECK (id = 1),
  json TEXT    NOT NULL
) STRICT;
