import {
  buildSanitizedTemplateBundle,
  createInitialFsrsCard,
  type EvaliaTemplateBundle,
  type PortableItemType,
} from "@evalia/core";
import { conceptNodes, db, practiceItems, subjects } from "@evalia/db";
import { and, asc, eq } from "drizzle-orm";

/**
 * Builds a privacy-safe, sanitized template snapshot from a user's subject.
 */
export async function buildSubjectSnapshotForShare(params: {
  subjectId: string;
  userId: string;
  templateId: string;
  shareType: "subject" | "deck";
  titleOverride?: string;
  descriptionOverride?: string;
  category?: string;
  tags?: string[];
  authorName: string;
  includeLessons: boolean;
  includePractice: boolean;
}): Promise<{
  subject: typeof subjects.$inferSelect;
  bundle: EvaliaTemplateBundle;
}> {
  const [subject] = await db
    .select()
    .from(subjects)
    .where(and(eq(subjects.id, params.subjectId), eq(subjects.userId, params.userId)));

  if (!subject) {
    throw new Error("Subject not found");
  }

  const nodes = await db
    .select()
    .from(conceptNodes)
    .where(eq(conceptNodes.subjectId, subject.id))
    .orderBy(asc(conceptNodes.depth), asc(conceptNodes.orderIndex));

  if (nodes.length === 0) {
    throw new Error("Subject has no concept nodes to share yet");
  }

  const items = params.includePractice
    ? await db
        .select()
        .from(practiceItems)
        .where(
          and(
            eq(practiceItems.subjectId, subject.id),
            eq(practiceItems.userId, params.userId),
            eq(practiceItems.isSuspended, false),
          ),
        )
    : [];

  const bundle = buildSanitizedTemplateBundle({
    templateId: params.templateId,
    shareType: params.shareType,
    title: params.titleOverride?.trim() || subject.title,
    description: params.descriptionOverride ?? subject.description,
    category: params.category,
    tags: params.tags,
    language: subject.language,
    authorName: params.authorName,
    goalPrompt: subject.goalPrompt,
    includeLessons: params.includeLessons,
    includePractice: params.includePractice,
    conceptNodes: nodes.map((n) => ({
      id: n.id,
      parentId: n.parentId,
      orderIndex: n.orderIndex,
      depth: n.depth,
      title: n.title,
      summary: n.summary,
      learningObjectives: n.learningObjectives ?? [],
      lessonMarkdown: n.lessonMarkdown,
    })),
    practiceItems: items.map((i) => ({
      conceptNodeId: i.conceptNodeId,
      itemType: i.itemType as PortableItemType,
      promptData: i.promptData,
      rubric: i.rubric ?? null,
      allowVariants: i.allowVariants,
    })),
  });

  return { subject, bundle };
}

/**
 * Clones a community template or read-only shared bundle into a user's personal workspace,
 * creating fresh concept nodes and fresh FSRS practice items.
 */
export async function cloneTemplateIntoUserWorkspace(params: {
  userId: string;
  bundle: EvaliaTemplateBundle;
  titleOverride?: string;
}): Promise<{
  subject: typeof subjects.$inferSelect;
  nodesCreated: number;
  itemsCreated: number;
}> {
  const now = new Date();
  const [createdSubject] = await db
    .insert(subjects)
    .values({
      userId: params.userId,
      title: params.titleOverride?.trim() || params.bundle.title,
      description: params.bundle.description || null,
      goalPrompt: params.bundle.goalPrompt || null,
      language: params.bundle.language,
    })
    .returning();

  const subjectId = createdSubject!.id;

  const nodeIdMap = new Map<string, string>();
  const sortedNodes = [...params.bundle.conceptNodes].sort(
    (a, b) => a.depth - b.depth || a.orderIndex - b.orderIndex,
  );

  for (const node of sortedNodes) {
    const mappedParentId = node.parentId ? (nodeIdMap.get(node.parentId) ?? null) : null;
    const hasLesson = Boolean(node.lessonMarkdown?.trim());
    const [inserted] = await db
      .insert(conceptNodes)
      .values({
        subjectId,
        parentId: mappedParentId,
        orderIndex: node.orderIndex,
        depth: node.depth,
        title: node.title,
        summary: node.summary,
        learningObjectives: node.learningObjectives ?? [],
        lessonMarkdown: node.lessonMarkdown,
        lessonStatus: hasLesson ? "ready" : "empty",
        sourceCitations: [],
        masteryScore: 0,
        masteryStatus: "unstarted",
      })
      .returning();
    nodeIdMap.set(node.id, inserted!.id);
  }

  const fallbackNodeId = Array.from(nodeIdMap.values())[0];
  let itemsCreated = 0;

  if (fallbackNodeId && params.bundle.practiceItems.length > 0) {
    const initialFsrs = createInitialFsrsCard(now);
    const values = params.bundle.practiceItems.map((item) => ({
      subjectId,
      conceptNodeId: nodeIdMap.get(item.conceptNodeId) ?? fallbackNodeId,
      userId: params.userId,
      itemType: item.itemType,
      promptData: item.promptData,
      rubric: item.rubric,
      sourceCitations: [],
      allowVariants: item.allowVariants,
      origin: "imported" as const,
      ...initialFsrs,
      dueAt: now,
    }));

    await db.insert(practiceItems).values(values);
    itemsCreated = values.length;
  }

  return {
    subject: createdSubject!,
    nodesCreated: nodeIdMap.size,
    itemsCreated,
  };
}
