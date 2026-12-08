import { parseSubjectBackupJson } from "@evalia/core";
import {
  conceptNodes,
  db,
  type DiagnosticReport,
  type ExamBlueprint,
  examQuestions,
  exams,
  practiceItems,
  practiceReviews,
  subjects,
} from "@evalia/db";
import { NextResponse } from "next/server";
import { getCurrentUser } from "@/server/auth";
import { recomputeSubjectMastery } from "@/server/mastery-service";

export async function POST(request: Request) {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  try {
    const contentType = request.headers.get("content-type") ?? "";
    let rawJson = "";
    let titleOverride: string | undefined;

    if (contentType.includes("multipart/form-data")) {
      const formData = await request.formData();
      const file = formData.get("file");
      if (!(file instanceof File)) {
        return NextResponse.json({ error: "Missing backup JSON file" }, { status: 400 });
      }
      rawJson = await file.text();
      const customTitle = formData.get("title");
      if (typeof customTitle === "string" && customTitle.trim()) {
        titleOverride = customTitle.trim();
      }
    } else {
      rawJson = await request.text();
    }

    const backup = parseSubjectBackupJson(rawJson);

    const [createdSubject] = await db
      .insert(subjects)
      .values({
        userId: user.id,
        title: titleOverride ?? backup.subject.title,
        description: backup.subject.description,
        goalPrompt: backup.subject.goalPrompt,
        language: backup.subject.language,
      })
      .returning();

    const subjectId = createdSubject!.id;

    // 1. Restore concept nodes top-down by depth so parentId references are remapped cleanly
    const nodeIdMap = new Map<string, string>();
    const sortedNodes = [...backup.conceptNodes].sort(
      (a, b) => a.depth - b.depth || a.orderIndex - b.orderIndex,
    );

    for (const node of sortedNodes) {
      const mappedParentId = node.parentId ? (nodeIdMap.get(node.parentId) ?? null) : null;
      const [inserted] = await db
        .insert(conceptNodes)
        .values({
          subjectId,
          parentId: mappedParentId,
          orderIndex: node.orderIndex,
          depth: node.depth,
          title: node.title,
          summary: node.summary,
          learningObjectives: node.learningObjectives ?? [],
          lessonMarkdown: node.lessonMarkdown,
          lessonStatus: node.lessonStatus ?? "empty",
          sourceCitations: [],
          masteryScore: node.masteryScore ?? 0,
          masteryStatus: node.masteryStatus ?? "unstarted",
        })
        .returning();
      nodeIdMap.set(node.id, inserted!.id);
    }

    // 2. Restore practice items with exact FSRS state
    const itemIdMap = new Map<string, string>();
    for (const item of backup.practiceItems) {
      const mappedNodeId = nodeIdMap.get(item.conceptNodeId);
      if (!mappedNodeId) continue;

      const [inserted] = await db
        .insert(practiceItems)
        .values({
          subjectId,
          conceptNodeId: mappedNodeId,
          userId: user.id,
          itemType: item.itemType,
          promptData: item.promptData,
          rubric: item.rubric,
          sourceCitations: [],
          allowVariants: item.allowVariants,
          origin: item.origin,
          fsrsState: item.fsrsState,
          dueAt: new Date(item.dueAt),
          stability: item.stability,
          difficulty: item.difficulty,
          elapsedDays: item.elapsedDays,
          scheduledDays: item.scheduledDays,
          reps: item.reps,
          lapses: item.lapses,
          lastReviewAt: item.lastReviewAt ? new Date(item.lastReviewAt) : null,
          isSuspended: item.isSuspended,
        })
        .returning();
      itemIdMap.set(item.id, inserted!.id);
    }

    // 3. Restore practice review history
    const reviewValues = backup.practiceReviews
      .map((rev) => {
        const mappedItemId = itemIdMap.get(rev.practiceItemId);
        if (!mappedItemId) return null;
        return {
          practiceItemId: mappedItemId,
          userId: user.id,
          reviewedAt: new Date(rev.reviewedAt),
          reviewMode: rev.reviewMode,
          renderedPrompt: rev.renderedPrompt,
          userAnswer: rev.userAnswer,
          isCorrect: rev.isCorrect,
          aiScore: rev.aiScore,
          aiFeedback: rev.aiFeedback,
          rating: rev.rating,
          durationMs: rev.durationMs,
        };
      })
      .filter((r): r is NonNullable<typeof r> => r !== null);

    if (reviewValues.length > 0) {
      await db.insert(practiceReviews).values(reviewValues);
    }

    // 4. Restore exam history
    let restoredExams = 0;
    for (const exam of backup.exams) {
      const [insertedExam] = await db
        .insert(exams)
        .values({
          subjectId,
          userId: user.id,
          title: exam.title,
          blueprint: exam.blueprint as unknown as ExamBlueprint,
          status: exam.status,
          startedAt: exam.startedAt ? new Date(exam.startedAt) : null,
          submittedAt: exam.submittedAt ? new Date(exam.submittedAt) : null,
          totalPoints: exam.totalPoints,
          earnedPoints: exam.earnedPoints,
          percentageScore: exam.percentageScore,
          diagnosticReport: (exam.diagnosticReport as DiagnosticReport | null) ?? null,
        })
        .returning();

      const examQuestionValues = exam.questions
        .map((q) => {
          const mappedNodeId = nodeIdMap.get(q.conceptNodeId);
          if (!mappedNodeId) return null;
          return {
            examId: insertedExam!.id,
            conceptNodeId: mappedNodeId,
            sourcePracticeItemId: q.sourcePracticeItemId
              ? (itemIdMap.get(q.sourcePracticeItemId) ?? null)
              : null,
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
          };
        })
        .filter((q): q is NonNullable<typeof q> => q !== null);

      if (examQuestionValues.length > 0) {
        await db.insert(examQuestions).values(examQuestionValues);
      }
      restoredExams++;
    }

    await recomputeSubjectMastery(subjectId, user.id);

    return NextResponse.json(
      {
        ok: true,
        subject: createdSubject,
        restored: {
          nodes: nodeIdMap.size,
          practiceItems: itemIdMap.size,
          reviews: reviewValues.length,
          exams: restoredExams,
        },
      },
      { status: 201 },
    );
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    return NextResponse.json({ error: message }, { status: 400 });
  }
}
