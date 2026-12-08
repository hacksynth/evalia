import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import test from "node:test";
import {
  buildClientOAuthStartUrl,
  computeCodeChallenge,
  createPkceSession,
  generateCodeVerifier,
} from "../src/pkce.ts";

test("computeCodeChallenge matches RFC 7636 Appendix B test vector and Node crypto SHA-256", () => {
  // RFC 7636 Appendix B official test vector
  const verifier = "dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk";
  const expectedChallenge = "E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM";
  assert.equal(computeCodeChallenge(verifier), expectedChallenge);

  // Cross-check random verifier against node:crypto
  const generated = generateCodeVerifier(48);
  assert.ok(generated.length >= 43 && generated.length <= 128);
  assert.match(generated, /^[A-Za-z0-9_-]+$/);

  const nodeDigest = createHash("sha256").update(generated, "ascii").digest("base64url");
  assert.equal(computeCodeChallenge(generated), nodeDigest);
});

test("createPkceSession produces consistent verifier/challenge pair and buildClientOAuthStartUrl encodes params", () => {
  const session = createPkceSession();
  assert.equal(session.codeChallengeMethod, "S256");
  assert.equal(computeCodeChallenge(session.codeVerifier), session.codeChallenge);
  assert.ok(session.state.length >= 16);

  const startUrl = buildClientOAuthStartUrl("https://evalia.example.com/", {
    provider: "github",
    state: session.state,
    codeChallenge: session.codeChallenge,
  });

  const parsed = new URL(startUrl);
  assert.equal(parsed.origin, "https://evalia.example.com");
  assert.equal(parsed.pathname, "/api/client/auth/start");
  assert.equal(parsed.searchParams.get("provider"), "github");
  assert.equal(parsed.searchParams.get("state"), session.state);
  assert.equal(parsed.searchParams.get("code_challenge"), session.codeChallenge);
  assert.equal(parsed.searchParams.get("code_challenge_method"), "S256");
});
