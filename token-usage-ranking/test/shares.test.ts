import { env } from "cloudflare:workers";
import { beforeEach, describe, expect, it } from "vitest";
import { APP } from "../src/gen/meta.js";
import worker, { handle, type AppEnv } from "../src/index";

const DAY = 86_400_000;
const T0 = Date.UTC(2026, 11, 24, 3, 17);
const HOST = "https://voyage.test";
const OPUS = "claude-opus-5-5";
const key = (n: number): string => `00000000-0000-4000-9000-${String(n).padStart(12, "0")}`;

let calls = 0;
interface Options { body?: unknown; bearer?: string; now?: number; env?: Partial<AppEnv>; headers?: Record<string, string> }
/** One request from a network of its own, with the in-memory limiter. */
function call(route: string, o: Options = {}): Promise<Response> {
  const [method, path] = route.split(" ");
  const headers: Record<string, string> = { "CF-Connecting-IP": `10.1.${calls >> 8}.${calls++ & 255}`, ...o.headers };
  if (o.bearer) headers.Authorization = `Bearer ${o.bearer}`;
  const body = o.body === undefined ? undefined : JSON.stringify(o.body);
  return handle(new Request(HOST + path, { method, headers, body, redirect: "manual" }), { DB: env.DB, ASSETS: env.ASSETS, ...o.env }, o.now ?? T0);
}
const list = (models: Record<string, number>) => Object.entries(models).map(([model, tokens]) => ({ model, tokens }));
interface Fields { name?: unknown; listed?: unknown; models?: Record<string, number> }
const share = (n: number, { name = null, listed = false, models = { [OPUS]: 2_768_123_456 } }: Fields = {}, o: Options = {}) =>
  call("POST /v1/shares", { bearer: key(n), body: { name, listed, models: list(models) }, ...o });
const make = async (n: number, fields?: Fields, o?: Options): Promise<string> => ((await (await share(n, fields, o)).json()) as { id: string }).id;
const page = async (path: string, o?: Options) => (await call(`GET ${path}`, o)).text();
const signals = async (): Promise<Array<{ tokens: number; models: string[] }>> => ((await (await call("GET /v1/signals")).json()) as any).signals;
const rows = async () => (await env.DB.prepare("SELECT * FROM shares ORDER BY day, id").all()).results;

