/**
 * Fixed-window in-memory rate limiter keyed by an arbitrary string (e.g. userId + bucket).
 * Suitable for single-instance self-hosted deployments; multi-replica setups should
 * put a shared limiter (Redis / gateway) in front.
 */

export interface RateLimitDecision {
  allowed: boolean;
  limit: number;
  remaining: number;
  /** Milliseconds until the current window resets. */
  retryAfterMs: number;
}

export interface RateLimiter {
  consume(key: string, now?: number): RateLimitDecision;
  reset(): void;
}

export function createRateLimiter(options: { limit: number; windowMs: number; maxKeys?: number }): RateLimiter {
  const { limit, windowMs } = options;
  const maxKeys = options.maxKeys ?? 10_000;
  const windows = new Map<string, { start: number; count: number }>();

  return {
    consume(key: string, now: number = Date.now()): RateLimitDecision {
      if (limit <= 0) {
        return { allowed: true, limit, remaining: Number.POSITIVE_INFINITY, retryAfterMs: 0 };
      }

      let entry = windows.get(key);
      if (!entry || now - entry.start >= windowMs) {
        if (!entry && windows.size >= maxKeys) {
          for (const [k, v] of windows) {
            if (now - v.start >= windowMs) windows.delete(k);
          }
          if (windows.size >= maxKeys) {
            const oldest = windows.keys().next().value;
            if (oldest !== undefined) windows.delete(oldest);
          }
        }
        entry = { start: now, count: 0 };
        windows.set(key, entry);
      }

      const retryAfterMs = Math.max(0, entry.start + windowMs - now);
      if (entry.count >= limit) {
        return { allowed: false, limit, remaining: 0, retryAfterMs };
      }
      entry.count += 1;
      return { allowed: true, limit, remaining: limit - entry.count, retryAfterMs };
    },
    reset() {
      windows.clear();
    },
  };
}
