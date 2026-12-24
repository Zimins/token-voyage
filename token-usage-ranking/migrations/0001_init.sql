-- token-usage-ranking: schema (Cloudflare D1 / SQLite).
--
-- This file was rewritten after the privacy/security review of 2026-12-23. No
-- database had been created from the earlier version (the service was never
-- deployed). Never edit it again once it has been applied to a real database:
-- add a new migration instead (DEPLOY.md, "Later changes").
--
-- installs: exactly one row per participating install. A new submission replaces
-- the row; DELETE /v1/submissions and the daily job remove it. No other table
-- holds per-install data. Only columns that a query reads are stored: the
-- submission's client string, report date, the four separate 30-day counters,
-- the active-day count and the monthly rows are validated and then discarded.
CREATE TABLE installs (
  -- Lowercase hex SHA-256 of the install id. The raw id is never stored.
  id_hash     TEXT    NOT NULL PRIMARY KEY CHECK (length(id_hash) = 64),
  -- Server UTC day (days since 1970-01-01) of the first stored submission. An
  -- install counts in the published figures only after ESTABLISH_DAYS days.
  first_day   INTEGER NOT NULL,
  -- Server time of the last stored write, unix seconds (UTC). Used for the
  -- one-write-per-10-minutes rule, the 45-day "active" window and retention.
  updated_at  INTEGER NOT NULL,
  -- Server month (year * 12 + month - 1, UTC) of the last stored write.
  win         INTEGER NOT NULL,
  -- input + output + cacheWrite + cacheRead of the last 30 days (1 .. 4e15, exact).
  l30_total   INTEGER NOT NULL CHECK (l30_total > 0),
  -- Logarithmic bucket of l30_total: floor(10 * log10(l30_total)).
  l30_bin     INTEGER NOT NULL CHECK (l30_bin >= 0),
  -- Number of months with usage in the submission (1..13).
  month_count INTEGER NOT NULL CHECK (month_count BETWEEN 1 AND 13),
  -- Sum of every counter of every submitted row, as an IEEE-754 double
  -- (README "Precision"). Only ever used after capping.
  all_total   REAL    NOT NULL CHECK (all_total > 0),
  -- Tokens in the ranking window, as doubles: cur_* covers the months
  -- [win - 1, win], next_* the months [win, win + 1] (used after the month changes).
  cur_total   REAL    NOT NULL CHECK (cur_total >= 0),
  next_total  REAL    NOT NULL CHECK (next_total >= 0),
  -- How this install's window tokens are split, as shares that add up to 1:
  --   [["m", <model>, <share>], ..., ["a", <agent>, <share>], ...]
  -- Names come from the public allow-lists in src/names.ts; everything else is
  -- "other" before it gets here. At most 16 model and 8 agent entries.
  cur_json    TEXT    NOT NULL CHECK (json_valid(cur_json)),
  next_json   TEXT    NOT NULL CHECK (json_valid(next_json))
) STRICT;

-- agg_state: a single row (id = 1) with the published aggregate and a few counters.
-- It never contains anything that identifies an install.
CREATE TABLE agg_state (
  id            INTEGER NOT NULL PRIMARY KEY CHECK (id = 1),
  -- Rows in installs (kept by every write and delete, corrected by the daily job).
  install_count INTEGER NOT NULL DEFAULT 0,
  -- Established installs removed (deleted, expired, evicted) since the last publication.
  removed       INTEGER NOT NULL DEFAULT 0,
  -- UTC day and unix seconds of the last publication (-1 / 0 = never).
  pub_day       INTEGER NOT NULL DEFAULT -1,
  pub_at        INTEGER NOT NULL DEFAULT 0,
  -- The published aggregate as JSON (src/stats.ts "Published"): rounded sums,
  -- counts in steps, groups of at least MIN_GROUP installs. Replaced only by the daily job.
  pub_json      TEXT    NOT NULL DEFAULT '',
  -- Daily guards: on UTC day count_day, new_count installs were created and about
  -- rows_written database rows were written by submissions and deletions.
  count_day     INTEGER NOT NULL DEFAULT 0,
  new_count     INTEGER NOT NULL DEFAULT 0,
  rows_written  INTEGER NOT NULL DEFAULT 0
) STRICT;

INSERT INTO agg_state (id) VALUES (1);