/** Tag attributes of a page: [["meta", { name, content }], …] */
function tags(text: string, name: string): Array<Record<string, string>> {
  return [...text.matchAll(new RegExp(`<${name}\\b([^>]*)>`, "g"))].map((m) => Object.fromEntries([...m[1]!.matchAll(/([\w:-]+)="([^"]*)"/g)].map((a) => [a[1], a[2]])));
}
const metas = (text: string) => Object.fromEntries(tags(text, "meta").map((m) => [m.property ?? m.name ?? "", m.content]));
const payload = (text: string) => JSON.parse(/<script type="application\/json" id="data">([^<]*)<\/script>/.exec(text)![1]!);

beforeEach(() => env.DB.batch(["shares", "blocked"].map((table) => env.DB.prepare(`DELETE FROM ${table}`))));

describe("POST and DELETE /v1/shares", () => {
  it("stores the five columns under a part of the key's hash", async () => {
    const answer = await share(1, { name: "Mina", listed: true, models: { "gpt-6": 3, "anthropic/claude-opus-5-5-20260115": 5, "llm.acme.internal": 1 } });
    expect(answer.status).toBe(200);
    expect(answer.headers.get("Access-Control-Allow-Origin")).toBe("*");
    const digest = new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(key(1))));
    const id = btoa(String.fromCharCode(...digest)).replaceAll("+", "-").replaceAll("/", "_").slice(0, 16);
    expect(await answer.json()).toEqual({ id });
    expect(await rows()).toEqual([{ id, name: "Mina", models: `[["${OPUS}",5],["gpt-6",3],["other",1]]`, listed: 1, day: T0 / DAY - (T0 % DAY) / DAY }]);
  });

  it("replaces the row of the same key and keeps the id", async () => {
    const id = await make(1, { name: "Mina", listed: true });
    await make(2);
    expect(await make(1, { models: { "gpt-6": 9 } }, { now: T0 + DAY })).toBe(id);
    expect(await make(1, { models: { "gpt-6": 9 } }, { bearer: key(1).toUpperCase(), now: T0 + DAY })).toBe(id);
    expect(await rows()).toHaveLength(2);
    expect((await rows())[1]).toMatchObject({ id, name: null, listed: 0, models: '[["gpt-6",9]]' });
  });

  it("refuses anything that is not exactly the documented request", async () => {
    const good = { name: null, listed: false, models: [{ model: OPUS, tokens: 1 }] };
    const bad: Array<[unknown, number]> = [
      [null, 422], [[], 422], [{ listed: false, models: good.models }, 422], [{ ...good, installId: key(1) }, 422],
      [{ ...good, listed: 1 }, 422], [{ ...good, listed: null }, 422], [{ ...good, name: 5 }, 422],
      [{ ...good, models: [] }, 422], [{ ...good, models: Array(51).fill(good.models[0]) }, 422],
      [{ ...good, models: [{ ...good.models[0], agent: "codex" }] }, 422],
      ...[0, -1, 1.5, 1e15 + 1, "7", null].map((tokens): [unknown, number] => [{ ...good, models: [{ model: OPUS, tokens }] }, 422]),
      [{ ...good, models: list({ [OPUS]: 1e15, "gpt-6": 1 }) }, 422],
      [{ ...good, name: "x".repeat(16_384) }, 413],
    ];
    for (const [body, status] of bad) expect((await call("POST /v1/shares", { bearer: key(1), body })).status, JSON.stringify(body).slice(0, 90)).toBe(status);
    for (const bearer of [undefined, "x", "00000000-0000-1000-8000-000000000001", "a".repeat(64)]) {
      expect((await call("POST /v1/shares", { bearer, body: good })).status).toBe(403);
      expect((await call("DELETE /v1/shares", { bearer })).status).toBe(403);
    }
    expect(await rows()).toEqual([]);
    expect((await share(1, { models: list1e15() })).status).toBe(200);
  });

  it("takes names of any script, and nothing that could be an address or trick the eye", async () => {
    const good: Record<string, string | null> = {
      "Mina": "Mina", "  김  지민 ": "김 지민", "\u1112\u1161\u11ab": "한", "山田　太郎": "山田 太郎", "Zoë O’Neil-Smith": "Zoë O’Neil-Smith", "محمد": "محمد", "मीना": "मीना",
      "Дмитрий_7": "Дмитрий_7", "A & B · C": "A & B · C", "٤٢": "٤٢", ["𝒜".repeat(20)]: "𝒜".repeat(20), "": null, "   ": null,
    };
    for (const [raw, name] of Object.entries(good)) {
      expect((await share(1, { name: raw })).status, raw).toBe(200);
      expect((await rows())[0]!.name, raw).toBe(name);
    }
    const bad = [
      "a.b", "example.com", "https://x", "x/y", "a:b", "a@b", "#tag", "<b>", "a\"b", "a`b", "$5", "50%", "(x)", "🙂", "x".repeat(21), "가".repeat(21),
      "a\nb", "a\tb", "a\u0000b", "a\u202eb", "\u2066a\u2069", "a\u200bb", "a\u200fb", "a\u00adb", "a\u2028b", "\u3164", "a\u3164b", "\u034f\u0301", "-", "_ _", "·", "\u0301",
      "evil\uA4F8com", "https\uA4FD\u3033\u3033evil", "a\u02D0b", "a\u02D1b", "a\u2CC6b", "a\u3035b", "a \u0338b",
    ];
    for (const name of bad) {
      const answer = await share(1, { name });
      expect(answer.status, JSON.stringify(name)).toBe(422);
      expect(await answer.json()).toMatchObject({ error: { code: "validation_failed" } });
    }
  });

  it("deletes with the key only, also twice; then page, picture and signal are gone", async () => {
    const id = await make(1, { listed: true });
    expect((await call("DELETE /v1/shares", { bearer: key(2) })).status).toBe(204);
    expect((await call(`GET /s/${id}`)).status).toBe(200);
    expect((await signals())).toHaveLength(1);
    for (let i = 0; i < 2; i++) expect((await call("DELETE /v1/shares", { bearer: key(1) })).status).toBe(204);
    expect((await call(`GET /s/${id}`)).status).toBe(404);
    expect((await call(`GET /s/${id}/og.jpg`)).status).toBe(404);
    expect(await signals()).toEqual([]);
  });

  it("does not let a link come back that the operator took down", async () => {
    const id = await make(1);
    await env.DB.batch([env.DB.prepare("INSERT INTO blocked VALUES (?1)").bind(id), env.DB.prepare("DELETE FROM shares WHERE id = ?1").bind(id)]);
    const answer = await share(1);
    expect([answer.status, ((await answer.json()) as any).error.code]).toEqual([403, "link_blocked"]);
    expect((await call(`GET /s/${id}`)).status).toBe(404);
    expect((await call("DELETE /v1/shares", { bearer: key(1) })).status).toBe(204);
    expect((await share(2)).status).toBe(200);
  });

  it("limits a network", async () => {
    const answers = [];
    for (let i = 0; i < 21; i++) answers.push((await share(1, {}, { headers: { "CF-Connecting-IP": "203.0.113.9" } })).status);
    expect(answers).toContain(429);
  });
});

