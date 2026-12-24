# API for the client

Base address: `https://2026tokenworld.lightsoft.dev`. JSON in UTF-8, no cookies
(`fetch(url, { credentials: "omit" })`). Any origin may call, also a `file://` page
(`Origin: null`). The page may send the headers `Authorization` and `Content-Type` and can
read `Retry-After`. The examples are real answers of a local run with made-up participants.

## The install id

A random UUID version 4, for example from `crypto.randomUUID()`, made once and kept on the
user's computer. It is the only key: whoever has it can replace, read and delete the
submission. Never put it into an address, a log or a page that is shared.

The **read token** is the lowercase hex SHA-256 of the lowercase install id. It can only
read, and the answer contains that install's own total and percentile.

```js
const bytes = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(installId.toLowerCase()));
const readToken = Array.from(new Uint8Array(bytes), (b) => b.toString(16).padStart(2, "0")).join("");
```

## POST /v1/submissions

Stores the usage of the last 30 days. It replaces everything this install sent before.

```json
{
  "installId": "3f0e8a52-6c1d-4b7e-9a35-0d2c4e6f8a10",
  "models": [
    { "model": "anthropic/claude-opus-5-5-20260115", "tokens": 4100000000 },
    { "model": "gpt-6.3-astra", "tokens": 700000000 }
  ]
}
```

- Exactly these fields. One more field anywhere, and the whole request is refused (`422`).
- `models`: 1 to 50 entries. If there are more, add the smallest ones up as `other`.
- `tokens`: integer from 1 to 1e15; input + output + cache write + cache read. Leave out
  models without usage. Without any usage there is nothing to send.
- `model`: the name as the tool reports it. The server brings spellings together, cuts off
  endings it does not know, and turns every unknown name into `other`; entries with the same
  result are added up.
- Body: at most 16 KiB.

Answer: `200` and the stats object. Before the first run of the daily job:

```json
{
  "generatedAt": null,
  "participants": 0,
  "you": {
    "tokens": 4800000000,
    "percentile": { "top": 51, "low": 27, "high": 74, "basis": "prior", "sample": 0 }
  },
  "models": [],
  "minGroup": 5
}
```

## GET /v1/stats

`Authorization: Bearer <installId>` or `Bearer <read token>`. Answer: `200` and the stats
object, or `403 not_a_participant` when nothing is stored for this id (never sent, deleted,
or expired).

```json
{
  "generatedAt": "2026-12-23T15:12:33.804Z",
  "participants": 45,
  "you": {
    "tokens": 4800000000,
    "percentile": { "top": 47, "low": 30, "high": 65, "basis": "blend", "sample": 45 }
  },
  "models": [
    { "model": "claude-opus-5-5", "tokens": 480000000000, "share": 0.78, "users": 45 },
    { "model": "gpt-6.3-astra", "tokens": 88000000000, "share": 0.14, "users": 20 },
    { "model": "gemini-4-neon", "tokens": 50000000000, "share": 0.08, "users": 10 },
    { "model": "other", "tokens": 980000000, "share": 0.0016, "users": 5 }
  ],
  "minGroup": 5
}
```

| Field | Meaning |
| --- | --- |
| `generatedAt` | when the shared figures were computed; `null` before the first time |
| `participants` | installs, rounded down (steps of 5; two digits from 100 on); 0 while fewer than 5 |
| `you.tokens` | the caller's stored total, exact |
| `you.percentile.top` | "top X %": estimated share of participants with at least as many tokens |
| `.low`, `.high` | roughly how far off it can be: `low <= top <= high`. All three have two significant digits, from 0.01 to 100 |
| `.basis` | `prior`: assumption only (fewer than 20 participants), `blend`: assumption and data, `empirical`: mostly data (500 and more) |
| `.sample` | the same number as `participants` |
| `models` | most tokens first, at most 50; only models of at least `minGroup` installs; may be empty |
| `.tokens`, `.share` | two digits; `share` (0 to 1) refers to the listed models |
| `.users` | installs that reported the model, rounded down like `participants` |

- Only `you` belongs to the caller. The rest changes once a day, shortly after 03:17 UTC;
  a submission shows up in it after the next run.
- Say "about" and "among participants". While `basis` is `prior`, say that the number is an
  assumption. It becomes more accurate with more participants.
- One participant counts for at most 10 times the total of the participant in the middle.
  `models[].tokens` can therefore be lower than the real sum; do not call it the total usage.
- `other` is a row like any other and stands where its tokens put it.

## DELETE /v1/submissions

`Authorization: Bearer <installId>`; the read token is refused (`403 invalid_token`).
Answer: `204` without a body, also when nothing was stored. Forget the install id only after
the `204`: without it nobody can ask for the deletion.

## POST /v1/shares

Makes or replaces the public page of one voyage. `Authorization: Bearer <key>`: a random UUID version 4 made only for
sharing. Do not use the install id of the ranking.

```json
{
  "name": "Mina",
  "listed": true,
  "models": [{ "model": "claude-opus-5-5", "tokens": 41000000000 }]
}
```

- Exactly these fields. `models` as in `/v1/submissions`, with the totals of 2026; the sum must not be larger than 1e15.
- `name`: `null`, or 1 to 20 letters, digits, spaces and `- _ ' & ·`. Anything that could work as an address is refused, also letters that look like a dot, a slash or a colon.
- `listed`: `true` shows the voyage in `/v1/signals`, without its name and link.

Answer: `200 {"id":"<16 characters>"}`. The page is `/s/<id>`; `?l=<language code>` sets the language of its title and
preview picture. The same key always has the same id, so the link stays when the numbers change.

## DELETE /v1/shares

`Authorization: Bearer <key>`. Answer: `204`, also when nothing was stored. Forget the key only after the `204`.

## GET /v1/signals

Voyages of people who chose to be shown: rounded tokens and up to three model names, largest first, at most 300 (chosen by chance when there are more).

```json
{ "signals": [{ "tokens": 51000000000, "models": ["claude-opus-5-5", "gpt-6.3-astra"] }] }
```

## Errors

```json
{ "error": { "code": "validation_failed", "message": "The body must be an object with exactly these fields: installId, models." } }
```

| Status | `code` | What to do |
| --- | --- | --- |
| 400 | `invalid_json` | fix the client |
| 403 | `invalid_token` | no valid id in `Authorization` |
| 403 | `not_a_participant` | offer to take part (again) |
| 403 | `link_blocked` | the operator took this link down; it can only be deleted |
| 404 | `not_found` | wrong path or method |
| 413 | `payload_too_large` | send fewer entries |
| 422 | `validation_failed` | the message names the first field that is wrong |
| 429 | `rate_limited` | wait `Retry-After` seconds (60) and try again. 10 writes and deletions together (of both kinds) and 60 reads a minute per network |
| 500 | `internal_error` | try again later |

An answer from Cloudflare itself may not be JSON: look at the status first.

`GET /v1/health` answers `{"ok":true}`; `GET /v1` describes the service in a few sentences.
`GET /` is the page for people (`site/`).
