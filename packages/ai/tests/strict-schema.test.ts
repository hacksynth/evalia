import assert from "node:assert/strict";
import test from "node:test";
import { generateObject } from "ai";
import { createChatModel } from "../src/providers.ts";
import { conceptTreeOutputSchema } from "../src/schemas.ts";

test("openai provider sends json_schema non-strict so optional fields are accepted", async () => {
  let body: { response_format: { type: string; json_schema: { strict: boolean } } } | undefined;
  const original = globalThis.fetch;
  globalThis.fetch = (async (_url: unknown, init?: RequestInit) => {
    body = JSON.parse(String(init?.body));
    return new Response(
      JSON.stringify({
        id: "x",
        object: "chat.completion",
        created: 0,
        model: "m",
        choices: [
          {
            index: 0,
            finish_reason: "stop",
            message: {
              role: "assistant",
              content: JSON.stringify({ nodes: [{ title: "A", summary: "s", learningObjectives: [] }] }),
            },
          },
        ],
        usage: { prompt_tokens: 1, completion_tokens: 1, total_tokens: 2 },
      }),
      { headers: { "content-type": "application/json" } },
    );
  }) as typeof fetch;
  try {
    const model = createChatModel({
      role: "reasoning",
      providerType: "openai",
      name: "test",
      apiKey: "k",
      baseUrl: "https://example.test/v1",
      modelId: "m",
      embeddingDimensions: null,
    });
    const { object } = await generateObject({ model, schema: conceptTreeOutputSchema, prompt: "x" });
    assert.equal(object.nodes[0]?.title, "A");
    assert.equal(body?.response_format.type, "json_schema");
    assert.equal(body?.response_format.json_schema.strict, false);
  } finally {
    globalThis.fetch = original;
  }
});
