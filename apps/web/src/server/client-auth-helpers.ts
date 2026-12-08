import { createHash, createHmac, randomBytes, timingSafeEqual } from "node:crypto";

export const CLIENT_PROTOCOL_VERSION = 1;
export const OAUTH_HANDOFF_TTL_SECONDS = 60;
export const QR_PAIRING_TTL_SECONDS = 300;
export const HANDOFF_COOKIE_TTL_SECONDS = 300;
export const CLIENT_SESSION_TTL_DAYS = 30;
export const HANDOFF_COOKIE_NAME = "evalia_client_oauth_handoff";
export const DEFAULT_CLIENT_REDIRECT_URI = "evalia://auth/callback";

/**
 * 32-character unambiguous uppercase alphabet (no 0/O, 1/I/L).
 * 32 is a power of 2, so `byte & 31` has zero modulo bias.
 */
export const PAIRING_CODE_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";

export interface OAuthHandoffCookiePayload {
  provider: string;
  state: string;
  codeChallenge: string;
  redirectUri: string;
  issuedAt: number;
}

export function generatePairingCode(length = 6): string {
  const bytes = randomBytes(length);
  let out = "";
  for (let i = 0; i < length; i++) {
    out += PAIRING_CODE_ALPHABET[bytes[i]! & 31]!;
  }
  return out;
}

export function normalizePairingCode(raw: string): string {
  return raw.replace(/[\s-]+/g, "").trim().toUpperCase();
}

export function formatPairingCode(code: string): string {
  const normalized = normalizePairingCode(code);
  if (normalized.length === 6) {
    return `${normalized.slice(0, 3)}-${normalized.slice(3)}`;
  }
  return normalized;
}

export function generateOAuthHandoffCode(): string {
  return randomBytes(32).toString("base64url");
}

export function hashClientAuthCode(
  kind: "oauth_handoff" | "qr_pairing",
  rawCode: string,
): string {
  const canonical = kind === "qr_pairing" ? normalizePairingCode(rawCode) : rawCode.trim();
  return createHash("sha256").update(`${kind}:${canonical}`, "utf8").digest("hex");
}

export function computePkceS256Challenge(codeVerifier: string): string {
  return createHash("sha256").update(codeVerifier, "ascii").digest("base64url");
}

/**
 * RFC 7636 PKCE verifier validation: 43..128 chars from [A-Za-z0-9-._~].
 */
export function isValidPkceVerifier(verifier: string): boolean {
  return /^[A-Za-z0-9._~-]{43,128}$/.test(verifier);
}

/**
 * RFC 7636 S256 challenge validation: base64url string of 43..128 chars.
 */
export function isValidPkceChallenge(challenge: string): boolean {
  return /^[A-Za-z0-9_-]{43,128}$/.test(challenge);
}

export function isValidOAuthState(state: string): boolean {
  return /^[A-Za-z0-9._~-]{8,256}$/.test(state);
}

export function verifyPkceS256(codeVerifier: string, expectedChallenge: string): boolean {
  if (!isValidPkceVerifier(codeVerifier) || !isValidPkceChallenge(expectedChallenge)) {
    return false;
  }
  const actual = Buffer.from(computePkceS256Challenge(codeVerifier), "utf8");
  const expected = Buffer.from(expectedChallenge, "utf8");
  if (actual.length !== expected.length) return false;
  return timingSafeEqual(actual, expected);
}

/**
 * Strictly restricts OAuth handoff redirects to the Evalia native deep-link callback.
 */
export function validateClientRedirectUri(raw: string | null | undefined): string | null {
  if (!raw?.trim()) return DEFAULT_CLIENT_REDIRECT_URI;
  const trimmed = raw.trim();
  if (/[\r\n]/.test(trimmed)) return null;
  try {
    const parsed = new URL(trimmed);
    if (
      parsed.protocol === "evalia:" &&
      parsed.hostname === "auth" &&
      parsed.pathname === "/callback" &&
      !parsed.username &&
      !parsed.password &&
      !parsed.search &&
      !parsed.hash
    ) {
      return DEFAULT_CLIENT_REDIRECT_URI;
    }
    return null;
  } catch {
    return null;
  }
}

export function buildOAuthCallbackUrl(
  redirectUri: string,
  params: { code?: string; state: string; error?: string },
): string {
  const url = new URL(redirectUri);
  if (params.code) url.searchParams.set("code", params.code);
  if (params.error) url.searchParams.set("error", params.error);
  url.searchParams.set("state", params.state);
  return url.toString();
}

