/**
 * Requests per client network and minute. The limiter never sees an address: its key is a
 * hash of a secret, the UTC day, the limiter's name and the network, so it changes every day
 * and cannot be turned back without the secret. It is not written to the database or a log.
 */
import { ApiError } from "./http";

/** Per 60 seconds. The bindings in wrangler.jsonc have the same numbers. */
const LIMITS = { RL_WRITE: 10, RL_READ: 60 };

export type RateLimitEnv = { RL_WRITE?: RateLimit; RL_READ?: RateLimit; RATE_KEY_SECRET?: string };

/** An IPv4 address as it is, an IPv6 address cut to its /64: one subscriber has a whole /64. */
export function clientNetwork(address: string | null): string {
  if (!address?.includes(":")) return address ?? "unknown";
  const [head, tail] = address.split("::").map((half) => (half ? half.split(":") : []));
  const zeros = Array<string>(Math.max(0, 8 - head!.length - (tail?.length ?? 0))).fill("0");
  return [...head!, ...zeros, ...(tail ?? [])].slice(0, 4).join(":");
}

/** Stands in for RATE_KEY_SECRET where none is set. */
let isolateSecret: string | undefined;

/** Counts of the current minute; used when a binding is missing or fails. Each isolate has its own. */
let minute = 0;
let counts = new Map<string, number>();

function allowInMemory(key: string, limit: number, nowMs: number): boolean {
  const now = Math.floor(nowMs / 60_000);
  if (now !== minute) {
    minute = now;
    counts = new Map();
  }
  const count = (counts.get(key) ?? 0) + 1;
  counts.set(key, count);
  return count <= limit;
}

/** Throws 429 when the client's network has used up its minute. */
export async function requireRate(
  name: keyof typeof LIMITS,
  request: Request,
  env: RateLimitEnv,
  nowMs: number,
): Promise<void> {
  const secret = env.RATE_KEY_SECRET || (isolateSecret ??= crypto.randomUUID());
  const day = Math.floor(nowMs / 86_400_000);
  const text = `${secret}\n${day}\n${name}\n${clientNetwork(request.headers.get("CF-Connecting-IP"))}`;
  const digest = new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text)));
  const key = Array.from(digest.subarray(0, 16), (b) => b.toString(16).padStart(2, "0")).join("");

  const outcome = await env[name]?.limit({ key }).catch(() => undefined);
  if (outcome ? outcome.success : allowInMemory(key, LIMITS[name], nowMs)) return;
  throw new ApiError(429, "rate_limited", "Too many requests. Please try again in a minute.", { "Retry-After": "60" });
}
