import { env } from "cloudflare:workers";
import { beforeEach, describe, expect, it } from "vitest";
import { handle, type AppEnv } from "../src/index";
import { bucketOf } from "../src/percentile";
import { clientNetwork } from "../src/ratelimit";
import { runDaily } from "../src/stats";

const DAY = 86_400_000;
const T0 = Date.UTC(2026, 11, 24, 3, 17);
const OPUS = "claude-opus-5-5";
const uuid = (n: number): string => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;

let calls = 0;
interface Options { body?: unknown; bearer?: string; ip?: string; now?: number; env?: AppEnv }
/** One request, from a network of its own unless `ip` is given, with the in-memory limiter. */
async function call(route: string, o: Options = {}): Promise<{ status: number; headers: Headers; body: any }> {
  const [method, path] = route.split(" ");
  const headers: Record<string, string> = { "CF-Connecting-IP": o.ip ?? `10.0.${calls >> 8}.${calls++ & 255}` };
  if (o.bearer) headers.Authorization = `Bearer ${o.bearer}`;
  const body = o.body === undefined || typeof o.body === "string" ? (o.body as string) : JSON.stringify(o.body);
  const response = await handle(new Request(`https://test${path}`, { method, headers, body }), o.env ?? { DB: env.DB, ASSETS: env.ASSETS }, o.now ?? T0);
  const text = await response.text();
  return { status: response.status, headers: response.headers, body: text ? JSON.parse(text) : undefined };
}
const post = (n: number, models: Record<string, number>, o: Options = {}) =>
  call("POST /v1/submissions", {
    body: { installId: uuid(n), models: Object.entries(models).map(([model, tokens]) => ({ model, tokens })) },
    ...o,
  });
const stats = (n: number) => call("GET /v1/stats", { bearer: uuid(n) });
const rows = async () => (await env.DB.prepare("SELECT * FROM usage ORDER BY id, model").all()).results;

beforeEach(() => env.DB.batch([env.DB.prepare("DELETE FROM usage"), env.DB.prepare("DELETE FROM summary")]));

describe("submission", () => {
  it("stores id hash, model, tokens and day, and nothing else", async () => {
    const answer = await post(1, { "anthropic/claude-opus-5-5-20260115": 5, "[pi] Claude-Opus-5-5": 7, "llm.acme.internal": 3, "my model": 4 });
    expect(answer.status).toBe(200);
    expect(answer.body).toMatchObject({ generatedAt: null, participants: 0, you: { tokens: 19 }, models: [], minGroup: 5 });
    const id = await sha256(uuid(1));
    const day = Date.UTC(2026, 11, 24) / DAY;
    expect(await rows()).toEqual([{ id, model: OPUS, tokens: 12, day }, { id, model: "other", tokens: 7, day }]);
  });

  it("replaces all earlier rows of the same install", async () => {
    await post(1, { [OPUS]: 5, "gpt-6": 5 });
    await post(2, { "gpt-6": 1 });
    expect((await post(1, { "gemini-2.5-pro": 9 }, { now: T0 + DAY })).body.you.tokens).toBe(9);
    expect((await rows()).map((r) => r.model).sort()).toEqual(["gemini-2.5-pro", "gpt-6"]);
  });

  it("refuses anything that is not exactly the documented body", async () => {
    const models = [{ model: OPUS, tokens: 1 }];
    const good = { installId: uuid(1), models };
    const bad: Array<[unknown, number]> = [
      ["{", 400], ["", 400],
      [{ ...good, pad: "x".repeat(16_384) }, 413],
      [[], 422], [null, 422], [{ models }, 422], [{ ...good, v: 1 }, 422],
      [{ ...good, installId: "00000000-0000-1000-8000-000000000001" }, 422],
      [{ ...good, models: [] }, 422], [{ ...good, models: Array(51).fill(models[0]) }, 422],
      [{ ...good, models: [{ model: OPUS }] }, 422], [{ ...good, models: [{ ...models[0], agent: "codex" }] }, 422],
      [{ ...good, models: [{ model: 1, tokens: 1 }] }, 422],
      ...[0, -1, 1.5, 1e15 + 1, "7", null].map((tokens): [unknown, number] => [{ ...good, models: [{ model: OPUS, tokens }] }, 422]),
    ];
    for (const [body, status] of bad) {
      const answer = await call("POST /v1/submissions", { body: body === null ? "null" : body });
      expect(answer.status, JSON.stringify(body)?.slice(0, 90)).toBe(status);
      expect(answer.body.error.code).toMatch(/^(invalid_json|payload_too_large|validation_failed)$/);
    }
    expect(await rows()).toEqual([]);
  });
});