export function buildPairingUri(serverUrl: string, code: string): string {
  const normalizedServer = serverUrl.trim().replace(/\/+$/, "");
  const normalizedCode = normalizePairingCode(code);
  const url = new URL("evalia://pair");
  url.searchParams.set("server", normalizedServer);
  url.searchParams.set("code", normalizedCode);
  return url.toString();
}

export function signHandoffCookiePayload(
  payload: OAuthHandoffCookiePayload,
  secret: string,
): string {
  const body = Buffer.from(JSON.stringify(payload), "utf8").toString("base64url");
  const sig = createHmac("sha256", secret).update(body, "utf8").digest("base64url");
  return `${body}.${sig}`;
}

export function verifyHandoffCookiePayload(
  cookieValue: string | null | undefined,
  secret: string,
  nowMs: number = Date.now(),
): OAuthHandoffCookiePayload | null {
  if (!cookieValue) return null;
  const dotIdx = cookieValue.indexOf(".");
  if (dotIdx <= 0 || dotIdx !== cookieValue.lastIndexOf(".")) return null;

  const body = cookieValue.slice(0, dotIdx);
  const sig = cookieValue.slice(dotIdx + 1);
  if (!body || !sig) return null;

  const expectedSig = createHmac("sha256", secret).update(body, "utf8").digest("base64url");
  const sigBuf = Buffer.from(sig, "utf8");
  const expectedBuf = Buffer.from(expectedSig, "utf8");
  if (sigBuf.length !== expectedBuf.length || !timingSafeEqual(sigBuf, expectedBuf)) {
    return null;
  }

  try {
    const parsed = JSON.parse(Buffer.from(body, "base64url").toString("utf8")) as Partial<OAuthHandoffCookiePayload>;
    if (
      typeof parsed.provider !== "string" ||
      typeof parsed.state !== "string" ||
      typeof parsed.codeChallenge !== "string" ||
      typeof parsed.redirectUri !== "string" ||
      typeof parsed.issuedAt !== "number"
    ) {
      return null;
    }

    if (!isValidOAuthState(parsed.state) || !isValidPkceChallenge(parsed.codeChallenge)) {
      return null;
    }

    const validRedirect = validateClientRedirectUri(parsed.redirectUri);
    if (!validRedirect) return null;

    if (nowMs - parsed.issuedAt > HANDOFF_COOKIE_TTL_SECONDS * 1000 || parsed.issuedAt > nowMs + 10_000) {
      return null;
    }

    return {
      provider: parsed.provider,
      state: parsed.state,
      codeChallenge: parsed.codeChallenge,
      redirectUri: validRedirect,
      issuedAt: parsed.issuedAt,
    };
  } catch {
    return null;
  }
}

export function extractClientIp(request: Request): string {
  const forwarded = request.headers.get("x-forwarded-for");
  if (forwarded) {
    const first = forwarded.split(",")[0]?.trim();
    if (first) return first;
  }
  const realIp = request.headers.get("x-real-ip")?.trim();
  if (realIp) return realIp;
  return "unknown";
}

export function resolveCanonicalServerUrl(
  request: Request,
  fallbackUrl: string = process.env.BETTER_AUTH_URL ??
    process.env.NEXT_PUBLIC_APP_URL ??
    "http://localhost:3000",
): string {
  const forwardedHost = request.headers.get("x-forwarded-host")?.split(",")[0]?.trim();
  const host = forwardedHost || request.headers.get("host")?.trim();
  if (host && !host.startsWith("0.0.0.0")) {
    const forwardedProto = request.headers.get("x-forwarded-proto")?.split(",")[0]?.trim();
    let proto = forwardedProto;
    if (!proto) {
      try {
        proto = new URL(request.url).protocol.replace(/:$/, "");
      } catch {
        proto = "http";
      }
    }
    if (proto === "http" || proto === "https") {
      return `${proto}://${host}`.replace(/\/+$/, "");
    }
  }
  return fallbackUrl.trim().replace(/\/+$/, "");
}

/**
 * Produces a Better Auth / better-call compatible signed session cookie value:
 * `<rawToken>.<base64(HMAC-SHA256(secret, rawToken))>`.
 */
export function signBetterAuthSessionCookieValue(rawToken: string, secret: string): string {
  const signature = createHmac("sha256", secret).update(rawToken).digest("base64");
  return `${rawToken}.${signature}`;
}