describe("GET /v1/signals", () => {
  it("shows rounded tokens and three models of the listed ones, and nothing else", async () => {
    const id = await make(1, { name: "Mina", listed: true, models: { "gpt-6": 2_000_000_001, [OPUS]: 41_234_567_890, "gemini-2.5-pro": 7, "grok-4": 6 } });
    await make(2, { name: "Jun", listed: false });
    await make(3, { listed: true, models: { "gpt-6": 57_600_000_000 } });
    const answer = await call("GET /v1/signals");
    expect(answer.headers.get("Cache-Control")).toBe("public, max-age=60");
    expect(answer.headers.get("Access-Control-Allow-Origin")).toBe("*");
    const text = await answer.text();
    expect(JSON.parse(text)).toEqual({ signals: [{ tokens: 58e9, models: ["gpt-6"] }, { tokens: 43e9, models: [OPUS, "gpt-6", "gemini-2.5-pro"] }] });
    for (const hidden of [id, "Mina", "Jun", String(Math.floor(T0 / DAY)), "432345", "576"]) expect(text).not.toContain(hidden);
  });

  it("shows at most 300, chosen by chance", async () => {
    const insert = env.DB.prepare("INSERT INTO shares (id, name, models, listed, day) VALUES (?1, NULL, ?2, 1, ?3)");
    await env.DB.batch(Array.from({ length: 330 }, (_, i) => insert.bind(`id${i}`, `[["gpt-6",${(i + 1) * 1000}]]`, i)));
    const sum = (list: Array<{ tokens: number }>) => list.reduce((n, s) => n + s.tokens, 0);
    const answers = [];
    for (let i = 0; i < 6; i++) answers.push(await signals());
    for (const all of answers) expect(all).toHaveLength(300);
    expect(new Set(answers.map(sum)).size).toBeGreaterThan(1);
  });
});

describe("daily job", () => {
  it("deletes links that were not changed for more than 400 days", async () => {
    await make(1);
    await make(2, {}, { now: T0 + DAY });
    const run = (days: number) => worker.scheduled({ scheduledTime: T0 + days * DAY, cron: "", noRetry() {} } as ScheduledController, env);
    await run(400);
    expect(await rows()).toHaveLength(2);
    await run(401);
    expect(await rows()).toHaveLength(1);
  });
});