describe("reading and deleting", () => {
  it("answers only participants; the read token reads but does not delete", async () => {
    expect(await stats(1)).toMatchObject({ status: 403, body: { error: { code: "not_a_participant" } } });
    expect(await call("GET /v1/stats")).toMatchObject({ status: 403, body: { error: { code: "invalid_token" } } });
    await post(1, { [OPUS]: 5 });
    await post(2, { [OPUS]: 5 });
    const readToken = await sha256(uuid(1));
    expect((await call("GET /v1/stats", { bearer: readToken })).body.you.tokens).toBe(5);
    expect((await call("DELETE /v1/submissions", { bearer: readToken })).status).toBe(403);
    expect((await call("DELETE /v1/submissions")).status).toBe(403);
    expect(await rows()).toHaveLength(2);
    for (let i = 0; i < 2; i++) {
      expect((await call("DELETE /v1/submissions", { bearer: uuid(1).toUpperCase() })).status).toBe(204);
    }
    expect((await stats(1)).status).toBe(403);
    expect((await stats(2)).status).toBe(200);
  });
});

describe("daily job", () => {
  it("lists models of 5 installs, rounds, and limits what one install counts for", async () => {
    for (let n = 1; n <= 5; n++) await post(n, { [OPUS]: 100, "gpt-6": 101, ...(n < 5 ? { "gemini-2.5-pro": 9 } : {}) });
    await post(6, { [OPUS]: 1e9 });
    expect((await stats(1)).body.models).toEqual([]); // nothing is shared before the job ran
    await runDaily(env.DB, T0);
    // The middle total is 210, so install 6 counts for 2100 instead of 1e9.
    const shared = {
      generatedAt: "2026-12-24T03:17:00.000Z",
      participants: 5,
      models: [
        { model: OPUS, tokens: 2600, share: 0.84, users: 5 },
        { model: "gpt-6", tokens: 510, share: 0.16, users: 5 },
      ],
      minGroup: 5,
    };
    expect((await stats(1)).body).toEqual({ ...shared, you: { tokens: 210, percentile: expect.objectContaining({ basis: "prior", sample: 5 }) } });
    // A submission changes only the sender's own block until the next run.
    expect((await post(7, { "gpt-6": 1e6 })).body).toMatchObject({ ...shared, you: { tokens: 1e6 } });
  });

  it("moves the percentile from the assumption to the data", async () => {
    for (let n = 0; n < 25; n++) await post(n, { [OPUS]: 1000 * 2 ** n });
    expect((await stats(24)).body.you.percentile).toMatchObject({ basis: "prior", sample: 0 });
    await runDaily(env.DB, T0);
    const [high, low] = [(await stats(24)).body, (await stats(0)).body];
    expect(high).toMatchObject({ participants: 25, you: { percentile: { basis: "blend", sample: 25 } } });
    // All of them are far below the assumed median of 5 billion, except the largest (17 billion).
    expect(high.you.percentile.top).toBeLessThan(low.you.percentile.top);
  });

  it("deletes rows older than 400 days", async () => {
    await post(1, { [OPUS]: 1 });
    await post(2, { [OPUS]: 1 }, { now: T0 + DAY });
    await runDaily(env.DB, T0 + 400 * DAY);
    expect(await rows()).toHaveLength(2);
    await runDaily(env.DB, T0 + 401 * DAY);
    expect(await rows()).toHaveLength(1);
    expect((await stats(1)).status).toBe(403);
  });

  it("works with an empty table and with the largest numbers", async () => {
    await runDaily(env.DB, T0);
    const huge = Object.fromEntries(Array.from({ length: 50 }, (_, i) => [`gpt-${i}`, 1e15]));
    for (let n = 1; n <= 5; n++) expect((await post(n, huge)).body.you.tokens).toBe(5e16);
    for (let n = 6; n <= 10; n++) await post(n, { "gpt-50": 1 }); // one model more than the answer lists
    await runDaily(env.DB, T0);
    expect((await stats(1)).body.models).toHaveLength(50);
    expect((await stats(1)).body.models[0]).toEqual({ model: "gpt-0", tokens: 5e15, share: 0.02, users: 5 });
  });

  it("uses the same buckets in SQL as in the code", async () => {
    for (const tokens of [1, 9, 10, 999, 1000, 12_589, 1e9, 5_011_872_336, 1e15, 5e16]) {
      const row = await env.DB.prepare("SELECT CAST(10 * log(?1) AS INTEGER) AS b").bind(tokens).first<{ b: number }>();
      expect(row!.b, String(tokens)).toBe(bucketOf(tokens));
    }
  });
});

