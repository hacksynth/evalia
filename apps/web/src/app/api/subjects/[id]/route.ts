import { conceptNodes, db, practiceItems, sources, subjects } from "@evalia/db";
import { and, asc, desc, eq } from "drizzle-orm";
import { NextResponse } from "next/server";
import { z } from "zod";
import { getCurrentUser } from "@/server/auth";

const updateSubjectSchema = z.object({
  title: z.string().trim().min(1).max(140).optional(),
  description: z.string().trim().max(1000).nullable().optional(),
  goalPrompt: z.string().trim().max(2000).nullable().optional(),
  language: z.enum(["en", "zh-CN"]).optional(),
});

export async function GET(
  _request: Request,
  context: { params: Promise<{ id: string }> },
) {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const { id } = await context.params;

  const [subject] = await db
    .select()
    .from(subjects)
    .where(and(eq(subjects.id, id), eq(subjects.userId, user.id)));

  if (!subject) {
    return NextResponse.json({ error: "Subject not found" }, { status: 404 });
  }

  const [nodes, sourceRows, itemRows] = await Promise.all([
    db
      .select()
      .from(conceptNodes)
      .where(eq(conceptNodes.subjectId, id))
      .orderBy(asc(conceptNodes.depth), asc(conceptNodes.orderIndex)),
    db
      .select()
      .from(sources)
      .where(eq(sources.subjectId, id))
      .orderBy(desc(sources.createdAt)),
    db
      .select({
        id: practiceItems.id,
        conceptNodeId: practiceItems.conceptNodeId,
        dueAt: practiceItems.dueAt,
        isSuspended: practiceItems.isSuspended,
      })
      .from(practiceItems)
      .where(and(eq(practiceItems.subjectId, id), eq(practiceItems.userId, user.id))),
  ]);

  return NextResponse.json({
    subject,
    nodes,
    sources: sourceRows,
    practiceStats: {
      total: itemRows.length,
      due: itemRows.filter((i) => !i.isSuspended && i.dueAt <= new Date()).length,
    },
  });
}

export async function PATCH(
  request: Request,
  context: { params: Promise<{ id: string }> },
) {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const { id } = await context.params;

  const body = await request.json().catch(() => null);
  const parsed = updateSubjectSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid update data" }, { status: 400 });
  }

  const [updated] = await db
    .update(subjects)
    .set({ ...parsed.data, updatedAt: new Date() })
    .where(and(eq(subjects.id, id), eq(subjects.userId, user.id)))
    .returning();

  if (!updated) {
    return NextResponse.json({ error: "Subject not found" }, { status: 404 });
  }
  return NextResponse.json({ subject: updated });
}

export async function DELETE(
  _request: Request,
  context: { params: Promise<{ id: string }> },
) {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const { id } = await context.params;

  const deleted = await db
    .delete(subjects)
    .where(and(eq(subjects.id, id), eq(subjects.userId, user.id)))
    .returning({ id: subjects.id });

  if (deleted.length === 0) {
    return NextResponse.json({ error: "Subject not found" }, { status: 404 });
  }
  return NextResponse.json({ ok: true });
}
