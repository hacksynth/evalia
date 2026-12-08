import { randomBytes } from "node:crypto";
import { createRateLimiter, type RateLimiter } from "@evalia/core";
import { clientAuthCodes, db, sessions, users } from "@evalia/db";
import { and, eq, gt, isNull, lt } from "drizzle-orm";
import { NextResponse } from "next/server";
import { type EvaliaSessionUser, getAuthMode } from "@/server/auth";
import {
  buildPairingUri,
  CLIENT_SESSION_TTL_DAYS,
  extractClientIp,
  formatPairingCode,
  generateOAuthHandoffCode,
  generatePairingCode,
  hashClientAuthCode,
  normalizePairingCode,
  OAUTH_HANDOFF_TTL_SECONDS,
  QR_PAIRING_TTL_SECONDS,
  resolveCanonicalServerUrl,
  verifyPkceS256,
} from "@/server/client-auth-helpers";

export interface IssuedClientSession {
  token: string;
  expiresAt: string;
  user: EvaliaSessionUser;
}

const globalForClientLimiters = globalThis as unknown as {
  __evaliaOAuthExchangeLimiter?: RateLimiter;
  __evaliaPairingRedeemLimiter?: RateLimiter;
  __evaliaPairingCreateLimiter?: RateLimiter;
};

function getOAuthExchangeLimiter(): RateLimiter {
  if (!globalForClientLimiters.__evaliaOAuthExchangeLimiter) {
    globalForClientLimiters.__evaliaOAuthExchangeLimiter = createRateLimiter({
      limit: 20,
      windowMs: 60_000,
    });
  }
  return globalForClientLimiters.__evaliaOAuthExchangeLimiter;
}

function getPairingRedeemLimiter(): RateLimiter {
  if (!globalForClientLimiters.__evaliaPairingRedeemLimiter) {
    globalForClientLimiters.__evaliaPairingRedeemLimiter = createRateLimiter({
      limit: 8,
      windowMs: 60_000,
    });
  }
  return globalForClientLimiters.__evaliaPairingRedeemLimiter;
}

function getPairingCreateLimiter(): RateLimiter {
  if (!globalForClientLimiters.__evaliaPairingCreateLimiter) {
    globalForClientLimiters.__evaliaPairingCreateLimiter = createRateLimiter({
      limit: 20,
      windowMs: 60_000,
    });
  }
  return globalForClientLimiters.__evaliaPairingCreateLimiter;
}

function buildRateLimitResponse(retryAfterMs: number, limit: number, message: string): NextResponse {
  const retryAfterSeconds = Math.max(1, Math.ceil(retryAfterMs / 1000));
  return NextResponse.json(
    { error: message, retryAfterSeconds },
    {
      status: 429,
      headers: {
        "Retry-After": String(retryAfterSeconds),
        "X-RateLimit-Limit": String(limit),
        "X-RateLimit-Remaining": "0",
      },
    },
  );
}

export function enforceOAuthExchangeRateLimit(request: Request): NextResponse | null {
  const ip = extractClientIp(request);
  const decision = getOAuthExchangeLimiter().consume(`client-oauth-exchange:${ip}`);
  if (decision.allowed) return null;
  return buildRateLimitResponse(
    decision.retryAfterMs,
    decision.limit,
    "Too many authorization exchange attempts. Please wait and try again.",
  );
}

export function enforcePairingRedeemRateLimit(request: Request): NextResponse | null {
  const ip = extractClientIp(request);
  const decision = getPairingRedeemLimiter().consume(`client-pairing-redeem:${ip}`);
  if (decision.allowed) return null;
  return buildRateLimitResponse(
    decision.retryAfterMs,
    decision.limit,
    "Too many pairing code attempts. Please wait before trying again.",
  );
}

export function enforcePairingCreateRateLimit(userId: string): NextResponse | null {
  const decision = getPairingCreateLimiter().consume(`client-pairing-create:${userId}`);
  if (decision.allowed) return null;
  return buildRateLimitResponse(
    decision.retryAfterMs,
    decision.limit,
    "Too many pairing codes generated. Please wait a moment.",
  );
}

export function getClientAuthSecret(): string {
  return process.env.BETTER_AUTH_SECRET ?? "evalia-dev-secret-change-in-production-32chars";
}

async function pruneExpiredCodes(): Promise<void> {
  try {
    const cutoff = new Date(Date.now() - 60 * 60 * 1000);
    await db.delete(clientAuthCodes).where(lt(clientAuthCodes.expiresAt, cutoff));
  } catch {
    // Best-effort cleanup
  }
}

export async function createClientSession(params: {
  userId: string;
  deviceName?: string | null;
  request: Request;
}): Promise<IssuedClientSession | null> {
  const [dbUser] = await db.select().from(users).where(eq(users.id, params.userId));
  if (!dbUser) return null;

  const sessionId = randomBytes(18).toString("base64url");
  // Raw base64url token without dots — Better Auth bearer() plugin signs and verifies it directly.
  const token = randomBytes(32).toString("base64url");
  const now = new Date();
  const expiresAt = new Date(now.getTime() + CLIENT_SESSION_TTL_DAYS * 24 * 60 * 60 * 1000);

  const clientHeader = params.request.headers.get("x-evalia-client")?.trim();
  const reqUa = params.request.headers.get("user-agent")?.trim();
  const uaParts = [params.deviceName?.trim(), clientHeader, reqUa].filter(Boolean);
  const userAgent = uaParts.join(" | ").slice(0, 500) || "Evalia Client";
  const ipAddress = extractClientIp(params.request);

  await db.insert(sessions).values({
    id: sessionId,
    token,
    userId: dbUser.id,
    expiresAt,
    ipAddress: ipAddress === "unknown" ? null : ipAddress,
    userAgent,
    createdAt: now,
    updatedAt: now,
  });

  return {
    token,
    expiresAt: expiresAt.toISOString(),
    user: {
      id: dbUser.id,
      name: dbUser.name,
      email: dbUser.email,
      role: dbUser.role,
      locale: dbUser.locale,
      isLocalSingleUser: getAuthMode() === "local_single_user",
    },
  };
}

