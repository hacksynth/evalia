import assert from "node:assert/strict";
import test from "node:test";
import {
  isLocalOrLanHost,
  parseOAuthCallbackUri,
  parsePairingUri,
  validateInstanceUrl,
} from "../src/network-policy.ts";

test("validateInstanceUrl normalizes public HTTPS URLs and defaults bare domains to HTTPS", () => {
  const bare = validateInstanceUrl("evalia.example.com/");
  assert.equal(bare.ok, true);
  if (bare.ok) {
    assert.equal(bare.normalizedUrl, "https://evalia.example.com");
    assert.equal(bare.policy, "https");
    assert.equal(bare.insecureLan, false);
    assert.equal(bare.warning, undefined);
  }

  const subpath = validateInstanceUrl("  https://learn.example.org/evalia///  ");
  assert.equal(subpath.ok, true);
  if (subpath.ok) {
    assert.equal(subpath.normalizedUrl, "https://learn.example.org/evalia");
    assert.equal(subpath.policy, "https");
    assert.equal(subpath.insecureLan, false);
  }
});

test("validateInstanceUrl allows localhost, RFC1918, Tailscale CGNAT, and LAN domains over HTTP with warning", () => {
  const allowedLanCases = [
    "localhost:3000",
    "http://127.0.0.1:3000/",
    "http://[::1]:3000",
    "10.0.0.5:3000",
    "http://172.16.4.10:3000",
    "http://172.31.255.1:8080",
    "192.168.1.50:3000",
    "http://100.64.0.1:3000",
    "http://100.127.255.254:3000",
    "http://macmini.local:3000",
    "http://nas.lan:3000",
    "http://evalia-box.tail1234.ts.net:3000",
    "http://[fd7a:115c:a1e0::1]:3000",
  ];

  for (const input of allowedLanCases) {
    const res = validateInstanceUrl(input);
    assert.equal(res.ok, true, `Expected ${input} to be allowed`);
    if (res.ok) {
      assert.equal(res.policy, "local_lan_http", `Expected local_lan_http for ${input}`);
      assert.equal(res.insecureLan, true);
      assert.ok(res.warning && res.warning.length > 0);
    }
  }
});

test("validateInstanceUrl rejects public HTTP URLs and boundary-adjacent non-private IPs by default", () => {
  const blockedPublicCases = [
    "http://evalia.example.com",
    "http://8.8.8.8:3000",
    "http://172.15.255.254:3000",
    "http://172.32.0.1:3000",
    "http://100.63.255.255:3000",
    "http://100.128.0.1:3000",
    "http://192.169.1.1:3000",
  ];

  for (const input of blockedPublicCases) {
    const res = validateInstanceUrl(input);
    assert.equal(res.ok, false, `Expected ${input} to be blocked`);
    if (!res.ok) {
      assert.equal(res.reason, "public_http_blocked");
      assert.equal(res.policy, "public_http");
    }
  }

  // Explicit opt-in override works when caller asks for it
  const override = validateInstanceUrl("http://evalia.example.com", { allowPublicHttp: true });
  assert.equal(override.ok, true);
  if (override.ok) {
    assert.equal(override.policy, "public_http");
    assert.equal(override.insecureLan, true);
  }
});

test("validateInstanceUrl rejects empty strings, embedded credentials, and non-HTTP protocols", () => {
  assert.equal(validateInstanceUrl("   ").ok, false);

  const creds = validateInstanceUrl("https://user:pass@evalia.example.com");
  assert.equal(creds.ok, false);
  if (!creds.ok) assert.equal(creds.reason, "credentials_not_allowed");

  const ftp = validateInstanceUrl("ftp://evalia.example.com");
  assert.equal(ftp.ok, false);
  if (!ftp.ok) assert.equal(ftp.reason, "unsupported_protocol");

  const js = validateInstanceUrl("javascript:alert(1)");
  assert.equal(js.ok, false);
});

test("isLocalOrLanHost handles IPv4-mapped IPv6 and trailing dot hostnames", () => {
  assert.equal(isLocalOrLanHost("localhost."), true);
  assert.equal(isLocalOrLanHost("server.local."), true);
  assert.equal(isLocalOrLanHost("::ffff:192.168.1.20"), true);
  assert.equal(isLocalOrLanHost("::ffff:8.8.8.8"), false);
  assert.equal(isLocalOrLanHost("example.com"), false);
});

test("parsePairingUri parses valid evalia://pair payloads and validates server policy", () => {
  const valid = parsePairingUri("evalia://pair?server=https%3A%2F%2Fevalia.example.com%2F&code=k7m-3p9");
  assert.ok(valid);
  assert.equal(valid.serverUrl, "https://evalia.example.com");
  assert.equal(valid.code, "K7M3P9");
  assert.equal(valid.validation.ok, true);

  const blockedHttp = parsePairingUri("evalia://pair?server=http%3A%2F%2Fpublic.example.com&code=ABC123");
  assert.ok(blockedHttp);
  assert.equal(blockedHttp.validation.ok, false);

  assert.equal(parsePairingUri("https://evalia.example.com/pair?code=123456"), null);
  assert.equal(parsePairingUri("evalia://pair?server=https://a.com"), null);
});

test("parseOAuthCallbackUri parses success and error deep links", () => {
  const ok = parseOAuthCallbackUri("evalia://auth/callback?code=abc123&state=xyz789");
  assert.deepEqual(ok, { code: "abc123", state: "xyz789", error: undefined });

  const err = parseOAuthCallbackUri("evalia://auth/callback?error=oauth_failed&state=xyz789");
  assert.deepEqual(err, { code: undefined, state: "xyz789", error: "oauth_failed" });

  assert.equal(parseOAuthCallbackUri("evalia://other/path?code=1"), null);
});
