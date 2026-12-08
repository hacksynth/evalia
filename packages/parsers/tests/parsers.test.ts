import assert from "node:assert/strict";
import test from "node:test";
import { MarkdownParser } from "../src/builtin.ts";
import { chunkParsedSections } from "../src/chunker.ts";
import { assertSafeExternalUrl, isPrivateIpAddress } from "../src/ssrf.ts";

test("MarkdownParser preserves nested heading paths and ignores code fences", async () => {
  const md = [
    "# Linear Algebra",
    "Intro paragraph.",
    "## Eigenvalues",
    "```python",
    "# Not a heading",
    "print(42)",
    "```",
    "### Characteristic Polynomial",
    "det(A - lambda I) = 0",
  ].join("\n");

  const parser = new MarkdownParser();
  const doc = await parser.parse({ text: md });
  assert.equal(doc.title, "Linear Algebra");
  assert.equal(doc.sections.length, 3);
  assert.deepEqual(doc.sections[2]?.headingPath, [
    "Linear Algebra",
    "Eigenvalues",
    "Characteristic Polynomial",
  ]);
});

test("chunkParsedSections splits long content with overlap and metadata", () => {
  const longText = "Alpha beta gamma. ".repeat(120);
  const chunks = chunkParsedSections(
    [{ content: longText, pageNumber: 7, headingPath: ["Ch.1"] }],
    { maxChars: 400, overlapChars: 60 },
  );
  assert.ok(chunks.length >= 4);
  assert.equal(chunks[0]?.metadata.pageNumber, 7);
  assert.deepEqual(chunks[0]?.metadata.headingPath, ["Ch.1"]);
});

test("SSRF guard blocks private/loopback IPs and internal hostnames", async () => {
  assert.equal(isPrivateIpAddress("127.0.0.1"), true);
  assert.equal(isPrivateIpAddress("10.0.0.5"), true);
  assert.equal(isPrivateIpAddress("192.168.1.1"), true);
  assert.equal(isPrivateIpAddress("169.254.169.254"), true);
  assert.equal(isPrivateIpAddress("::1"), true);
  assert.equal(isPrivateIpAddress("8.8.8.8"), false);

  await assert.rejects(() => assertSafeExternalUrl("http://localhost:8080/admin"));
  await assert.rejects(() => assertSafeExternalUrl("http://127.0.0.1/secret"));
  await assert.rejects(() => assertSafeExternalUrl("file:///etc/passwd"));
});
