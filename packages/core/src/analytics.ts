import { computeCardRetrievability, type FsrsCardSnapshot } from "./fsrs.ts";

const MS_PER_DAY = 24 * 60 * 60 * 1000;

function toUtcDateKey(date: Date): string {
  return date.toISOString().slice(0, 10);
}

function startOfUtcDay(date: Date): Date {
  return new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate()));
}

// =============================================================================
// 1. Forgetting Curve Forecast (30-day projected retrievability & due load)
// =============================================================================

export interface ForgettingForecastPoint {
  dayOffset: number;
  date: string;
  avgRetrievability: number; // 0..100
  atRiskCards: number; // reviewed cards with R(t) < 0.70
  dueCards: number; // cards whose dueAt falls on this day (day 0 includes overdue)
}

export interface StabilityBucket {
  bucket: "new" | "lt_1d" | "1_7d" | "7_30d" | "gt_30d";
  count: number;
}

export interface ForgettingForecastResult {
  points: ForgettingForecastPoint[];
  currentAvgRetrievability: number; // 0..100
  projectedDay7Retrievability: number; // 0..100
  projectedDay30Retrievability: number; // 0..100
  reviewedCardCount: number;
  totalCardCount: number;
  stabilityBuckets: StabilityBucket[];
}

export function computeForgettingCurveForecast(
  cards: FsrsCardSnapshot[],
  now: Date = new Date(),
  horizonDays = 30,
): ForgettingForecastResult {
  const todayStart = startOfUtcDay(now);
  const reviewedCards = cards.filter((c) => c.reps > 0 && c.stability > 0 && c.lastReviewAt);

  // Stability distribution buckets
  const bucketCounts: Record<StabilityBucket["bucket"], number> = {
    new: 0,
    lt_1d: 0,
    "1_7d": 0,
    "7_30d": 0,
    gt_30d: 0,
  };
  for (const card of cards) {
    if (card.reps === 0 || card.stability <= 0) {
      bucketCounts.new++;
    } else if (card.stability < 1) {
      bucketCounts.lt_1d++;
    } else if (card.stability < 7) {
      bucketCounts["1_7d"]++;
    } else if (card.stability < 30) {
      bucketCounts["7_30d"]++;
    } else {
      bucketCounts.gt_30d++;
    }
  }

  // Bucket due counts by dayOffset
  const dueByOffset = new Map<number, number>();
  for (const card of cards) {
    const dueDay = startOfUtcDay(card.dueAt);
    const diffDays = Math.floor((dueDay.getTime() - todayStart.getTime()) / MS_PER_DAY);
    const clampedOffset = diffDays <= 0 ? 0 : diffDays;
    if (clampedOffset <= horizonDays) {
      dueByOffset.set(clampedOffset, (dueByOffset.get(clampedOffset) ?? 0) + 1);
    }
  }

  const points: ForgettingForecastPoint[] = [];
  for (let d = 0; d <= horizonDays; d++) {
    const targetTime = new Date(now.getTime() + d * MS_PER_DAY);
    const dateKey = toUtcDateKey(new Date(todayStart.getTime() + d * MS_PER_DAY));

    let sumR = 0;
    let atRiskCards = 0;
    for (const card of reviewedCards) {
      const r = computeCardRetrievability(card, targetTime);
      sumR += r;
      if (r < 0.7) atRiskCards++;
    }

    const avgRetrievability =
      reviewedCards.length > 0
        ? Math.round((sumR / reviewedCards.length) * 1000) / 10
        : 0;

    points.push({
      dayOffset: d,
      date: dateKey,
      avgRetrievability,
      atRiskCards,
      dueCards: dueByOffset.get(d) ?? 0,
    });
  }

  return {
    points,
    currentAvgRetrievability: points[0]?.avgRetrievability ?? 0,
    projectedDay7Retrievability:
      points[Math.min(7, points.length - 1)]?.avgRetrievability ?? 0,
    projectedDay30Retrievability: points[points.length - 1]?.avgRetrievability ?? 0,
    reviewedCardCount: reviewedCards.length,
    totalCardCount: cards.length,
    stabilityBuckets: (
      ["new", "lt_1d", "1_7d", "7_30d", "gt_30d"] as const
    ).map((bucket) => ({
      bucket,
      count: bucketCounts[bucket],
    })),
  };
}

