import { conceptNodes, db, examQuestions, exams, subjects } from "@evalia/db";
import { and, asc, eq } from "drizzle-orm";
import { NextResponse } from "next/server";
import { getCurrentUser } from "@/server/auth";

export async function GET(
  _request: Request,
  context: { params: Promise<{ examId: string }> },
) {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const { examId } = await context.params;

  const [row] = await db
    .select({ exam: exams, subjectTitle: subjects.title })
    .from(exams)
    .innerJoin(subjects, eq(exams.subjectId, subjects.id))
    .where(and(eq(exams.id, examId), eq(exams.userId, user.id)));

  if (!row) return NextResponse.json({ error: "Exam not found" }, { status: 404 });

  const questionRows = await db
    .select({
      question: examQuestions,
      conceptTitle: conceptNodes.title,
    })
    .from(examQuestions)
    .innerJoin(conceptNodes, eq(examQuestions.conceptNodeId, conceptNodes.id))
    .where(eq(examQuestions.examId, examId))
    .orderBy(asc(examQuestions.orderIndex));

  const revealSolutions = row.exam.status === "graded";

  const questions = questionRows.map(({ question, conceptTitle }) => ({
    id: question.id,
    conceptNodeId: question.conceptNodeId,
    conceptTitle,
    orderIndex: question.orderIndex,
    questionType: question.questionType,
    points: question.points,
    userAnswer: question.userAnswer,
    flagged: question.flagged,
    earnedPoints: revealSolutions ? question.earnedPoints : null,
    gradingStatus: question.gradingStatus,
    gradingDetail: revealSolutions ? question.gradingDetail : null,
    syncedPracticeItemId: revealSolutions ? question.syncedPracticeItemId : null,
    rubric: revealSolutions ? question.rubric : null,
    promptData: revealSolutions
      ? question.promptData
      : {
          question: question.promptData.question,
          options: question.promptData.options,
        },
  }));

  return NextResponse.json({
    exam: { ...row.exam, subjectTitle: row.subjectTitle },
    questions,
  });
}

export async function DELETE(
  _request: Request,
  context: { params: Promise<{ examId: string }> },
) {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const { examId } = await context.params;

  const deleted = await db
    .delete(exams)
    .where(and(eq(exams.id, examId), eq(exams.userId, user.id)))
    .returning({ id: exams.id });

  if (deleted.length === 0) {
    return NextResponse.json({ error: "Exam not found" }, { status: 404 });
  }
  return NextResponse.json({ ok: true });
}
