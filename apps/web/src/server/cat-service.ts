import { catQuestionOutputSchema, generateJsonObject, languageInstruction } from "@evalia/ai";
import {
  buildCatConceptBreakdown,
  createInitialFsrsCard,
  difficultyBToLabel,
  estimateCatAbility,
  estimateItemDifficultyB,
  mapExamScoreToFsrsRating,
  type CatResponseObservation,
  rollupTreeMastery,
  schedulePracticeReview,
} from "@evalia/core";
import {
  type CatSummaryReport,
  catResponses,
  catSessions,
  conceptNodes,
  db,
  practiceItems,
  type PracticePromptData,
  practiceReviews,
  type RubricCriterion,
} from "@evalia/db";
import { and, asc, eq } from "drizzle-orm";
import { AiModelNotConfiguredError, getUserChatModel } from "@/server/ai-router";
import { recomputeSubjectMastery } from "@/server/mastery-service";

export interface CatCandidateNode {
  id: string;
  parentId: string | null;
  title: string;
  summary: string | null;
  lessonMarkdown: string | null;
  masteryScore: number;
  masteryStatus: "unstarted" | "learning" | "practicing" | "mastered" | "at_risk";
}

export interface GeneratedCatQuestion {
  conceptNodeId: string;
  sourcePracticeItemId: string | null;
  questionType: "single_choice" | "multiple_choice" | "fill_blank" | "short_answer";
  difficultyB: number;
  discriminationA: number;
  promptData: PracticePromptData;
  rubric: RubricCriterion[] | null;
}

/**
 * Strips answers, correctOptionIds, and explanations while a CAT item is unanswered.
 */
export function sanitizeUnansweredCatPrompt(prompt: PracticePromptData): PracticePromptData {
  return {
    question: prompt.question,
    options: prompt.options,
    hints: prompt.hints,
    explanation: "",
  };
}

/**
 * Generates or selects an adaptive CAT question targeting a specific concept and IRT difficulty b.
 * Uses AI adaptive generation when configured, with intelligent fallback to existing practice bank items.
 */
export async function produceAdaptiveCatQuestion(params: {
  userId: string;
  subjectTitle: string;
  language: "en" | "zh-CN";
  targetNode: CatCandidateNode;
  targetDifficultyB: number;
  usedSourceItemIds: Set<string>;
  previousStems: string[];
}): Promise<GeneratedCatQuestion> {
  const { userId, subjectTitle, language, targetNode, targetDifficultyB, usedSourceItemIds, previousStems } =
    params;

  // Check existing practice items on this concept for a close difficulty match (or AI-free fallback)
  const bankItems = await db
    .select()
    .from(practiceItems)
    .where(
      and(
        eq(practiceItems.conceptNodeId, targetNode.id),
        eq(practiceItems.userId, userId),
        eq(practiceItems.isSuspended, false),
      ),
    );

  const unusedBank = bankItems
    .filter((item) => !usedSourceItemIds.has(item.id) && item.itemType !== "flashcard")
    .map((item) => ({
      item,
      estimatedB: estimateItemDifficultyB({
        fsrsDifficulty: item.difficulty,
        reps: item.reps,
        lapses: item.lapses,
        itemType: item.itemType,
      }),
    }))
    .sort((a, b) => Math.abs(a.estimatedB - targetDifficultyB) - Math.abs(b.estimatedB - targetDifficultyB));

  // If a bank item is a very tight difficulty match (<= 0.35), reuse it directly for zero latency
  const closeMatch = unusedBank[0];
  if (closeMatch && Math.abs(closeMatch.estimatedB - targetDifficultyB) <= 0.35) {
    return {
      conceptNodeId: targetNode.id,
      sourcePracticeItemId: closeMatch.item.id,
      questionType: closeMatch.item.itemType as GeneratedCatQuestion["questionType"],
      difficultyB: closeMatch.estimatedB,
      discriminationA: 1.25,
      promptData: closeMatch.item.promptData,
      rubric: closeMatch.item.rubric ?? null,
    };
  }

  // Otherwise generate a freshly calibrated adaptive item with AI
  const diffLabel = difficultyBToLabel(targetDifficultyB);
  try {
    let model: Awaited<ReturnType<typeof getUserChatModel>>["model"];
    try {
      model = (await getUserChatModel(userId, "fast")).model;
    } catch {
      model = (await getUserChatModel(userId, "reasoning")).model;
    }

    const { object } = await generateJsonObject({
      model,
      schema: catQuestionOutputSchema,
      system: [
        "You are Evalia's Computerized Adaptive Testing (CAT) psychometric item author.",
        "Author ONE high-discrimination diagnostic question strictly targeting the requested concept and IRT difficulty level.",
        "Difficulty guide: foundational (b ≈ -1.2, core definition/recall), intermediate (b ≈ 0.0, standard application), advanced (b ≈ +1.0, multi-step analysis or edge cases), expert (b ≈ +1.8, deep synthesis or counterexample).",
        "Prefer single_choice, multiple_choice, or fill_blank for rapid objective CAT calibration; use short_answer sparingly for advanced/expert conceptual synthesis (and always include a 2-3 criterion rubric).",
        "For single_choice/multiple_choice provide 4 plausible options (ids A, B, C, D) and correctOptionIds.",
        "For fill_blank include ____ in the question and concise acceptedAnswers.",
        "Never repeat any previously asked question stem.",
        languageInstruction(language),
      ].join("\n"),
      prompt: [
        `Subject: ${subjectTitle}`,
        `Target Concept: ${targetNode.title}`,
        `Concept Summary: ${targetNode.summary ?? "N/A"}`,
        `Lesson Context:\n${(targetNode.lessonMarkdown ?? "").slice(0, 1200)}`,
        `Target IRT Difficulty: b = ${targetDifficultyB.toFixed(2)} (${diffLabel})`,
        previousStems.length > 0
          ? `Previously asked stems to avoid:\n${previousStems.slice(-6).map((s, i) => `${i + 1}. ${s.slice(0, 140)}`).join("\n")}`
          : "",
      ]
        .filter(Boolean)
        .join("\n\n"),
    });

    return {
      conceptNodeId: targetNode.id,
      sourcePracticeItemId: null,
      questionType: object.questionType,
      difficultyB: Math.round(Math.max(-2.5, Math.min(2.5, targetDifficultyB)) * 100) / 100,
      discriminationA: 1.3,
      promptData: {
        question: object.question,
        options: object.options,
        correctOptionIds: object.correctOptionIds,
        answer: object.answer,
        acceptedAnswers: object.acceptedAnswers,
        explanation: object.explanation,
      },
      rubric: object.rubric ?? null,
    };
  } catch (err) {
    // Graceful fallback to any available unused bank item if AI isn't configured
    if (closeMatch) {
      return {
        conceptNodeId: targetNode.id,
        sourcePracticeItemId: closeMatch.item.id,
        questionType: closeMatch.item.itemType as GeneratedCatQuestion["questionType"],
        difficultyB: closeMatch.estimatedB,
        discriminationA: 1.2,
        promptData: closeMatch.item.promptData,
        rubric: closeMatch.item.rubric ?? null,
      };
    }

    if (err instanceof AiModelNotConfiguredError) {
      throw err;
    }
    throw err;
  }
}

