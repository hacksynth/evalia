import assert from "node:assert/strict";
import test from "node:test";
import { EvaliaClient } from "../src/client.ts";
import { EvaliaApiError, isRetryableError, normalizeApiError } from "../src/errors.ts";

function jsonResponse(body: unknown, status = 200, headers: Record<string, string> = {}): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json", ...headers },
  });
}

test("EvaliaClient enforces network policy on construction and injects Bearer + X-Evalia-Client headers", async () => {
  assert.throws(
    () => new EvaliaClient({ baseUrl: "http://public.example.com" }),
    (err: unknown) => err instanceof EvaliaApiError && err.code === "insecure_url",
  );

  const calls: Array<{ url: string; method: string; headers: Headers; body: unknown }> = [];
  const mockFetch: typeof fetch = async (input, init) => {
    calls.push({
      url: String(input),
      method: init?.method ?? "GET",
      headers: new Headers(init?.headers),
      body: init?.body,
    });
    return jsonResponse({ subjects: [] });
  };

  const client = new EvaliaClient({
    baseUrl: "http://192.168.1.50:3000/",
    token: "secret-bearer-token",
    clientName: "evalia-mobile/0.3.0",
    fetch: mockFetch,
  });

  assert.equal(client.getBaseUrl(), "http://192.168.1.50:3000");
  assert.equal(client.getUrlValidation().insecureLan, true);

  const subjects = await client.listSubjects();
  assert.deepEqual(subjects, []);
  assert.equal(calls.length, 1);
  assert.equal(calls[0]!.url, "http://192.168.1.50:3000/api/subjects");
  assert.equal(calls[0]!.headers.get("authorization"), "Bearer secret-bearer-token");
  assert.equal(calls[0]!.headers.get("x-evalia-client"), "evalia-mobile/0.3.0");
});

test("EvaliaClient signInWithEmail captures set-auth-token header and subsequent requests use it", async () => {
  let step = 0;
  const mockFetch: typeof fetch = async (input, init) => {
    step++;
    const url = String(input);
    const headers = new Headers(init?.headers);
    if (step === 1) {
      assert.equal(url, "https://evalia.example.com/api/auth/sign-in/email");
      assert.equal(headers.get("authorization"), null);
      return jsonResponse(
        { user: { id: "u1", name: "Alice", email: "alice@example.com" } },
        200,
        { "set-auth-token": "signed.token.value" },
      );
    }
    assert.equal(url, "https://evalia.example.com/api/client/session");
    assert.equal(headers.get("authorization"), "Bearer signed.token.value");
    return jsonResponse({
      authenticated: true,
      user: {
        id: "u1",
        name: "Alice",
        email: "alice@example.com",
        role: "admin",
        locale: "zh-CN",
        isLocalSingleUser: false,
      },
      instance: { service: "evalia", version: "0.3.0", protocolVersion: 1, authMode: "standard" },
    });
  };

  const client = new EvaliaClient({ baseUrl: "https://evalia.example.com", fetch: mockFetch });
  const session = await client.signInWithEmail({
    email: "alice@example.com",
    password: "password123",
  });

  assert.equal(session.token, "signed.token.value");
  assert.equal(client.getToken(), "signed.token.value");
  assert.equal(session.user.role, "admin");
});

test("EvaliaClient redeemPairingCode and exchangeOAuthCode persist returned bearer token", async () => {
  const mockFetch: typeof fetch = async (input) => {
    const url = String(input);
    if (url.endsWith("/api/client/pairing/redeem")) {
      return jsonResponse({
        token: "paired-token",
        expiresAt: "2027-01-01T00:00:00.000Z",
        user: {
          id: "u2",
          name: "Bob",
          email: "bob@example.com",
          role: "user",
          locale: "en",
          isLocalSingleUser: false,
        },
      });
    }
    return jsonResponse({
      token: "oauth-token",
      expiresAt: "2027-01-01T00:00:00.000Z",
      user: {
        id: "u2",
        name: "Bob",
        email: "bob@example.com",
        role: "user",
        locale: "en",
        isLocalSingleUser: false,
      },
    });
  };

  const client = new EvaliaClient({ baseUrl: "https://evalia.example.com", fetch: mockFetch });
  const paired = await client.redeemPairingCode({ code: "K7M-3P9", deviceName: "iPhone" });
  assert.equal(paired.token, "paired-token");
  assert.equal(client.getToken(), "paired-token");

  const oauth = await client.exchangeOAuthCode({
    code: "handoff-code-1234567890",
    codeVerifier: "a".repeat(48),
    deviceName: "MacBook",
  });
  assert.equal(oauth.token, "oauth-token");
  assert.equal(client.getToken(), "oauth-token");
});

