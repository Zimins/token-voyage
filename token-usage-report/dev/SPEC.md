# Token Voyage — product and architecture spec

The report a user gets when they run the `token-usage-report` skill: one offline HTML file
(`assets/template.html` + injected data) that shows how many AI-agent tokens they used, as a
journey that starts at their own computer and zooms out to the galaxy.

This file is the contract between modules. If you need to break it, say so in your report; do not
silently diverge.

## 1. The idea

**Print every token as one line of text: 1 token ≈ 1 cm** (4 characters of 12 pt monospace,
10 characters per inch). The line starts at the user's keyboard and runs straight out. Because a
straight line is tangent to the round Earth, a long enough line leaves the ground and heads into
space. The length of the line is the *reach*.

- `reach (m) = tokens × 0.01`. View scale is `view.log = log10(view radius in metres)`.
- Human-scale users (10^5–10^9 tokens) reach the street, the city, the country.
  Heavy users (10^10–10^11) reach around the Earth and toward the Moon. Record individuals reach
  the Sun's distance. Hyperscalers reach the edge of the solar system in a month. Humanity as a
  whole reaches toward the nearest stars. The galaxy stays ahead of everyone: it is the horizon.
- Everything is drawn as **concentric reach rings on one continuous world centred on the user's
  computer** ("powers of ten"). The user's ring is the hero. Other rings (publicly reported big
  usage: top individuals, companies, the whole industry) give the big comparisons.

Feel: the Tesla 2026 Passport recap, without its branding. One continuous dark 3D world, the
camera tells the story, one number per slide written as a sentence, three beats per stat
(number → rank/record → physical comparison), neon badges that are dark until they ignite, a quiet
progress rail that doubles as the altitude ladder, and a dense summary card at the end that is the
keepsake. Gold is reserved for achievements.

## 2. Modes

| mode | what it is |
|---|---|
| `story` | Default. 9–12 data-conditional slides on a fixed timeline (45 to 60 s on autoplay: every line stays long enough to be read). Previous, Play and Next buttons, swipe / wheel / arrow keys / tap to move, space to play or pause. The hero moment is one unbroken pull-back from the desk to the user's reach. Ends in the summary card. |
| `explore` | Free log-zoom through the same world (wheel, pinch, drag to orbit, rail to jump). Landmarks and big-story rings can be hovered or tapped for facts. |
| `passport` | Stamps for every stage reached (with the date it was reached; the next ones are locked), habit badges, summary card, share as PNG. |
| `data` | The numbers: months, days, agents, models as accessible 2D charts and tables (successor of the classic 2D report). Includes the local model ranking. |
| `rank` | The user's percentile among the people who share their usage, and which models they use. Opt-in, anonymous. See §8. |

Other features: 14 languages (ko, en, ja, zh-Hans, zh-Hant, es, fr, de, pt-BR, ru, vi, id, hi,
ar with RTL), one calendar year per report (2026, see `year` in §4; a payload without `year` gets a period switch), km or miles,
video export of the story (MP4, 16:9 and 9:16), reduced-motion mode, no-WebGL fallback (data mode
only, with a notice).

## 3. Hard rules

1. **One self-contained offline file.** No network requests at all, except the calls of §8
   after explicit consent. No fonts, images or scripts from a URL. `tools/shot.mjs` fails on any
   non-`file:` request.
2. **Deterministic rendering.** Every visual is a pure function of `(frame.time, frame.view, story
   state, data)`. No `Math.random()` at runtime (use `rng(seed)` from `src/util/rng.js`), no
   `Date.now()` / `performance.now()` inside layers or the director (the clock passes time in), no
   state accumulated across frames that changes the picture. The one place that reads the wall clock is
   `src/rank/client.js` (the day on which figures were sent), which draws nothing. Video export renders frame by frame
   by stepping the clock; a frame rendered twice must be identical.
3. **No real usage data in the repo.** Only the synthetic fixtures in `fixtures/`.
4. **Text is never built by concatenating translated fragments.** Every sentence is one message
   with `{placeholders}`; numbers and dates go through `fmt` (src/format.js). Prefer the pattern
   "big figure + caption line" over inline plurals. Text set with `textContent`, never `innerHTML`
   with data.
5. **Privacy.** The page never reads anything but the injected data. Nothing identifies the user:
   no names, paths, project names. The time zone is read locally (to pick a home city on the
   globe) and never leaves the page.
6. **Honest numbers.** Every physical constant comes from `src/data/*.js` with a source string.
   Estimates are labelled as estimates in the UI. A slide with no data is dropped, not shown as
   zero.
7. **Accessibility.** All controls are real buttons with labels, keyboard reachable, visible
   focus. Captions drawn on canvas are mirrored to an `aria-live` region. Colour is never the only
   carrier of identity. `prefers-reduced-motion` (or `#rm=1`) removes camera flights (cuts and
   fades instead) and disables autoplay. Works at 360 px wide and at 4K.
8. **Performance.** 60 fps on an integrated GPU at 1440×900 @2x capped to DPR 2; at most ~200k
   points and ~300 draw calls on screen; nothing allocates per frame.
9. Code comments in Korean, short, only where the code is not obvious. Plain modern JS (ES2022
   modules), no framework, no TypeScript. three.js r188 is the only runtime dependency besides an
   MP4 muxer for export.

## 4. Data in

`window.__REPORT__` (injected at `__REPORT_DATA__`):

```js
{ generatedAt, today: 'YYYY-MM-DD', year?: 'YYYY', claudeCompleteFrom: 'YYYY-MM-DD'|null,
  claudeStats?: { from: 'YYYY-MM-DD', to: 'YYYY-MM-DD', tokens } | null,   // deleted days filled from Claude Code's statistics
  geminiCompleteFrom?: 'YYYY-MM-DD'|null,                                  // Gemini CLI deletes old conversations
  days: { 'YYYY-MM-DD': { <agent>: [ { m: model, i, o, w, r, c, x?, est? } ] } },  // tokens: input, output, cache write, cache read; c = USD; x = unclassified; est = estimated row
  agentInfo?: { <agent>: { family, via: string|null, costPartial?: true } },
  coverage?: [ { id, status: 'partial'|'unavailable', tokens?, from?: 'YYYY-MM', to?: 'YYYY-MM' } ],
  sources?: [ { id, status: 'ok'|'skipped'|'error', reason?, ms } ],
  ranking?: { url: 'https://…' | '' } }
```

`year` and the last four fields are written by `scripts/report.mjs` and every one of them may be missing (an
older payload, a hand-made one): code that reads them must work without them.

- `year`: the report covers this calendar year only. `scripts/report.mjs` writes `REPORT_YEAR` ('2026')
  and puts only that year's dates in `days`; the history file on disk keeps every year. With `year`
  the app has one period (`app.periods` = `[year]`): no period switch, months never run past December,
  and the 30 days of §8 end on 31 December at the latest, even when `today` is in a later year.
  Without it the periods are `'all'` and each year in the data (the `huge` fixture).
