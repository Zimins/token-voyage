# Putting it online

Online since 2026-12-24 at `https://2026tokenworld.lightsoft.dev`: one Worker, one D1 database,
one daily job (03:17 UTC). Run everything in this folder.

## Changing it

```sh
(cd ../token-usage-report/dev && pnpm install && pnpm build)            # after a clone or a change of the report
pnpm install
pnpm check                                                             # builds public/, tests, then the same on a local server
pnpm exec wrangler login                                               # once per computer
pnpm exec wrangler d1 migrations apply token-usage-ranking --remote    # only if there is a new file in migrations/
pnpm exec wrangler deploy
```

For about a minute after a deploy the old version can still answer now and then. Then try it with
a throw-away ID:

```sh
BASE=https://2026tokenworld.lightsoft.dev
ID=$(uuidgen | tr 'A-Z' 'a-z')
curl -sS "$BASE/v1/health"                                                      # {"ok":true}
curl -sS "$BASE/v1/submissions" -d "{\"installId\":\"$ID\",\"models\":[{\"model\":\"gpt-6\",\"tokens\":2}]}"
curl -sS "$BASE/v1/stats" -H "Authorization: Bearer $ID"                        # "tokens":2
curl -sS -w '%{http_code}\n' -X DELETE "$BASE/v1/submissions" -H "Authorization: Bearer $ID"   # 204
curl -sS "$BASE/v1/stats" -H "Authorization: Bearer $ID"                        # not_a_participant
KEY=$(uuidgen | tr 'A-Z' 'a-z')
curl -sS "$BASE/v1/shares" -H "Authorization: Bearer $KEY" -d '{"name":null,"listed":false,"models":[{"model":"gpt-6","tokens":2800000000}]}'   # {"id":"…"}
curl -sS "$BASE/s/<id>?l=ko" | grep -o '<meta property="og:[^>]*>'          # title, text and picture
curl -sS -o /dev/null -w '%{http_code} %{content_type}\n' "$BASE/s/<id>/og.jpg?l=ko"   # 200 image/jpeg
curl -sS -w '%{http_code}\n' -X DELETE "$BASE/v1/shares" -H "Authorization: Bearer $KEY"   # 204, and the page is gone
curl -sSi "$BASE/" -H 'Accept: text/html' -A 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/143.0.0.0 Safari/537.36' | grep -iE 'set-cookie|cloudflareinsights|cdn-cgi'   # nothing
```

- Cloudflare adds its Web Analytics script to pages when that is on for the domain, but only for real browsers. PRIVACY.md
  says there are no visitor analytics, so every HTML answer has `Cache-Control: no-transform`, which stops it.
- Never edit a migration that was applied: add a new file.
- `generatedAt` in the answers must be the date of today or yesterday. If it is older, the daily
  job failed: see the Worker's cron events in the Cloudflare dashboard.
- Do not turn on Workers Logs, traces or Logpush, and do not run `wrangler tail` on the live
  Worker: they show addresses and headers of visitors. PRIVACY.md says that the service itself
  does not store addresses.
- The preview pictures of share links need the paid Workers plan: one picture takes roughly 40 to 170 ms of CPU, the free
  plan allows 10. When `og.jpg` answers with an error, look there first.
- PRIVACY.md says that the recovery history of D1 is 30 days. That is the paid plan; on the
  free plan it is 7. It cannot be turned off.

`pnpm check` packs the skill from `../token-usage-report` into `public/`, and the deploy uploads
that folder. So a new version of the skill or of the page goes online with the same steps. After a
change of the look of the report take new pictures of the scenes for `site/img/` (`token-usage-report/dev/tools/shot.mjs`
with `out/medium.html`), never from a real report. `site/img/og-ko.jpg` and `og-en.jpg` are not screenshots: they stand for
pages that are nobody's, so they show no distance. Make them with `node scripts/og-general.mjs`.
The trips that play on the first screen are clips in `site/hero/`: `node scripts/hero.mjs` renders them with the real app
and invented totals. The page draws the counter itself, from the same `site/hero-path.js`: after a change there make the clips again.

## Setting it up in another account

1. `pnpm exec wrangler d1 create token-usage-ranking`, and put the new `database_id` into
   `wrangler.jsonc`. Put your own address into `routes` there. No DNS record for that name may
   exist yet: Cloudflare makes it.
2. Apply the migrations and deploy, as above.
3. `openssl rand -hex 32 | pnpm exec wrangler secret put RATE_KEY_SECRET` (nobody needs to know the value).
4. Change the address in `scripts/site.mjs` (`BASE`), in `token-usage-report/scripts/report.mjs`
   (`RANKING_URL`), `token-usage-report/dev/src/data/links.js`, `src/index.ts`, README.md and SKILL.md there, and the operator
   and contact in PRIVACY.md and in `token-usage-report/dev/src/ui/panels/rank.js`.
