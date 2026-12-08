import { db, exams } from "@evalia/db";
import { and, eq } from "drizzle-orm";
import { NextResponse } from "next/server";
import { getCurrentUser } from "@/server/auth";

export async function POST(
  _request: Request,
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

  if (exam.status === "in_progress") {
    return NextResponse.json({ exam });
  }
  if (exam.status !== "ready") {
    return NextResponse.json(
      { error: `Exam cannot be started in status "${exam.status}"` },
      { status: 409 },
    );
  }

  const now = new Date();
  const durationMs = Math.max(5, exam.blueprint.durationMinutes ?? 30) * 60 * 1000;
  const expiresAt = new Date(now.getTime() + durationMs);

  const [updated] = await db
    .update(exams)
    .set({
      status: "in_progress",
      startedAt: now,
      expiresAt,
      updatedAt: now,
    })
    .where(eq(exams.id, examId))
    .returning();

  return NextResponse.json({ exam: updated });
}
