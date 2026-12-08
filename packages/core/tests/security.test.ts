import assert from "node:assert/strict";
import test from "node:test";
import {
  createRateLimiter,
  describeSecretIssues,
  findInsecureSecrets,
  isBootstrapAdminEmail,
  isEmailVerifiedClaim,
} from "../src/index.ts";

test("findInsecureSecrets flags missing, placeholder and short secrets", () => {
  const issues = findInsecureSecrets({
    BETTER_AUTH_SECRET: "replace-with-32-plus-char-random-secret-key",
    EVALIA_ENCRYPTION_KEY: "short",
  });
  assert.deepEqual(issues, [
    { variable: "BETTER_AUTH_SECRET", problem: "placeholder" },
    { variable: "EVALIA_ENCRYPTION_KEY", problem: "too_short" },
  ]);
  assert.deepEqual(findInsecureSecrets({}).map((i) => i.problem), ["missing", "missing"]);
  assert.match(describeSecretIssues(issues), /openssl rand -hex 32/);
});

test("findInsecureSecrets accepts strong secrets", () => {
  const strong = "a3f1c9e07b2d4f6a8c1e3b5d7f9a0c2e4b6d8f0a1c3e5b7d9f1a3c5e7b9d1f3a";
  assert.deepEqual(findInsecureSecrets({ BETTER_AUTH_SECRET: strong, EVALIA_ENCRYPTION_KEY: strong }), []);
});

test("isEmailVerifiedClaim only trusts explicit true", () => {
  assert.equal(isEmailVerifiedClaim(true), true);
  assert.equal(isEmailVerifiedClaim("true"), true);
  assert.equal(isEmailVerifiedClaim(undefined), false);
  assert.equal(isEmailVerifiedClaim(false), false);
  assert.equal(isEmailVerifiedClaim("false"), false);
});

test("isBootstrapAdminEmail matches a comma-separated allowlist case-insensitively", () => {
  assert.equal(isBootstrapAdminEmail("Admin@Example.com", " admin@example.com , ops@example.com"), true);
  assert.equal(isBootstrapAdminEmail("someone@example.com", "admin@example.com"), false);
  assert.equal(isBootstrapAdminEmail("admin@example.com", ""), false);
  assert.equal(isBootstrapAdminEmail(undefined, "admin@example.com"), false);
});

test("createRateLimiter enforces a fixed window per key", () => {
  const limiter = createRateLimiter({ limit: 2, windowMs: 1_000 });
  assert.equal(limiter.consume("u1", 0).allowed, true);
  assert.equal(limiter.consume("u1", 10).allowed, true);
  const blocked = limiter.consume("u1", 20);
  assert.equal(blocked.allowed, false);
  assert.equal(blocked.retryAfterMs, 980);
  assert.equal(limiter.consume("u2", 20).allowed, true, "keys are isolated");
  assert.equal(limiter.consume("u1", 1_000).allowed, true, "window resets");
});

test("createRateLimiter with limit 0 is disabled", () => {
  const limiter = createRateLimiter({ limit: 0, windowMs: 1_000 });
  for (let i = 0; i < 100; i++) assert.equal(limiter.consume("u", i).allowed, true);
});
