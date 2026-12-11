import assert from "node:assert/strict";
import test from "node:test";
import { embeddingProviderOptions, getSuggestedTestModel } from "../src/providers.ts";
import { rubricGradingOutputSchema } from "../src/schemas.ts";

test("getSuggestedTestModel returns defaults for all providers", () => {
  assert.equal(getSuggestedTestModel("openai"), "gpt-4o-mini");
  assert.equal(getSuggestedTestModel("google"), "gemini-2.5-flash");
  assert.equal(getSuggestedTestModel("ollama"), "qwen2.5:7b");
});

test("rubricGradingOutputSchema validates structured AI grading payload", () => {
  const parsed = rubricGradingOutputSchema.parse({
    criteriaResults: [
      {
        criterionId: "c1",
        verdict: "hit",
        earnedPoints: 2,
        maxPoints: 2,
        comment: "Correctly stated the chain rule.",
      },
    ],
    totalScoreRatio: 1,
    overallFeedback: "Clear and rigorous explanation.",
    suggestedFsrsRating: 3,
    improvedAnswerExample: "Sample reference answer.",
  });
  assert.equal(parsed.suggestedFsrsRating, 3);
});

test("embeddingProviderOptions requests the pgvector dimension from each provider", () => {
  const base = { role: "embedding" as const, apiKey: null, baseUrl: null, modelId: "m" };
  assert.deepEqual(
    embeddingProviderOptions({ ...base, providerType: "google", name: "g" }, 1536),
    { google: { outputDimensionality: 1536 } },
  );
  assert.deepEqual(
    embeddingProviderOptions({ ...base, providerType: "openai", name: "o" }, 1536),
    { openai: { dimensions: 1536 } },
  );
  assert.deepEqual(
    embeddingProviderOptions({ ...base, providerType: "openai_compatible", name: "magpie" }, 768),
    { magpie: { dimensions: 768 }, openaiCompatible: { dimensions: 768 } },
  );
  assert.deepEqual(
    embeddingProviderOptions({ ...base, providerType: "anthropic", name: "a" }, 1536),
    {},
  );
});