export async function issueOAuthHandoffCode(params: {
  userId: string;
  codeChallenge: string;
}): Promise<{ code: string; expiresAt: string }> {
  const code = generateOAuthHandoffCode();
  const codeHash = hashClientAuthCode("oauth_handoff", code);
  const expiresAt = new Date(Date.now() + OAUTH_HANDOFF_TTL_SECONDS * 1000);

  await db.insert(clientAuthCodes).values({
    codeHash,
    kind: "oauth_handoff",
    userId: params.userId,
    codeChallenge: params.codeChallenge,
    expiresAt,
  });

  void pruneExpiredCodes();
  return { code, expiresAt: expiresAt.toISOString() };
}

export async function issuePairingCode(params: {
  userId: string;
  request: Request;
  deviceLabel?: string | null;
}): Promise<{
  code: string;
  formattedCode: string;
  pairingUri: string;
  serverUrl: string;
  expiresAt: string;
  ttlSeconds: number;
}> {
  const serverUrl = resolveCanonicalServerUrl(params.request);
  const expiresAt = new Date(Date.now() + QR_PAIRING_TTL_SECONDS * 1000);

  let code = "";
  for (let attempt = 0; attempt < 5; attempt++) {
    const candidate = generatePairingCode(6);
    const codeHash = hashClientAuthCode("qr_pairing", candidate);
    try {
      await db.insert(clientAuthCodes).values({
        codeHash,
        kind: "qr_pairing",
        userId: params.userId,
        deviceLabel: params.deviceLabel?.trim() || null,
        expiresAt,
      });
      code = candidate;
      break;
    } catch {
      // Retry on exceedingly rare unique collision
    }
  }

  if (!code) {
    throw new Error("Failed to generate a unique pairing code");
  }

  void pruneExpiredCodes();

  return {
    code,
    formattedCode: formatPairingCode(code),
    pairingUri: buildPairingUri(serverUrl, code),
    serverUrl,
    expiresAt: expiresAt.toISOString(),
    ttlSeconds: QR_PAIRING_TTL_SECONDS,
  };
}

export type RedeemCodeResult =
  | { ok: true; session: IssuedClientSession }
  | { ok: false; status: number; error: string };

export async function redeemOAuthHandoffCode(params: {
  code: string;
  codeVerifier: string;
  deviceName?: string;
  request: Request;
}): Promise<RedeemCodeResult> {
  const codeHash = hashClientAuthCode("oauth_handoff", params.code);
  const now = new Date();

  const [record] = await db
    .select()
    .from(clientAuthCodes)
    .where(
      and(
        eq(clientAuthCodes.codeHash, codeHash),
        eq(clientAuthCodes.kind, "oauth_handoff"),
        isNull(clientAuthCodes.consumedAt),
        gt(clientAuthCodes.expiresAt, now),
      ),
    );

  if (!record?.codeChallenge) {
    return { ok: false, status: 400, error: "Invalid or expired authorization code." };
  }

  if (!verifyPkceS256(params.codeVerifier, record.codeChallenge)) {
    return { ok: false, status: 400, error: "PKCE code verifier mismatch." };
  }

  const [consumed] = await db
    .update(clientAuthCodes)
    .set({
      consumedAt: now,
      deviceLabel: params.deviceName?.trim() || record.deviceLabel || null,
    })
    .where(
      and(
        eq(clientAuthCodes.id, record.id),
        isNull(clientAuthCodes.consumedAt),
        gt(clientAuthCodes.expiresAt, now),
      ),
    )
    .returning();

  if (!consumed) {
    return { ok: false, status: 400, error: "Authorization code has already been used." };
  }

  const session = await createClientSession({
    userId: consumed.userId,
    deviceName: params.deviceName,
    request: params.request,
  });
  if (!session) {
    return { ok: false, status: 404, error: "Associated user account no longer exists." };
  }

  return { ok: true, session };
}

export async function redeemPairingCode(params: {
  code: string;
  deviceName?: string;
  request: Request;
}): Promise<RedeemCodeResult> {
  const normalized = normalizePairingCode(params.code);
  if (normalized.length < 4 || normalized.length > 32) {
    return { ok: false, status: 400, error: "Invalid pairing code format." };
  }

  const codeHash = hashClientAuthCode("qr_pairing", normalized);
  const now = new Date();

  const [consumed] = await db
    .update(clientAuthCodes)
    .set({
      consumedAt: now,
      deviceLabel: params.deviceName?.trim() || null,
    })
    .where(
      and(
        eq(clientAuthCodes.codeHash, codeHash),
        eq(clientAuthCodes.kind, "qr_pairing"),
        isNull(clientAuthCodes.consumedAt),
        gt(clientAuthCodes.expiresAt, now),
      ),
    )
    .returning();

  if (!consumed) {
    return { ok: false, status: 400, error: "Invalid, expired, or already-used pairing code." };
  }

  const session = await createClientSession({
    userId: consumed.userId,
    deviceName: params.deviceName,
    request: params.request,
  });
  if (!session) {
    return { ok: false, status: 404, error: "Associated user account no longer exists." };
  }

  return { ok: true, session };
}
