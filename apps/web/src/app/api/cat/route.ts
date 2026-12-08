import { planNextCatItem } from "@evalia/core";
import { catResponses, catSessions, conceptNodes, db, subjects } from "@evalia/db";
import { and, asc, desc, eq } from "drizzle-orm";
import { NextResponse } from "next/server";
import { z } from "zod";
import { AiModelNotConfiguredError } from "@/server/ai-router";
import { getCurrentUser } from "@/server/auth";
import { produceAdaptiveCatQuestion, sanitizeUnansweredCatPrompt } from "@/server/cat-service";
import { enforceAiRateLimit } from "@/server/rate-limit";

const createCatSchema = z.object({
  subjectId: z.string().uuid(),
  title: z.string().trim().min(1).max(160).optional(),
  minQuestions: z.number().int().min(3).max(15).default(5),
  maxQuestions: z.number().int().min(5).max(25).default(12),
  seThreshold: z.number().min(0.2).max(0.6).default(0.38),
});

export async function GET(request: Request) {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const subjectId = new URL(request.url).searchParams.get("subjectId");
  const rows = await db
    .select({
      session: catSessions,
      subjectTitle: subjects.title,
    })
    .from(catSessions)
    .innerJoin(subjects, eq(catSessions.subjectId, subjects.id))
    .where(
      subjectId
        ? and(eq(catSessions.userId, user.id), eq(catSessions.subjectId, subjectId))
        : eq(catSessions.userId, user.id),
    )
    .orderBy(desc(catSessions.createdAt));

  return NextResponse.json({
    sessions: rows.map(({ session, subjectTitle }) => ({ ...session, subjectTitle })),
  });
}

export async function POST(request: Request) {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const limited = enforceAiRateLimit(user.id);
  if (limited) return limited;

  const body = await request.json().catch(() => null);
  const parsed = createCatSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Invalid CAT configuration", details: parsed.error.flatten() },
      { status: 400 },
    );
  }

  const { subjectId, minQuestions, seThreshold } = parsed.data;
  const maxQuestions = Math.max(minQuestions, parsed.data.maxQuestions);

  const [subject] = await db
    .select()
    .from(subjects)
    .where(and(eq(subjects.id, subjectId), eq(subjects.userId, user.id)));

  if (!subject) {
    return NextResponse.json({ error: "Subject not found" }, { status: 404 });
  }

  const allNodes = await db
    .select()
    .from(conceptNodes)
    .where(eq(conceptNodes.subjectId, subjectId))
    .orderBy(asc(conceptNodes.depth), asc(conceptNodes.orderIndex));

  if (allNodes.length === 0) {
    return NextResponse.json(
      { error: "Subject has no concept nodes yet. Generate or add concepts first." },
      { status: 400 },
    );
  }

  const parentIds = new Set(allNodes.map((n) => n.parentId).filter(Boolean));
  const leafNodes = allNodes.filter((n) => !parentIds.has(n.id));
  const candidateNodes = leafNodes.length > 0 ? leafNodes : allNodes;

  const firstPlan = planNextCatItem({
    concepts: candidateNodes.map((n) => ({
      id: n.id,
      title: n.title,
      currentMasteryScore: n.masteryScore,
    })),
    observations: [],
    config: { minQuestions, maxQuestions, seThreshold },
  });

  const targetNode =
    candidateNodes.find((n) => n.id === firstPlan.targetConceptNodeId) ?? candidateNodes[0]!;

  try {
    const firstQuestion = await produceAdaptiveCatQuestion({
      userId: user.id,
      subjectTitle: subject.title,
      language: subject.language,
      targetNode,
      targetDifficultyB: firstPlan.targetDifficultyB,
      usedSourceItemIds: new Set(),
      previousStems: [],
    });

    const sessionTitle =
      parsed.data.title ||
      (subject.language === "zh-CN"
        ? `${subject.title} · CAT 自适应诊断`
        : `${subject.title} · CAT Diagnostic`);

    const [createdSession] = await db
      .insert(catSessions)
      .values({
        subjectId,
        userId: user.id,
        title: sessionTitle,
        status: "in_progress",
        minQuestions,
        maxQuestions,
        seThreshold,
        theta: 0,
        standardError: 1,
        abilityScore: 50,
        thetaHistory: [],
      })
      .returning();

    const [insertedResponse] = await db
      .insert(catResponses)
      .values({
        sessionId: createdSession!.id,
        conceptNodeId: firstQuestion.conceptNodeId,
        sourcePracticeItemId: firstQuestion.sourcePracticeItemId,
        orderIndex: 0,
        questionType: firstQuestion.questionType,
        difficultyB: firstQuestion.difficultyB,
        discriminationA: firstQuestion.discriminationA,
        promptData: firstQuestion.promptData,
        rubric: firstQuestion.rubric,
        thetaBefore: 0,
      })
      .returning();

    return NextResponse.json(
      {
        session: createdSession,
        activeQuestion: {
          ...insertedResponse!,
          conceptTitle: targetNode.title,
          promptData: sanitizeUnansweredCatPrompt(insertedResponse!.promptData),
          rubric: null,
        },
      },
      { status: 201 },
    );
  } catch (err) {
    if (err instanceof AiModelNotConfiguredError) {
      return NextResponse.json({ error: err.message }, { status: 412 });
    }
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Failed to initialize CAT session" },
      { status: 500 },
    );
  }
}
