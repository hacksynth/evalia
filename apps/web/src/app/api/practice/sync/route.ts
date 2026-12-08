import {
  normalizeOfflineReviewBatch,
  type OfflineReviewRecord,
  replayOfflineReviewsOnCard,
} from "@evalia/core";
import { db, practiceItems, type PracticePromptData, practiceReviews } from "@evalia/db";
import { and, eq, inArray } from "drizzle-orm";
import { NextResponse } from "next/server";
import { z } from "zod";
import { getCurrentUser } from "@/server/auth";
import { recomputeSubjectMastery } from "@/server/mastery-service";

const offlineReviewSchema = z.object({
  clientReviewId: z.string().trim().min(4).max(120),
  practiceItemId: z.string().uuid(),
  rating: z.union([z.literal(1), z.literal(2), z.literal(3), z.literal(4)]),
  reviewMode: z.enum(["exact", "variant"]).default("exact"),
  renderedPrompt: z.custom<PracticePromptData>().optional(),
  userAnswer: z.unknown().optional(),
  isCorrect: z.boolean().nullable().optional(),
  durationMs: z.number().int().min(0).max(86_400_000).default(0),
  reviewedAt: z.string().datetime(),
});

const syncPayloadSchema = z.object({
  reviews: z.array(offlineReviewSchema).max(200),
});

export async function POST(request: Request) {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const body = await request.json().catch(() => null);
  const parsed = syncPayloadSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Invalid offline sync payload", details: parsed.error.flatten() },
      { status: 400 },
    );
  }

  const normalized = normalizeOfflineReviewBatch(
    parsed.data.reviews.map((r) => ({
      clientReviewId: r.clientReviewId,
      practiceItemId: r.practiceItemId,
      rating: r.rating,
      reviewMode: r.reviewMode,
      renderedPrompt: r.renderedPrompt ?? { question: "", explanation: "" },
      userAnswer: r.userAnswer ?? null,
      isCorrect: r.isCorrect ?? null,
      durationMs: r.durationMs,
      reviewedAt: r.reviewedAt,
    })),
  );

  if (normalized.length === 0) {
    return NextResponse.json({ syncedIds: [], skippedIds: [], failed: [] });
  }

  // Check which clientReviewIds were already synced (idempotent retry protection)
  const incomingIds = normalized.map((r) => r.clientReviewId);
  const existingReviews = await db
    .select({ clientReviewId: practiceReviews.clientReviewId })
    .from(practiceReviews)
    .where(
      and(
        eq(practiceReviews.userId, user.id),
        inArray(practiceReviews.clientReviewId, incomingIds),
      ),
    );

  const alreadySyncedSet = new Set(
    existingReviews.map((r) => r.clientReviewId).filter((id): id is string => Boolean(id)),
  );

  const syncedIds: string[] = [];
  const skippedIds: string[] = [];
  const failed: Array<{ clientReviewId: string; error: string }> = [];
  const pendingByItem = new Map<string, OfflineReviewRecord[]>();

  for (const rev of normalized) {
    if (alreadySyncedSet.has(rev.clientReviewId)) {
      skippedIds.push(rev.clientReviewId);
      continue;
    }
    const list = pendingByItem.get(rev.practiceItemId) ?? [];
    list.push(rev);
    pendingByItem.set(rev.practiceItemId, list);
  }

  const itemIds = Array.from(pendingByItem.keys());
  const affectedSubjectIds = new Set<string>();

  if (itemIds.length > 0) {
    const ownedItems = await db
      .select()
      .from(practiceItems)
      .where(and(eq(practiceItems.userId, user.id), inArray(practiceItems.id, itemIds)));

    const itemMap = new Map(ownedItems.map((i) => [i.id, i]));

    for (const [itemId, reviewsForItem] of pendingByItem.entries()) {
      const item = itemMap.get(itemId);
      if (!item) {
        for (const rev of reviewsForItem) {
          failed.push({ clientReviewId: rev.clientReviewId, error: "Practice item not found" });
        }
        continue;
      }

      const initialSnapshot = {
        fsrsState: item.fsrsState,
        dueAt: item.dueAt,
        stability: item.stability,
        difficulty: item.difficulty,
        elapsedDays: item.elapsedDays,
        scheduledDays: item.scheduledDays,
        reps: item.reps,
        lapses: item.lapses,
        lastReviewAt: item.lastReviewAt,
      };

      const replayed = replayOfflineReviewsOnCard(initialSnapshot, reviewsForItem);

      for (const tr of replayed.transitions) {
        try {
          await db.insert(practiceReviews).values({
            practiceItemId: item.id,
            userId: user.id,
            reviewedAt: new Date(tr.review.reviewedAt),
            reviewMode: tr.review.reviewMode,
            renderedPrompt:
              tr.review.renderedPrompt.question
                ? tr.review.renderedPrompt
                : item.promptData,
            userAnswer: tr.review.userAnswer ?? null,
            isCorrect: tr.review.isCorrect,
            aiScore: null,
            aiFeedback: { offlineSynced: true },
            rating: tr.review.rating,
            durationMs: tr.review.durationMs,
            clientReviewId: tr.review.clientReviewId,
            fsrsBefore: tr.before,
            fsrsAfter: tr.after,
          });
          syncedIds.push(tr.review.clientReviewId);
        } catch {
          skippedIds.push(tr.review.clientReviewId);
        }
      }

      await db
        .update(practiceItems)
        .set({
          ...replayed.finalCard,
          updatedAt: new Date(),
        })
        .where(eq(practiceItems.id, item.id));

      affectedSubjectIds.add(item.subjectId);
    }
  }

  // Recompute dual-layer mastery for all subjects touched by synced reviews
  const now = new Date();
  await Promise.all(
    Array.from(affectedSubjectIds).map((subjectId) =>
      recomputeSubjectMastery(subjectId, user.id, now),
    ),
  );

  return NextResponse.json({
    ok: true,
    syncedIds,
    skippedIds,
    failed,
    syncedCount: syncedIds.length,
    affectedSubjects: affectedSubjectIds.size,
  });
}
