import { examGenerationOutputSchema, generateJsonObject, languageInstruction } from "@evalia/ai";
import { conceptNodes, db, examQuestions, exams, subjects } from "@evalia/db";
import { and, asc, desc, eq } from "drizzle-orm";
import { NextResponse } from "next/server";
import { z } from "zod";
import { AiModelNotConfiguredError, getUserChatModel } from "@/server/ai-router";
import { getCurrentUser } from "@/server/auth";
import { enforceAiRateLimit } from "@/server/rate-limit";

const createExamSchema = z.object({
  subjectId: z.string().uuid(),
  title: z.string().trim().min(1).max(160).optional(),
  scope: z.enum(["full_subject", "weak_nodes", "custom_nodes"]).default("full_subject"),
  conceptNodeIds: z.array(z.string().uuid()).optional(),
  durationMinutes: z.number().int().min(5).max(180).default(30),
  questionDistribution: z.object({
    single_choice: z.number().int().min(0).max(20).default(4),
    multiple_choice: z.number().int().min(0).max(15).default(2),
    fill_blank: z.number().int().min(0).max(15).default(2),
    short_answer: z.number().int().min(0).max(10).default(2),
  }),
});

export async function GET(request: Request) {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const subjectId = new URL(request.url).searchParams.get("subjectId");
  const rows = await db
    .select({
      exam: exams,
      subjectTitle: subjects.title,
    })
    .from(exams)
    .innerJoin(subjects, eq(exams.subjectId, subjects.id))
    .where(
      subjectId
        ? and(eq(exams.userId, user.id), eq(exams.subjectId, subjectId))
        : eq(exams.userId, user.id),
    )
    .orderBy(desc(exams.createdAt));

  return NextResponse.json({
    exams: rows.map(({ exam, subjectTitle }) => ({ ...exam, subjectTitle })),
  });
}

export async function POST(request: Request) {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const limited = enforceAiRateLimit(user.id);
  if (limited) return limited;

  const rawBody = await request.json().catch(() => null);
  const parsed = createExamSchema.safeParse(rawBody);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Invalid exam blueprint", details: parsed.error.flatten() },
      { status: 400 },
    );
  }

  const { subjectId, scope, conceptNodeIds, durationMinutes, questionDistribution } = parsed.data;
  const totalQuestions =
    questionDistribution.single_choice +
    questionDistribution.multiple_choice +
    questionDistribution.fill_blank +
    questionDistribution.short_answer;

  if (totalQuestions < 1 || totalQuestions > 30) {
    return NextResponse.json(
      { error: "Total question count must be between 1 and 30" },
      { status: 400 },
    );
  }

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
  const candidatePool = leafNodes.length > 0 ? leafNodes : allNodes;

  let targetNodes = candidatePool;
  if (scope === "weak_nodes") {
    const weak = candidatePool
      .filter((n) => n.masteryStatus === "at_risk" || n.masteryScore < 65)
      .sort((a, b) => a.masteryScore - b.masteryScore);
    targetNodes = weak.length > 0 ? weak.slice(0, 8) : candidatePool.slice(0, 8);
  } else if (scope === "custom_nodes" && conceptNodeIds && conceptNodeIds.length > 0) {
    const selectedSet = new Set(conceptNodeIds);
    const filtered = allNodes.filter((n) => selectedSet.has(n.id));
    if (filtered.length > 0) targetNodes = filtered;
  }

  const examTitle =
    parsed.data.title ||
    (subject.language === "zh-CN"
      ? `${subject.title} · 模拟考试`
      : `${subject.title} · Mock Exam`);

  try {
    const { model } = await getUserChatModel(user.id, "reasoning");

    const nodeSummaryList = targetNodes
      .slice(0, 12)
      .map(
        (n) =>
          `- id: "${n.id}" | title: "${n.title}" | summary: "${n.summary ?? ""}" | lesson_excerpt: "${(n.lessonMarkdown ?? "").slice(0, 450)}"`,
      )
      .join("\n");

    const { object } = await generateJsonObject({
      model,
      schema: examGenerationOutputSchema,
      system: [
        "You are Evalia's exam author.",
        "Create a rigorous, balanced exam paper strictly adhering to the requested question type counts.",
        "Every question MUST reference one of the provided conceptNodeId UUIDs verbatim.",
        "Point allocation: single_choice=2, multiple_choice=3, fill_blank=3, short_answer=6.",
        "For single_choice/multiple_choice provide 4 options (ids A, B, C, D) and correctOptionIds.",
        "For fill_blank include ____ in question and acceptedAnswers.",
        "For short_answer ALWAYS include a structured rubric with 2-4 criteria whose weights sum to points.",
        languageInstruction(subject.language),
      ].join("\n"),
      prompt: [
        `Subject: ${subject.title}`,
        `Question counts required:`,
        `- single_choice: ${questionDistribution.single_choice}`,
        `- multiple_choice: ${questionDistribution.multiple_choice}`,
        `- fill_blank: ${questionDistribution.fill_blank}`,
        `- short_answer: ${questionDistribution.short_answer}`,
        `Target Concept Nodes:\n${nodeSummaryList}`,
      ].join("\n\n"),
    });

    const validNodeIds = new Set(targetNodes.map((n) => n.id));
    const fallbackNodeId = targetNodes[0]!.id;

    const normalizedQuestions = object.questions.map((q, idx) => ({
      conceptNodeId: validNodeIds.has(q.conceptNodeId)
        ? q.conceptNodeId
        : (targetNodes[idx % targetNodes.length]?.id ?? fallbackNodeId),
      orderIndex: idx,
      questionType: q.questionType,
      points: q.points,
      promptData: {
        question: q.question,
        options: q.options,
        correctOptionIds: q.correctOptionIds,
        answer: q.answer,
        acceptedAnswers: q.acceptedAnswers,
        explanation: q.explanation,
      },
      rubric: q.rubric ?? null,
    }));

    const totalPoints = normalizedQuestions.reduce((sum, q) => sum + q.points, 0);

    const [createdExam] = await db
      .insert(exams)
      .values({
        subjectId,
        userId: user.id,
        title: examTitle,
        blueprint: {
          scope,
          conceptNodeIds: targetNodes.map((n) => n.id),
          durationMinutes,
          questionDistribution,
        },
        status: "ready",
        totalPoints,
      })
      .returning();

    await db.insert(examQuestions).values(
      normalizedQuestions.map((q) => ({
        examId: createdExam!.id,
        ...q,
      })),
    );

    return NextResponse.json({ exam: createdExam }, { status: 201 });
  } catch (err) {
    if (err instanceof AiModelNotConfiguredError) {
      return NextResponse.json({ error: err.message }, { status: 412 });
    }
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Failed to generate exam" },
      { status: 500 },
    );
  }
}
