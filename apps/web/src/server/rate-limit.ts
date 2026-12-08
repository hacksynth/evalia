import { createRateLimiter, type RateLimiter } from "@evalia/core";
import { NextResponse } from "next/server";

/**
 * Per-user limit on AI-backed endpoints, protecting BYOK quota from runaway clients.
 * EVALIA_AI_RATE_LIMIT_PER_MINUTE (default 30); set 0 to disable.
 */
function readLimit(): number {
  const raw = Number(process.env.EVALIA_AI_RATE_LIMIT_PER_MINUTE ?? "30");
  return Number.isFinite(raw) && raw >= 0 ? Math.floor(raw) : 30;
}

const globalForLimiter = globalThis as unknown as { __evaliaAiLimiter?: RateLimiter };
if (!globalForLimiter.__evaliaAiLimiter) {
  globalForLimiter.__evaliaAiLimiter = createRateLimiter({ limit: readLimit(), windowMs: 60_000 });
}
const aiLimiter = globalForLimiter.__evaliaAiLimiter;

/** Returns a 429 response when the user exceeded the AI rate limit, otherwise null. */
export function enforceAiRateLimit(userId: string): NextResponse | null {
  const decision = aiLimiter.consume(`ai:${userId}`);
  if (decision.allowed) return null;
  const retryAfterSeconds = Math.max(1, Math.ceil(decision.retryAfterMs / 1000));
  return NextResponse.json(
    { error: "Too many AI requests. Please slow down and try again shortly.", retryAfterSeconds },
    {
      status: 429,
      headers: {
        "Retry-After": String(retryAfterSeconds),
        "X-RateLimit-Limit": String(decision.limit),
        "X-RateLimit-Remaining": "0",
      },
    },
  );
}
