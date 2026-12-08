import { buildLessonPrompt, formatSourceChunksForPrompt, generateText } from "@evalia/ai";
import { conceptNodes, db, subjects } from "@evalia/db";
import { and, eq } from "drizzle-orm";
import { NextResponse } from "next/server";
import { AiModelNotConfiguredError, getUserChatModel } from "@/server/ai-router";
import { getCurrentUser } from "@/server/auth";
import { recomputeSubjectMastery } from "@/server/mastery-service";
import { chunksToCitations, retrieveSubjectChunks } from "@/server/rag";
import { enforceAiRateLimit } from "@/server/rate-limit";

export async function POST(
  _request: Request,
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

  if (!owned) {
    return NextResponse.json({ error: "Concept node not found" }, { status: 404 });
  }

  try {
    const { model } = await getUserChatModel(user.id, "reasoning");
    const chunks = await retrieveSubjectChunks({
      userId: user.id,
      subjectId: owned.subject.id,
      query: `${owned.node.title} ${owned.node.summary ?? ""} ${owned.node.learningObjectives.join(" ")}`,
      limit: 6,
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

    const { system, prompt } = buildLessonPrompt({
      subjectTitle: owned.subject.title,
      nodeTitle: owned.node.title,
      nodeSummary: owned.node.summary,
      objectives: owned.node.learningObjectives,
      sourceContext,
      locale: owned.subject.language,
    });

    const { text } = await generateText({
      model,
      system,
      prompt,
    });

    const citations = chunksToCitations(chunks);

    const [updated] = await db
      .update(conceptNodes)
      .set({
        lessonMarkdown: text.trim(),
        lessonStatus: "ready",
        sourceCitations: citations,
        updatedAt: new Date(),
      })
      .where(eq(conceptNodes.id, nodeId))
      .returning();

    await recomputeSubjectMastery(owned.subject.id, user.id);
    return NextResponse.json({ node: updated });
  } catch (err) {
    if (err instanceof AiModelNotConfiguredError) {
      return NextResponse.json({ error: err.message }, { status: 412 });
    }
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Failed to generate lesson" },
      { status: 500 },
    );
  }
}