// =============================================================================
// 2. Review Activity Heatmap & Upcoming Workload Forecast
// =============================================================================

export interface ReviewSample {
  reviewedAt: Date;
  rating: number; // 1=Again, 2=Hard, 3=Good, 4=Easy
  durationMs?: number | null;
}

export interface HeatmapDayCell {
  date: string;
  weekday: number; // 0 (Sun) .. 6 (Sat)
  reviewCount: number;
  againCount: number;
  retentionRate: number | null; // 0..100
  intensity: 0 | 1 | 2 | 3 | 4;
}

export interface UpcomingLoadDay {
  date: string;
  dayOffset: number;
  dueCount: number;
  intensity: 0 | 1 | 2 | 3 | 4;
}

export interface ReviewHeatmapResult {
  pastDays: HeatmapDayCell[];
  upcomingDays: UpcomingLoadDay[];
  currentStreakDays: number;
  longestStreakDays: number;
  totalReviews30d: number;
  retentionRate30d: number | null; // 0..100 (rating >= 2)
  avgDailyReviews30d: number;
}

function quantizeIntensity(value: number, maxVal: number): 0 | 1 | 2 | 3 | 4 {
  if (value <= 0 || maxVal <= 0) return 0;
  const ratio = value / maxVal;
  if (ratio <= 0.25) return 1;
  if (ratio <= 0.5) return 2;
  if (ratio <= 0.75) return 3;
  return 4;
}

export function computeReviewHeatmap(
  reviews: ReviewSample[],
  cards: FsrsCardSnapshot[],
  now: Date = new Date(),
  pastWindowDays = 84,
  futureWindowDays = 14,
): ReviewHeatmapResult {
  const todayStart = startOfUtcDay(now);
  const byDate = new Map<string, { total: number; again: number }>();

  for (const rev of reviews) {
    const key = toUtcDateKey(rev.reviewedAt);
    const cur = byDate.get(key) ?? { total: 0, again: 0 };
    cur.total++;
    if (rev.rating === 1) cur.again++;
    byDate.set(key, cur);
  }

  const rawPast: Array<{
    date: string;
    weekday: number;
    reviewCount: number;
    againCount: number;
    retentionRate: number | null;
  }> = [];

  let maxPastCount = 0;
  for (let offset = pastWindowDays - 1; offset >= 0; offset--) {
    const dayDate = new Date(todayStart.getTime() - offset * MS_PER_DAY);
    const key = toUtcDateKey(dayDate);
    const agg = byDate.get(key);
    const count = agg?.total ?? 0;
    const again = agg?.again ?? 0;
    if (count > maxPastCount) maxPastCount = count;

    rawPast.push({
      date: key,
      weekday: dayDate.getUTCDay(),
      reviewCount: count,
      againCount: again,
      retentionRate:
        count > 0 ? Math.round(((count - again) / count) * 1000) / 10 : null,
    });
  }

  const pastDays: HeatmapDayCell[] = rawPast.map((cell) => ({
    ...cell,
    intensity: quantizeIntensity(cell.reviewCount, Math.max(4, maxPastCount)),
  }));

  // Compute streaks across the past window (and any consecutive older dates present)
  let longestStreakDays = 0;
  let running = 0;
  for (const cell of pastDays) {
    if (cell.reviewCount > 0) {
      running++;
      if (running > longestStreakDays) longestStreakDays = running;
    } else {
      running = 0;
    }
  }

  // Current streak: count backwards from today (if today has 0, allow streak ending yesterday)
  let currentStreakDays = 0;
  const startIdx =
    (pastDays[pastDays.length - 1]?.reviewCount ?? 0) > 0
      ? pastDays.length - 1
      : pastDays.length - 2;
  for (let idx = startIdx; idx >= 0; idx--) {
    if ((pastDays[idx]?.reviewCount ?? 0) > 0) {
      currentStreakDays++;
    } else {
      break;
    }
  }

  // Last 30 days KPIs
  const last30 = pastDays.slice(-30);
  const totalReviews30d = last30.reduce((sum, d) => sum + d.reviewCount, 0);
  const totalAgain30d = last30.reduce((sum, d) => sum + d.againCount, 0);
  const retentionRate30d =
    totalReviews30d > 0
      ? Math.round(((totalReviews30d - totalAgain30d) / totalReviews30d) * 1000) / 10
      : null;
  const avgDailyReviews30d = Math.round((totalReviews30d / 30) * 10) / 10;

  // Upcoming review load for next 14 days
  const upcomingCounts = new Array<number>(futureWindowDays).fill(0);
  for (const card of cards) {
    const dueDay = startOfUtcDay(card.dueAt);
    const diff = Math.floor((dueDay.getTime() - todayStart.getTime()) / MS_PER_DAY);
    const bucket = diff <= 0 ? 0 : diff;
    if (bucket >= 0 && bucket < futureWindowDays) {
      upcomingCounts[bucket] = (upcomingCounts[bucket] ?? 0) + 1;
    }
  }
  const maxUpcoming = Math.max(4, ...upcomingCounts);
  const upcomingDays: UpcomingLoadDay[] = upcomingCounts.map((dueCount, dayOffset) => {
    const dayDate = new Date(todayStart.getTime() + dayOffset * MS_PER_DAY);
    return {
      date: toUtcDateKey(dayDate),
      dayOffset,
      dueCount,
      intensity: quantizeIntensity(dueCount, maxUpcoming),
    };
  });

  return {
    pastDays,
    upcomingDays,
    currentStreakDays,
    longestStreakDays,
    totalReviews30d,
    retentionRate30d,
    avgDailyReviews30d,
  };
}

