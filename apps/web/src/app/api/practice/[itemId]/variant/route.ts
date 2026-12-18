import { buildVariantPrompt, generateJsonObject, practiceItemOutputSchema } from "@evalia/ai";
import { conceptNodes, db, practiceItems, practiceReviews, subjects } from "@evalia/db";
import { and, desc, eq } from "drizzle-orm";
import { NextResponse } from "next/server";
import { AiModelNotConfiguredError, getUserChatModel } from "@/server/ai-router";
import { getCurrentUser } from "@/server/auth";
import { enforceAiRateLimit } from "@/server/rate-limit";

export async function POST(
  _request: Request,
  context: { params: Promise<{ itemId: string }> },
) {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const limited = enforceAiRateLimit(user.id);
  if (limited) return limited;
  const { itemId } = await context.params;

  const [row] = await db
    .select({
      item: practiceItems,
      conceptTitle: conceptNodes.title,
      subjectLanguage: subjects.language,
    })
    .from(practiceItems)
    .innerJoin(conceptNodes, eq(practiceItems.conceptNodeId, conceptNodes.id))
    .innerJoin(subjects, eq(practiceItems.subjectId, subjects.id))
    .where(and(eq(practiceItems.id, itemId), eq(practiceItems.userId, user.id)));

  if (!row) return NextResponse.json({ error: "Practice item not found" }, { status: 404 });

  try {
    const { model } = await getUserChatModel(user.id, "fast");
    const recentReviews = await db
      .select({ renderedPrompt: practiceReviews.renderedPrompt })
      .from(practiceReviews)
      .where(eq(practiceReviews.practiceItemId, itemId))
      .orderBy(desc(practiceReviews.reviewedAt))
      .limit(5);

    const { system, prompt } = buildVariantPrompt({
      conceptTitle: row.conceptTitle,
      itemType: row.item.itemType,
      originalPrompt: row.item.promptData as unknown as Record<string, unknown>,
      recentVariantQuestions: recentReviews
        .map((r) => r.renderedPrompt?.question)
        .filter((q): q is string => Boolean(q)),
      locale: row.subjectLanguage,
    });

    const { object } = await generateJsonObject({
      model,
      schema: practiceItemOutputSchema,
      system,
      prompt,
    });

    return NextResponse.json({
      variant: {
        itemType: row.item.itemType,
        promptData: {
          question: object.question,
          options: object.options,
          correctOptionIds: object.correctOptionIds,
          answer: object.answer,
          acceptedAnswers: object.acceptedAnswers,
          explanation: object.explanation,
        },
        rubric: object.rubric ?? row.item.rubric,
      },
    });
  } catch (err) {
    if (err instanceof AiModelNotConfiguredError) {
      return NextResponse.json({ error: err.message }, { status: 412 });
    }
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Failed to generate variant" },
      { status: 500 },
    );
  }
}
