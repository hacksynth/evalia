import { conceptNodes, db, subjects } from "@evalia/db";
import { and, count, eq, isNull } from "drizzle-orm";
import { NextResponse } from "next/server";
import { z } from "zod";
import { getCurrentUser } from "@/server/auth";

const createNodeSchema = z.object({
  title: z.string().trim().min(1).max(160),
  summary: z.string().trim().max(1000).optional(),
  parentId: z.string().uuid().nullable().optional(),
  learningObjectives: z.array(z.string().trim().min(1)).optional(),
});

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

  const body = await request.json().catch(() => null);
  const parsed = createNodeSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid node payload" }, { status: 400 });
  }

  let depth = 0;
  const parentId = parsed.data.parentId ?? null;
  if (parentId) {
    const [parent] = await db
      .select()
      .from(conceptNodes)
      .where(and(eq(conceptNodes.id, parentId), eq(conceptNodes.subjectId, subjectId)));
    if (!parent) {
      return NextResponse.json({ error: "Parent node not found" }, { status: 404 });
    }
    depth = parent.depth + 1;
  }

  const [siblingCount] = await db
    .select({ value: count() })
    .from(conceptNodes)
    .where(
      and(
        eq(conceptNodes.subjectId, subjectId),
        parentId ? eq(conceptNodes.parentId, parentId) : isNull(conceptNodes.parentId),
      ),
    );

  const [created] = await db
    .insert(conceptNodes)
    .values({
      subjectId,
      parentId,
      depth,
      orderIndex: Number(siblingCount?.value ?? 0),
      title: parsed.data.title,
      summary: parsed.data.summary ?? null,
      learningObjectives: parsed.data.learningObjectives ?? [],
    })
    .returning();

  return NextResponse.json({ node: created }, { status: 201 });
}