// =============================================================================
// 3. Historical Exam Trends
// =============================================================================

export interface GradedExamInput {
  id: string;
  title: string;
  subjectId: string;
  subjectTitle: string;
  submittedAt: Date;
  percentageScore: number;
  earnedPoints: number;
  totalPoints: number;
}

export interface ExamTrendPoint {
  examId: string;
  title: string;
  subjectId: string;
  subjectTitle: string;
  submittedAt: string;
  dateLabel: string;
  percentageScore: number;
  movingAverage: number;
  earnedPoints: number;
  totalPoints: number;
}

export interface ExamTrendsResult {
  points: ExamTrendPoint[];
  gradedCount: number;
  averageScore: number | null;
  bestScore: number | null;
  latestScore: number | null;
  scoreDelta: number | null; // latest - previous
}

export function computeExamTrendSeries(exams: GradedExamInput[]): ExamTrendsResult {
  const sorted = [...exams].sort(
    (a, b) => a.submittedAt.getTime() - b.submittedAt.getTime(),
  );

  const points: ExamTrendPoint[] = sorted.map((exam, idx) => {
    const windowSlice = sorted.slice(Math.max(0, idx - 2), idx + 1);
    const movingAverage =
      Math.round(
        (windowSlice.reduce((sum, item) => sum + item.percentageScore, 0) /
          windowSlice.length) *
          10,
      ) / 10;

    return {
      examId: exam.id,
      title: exam.title,
      subjectId: exam.subjectId,
      subjectTitle: exam.subjectTitle,
      submittedAt: exam.submittedAt.toISOString(),
      dateLabel: toUtcDateKey(exam.submittedAt).slice(5),
      percentageScore: Math.round(exam.percentageScore * 10) / 10,
      movingAverage,
      earnedPoints: exam.earnedPoints,
      totalPoints: exam.totalPoints,
    };
  });

  if (points.length === 0) {
    return {
      points: [],
      gradedCount: 0,
      averageScore: null,
      bestScore: null,
      latestScore: null,
      scoreDelta: null,
    };
  }

  const averageScore =
    Math.round(
      (points.reduce((sum, p) => sum + p.percentageScore, 0) / points.length) * 10,
    ) / 10;
  const bestScore = Math.max(...points.map((p) => p.percentageScore));
  const latestScore = points[points.length - 1]!.percentageScore;
  const previousScore = points.length >= 2 ? points[points.length - 2]!.percentageScore : null;
  const scoreDelta =
    previousScore !== null
      ? Math.round((latestScore - previousScore) * 10) / 10
      : null;

  return {
    points,
    gradedCount: points.length,
    averageScore,
    bestScore,
    latestScore,
    scoreDelta,
  };
}
