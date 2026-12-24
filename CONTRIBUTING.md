# Contributing

Issues and pull requests in Korean or English are fine.

## Set up

Node.js 22 or newer, pnpm, and Google Chrome (for the browser tests).

```bash
# the script that counts tokens
cd token-usage-report && node --test scripts/tests/*.test.mjs

# the 3D report
cd dev && pnpm install && pnpm test && pnpm fixtures
node build.mjs            # writes ../assets/template.html
open out/medium.html      # a report with made-up data

# the server
cd ../../token-usage-ranking && pnpm install && pnpm check    # after a build of the report
```

The server runs locally without a Cloudflare account.

## Good first pull requests

- **A translation.** The strings are in `token-usage-report/dev/src/i18n/<language>/`. Most of the 14 languages have not been read by a native speaker yet, so every correction helps.
- **An agent.** Most agents come from [ccusage](https://github.com/ccusage/ccusage). Others are read by one file each in `token-usage-report/scripts/sources/`.
- **A model name.** The server knows public model names from `token-usage-ranking/src/names.ts`; unknown ones become `other`.
- **A landmark.** Distances are in `dev/src/data/ladder.js`. Every number needs a source in `dev/SOURCES.md`.

## Rules

- **Never commit real usage data, logs or paths of a computer.** Use the made-up data in `dev/fixtures/`.
- The report sends nothing before the user presses a button. A change that breaks this will not be merged.
- Drawing is deterministic: no `Math.random()` and no clock in scenes. `pnpm test` checks this and other rules.
- All 14 languages must have all strings. While you work, `I18N_DRAFT=1` lets a build pass with missing ones.
- Comments are Korean in the report and English in the server. Follow the file you are in.
