import { conceptNodes, db, practiceItems, subjects } from "@evalia/db";
import { and, desc, eq } from "drizzle-orm";
import { NextResponse } from "next/server";
import { z } from "zod";
import { getCurrentUser } from "@/server/auth";
import { recomputeSubjectMastery } from "@/server/mastery-service";

const updateNodeSchema = z.object({
  title: z.string().trim().min(1).max(160).optional(),
  summary: z.string().trim().max(1000).nullable().optional(),
  lessonMarkdown: z.string().nullable().optional(),
  learningObjectives: z.array(z.string()).optional(),
});

async function getOwnedNode(nodeId: string, userId: string) {
  const [row] = await db
    .select({
      node: conceptNodes,
      subject: subjects,
    })
    .from(conceptNodes)
    .innerJoin(subjects, eq(conceptNodes.subjectId, subjects.id))
    .where(and(eq(conceptNodes.id, nodeId), eq(subjects.userId, userId)));
  return row ?? null;
}

export async function GET(
  _request: Request,
  context: { params: Promise<{ nodeId: string }> },
) {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const { nodeId } = await context.params;

  const owned = await getOwnedNode(nodeId, user.id);
  if (!owned) return NextResponse.json({ error: "Concept node not found" }, { status: 404 });

  const items = await db
    .select()
    .from(practiceItems)
    .where(
      and(eq(practiceItems.conceptNodeId, nodeId), eq(practiceItems.userId, user.id)),
    )
    .orderBy(desc(practiceItems.createdAt));

  return NextResponse.json({ node: owned.node, practiceItems: items });
}

export async function PATCH(
  request: Request,
  context: { params: Promise<{ nodeId: string }> },
) {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const { nodeId } = await context.params;

  const owned = await getOwnedNode(nodeId, user.id);
  if (!owned) return NextResponse.json({ error: "Concept node not found" }, { status: 404 });

  const body = await request.json().catch(() => null);
  const parsed = updateNodeSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid update payload" }, { status: 400 });
  }

  const nextLessonStatus =
    parsed.data.lessonMarkdown !== undefined
      ? parsed.data.lessonMarkdown?.trim()
        ? "ready"
        : "empty"
      : owned.node.lessonStatus;

  const [updated] = await db
    .update(conceptNodes)
    .set({
      ...parsed.data,
      lessonStatus: nextLessonStatus,
      updatedAt: new Date(),
    })
    .where(eq(conceptNodes.id, nodeId))
    .returning();

  await recomputeSubjectMastery(owned.subject.id, user.id);
  return NextResponse.json({ node: updated });
}

export async function DELETE(
  _request: Request,
  context: { params: Promise<{ nodeId: string }> },
) {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const { nodeId } = await context.params;

  const owned = await getOwnedNode(nodeId, user.id);
  if (!owned) return NextResponse.json({ error: "Concept node not found" }, { status: 404 });

  await db.delete(conceptNodes).where(eq(conceptNodes.id, nodeId));
  await recomputeSubjectMastery(owned.subject.id, user.id);
  return NextResponse.json({ ok: true });
}