- `agentInfo`: one entry per agent key that appears in `days`. `family` is the underlying tool
  (`claude`, `codex`, `pi`, …) and `via` the route it ran through (`cowork`, `multica`,
  `paperclip`, `stats` for rows filled from statistics, or `null` when the tool was used directly): `claude-cowork` is
  `{ family: 'claude', via: 'cowork' }`. `costPartial: true` means some of this agent's rows have
  tokens but no cost (the source records no price), so its cost is a lower bound. Agents stay
  separate rows in the data panel (shown as the tool's name with the route, e.g. "Claude ·
  Cowork").
- `coverage`: tools found on this computer whose usage is **not** in `days` and not in any total.
  `partial` = only a lower bound could be read locally (`tokens`, between the months `from` and
  `to`); `unavailable` = the tool keeps no token counts on disk. Ids seen so far: `cursor`,
  `grok-bot`, `antigravity`, `windsurf`, `copilot-chat`, `devin`, `kiro`.
- `sources`: what the collector tried, in order: `ccusage` (Claude Code, Codex, Gemini, Grok
  Build, Pi, OpenCode and the other CLIs), `claude-cowork`, `multica-codex`, `multica-db`,
  `aside`, `paperclip`, `cursor`, `claude-stats` (§6), `unmeasured`. `skipped` reasons: `not-found`, `no-data`,
  `no-dump`, `no-pg-restore`, `no-sqlite`, `no-symlink`, `needs-ccusage`, `volume-offline`,
  `excluded`; `error` means the source failed and its numbers are missing from this report.
- The fixtures carry all four fields (`huge` has agents with a `via`, a `costPartial` agent and a
  failed source; `tiny` has none of the optional tools).

`buildModel(payload, { from?, to? })` in `src/model.js` turns it into the model (see the file:
`days`, `months`, `agents`, `models`, `totals`, `records`, `dateReached(amount)`,
`cumulativeOn(date)`). `makeFormat(locale, { distance: 'km'|'mi' })` in `src/format.js` formats
numbers, units, durations and dates per locale.

## 5. Architecture

```
src/
  main.js            boot: data → model → language → app → modules (fixed order)
  app.js             the app object and its tiny store / event bus
  model.js format.js i18n.js journey.js
  util/              rng.js, ease.js, dom.js (el(), on()), color.js
  data/              ladder.js stories.js facts.js prior.js geo.js landmask.js   (constants + sources)
  engine/            clock.js renderer.js rig.js layers.js labels.js overlay.js
  scene/             backdrop.js reach.js desk.js home.js street.js city.js region.js
                     earth.js moon.js solar.js stars.js galaxy.js cosmos.js
  story/             timeline.js director.js captions.js countup.js
  ui/                shell.js rail.js explore.js settings.js export.js share.js
                     panels/data.js panels/passport.js panels/rank.js
  passport/          stamps.js badges.js
  rank/              client.js payload.js
  export/            video.js
  i18n/<lang>/<module>.json     one file per module and language, keys "<module>.<name>"
  styles/<module>.css           concatenated by the build in a fixed order
```

`main.js` statically imports every module, so a module author only edits their own files.
Each UI / story module exports `init(app)`; each scene module exports `createLayer(app)`.

### 5.1 `app`

```js
app = {
  payload, model, journey,          // model and journey are rebuilt when the period changes
  lang, t, fmt,                     // current language, t(key, vars), formatter
  settings,                         // store: get(key), set(key, value), subscribe(key, fn); persisted to localStorage when available
                                    // keys: lang, period ('all'|'2026'…), distance ('km'|'mi'), mode, autoplay, quality ('auto'|'low'|'high'), reducedMotion
  bus,                              // on(event, fn), emit(event, data): 'lang', 'period', 'mode', 'resize', 'frame', 'story:slide', 'view'
  engine,                           // §5.2
  director,                         // §6
  ui: { openPanel(id), closePanel(), toast(text), announce(text) },
  params,                           // parsed URL hash (see §9)
}
```

### 5.2 Engine

- **Coordinates.** Origin = the user's computer. `+Y` = local up. The token line runs along `+X`
  (tangent to the ground). Ground = the `XZ` plane. Scene units: the view radius maps to 1 unit.
- **View.** `view = { log, radius }`, `log ∈ [-0.5, 26.7]`. The engine owns it; set with
  `engine.setView(log, { animate })`.
- **Clock.** `engine.clock.time` in seconds. Real time on screen; stepped by the exporter.
  `engine.renderFrame(time)` draws one complete frame synchronously (WebGL canvas, then the 2D
  overlay canvas) and is what both the animation loop and the exporter call.
- **Layers.** A layer is one scale of the world, built once in its own units:

```js
export function createLayer(app) {
  return {
    id: 'city',
    unitLog: 3,                      // 1 local unit = 10^3 m
    range: [2.6, 3.2, 4.6, 5.0],     // view.log: fade-in start, full from, full until, fade-out end
    object,                          // THREE.Object3D in local units, origin = the computer
    update(frame) {},                // frame = { time, view, opacity (0..1), story, quality, dpr, size:{w,h} }
    labels(frame) { return [] },     // [{ id, pos:[x,y,z] (local), text, kind:'place'|'stage'|'story'|'you', priority }]
    dispose() {},
  }
}
```

  The manager sets `object.scale = 10^(unitLog - view.log)`, hides the layer outside its range,
  and passes `opacity`. Register materials with `engine.layers.fade(material)` so the manager can
  drive their opacity (all materials transparent, depthWrite chosen per material). A layer must
  look right for any `view.log` inside its range, not only at story keyframes, and must not assume
  another layer is present. Keep float precision in mind: do not place geometry at coordinates
  larger than ~10^4 local units.
- **Camera rig.** Perspective camera. `rig.pose(view.log)` interpolates keyframes
  `{ log, yaw, pitch, dist, target }` so each scale has its own camera angle (desk: close
  three-quarter view; city: high oblique; Earth: horizon with curvature; solar system: tilted
  top-down; galaxy: tilted disc). Explore mode adds user orbit offsets; the director can override.
- **Labels and captions.** Drawn on the 2D overlay canvas (`engine.overlay.ctx`, device-pixel
  sized), never as DOM, so that screen and video are the same pixels. `engine.labels` projects
  layer labels, resolves collisions by priority, and draws them. UI chrome (buttons, panels,
  dialogs) is DOM and is not part of the video.
- **Quality.** `quality` is `'low'` or `'high'` (auto-picked from a short benchmark + DPR, or
  forced). Low = fewer points, no glow sprites.

### 5.3 The world (who draws what)

| layer | view.log range (m) | content |
|---|---|---|
| backdrop | all | sky → dusk → star field → deep field; a function of view.log |
| reach | all | the token line (glowing ribbon of glyph marks along +X), the user's reach ring (XZ plane) with its frontier marker, big-story rings, stage tick rings |
| desk | -0.5 … 1 | desk, laptop with a lit screen, keyboard, mug, lamp; the line leaves the screen |
| home | 0.5 … 1.7 | room, walls as translucent shells, the house, the front door, a garden |
| street | 1.5 … 3.2 | neighbouring houses, street, trees, street lights, a park |
| city | 2.8 … 4.8 | blocks, a downtown cluster, river, bridges, roads as light trails; night lights |
| region | 4.4 … 6.2 | the country around the city: coastline hint from the land mask, city lights, the curve of the Earth beginning |
| earth | 5.6 … 8.4 | the globe: dotted land from the land mask, night-side city lights, thin atmosphere; the line leaving tangentially; ISS and geostationary orbits |
| moon | 7.8 … 9.5 | Moon's orbit and the Moon, Earth as a small globe |
| solar | 9 … 13.6 | Sun, planets and orbits (Sun at -X, 1 AU away; the line runs anti-sunward past Mars, Jupiter … Neptune), Kuiper belt, heliopause |
| stars | 13.2 … 19 | Oort cloud shell, the nearest stars at their real relative positions, named bright stars |
| galaxy | 18.5 … 22 | the Milky Way as a particle disc with arms and bulge, "you are here" |
| cosmos | 21.5 … 26.7 | Local Group, galaxy clusters as a cosmic web, the edge of the observable universe |

The user's home position on the globe comes from `src/data/geo.js`: time zone → city
`{ lat, lon, countryCode }`, falling back to the selected language's default country. The globe is
rotated so that this point is at the origin with local east along `+X`.

Look: near-black stage; warm amber for human lights; the token line and the user's ring in
electric cyan-white; big-story rings in a muted violet; agents keep the categorical palette from
`src/util/color.js`; gold only for achievements. No textures loaded from files: everything is
procedural or generated at build time into `src/data/`.

## 6. Journey and story

`src/journey.js` (pure, tested):

```js
makeJourney(model, { locale }) → {
  metresPerToken, reach: { tokens, m, log },
  stages,                 // ladder entries: { id, m, log, group, reached: bool, date: 'YYYY-MM-DD'|null, tokens }
  current, next,          // last stage reached, first not reached; progress 0..1 between them (in log space)
  rings,                  // big stories: { id, tokens, m, log, kind, asOf }
  at(tokens) → { m, log }, tokensFor(m),
  books: { words, novels, readingSeconds, … },   // the text metaphors, from data/facts.js
}
```

`src/story/timeline.js` builds the slide list from the model (data-conditional), each slide:
`{ id, start, duration, camera: { fromLog, toLog, ease, poseOverride? }, lines: [ caption lines ],
events: [ { at, type: 'stamp'|'tag'|'ring', … } ] }`. No line leaves before it has
appeared and been read (`readTime`: 20 characters a second, 12 for Korean, Chinese and Japanese), which sets
the length of most slides. `director.state(time)` is a pure function
returning what to draw. Slides, in order (dropped when their data is missing):

1. `intro` — title, period, "print every token as one line: 1 token ≈ 1 cm". Desk.
2. `total` — the total rolls up (odometer digits).
3. `zoom` — the hero pull-back from the desk to the reach. It slows down at the stops it passes
   (`glide`) and lands softly. Stage ticks pass on the rail, stamps ignite with their dates.
4. `here` — where the line ends: nearest landmark, progress to the next one.
5. `books` — the same tokens as text: novels, reading time ("if every token were English prose").
6. `model` — the top model and its share; top five.
7. `agents` — agents and their share (only with ≥ 2 agents).
8. `records` — busiest day, longest streak.
9. `rank` — percentile, only when ranking data exists (§8).
10. `beyond` — keep pulling back past at most three big-story rings (the largest one passed, the next
    one ahead, the largest of all), each with its amount and how many times the user's line it is, next
    to the user's own row at 1×. Each ring lights while it is on screen. Then the sentence gives way to
    the horizon no line has reached, the width of the Milky Way.
11. `summary` — pull back to the edge of the universe and show the summary card. In a wide stage the
    card stands beside the sentence; in a tall one the sentence gives way and the card takes the stage,
    as at the end of the video.

**What the numbers may claim.** A total is "at least" when records may be missing (`model.lowerBound`:
Claude Code or Gemini CLI deleted old logs, a source is partial or unavailable, or a source failed), in the story, the
passport, the card and its alternative text. When the period holds days filled from Claude Code's statistics
(`model.approximate`), the total is "about" instead, never "at least", and the story, the card and the data
screen say that it may be inaccurate: the statistics can count more than was really used.
Filled rows have the agent key `claude-stats` (family `claude`, via `stats`). `scripts/lib/claude-stats.mjs`
does the filling:

- **Source.** `stats-cache.json` in each Claude config folder. A day's value per model is the file's own daily
  number `n`; the four token kinds are estimated from the model's all-time split (`modelUsage`). What `n` means
  depends on the file. Older files: input + output, so the all-time split is scaled by `n` over the all-time
  input + output (or the sum of the daily values, if larger). `dailyModelTokensVersion` 5 and later: all four
  kinds, so `n` is only split by their ratio. A record with the same date, model and `n` in two files is a
  copied folder and counts once; otherwise the files are summed.
- **The rewrite.** Claude Code that uses the newer format rebuilds an older file's daily values from the
  transcripts still on disk, so days already deleted drop out of them for good (they remain only in the
  undated all-time totals, which are not used). Values read before that survive in the history file.
- **History.** `history-v2.json` keeps the records as read (`stats: {date: [{m, n, i, o, w, r, whole?}]}`),
  apart from the counted days. A saved record is replaced by the file's unless it is gone from the file or
  has become smaller: `n` is compared between records of one format, the sum of the four kinds across formats.
  It also keeps, for every run that read Claude logs, one entry per config folder,
  `runs: [{dir, day, from}]` (`dir` relative to the home folder): on `day` that folder's logs from `from` on
  were there in full. `from` is the later of `day - retention + 1`, with the folder's own retention period
  (the oldest day of that period may already be partly deleted), and the date of the oldest transcript still
  in the folder (so a period raised afterwards does not claim logs that were already deleted); a folder with
  no transcript left counts at most 30 days. A later change never rewrites an earlier run. A history from
  before `runs` existed gets entries once, only for what is known: the retention window (at most 30 days) of
  its first run and of the last time it was written. Whatever ran in between is unknown and not counted as
  read, because topping a day up is better than losing it.
- **Which days.** Never a day within the last 30 (or the retention period, if shorter). A day with nothing
  counted is filled. A day with something counted is filled unless every config folder was read for it
  (`from <= date < day`): folders in the entries that still exist, seen from this shell or not.
  `--no-history` and `--skip claude-stats` fill nothing.
- **How much.** The statistics' total for the day minus what was counted, shared among the models in
  proportion to what each is missing. Filled rows are computed again on every run.
- **Where they do not go.** The 30-day ranking submission leaves them out (§8), and the rank screen says so
  when those 30 days hold nothing else. A share link carries them inside the model totals: the link dialog
  (before the first upload and before an update), and the email from it, say that the total may be
  inaccurate. The server stores only a name, model names and tokens, so every shared page says it may be
  inaccurate (`story.note.shared`): on the story's total slide, in the plain page without 3D, and in the
  email sent from it.

A date from the first filled day on is "around <date>" (`dateAbout`). Otherwise a stop's date is "by <date>"
when the beginning of the history may be missing (`historyIncomplete`: Claude Code or Gemini CLI), and
"on <date>" only when it is complete. A ring built on
self-submitted, estimated, derived or forecast figures says so in its name.

Captions: 1–3 lines per slide, each line one style (`context` grey, `hero` white and large,
`note` small grey, `gold`). Lines wrap with `Intl.Segmenter`; RTL uses `ctx.direction`. Safe
areas for 16:9 and 9:16.

## 7. Passport

Stamps: one per ladder stage, neon-tube style (dark until reached), with the date reached; the
next unreached stage shows its name and what is missing, later ones show only their distance. Badges: habit and
record rules in `src/passport/badges.js` (pure, tested): first token, streak, active days, months,
weekends, busiest day, output as novels, cache share, models, agents, anniversary, and the usage
rank. Golden variants only from real ranking data: `basis` `blend` or `empirical` with the whole band
inside the top 10 % (`rankIsGold`, used by the badge and by the summary card). The summary card and `share.js` render the same card to a PNG
(1080×1350 and 1080×1920) with no identifying data.

## 8. Ranking (opt-in)

Anyone in the world may take part, but the page never says "worldwide" or "of all developers": the
comparison is with **the people who chose to share their usage**.

Server: `../../token-usage-ranking` (Cloudflare Workers + D1), deployed at
https://2026tokenworld.lightsoft.dev. Its `CLIENT.md` and `PRIVACY.md` (version 7) are the source of
truth for the protocol and for every fact on the consent screen. It stores one row per participant and
model (SHA-256 of a random id, model name, tokens, day of the last update) and nothing else.

- **Sent**: `{ installId, models: [{ model, tokens }] }` for the 30 days up to the report's date, at most 50
  models (the smallest are added up as `other`). `est` rows are left out, and so are the rows filled from
  Claude Code's statistics (§6): they can count more than was used. No tool names, days, months,
  costs, token kinds, version or time zone.
- **Usage leaves the computer only on a click made for this report**, with the whole JSON open on the
  same screen above the button. Opening a report sends nothing, also in a browser that joined before.
  A browser that joined before asks for its stored place when the **rank screen** is opened (`GET`,
  no figures), and has a separate button to replace the stored figures by those of this report.
- **A place is shown as this report's only when it is**: local HTML files share their storage in Chrome,
  so the report on screen can be a colleague's or an old one. If the stored 30-day total is not the total of
  this report, story, card and badges show no place, and the rank screen says whose place it is.
- **One install id per browser**, also with several tabs. After a withdrawal in one tab no other tab
  sends anything under that id; joining again makes a new id.
- **"Deleted" is said only after the server's 204.** Until then the id is kept, nothing else is sent,
  and opening the report again finishes the deletion first.
- **Model names are cleaned before they are shown and sent** (`cleanModel` in `rank/payload.js`): paths,
  addresses, e-mail addresses, fine-tunes, cloud resource names, deployments and names with words such as
  "internal" become `other`. That cannot catch every name, and the consent screen says so.
- The consent screen states the facts of PRIVACY.md: what is sent, the four stored columns, the IP address
  and Cloudflare's 32 days of traffic records, deletion (withdrawal, 400 days, 30 days of recovery history,
  a lost id), that the place is an estimate, and the operator (Lightsoft, contact@lightsoft.dev). **These are
  facts about that one service**: a build that points `ranking.url` at another server has to change them,
  and a new version of PRIVACY.md means checking `rank.intro.*` again (`tools/rank.test.mjs` pins them).