describe("HTTP", () => {
  it("describes itself, allows any origin and has no other endpoints", async () => {
    expect((await call("GET /v1/health")).body).toEqual({ ok: true });
    expect((await call("GET /v1")).body.logs).toContain("IP address");
    const preflight = await call("OPTIONS /v1/stats");
    expect(preflight.status).toBe(204);
    expect(preflight.headers.get("Access-Control-Allow-Headers")).toBe("Authorization, Content-Type");
    for (const route of ["GET /nothing", "PUT /v1/submissions", "GET /v1/stats"]) {
      const answer = await call(route);
      expect(answer.status).toBeGreaterThanOrEqual(400);
      expect(answer.headers.get("Access-Control-Allow-Origin")).toBe("*");
    }
  });

  it("limits a network with the binding, and in memory without it", async () => {
    for (const limited of [env, { DB: env.DB, ASSETS: env.ASSETS }] as AppEnv[]) {
      // 21 writes touch at most two minutes, so one minute has more than 10.
      const answers = [];
      for (let i = 0; i < 21; i++) answers.push(await call("DELETE /v1/submissions", { bearer: uuid(1), ip: `2001:db8::${i}`, env: limited }));
      const refused = answers.filter((a) => a.status === 429);
      expect(refused.length).toBeGreaterThan(0);
      expect(refused[0]!.headers.get("Retry-After")).toBe("60");
      expect((await call("DELETE /v1/submissions", { bearer: uuid(1), ip: "2001:db8:0:1::1", env: limited })).status).toBe(204);
    }
  });

  it("gives the limiter a keyed hash that changes every day, never the address", async () => {
    const keys: string[] = [];
    const RL_READ = { limit: async ({ key }: { key: string }) => (keys.push(key), { success: true }) } as RateLimit;
    for (const [now, secret] of [[T0, "a"], [T0 + 1, "a"], [T0 + DAY, "a"], [T0, "b"]] as Array<[number, string]>) {
      await call("GET /v1/stats", { ip: "203.0.113.7", now, env: { DB: env.DB, ASSETS: env.ASSETS, RL_READ, RATE_KEY_SECRET: secret } });
    }
    expect(keys[0]).toMatch(/^[0-9a-f]{32}$/);
    expect(keys[1]).toBe(keys[0]);
    expect(new Set(keys).size).toBe(3); // another day or another secret: another key
    expect(clientNetwork("203.0.113.7")).toBe("203.0.113.7");
    expect(clientNetwork("2001:db8:1:2:a:b:c:d")).toBe("2001:db8:1:2");
    expect(clientNetwork("2001:db8::a:b:c:d")).toBe("2001:db8:0:0");
    expect(clientNetwork(null)).toBe("unknown");
  });
});

async function sha256(text: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, "0")).join("");
}
