import assert from "node:assert/strict";
import test from "node:test";
import { errorMessageOf } from "../src/server/jobs/worker-loop.ts";
import { cleanPgJson, cleanPgText, inBatches } from "../src/server/pg-text.ts";

test("cleanPgText drops NUL and replaces lone surrogates", () => {
  assert.equal(cleanPgText("a\u0000b"), "ab");
  assert.equal(cleanPgText("x\uD800y"), "x\uFFFDy");
  assert.equal(cleanPgText("ok \uD83D\uDE00"), "ok \uD83D\uDE00");
});

test("cleanPgJson cleans nested strings and keys", () => {
  const out = cleanPgJson({ "h\u0000": ["p\u0000", { t: "a\u0000" }], page: 3 });
  assert.deepEqual(out, { h: ["p", { t: "a" }], page: 3 });
});

test("inBatches splits rows", () => {
  assert.deepEqual(inBatches([1, 2, 3, 4, 5], 2), [[1, 2], [3, 4], [5]]);
  assert.deepEqual(inBatches([], 2), []);
});

test("errorMessageOf prefers the cause, strips NUL and caps length", () => {
  const err = new Error(`Failed query: insert ... ${"x".repeat(10_000)}\u0000`, {
    cause: new Error("invalid byte sequence for encoding \"UTF8\": 0x00"),
  });
  assert.equal(errorMessageOf(err), 'invalid byte sequence for encoding "UTF8": 0x00');
  const long = errorMessageOf(new Error(`a\u0000${"y".repeat(5000)}`));
  assert.ok(long.length <= 2000);
  assert.ok(!long.includes("\u0000"));
});
