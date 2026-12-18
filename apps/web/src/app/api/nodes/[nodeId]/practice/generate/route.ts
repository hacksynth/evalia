import {
  buildPracticeGenerationPrompt,
  formatSourceChunksForPrompt,
  generateJsonObject,
  practiceBatchOutputSchema,
} from "@evalia/ai";
import { createInitialFsrsCard } from "@evalia/core";
import { conceptNodes, db, practiceItems, subjects } from "@evalia/db";
import { and, eq } from "drizzle-orm";
import { NextResponse } from "next/server";
import { z } from "zod";
import { AiModelNotConfiguredError, getUserChatModel } from "@/server/ai-router";
import { getCurrentUser } from "@/server/auth";
import { chunksToCitations, retrieveSubjectChunks } from "@/server/rag";
import { enforceAiRateLimit } from "@/server/rate-limit";

const generatePracticeSchema = z.object({
  count: z.number().int().min(1).max(10).default(4),
  itemTypes: z
    .array(
      z.enum(["flashcard", "single_choice", "multiple_choice", "fill_blank", "short_answer"]),
    )
    .min(1)
    .default(["flashcard", "single_choice", "fill_blank", "short_answer"]),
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

  const rawBody = await request.json().catch(() => ({}));
  const parsed = generatePracticeSchema.safeParse(rawBody);
  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid generation parameters" }, { status: 400 });
  }

  try {
    const { model } = await getUserChatModel(user.id, "reasoning");

    const chunks = await retrieveSubjectChunks({
      userId: user.id,
      subjectId: owned.subject.id,
      query: `${owned.node.title} ${owned.node.summary ?? ""}`,
      limit: 4,
    });

    const sourceContext = formatSourceChunksForPrompt(
      chunks.map((c, idx) => ({
        index: idx + 1,
        sourceTitle: c.sourceTitle,
        pageNumber: c.metadata.pageNumber,
        headingPath: c.metadata.headingPath,
        content: c.content,
      })),
    );

    const { system, prompt } = buildPracticeGenerationPrompt({
      subjectTitle: owned.subject.title,
      nodeTitle: owned.node.title,
      lessonMarkdown: owned.node.lessonMarkdown,
      sourceContext,
      count: parsed.data.count,
      itemTypes: parsed.data.itemTypes,
      locale: owned.subject.language,
    });

    const { object } = await generateJsonObject({
      model,
      schema: practiceBatchOutputSchema,
      system,
      prompt,
    });

    const citations = chunksToCitations(chunks);
    const now = new Date();

    const inserted = await db
      .insert(practiceItems)
      .values(
        object.items.map((item) => ({
          subjectId: owned.subject.id,
          conceptNodeId: nodeId,
          userId: user.id,
          itemType: item.itemType,
          promptData: {
            question: item.question,
            options: item.options,
            correctOptionIds: item.correctOptionIds,
            answer: item.answer,
            acceptedAnswers: item.acceptedAnswers,
            explanation: item.explanation,
          },
          rubric: item.rubric ?? null,
          sourceCitations: citations,
          allowVariants: true,
          origin: "ai_generated" as const,
          ...createInitialFsrsCard(now),
        })),
      )
      .returning();

    return NextResponse.json({ items: inserted }, { status: 201 });
  } catch (err) {
    if (err instanceof AiModelNotConfiguredError) {
      return NextResponse.json({ error: err.message }, { status: 412 });
    }
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Failed to generate practice items" },
      { status: 500 },
    );
  }
}
