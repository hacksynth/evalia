import {
  type EvaliaSubjectBackupBundle,
  exportAnkiApkg,
  exportSubjectToMarkdown,
  type PortablePracticeItem,
  serializeQuestionBankJson,
  serializeSubjectBackupJson,
} from "@evalia/core";
import {
  conceptNodes,
  db,
  examQuestions,
  exams,
  practiceItems,
  practiceReviews,
  subjects,
} from "@evalia/db";
import { and, asc, eq, inArray } from "drizzle-orm";
import { NextResponse } from "next/server";
import { getCurrentUser } from "@/server/auth";

function safeFilenameSlug(title: string): string {
  const cleaned = title
    .trim()
    .replace(/[^\p{L}\p{N}_-]+/gu, "-")
    .replace(/-+/g, "-")
    .replace(/^-|-$/g, "")
    .slice(0, 48);
  return cleaned || "evalia-subject";
}

export async function GET(
  request: Request,
  context: { params: Promise<{ id: string }> },
) {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const { id: subjectId } = await context.params;
  const format = (new URL(request.url).searchParams.get("format") ?? "backup-json").toLowerCase();

  const [subject] = await db
    .select()
    .from(subjects)
    .where(and(eq(subjects.id, subjectId), eq(subjects.userId, user.id)));

  if (!subject) {
    return NextResponse.json({ error: "Subject not found" }, { status: 404 });
  }

  const nodes = await db
    .select()
    .from(conceptNodes)
    .where(eq(conceptNodes.subjectId, subjectId))
    .orderBy(asc(conceptNodes.depth), asc(conceptNodes.orderIndex));

  const items = await db
    .select()
    .from(practiceItems)
    .where(and(eq(practiceItems.subjectId, subjectId), eq(practiceItems.userId, user.id)))
    .orderBy(asc(practiceItems.createdAt));

  const nodeTitleById = new Map(nodes.map((n) => [n.id, n.title]));
  const portableItems: PortablePracticeItem[] = items.map((item) => ({
    id: item.id,
    conceptTitle: nodeTitleById.get(item.conceptNodeId) ?? subject.title,
    itemType: item.itemType,
    promptData: item.promptData,
    rubric: item.rubric,
    allowVariants: item.allowVariants,
  }));

  const slug = safeFilenameSlug(subject.title);
  const encodedSlug = encodeURIComponent(slug);

  if (format === "apkg") {
    const apkgBuffer = exportAnkiApkg({
      deckName: subject.title,
      items: portableItems,
    });
    return new NextResponse(new Uint8Array(apkgBuffer), {
      status: 200,
      headers: {
        "Content-Type": "application/octet-stream",
        "Content-Disposition": `attachment; filename="${encodedSlug}.apkg"; filename*=UTF-8''${encodedSlug}.apkg`,
      },
    });
  }

  if (format === "markdown" || format === "md") {
    const md = exportSubjectToMarkdown({
      subjectTitle: subject.title,
      description: subject.description,
      language: subject.language,
      concepts: nodes.map((n) => ({
        title: n.title,
        summary: n.summary,
        lessonMarkdown: n.lessonMarkdown,
      })),
      items: portableItems,
    });
    return new NextResponse(md, {
      status: 200,
      headers: {
        "Content-Type": "text/markdown; charset=utf-8",
        "Content-Disposition": `attachment; filename="${encodedSlug}.md"; filename*=UTF-8''${encodedSlug}.md`,
      },
    });
  }

  if (format === "qbank-json" || format === "qbank") {
    const json = serializeQuestionBankJson({
      subjectTitle: subject.title,
      language: subject.language,
      items: portableItems,
    });
    return new NextResponse(json, {
      status: 200,
      headers: {
        "Content-Type": "application/json; charset=utf-8",
        "Content-Disposition": `attachment; filename="${encodedSlug}-qbank.json"; filename*=UTF-8''${encodedSlug}-qbank.json`,
      },
    });
  }

  // Default: full subject backup (evalia.backup.v1)
  const itemIds = items.map((i) => i.id);
  const reviews =
    itemIds.length > 0
      ? await db
          .select()
          .from(practiceReviews)
          .where(
            and(
              eq(practiceReviews.userId, user.id),
              inArray(practiceReviews.practiceItemId, itemIds),
            ),
          )
          .orderBy(asc(practiceReviews.reviewedAt))
      : [];

  const examRows = await db
    .select()
    .from(exams)
    .where(and(eq(exams.subjectId, subjectId), eq(exams.userId, user.id)))
    .orderBy(asc(exams.createdAt));

  const examIds = examRows.map((e) => e.id);
  const questionRows =
    examIds.length > 0
      ? await db
          .select()
          .from(examQuestions)
          .where(inArray(examQuestions.examId, examIds))
          .orderBy(asc(examQuestions.orderIndex))
      : [];

  const questionsByExamId = new Map<string, typeof questionRows>();
  for (const q of questionRows) {
    const list = questionsByExamId.get(q.examId) ?? [];
    list.push(q);
    questionsByExamId.set(q.examId, list);
  }

  const backup: EvaliaSubjectBackupBundle = {
    schemaVersion: "evalia.backup.v1",
    exportedAt: new Date().toISOString(),
    subject: {
      title: subject.title,
      description: subject.description,
      goalPrompt: subject.goalPrompt,
      language: subject.language,
    },
    conceptNodes: nodes.map((n) => ({
      id: n.id,
      parentId: n.parentId,
      orderIndex: n.orderIndex,
      depth: n.depth,
      title: n.title,
      summary: n.summary,
      learningObjectives: n.learningObjectives,
      lessonMarkdown: n.lessonMarkdown,
      lessonStatus: n.lessonStatus,
      masteryScore: n.masteryScore,
      masteryStatus: n.masteryStatus,
    })),
    practiceItems: items.map((i) => ({
      id: i.id,
      conceptNodeId: i.conceptNodeId,
      itemType: i.itemType,
      promptData: i.promptData,
      rubric: i.rubric,
      allowVariants: i.allowVariants,
      origin: i.origin,
      fsrsState: i.fsrsState,
      dueAt: i.dueAt.toISOString(),
      stability: i.stability,
      difficulty: i.difficulty,
      elapsedDays: i.elapsedDays,
      scheduledDays: i.scheduledDays,
      reps: i.reps,
      lapses: i.lapses,
      lastReviewAt: i.lastReviewAt ? i.lastReviewAt.toISOString() : null,
      isSuspended: i.isSuspended,
    })),
    practiceReviews: reviews.map((r) => ({
      practiceItemId: r.practiceItemId,
      reviewedAt: r.reviewedAt.toISOString(),
      reviewMode: r.reviewMode,
      renderedPrompt: r.renderedPrompt,
      userAnswer: r.userAnswer,
      isCorrect: r.isCorrect,
      aiScore: r.aiScore,
      aiFeedback: r.aiFeedback,
      rating: r.rating,
      durationMs: r.durationMs,
    })),
    exams: examRows.map((e) => ({
      id: e.id,
      title: e.title,
      blueprint: e.blueprint as unknown as Record<string, unknown>,
      status: e.status,
      startedAt: e.startedAt ? e.startedAt.toISOString() : null,
      submittedAt: e.submittedAt ? e.submittedAt.toISOString() : null,
      totalPoints: e.totalPoints,
      earnedPoints: e.earnedPoints,
      percentageScore: e.percentageScore,
      diagnosticReport: e.diagnosticReport,
      questions: (questionsByExamId.get(e.id) ?? []).map((q) => ({
        conceptNodeId: q.conceptNodeId,
        sourcePracticeItemId: q.sourcePracticeItemId,
        orderIndex: q.orderIndex,
        questionType: q.questionType,
        points: q.points,
        promptData: q.promptData,
        rubric: q.rubric,
        userAnswer: q.userAnswer,
        flagged: q.flagged,
        earnedPoints: q.earnedPoints,
        gradingStatus: q.gradingStatus,
        gradingDetail: q.gradingDetail,
      })),
    })),
  };

  const json = serializeSubjectBackupJson(backup);
  return new NextResponse(json, {
    status: 200,
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Content-Disposition": `attachment; filename="${encodedSlug}-backup.json"; filename*=UTF-8''${encodedSlug}-backup.json`,
    },
  });
}