- Shown afterwards: "top X %" with its band and basis (`prior` = an assumption from public figures, `blend`,
  `empirical`), the number of participants, the split by model. No tools, no totals of everybody.
- `#rank=mock` uses built-in mock stats and never touches the network or the storage.

## 9. URL hash parameters (for tests, screenshots and deep links)

`#lang=ko&mode=explore&log=7.2&slide=zoom&st=12.5&freeze=1&period=2026&panel=data&rm=1&q=low&rank=mock&size=portrait`

`freeze=1`: no autoplay and no animation loop; render exactly the state given by `slide` / `st`
(story time, seconds) or `log`, then set `document.documentElement.dataset.ready = '1'`.
`window.__voyage` exposes `{ app, renderFrame(time), storyDuration }` for tools.

## 10. Build and verify

```bash
node build.mjs                                   # → ../assets/template.html
node build.mjs --data fixtures/medium.json --out out/medium.html
node tools/shot.mjs out/medium.html out/a.png --size 1440x900 --hash "mode=explore&log=7&freeze=1" --log
node --test tools/*.test.mjs
```

`tools/shot.mjs` drives headless Chrome on the real GPU and exits non-zero on console errors,
page errors, failed requests or any non-`file:` request. Look at the PNG you produce (Read tool):
a screenshot that was not looked at is not a check. Fixtures: `tiny` (42 k tokens, one day),
`small`, `medium` (2.8 B), `huge` (10 T). Every feature must behave for all four.

## Appendix: as built

What the engine skeleton provides, as the code stands. **Where this appendix and the sections
above disagree, the appendix and the code are right.** Everything a module author needs is here
or in the header comment of the file named. Places where the body is superseded:

| Body | Now |
|---|---|
| §3.8 "nothing allocates per frame" | Own code creates no objects, arrays, strings or closures per frame; the measured total has a budget (A.3) |
| §5 file list | plus `engine/engine.js input.js quality.js`, `scene/kit.js`, `data/world.js`, generated `i18n/tables.gen.js` |
| §5.1 `app.ui`, bus event list | A.2 and A.9: `registerPanel`, `panelOpen`, more events, guarded handlers |
| §5.2 "renderFrame is what the exporter calls" | the exporter loop is `director.seek(t)`, then `engine.renderFrame(t)`, then copy both canvases in the same task (A.8) |
| §5.2 layer shape, `frame` | A.3 and A.4: `poses`, `animated`, more `frame` fields, `frame.story` is `null` outside story mode |
| §5.2 "Quality … from a short benchmark" | a monitor that runs for the whole session (A.3) |
| §5.3 ranges of `stars` and `galaxy` | `stars` 13.2 … 19.6, `galaxy` 18.5 … 22 with full opacity from 18.9 (A.6) |
| §6 `director.state(time)`, `events` | `state(time, out)` fills a caller-owned object; `state.events` are the active events (A.8) |
| §6 `makeJourney` | A.7: `neutral`, `measure`, `estimate`, `digits`, `url`, ring `basis` / `period`, city pairs as `variants` |
| §8 what the page shows | every screen but the rank screen reads only `app.rank.stats`: `null` without consent and for a report whose figures were not sent (A.10) |
| §10 "exits non-zero on console errors" | console **warnings** fail the tools too (A.13) |

### A.1 Files, boot order, ownership

`main.js` imports every module statically and calls, in this order: scene `createLayer`
(backdrop, desk, home, street, city, region, earth, moon, solar, stars, galaxy, cosmos, reach),
then `init(app)` of rank/client, rank/payload, passport/stamps, passport/badges, export/video,
story/director, story/timeline, story/countup, ui/shell, story/captions, ui/rail, ui/explore,
ui/settings, ui/export, ui/share, ui/panels/data, ui/panels/passport, ui/panels/rank. `init` is
optional. Each `createLayer`, each `init`, each step of applying the URL hash and the first frame
are guarded separately: a failure is logged as `[layer scene/<id>]`, `[init <module>]` or
`[boot <step>]` and the rest still boots; `window.__voyage` and `data-ready` are always set.

The modules have been built and merged. The table says who owned what while they were built in
parallel, and is the place to look up which module a file belongs to. When work is split again the
same rule applies: **every file has one owner or is frozen**, work is merged by copying files, so
edit only files in your rows. If your assignment spans several rows you own all of them.

| Owner | Files |
|---|---|
| scene `<id>` (desk, home, street, city, region, earth, moon, solar, stars, galaxy, cosmos) | `src/scene/<id>.js`, private helpers `src/scene/<id>.*.js`, `src/i18n/*/<id>.json`, `tools/<id>.test.mjs` |
| earth (also) | `src/data/geo.js`, `src/data/landmask.js`, `tools/geo.test.mjs landmask.mjs` |
| data values | `src/data/ladder.js stories.js facts.js world.js`, `src/i18n/*/journey.json`, `tools/worlddata.test.mjs worlddata.sources.mjs` |
| story | `src/story/timeline.js captions.js countup.js`, `src/i18n/*/story.json`, `src/styles/story.css`, `tools/story.test.mjs` |
| explore | `src/ui/explore.js explore.menu.js explore.scale.js rail.js`, `src/data/paces.js`, `src/i18n/*/explore.json rail.json`, `src/styles/explore.css rail.css`, `tools/explore.test.mjs` |
| settings | `src/ui/settings.js`, `src/i18n/*/settings.json`, `src/styles/settings.css` |
| data | `src/ui/panels/data.js data.*.js`, `src/i18n/*/data.json`, `src/styles/data.css`, `tools/data.test.mjs` |
| passport | `src/passport/*`, `src/ui/panels/passport.js`, `src/i18n/*/passport.json`, `src/styles/passport.css`, `tools/passport.test.mjs` |
| rank | `src/rank/client.js payload.js view.js`, `src/ui/panels/rank.js`, `src/data/prior.js`, `src/i18n/*/rank.json`, `src/styles/rank.css`, `tools/rank.test.mjs rank.e2e.mjs rank.shots.mjs` |
| export | `src/export/video.js encode.js mp4.js`, `src/ui/export.js`, `src/i18n/*/export.json`, `src/styles/export.css`, `tools/export.test.mjs export.e2e.mjs`, `THIRD_PARTY_NOTICES.txt` |
| share | `src/ui/share.js share.card.js share.draw.js`, `src/i18n/*/share.json`, `src/styles/share.css`, `tools/share.test.mjs` |
| **frozen** (engine lead) | `src/main.js app.js model.js format.js i18n.js journey.js index.html`, `src/util/*`, `src/engine/*`, `src/scene/kit.js backdrop.js reach.js`, `src/data/world.js tools.js`, `src/story/director.js`, `src/ui/shell.js`, `src/styles/base.css shell.css panels.css`, `src/i18n/*/shell.json format.json reach.json`, `build.mjs`, `package.json`, `pnpm-lock.yaml`, every other file in `tools/`, `fixtures/*`, `SPEC.md`, `README.md` |

