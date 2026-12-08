import assert from "node:assert/strict";
import http from "node:http";
import test from "node:test";
import {
  ExternalHttpParser,
  MultimodalVisionPdfParser,
  parseExternalParserResponse,
} from "../src/index.ts";

test("parseExternalParserResponse handles Docling, MinerU, and generic JSON payloads", async () => {
  // 1. Docling Serve response
  const doclingDoc = await parseExternalParserResponse({
    bodyText: JSON.stringify({
      document: {
        filename: "calculus.pdf",
        num_pages: 4,
        md_content: "# Integrals\n\n$$\\int_0^1 x^2 dx = \\frac{1}{3}$$\n\n## Applications\n\nArea under curve.",
      },
    }),
    contentType: "application/json",
    preset: "docling",
    fallbackTitle: "calculus.pdf",
  });
  assert.equal(doclingDoc.title, "Integrals");
  assert.equal(doclingDoc.pageCount, 4);
  assert.equal(doclingDoc.sections.length, 2);

  // 2. MinerU content_list response with page numbers
  const mineruDoc = await parseExternalParserResponse({
    bodyText: JSON.stringify({
      results: {
        paper: {
          content_list: [
            { page_idx: 0, text: "Abstract: Attention is all you need." },
            { page_idx: 1, latex: "\\text{Attention}(Q,K,V) = \\text{softmax}(QK^T/\\sqrt{d_k})V" },
          ],
        },
      },
    }),
    contentType: "application/json",
    preset: "mineru",
    fallbackTitle: "attention.pdf",
  });
  assert.equal(mineruDoc.pageCount, 2);
  assert.equal(mineruDoc.sections.length, 2);
  assert.equal(mineruDoc.sections[0]!.pageNumber, 1);
  assert.equal(mineruDoc.sections[1]!.pageNumber, 2);
  assert.ok(mineruDoc.sections[1]!.content.includes("softmax"));
});

test("ExternalHttpParser posts multipart document to Docling HTTP endpoint and checks health", async () => {
  let receivedAuth = "";
  let receivedPath = "";

  const server = http.createServer(async (req, res) => {
    receivedPath = req.url ?? "";
    receivedAuth = String(req.headers.authorization ?? "");

    if (req.method === "GET" && req.url === "/health") {
      res.writeHead(200, { "Content-Type": "application/json" });
      res.end(JSON.stringify({ status: "ok" }));
      return;
    }

    if (req.method === "POST" && req.url === "/v1/convert/file") {
      // Drain request body
      for await (const _chunk of req) {
        // noop
      }
      res.writeHead(200, { "Content-Type": "application/json" });
      res.end(
        JSON.stringify({
          document: {
            filename: "scanned.pdf",
            num_pages: 2,
            md_content: "# Scanned Lecture\n\nTranscribed by Docling.",
          },
        }),
      );
      return;
    }

    res.writeHead(404);
    res.end();
  });

  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const address = server.address();
  assert.ok(address && typeof address === "object");

  try {
    const parser = new ExternalHttpParser({
      preset: "docling",
      endpoint: `http://127.0.0.1:${address.port}`,
      apiKey: "docling-secret",
      allowPrivateNetwork: true,
    });

    const health = await parser.testConnection();
    assert.equal(health.ok, true);
    assert.equal(health.status, 200);

    const parsed = await parser.parse({
      buffer: Buffer.from("%PDF-1.4 fake"),
      filename: "scanned.pdf",
    });

    assert.equal(receivedPath, "/v1/convert/file");
    assert.equal(receivedAuth, "Bearer docling-secret");
    assert.equal(parsed.title, "Scanned Lecture");
    assert.equal(parsed.pageCount, 2);
    assert.ok(parsed.sections[0]!.content.includes("Transcribed by Docling."));
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
});

test("MultimodalVisionPdfParser transcribes direct image uploads via vision callback", async () => {
  let calledMime = "";
  const parser = new MultimodalVisionPdfParser({
    transcribe: async (input) => {
      calledMime = input.mimeType;
      return "## Quadratic Formula\n\n$$x = \\frac{-b \\pm \\sqrt{b^2 - 4ac}}{2a}$$";
    },
  });

  const doc = await parser.parse({
    buffer: Buffer.from([0x89, 0x50, 0x4e, 0x47]),
    filename: "formula.png",
    options: { mimeType: "image/png" },
  });

  assert.equal(calledMime, "image/png");
  assert.equal(doc.pageCount, 1);
  assert.equal(doc.sections.length, 1);
  assert.ok(doc.sections[0]!.content.includes("Quadratic Formula"));
});
