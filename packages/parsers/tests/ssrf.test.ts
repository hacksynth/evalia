import assert from "node:assert/strict";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import test from "node:test";
import {
  assertSafeExternalUrl,
  isPrivateIpAddress,
  ResponseSizeLimitError,
  readBodyWithLimit,
  safeExternalFetch,
} from "../src/ssrf.ts";

test("isPrivateIpAddress covers reserved IPv4 ranges", () => {
  for (const ip of ["0.0.0.0", "100.64.0.1", "172.31.255.255", "192.0.2.10", "198.18.0.1", "224.0.0.1", "255.255.255.255"]) {
    assert.equal(isPrivateIpAddress(ip), true, ip);
  }
  for (const ip of ["1.1.1.1", "172.32.0.1", "8.8.4.4"]) {
    assert.equal(isPrivateIpAddress(ip), false, ip);
  }
});

test("isPrivateIpAddress covers IPv6 special ranges and IPv4-mapped forms", () => {
  for (const ip of [
    "::",
    "::1",
    "::ffff:127.0.0.1",
    "::ffff:7f00:1",
    "::ffff:0:127.0.0.1",
    "0:0:0:0:0:ffff:a9fe:a9fe",
    "64:ff9b::a9fe:a9fe",
    "2001:0:4136:e378:8000:63bf:3fff:fdd2",
    "2002:7f00:1::",
    "fd00::1",
    "fe80::1",
    "ff02::1",
  ]) {
    assert.equal(isPrivateIpAddress(ip), true, ip);
  }
  assert.equal(isPrivateIpAddress("2606:4700:4700::1111"), false);
  assert.equal(isPrivateIpAddress("::ffff:8.8.8.8"), false);
});

test("assertSafeExternalUrl rejects credentials, trailing-dot localhost and bracketed IPv6 loopback", async () => {
  await assert.rejects(() => assertSafeExternalUrl("http://user:pass@example.com/"));
  await assert.rejects(() => assertSafeExternalUrl("http://localhost./"));
  await assert.rejects(() => assertSafeExternalUrl("http://[::1]:8080/"));
  await assert.rejects(() => assertSafeExternalUrl("http://foo.localhost/"));
  await assert.rejects(() => assertSafeExternalUrl("file:///etc/passwd"));
});

test("safeExternalFetch refuses to connect to loopback targets", async () => {
  const server = createServer((_req, res) => res.end("secret"));
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const { port } = server.address() as AddressInfo;
  try {
    await assert.rejects(() => safeExternalFetch(`http://127.0.0.1:${port}/`), /blocked/);
  } finally {
    server.close();
  }
});

test("readBodyWithLimit enforces size limit and cancels oversized streams", async () => {
  let cancelledDeclared = false;
  const declaredOversized = {
    headers: new Headers({ "content-length": "2048" }),
    body: {
      getReader() {
        throw new Error("should not read when content-length exceeds maxBytes");
      },
      async cancel() {
        cancelledDeclared = true;
      },
    },
  };
  await assert.rejects(
    () => readBodyWithLimit(declaredOversized, 1024),
    (err) => err instanceof ResponseSizeLimitError && err.maxBytes === 1024,
  );
  assert.equal(cancelledDeclared, true);

  let cancelledStream = false;
  const stream = new ReadableStream<Uint8Array>({
    pull(controller) {
      controller.enqueue(new Uint8Array(60));
    },
    cancel() {
      cancelledStream = true;
    },
  });
  await assert.rejects(
    () => readBodyWithLimit({ headers: new Headers(), body: stream }, 100),
    ResponseSizeLimitError,
  );
  assert.equal(cancelledStream, true);
});
