import { buildRubricGradingPrompt, generateJsonObject, rubricGradingOutputSchema } from "@evalia/ai";
import { conceptNodes, db, practiceItems, subjects } from "@evalia/db";
import { and, eq } from "drizzle-orm";
import { NextResponse } from "next/server";
import { z } from "zod";
import { AiModelNotConfiguredError, getUserChatModel } from "@/server/ai-router";
import { getCurrentUser } from "@/server/auth";
import { enforceAiRateLimit } from "@/server/rate-limit";

const gradeShortAnswerSchema = z.object({
  userAnswer: z.string().max(8000),
  overrideQuestion: z.string().optional(),
  overrideReferenceAnswer: z.string().optional(),
  overrideRubric: z
    .array(
      z.object({
        id: z.string(),
        criterion: z.string(),
        weight: z.number().positive(),
        expectedKeyPoints: z.array(z.string()),
      }),
    )
    .optional(),
});

export async function POST(
  request: Request,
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

  const body = await request.json().catch(() => null);
  const parsed = gradeShortAnswerSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid answer payload" }, { status: 400 });
  }

  const rubric =
    parsed.data.overrideRubric && parsed.data.overrideRubric.length > 0
      ? parsed.data.overrideRubric
      : row.item.rubric && row.item.rubric.length > 0
        ? row.item.rubric
        : [
            {
              id: "core",
              criterion: "Conceptual accuracy and completeness",
              weight: 10,
              expectedKeyPoints: [row.item.promptData.answer ?? row.item.promptData.explanation],
            },
          ];

  try {
    const { model } = await getUserChatModel(user.id, "fast");
    const { system, prompt } = buildRubricGradingPrompt({
      conceptTitle: row.conceptTitle,
      question: parsed.data.overrideQuestion ?? row.item.promptData.question,
      referenceAnswer: parsed.data.overrideReferenceAnswer ?? row.item.promptData.answer,
      rubric,
      userAnswer: parsed.data.userAnswer,
      locale: row.subjectLanguage,
    });

    const { object } = await generateJsonObject({
      model,
      schema: rubricGradingOutputSchema,
      system,
      prompt,
    });

    return NextResponse.json({ grading: object });
  } catch (err) {
    if (err instanceof AiModelNotConfiguredError) {
      return NextResponse.json({ error: err.message }, { status: 412 });
    }
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "AI grading failed" },
      { status: 500 },
    );
  }
}
