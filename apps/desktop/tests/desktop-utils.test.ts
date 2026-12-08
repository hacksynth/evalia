import assert from "node:assert/strict";
import test from "node:test";
import {
  parseDesktopDeepLink,
  parsePairingInput,
  resolveOpenTargetPath,
  resolveShellView,
  suggestInstanceName,
} from "../src/lib/deep-link.ts";

test("parseDesktopDeepLink parses auth callback, pairing, and subject open URIs", () => {
  const oauth = parseDesktopDeepLink("evalia://auth/callback?code=abc123&state=xyz789");
  assert.equal(oauth.kind, "oauth_callback");
  if (oauth.kind === "oauth_callback") {
    assert.equal(oauth.callback.code, "abc123");
    assert.equal(oauth.callback.state, "xyz789");
  }

  const pair = parseDesktopDeepLink(
    "evalia://pair?server=https%3A%2F%2Flearn.example.com&code=K7M-3P9",
  );
  assert.equal(pair.kind, "pair");
  if (pair.kind === "pair") {
    assert.equal(pair.pairing.serverUrl, "https://learn.example.com");
    assert.equal(pair.pairing.code, "K7M3P9");
    assert.equal(pair.pairing.validation.ok, true);
  }

  const open = parseDesktopDeepLink("evalia://open?subject=sub-42&node=node-9");
  assert.equal(open.kind, "open");
  if (open.kind === "open") {
    assert.equal(open.subjectId, "sub-42");
    assert.equal(open.nodeId, "node-9");
    assert.equal(resolveOpenTargetPath(open), "/subjects/sub-42?node=node-9");
  }

  // Blocks protocol-relative open redirect paths
  const badPath = parseDesktopDeepLink("evalia://open?path=//evil.example.com/phish");
  assert.equal(badPath.kind, "open");
  if (badPath.kind === "open") {
    assert.equal(resolveOpenTargetPath(badPath), "/");
  }

  const unknown = parseDesktopDeepLink("https://example.com");
  assert.equal(unknown.kind, "unknown");
});

test("parsePairingInput supports both full evalia://pair URI and short manual code with LAN policy", () => {
  const fromUri = parsePairingInput(
    "evalia://pair?server=http%3A%2F%2F192.168.1.40%3A3000&code=k7m-3p9",
  );
  assert.equal(fromUri.ok, true);
  if (fromUri.ok) {
    assert.equal(fromUri.serverUrl, "http://192.168.1.40:3000");
    assert.equal(fromUri.code, "K7M3P9");
    assert.equal(fromUri.insecureLan, true);
  }

  const fromCode = parsePairingInput("k7m-3p9", "https://evalia.example.com/");
  assert.equal(fromCode.ok, true);
  if (fromCode.ok) {
    assert.equal(fromCode.serverUrl, "https://evalia.example.com");
    assert.equal(fromCode.code, "K7M3P9");
    assert.equal(fromCode.insecureLan, false);
  }

  const blockedPublicHttp = parsePairingInput("K7M3P9", "http://public.example.com");
  assert.equal(blockedPublicHttp.ok, false);

  const missingServer = parsePairingInput("K7M3P9");
  assert.equal(missingServer.ok, false);
});

test("resolveShellView and suggestInstanceName behave deterministically", () => {
  assert.equal(resolveShellView("?view=quick-capture", ""), "quick-capture");
  assert.equal(resolveShellView("", "#quick-capture"), "quick-capture");
  assert.equal(resolveShellView("?view=offline", ""), "offline");
  assert.equal(resolveShellView("", "#offline"), "offline");
  assert.equal(resolveShellView("", ""), "instances");

  assert.equal(suggestInstanceName("https://learn.evalia.dev/"), "learn.evalia.dev");
  assert.equal(suggestInstanceName("http://192.168.1.10:3000"), "192.168.1.10:3000");
});
