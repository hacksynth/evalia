import assert from "node:assert/strict";
import test from "node:test";
import { embed, generateObject, generateText } from "ai";
import { MockEmbeddingModelV4, MockLanguageModelV4 } from "ai/test";
import { z } from "zod";

const usage = {
  inputTokens: { total: 1, noCache: 1, cacheRead: 0, cacheWrite: 0 },
  outputTokens: { total: 1, text: 1, reasoning: 0 },
};

function mockModel(text: string) {
  return new MockLanguageModelV4({
    doGenerate: async () => ({
      content: [{ type: "text", text }],
      finishReason: { unified: "stop", raw: "stop" },
      usage,
      warnings: [],
    }),
  } as never);
}

test("AI SDK: generateObject parses a zod 4 schema", async () => {
  const { object } = await generateObject({
    model: mockModel(JSON.stringify({ title: "Limits", difficulty: 2, tags: ["calculus"] })),
    schema: z.object({ title: z.string(), difficulty: z.number().int().min(1).max(5), tags: z.array(z.string()) }),
    prompt: "x",
  });
  assert.deepEqual(object, { title: "Limits", difficulty: 2, tags: ["calculus"] });
});

test("AI SDK: generateText with maxOutputTokens", async () => {
  const { text } = await generateText({ model: mockModel("ok"), prompt: "ping", maxOutputTokens: 16 });
  assert.equal(text, "ok");
});

test("AI SDK: embed returns the vector", async () => {
  const model = new MockEmbeddingModelV4({
    doEmbed: async () => ({ embeddings: [[0.1, 0.2, 0.3]], warnings: [] }),
  } as never);
  const { embedding } = await embed({ model, value: "hello" });
  assert.deepEqual(embedding, [0.1, 0.2, 0.3]);
});