A new module may add its own files: `src/<area>/<name>.js` imported from a file you own,
`src/styles/<module>.css` (picked up automatically, after the listed ones), and
`src/i18n/<lang>/<module>.json`. **If you need a change in a frozen file** (a new icon, a kit
helper, a camera pose you cannot express with `layer.poses`, a dependency, a new bus event), do
not edit it: describe the change in your report and the integrator applies it. The extension
points exist so that this is rare: `layer.poses` (A.4), private helpers next to your layer,
`icon()` with a path string (A.9), `--hash` cases for the determinism tool (A.13).

### A.2 `app` (`src/app.js`)

```js
createApp({ payload, params, env: { storage, languages, timeZone, systemReducedMotion, region } }) → app
app = {
  version, payload, params, periods,       // periods: [payload.year], or ['all', '2026', '2025', …] from the data; [0] is the widest and the default
  model, journey,                          // replaced on 'period' (journey also on 'lang'): read them from app each time
  lang,                                    // { code, intl, name, dir, table }; replaced on 'lang'
  t, fmt,                                  // STABLE: the same function / object for the whole session
  home,                                    // { zone, city, lat, lon, countryCode, source, guessed } from data/geo.js
  settings, bus, engine, director, ui,     // ui: A.9
  rank,                                    // set by rank/client.js (A.10)
  dom,                                     // { stage, gl, overlay, ui, live } elements, set by main.js
  frozen, hasData, reducedMotion,          // reducedMotion: the setting if true/false, else the system preference
}
settings.get(key) · set(key, value, { persist = true }) · subscribe(key | '*', fn(value, old, key)) → off()
settings.all() · settings.persistent       // false when localStorage is unavailable (values live in memory)
bus.on(event, fn) → off() · bus.emit(event, data)
```

- `app.t(key, vars)` and `app.t.has(key)` always answer in the current language, and `app.fmt`
  always formats for the current language and unit, so `const { t, fmt } = app` in `init` is
  safe. Do not detach a single method (`const { distance } = app.fmt` goes stale).
- Settings keys: `lang`, `period` (`'all'` or a year), `distance` (`'km'|'mi'`), `mode`,
  `autoplay`, `quality` (`'auto'|'low'|'high'`), `reducedMotion` (`null` = follow the system).
  Persisted to localStorage (`token-voyage:settings:v1`): `lang`, `distance`, `autoplay`,
  `quality`, `reducedMotion`. `mode`, `period` and anything from the URL hash are not persisted.
  `distance` defaults to `mi` for regions US, GB, LR, MM, else `km`.
- **Handlers are isolated.** A bus handler or settings subscriber that throws does not stop the
  others or the frame. The error is logged once per function as `[bus <event> · <module>]` or
  `[settings <key> · <module>]` (the module whose `init`/`createLayer` registered it).
- `app.ui` works before the shell exists: `registerPanel` calls made by earlier modules are
  queued and registered when the shell starts. `openPanel`, `toast` and `announce` before that
  point do nothing and log a warning. The functions on `app.ui` never change, so a reference
  kept at `init` stays valid.

Bus events:

| event | payload | when |
|---|---|---|
| `lang` | `app.lang` | language or distance unit changed: redraw all text |
| `period` | `'all'` or a year | `app.model` and `app.journey` are already rebuilt |
| `mode` | `{ mode, from }` | mode changed; also once at boot with `from: null` |
| `settings` | `{ key, value, old }` | any setting changed (also when the system reduced-motion preference changes) |
| `resize` | `{ w, h, dpr }` | stage size in CSS px and the capped DPR |
| `frame` | `frame` | after every frame that was actually drawn (not emitted while idle, covered, or without WebGL) |
| `view` | `{ log, radius }` | after a frame in which `view.log` changed |
| `story:slide` | `{ index, id, slide, count }` | the current slide changed |
| `story:play` | `boolean` | playing state changed |
| `panel` | `{ id }` (`null` = none) | the top-most open panel changed |
| `quality` | `'low'` | the frame monitor lowered the quality |
| `context` | `{ lost }` | the WebGL context was lost or restored |
| `rank` | `{ status, consented, stats }` | ranking state changed (A.10) |

Global state for CSS is on `<html>`: `data-mode`, `data-panel` (top-most panel id, absent when
none), `data-webgl` (`1|0`), `data-rm` (`1|0`, the effective reduced-motion setting),
`data-ready`, `dir`, `lang`.

### A.3 Engine (`src/engine/`)

```js
engine = {
  ok, reason, gpu,                         // ok false = no WebGL2: the DOM UI still boots, in a panel mode (A.9)
  clock,                                   // { time, dt, stepped, tick(nowMs), idle(nowMs), step(dt), set(time), setStepped(on) }
  view,                                    // { log, radius }
  frame, rig, layers, labels, overlay,
  renderer, scene, camera,                 // THREE.WebGLRenderer, Scene, PerspectiveCamera (fov 36)
  quality, size, pixel, dpr,               // size { w, h } CSS px · pixel { w, h } device px of BOTH canvases · dpr capped at 2 (high) or 1.5 (low)
  sceneMode, running, covered, contextLost, disposed, fixedSize,
  renderFrame(time?),                      // one synchronous frame; a number sets clock.time first
  setView(log, { animate = false, duration } = {}),
  zoomBy(deltaLog, { immediate = false } = {}),   // positive = further out; clamped to [-0.5, 26.7]
  start(), stop(),
  requestRender(),                         // "the picture is stale": draw on the next display refresh
  resize(),                                // re-measure and draw at once
  setCovered(bool),                        // the shell reports that a full panel hides the stage
  setFixedSize({ w, h, dpr = 1, safe? } | null),  // exporter (A.8)
  dispose(),
}
frame = { time, view, opacity, story, quality, dpr, size: { w, h }, camera, pose, mode }
```

- `frame` is one reused object. `frame.size` is CSS px. `frame.mode` is `'story'` or
  `'explore'` (in a panel mode it keeps the last scene mode). **`frame.story` is the director
  state in story mode and `null` in every other mode**: write `frame.story?.…`. `frame.opacity`
  is the layer's own opacity inside that layer's `update(frame)` and `labels(frame)`.
- A frame: story state (story mode) or zoom animation (explore) → rig → `layers.update` → WebGL
  render → labels collected → overlay passes → `view` and `frame` events. In story mode the
  director owns `view.log`. `renderFrame` ignores re-entrant calls (a handler calling it during a
  frame) and replaces a frame scheduled by `requestRender`.
- **The loop draws only when something can change**: a pending `requestRender`, a camera move, a
  playing story, or (explore mode only) a visible layer that reports `animated`. A paused story,
  a stage covered by a full panel, a hidden tab and a lost context draw nothing, and the clock
  does not advance meanwhile. **If your code changes anything the picture depends on outside
  `update(frame)`** (a bus handler that rebuilds geometry, a hover state, a toggle), **call
  `app.engine.requestRender()`**. Do not call it from `frame` or `view` handlers.
- Reduced motion: `setView({ animate })` and `zoomBy` jump instead of gliding.
- Resizing: a `ResizeObserver` on the stage, a `devicePixelRatio` check on every display refresh
  and a resolution media query all end in `resize()`, which redraws in the same task, so no
  blank frame is shown. The two canvases always have the same pixel size (`engine.pixel`).
- Quality: `'auto'` starts high (low at once on a software renderer) and a monitor
  (`engine/quality.js`) watches intervals between consecutively drawn frames for the whole
  session: batches of 50, intervals over 100 ms and the first 10 after start/resize/tab return
  are dropped, and two consecutive batches whose 75th percentile is over 26 ms switch to low
  (`quality` event). It never switches back up. No monitor when frozen or when the setting is
  `low`/`high`. Only backdrop reads `frame.quality` so far.
- Context loss: `engine.contextLost` is true between `context { lost: true }` and
  `{ lost: false }`; `renderFrame` draws nothing and emits no `frame` meanwhile, and a frame is
  drawn automatically after restore (also when frozen or stopped).
- `dispose()` stops the loop, removes every listener and observer the engine added, disposes
  layers (their `dispose()`, then geometries, materials and textures under `layer.object`) and
  the renderer. Afterwards every engine method is a no-op.
- `rig`: `pose(log, out?)`, `apply(log, aspect, override, orbit)`, `orbit(dyaw, dpitch)`,
  `resetOrbit()`, `setPoses(owner, poses, range)`, `keys`, `user`, `current`. Default keyframes
  are `POSE_KEYS` in `rig.js`, one or two per layer, joined with smootherstep. User orbit: yaw
  ±1.6 rad; pitch is limited so that pose pitch + user pitch stays in [0.06, 1.48] and stops
  exactly at the limit. In portrait the camera backs off so a ring of radius 1 fits the width.
- Explore input (`input.js`): wheel and pinch zoom in log space about the origin, drag orbits,
  `+` `-` zoom (Shift = one decade), arrows orbit, `0` returns to the reach, double click resets
  the orbit. Explore mode only; the keys are off while a panel is open or a field has focus.
