import assert from "node:assert/strict";
import test from "node:test";
import { computeCodeChallenge, createPkceSession } from "../../../packages/sdk/src/pkce.ts";
import { buildQrSvgPath, computeFormatBits, computeVersionBits, encodeQrMatrix } from "../src/lib/qr-code.ts";
import {
  buildOAuthCallbackUrl,
  buildPairingUri,
  computePkceS256Challenge,
  formatPairingCode,
  generateOAuthHandoffCode,
  generatePairingCode,
  hashClientAuthCode,
  normalizePairingCode,
  PAIRING_CODE_ALPHABET,
  resolveCanonicalServerUrl,
  signBetterAuthSessionCookieValue,
  signHandoffCookiePayload,
  validateClientRedirectUri,
  verifyHandoffCookiePayload,
  verifyPkceS256,
} from "../src/server/client-auth-helpers.ts";
import {
  applyClientCorsHeaders,
  getClientCorsHeaders,
  handleClientCorsPreflight,
  isAllowedClientCorsOrigin,
} from "../src/server/client-cors.ts";

test("pairing codes use unambiguous alphabet, normalize cleanly, and hash distinctly by kind", () => {
  const code = generatePairingCode(6);
  assert.equal(code.length, 6);
  for (const ch of code) {
    assert.ok(PAIRING_CODE_ALPHABET.includes(ch), `Unexpected char: ${ch}`);
  }

  assert.equal(formatPairingCode("k7m3p9"), "K7M-3P9");
  assert.equal(normalizePairingCode(" k7m - 3p9 "), "K7M3P9");

  const hashA = hashClientAuthCode("qr_pairing", "k7m-3p9");
  const hashB = hashClientAuthCode("qr_pairing", "K7M3P9");
  const hashOAuth = hashClientAuthCode("oauth_handoff", "K7M3P9");
  assert.equal(hashA, hashB);
  assert.notEqual(hashA, hashOAuth);
});

test("PKCE S256 verification interoperates seamlessly with @evalia/sdk createPkceSession", () => {
  const pkce = createPkceSession();
  assert.equal(computePkceS256Challenge(pkce.codeVerifier), pkce.codeChallenge);
  assert.equal(computeCodeChallenge(pkce.codeVerifier), pkce.codeChallenge);
  assert.equal(verifyPkceS256(pkce.codeVerifier, pkce.codeChallenge), true);
  assert.equal(verifyPkceS256(`${pkce.codeVerifier}x`, pkce.codeChallenge), false);
  assert.equal(verifyPkceS256("too-short", pkce.codeChallenge), false);

  const handoff = generateOAuthHandoffCode();
  assert.ok(handoff.length >= 40);
});

test("validateClientRedirectUri blocks open redirects and permits only evalia://auth/callback", () => {
  assert.equal(validateClientRedirectUri(undefined), "evalia://auth/callback");
  assert.equal(validateClientRedirectUri("evalia://auth/callback"), "evalia://auth/callback");
  assert.equal(validateClientRedirectUri("https://evil.example.com/callback"), null);
  assert.equal(validateClientRedirectUri("evalia://evil/callback"), null);
  assert.equal(validateClientRedirectUri("evalia://auth/callback?injected=1"), null);
  assert.equal(validateClientRedirectUri("javascript:alert(1)"), null);

  const cb = buildOAuthCallbackUrl("evalia://auth/callback", { code: "c1", state: "s1" });
  assert.equal(cb, "evalia://auth/callback?code=c1&state=s1");

  const pairUri = buildPairingUri("https://evalia.example.com/", "k7m-3p9");
  assert.equal(pairUri, "evalia://pair?server=https%3A%2F%2Fevalia.example.com&code=K7M3P9");
});

test("signed handoff cookie rejects tampering and expiration", () => {
  const secret = "test-secret-with-at-least-32-characters";
  const pkce = createPkceSession();
  const now = 1_700_000_000_000;
  const cookie = signHandoffCookiePayload(
    {
      provider: "github",
      state: pkce.state,
      codeChallenge: pkce.codeChallenge,
      redirectUri: "evalia://auth/callback",
      issuedAt: now,
    },
    secret,
  );

  const valid = verifyHandoffCookiePayload(cookie, secret, now + 30_000);
  assert.ok(valid);
  assert.equal(valid.provider, "github");
  assert.equal(valid.state, pkce.state);

  // Wrong secret
  assert.equal(verifyHandoffCookiePayload(cookie, "different-secret-value-1234567890", now + 1000), null);
  // Tampered signature
  assert.equal(verifyHandoffCookiePayload(`${cookie}x`, secret, now + 1000), null);
  // Expired (> 5 minutes)
  assert.equal(verifyHandoffCookiePayload(cookie, secret, now + 301_000), null);
});

test("resolveCanonicalServerUrl respects forwarded reverse-proxy headers", () => {
  const req = new Request("http://127.0.0.1:3000/api/client/pairing", {
    headers: {
      "x-forwarded-proto": "https",
      "x-forwarded-host": "learn.example.com",
    },
  });
  assert.equal(resolveCanonicalServerUrl(req), "https://learn.example.com");

  const lanReq = new Request("http://192.168.1.50:3000/api/client/pairing", {
    headers: { host: "192.168.1.50:3000" },
  });
  assert.equal(resolveCanonicalServerUrl(lanReq), "http://192.168.1.50:3000");
});

