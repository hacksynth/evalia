import { type EvaliaRating, schedulePracticeReview } from "@evalia/core";
import { db, practiceItems, type PracticePromptData, practiceReviews } from "@evalia/db";
import { and, eq } from "drizzle-orm";
import { NextResponse } from "next/server";
import { z } from "zod";
import { getCurrentUser } from "@/server/auth";
import { recomputeSubjectMastery } from "@/server/mastery-service";

const reviewSchema = z.object({
  rating: z.union([z.literal(1), z.literal(2), z.literal(3), z.literal(4)]),
  reviewMode: z.enum(["exact", "variant"]).default("exact"),
  renderedPrompt: z.custom<PracticePromptData>().optional(),
  userAnswer: z.unknown().optional(),
  isCorrect: z.boolean().nullable().optional(),
  aiScore: z.number().min(0).max(1).nullable().optional(),
  aiFeedback: z.unknown().optional(),
  durationMs: z.number().int().min(0).optional(),
});

export async function POST(
  request: Request,
  context: { params: Promise<{ itemId: string }> },
) {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const { itemId } = await context.params;

  const [item] = await db
    .select()
    .from(practiceItems)
    .where(and(eq(practiceItems.id, itemId), eq(practiceItems.userId, user.id)));

  if (!item) return NextResponse.json({ error: "Practice item not found" }, { status: 404 });

  const body = await request.json().catch(() => null);
  const parsed = reviewSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid review payload" }, { status: 400 });
  }

  const now = new Date();
  const fsrsBefore = {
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

  const fsrsAfter = schedulePracticeReview(fsrsBefore, parsed.data.rating as EvaliaRating, now);

  await db.insert(practiceReviews).values({
    practiceItemId: item.id,
    userId: user.id,
    reviewedAt: now,
    reviewMode: parsed.data.reviewMode,
    renderedPrompt: parsed.data.renderedPrompt ?? item.promptData,
    userAnswer: parsed.data.userAnswer ?? null,
    isCorrect: parsed.data.isCorrect ?? null,
    aiScore: parsed.data.aiScore ?? null,
    aiFeedback: parsed.data.aiFeedback ?? null,
    rating: parsed.data.rating,
    durationMs: parsed.data.durationMs ?? null,
    fsrsBefore,
    fsrsAfter,
  });

  const [updatedItem] = await db
    .update(practiceItems)
    .set({
      ...fsrsAfter,
      updatedAt: now,
    })
    .where(eq(practiceItems.id, item.id))
    .returning();

  const masteryMap = await recomputeSubjectMastery(item.subjectId, user.id, now);
  const nodeMastery = masteryMap.get(item.conceptNodeId) ?? null;

  return NextResponse.json({
    item: updatedItem,
    nodeMastery,
  });
}