/**
 * Finalizes a CAT diagnostic session: computes per-concept ability breakdown,
 * syncs missed questions into FSRS practice queue, and calibrates initial concept mastery.
 */
export async function finalizeCatSession(params: {
  sessionId: string;
  userId: string;
  stopReason: string;
}): Promise<CatSummaryReport> {
  const now = new Date();
  const [session] = await db
    .select()
    .from(catSessions)
    .where(and(eq(catSessions.id, params.sessionId), eq(catSessions.userId, params.userId)));

  if (!session) {
    throw new Error("CAT session not found");
  }

  const allNodes = await db
    .select()
    .from(conceptNodes)
    .where(eq(conceptNodes.subjectId, session.subjectId))
    .orderBy(asc(conceptNodes.depth), asc(conceptNodes.orderIndex));

  const parentIds = new Set(allNodes.map((n) => n.parentId).filter(Boolean));
  const leafNodes = allNodes.filter((n) => !parentIds.has(n.id));
  const candidateNodes = leafNodes.length > 0 ? leafNodes : allNodes;

  const responses = await db
    .select()
    .from(catResponses)
    .where(eq(catResponses.sessionId, session.id))
    .orderBy(asc(catResponses.orderIndex));

  const answered = responses.filter((r) => r.answeredAt !== null && r.scoreRatio !== null);
  const observations: CatResponseObservation[] = answered.map((r) => ({
    conceptNodeId: r.conceptNodeId,
    difficultyB: r.difficultyB,
    discriminationA: r.discriminationA,
    scoreRatio: r.scoreRatio ?? 0,
  }));

  const estimate = estimateCatAbility(observations);
  const conceptBreakdown = buildCatConceptBreakdown(
    candidateNodes.map((n) => ({
      id: n.id,
      title: n.title,
      currentMasteryScore: n.masteryScore,
    })),
    observations,
  );

  const tested = conceptBreakdown.filter((c) => c.questionsAnswered > 0);
  const strengths = tested
    .filter((c) => c.estimatedMastery >= 70)
    .sort((a, b) => b.estimatedMastery - a.estimatedMastery)
    .map((c) => c.title);

  const weaknesses = tested
    .filter((c) => c.estimatedMastery < 60)
    .sort((a, b) => a.estimatedMastery - b.estimatedMastery)
    .map((c) => c.title);

  const recommendedOrder = [...conceptBreakdown]
    .sort((a, b) => {
      // Weak tested concepts first, then unstarted, then mastered
      const rank = (s: string) =>
        s === "at_risk" ? 0 : s === "learning" ? 1 : s === "unstarted" ? 2 : s === "practicing" ? 3 : 4;
      return rank(a.recommendedStatus) - rank(b.recommendedStatus) || a.estimatedMastery - b.estimatedMastery;
    })
    .slice(0, 6)
    .map((c) => c.title);

  // Sync missed CAT items (< 0.7) into FSRS practice queue so weak gaps enter spaced repetition
  let syncedPracticeCount = 0;
  for (const r of answered) {
    const ratio = r.scoreRatio ?? 0;
    const rating = mapExamScoreToFsrsRating(ratio);
    if (!rating) continue;

    if (r.sourcePracticeItemId) {
      const [existingItem] = await db
        .select()
        .from(practiceItems)
        .where(
          and(
            eq(practiceItems.id, r.sourcePracticeItemId),
            eq(practiceItems.userId, params.userId),
          ),
        );
      if (existingItem) {
        const fsrsBefore = {
          fsrsState: existingItem.fsrsState,
          dueAt: existingItem.dueAt,
          stability: existingItem.stability,
          difficulty: existingItem.difficulty,
          elapsedDays: existingItem.elapsedDays,
          scheduledDays: existingItem.scheduledDays,
          reps: existingItem.reps,
          lapses: existingItem.lapses,
          lastReviewAt: existingItem.lastReviewAt,
        };
        const fsrsAfter = schedulePracticeReview(fsrsBefore, rating, now);
        await db.insert(practiceReviews).values({
          practiceItemId: existingItem.id,
          userId: params.userId,
          reviewedAt: now,
          reviewMode: "exam_sync",
          renderedPrompt: r.promptData,
          userAnswer: r.userAnswer,
          isCorrect: ratio >= 0.7,
          aiScore: ratio,
          aiFeedback: r.aiFeedback ?? { source: "cat_diagnostic", sessionId: session.id },
          rating,
          fsrsBefore,
          fsrsAfter,
        });
        await db
          .update(practiceItems)
          .set({ ...fsrsAfter, updatedAt: now })
          .where(eq(practiceItems.id, existingItem.id));
        syncedPracticeCount++;
      }
    } else {
      const initialCard = createInitialFsrsCard(now);
      await db.insert(practiceItems).values({
        subjectId: session.subjectId,
        conceptNodeId: r.conceptNodeId,
        userId: params.userId,
        itemType: r.questionType,
        promptData: r.promptData,
        rubric: r.rubric,
        sourceCitations: [],
        allowVariants: true,
        origin: "exam_mistake",
        ...initialCard,
        dueAt: now,
      });
      syncedPracticeCount++;
    }
  }

  // Recompute mastery & apply CAT baseline calibration for newly diagnosed concepts
  await recomputeSubjectMastery(session.subjectId, params.userId, now);

  const refreshedNodes = await db
    .select()
    .from(conceptNodes)
    .where(eq(conceptNodes.subjectId, session.subjectId));

  const catByNodeId = new Map(
    tested.map((t) => [t.conceptNodeId, t]),
  );

  // Blend CAT diagnostic baseline into concepts that had unstarted/zero mastery before CAT
  const blendedInputs = refreshedNodes.map((node) => {
    const cat = catByNodeId.get(node.id);
    if (cat && node.masteryScore < 1) {
      return {
        id: node.id,
        parentId: node.parentId,
        score: cat.estimatedMastery,
        status: cat.recommendedStatus,
        weight: Math.max(1, cat.questionsAnswered),
      };
    }
    return {
      id: node.id,
      parentId: node.parentId,
      score: node.masteryScore,
      status: node.masteryStatus,
      weight: 1,
    };
  });

  const rolled = rollupTreeMastery(blendedInputs);
  await Promise.all(
    refreshedNodes.map((node) => {
      const next = rolled.get(node.id);
      if (!next) return Promise.resolve();
      return db
        .update(conceptNodes)
        .set({
          masteryScore: next.score,
          masteryStatus: next.status,
          masteryUpdatedAt: now,
          updatedAt: now,
        })
        .where(eq(conceptNodes.id, node.id));
    }),
  );

  const accuracyRate =
    answered.length > 0
      ? Math.round((answered.filter((r) => (r.scoreRatio ?? 0) >= 0.7).length / answered.length) * 1000) / 10
      : 0;

  const summaryReport: CatSummaryReport = {
    stopReason: params.stopReason,
    overallTheta: estimate.theta,
    overallStandardError: estimate.standardError,
    abilityScore: estimate.abilityScore,
    questionsAnswered: answered.length,
    accuracyRate,
    strengths,
    weaknesses,
    recommendedOrder,
    syncedPracticeCount,
    conceptBreakdown,
  };

  await db
    .update(catSessions)
    .set({
      status: "completed",
      theta: estimate.theta,
      standardError: estimate.standardError,
      abilityScore: estimate.abilityScore,
      summaryReport,
      feedbackSyncedAt: now,
      completedAt: now,
      updatedAt: now,
    })
    .where(eq(catSessions.id, session.id));

  return summaryReport;
}
