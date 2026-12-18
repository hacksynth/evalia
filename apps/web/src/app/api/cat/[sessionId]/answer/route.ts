import { generateJsonObject, languageInstruction, rubricGradingOutputSchema } from "@evalia/ai";
import {
  type CatResponseObservation,
  estimateCatAbility,
  gradeObjectiveQuestion,
  planNextCatItem,
} from "@evalia/core";
import { catResponses, catSessions, conceptNodes, db, subjects } from "@evalia/db";
import { and, asc, eq } from "drizzle-orm";
import { NextResponse } from "next/server";
import { z } from "zod";
import { getUserChatModel } from "@/server/ai-router";
import { getCurrentUser } from "@/server/auth";
import {
  finalizeCatSession,
  produceAdaptiveCatQuestion,
  sanitizeUnansweredCatPrompt,
} from "@/server/cat-service";
import { enforceAiRateLimit } from "@/server/rate-limit";

const answerSchema = z.object({
  responseId: z.string().uuid(),
  userAnswer: z.unknown(),
});

export async function POST(
  request: Request,
  context: { params: Promise<{ sessionId: string }> },
) {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const limited = enforceAiRateLimit(user.id);
  if (limited) return limited;
  const { sessionId } = await context.params;

  const body = await request.json().catch(() => null);
  const parsed = answerSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid answer payload" }, { status: 400 });
  }

  const [session] = await db
    .select()
    .from(catSessions)
    .where(and(eq(catSessions.id, sessionId), eq(catSessions.userId, user.id)));

  if (!session) {
    return NextResponse.json({ error: "CAT session not found" }, { status: 404 });
  }
  if (session.status !== "in_progress") {
    return NextResponse.json({ error: "CAT session is already completed" }, { status: 409 });
  }

  const [subject] = await db
    .select()
    .from(subjects)
    .where(eq(subjects.id, session.subjectId));

  if (!subject) {
    return NextResponse.json({ error: "Subject not found" }, { status: 404 });
  }

  const [activeResp] = await db
    .select()
    .from(catResponses)
    .where(
      and(
        eq(catResponses.id, parsed.data.responseId),
        eq(catResponses.sessionId, session.id),
      ),
    );

  if (!activeResp) {
    return NextResponse.json({ error: "Active CAT question not found" }, { status: 404 });
  }
  if (activeResp.answeredAt !== null) {
    return NextResponse.json({ error: "Question already answered" }, { status: 409 });
  }

  // 1. Grade the response (objective instant grader or AI rubric for short_answer)
  let scoreRatio = 0;
  let isCorrect = false;
  let aiFeedback: unknown = null;

  if (
    activeResp.questionType === "single_choice" ||
    activeResp.questionType === "multiple_choice" ||
    activeResp.questionType === "fill_blank"
  ) {
    const normalizedAnswer: string | string[] = Array.isArray(parsed.data.userAnswer)
      ? parsed.data.userAnswer.map(String)
      : typeof parsed.data.userAnswer === "string"
        ? parsed.data.userAnswer
        : "";
    const acceptedAnswers =
      activeResp.promptData.acceptedAnswers && activeResp.promptData.acceptedAnswers.length > 0
        ? activeResp.promptData.acceptedAnswers
        : activeResp.promptData.answer
          ? [activeResp.promptData.answer]
          : [];
    const graded = gradeObjectiveQuestion({
      questionType: activeResp.questionType,
      points: 1,
      correctOptionIds: activeResp.promptData.correctOptionIds,
      acceptedAnswers,
      userAnswer: normalizedAnswer,
    });
    scoreRatio = graded.scoreRatio;
    isCorrect = graded.isCorrect;
  } else {
    const answerText = typeof parsed.data.userAnswer === "string" ? parsed.data.userAnswer.trim() : "";
    if (!answerText) {
      scoreRatio = 0;
      isCorrect = false;
    } else {
      try {
        const { model } = await getUserChatModel(user.id, "fast");
        const { object } = await generateJsonObject({
          model,
          schema: rubricGradingOutputSchema,
          system: [
            "You are Evalia's strict CAT rubric grader.",
            "Evaluate the learner's response criterion-by-criterion and return totalScoreRatio in [0, 1].",
            languageInstruction(subject.language),
          ].join("\n"),
          prompt: [
            `Question: ${activeResp.promptData.question}`,
            `Reference Answer: ${activeResp.promptData.answer ?? activeResp.promptData.explanation}`,
            `Rubric: ${JSON.stringify(activeResp.rubric ?? [])}`,
            `Learner Answer: ${answerText}`,
          ].join("\n\n"),
        });
        scoreRatio = Math.max(0, Math.min(1, object.totalScoreRatio));
        isCorrect = scoreRatio >= 0.7;
        aiFeedback = object;
      } catch {
        // Fallback keyword overlap heuristic if AI is unavailable
        const ref = (activeResp.promptData.answer ?? activeResp.promptData.explanation ?? "").toLowerCase();
        const tokens = ref.split(/\W+/).filter((w) => w.length >= 4);
        const ansLow = answerText.toLowerCase();
        const hits = tokens.filter((t) => ansLow.includes(t)).length;
        scoreRatio = tokens.length > 0 ? Math.min(1, hits / Math.max(3, tokens.length * 0.4)) : 0.5;
        isCorrect = scoreRatio >= 0.65;
      }
    }
  }

  // 2. Compute updated IRT ability theta & SE
  const allResponses = await db
    .select()
    .from(catResponses)
    .where(eq(catResponses.sessionId, session.id))
    .orderBy(asc(catResponses.orderIndex));

  const observations: CatResponseObservation[] = allResponses
    .filter((r) => r.answeredAt !== null && r.scoreRatio !== null)
    .map((r) => ({
      conceptNodeId: r.conceptNodeId,
      difficultyB: r.difficultyB,
      discriminationA: r.discriminationA,
      scoreRatio: r.scoreRatio ?? 0,
    }));

  observations.push({
    conceptNodeId: activeResp.conceptNodeId,
    difficultyB: activeResp.difficultyB,
    discriminationA: activeResp.discriminationA,
    scoreRatio,
  });

  const estimate = estimateCatAbility(observations);
  const now = new Date();

  await db
    .update(catResponses)
    .set({
      userAnswer: parsed.data.userAnswer ?? null,
      isCorrect,
      scoreRatio,
      aiFeedback,
      thetaAfter: estimate.theta,
      seAfter: estimate.standardError,
      answeredAt: now,
    })
    .where(eq(catResponses.id, activeResp.id));

  const allNodes = await db
    .select()
    .from(conceptNodes)
    .where(eq(conceptNodes.subjectId, session.subjectId))
    .orderBy(asc(conceptNodes.depth), asc(conceptNodes.orderIndex));

  const nodeTitleById = new Map(allNodes.map((n) => [n.id, n.title]));
  const nextHistory = [
    ...session.thetaHistory,
    {
      step: observations.length,
      conceptNodeId: activeResp.conceptNodeId,
      conceptTitle: nodeTitleById.get(activeResp.conceptNodeId) ?? "Concept",
      difficultyB: activeResp.difficultyB,
      scoreRatio,
      isCorrect,
      theta: estimate.theta,
      standardError: estimate.standardError,
      abilityScore: estimate.abilityScore,
    },
  ];

  await db
    .update(catSessions)
    .set({
      theta: estimate.theta,
      standardError: estimate.standardError,
      abilityScore: estimate.abilityScore,
      thetaHistory: nextHistory,
      updatedAt: now,
    })
    .where(eq(catSessions.id, session.id));

  // 3. Decide stop vs next adaptive question
  const parentIds = new Set(allNodes.map((n) => n.parentId).filter(Boolean));
  const leafNodes = allNodes.filter((n) => !parentIds.has(n.id));
  const candidateNodes = leafNodes.length > 0 ? leafNodes : allNodes;

  const plan = planNextCatItem({
    concepts: candidateNodes.map((n) => ({
      id: n.id,
      title: n.title,
      currentMasteryScore: n.masteryScore,
    })),
    observations,
    config: {
      minQuestions: session.minQuestions,
      maxQuestions: session.maxQuestions,
      seThreshold: session.seThreshold,
    },
  });

  const gradedItemResult = {
    id: activeResp.id,
    conceptNodeId: activeResp.conceptNodeId,
    conceptTitle: nodeTitleById.get(activeResp.conceptNodeId) ?? "",
    difficultyB: activeResp.difficultyB,
    isCorrect,
    scoreRatio,
    aiFeedback,
    promptData: activeResp.promptData,
    thetaAfter: estimate.theta,
    seAfter: estimate.standardError,
    abilityScore: estimate.abilityScore,
  };

  if (plan.shouldStop || !plan.targetConceptNodeId) {
    const summaryReport = await finalizeCatSession({
      sessionId: session.id,
      userId: user.id,
      stopReason: plan.stopReason ?? "completed",
    });

    return NextResponse.json({
      completed: true,
      graded: gradedItemResult,
      estimate,
      thetaHistory: nextHistory,
      nextQuestion: null,
      summaryReport,
    });
  }

  // Generate next adaptive item
  const targetNode =
    candidateNodes.find((n) => n.id === plan.targetConceptNodeId) ?? candidateNodes[0]!;
  const usedSourceItemIds = new Set(
    allResponses.map((r) => r.sourcePracticeItemId).filter((id): id is string => Boolean(id)),
  );
  const previousStems = allResponses.map((r) => r.promptData.question);

  try {
    const generated = await produceAdaptiveCatQuestion({
      userId: user.id,
      subjectTitle: subject.title,
      language: subject.language,
      targetNode,
      targetDifficultyB: plan.targetDifficultyB,
      usedSourceItemIds,
      previousStems,
    });

    const [insertedNext] = await db
      .insert(catResponses)
      .values({
        sessionId: session.id,
        conceptNodeId: generated.conceptNodeId,
        sourcePracticeItemId: generated.sourcePracticeItemId,
        orderIndex: allResponses.length,
        questionType: generated.questionType,
        difficultyB: generated.difficultyB,
        discriminationA: generated.discriminationA,
        promptData: generated.promptData,
        rubric: generated.rubric,
        thetaBefore: estimate.theta,
      })
      .returning();

    return NextResponse.json({
      completed: false,
      graded: gradedItemResult,
      estimate,
      thetaHistory: nextHistory,
      nextQuestion: {
        ...insertedNext!,
        conceptTitle: targetNode.title,
        promptData: sanitizeUnansweredCatPrompt(insertedNext!.promptData),
        rubric: null,
      },
      summaryReport: null,
    });
  } catch {
    // If next-question generation fails (e.g. bank exhausted & no AI), finalize cleanly with gathered observations
    const summaryReport = await finalizeCatSession({
      sessionId: session.id,
      userId: user.id,
      stopReason: "item_pool_exhausted",
    });

    return NextResponse.json({
      completed: true,
      graded: gradedItemResult,
      estimate,
      thetaHistory: nextHistory,
      nextQuestion: null,
      summaryReport,
    });
  }
}
