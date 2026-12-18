import { generateJsonObject, languageInstruction, practiceItemOutputSchema } from "@evalia/ai";
import { createInitialFsrsCard } from "@evalia/core";
import { conceptNodes, db, practiceItems, subjects } from "@evalia/db";
import { and, eq } from "drizzle-orm";
import { NextResponse } from "next/server";
import { z } from "zod";
import { AiModelNotConfiguredError, getUserChatModel } from "@/server/ai-router";
import { getCurrentUser } from "@/server/auth";
import { enforceAiRateLimit } from "@/server/rate-limit";

const convertSchema = z.object({
  excerpt: z.string().trim().min(1).max(3000),
  preferredType: z
    .enum(["flashcard", "single_choice", "multiple_choice", "fill_blank", "short_answer"])
    .default("short_answer"),
});

export async function POST(
  request: Request,
  context: { params: Promise<{ nodeId: string }> },
) {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const limited = enforceAiRateLimit(user.id);
  if (limited) return limited;
  const { nodeId } = await context.params;

  const [owned] = await db
    .select({ node: conceptNodes, subject: subjects })
    .from(conceptNodes)
    .innerJoin(subjects, eq(conceptNodes.subjectId, subjects.id))
    .where(and(eq(conceptNodes.id, nodeId), eq(subjects.userId, user.id)));

  if (!owned) return NextResponse.json({ error: "Concept node not found" }, { status: 404 });

  const body = await request.json().catch(() => null);
  const parsed = convertSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid excerpt" }, { status: 400 });
  }

  try {
    const { model } = await getUserChatModel(user.id, "fast");
    const { object } = await generateJsonObject({
      model,
      schema: practiceItemOutputSchema,
      system: `Convert the learner's study confusion or tutor insight into 1 sharp active-recall practice item of type "${parsed.data.preferredType}". If short_answer, include 2-3 rubric criteria. ${languageInstruction(owned.subject.language)}`,
      prompt: `Subject: ${owned.subject.title}\nConcept: ${owned.node.title}\nExcerpt:\n${parsed.data.excerpt}`,
    });

    const initial = createInitialFsrsCard();
    const [created] = await db
      .insert(practiceItems)
      .values({
        subjectId: owned.subject.id,
        conceptNodeId: nodeId,
        userId: user.id,
        itemType: object.itemType,
        promptData: {
          question: object.question,
          options: object.options,
          correctOptionIds: object.correctOptionIds,
          answer: object.answer,
          acceptedAnswers: object.acceptedAnswers,
          explanation: object.explanation,
        },
        rubric: object.rubric ?? null,
        allowVariants: true,
        origin: "tutor_converted",
        ...initial,
      })
      .returning();

    return NextResponse.json({ item: created }, { status: 201 });
  } catch (err) {
    if (err instanceof AiModelNotConfiguredError) {
      return NextResponse.json({ error: err.message }, { status: 412 });
    }
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Failed to convert to practice card" },
      { status: 500 },
    );
  }
}