describe("pages", () => {
  it("/s/<id>: head, plain content and data for the app", async () => {
    const id = await make(1, { name: "Mina", models: { [OPUS]: 2_100_000_000, "gpt-6": 600_000_000, "acme-llm": 68_123_456 } });
    const answer = await call(`GET /s/${id}?l=en`);
    expect(answer.status).toBe(200);
    expect(Object.fromEntries(answer.headers)).toMatchObject({
      "content-type": "text/html; charset=utf-8", "x-content-type-options": "nosniff", "referrer-policy": "no-referrer", "x-robots-tag": "noindex", "cache-control": "private, no-cache, no-transform",
    });
    expect(answer.headers.get("Content-Security-Policy")).toMatch(/^default-src 'none'; script-src 'self'; /);
    const text = await answer.text(), meta = metas(text);
    expect(text).toMatch(/^<!doctype html>\n<html lang="en" dir="ltr">/);
    expect(meta).toMatchObject({
      robots: "noindex", "og:type": "website", "og:site_name": "Token Voyage", "og:title": "Mina’s 2026 token voyage: 2.8 billion tokens", "og:url": `${HOST}/s/${id}?l=en`,
      "og:locale": "en_US", "og:image:type": "image/jpeg", "og:image:width": "1200", "og:image:height": "630", "twitter:card": "summary_large_image", "theme-color": "#05060a",
    });
    expect(meta["og:description"]).toContain("27,700 km");
    expect(meta["og:image"]).toMatch(new RegExp(`^${HOST}/s/${id}/og\\.jpg\\?l=en&amp;v=[0-9a-f]{10}$`));
    expect(meta["twitter:image"]).toBe(meta["og:image"]);
    expect(meta["og:image:alt"]).toBe(meta["twitter:image:alt"]);
    for (const part of ["2,768,123,456 tokens", "27,700 km", "may be inaccurate", OPUS, "76%", "/en#install", APP.css, APP.js, ...["app", "stage", "gl", "overlay", "ui", "live", "plain"].map((x) => `id="${x}"`)]) expect(text).toContain(part);
    expect(tags(text, "main")).toEqual([{ id: "plain", lang: "en", dir: "ltr" }]);
    expect(tags(text, "a").map((a) => a.href)).toEqual(["/en#install", "/signals", "/en/privacy", "https://github.com/Zimins/token-voyage"]);
    expect(payload(text)).toEqual({
      year: "2026", web: { kind: "shared", name: "Mina", url: `${HOST}/s/${id}?l=en` }, generatedAt: null, today: null, ranking: { url: "" },
      days: { "2026-01-01": { shared: [[OPUS, 2_100_000_000], ["gpt-6", 600_000_000], ["other", 68_123_456]].map(([m, x]) => ({ m, i: 0, o: 0, w: 0, r: 0, x, c: 0 })) } },
    });
    await make(1, { name: "Mina", models: { [OPUS]: 2_100_000_001 } });
    expect(metas(await page(`/s/${id}?l=en`))["og:image"]).not.toBe(meta["og:image"]);
  });

  it("chooses the language from ?l=, then from the browser", async () => {
    const id = await make(1);
    const langOf = async (query: string, accept?: string) => /<html lang="([^"]+)" dir="(\w+)"/.exec(await page(`/s/${id}${query}`, { headers: accept ? { "Accept-Language": accept } : {} }))!.slice(1);
    expect(await langOf("?l=ko", "en")).toEqual(["ko", "ltr"]);
    expect(await langOf("?l=ar", "en")).toEqual(["ar", "rtl"]);
    expect(await langOf("?l=xx", "sv, pt-PT;q=0.9, en;q=0.5")).toEqual(["pt-BR", "ltr"]);
    expect(await langOf("", "zh-TW")).toEqual(["zh-Hant", "ltr"]);
    expect(await langOf("")).toEqual(["en", "ltr"]);
  });

  it("escapes everything, also a row that no check has seen", async () => {
    const evil = `</script><script>alert(1)</script>"'&<img src=x>`;
    await env.DB.prepare("INSERT INTO shares VALUES ('0123456789abcdef', ?1, ?2, 0, 1)").bind(evil, JSON.stringify([[evil, 5000]])).run();
    const text = await page("/s/0123456789abcdef?l=ko");
    expect(tags(text, "script")).toEqual([{ type: "application/json", id: "data" }, { src: APP.js }]);
    expect(tags(text, "img")).toEqual([]);
    expect(payload(text)).toMatchObject({ web: { name: evil }, days: { "2026-01-01": { shared: [{ m: evil }] } } });
    expect(metas(text)["og:title"]).toContain("&lt;/script&gt;&lt;script&gt;alert(1)&lt;/script&gt;&quot;&#39;&amp;");
  });

  it("/signals: the app without anybody's data, open to search engines", async () => {
    const answer = await call("GET /signals?l=ko");
    expect(answer.status).toBe(200);
    expect(answer.headers.get("X-Robots-Tag")).toBeNull();
    const text = await answer.text(), meta = metas(text);
    expect(meta.robots).toBeUndefined();
    const canonical = async (path: string) => tags(await page(path), "link").find((l) => l.rel === "canonical")?.href;
    expect(await Promise.all(["/signals?l=ko", "/signals/?l=ko&x=1", "/signals", "/signals?l=xx"].map(canonical))).toEqual([`${HOST}/signals?l=ko`, `${HOST}/signals?l=ko`, `${HOST}/signals`, `${HOST}/signals`]);
    expect(meta).toMatchObject({ "og:url": `${HOST}/signals?l=ko`, "og:image": `${HOST}/img/og-ko.jpg` });
    expect(payload(text)).toEqual({ year: "2026", web: { kind: "signals" }, generatedAt: null, today: null, days: {}, ranking: { url: "" } });
  });

  it("answers 404 with a small page when there is no such link", async () => {
    for (const path of ["/s/", "/s/x", "/s/0123456789abcdef", "/s/%3Cscript%3E", `/s/${"a".repeat(200)}`]) {
      const answer = await call(`GET ${path}?l=en`);
      expect(answer.status, path).toBe(404);
      expect(answer.headers.get("X-Robots-Tag")).toBe("noindex");
      expect(answer.headers.get("Content-Security-Policy")).toContain("default-src 'none'");
      const text = await answer.text();
      expect(metas(text)["og:image"]).toBe(`${HOST}/img/og-en.jpg`);
      expect(text).not.toMatch(/<script|\/app\//);
      for (const href of ["/en/privacy", "https://github.com/Zimins/token-voyage"]) expect(tags(text, "a").map((a) => a.href)).toContain(href);
    }
    for (const route of ["GET /s", "GET /s/0123456789abcdef/x", "GET /nothing", "POST /signals"]) expect((await (await call(route)).json() as any).error.code, route).toBe("not_found");
  });

  it("answers HEAD like GET, without a body", async () => {
    const id = await make(1);
    for (const [path, status] of [[`/s/${id}`, 200], ["/signals", 200], ["/s/0123456789abcdef", 404]] as const) {
      const answer = await call(`HEAD ${path}`);
      expect([answer.status, answer.headers.get("Content-Type"), await answer.text()]).toEqual([status, "text/html; charset=utf-8", ""]);
    }
  });
});