- **The scene is unlit.** There are no lights and none may be added: a `Light` found in a layer's
  object is removed with an error, and `tools/rules.test.mjs` rejects `*Light` and lit materials
  (`MeshStandard/Lambert/Phong/Physical/Toon/Matcap`). Use the kit materials (A.5);
  `shadedMaterial` gives form from one fixed light direction.
- Allocation budget (`tools/contract.mjs`, `allocations`): bytes allocated per `renderFrame` on
  the medium fixture at 1440×900, sampling heap profiler including collected objects, after a
  warm-up (four passes of the story, so that V8 has compiled every layer): explore still ≤ 3072,
  explore zooming ≤ 6144, story ≤ 5632. Measured now: about 2500 / 4300 / 4300. What remains is three.js (render-list sort,
  uniform upload), boxed numbers, and the scale read-out text while the view moves. In
  `update`, `labels` and overlay passes do not create objects, arrays, closures or strings:
  mutate what you built in `createLayer`; rebuild text only on `lang` / `period`.

### A.4 Layer contract

```js
export function createLayer(app) {
  return {
    id: 'city',                      // unique; also the owner name in error messages
    unitLog: 3,                      // 1 local unit = 10^3 m. null = view units (view radius = 1)
    range: [2.6, 3.2, 4.6, 5.0],     // view.log: fade-in start, full from, full until, fade-out end. null = always visible
    object,                          // THREE.Object3D in local units, origin = the computer
    poses: [{ log, yaw, pitch, dist?, target? }],   // optional: this layer's camera keyframes
    animated: false,                 // optional: true or (frame) => boolean
    update(frame) {},                // called only while the layer is visible
    labels(frame) { return [] },     // A.5
    dispose() {},                    // remove your own listeners; GPU resources are disposed for you
  }
}
```

- The manager sets `object.scale = 10^(unitLog - view.log)`, hides the layer outside its range,
  and drives the opacity of every material registered with `engine.layers.fade(material, base)`.
  The kit materials are registered for you. `fade` sets `transparent`, drives
  `uniforms.uOpacity` when the material has it, else `material.opacity`; change
  `material.userData.fadeBase` to animate the base value.
- `fade` knows its layer only inside `createLayer` and `update`. Anywhere else (a `period`,
  `lang` or `quality` handler that rebuilds things) use `engine.layers.fade(material, base,
  '<id>')` or wrap the code in `engine.layers.within('<id>', () => { … })`; call
  `engine.layers.unfade(material)` for a material you throw away. A `fade` with no layer logs a
  warning, because that material would not fade with its layer.
- `poses`: keyframes `{ log, yaw, pitch, dist = 3.4, target = [0, 0, 0] }` with `log` inside the
  layer's range; they **replace** the default keys that `rig.js` lists for this layer id. The
  camera is interpolated between neighbouring keys of all layers, so one or two keys near the
  middle of your range are enough. Invalid keys are dropped with an error.
- `animated`: say `true` (or return true) while your layer shows motion that depends only on
  `frame.time` (flowing, twinkling, orbiting). Without it the explore loop stops drawing when the
  camera is still, and your motion would freeze. Return false under `app.reducedMotion`.
- Draw order: every material is transparent and `sortObjects` is on, so three.js draws by
  `renderOrder`, then far-to-near. **It is not registration order.** Inside a layer use
  `renderOrder` −100 … 100 only; backdrop uses −1000 and −900, reach 1000 … 1002.
- A layer whose `createLayer` throws is skipped; one whose `update` or `labels` throws is logged
  once (`[layer <id>]`) and switched off, then tried again after the next `mode`, `period` or
  `lang` change. The frame goes on either way.
- A layer must look right for any `view.log` inside its range, must not assume another layer is
  present, and must not place geometry beyond ~10^4 local units. `backdrop` and `reach` use
  `unitLog: null` and `range: null`.
- Determinism (§3.2): time only from `frame.time`, randomness only from `util/rng.js`
  (`rng(seed)`, `hash01(n, seed)`, `hashString(text)`). `tools/rules.test.mjs` rejects
  `Math.random` everywhere in `src/`, and `Date.now`, `performance.now` and `new Date()` everywhere
  except `src/rank/client.js`.

### A.5 Labels, the overlay canvas, scene helpers

```js
label = { pos: [x, y, z], text, kind = 'place', priority = 0, sub?, opacity?, anchor?, mark?, names?, fact? }
```

- `pos` is in the layer's local units. `kind` is `place` (amber dot, 12 px), `stage` (grey tick,
  11 px), `story` (violet, 12 px semibold) or `you` (cyan diamond, 14 px bold): `LABEL_STYLES` in
  `labels.js`. `sub` is a second, smaller line; `opacity` 0..1; `anchor` is the side tried first
  (`right`, `left`, `top`, `bottom`, or a corner: `top-right`, `top-left`; corners are used only when
  asked for). `mark: false` draws no dot: use it for a name that belongs to a whole body, not a point.
- `names`: what the label names, for example `'moon'`. When several labels name the same thing (the
  scene's "Moon" and the ladder ring "As far as the Moon", or the same star in two layers that
  cross-fade) only the clearest one is drawn; a ring (`stage`) gives way unless the scene's own label
  is faint, and the next one is used when the winner finds no room. `reach.js` maps ladder ids to
  names in its `NAMES` table.
