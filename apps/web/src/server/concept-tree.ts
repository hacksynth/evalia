import {
  buildConceptTreePrompt,
  type ConceptTreeNodeOutput,
  conceptTreeOutputSchema,
  formatSourceChunksForPrompt,
  generateJsonObject,
} from "@evalia/ai";
import { conceptNodes, db, sourceChunks, sources, subjects } from "@evalia/db";
import { and, asc, eq, inArray, sql } from "drizzle-orm";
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

/** Total excerpts sent to the model, spread evenly across every source of the subject. */
const SAMPLE_BUDGET = 28;
const EXCERPT_CHARS = 700;

/**
 * Picks chunks evenly across each source (start, middle and end), instead of the first
 * few chunks overall, so a subject with many long PDFs gets a tree covering all of them.
 */
async function sampleSubjectChunks(subjectId: string) {
  const counts = await db
    .select({
      sourceId: sourceChunks.sourceId,
      total: sql<number>`count(*)::int`,
    })
    .from(sourceChunks)
    .where(eq(sourceChunks.subjectId, subjectId))
    .groupBy(sourceChunks.sourceId);
  if (counts.length === 0) return [];

  const perSource = Math.max(2, Math.floor(SAMPLE_BUDGET / counts.length));
  const rows = [];
  for (const { sourceId, total } of counts) {
    const take = Math.min(perSource, total);
    const step = total / take;
    const indices = Array.from({ length: take }, (_, i) => Math.floor(i * step));
    const picked = await db
      .select({
        content: sourceChunks.content,
        metadata: sourceChunks.metadata,
        sourceTitle: sources.title,
        chunkIndex: sourceChunks.chunkIndex,
      })
      .from(sourceChunks)
      .innerJoin(sources, eq(sourceChunks.sourceId, sources.id))
      .where(
and(eq(sourceChunks.sourceId, sourceId), inArray(sourceChunks.chunkIndex, indices)),
      )
      .orderBy(asc(sourceChunks.chunkIndex));
    rows.push(...picked);
  }
  return rows;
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

  const sampleChunks = await sampleSubjectChunks(subject.id);

  const sourceExcerpts = formatSourceChunksForPrompt(
    sampleChunks.map((c, idx) => ({
      index: idx + 1,
      sourceTitle: c.sourceTitle,
      pageNumber: c.metadata.pageNumber,
      headingPath: c.metadata.headingPath,
      content: c.content.slice(0, EXCERPT_CHARS),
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
  const { object } = await generateJsonObject({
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
