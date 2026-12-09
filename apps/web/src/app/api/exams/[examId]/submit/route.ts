import { db, enqueueJob, examQuestions, exams } from "@evalia/db";
import { and, eq } from "drizzle-orm";
import { NextResponse } from "next/server";
import { getCurrentUser } from "@/server/auth";
import { gradeExam, markExamGradingFailed } from "@/server/exam-grading";
import { wantsAsync } from "@/server/jobs/async-request";
import { enforceAiRateLimit } from "@/server/rate-limit";

export async function POST(
  request: Request,
  context: { params: Promise<{ examId: string }> },
) {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const limited = enforceAiRateLimit(user.id);
  if (limited) return limited;
  const { examId } = await context.params;

  const [exam] = await db
    .select()
    .from(exams)
    .where(and(eq(exams.id, examId), eq(exams.userId, user.id)));

  if (!exam) return NextResponse.json({ error: "Exam not found" }, { status: 404 });
  if (exam.status === "graded") {
    return NextResponse.json({ exam });
  }
  if (exam.status === "grading") {
    // Already submitted and being graded in the background; do not grade twice.
    return NextResponse.json({ exam }, { status: 202 });
  }

  // Optional final answers batch submitted alongside submit call
  const body = (await request.json().catch(() => ({}))) as {
    answers?: Record<string, unknown>;
  };

  if (body.answers) {
    const questionRows = await db
      .select({ id: examQuestions.id })
      .from(examQuestions)
      .where(eq(examQuestions.examId, examId));
    for (const q of questionRows) {
      if (Object.hasOwn(body.answers, q.id)) {
        await db
          .update(examQuestions)
          .set({ userAnswer: body.answers[q.id] ?? null })
          .where(eq(examQuestions.id, q.id));
      }
    }
  }

  const now = new Date();
  const [grading] = await db
    .update(exams)
    .set({ status: "grading", submittedAt: now, updatedAt: now })
    .where(eq(exams.id, examId))
    .returning();

  if (wantsAsync(request)) {
    const job = await enqueueJob({
      userId: user.id,
      jobType: "grade_exam",
      payload: { examId },
    });
    return NextResponse.json(
      { exam: grading, job: { id: job!.id, status: job!.status } },
      { status: 202, headers: { Location: `/api/jobs/${job!.id}` } },
    );
  }

  try {
    const result = await gradeExam({ examId, userId: user.id });
    return NextResponse.json(result);
  } catch (err) {
    await markExamGradingFailed(examId);
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Grading failed" },
      { status: 500 },
    );
  }
}