- **Labels can be switched off for a slide**: `frame.story.labels` (0..1, from `labels: false` on a
  slide, faded at the slide's edges) multiplies the opacity of every label. The summary uses it.
- `engine.labels.filter = (label, frame) => boolean` hides labels before they are placed. `captions.js`
  sets it (`storyLabel`): in story mode on a stage narrower than 560 px only the end of the user's line,
  the next stop and "You are here" remain, so that small text does not cover the hero.
- `fact`: an i18n key, or `{ key, vars?, title?, source?, note?, kicker? }`. In explore mode a click,
  a tap or a choice in the "In view" menu opens a card with `kicker` (default: the kind), `title`
  (default: the label text), `t(key, vars)`, `t(note)` and the source.
  Give every landmark a fact; put the translated sentence in your module's JSON.
- Return the same label objects every frame and mutate them: text widths are cached on the object
  (`_w`, `_ws`, `_key`, `_text`, `_sub`). A label needs a string `text` and three finite `pos`
  numbers; anything else is skipped and reported once per layer.
- Budget: the first 64 on-screen labels of each layer are considered (the rest are dropped with
  one warning: put the important ones first), then all are sorted by `priority` (ties: layer
  order) and placed until 160 are on screen. A lower-priority label that collides is hidden.
- `engine.labels`: `safe = { top, right, bottom, left }` (CSS px; set by the shell on every
  `resize`), `addBlocker(id, fn(frame, overlay, box) → boolean, { around = false })` / `removeBlocker(id)` (a box in
  device px that labels must avoid, at most 8; with `around` a label whose own point lies inside the box
  is placed outside it instead of being dropped; in use: `captions`, `captions:exhibit`, `reach:hint`,
  `reach:arrow`, `explore:fact`, `explore:readout`, `explore:dock`), `pick(xCss, yCss, pad = 6)` →
  `{ label, layerId, rect: { x, y, w, h }, point: { x, y } } | null` (stage CSS px, last drawn
  frame), `list()` → the visible labels in priority order (allocates: not per frame),
  `count()`, `shown()`. `labelFact(label, t)` → `{ title, body, source, kicker? } | null` is
  exported from `labels.js`.
- `engine.overlay`: `ctx`, `width`, `height` (device px), `dpr`, `px(n)`, `font(sizeCssPx,
  weight)` (builds a string: cache it), `addPass(id, fn(ctx, frame, overlay), order)`,
  `removePass(id)`. Passes in use: `labels` 0, `reach:hint` 5 (the arrow and distance at the edge of
  the frame when the end of the line is outside it, or a crosshair when the whole line is too small to see), `captions` 10. A pass that throws
  is logged once (`[overlay <id>]`) and switched off until the next mode/period/lang change.

`src/scene/kit.js` (frozen):

```js
lineMaterial(app, color, opacity = 1, { additive = false })
pointMaterial(app, color, sizeCssPx = 2, opacity = 1, { colors = false, additive = true })
solidMaterial(app, color, opacity = 1, { depthWrite = true })     // unlit, flat colour
shadedMaterial(app, color, opacity = 1, { ambient = 0.35, depthWrite = true })   // fixed light LIGHT_DIR; needs normals
circleXZ(radius, material, { segments = 160, cx = 0, y = 0, cz = 0 })   → LineLoop
segments(positions, material) → LineSegments      points(positions, material, colors?) → Points
boxEdges(w, h, d, x, y, z, material) → LineSegments   box(w, h, d, x, y, z, material) → Mesh   // x, y, z = centre
gridXZ(size, step, y, material) → LineSegments
geoToLocal(latDeg, lonDeg, home, radius, out?, altitude?)   // a point on the globe, `home` at the origin, east along +X
onGlobe(s, phi, radius, out?)                               // a point at arc distance s and bearing phi from home
```

reach reads `frame.story?.reachTokens` to draw the line only as far as the story has printed; while
it grows the label at its tip says how far it has got instead of "Your reach". It places the reach
label at the outer corner of the ring, puts the story-ring labels at the front of their rings when the
stage is tall and narrow (so that they do not cover the hero), and owns the edge arrow, which keeps
clear of the captions by itself: no layer needs to make room for it.

### A.6 The shared world (`src/data/world.js`, frozen)

Neighbouring layers are on screen together during a cross-fade, so the numbers they share live
in one file. Import them; never copy a value into a layer. All lengths are metres.

- Frame ① horizon (desk … moon): origin = the computer, +X = the token line (east), +Y = up,
  +Z = south, ground = XZ. The Earth is a sphere centred at `(0, −R, 0)` with home on top.
- Frame ② ecliptic (solar … cosmos): XZ = the ecliptic, +Y = ecliptic north, the Sun at −X, 1 AU.
  The sky is frozen at the March equinox: the Sun is at RA 0 h, Dec 0°, and the token line (+X)
  points at RA 12 h, Dec 0°.
- `HUMAN` (sizes chosen for the drawing, not a survey; its `source` says so): `floorY −0.73`, `desk { w, d, cx, cz, thickness }`
  (top at y = 0, the computer at the origin), `room { w, d, h, cx, cz }`, `house { w, d, cx, cz,
  wallH, ridgeH }`, `door { x, z, w, h }`, `yard { w, d, cx, cz }`, `street { z, width }` (the
  street runs along X). `w` is the length along X, `d` along Z.
- `EARTH { radius, geostationaryAltitude, issAltitude }`, `MOON { distance, radius, angle }`
  (orbit in XZ), `AU`, `LIGHT_YEAR`, `OBLIQUITY_DEG`, `SUN { position: [−AU, 0, 0], radius }`.
- `eclipticToLocal(lonDeg, latDeg, out?, dist = 1)`, `equatorialToLocal(raHours, decDeg, out?,
  dist = 1)` (directions seen from the origin), `heliocentricToLocal(lonDeg, latDeg, dist, out?)`
  (planet positions; the Earth at longitude 180° is the origin), `galacticToLocal(lDeg, bDeg,
  out?, dist = 1)`.
- `GALAXY { centreDir, northDir, centreDistance, discRadius }`: the real direction of the
  galactic centre and of the disc normal in frame ②. Stars, the galaxy disc, the backdrop's
  Milky Way band and the cosmos layer all use these.
- Ranges as built: `stars` `[13.2, 13.8, 19.0, 19.6]`, `galaxy` `[18.5, 18.9, 21.6, 22]`. The
  galaxy layer must show the local arm around the origin from 18.9, and the backdrop cross-fades
  stars and deep field over 18.6 … 20.6, so that no scale is empty (`tools/contract.mjs`,
  `coverage`: at least 0.2 % lit pixels at every quarter step of `view.log`).

### A.7 Journey, format, model

```js
makeJourney(model, { locale, country }) → {
  metresPerToken, reach: { tokens, m, log }, viewLog,
  stages: [{ id, m, log, group, tokens, reached, date, labelKey, variant, measure, estimate, digits, source, url }],
  current, next, progress,
  neutral: { stages, current, next, progress },   // the same ladder without country city pairs
  rings: [{ id, tokens, m, log, kind, basis, estimate, period, asOf, exceeded, labelKey, source, url }],
  at(tokens), tokensFor(m), books: { characters, words, pages, novels, readingSeconds },
  country, stage(id),
}
```

`progress` is a field of the journey; `viewLog` frames the reach (`frameLog(reach.log)`: + 0.18,
clamped); `reach.log` is `-Infinity` with no tokens. Ring names are `journey.ring.<id>`, stage names
`journey.stage.<id>`, or `journey.stage.<id>.<CC>` for a regional variant: any stage may carry
`variants`, and in that country the variant (a pair of cities) replaces the stage's distance, source
and name under the same id. So check `stage.variant` before giving an id a meaning, read `stage.m`
rather than a number you remember, and use `journey.neutral` for anything the user shows to others
(the share card does): a city pair gives away the country, and swapping only the name would make the
distance wrong. `measure` is `distance` (a place on the way), `height` or `size` (a comparison);
`digits` is how many significant digits the distance is known to (3, or 2 beyond 10^22 m).

The data in `src/data/` is researched, each entry with its `source`, and is the single source for
every number on screen (`tools/worlddata.test.mjs`; the reading list is `tools/worlddata.sources.mjs`):

```js
LADDER  [{ id, m, group, measure, source, url?, asOf?, estimate?, variants?: { [CC]: { m, measure, from, to, fromAt, toAt, source } } }]   // 52 stages
STORIES [{ id, tokens, kind, basis, estimate, period, asOf, source, url }]                                                // 16 rings
FACTS   { [name]: { value, unit, source, url?, asOf?, estimate?, range?, note? } }
tools.js  toolName(id), agentName(id, agentInfo), familyOf(agentInfo), viaOf(agentInfo), byFamily(agents, agentInfo)      // the only place with tool names
```

The ids `yard`, `block`, `region`, `geostationary`, `pluto`, `heliopause`, `hundred-ly` and
`thousand-ly` of the first draft no longer exist.

```js
buildModel(payload, { from, to }) → {
  generatedAt, today, from, to, claudeCompleteFrom,
  totals,                                  // { i, o, w, r, x, cost, total }  (input, output, cache write, cache read, unclassified)
  days:   [{ date, month, …totals, byAgent: { [agent]: totals }, models: [{ agent, model, …totals }], cumulativeStart, cumulativeEnd }],
  months: [{ key: 'YYYY-MM', …totals, byAgent, models, days, activeDays, busiestDay, partial, incomplete, cumulativeStart, cumulativeEnd }],
  agents: [{ id, …totals, firstDate, lastDate, activeDays, models: [{ agent, model, …totals }] }],   // largest first
  models: [{ agent, model, …totals }],                                                               // largest first
  firstDate, lastDate, activeDays, spanDays,
  records: { busiestDay, busiestMonth, longestStreak, currentStreak, topAgent, topModel },
  claudeStats, geminiCompleteFrom, approximate,   // approximate: part of the total comes from the statistics
  lowerBound,                              // true when the total may be too low: see §6 (false when approximate)
  dateReached(tokens), cumulativeOn(date),
}
```

A month is identified by `key` (not `month`). Months with no usage inside the span are present
with zeros. `app.fmt` (`makeFormat(locale, { distance, t })`):

| method | example (en) |
|---|---|
| `full(n)` | `2,812,345,678` |
| `compact(n)` · `compactLong(n)` | `2.8B` · `2.8 billion` |
| `approx(n, digits = 3)` | `812` below 1000, else compact; languages that count in 10,000s (ko, ja, zh) write numbers below 10,000 in full (`1,200배`) in `compact` and `approx` |
| `decimal(n, digits = 1)` · `percent(x, digits = 1)` | `3.4` · `12.3%` (x is 0..1) |
| `usd(n)` | `$1,234`, two decimals under $100; one left-to-right unit in right-to-left languages |
| `unit(n, unit, { compact, long, digits })` | `Intl` unit style: `unit(3, 'hour', { long: true })` → `3 hours` |
| `distance(metres, { long = false, digits = 3 })` | `27,700 km`, `4.44 ly` (`long`: `4.44 light-years`); mm → cm → m → km → light-days → light-years, with `mi`: in → ft → mi |
| `duration(seconds, long = true)` | `3.3 hours` (`3.3 hr` with `long = false`) |
| `date(iso)` · `dateShort(iso)` · `weekday(iso)` | `December 23, 2026` · `Dec 23` · `Wed` |
| `month('YYYY-MM')` · `monthShort(key)` · `monthYearShort(key)` · `year(key)` | `December 2026` · `Dec` · `Dec 2026` · `2026` |
| `dateMedium(iso)` · `usdTick(n)` | `Dec 23, 2026` · a dollar amount for a chart axis |
| `dateTime(isoTime)` · `list(items)` | long date with time · `a, b, and c` |
| `distanceUnit` | `'km'` or `'mi'` |

`app.series` gives every chart the same names and colours: `series.tools(list)` merges routes of the
same tool (`claude` and `claude-cowork`) and returns `{ …totals, name, color }` rows, largest first
(story, share card); the data panel shows the routes as separate rows with `agentSeries`.
`util/ease.js`: `clamp lerp invLerp remap smoothstep smootherstep damp rangeFade`, and easings by
name through `ease(name)`: `linear inQuad outQuad inOutQuad inCubic outCubic inOutCubic
inOutSine outExpo inOutExpo outBack`. An unknown name logs a warning and gives `inOutCubic`.

### A.8 Story

```js
buildTimeline(app) → { slides, duration }
slide = { id, start, duration, settle, camera: { fromLog, toLog, ease, poseOverride? }, lines, events,
          reachTokens?, labels?, align?, exhibit?, actions?, aria }
line  = { style: 'context' | 'hero' | 'note' | 'gold', text, at, until?, swap?, count?: { value, duration } }
        // until: second at which the line leaves again; swap: this line takes the place of the line before it
event = { at, type: 'stamp' | 'tag' | 'ring', id, duration = 1.2, data? }      // at = seconds into the slide
exhibit = { type: 'stamps' | 'rings' | 'list' | 'gauge' | 'card', at?, … }     // the picture beside the sentence, drawn by captions
director = { time, playing, timeline, duration, index, state(time, out?), createState(), indexAt(time), update(dt),
             seek(time), goto(idOrIndex, offset?), next(), prev(), play(), pause(), toggle(), rebuild() }
state → { time, index, id, slide, local, progress, duration,
          camera: { log, poseOverride: { yaw, pitch, dist, target, mix } | null },
          lines: [{ style, text, alpha, rise }], reachTokens, labels, events: [{ type, id, age, k, data }] }
```

- `timeline.js` (story owner) builds the slides; `director.js` (frozen) plays them. Add a slide
  by adding to `buildTimeline`; `start` and `settle` are filled in. The slides are those of §6, plus an
  empty-data `intro`; `agents` needs two tools, `rank` needs `app.rank.stats`. The header of
  `timeline.js` lists the fields of every event and exhibit. `labels: false` turns the scene's labels
  off for a slide; `actions` are DOM buttons that exist on screen only, not in the video.
- `state(time, out)` is pure: the same time gives the same values. It fills `out`
  (`director.createState()` makes one) and returns it; without `out` it fills the director's own
  scratch object, valid until the next such call. The engine passes its own object, so calling
  `app.director.state(otherTime)` from anywhere never disturbs `frame.story`.
- `settle` is the second at which every line of the slide is on screen: paused navigation and
  `#slide=` land there.
- `camera.poseOverride = { yaw?, pitch?, dist?, target?, fadeIn = 0.6, fadeOut = 0.6 }` on a
  slide bends the camera for that slide; `state.camera.poseOverride.mix` goes 0 → 1 over
  `fadeIn` seconds and back over `fadeOut` (no fade-in on the first slide, no fade-out on the
  last; 1 throughout under reduced motion), so slide boundaries do not cut.
- `reachTokens(progress, local)` on a slide makes the token line grow: `state.reachTokens` is
  its value, else `null` (= the full reach).
- `state.events` holds the events that are in progress, with `age` (seconds) and `k` (0..1).
  Who draws what: a `stamp` event's `id` is a ladder stage id; `story/captions.js` draws the
  igniting stamp with its name and date, using `drawStamp(ctx, stamp, { x, y, size, ignite })`
  exported by `passport/stamps.js`, and keeps earlier ones as a small row; the rail lights the tick of
  that stage and leaves the name to the captions. A `tag` is the small neon chip under a sentence, a
  `ring` lights a row of the comparison list on `beyond` (`data`: name, amount, value, exceeded).
- Every model name in the story goes through `publicModelName` / `publicModels` (`util/names.js`): file
  paths, organisations, account numbers and home-made model names must not reach a video. The names pass
  the server's list of public model names (`token-usage-ranking/src/names.ts`), as in a share link; all
  others are one row, "Other models", at the end of the list. The data panel and its CSV keep the real names.
- The `rank` slide is added only when `app.rank?.stats` is set. The director rebuilds the
  timeline on `lang`, `period` and `rank`. `lang` and `rank` keep the current slide; `period` starts the
  story again (from its first second when playing, from the settled intro when paused).
- Captions register two label blockers (the sentences, the exhibit), so scene labels never sit under
  them. Exhibits stand at the bottom right in a wide stage and at the top in a tall one. The summary card
  takes a tall stage whole (`cardPlan`), with the buttons under it; the rail and the scale read-out step
  aside. It is drawn ahead of time, while the slide two before the summary stands still (`prepareCard`).
  In a window under about 320 px high (browser zoom of 300 % and more) exhibits and chips are left out,
  and then every line but the hero if the sentences would reach the top bar.
- Reduced motion: the camera cuts to `toLog`, lines fade without rising, count-ups show the final
  number, the token line stops flowing, no autoplay (the intro is shown settled).
- Story input: the Previous / Play / Next buttons in the bar; Space or `k` toggles (Space presses the
  focused button instead, except on the tab of the current mode); a tap counts for the primary button or
  the first finger only; arrows / Page keys / Home / End, tap (leading quarter =
  back), swipe, wheel. One wheel gesture is one slide, trackpad inertia included
  (`createWheelGate`, tested).
- **Exporter.** `app.exporter = { sizes, exportVideo(options), recordStory(options), isSupported(options),
  exportPlan(options) }` with `options = { size: '16:9' | '9:16', fps = 30, bitrate, onProgress, signal,
  canvas }`. It encodes H.264 with WebCodecs, or records in real time with MediaRecorder where that is
  missing, and ends by dissolving into the summary card. The stage is laid out at 1280×720 with dpr
  1.5 (16:9) or 540×960 with dpr 2 (9:16), so that captions are readable on a phone; the video is
  1920×1080 or 1080×1920 either way (fallbacks when the engine clamps the dpr: 1920×1080 @1,
  720×1280 @1.5, 1080×1920 @1). Errors carry `code`: `size`, `no-webgl`, `no-story`, `busy`,
  `unsupported`, `layout`, `context`, `changed`. The video shows a place (the home dot on the globe,
  a pair of cities); the drawer says so before the user presses the button.
- The loop inside (`export/video.js` header; checked by `tools/contract.mjs`):

```js
director.pause(); engine.stop();
engine.setFixedSize({ w: 1280, h: 720, dpr: 1.5, safe: { top, right, bottom, left } });   // safe replaces the shell's margins, for labels and captions
for (let i = 0; i < frames; i++) {
  director.seek(i / fps);          // the story state comes from director.time, not from the clock
  engine.renderFrame(i / fps);     // replaces the frame that seek scheduled: one frame per step
  if (engine.contextLost) { /* nothing was drawn: wait for bus 'context' { lost: false }, redo this frame */ }
  ctx.drawImage(app.dom.gl, 0, 0); ctx.drawImage(app.dom.overlay, 0, 0);   // in the same task: the WebGL canvas is not preserved
  await encode();
}
engine.setFixedSize(null); engine.start();
```

  `renderShareCard(app, { size: '4:5' | '9:16' }) → HTMLCanvasElement` in `ui/share.js` is the
  one summary-card renderer; story, exporter and passport call it. It returns a new canvas each
  time. `shareCard(app, { size })` is the same picture, cached until data, language, unit, period or
  `app.rank.stats` change; that canvas is shared, so only draw *from* it. Both carry `canvas.card =
  { size, alt, scale, clipped, overflow }`. The 9:16 card keeps its content between y 200 and y 1736
  (what Stories cover). The card uses `journey.neutral` (no city pair), shows only
  public model names (`publicModels`), and leaves out record tiles that say nothing. It shows
  the last four stamps and the next one; its smallest text is 15 px of 1080 and every colour of text has a
  contrast of at least 4.5:1 (tested).

### A.9 UI shell, panels, CSS

```js
app.ui.registerPanel({ id, title: () => string, size: 'side' | 'full', wide = false, render(body, app) })   // wide: a broader drawer (share)
app.ui.openPanel(id) → boolean · closePanel(id?) · panelOpen() → id | null · toast(text, ms?) · announce(text)
```

- Two slots. **`full` is a mode screen**: its `id` must be `passport`, `data` or `rank`, and
  "mode is X" and "the full slot shows panel X" are always the same thing; opening or closing it
  changes the mode (closing returns to the last 3D mode). **`side` is a drawer** (settings,
  share, export, or your own id) that opens on top of whatever is there, including a full panel,
  and leaves it in place when closed; one drawer at a time (opening another replaces it).
  `size: 'full'` with any other id is registered as a drawer with an error. `panelOpen()` is the
  top-most panel; `closePanel()` without an id closes the top-most one.
- `render` may return nothing, a cleanup function, or `{ cleanup?, update?(reason) }`. On
  `lang`, `period` and `rank` the shell calls `update('lang' | 'period' | 'rank')` if you gave
  one; otherwise it empties the body and calls `render` again, then restores focus (by
  `data-key`, then `id`, then position) and the scroll position. Give `data-key` to controls.
- A `render` or `update` that throws is logged (`[panel <id>]`) and the panel shows a short
  notice; the shell, the mode and the other panels keep working.
- A drawer is `role="dialog"`: focus moves in and is trapped, Escape or the close button closes
  it, focus returns to the opener. A mode screen is `role="region"` without a trap; its close
  button and Escape return to the last 3D mode. Without WebGL there is no 3D mode to return to,
  so a mode screen cannot be closed there (no close button) and the page boots into `data` (or
  the panel mode the hash asks for).
- The shell tells the engine when a mode screen covers the stage (`engine.setCovered`). The
  scale read-out is `aria-live="off"`; the shell announces the scale once it has been still for
  0.6 s in explore mode. The rail is a slider only in explore mode (`aria-disabled` and out of
  the tab order elsewhere): Up/Down 0.25 (1 with Shift), PageUp/PageDown 1, Home/End.
- When the WebGL context is lost (`context` event) the shell pauses the story, hides both canvases
  (`html[data-webgl="lost"]`), shows a notice that points to a reload or to the Data screen, and undoes all
  of that when the context comes back. `engine.resize()` waits for the context too.
- Up to 1000 px the language picker shows a short mark (EN, KO, 简) under an invisible native select, so no
  name is cut. While an explore menu or the hint card is open, `<html data-sheet>` lets the scale and the
  read-out step aside in low windows.
- The mode tabs become a bottom tab bar under 720 px. Up to 1000 px the tools keep their room and the
  tabs move beside the title (which is hidden, but still read out, up to 820 px); up to 1100 px the
  scale read-out stands below the bar.
- **Safe areas** (`engine.labels.safe`, set by the shell on resize, mode and language change): the bar at
  the top, the rail on the side where text ends, the caption or tab bar at the bottom, and in explore
  mode on a phone the read-out at the top and the dock at the bottom. Labels and captions both stay
  inside. `setFixedSize({ safe })` replaces them.
- Korean text breaks between words (`.tv-ui:lang(ko)` in `base.css`); modules do not repeat it.
  Text elements inside panels are `unicode-bidi: plaintext` there too, so names in Latin script read
  correctly in Arabic.
- `focusables` skips what is inside a closed `<details>`, but not its `summary`.

**Data panel, honest figures** (`panels/data.calc.js`, tested). A cost is "full", "lower" (`≥`, some records
have no price) or "none" ("No price", never $0), per month, day, agent and model; a footnote names the agents
concerned, and shares are taken over the priced tokens only. The running month is compared with the same
number of days of the month before, and not at all when prices are missing. A month can be both in progress
and possibly undercounted: it carries both marks and both notes.

**CSS rules** (checked by the build, `tools/css-check.mjs`; a violation fails the build):

1. In `src/styles/<module>.css` every selector contains at least one class of that module:
   `.<module>`, `.<module>__part`, `.<module>--variant` or `.<module>-name`.
2. The only other classes allowed are the shared parts below and state classes `.is-*` / `.has-*`.
   No `#id` selectors. Element and attribute selectors are fine next to your class.
3. Global state is read from `<html>` attributes: `html[data-mode="explore"] .rail { … }`,
   `[dir="rtl"] .data__row { … }`, `html[data-rm="1"]`.
4. `@keyframes` names start with `<module>-`. `@media`, `@supports`, `@container`, `@layer`
   are allowed; `@import`, `@font-face` and CSS nesting are not.
5. Shared parts are defined only in the frozen `base.css` and `panels.css`; a module may use them
   and may style them **inside its own block** (`.data .table td { … }`), never globally.

Shared parts: `.tv-app .tv-stage .tv-ui .tv-note .tv-panels`, `.icon-btn`, `.btn`, `.sr-only`,
`.icon`, `.panel` (`.panel--side .panel--full .panel__head .panel__title .panel__body
.panel__text .panel__note .panel__error`), `.stats` / `.stat` (`.stat--wide .stat__value
.stat__label`), `.table`, `.num`, `.swatch`, `.field` (`.field--inline .field__label
.field__control .field__check`). Panels carry `data-panel="<id>"`.

Build order: base, shell, rail, explore, panels, settings, data, passport, rank, export, share,
story, then unlisted files alphabetically. Later wins at equal specificity; the base text rule
has zero specificity, so a single module class always beats it. Reduced motion: under
`html[data-rm="1"]` all transitions and animations are off; write motion normally.

CSS variables (`base.css`): `--bg --fg --muted --line --line-glow --amber --violet --gold
--surface --surface-solid --border --hover --focus --radius --bar-h --tabbar-h --rail-w --font`;
stacking `--z-stage 0 --z-rail 10 --z-controls 15 --z-bar 20 --z-tabs 25 --z-panel 30
--z-dialog 40 --z-toast 50`. The same colours for canvas code are `THEME` in `util/color.js`.

DOM helpers (`util/dom.js`): `el(tag, props, ...children)` (`class`, `text`, `dataset`, `style`,
`on<event>`, attributes), `append`, `clear`, `on(target, type, fn, options) → off`, `focusables`,
`trapFocus(container) → release`, `isTyping`, `icon(nameOrPath, { fill })`: a name (play, pause,
close, gear, share, video, plus, minus, target) or an SVG path `d` string for a 24×24 box, so a
module can bring its own icon; an unknown name logs a warning. Data goes in with `text`, never
as HTML (`tools/rules.test.mjs` rejects `innerHTML` and friends).

### A.10 Ranking contract (§8)

**Ranking information is visible only to people who consented, and only for the report it belongs
to.** One rule implements it: story `rank` slide, golden badges and share card read **only
`app.rank.stats`**. It is `null` without consent and whenever the stored figures are not those of this
report. The rank screen alone also reads `app.rank.standing`, the place of the stored figures.

```js
app.rank = { available, mock, consented, status,      // status: 'idle' | 'sending' | 'ready' | 'error'
             stats, payload(), apply(next), consent(), update(), check(), withdraw(),
             // for the rank screen only:
             standing, current,                       // place of the stored figures; does it belong to this report
             sentOn,                                  // 'YYYY-MM-DD' (UTC) of the last sending
             busy,                                    // 'consent' | 'update' | 'read' | 'withdraw' | null
             error,                                   // { code, during, retryAfter } | null
             withdrawn, cached, host,
             reference,                               // public leaderboards from data/prior.js: { asOf, models, source }
             blocker(), preview(), own(), visit(), reset(), start() }
stats = { top, lo, hi,                                // top = fraction 0..1 (0.02 = top 2 %), lo..hi its band
          basis,                                      // 'prior' (assumed from public figures) | 'blend' | 'empirical'
          participants, sample, minGroup,             // participants is stepped down by the server (0 = fewer than 5)
          tokens,                                     // the stored 30-day total
          models: [{ model, share, users }],          // share 0..1 among the listed models, largest first
          asOf }                                      // ISO time at which the shared figures were computed, or null
```

- `consent()` and `update()` are the only calls that send usage; only their buttons call them. `check()` and
  `visit()` (rank screen opened: once per page, not with `freeze=1`) send a `GET` with the read token.
  `withdraw()` sends a `DELETE` with the install id. There is no timer and no automatic retry, except that a
  deletion that was not confirmed is tried once more when a report is opened.
- They always resolve and never reject: a failure is `status: 'error'` plus `error`. Codes: `offline`,
  `server`, `rate`, `rejected`, `gone` (the server holds nothing from this browser), `left` (withdrawn in
  another tab), `pending` (deletion not confirmed), `storage`.
- Storage: one record per server address, `token-voyage:rank:v2:<url>` = `{ installId, sentOn, standing,
  withdrawing }`. It is read again at the start of every job. Jobs of all tabs run one after the other
  (`navigator.locks`; without it a sending is checked afterwards and deleted again if another tab withdrew in the
  meantime). A withdrawn record is never written back. The `storage` event keeps other tabs up to date.
- `apply({ status?, consented?, standing? })` is the only way state changes (rank owner). It drops
  `standing` when there is no consent, derives `stats`, then emits bus `rank { status, consented, stats }`.
  The director rebuilds the timeline and the shell refreshes open panels on that event.
- **One rule for the number on screen**: `percentView(stats)` and `percentTexts(fmt, view)` in
  `rank/view.js`, used by the rank screen, the story, the share card and the badge. The rank is kept
  within 1 … 99 % (the server can answer exactly 100), in whole per cents while `basis` is `prior` or
  `blend`; stats without a band give `null` and show nothing. The UI states the basis with
  `rank.basis.<basis>` and always shows the band. At the end of the scale there is no band to print, and
  the text says so.
- Network APIs (`fetch`, `XMLHttpRequest`, `WebSocket`, `EventSource`, `sendBeacon`) are allowed
  only in `src/rank/client.js` (`tools/rules.test.mjs`), in one function behind a gate that is open only
  during a job. With `ranking.url` empty or not https (http only for localhost) `available` is false
  and no request is ever made.
- `reference` is **not** participant data. The rank screen shows it only while the server names no
  model yet, under "Public leaderboards" with its date and source. Other modules read only `stats`.
- `#rank=mock` fills `stats` from the prior estimate (participants 0, empty `models`, `asOf` null; `null`
  when nothing was used in the last 30 days). Nothing is sent or stored.

### A.11 Strings

- Add a key to `src/i18n/en/<module>.json` and `src/i18n/ko/<module>.json`; the key must start
  with `<module>.`. A value is a string with `{name}` slots or a plural object (`one`, `other`,
  …) chosen by `vars.count`.
- The build **fails** on: a wrong prefix, a duplicate key, a key that exists in another language
  but not in `en`, an `en` key missing from any other language, a `{slot}` set that differs from `en`, and a
  literal `t('a.b')` / `t.has('a.b')` in `src/` whose key is not in `en`.
- At run time a missing key or an unfilled `{slot}` logs a warning once, and the tools fail on
  warnings. Keys built from variables (`t(\`rank.basis.${basis}\`)`) are checked only this way.
- Plurals: pass `count` as a **number** to choose the form and a separately formatted slot for
  display: `t('format.ly', { count: 12345, n: fmt.full(12345) })`.
- Never build a sentence from translated pieces. A translated name (a stage, a ring, a model) may
  be inserted only after a colon or on its own line, never inside a clause: write
  `"Next stop: {stage}"`, not `"{percent} of the way to {stage}"` (Korean needs a particle that
  depends on the name).
- A qualifier that changes what a number means (estimate, projection, self-reported) is part of the
  name and must not be cut: the comparison list gives up row spacing, then its note, before a name.
- A language is picked from the browser's list only when it is ready (`isReady`: at least 98 % of the
  `story`, `journey`, `shell`, `format` and `share` keys); otherwise the next one in the list, then
  English. A language the user chose in the menu is always followed.
