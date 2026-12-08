import { db, examQuestions, exams } from "@evalia/db";
import { and, eq } from "drizzle-orm";
import { NextResponse } from "next/server";
import { z } from "zod";
import { getCurrentUser } from "@/server/auth";

const saveAnswerSchema = z.object({
  questionId: z.string().uuid(),
  userAnswer: z.unknown().optional(),
  flagged: z.boolean().optional(),
});

export async function PATCH(
  request: Request,
  context: { params: Promise<{ examId: string }> },
) {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const { examId } = await context.params;

  const [exam] = await db
    .select()
    .from(exams)
    .where(and(eq(exams.id, examId), eq(exams.userId, user.id)));

  if (!exam) return NextResponse.json({ error: "Exam not found" }, { status: 404 });
  if (exam.status !== "in_progress") {
    return NextResponse.json({ error: "Exam is not in progress" }, { status: 409 });
  }

  const body = await request.json().catch(() => null);
  const parsed = saveAnswerSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid answer update" }, { status: 400 });
  }

  const updatePayload: Record<string, unknown> = {};
  if (parsed.data.userAnswer !== undefined) updatePayload.userAnswer = parsed.data.userAnswer;
  if (parsed.data.flagged !== undefined) updatePayload.flagged = parsed.data.flagged;

  await db
    .update(examQuestions)
    .set(updatePayload)
    .where(
      and(
        eq(examQuestions.id, parsed.data.questionId),
        eq(examQuestions.examId, examId),
      ),
    );

  return NextResponse.json({ ok: true });
}
