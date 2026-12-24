# Sharing on the web: links and signals

Contract between the report (this folder), the server (`token-usage-ranking/`) and the pages it
serves. Rules of `SPEC.md` (§3 hard rules, A.9 CSS names, A.11 strings) stay in force.

## 1. What it is

- **Share link.** A press on the share button puts the 2026 totals online and gives a link
  `https://2026tokenworld.lightsoft.dev/s/<id>?l=<lang>`. Whoever opens it sees the owner's 3D voyage
  in the browser, without installing anything. The link itself is what gets shared: pictures and
  videos are a second choice.
- **Signals.** `/signals` is the same 3D space, with the voyages of the people who chose to be shown
  there, as anonymous glowing signals between the desk and deep space.
- Nothing is sent before a press on the button. Opening the report never sends anything.

## 2. What is stored (one row per link)

`id`, `name` (optional), tokens per public model name, `listed` (show in signals), `day` (UTC day of the
last change; only for expiry after 400 days). No dates of use, agents, costs, token kinds, language.

The browser makes a random key (UUID v4) for sharing. It is NOT the ranking's install id, so the two
cannot be linked by an id. `id` = first 16 characters of base64url(SHA-256(key)). The key is needed to change or
delete, and is never sent to anybody but the server.

## 3. API (JSON, CORS as the other endpoints)

`POST /v1/shares`, `Authorization: Bearer <key>`, body exactly
`{ "name": string|null, "listed": boolean, "models": [{ "model": string, "tokens": int }] }` → `200 { "id": "<16 chars>" }`.
Creates or replaces. Same limits as submissions (1..50 models, 16 KB, tokens 1..1e15); the sum must not
be larger than 1e15 either. Model names go through `normalizeModel`. RL_WRITE.
Name: NFC, trimmed, runs of spaces made one; 1..20 code points; `/^[\p{L}\p{M}\p{N} _'’&·-]+$/u` with at
least one letter or digit. So no dots, slashes, colons or @, and none of the letters that look like them (`DISGUISE` in
`payload.js`): a name can never be a working address. An empty name is `null`. A bad name → 422 `validation_failed`. A link the operator took down (table `blocked`) → 403 `link_blocked`.

`DELETE /v1/shares`, Bearer key → `204`, also when nothing was there. RL_WRITE.

`GET /v1/signals` → `200 { "signals": [{ "tokens": <2 significant digits>, "models": [<up to 3 names, largest first>] }] }`,
largest first, at most 300; when there are more, chance decides. No name, id, day or exact number.
`Cache-Control: public, max-age=60`. RL_READ.

The daily job also deletes shares older than 400 days.

## 4. Pages of the Worker

`GET|HEAD /s/<id>` and `/signals`: small HTML made by the Worker (escape everything), with
`/app/<hash>/app.css`, `<script type="application/json" id="data">` and `/app/<hash>/app.js`: the same bundle
as the report, split out of `assets/template.html` by `scripts/site.mjs` (immutable cache). The language of the
meta tags is `?l=<code>` when it is one of the 14, else Accept-Language, else English. The app itself uses the
visitor's own language, as in the report.

Head: `<title>`, description, `robots: noindex` for `/s/` (also as `X-Robots-Tag`), og:type/site_name/title/description/url/
locale, og:image + type/width/height/alt, twitter:card=summary_large_image and its title/description/image/image:alt,
theme-color, favicon. Body: the same nodes as `src/index.html` (`#app`, `#stage`, `#gl`, `#overlay`, `#ui`, `#live`) plus
`<main id="plain">`: title, total, distance, top models and a link to make one's own. `#plain` is what one sees without
JavaScript or WebGL. An unknown id → `404` with a small page (`web.gone.*`) and the general picture.

`GET /s/<id>/og.jpg?l=<lang>&v=<tag>` → 1200×630 JPEG: the scene at the distance the voyage reached, with the total
and the distance in large type. `v` changes with the numbers so that chat apps fetch it again. The row is read first (404 when it
is gone); the finished picture is cached by its content (scene, texts), never by the id. When drawing fails: 302 to the
general picture.

### `src/web/meta.js` (this folder; pure, no DOM; the server bundles it)

