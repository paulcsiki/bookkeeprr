export type RateLimiter = {
  /** Records a hit for `key`; returns true when the call is allowed. */
  check(key: string): boolean;
  /** Test helper: forget every counter. */
  reset(): void;
};

const ALL: RateLimiter[] = [];

/**
 * Sliding-window in-memory limiter with its own key map, so limiters with
 * different windows never sweep or crowd out each other's counters. The map is
 * bounded: past `maxKeys` it sweeps keys whose hits are all outside the window,
 * and if still full it rejects new keys rather than growing.
 */
export function createRateLimiter(opts: {
  windowMs: number;
  limit: number;
  maxKeys?: number;
}): RateLimiter {
  const { windowMs, limit } = opts;
  const maxKeys = opts.maxKeys ?? 10_000;
  const hits = new Map<string, number[]>();

  function sweep(now: number): void {
    for (const [k, v] of hits) {
      if (v.every((t) => now - t >= windowMs)) hits.delete(k);
    }
  }

  const limiter: RateLimiter = {
    check(key) {
      const now = Date.now();
      const existing = hits.get(key);
      if (existing === undefined && hits.size >= maxKeys) {
        sweep(now);
        if (hits.size >= maxKeys) return false;
      }
      const recent = (existing ?? []).filter((t) => now - t < windowMs);
      if (recent.length >= limit) {
        hits.set(key, recent);
        return false;
      }
      recent.push(now);
      hits.set(key, recent);
      return true;
    },
    reset() {
      hits.clear();
    },
  };
  ALL.push(limiter);
  return limiter;
}

const REGISTER_WINDOW_MS = 60 * 60 * 1000;

/** Dynamic client registration, per client IP: 20 per hour. */
export const registerPerIpLimiter = createRateLimiter({
  windowMs: REGISTER_WINDOW_MS,
  limit: 20,
});

/** Dynamic client registration, global ceiling across all IPs: 200 per hour. */
export const registerGlobalLimiter = createRateLimiter({
  windowMs: REGISTER_WINDOW_MS,
  limit: 200,
  maxKeys: 1,
});

/** Token endpoint, per client IP: 120 per minute. */
export const tokenLimiter = createRateLimiter({ windowMs: 60 * 1000, limit: 120 });

/** Test helper: reset every limiter created through createRateLimiter. */
export function resetRateLimits(): void {
  for (const l of ALL) l.reset();
}