- One statistic has one name everywhere (story, card, passport, data): agents, active days, busiest day,
  longest streak; ko 에이전트, 사용한 날, 가장 많이 쓴 날, 가장 긴 연속 사용.
- All 14 languages are complete, and the build stops when one of them lacks a key. `en` is the source;
  the other 12 were translated and then reviewed by Claude, not by native speakers. `pnpm i18n` checks keys, slots,
  plural forms and left-over English; `pnpm langs` opens every screen in every language and reports cut text.

### A.12 URL hash, as implemented

- `slide` alone: that slide at its `settle` time. `st` alone: absolute story time. Both: `st`
  seconds into that slide. A hash with `slide` and no `mode` means story mode.
- `mode=explore` without `log` frames the user's reach (`journey.viewLog`).
- `freeze=1`: the clock is the story time in story mode, else `st` (default 0), so a frozen page
  and `__voyage.renderFrame(time)` give the same picture.
- Changing the hash re-applies it without a reload. A malformed hash never stops the boot.
- Without WebGL a 3D `mode` becomes `data`; `passport`, `data` and `rank` are kept.

### A.13 Build, tools, gates

- `node build.mjs` writes `../assets/template.html`. With `--data` it writes **only** the preview
  given by `--out` (default `out/preview.html`) and leaves the template alone.
