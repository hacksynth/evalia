import assert from "node:assert/strict";
import test from "node:test";
import type { LanguageModel } from "ai";
import { MockLanguageModelV4 } from "ai/test";
import { z } from "zod";
import { conceptTreeOutputSchema } from "../src/schemas.ts";
import {
  extractJsonValue,
  generateJsonObject,
  jsonOutputInstruction,
} from "../src/structured.ts";

const usage = {
  inputTokens: { total: 1, noCache: 1, cacheRead: 0, cacheWrite: 0 },
  outputTokens: { total: 1, text: 1, reasoning: 0 },
};

function mockModel(replies: string[], captures?: unknown[][]) {
  let call = 0;
  return new MockLanguageModelV4({
    doGenerate: async (options: unknown) => {
      captures?.push([options]);
      const text = replies[Math.min(call, replies.length - 1)]!;
      call += 1;
      return {
        content: [{ type: "text", text }],
        finishReason: { unified: "stop", raw: "stop" },
        usage,
        warnings: [],
      };
    },
  } as never) as unknown as LanguageModel & { callCount?: number };
}

const simpleSchema = z.object({
  title: z.string().min(1),
  score: z.number(),
});

test("jsonOutputInstruction states the JSON-only contract and embeds the schema", () => {
  const instruction = jsonOutputInstruction(simpleSchema);
  assert.match(instruction, /ONLY a single valid JSON/);
  assert.match(instruction, /no Markdown, no code fences/i);
  assert.match(instruction, /"title"/);
  assert.match(instruction, /"required":\["title","score"\]/);
});

test("jsonOutputInstruction handles the recursive concept tree schema", () => {
  const instruction = jsonOutputInstruction(conceptTreeOutputSchema);
  assert.match(instruction, /"nodes"/);
  assert.match(instruction, /"learningObjectives"/);
  assert.match(instruction, /"children"/);
});

test("extractJsonValue parses fenced blocks and JSON surrounded by prose", () => {
  assert.deepEqual(extractJsonValue('```json\n{"title":"A","score":1}\n```'), {
    title: "A",
    score: 1,
  });
  assert.deepEqual(extractJsonValue('Here you go: {"title":"B {x}","score":2} thanks'), {
    title: "B {x}",
    score: 2,
  });
  assert.equal(extractJsonValue("# Markdown heading\n- bullet"), undefined);
});

test("generateJsonObject appends JSON instructions to the system prompt", async () => {
  const captures: unknown[][] = [];
  const model = mockModel(['{"title":"A","score":1}'], captures);
  const { object } = await generateJsonObject({
    model,
    schema: simpleSchema,
    system: "You are a test assistant.",
    prompt: "Make one.",
  });
  assert.deepEqual(object, { title: "A", score: 1 });

  const options = captures[0]?.[0] as {
    prompt: Array<{ role: string; content: unknown }>;
  };
  const systemText = JSON.stringify(options.prompt);
  assert.match(systemText, /You are a test assistant\./);
  assert.match(systemText, /ONLY a single valid JSON/);
});

test("generateJsonObject recovers JSON wrapped in a markdown fence", async () => {
  const captures: unknown[][] = [];
  const model = mockModel(
    ['Sure, here is the result:\n```json\n{"title":"A","score":1}\n```'],
    captures,
  );
  const { object } = await generateJsonObject({
    model,
    schema: simpleSchema,
    system: "s",
    prompt: "p",
  });
  assert.deepEqual(object, { title: "A", score: 1 });
  assert.equal(captures.length, 1);
});

test("generateJsonObject repairs a Markdown response with a follow-up text call", async () => {
  const captures: unknown[][] = [];
  const model = mockModel(
    ["# Knowledge tree\n\n- Chapter 1\n  - Concept A", '{"title":"Recovered","score":3}'],
    captures,
  );
  const { object } = await generateJsonObject({
    model,
    schema: simpleSchema,
    system: "s",
    prompt: "p",
  });
  assert.deepEqual(object, { title: "Recovered", score: 3 });
  assert.equal(captures.length, 2);
});

test("generateJsonObject reports a short preview when repair also fails", async () => {
  const model = mockModel(["# Still Markdown\n\nNo JSON anywhere.", "still not json"]);
  await assert.rejects(
    () =>
      generateJsonObject({
        model,
        schema: simpleSchema,
        system: "s",
        prompt: "p",
      }),
    (err: unknown) => {
      assert.ok(err instanceof Error);
      assert.match(err.message, /non-JSON output/);
      assert.match(err.message, /Still Markdown/);
      return true;
    },
  );
});
