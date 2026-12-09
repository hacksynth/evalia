import {
  buildConceptTreePrompt,
  type ConceptTreeNodeOutput,
  conceptTreeOutputSchema,
  formatSourceChunksForPrompt,
  generateObject,
} from "@evalia/ai";
import { conceptNodes, db, sourceChunks, sources, subjects } from "@evalia/db";
import { and, asc, eq } from "drizzle-orm";
import { getUserChatModel } from "@/server/ai-router";

type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0];

async function insertTreeNodes(
  tx: Tx,
  subjectId: string,
  nodes: ConceptTreeNodeOutput[],
  parentId: string | null,
  depth: number,
): Promise<number> {
  let inserted = 0;
  for (let i = 0; i < nodes.length; i++) {
    const node = nodes[i]!;
    const [created] = await tx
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
      inserted += await insertTreeNodes(tx, subjectId, node.children, created!.id, depth + 1);
    }
  }
  return inserted;
}

export class SubjectGoneError extends Error {
  constructor() {
    super("Subject was deleted before its concept tree was generated");
    this.name = "SubjectGoneError";
  }
}

export interface GenerateConceptTreeParams {
  subjectId: string;
  userId: string;
  replaceExisting?: boolean;
  goalOverride?: string;
  onProgress?: (progress: number, message: string) => Promise<void> | void;
}

/**
 * Asks the reasoning model for a concept tree and stores it. The nodes are written in one
 * transaction, so a crashed or retried attempt never leaves half a tree behind.
 */
export async function generateConceptTree(params: GenerateConceptTreeParams) {
  const [subject] = await db
    .select()
    .from(subjects)
    .where(and(eq(subjects.id, params.subjectId), eq(subjects.userId, params.userId)));
  if (!subject) throw new SubjectGoneError();

  const { model } = await getUserChatModel(params.userId, "reasoning");
  await params.onProgress?.(10, "reading sources");

  const sampleChunks = await db
    .select({
      content: sourceChunks.content,
      metadata: sourceChunks.metadata,
      sourceTitle: sources.title,
    })
    .from(sourceChunks)
    .innerJoin(sources, eq(sourceChunks.sourceId, sources.id))
    .where(eq(sourceChunks.subjectId, subject.id))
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
    goalPrompt: params.goalOverride || subject.goalPrompt,
    sourceExcerpts: sourceExcerpts || undefined,
    locale: subject.language,
  });

  await params.onProgress?.(25, "generating");
  const { object } = await generateObject({
    model,
    schema: conceptTreeOutputSchema,
    system,
    prompt,
  });

  await params.onProgress?.(85, "saving");
  const insertedCount = await db.transaction(async (tx) => {
    if (params.replaceExisting) {
      await tx.delete(conceptNodes).where(eq(conceptNodes.subjectId, subject.id));
    }
    return insertTreeNodes(tx, subject.id, object.nodes, null, 0);
  });

  const nodes = await db
    .select()
    .from(conceptNodes)
    .where(eq(conceptNodes.subjectId, subject.id))
    .orderBy(asc(conceptNodes.depth), asc(conceptNodes.orderIndex));

  return { insertedCount, nodes };
}
