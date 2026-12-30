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
- **A model name.** The server knows public model names from `token-usage-ranking/src/names.ts`; unknown ones become `other`. The videos and pictures of the report use the same list.
- **A landmark.** Distances are in `dev/src/data/ladder.js`. Every number needs a source in `dev/SOURCES.md`.

## Join the crew

Everyone whose pull request is merged gets a star with their name in the report, in a constellation near the Sun (explore mode, about 3,000 light-years out). It is optional. To take your place, add one line at the end of `token-usage-report/dev/src/data/crew.json`, in the same pull request or in a later one:

```json
{ "github": "your-name", "for": "a few words about what you did" }
```

- The place of a star comes from the order of the list, so please add at the end and leave the others where they are.
- `github` is your user name without `@`. `for` is public, in Korean or English, at most 80 characters.
- One line per person. `pnpm test` checks the list.

The star appears with the next version of the report. Type your GitHub name at the very end of the passport and the report finds your star; the name stays in your browser.

## Rules

- **Never commit real usage data, logs or paths of a computer.** Use the made-up data in `dev/fixtures/`.
- The report sends nothing before the user presses a button. A change that breaks this will not be merged.
- Drawing is deterministic: no `Math.random()` and no clock in scenes. `pnpm test` checks this and other rules.
- All 14 languages must have all strings. While you work, `I18N_DRAFT=1` lets a build pass with missing ones.
- Comments are Korean in the report and English in the server. Follow the file you are in.
