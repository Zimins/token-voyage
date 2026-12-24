-- Share links: one row per link. The page /s/<id> shows it to anybody who has the link.
CREATE TABLE shares (
  id     TEXT    NOT NULL PRIMARY KEY, -- first 16 characters of base64url(SHA-256(key)); the key itself is not stored
  name   TEXT,                         -- the name its owner typed, or NULL
  models TEXT    NOT NULL,             -- JSON [[public model name, tokens of 2026], …], largest first
  listed INTEGER NOT NULL,             -- 1: its owner wants it in /v1/signals
  day    INTEGER NOT NULL              -- UTC day (days since 1970-01-01) of the last change; only for deleting old links
) WITHOUT ROWID, STRICT;

CREATE INDEX shares_listed ON shares (id) WHERE listed = 1;

-- Links the operator took down. Without this list their owner could publish them again under the same address.
CREATE TABLE blocked (
  id TEXT NOT NULL PRIMARY KEY
) WITHOUT ROWID, STRICT;
