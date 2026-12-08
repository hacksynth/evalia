import {
  buildConceptTreePrompt,
  type ConceptTreeNodeOutput,
  conceptTreeOutputSchema,
  formatSourceChunksForPrompt,
  generateObject,
} from "@evalia/ai";
import { conceptNodes, db, sourceChunks, sources, subjects } from "@evalia/db";
import { and, asc, eq } from "drizzle-orm";
import { NextResponse } from "next/server";
import { AiModelNotConfiguredError, getUserChatModel } from "@/server/ai-router";
import { getCurrentUser } from "@/server/auth";
import { enforceAiRateLimit } from "@/server/rate-limit";

async function insertTreeNodes(
  subjectId: string,
  nodes: ConceptTreeNodeOutput[],
  parentId: string | null,
  depth: number,
): Promise<number> {
  let inserted = 0;
  for (let i = 0; i < nodes.length; i++) {
    const node = nodes[i]!;
    const [created] = await db
      .insert(conceptNodes)
      .values({
        subjectId,
        parentId,
        orderIndex: i,
        depth,
        title: node.title,
        summary: node.summary,
        learningObjectives: node.learningObjectives ?? [],
        lessonStatus: "empty",
        masteryScore: 0,
        masteryStatus: "unstarted",
      })
      .returning();

    inserted++;
    if (node.children && node.children.length > 0 && depth < 3) {
      inserted += await insertTreeNodes(subjectId, node.children, created!.id, depth + 1);
    }
  }
  return inserted;
}

export async function POST(
  request: Request,
  context: { params: Promise<{ id: string }> },
) {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const limited = enforceAiRateLimit(user.id);
  if (limited) return limited;
  const { id: subjectId } = await context.params;

  const [subject] = await db
    .select()
    .from(subjects)
    .where(and(eq(subjects.id, subjectId), eq(subjects.userId, user.id)));

  if (!subject) {
    return NextResponse.json({ error: "Subject not found" }, { status: 404 });
  }

  const body = (await request.json().catch(() => ({}))) as {
    replaceExisting?: boolean;
    goalOverride?: string;
  };

  try {
    const { model } = await getUserChatModel(user.id, "reasoning");

    const sampleChunks = await db
      .select({
        content: sourceChunks.content,
        metadata: sourceChunks.metadata,
        sourceTitle: sources.title,
      })
      .from(sourceChunks)
      .innerJoin(sources, eq(sourceChunks.sourceId, sources.id))
      .where(eq(sourceChunks.subjectId, subjectId))
      .orderBy(asc(sourceChunks.chunkIndex))
      .limit(14);

    const sourceExcerpts = formatSourceChunksForPrompt(
      sampleChunks.map((c, idx) => ({
        index: idx + 1,
        sourceTitle: c.sourceTitle,
        pageNumber: c.metadata.pageNumber,
        headingPath: c.metadata.headingPath,
        content: c.content.slice(0, 900),
      })),
    );

    const { system, prompt } = buildConceptTreePrompt({
      subjectTitle: subject.title,
      description: subject.description,
      goalPrompt: body.goalOverride || subject.goalPrompt,
      sourceExcerpts: sourceExcerpts || undefined,
      locale: subject.language,
    });

    const { object } = await generateObject({
      model,
      schema: conceptTreeOutputSchema,
      system,
      prompt,
    });

    if (body.replaceExisting) {
      await db.delete(conceptNodes).where(eq(conceptNodes.subjectId, subjectId));
    }

    const insertedCount = await insertTreeNodes(subjectId, object.nodes, null, 0);

    const allNodes = await db
      .select()
      .from(conceptNodes)
      .where(eq(conceptNodes.subjectId, subjectId))
      .orderBy(asc(conceptNodes.depth), asc(conceptNodes.orderIndex));

    return NextResponse.json({ insertedCount, nodes: allNodes }, { status: 201 });
  } catch (err) {
    if (err instanceof AiModelNotConfiguredError) {
      return NextResponse.json({ error: err.message }, { status: 412 });
    }
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Failed to generate concept tree" },
      { status: 500 },
    );
  }
}
