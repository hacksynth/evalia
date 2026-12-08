import {
  computeExamTrendSeries,
  computeForgettingCurveForecast,
  computeReviewHeatmap,
  type FsrsCardSnapshot,
} from "@evalia/core";
import {
  conceptNodes,
  db,
  exams,
  practiceItems,
  practiceReviews,
  subjects,
} from "@evalia/db";
import { and, asc, eq, gte, inArray } from "drizzle-orm";
import { NextResponse } from "next/server";
import { getCurrentUser } from "@/server/auth";

export async function GET(request: Request) {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const subjectIdParam = new URL(request.url).searchParams.get("subjectId")?.trim() || null;
  const now = new Date();

  const userSubjects = await db
    .select({
      id: subjects.id,
      title: subjects.title,
      language: subjects.language,
    })
    .from(subjects)
    .where(eq(subjects.userId, user.id))
    .orderBy(asc(subjects.title));

  const subjectTitleById = new Map(userSubjects.map((s) => [s.id, s.title]));

  if (subjectIdParam && !subjectTitleById.has(subjectIdParam)) {
    return NextResponse.json({ error: "Subject not found" }, { status: 404 });
  }

  const activeSubjectIds = subjectIdParam
    ? [subjectIdParam]
    : userSubjects.map((s) => s.id);

  // 1. Practice items (non-suspended)
  const itemRows =
    activeSubjectIds.length > 0
      ? await db
          .select()
          .from(practiceItems)
          .where(
            and(
              eq(practiceItems.userId, user.id),
              eq(practiceItems.isSuspended, false),
              inArray(practiceItems.subjectId, activeSubjectIds),
            ),
          )
      : [];

  const cards: FsrsCardSnapshot[] = itemRows.map((i) => ({
    fsrsState: i.fsrsState,
    dueAt: i.dueAt,
    stability: i.stability,
    difficulty: i.difficulty,
    elapsedDays: i.elapsedDays,
    scheduledDays: i.scheduledDays,
    reps: i.reps,
    lapses: i.lapses,
    lastReviewAt: i.lastReviewAt,
  }));

  const dueToday = itemRows.filter((i) => i.dueAt.getTime() <= now.getTime()).length;

  // 2. Practice reviews over past 90 days
  const ninetyDaysAgo = new Date(now.getTime() - 90 * 24 * 60 * 60 * 1000);
  const itemIds = itemRows.map((i) => i.id);
  const reviewRows =
    itemIds.length > 0
      ? await db
          .select({
            reviewedAt: practiceReviews.reviewedAt,
            rating: practiceReviews.rating,
            durationMs: practiceReviews.durationMs,
          })
          .from(practiceReviews)
          .where(
            and(
              eq(practiceReviews.userId, user.id),
              inArray(practiceReviews.practiceItemId, itemIds),
              gte(practiceReviews.reviewedAt, ninetyDaysAgo),
            ),
          )
      : [];

  // 3. Graded exams
  const examRows =
    activeSubjectIds.length > 0
      ? await db
          .select()
          .from(exams)
          .where(
            and(
              eq(exams.userId, user.id),
              eq(exams.status, "graded"),
              inArray(exams.subjectId, activeSubjectIds),
            ),
          )
      : [];

  // 4. Concept mastery distribution
  const nodeRows =
    activeSubjectIds.length > 0
      ? await db
          .select({
            id: conceptNodes.id,
            subjectId: conceptNodes.subjectId,
            masteryStatus: conceptNodes.masteryStatus,
            masteryScore: conceptNodes.masteryScore,
          })
          .from(conceptNodes)
          .where(inArray(conceptNodes.subjectId, activeSubjectIds))
      : [];

  const masteryDistribution = {
    unstarted: 0,
    learning: 0,
    practicing: 0,
    mastered: 0,
    at_risk: 0,
  };
  for (const node of nodeRows) {
    masteryDistribution[node.masteryStatus]++;
  }

  const forgettingForecast = computeForgettingCurveForecast(cards, now, 30);
  const reviewHeatmap = computeReviewHeatmap(reviewRows, cards, now, 84, 14);
  const examTrends = computeExamTrendSeries(
    examRows
      .filter((e) => e.percentageScore !== null)
      .map((e) => ({
        id: e.id,
        title: e.title,
        subjectId: e.subjectId,
        subjectTitle: subjectTitleById.get(e.subjectId) ?? "Subject",
        submittedAt: e.submittedAt ?? e.updatedAt,
        percentageScore: e.percentageScore ?? 0,
        earnedPoints: e.earnedPoints ?? 0,
        totalPoints: e.totalPoints,
      })),
  );

  return NextResponse.json({
    selectedSubjectId: subjectIdParam,
    subjects: userSubjects,
    summary: {
      totalCards: cards.length,
      reviewedCards: forgettingForecast.reviewedCardCount,
      dueToday,
      currentAvgRetrievability: forgettingForecast.currentAvgRetrievability,
      retentionRate30d: reviewHeatmap.retentionRate30d,
      currentStreakDays: reviewHeatmap.currentStreakDays,
      longestStreakDays: reviewHeatmap.longestStreakDays,
      totalReviews30d: reviewHeatmap.totalReviews30d,
      gradedExamCount: examTrends.gradedCount,
      averageExamScore: examTrends.averageScore,
      totalConcepts: nodeRows.length,
    },
    forgettingForecast,
    reviewHeatmap,
    examTrends,
    masteryDistribution,
  });
}
