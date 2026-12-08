import { db, sharedPackages } from "@evalia/db";
import { and, eq } from "drizzle-orm";
import { NextResponse } from "next/server";
import { z } from "zod";
import { getCurrentUser } from "@/server/auth";
import { buildSubjectSnapshotForShare } from "@/server/template-service";

const patchShareSchema = z.object({
  isPublic: z.boolean().optional(),
  isActive: z.boolean().optional(),
  refreshSnapshot: z.boolean().optional(),
});

export async function PATCH(
  request: Request,
  context: { params: Promise<{ id: string }> },
) {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const { id } = await context.params;

  const [existing] = await db
    .select()
    .from(sharedPackages)
    .where(and(eq(sharedPackages.id, id), eq(sharedPackages.ownerUserId, user.id)));

  if (!existing) {
    return NextResponse.json({ error: "Shared package not found" }, { status: 404 });
  }

  const body = await request.json().catch(() => null);
  const parsed = patchShareSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid update payload" }, { status: 400 });
  }

  const updates: Record<string, unknown> = { updatedAt: new Date() };
  if (parsed.data.isPublic !== undefined) updates.isPublic = parsed.data.isPublic;
  if (parsed.data.isActive !== undefined) updates.isActive = parsed.data.isActive;

  if (parsed.data.refreshSnapshot && existing.subjectId) {
    const { bundle } = await buildSubjectSnapshotForShare({
      subjectId: existing.subjectId,
      userId: user.id,
      templateId: existing.slug,
      shareType: existing.shareType,
      titleOverride: existing.title,
      descriptionOverride: existing.description,
      category: existing.category,
      tags: existing.tags,
      authorName: existing.authorName,
      includeLessons: existing.includeLessons,
      includePractice: existing.includePractice,
    });
    updates.snapshot = bundle as unknown as Record<string, unknown>;
  }

  const [updated] = await db
    .update(sharedPackages)
    .set(updates)
    .where(eq(sharedPackages.id, existing.id))
    .returning();

  return NextResponse.json({ share: updated });
}

export async function DELETE(
  _request: Request,
  context: { params: Promise<{ id: string }> },
) {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const { id } = await context.params;

  await db
    .delete(sharedPackages)
    .where(and(eq(sharedPackages.id, id), eq(sharedPackages.ownerUserId, user.id)));

  return NextResponse.json({ ok: true });
}
