import assert from "node:assert/strict";
import test from "node:test";
import { getSuggestedTestModel } from "../src/providers.ts";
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