test("controlled CORS only allows desktop shell origins and never wildcard", () => {
  assert.equal(isAllowedClientCorsOrigin("tauri://localhost", "production"), true);
  assert.equal(isAllowedClientCorsOrigin("http://tauri.localhost", "production"), true);
  assert.equal(isAllowedClientCorsOrigin("https://tauri.localhost", "production"), true);
  assert.equal(isAllowedClientCorsOrigin("http://localhost:1420", "development"), true);
  assert.equal(isAllowedClientCorsOrigin("http://localhost:1420", "production"), false);
  assert.equal(isAllowedClientCorsOrigin("https://evil.example.com", "development"), false);

  const allowedHeaders = getClientCorsHeaders(
    new Request("http://localhost:3000/api/client/bootstrap", {
      headers: { origin: "tauri://localhost" },
    }),
  );
  assert.equal(allowedHeaders["Access-Control-Allow-Origin"], "tauri://localhost");
  assert.equal(allowedHeaders["Access-Control-Expose-Headers"], "set-auth-token");

  const deniedHeaders = getClientCorsHeaders(
    new Request("http://localhost:3000/api/client/bootstrap", {
      headers: { origin: "https://evil.example.com" },
    }),
  );
  assert.equal(deniedHeaders["Access-Control-Allow-Origin"], undefined);
  assert.equal(deniedHeaders.Vary, "Origin");

  const okPreflight = handleClientCorsPreflight(
    new Request("http://localhost:3000/api/client/bootstrap", {
      method: "OPTIONS",
      headers: { origin: "http://tauri.localhost" },
    }),
  );
  assert.equal(okPreflight.status, 204);
  assert.equal(okPreflight.headers.get("access-control-allow-origin"), "http://tauri.localhost");

  const deniedPreflight = handleClientCorsPreflight(
    new Request("http://localhost:3000/api/client/bootstrap", {
      method: "OPTIONS",
      headers: { origin: "https://evil.example.com" },
    }),
  );
  assert.equal(deniedPreflight.status, 403);

  const patched = applyClientCorsHeaders(
    new Request("http://localhost:3000/api/client/bootstrap", {
      headers: { origin: "tauri://localhost" },
    }),
    new Response("ok", { headers: { Vary: "Accept-Encoding" } }),
  );
  assert.equal(patched.headers.get("access-control-allow-origin"), "tauri://localhost");
  assert.equal(patched.headers.get("vary"), "Accept-Encoding, Origin");
});

test("pure-TS QR encoder produces valid ISO/IEC 18004 matrices, version bits, and SVG paths", () => {
  // Known ISO/IEC 18004 BCH(18,6) version info bits
  assert.equal(computeVersionBits(7), 0x07c94);
  assert.equal(computeVersionBits(8), 0x085bc);
  assert.equal(computeVersionBits(9), 0x09a99);
  assert.equal(computeVersionBits(10), 0x0a4d3);

  // Known ISO/IEC 18004 EC Level M format bits for mask 0 (0b00_000 -> 0x5412)
  assert.equal(computeFormatBits(0), 0x5412);

  const pairingUri = "evalia://pair?server=https%3A%2F%2Fevalia.example.com&code=K7M3P9";
  const qr = encodeQrMatrix(pairingUri);
  assert.equal(qr.size, 17 + qr.version * 4);
  assert.equal(qr.modules.length, qr.size);
  // Top-left finder center (3x3 dark) and fixed dark module
  assert.equal(qr.modules[0]![0], true);
  assert.equal(qr.modules[3]![3], true);
  assert.equal(qr.modules[1]![1], false);
  assert.equal(qr.modules[4 * qr.version + 9]![8], true);

  const svg = buildQrSvgPath(qr.modules, 4);
  assert.equal(svg.viewBoxSize, qr.size + 8);
  assert.ok(svg.pathData.startsWith("M4,4h1v1h-1z"));

  // Version 7+ payload also encodes cleanly
  const longPayload = `evalia://pair?server=${encodeURIComponent(`https://very-long-subdomain.${"a".repeat(80)}.example.com`)}&code=K7M3P9`;
  const longQr = encodeQrMatrix(longPayload);
  assert.ok(longQr.version >= 7);

  // Overflow throws clean error
  assert.throws(() => encodeQrMatrix("x".repeat(300)), /too long/i);
});

test("signBetterAuthSessionCookieValue produces HMAC-SHA256 base64 compatible with Better Auth", async () => {
  const { createHmac } = await import("node:crypto");
  const token = "rawSessionTokenExample123456";
  const secret = "evalia-test-secret-32-characters-long";
  const signed = signBetterAuthSessionCookieValue(token, secret);
  const [rawPart, sigPart] = signed.split(".");
  assert.equal(rawPart, token);
  assert.equal(sigPart, createHmac("sha256", secret).update(token).digest("base64"));
});