test("EvaliaClient syncOfflineReviewsWithRetry retries transient 503/429 errors and fails fast on 400", async () => {
  const delays: number[] = [];
  let attempts = 0;

  const flakyFetch: typeof fetch = async () => {
    attempts++;
    if (attempts === 1) {
      return jsonResponse({ error: "Temporarily unavailable" }, 503);
    }
    if (attempts === 2) {
      return jsonResponse({ error: "Rate limited", retryAfterSeconds: 2 }, 429);
    }
    return jsonResponse({
      ok: true,
      syncedIds: ["rev-1"],
      skippedIds: [],
      failed: [],
      syncedCount: 1,
    });
  };

  const client = new EvaliaClient({
    baseUrl: "https://evalia.example.com",
    token: "tok",
    fetch: flakyFetch,
  });

  const result = await client.syncOfflineReviewsWithRetry(
    [
      {
        clientReviewId: "rev-1",
        practiceItemId: "00000000-0000-4000-8000-000000000001",
        rating: 3,
        reviewedAt: "2026-12-08T12:00:00.000Z",
      },
    ],
    {
      maxAttempts: 4,
      baseDelayMs: 100,
      sleep: async (ms) => {
        delays.push(ms);
      },
    },
  );

  assert.equal(attempts, 3);
  assert.deepEqual(delays, [100, 2000]);
  assert.deepEqual(result.syncedIds, ["rev-1"]);

  // Non-retryable 400 fails immediately on first attempt
  let badAttempts = 0;
  const badClient = new EvaliaClient({
    baseUrl: "https://evalia.example.com",
    token: "tok",
    fetch: async () => {
      badAttempts++;
      return jsonResponse({ error: "Invalid payload" }, 400);
    },
  });

  await assert.rejects(
    () =>
      badClient.syncOfflineReviewsWithRetry(
        [
          {
            clientReviewId: "rev-2",
            practiceItemId: "00000000-0000-4000-8000-000000000001",
            rating: 3,
            reviewedAt: "2026-12-08T12:00:00.000Z",
          },
        ],
        {
          maxAttempts: 3,
          sleep: async () => {
            throw new Error("Should not sleep on non-retryable 400");
          },
        },
      ),
    (err: unknown) => err instanceof EvaliaApiError && err.code === "validation_error",
  );
  assert.equal(badAttempts, 1);
});

test("EvaliaClient triggers onUnauthorized on 401 and normalizes network errors", async () => {
  let unauthorizedCalled = 0;
  const client = new EvaliaClient({
    baseUrl: "https://evalia.example.com",
    token: "expired",
    onUnauthorized: () => {
      unauthorizedCalled++;
    },
    fetch: async () => jsonResponse({ error: "Unauthorized" }, 401),
  });

  await assert.rejects(
    () => client.getSession(),
    (err: unknown) => err instanceof EvaliaApiError && err.code === "unauthorized" && !err.retryable,
  );
  assert.equal(unauthorizedCalled, 1);

  const netErr = normalizeApiError(new TypeError("fetch failed"));
  assert.equal(netErr.code, "network_error");
  assert.equal(isRetryableError(netErr), true);
});

test("EvaliaClient uploads multipart source files without overriding Content-Type boundary", async () => {
  let capturedHeaders: Headers | undefined;
  let capturedBody: BodyInit | null | undefined;

  const client = new EvaliaClient({
    baseUrl: "https://evalia.example.com",
    token: "tok",
    fetch: async (_input, init) => {
      capturedHeaders = new Headers(init?.headers);
      capturedBody = init?.body;
      return jsonResponse(
        {
          source: { id: "src-1", title: "Notes" },
          parserId: "builtin",
          chunkCount: 3,
          embeddedCount: 3,
        },
        201,
      );
    },
  });

  const blob = new Blob(["# Hello Evalia"], { type: "text/markdown" });
  const res = await client.uploadSourceFile("sub-1", {
    file: blob,
    filename: "notes.md",
    title: "Notes",
    parserMode: "auto",
  });

  assert.equal(res.chunkCount, 3);
  assert.ok(capturedHeaders);
  assert.equal((capturedHeaders as Headers).get("content-type"), null);
  const bodyValue: unknown = capturedBody;
  assert.ok(bodyValue instanceof FormData);
  assert.equal(bodyValue.get("title"), "Notes");
  assert.equal(bodyValue.get("parserMode"), "auto");
});
