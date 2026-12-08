import assert from "node:assert/strict";
import test from "node:test";
import { decryptSecret, encryptSecret, maskApiKey } from "../src/crypto.ts";

test("encryptSecret and decryptSecret round-trip with passphrase", () => {
  const secret = "test-passphrase-for-evalia";
  const apiKey = "sk-evalia-1234567890abcdef";
  const encrypted = encryptSecret(apiKey, secret);
  assert.notEqual(encrypted, apiKey);
  assert.ok(encrypted.startsWith("v1:"));
  assert.equal(decryptSecret(encrypted, secret), apiKey);
});

test("maskApiKey hides middle characters", () => {
  assert.equal(maskApiKey("sk-1234567890abcd"), "sk-1••••abcd");
  assert.equal(maskApiKey("short"), "••••••••");
  assert.equal(maskApiKey(""), "");
});