```js
shareMeta({ name, models, lang, origin, id }) → {
  lang, dir, locale,          // 'ko', 'ltr', 'ko_KR'
  siteName, title, ogTitle, description, imageAlt, url,
  tokens, metres, log,        // numbers; log = log10(metres)
  big, distance,              // the two lines of the picture, in the language of the link
  total,                      // full number with separators
  models: [{ name, share }],  // up to 5, share as text
  makeText, makeUrl,          // "Make your own" → '/#install' (ko) or '/en#install'
  signalsText, signalsUrl, privacyText, privacyUrl, sourceText, sourceUrl,
}
signalsMeta({ lang, origin }) → the same shape without the numbers
goneMeta({ lang, origin })    → { lang, dir, title, text, makeText, makeUrl }
pickMetaLang(l, acceptLanguage) → one of the 14 codes
sharedPayload({ name, url, models }) → the payload for `#data` of /s/<id>
signalsPayload()                → the payload for `#data` of /signals
```

`models` in = `[{ model, tokens }]`. Numbers, distances and stage names come from `format.js`, `journey.js` and the i18n
tables, with the ladder without city names (`journey.neutral`), so the text equals what the app shows.

`sharedPayload` → `{ year: '2026', web: { kind: 'shared', name, url }, generatedAt: null, today: null,
days: { '2026-01-01': { shared: [{ m, i: 0, o: 0, w: 0, r: 0, x: tokens, c: 0 }] } }, ranking: { url: '' } }`.
The date is only a slot: `buildModel` marks the model `undated`, and nothing may show a date, a streak, active days, an agent
or a cost. `signalsPayload` → `{ year: '2026', web: { kind: 'signals' }, …, days: {} }`.

## 5. The app on a web page (`app.web`, `app.modes`)

`app.web` is null in the report on the user's computer. `app.modes`: shared = story + explore; signals = explore.

- Top bar: only the tabs in `app.modes` (none when there is one), no video, no passport/data/rank. The share button copies the
  link of the page (or opens the native share sheet on a phone). Two links: `web.signals` → `/signals`, `web.make` → makeUrl.
- Shared: the page speaks about somebody else. Texts that address the reader as the owner ("your reach") are replaced
  by neutral ones (`web.own.*`, mapped in one table). Slides that need dates or agents are left out. The last slide offers
  `web.make` as its main button, then explore, replay.
- `src/web/page.js` removes `#plain` when the 3D runs, and keeps it (hiding the app) when it does not.
- No request besides `/v1/signals` on `/signals`. No storage beyond the settings the app already saves.

## 6. Signals (`src/scene/signals.js`, `src/web/signals.js`)

- `src/web/signals.js` fetches `/v1/signals` (same origin), keeps the list, tells the count, shows empty / error / retry, and gives a
  list in the menus of explore mode so that keyboard and screen-reader users reach every signal.
- `src/scene/signals.js`: each signal is a glowing point at its own distance from the desk (log10 metres = tokens × 1 cm),
  with a direction made from its index and numbers (deterministic, spread evenly), a soft pulse (none with reduced motion), and
  a label of kind `signal` with a `fact` (`signals.fact`, models, note). Points of a distance fade in when the view is near their
  scale. Many signals of nearly the same distance must stay readable.
- There is no line and no "you" on this page: `signals.own.<key>` replaces texts that speak of the line.

## 7. The report's share drawer (`src/ui/share.js`, `src/share/client.js`, `src/share/payload.js`)

- Available when `ranking.url` is a valid address (`serviceUrl`). Without it (`--no-ranking`, sample report) only the pictures
  remain and the texts do not mention links.
- First: what goes online (total, number of models, what does not), name (optional), the signals checkbox (off), one main button "create and
  copy". After that: the address, copy, send (where `navigator.share` exists), open, delete, and "update" when the report's
  numbers are not the ones online. When a link exists and is up to date, the press on the share button in the top bar
  or at the end of the story copies it at once and opens the drawer.
- Totals: exactly what the report shows for 2026 (`app.modelAll`, everything counted), names through `cleanModel`, at most 50 rows
  (rest → `other`).
- Record in the browser: `token-voyage:share:v1:<base>` = `{ key, id, name, listed, tokens, made }`. The key is stored before the request; if
  it cannot be stored nothing is sent. "Deleted" is said only after 204. The record is read again before every action.
- The link gets `?l=<current language>`.
- The picture tools stay in the drawer under `share.image.title`, closed at first.

## 8. E-mail and the source code link

- The user wants people to share by e-mail too. It is a plain `mailto:` link: the reader's own mail program opens with the text
  filled in and no recipient. No address and no mail ever reaches the server, and there is no input for an address.
- Where: in the drawer beside "open" once a link exists (not while it is stale: there the update comes first), and on the web pages
  beside the button that copies the page's link. Always an `<a href="mailto:…">` (works without JavaScript handlers), text
  `share.link.email`, not opened in a new tab.
- One pure function `mailLink({ title, text, url, lang, t })` in `src/share/mail.js` makes the address. Subject: `meta.ogTitle`
  (title and amount). Body, lines separated by CRLF: `meta.description`, empty line, the share link alone on its line, empty line,
  `share.email.make` with `SITE_URL` + `makePath(lang)`, `share.email.source` with `REPO_URL` (both from `src/data/links.js`). The owner's texts come from
  `shareMeta()` so that mail, preview and page say the same. Everything through `encodeURIComponent`; control characters are
  removed from the name first, so nobody can add a header or a recipient through a name. The whole address stays under
  1,900 characters in all 14 languages (Windows cuts off longer ones): if it is longer, leave out `meta.description`. Test this.
- `/signals`: subject `signals.meta.title`, the page's address, the same two lines.
- The source code (`REPO_URL`, text `web.source`) is linked on every web page (quietly, beside `web.signals` and `web.make`; on a narrow
  screen it may go into the settings drawer) and at the end of the settings drawer of the report. `target="_blank" rel="noopener noreferrer"`.
  It is also in the `#plain` fallback and on the `gone` page made by the Worker.