- The build runs the i18n checks (A.11) and the CSS check (A.9) first and stops on a violation.
- `tools/shot.mjs`, `shots.mjs`, `smoke.mjs`, `contract.mjs`, `perf.mjs` treat console
  **warnings** as failures, like console errors, page errors, failed requests and any request
  that is not `file:`, `data:` or `blob:`. Keep the console silent.
- Gates to run before handing work in (`pnpm check` runs all but the screenshots):
  `node --test tools/*.test.mjs` (includes the static rules of §3 and the CSS and i18n checks),
  the four fixture builds, `node tools/smoke.mjs`, `node tools/contract.mjs` (one browser check
  per contract in this appendix), `node tools/determinism.mjs`, and your own screenshots, looked
  at.
- `determinism.mjs` derives its states from the page: the middle of every registered layer's
  range, every story slide at 37 % of its length, one mobile size. Add states with
  `--hash "mode=explore&log=7.3"` (repeatable) when your layer has more than one look.
- Two end-to-end tools are run by hand, because they need more than Chrome: `pnpm e2e:export`
  (`tools/export.e2e.mjs`: ffmpeg and ffprobe; sections ui, card, cancel, restore, context, fallback,
  blocked, fixtures, ko, edges) and `pnpm e2e:rank` (`tools/rank.e2e.mjs`: the ranking server under
  `wrangler dev --local` on this computer, never the deployed one).
- `build.mjs` embeds `THIRD_PARTY_NOTICES.txt` as a comment at the end of the page. A package that ends
  up in the bundle must be listed there; a unit test compares the two.
- Unit tests for your module go in `tools/<module>.test.mjs`. Tests that import `i18n.js` or
  `app.js` call `generateI18n(root)` in `before`.

### A.14 Not built yet

A review of the translations by native speakers. A video without any hint of the place (the exporter cannot turn off
the home dot or the city pair; the share card has neither).

### A.15 Added after the skeleton

- Dev dependencies now installed: `mp4-muxer` 5.2.2 (MIT; bundled into the page by the export
  module), `world-atlas` 2 and `topojson-client` 3 (used only by `tools/landmask.mjs` at
  generation time; never bundled).
- §4 lists the payload fields `agentInfo`, `coverage`, `sources`, `ranking` as the collector
  writes them, and the fixtures now carry them.
- The server of §8 has its integration guide in `../../token-usage-ranking/CLIENT.md`.
