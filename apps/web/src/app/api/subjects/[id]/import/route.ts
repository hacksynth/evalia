import {
  createInitialFsrsCard,
  importAnkiApkg,
  parseMarkdownQuestionBank,
  parseQuestionBankJson,
  type PortablePracticeItem,
} from "@evalia/core";
import { conceptNodes, db, practiceItems, subjects } from "@evalia/db";
import { and, eq } from "drizzle-orm";
import { NextResponse } from "next/server";
import { getCurrentUser } from "@/server/auth";
import { recomputeSubjectMastery } from "@/server/mastery-service";

export async function POST(
  request: Request,
  context: { params: Promise<{ id: string }> },
) {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const { id: subjectId } = await context.params;

  const [subject] = await db
    .select()
    .from(subjects)
    .where(and(eq(subjects.id, subjectId), eq(subjects.userId, user.id)));

  if (!subject) {
    return NextResponse.json({ error: "Subject not found" }, { status: 404 });
  }

  try {
    const contentType = request.headers.get("content-type") ?? "";
    let targetNodeId: string | null = null;
    let importedItems: PortablePracticeItem[] = [];
    let detectedFormat = "unknown";

    if (contentType.includes("multipart/form-data")) {
      const formData = await request.formData();
      const file = formData.get("file");
      const rawNodeId = formData.get("conceptNodeId");
      if (typeof rawNodeId === "string" && rawNodeId.trim()) {
        targetNodeId = rawNodeId.trim();
      }
      if (!(file instanceof File)) {
        return NextResponse.json({ error: "Missing import file" }, { status: 400 });
      }

      const filename = file.name.toLowerCase();
      const buffer = Buffer.from(await file.arrayBuffer());

      if (filename.endsWith(".apkg") || filename.endsWith(".zip")) {
        detectedFormat = "apkg";
        const parsed = importAnkiApkg(buffer);
        importedItems = parsed.items;
      } else if (filename.endsWith(".json")) {
        detectedFormat = "json";
        const parsed = parseQuestionBankJson(buffer.toString("utf8"));
        importedItems = parsed.items;
      } else {
        detectedFormat = "markdown";
        importedItems = parseMarkdownQuestionBank(buffer.toString("utf8"));
      }
    } else {
      const body = (await request.json().catch(() => null)) as {
        format?: "json" | "markdown";
        content?: string;
        conceptNodeId?: string;
      } | null;

      if (!body?.content?.trim()) {
        return NextResponse.json({ error: "Missing import content" }, { status: 400 });
      }
      targetNodeId = body.conceptNodeId?.trim() || null;
      if (body.format === "json" || body.content.trim().startsWith("{") || body.content.trim().startsWith("[")) {
        detectedFormat = "json";
        importedItems = parseQuestionBankJson(body.content).items;
      } else {
        detectedFormat = "markdown";
        importedItems = parseMarkdownQuestionBank(body.content);
      }
    }

    if (importedItems.length === 0) {
      return NextResponse.json(
        { error: "No valid practice items could be extracted from the imported file." },
        { status: 400 },
      );
    }

    // Load existing concept nodes so we can match by ID or title
    const existingNodes = await db
      .select()
      .from(conceptNodes)
      .where(eq(conceptNodes.subjectId, subjectId));

    const validTargetNode = targetNodeId
      ? existingNodes.find((n) => n.id === targetNodeId)
      : undefined;

    const nodeByTitle = new Map<string, string>();
    for (const node of existingNodes) {
      nodeByTitle.set(node.title.trim().toLowerCase(), node.id);
    }

    let createdNodeCount = 0;
    let nextOrder = existingNodes.filter((n) => n.parentId === null).length;

    const resolveConceptNodeId = async (conceptTitle?: string): Promise<string> => {
      if (validTargetNode) return validTargetNode.id;

      const title = conceptTitle?.trim() || "Imported Cards";
      const key = title.toLowerCase();
      const existingId = nodeByTitle.get(key);
      if (existingId) return existingId;

      const [created] = await db
        .insert(conceptNodes)
        .values({
          subjectId,
          parentId: null,
          orderIndex: nextOrder++,
          depth: 0,
          title,
          summary: `Imported from ${detectedFormat.toUpperCase()} question bank`,
          learningObjectives: [],
          lessonStatus: "empty",
          sourceCitations: [],
        })
        .returning();

      nodeByTitle.set(key, created!.id);
      createdNodeCount++;
      return created!.id;
    };

    const now = new Date();
    const initialFsrs = createInitialFsrsCard(now);
    const valuesToInsert: Array<typeof practiceItems.$inferInsert> = [];

    for (const item of importedItems.slice(0, 2000)) {
      const nodeId = await resolveConceptNodeId(item.conceptTitle);
      valuesToInsert.push({
        subjectId,
        conceptNodeId: nodeId,
        userId: user.id,
        itemType: item.itemType,
        promptData: item.promptData,
        rubric: item.rubric ?? null,
        sourceCitations: [],
        allowVariants: item.allowVariants !== false,
        origin: "imported",
        fsrsState: initialFsrs.fsrsState,
        dueAt: initialFsrs.dueAt,
        stability: initialFsrs.stability,
        difficulty: initialFsrs.difficulty,
        elapsedDays: initialFsrs.elapsedDays,
        scheduledDays: initialFsrs.scheduledDays,
        reps: initialFsrs.reps,
        lapses: initialFsrs.lapses,
        lastReviewAt: initialFsrs.lastReviewAt,
      });
    }

    if (valuesToInsert.length > 0) {
      await db.insert(practiceItems).values(valuesToInsert);
    }

    await recomputeSubjectMastery(subjectId, user.id);

    const updatedNodes = await db
      .select()
      .from(conceptNodes)
      .where(eq(conceptNodes.subjectId, subjectId));

    return NextResponse.json(
      {
        ok: true,
        format: detectedFormat,
        importedItems: valuesToInsert.length,
        createdNodes: createdNodeCount,
        nodes: updatedNodes,
      },
      { status: 201 },
    );
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    return NextResponse.json({ error: message }, { status: 400 });
  }
}
