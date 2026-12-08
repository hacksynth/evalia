import {
  type EvaliaRating,
  type FsrsCardSnapshot,
  previewFsrsIntervals,
  schedulePracticeReview,
} from "./fsrs.ts";
import type { PortablePromptData } from "./interop.ts";

/**
 * Portable offline review record stored in IndexedDB / localStorage while
 * the learner studies offline on mobile or desktop PWA, then synced via
 * POST /api/practice/sync with clientReviewId idempotency.
 */
export interface OfflineReviewRecord {
  clientReviewId: string;
  practiceItemId: string;
  rating: EvaliaRating;
  reviewMode: "exact" | "variant";
  renderedPrompt: PortablePromptData;
  userAnswer: unknown;
  isCorrect: boolean | null;
  durationMs: number;
  reviewedAt: string; // ISO-8601 timestamp when review actually happened
}

export interface OfflineSyncResultSummary {
  syncedIds: string[];
  skippedIds: string[];
  failed: Array<{ clientReviewId: string; error: string }>;
}

/**
 * Deduplicates offline reviews by clientReviewId and orders them chronologically
 * so replay produces deterministic FSRS transitions.
 */
export function normalizeOfflineReviewBatch(
  reviews: OfflineReviewRecord[],
): OfflineReviewRecord[] {
  const seen = new Set<string>();
  const deduped: OfflineReviewRecord[] = [];

  for (const rev of reviews) {
    const id = rev.clientReviewId?.trim();
    if (!id || seen.has(id)) continue;
    seen.add(id);
    deduped.push({
      ...rev,
      clientReviewId: id,
    });
  }

  deduped.sort((a, b) => {
    const ta = new Date(a.reviewedAt).getTime();
    const tb = new Date(b.reviewedAt).getTime();
    return (Number.isFinite(ta) ? ta : 0) - (Number.isFinite(tb) ? tb : 0);
  });

  return deduped;
}

/**
 * Applies a sequence of offline reviews for a single card on top of its last known
 * FSRS snapshot, returning the updated snapshot and next interval previews.
 * Useful both on-device (offline UI update) and during server batch replay.
 */
export function replayOfflineReviewsOnCard(
  initialCard: FsrsCardSnapshot,
  reviewsForCard: OfflineReviewRecord[],
): {
  finalCard: FsrsCardSnapshot;
  transitions: Array<{
    review: OfflineReviewRecord;
    before: FsrsCardSnapshot;
    after: FsrsCardSnapshot;
  }>;
  nextPreviews: ReturnType<typeof previewFsrsIntervals>;
} {
  const ordered = normalizeOfflineReviewBatch(reviewsForCard);
  let current = initialCard;
  const transitions: Array<{
    review: OfflineReviewRecord;
    before: FsrsCardSnapshot;
    after: FsrsCardSnapshot;
  }> = [];

  for (const rev of ordered) {
    const reviewedDate = new Date(rev.reviewedAt);
    const ts = Number.isNaN(reviewedDate.getTime()) ? new Date() : reviewedDate;
    const after = schedulePracticeReview(current, rev.rating, ts);
    transitions.push({ review: rev, before: current, after });
    current = after;
  }

  return {
    finalCard: current,
    transitions,
    nextPreviews: previewFsrsIntervals(current, new Date()),
  };
}