describe("preview picture", () => {
  it("is drawn once for each content, and only while the link exists", async () => {
    const id = await make(1), broken = { env: { ASSETS: { fetch: async () => { throw new Error("no files"); } } as unknown as Fetcher } };
    const answer = await call(`GET /s/${id}/og.jpg?l=en&v=1`);
    expect([answer.status, answer.headers.get("Content-Type"), answer.headers.get("X-Robots-Tag")]).toEqual([200, "image/jpeg", "noindex"]);
    const bytes = new Uint8Array(await answer.arrayBuffer());
    expect([...bytes.subarray(0, 3)]).toEqual([0xff, 0xd8, 0xff]);
    const same = await make(2, { name: "Mina", models: { "gpt-6": 2_768_123_457 } });
    const again = await call(`GET /s/${same}/og.jpg?l=en&v=2`, broken);
    expect([again.status, new Uint8Array(await again.arrayBuffer())]).toEqual([200, bytes]);
    await call("DELETE /v1/shares", { bearer: key(1) });
    expect((await call(`GET /s/${id}/og.jpg?l=en&v=1`)).status).toBe(404);
  });

  it("goes to the general picture when it cannot be drawn", async () => {
    const id = await make(1, { models: { "gpt-6": 777 } });
    const ASSETS = { fetch: async () => { throw new Error("no files"); } } as unknown as Fetcher;
    for (const [lang, file] of [["ko", "/img/og-ko.jpg"], ["fr", "/img/og-en.jpg"]]) {
      const answer = await call(`GET /s/${id}/og.jpg?l=${lang}`, { env: { ASSETS } });
      expect([answer.status, answer.headers.get("Location"), answer.headers.get("Cache-Control")]).toEqual([302, file, "no-store"]);
    }
  });
});

function list1e15(): Record<string, number> {
  return Object.fromEntries(Array.from({ length: 50 }, (_, i) => [`gpt-${i}`, 2e13]));
}
