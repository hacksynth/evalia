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
import { redirect } from "next/navigation";
import {
  AnalyticsDashboard,
  type AnalyticsPayload,
} from "@/components/analytics-dashboard";
import { AppShell } from "@/components/app-shell";
import { getCurrentUser } from "@/server/auth";

export const dynamic = "force-dynamic";

export default async function AnalyticsPage({
  searchParams,
}: {
  searchParams: Promise<{ subjectId?: string }>;
}) {
  const user = await getCurrentUser();
  if (!user) {
    redirect("/login");
  }

  const { subjectId } = await searchParams;
  const now = new Date();

  let initialData: AnalyticsPayload = {
    selectedSubjectId: null,
    subjects: [],
    summary: {
      totalCards: 0,
      reviewedCards: 0,
      dueToday: 0,
      currentAvgRetrievability: 0,
      retentionRate30d: null,
      currentStreakDays: 0,
      longestStreakDays: 0,
      totalReviews30d: 0,
      gradedExamCount: 0,
      averageExamScore: null,
      totalConcepts: 0,
    },
    forgettingForecast: computeForgettingCurveForecast([], now, 30),
    reviewHeatmap: computeReviewHeatmap([], [], now, 84, 14),
    examTrends: computeExamTrendSeries([]),
    masteryDistribution: {
      unstarted: 0,
      learning: 0,
      practicing: 0,
      mastered: 0,
      at_risk: 0,
    },
  };

  try {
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
    const validSubjectId =
      subjectId && subjectTitleById.has(subjectId) ? subjectId : null;
    const activeSubjectIds = validSubjectId
      ? [validSubjectId]
      : userSubjects.map((s) => s.id);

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

    const nodeRows =
      activeSubjectIds.length > 0
        ? await db
            .select({
              id: conceptNodes.id,
              masteryStatus: conceptNodes.masteryStatus,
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

    initialData = {
      selectedSubjectId: validSubjectId,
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
    };
  } catch {
    // Graceful degradation before DB migration
  }

  return (
    <AppShell user={user}>
      <AnalyticsDashboard initialData={initialData} />
    </AppShell>
  );
}
