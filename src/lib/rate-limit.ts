// ---------------------------------------------------------------------------
// In-memory sliding-window rate limiter for authentication endpoints.
// Protects the 6-digit patient-portal access code and clinician passwords
// from online brute-force within a single server instance.
// Documented limitation: per-instance memory only — a multi-replica deployment
// would need a shared store (e.g. Redis); noted in the README limitations.
// ---------------------------------------------------------------------------

interface Bucket {
  hits: number[];
}

const g = globalThis as unknown as { __svRateBuckets?: Map<string, Bucket> };

function buckets(): Map<string, Bucket> {
  if (!g.__svRateBuckets) g.__svRateBuckets = new Map();
  return g.__svRateBuckets;
}

export interface RateResult {
  ok: boolean;
  remaining: number;
  retryAfterSec: number;
}

/**
 * Records a hit for `key` and returns whether it is allowed.
 * Sliding window: at most `limit` hits per `windowMs`.
 */
export function rateLimit(key: string, limit: number, windowMs: number): RateResult {
  const now = Date.now();
  const map = buckets();
  const b = map.get(key) ?? { hits: [] };
  b.hits = b.hits.filter((t) => now - t < windowMs);
  if (b.hits.length >= limit) {
    const oldest = b.hits[0];
    map.set(key, b);
    return {
      ok: false,
      remaining: 0,
      retryAfterSec: Math.max(1, Math.ceil((oldest + windowMs - now) / 1000)),
    };
  }
  b.hits.push(now);
  map.set(key, b);
  // opportunistic cleanup to bound memory
  if (map.size > 10_000) {
    for (const [k, v] of map) {
      if (v.hits.every((t) => now - t >= windowMs)) map.delete(k);
    }
  }
  return { ok: true, remaining: limit - b.hits.length, retryAfterSec: 0 };
}

/** Test helper — clears all buckets (used by the self-test suite). */
export function resetRateLimits() {
  buckets().clear();
}

/** Best-effort client IP from proxy headers (sandbox gateway sets these). */
export function clientIp(req: Request): string {
  const fwd = req.headers.get("x-forwarded-for") || req.headers.get("x-real-ip");
  return fwd?.split(",")[0]?.trim() || "local";
}
