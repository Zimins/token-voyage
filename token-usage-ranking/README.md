# Token Voyage server (token-usage-ranking)

The server of the **token-usage-report** skill: share links, signals and the optional ranking.

## Share links and signals

The share button of the report stores the 2026 totals per model (and a name, if one was typed) and makes a public page
`/s/<id>`: the same 3D app as the report, with title and preview picture for chat apps. `/signals` shows the voyages of
people who chose it, without names. Contract: `token-usage-report/dev/SHARE.md`. One table, `shares`
(`migrations/0003_shares.sql`). The key that can change or delete a link stays in the owner's browser; the link does not
contain it.

To take down a link by hand (somebody else's name, abuse), so that its owner cannot publish it again:

```sh
pnpm exec wrangler d1 execute token-usage-ranking --remote --command "INSERT OR IGNORE INTO blocked VALUES ('<id>'); DELETE FROM shares WHERE id = '<id>'"
```

`/v1/signals` returns at most 300 of the listed voyages, chosen by chance. To remove made-up ones from it:
`UPDATE shares SET listed = 0 WHERE listed = 1 AND models = '<the repeated value>'`.

## The ranking

The optional ranking behind the **token-usage-report** page. A participant sends how many
tokens each AI model used in the last 30 days, and sees

- roughly where they stand ("top 12 % of participants"), and
- which models the participants use.

No account, no name. Only people who take part can read the statistics.
One Cloudflare Worker and one D1 database: https://2026tokenworld.lightsoft.dev

The same address serves the page that explains the tool (`site/`), `llms.txt` for AI agents, the
skill as a zip, a sample report with made-up data and the app for shared pages. `pnpm site` builds them into `public/`
from `site/` and from the folder `../token-usage-report`. These files do not touch the database; `/s/<id>` and `/signals` are made by the Worker.

[CLIENT.md](./CLIENT.md): the API · [PRIVACY.md](./PRIVACY.md): the text for users ·
[DEPLOY.md](./DEPLOY.md): putting it online

## What is stored

Table `usage`: one row per participant and model with `id`, `model`, `tokens` and `day`
(`migrations/0002_simple.sql` says what each is for). Table `summary`: one row with the shared
figures, written once a day. A submission replaces all rows of its `id`. A request reads only
the summary and the caller's own rows.

Of a model name only public words and short version numbers are kept (`src/names.ts`).
Prefixes, dates and private endings are cut off; every other name becomes `other`. **When a
new model family or variant name appears, add it to `src/names.ts` and
`test/normalize.test.ts`.**

## The daily job

At 03:17 UTC it deletes rows that were not updated for more than 400 days and computes the
shared figures from the rest:

- **Participants**, rounded down to steps of 5 (from 100 on: to two digits).
- **Models**: tokens, share and number of installs, for models that at least 5 installs
  reported, at most 50. One participant counts for at most 10 times the total of the
  participant in the middle, so that one huge number does not decide the ranking. The token
  sums can therefore be lower than the real ones. Two significant digits.
- **Distribution** of the totals in groups of at least 5 participants, for the percentile.
  The API does not return it.

## The percentile

It starts from an assumption and moves to the data (`src/prior.ts`):

- Assumption: the median is 5.0 billion tokens in 30 days, the spread 0.8 decades
  (log-normal). It comes from public leaderboards of late 2026, that is, from people who
  like to share their usage, and it ages. Look at it again every few months.
- Fewer than 20 participants: the assumption alone (`basis: "prior"`).
- From 20 on: `(30 × assumption + n × data) / (30 + n)` (`"blend"`, from 500 on `"empirical"`).
- `low` and `high` show roughly how wrong it can be: the assumed median moved by half a
  decade each way, and the 95 % interval of the data.

## Limits of this design

- There are no accounts. Anyone can take part, also with made-up numbers or several times,
  so the statistics are practically public and can be shifted by somebody who tries.
- A participant who stops sending stays in the figures for up to 400 days.
- One install can make up most of a model's row, whatever the number of participants. The
  row can then be close to that install's own number, but does not say whose it is.
- Requests are limited per client network (`src/ratelimit.ts`). Cloudflare counts per location
  and only approximately.

## Work on it

Node 22 or later and pnpm. Everything here runs locally; no Cloudflare account is needed.

```sh
(cd ../token-usage-report/dev && pnpm install && pnpm build)   # once: the site is made from the report
pnpm install
pnpm site && pnpm db:migrate:local && pnpm dev    # http://localhost:8787
pnpm check                           # types, tests, and one walk through the real Worker
```

`src/index.ts` routes · `validate.ts` input · `stats.ts` all SQL and the daily job ·
`percentile.ts`, `prior.ts` the estimate · `coarse.ts` rounding · `normalize.ts`,
`names.ts` model names · `ratelimit.ts` · `http.ts` answers and CORS
