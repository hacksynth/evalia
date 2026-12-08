import { previewFsrsIntervals } from "@evalia/core";
import { conceptNodes, db, practiceItems, subjects } from "@evalia/db";
import { and, asc, eq, lte } from "drizzle-orm";
import { NextResponse } from "next/server";
import { getCurrentUser } from "@/server/auth";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const { searchParams } = new URL(request.url);
  const subjectId = searchParams.get("subjectId");
  const conceptNodeId = searchParams.get("conceptNodeId");
  const includeUpcoming = searchParams.get("includeUpcoming") === "true";

  const now = new Date();
  const conditions = [
    eq(practiceItems.userId, user.id),
    eq(practiceItems.isSuspended, false),
  ];

  if (!includeUpcoming) {
    conditions.push(lte(practiceItems.dueAt, now));
  }
  if (subjectId) {
    conditions.push(eq(practiceItems.subjectId, subjectId));
  }
  if (conceptNodeId) {
    conditions.push(eq(practiceItems.conceptNodeId, conceptNodeId));
  }

  const rows = await db
    .select({
      item: practiceItems,
      conceptTitle: conceptNodes.title,
      subjectTitle: subjects.title,
      subjectLanguage: subjects.language,
    })
    .from(practiceItems)
    .innerJoin(conceptNodes, eq(practiceItems.conceptNodeId, conceptNodes.id))
    .innerJoin(subjects, eq(practiceItems.subjectId, subjects.id))
    .where(and(...conditions))
    .orderBy(asc(practiceItems.dueAt))
    .limit(50);

  const queue = rows.map(({ item, conceptTitle, subjectTitle, subjectLanguage }) => ({
    ...item,
    conceptTitle,
    subjectTitle,
    subjectLanguage,
    intervalPreviews: previewFsrsIntervals(
      {
        fsrsState: item.fsrsState,
        dueAt: item.dueAt,
        stability: item.stability,
        difficulty: item.difficulty,
        elapsedDays: item.elapsedDays,
        scheduledDays: item.scheduledDays,
        reps: item.reps,
        lapses: item.lapses,
        lastReviewAt: item.lastReviewAt,
      },
      now,
    ),
  }));

  return NextResponse.json({ queue, totalDue: queue.length });
}
