/**
 * token-usage-ranking: stores, per participant, a token total for each AI model, and shows
 * participants roughly where they stand; and serves the voyages that people share by a link.
 * Cloudflare Workers + D1.
 */
import { ApiError, json, noContent, preflight } from "./http";
import { readPage, type PageEnv } from "./page";
import { requireRate, type RateLimitEnv } from "./ratelimit";
import { expireShares, readSignals, removeShare, storeShare } from "./shares";
import { readStats, remove, runDaily, store } from "./stats";
import { readBearer, readShareKey, readShareRequest, readSubmission } from "./validate";

export type AppEnv = PageEnv & RateLimitEnv;

const ABOUT = {
  service: "token-usage-ranking",
  page: "https://2026tokenworld.lightsoft.dev/",
  description:
    "Ranking, optional and anonymous: a participant sends token totals per AI model for the last 30 days and sees an estimate of their place among the participants and which models are used. Share links, optional and public: the 2026 totals per model on a page, until they are deleted or have not been changed for 400 days.",
  logs: "The service keeps no request log. Cloudflare, which carries the traffic of this domain, keeps a sample of requests, which can include the IP address, in its security analytics for a limited time.",
};

async function answerFor(id: string, env: AppEnv): Promise<Response> {
  const stats = await readStats(env.DB, id);
  if (!stats) throw new ApiError(403, "not_a_participant", "Only installs that have sent their own usage can see this.");
  return json(stats);
}

async function route(request: Request, env: AppEnv, nowMs: number): Promise<Response> {
  switch (`${request.method} ${new URL(request.url).pathname}`) {
    case "GET /v1":
      return json(ABOUT);
    case "GET /v1/health":
      return json({ ok: true });
    case "POST /v1/submissions": {
      await requireRate("RL_WRITE", request, env, nowMs);
      const { id, models } = await readSubmission(request);
      await store(env.DB, id, models, Math.floor(nowMs / 86_400_000));
      return answerFor(id, env);
    }
    case "DELETE /v1/submissions":
      await requireRate("RL_WRITE", request, env, nowMs);
      await remove(env.DB, await readBearer(request, false));
      return noContent();
    case "GET /v1/stats":
      await requireRate("RL_READ", request, env, nowMs);
      return answerFor(await readBearer(request, true), env);
    case "POST /v1/shares": {
      await requireRate("RL_WRITE", request, env, nowMs);
      const id = await readShareKey(request);
      await storeShare(env.DB, id, await readShareRequest(request), Math.floor(nowMs / 86_400_000));
      return json({ id });
    }
    case "DELETE /v1/shares":
      await requireRate("RL_WRITE", request, env, nowMs);
      await removeShare(env.DB, await readShareKey(request));
      return noContent();
    case "GET /v1/signals":
      await requireRate("RL_READ", request, env, nowMs);
      return json({ signals: await readSignals(env.DB) }, 200, { "Cache-Control": "public, max-age=60" });
    default: {
      const head = request.method === "HEAD";
      const page = head || request.method === "GET" ? await readPage(request, env) : null;
      if (!page) throw new ApiError(404, "not_found", "No such endpoint.");
      return head ? new Response(null, page) : page;
    }
  }
}

/** The request handler with an explicit clock, for the tests. */
export async function handle(request: Request, env: AppEnv, nowMs: number): Promise<Response> {
  if (request.method === "OPTIONS") return preflight();
  try {
    return await route(request, env, nowMs);
  } catch (err) {
    if (err instanceof ApiError) {
      return json({ error: { code: err.code, message: err.message } }, err.status, err.headers);
    }
    // For local runs: in production no logs are kept.
    console.error("internal_error", String(err));
    return json({ error: { code: "internal_error", message: "Something went wrong on the server." } }, 500);
  }
}

export default {
  fetch: (request, env) => handle(request, env, Date.now()),
  scheduled: async (controller, env) => {
    await runDaily(env.DB, controller.scheduledTime);
    await expireShares(env.DB, controller.scheduledTime);
  },
} satisfies ExportedHandler<Env>;
