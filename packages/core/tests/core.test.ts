import assert from "node:assert/strict";
import test from "node:test";
import {
  computeCardRetrievability,
  createInitialFsrsCard,
  mapExamScoreToFsrsRating,
  previewFsrsIntervals,
  schedulePracticeReview,
} from "../src/fsrs.ts";
import { gradeObjectiveQuestion } from "../src/grader.ts";
import { computeConceptMastery, rollupTreeMastery } from "../src/mastery.ts";

test("FSRS scheduling progresses card stability and computes retrievability decay", () => {
  const t0 = new Date("2026-01-01T00:00:00Z");
  const initial = createInitialFsrsCard(t0);
  assert.equal(initial.reps, 0);
  assert.equal(computeCardRetrievability(initial, t0), 0);

  const previews = previewFsrsIntervals(initial, t0);
  assert.equal(previews.length, 4);

  const afterGood = schedulePracticeReview(initial, 3, t0);
  assert.equal(afterGood.reps, 1);
  assert.ok(afterGood.stability > 0);

  const rImmediately = computeCardRetrievability(afterGood, t0);
  const rLater = computeCardRetrievability(afterGood, new Date("2026-01-15T00:00:00Z"));
  assert.equal(rImmediately, 1);
  assert.ok(rLater < rImmediately && rLater > 0);
});

test("Dual-layer mastery flags at_risk on poor recent exam score and rolls up tree", () => {
  const now = new Date("2026-02-01T00:00:00Z");
  const cards = [0, 1, 2, 3, 4].map(() => {
    const c = createInitialFsrsCard(now);
    return schedulePracticeReview(c, 4, now);
  });

  const healthy = computeConceptMastery({
    hasStudiedLesson: true,
    cards,
    examSamples: [{ scoreRatio: 0.9, submittedAt: now }],
    now,
  });
  assert.equal(healthy.status, "mastered");
  assert.ok(healthy.score >= 75);

  const degraded = computeConceptMastery({
    hasStudiedLesson: true,
    previousStatus: "mastered",
    cards,
    examSamples: [{ scoreRatio: 0.35, submittedAt: now }],
    now,
  });
  assert.equal(degraded.status, "at_risk");
  assert.equal(mapExamScoreToFsrsRating(0.35), 1);

  const rolled = rollupTreeMastery([
    { id: "root", parentId: null, score: 0, status: "unstarted" },
    { id: "c1", parentId: "root", score: 80, status: "mastered" },
    { id: "c2", parentId: "root", score: 40, status: "at_risk" },
  ]);
  assert.equal(rolled.get("root")?.score, 60);
  assert.equal(rolled.get("root")?.status, "at_risk");
});

test("Objective grader handles single_choice, multiple_choice, and fill_blank", () => {
  assert.equal(
    gradeObjectiveQuestion({
      questionType: "single_choice",
      points: 2,
      correctOptionIds: ["b"],
      userAnswer: "b",
    }).earnedPoints,
    2,
  );
  assert.equal(
    gradeObjectiveQuestion({
      questionType: "multiple_choice",
      points: 4,
      correctOptionIds: ["a", "c"],
      userAnswer: ["c", "a"],
    }).isCorrect,
    true,
  );
  assert.equal(
    gradeObjectiveQuestion({
      questionType: "fill_blank",
      points: 3,
      acceptedAnswers: ["Gradient Descent"],
      userAnswer: "  gradient   descent ",
    }).isCorrect,
    true,
  );
});
