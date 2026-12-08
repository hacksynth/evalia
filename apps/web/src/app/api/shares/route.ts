import { randomBytes } from "node:crypto";
import { generateShareSlug } from "@evalia/core";
import { db, sharedPackages } from "@evalia/db";
import { desc, eq } from "drizzle-orm";
import { NextResponse } from "next/server";
import { z } from "zod";
import { getCurrentUser } from "@/server/auth";
import { buildSubjectSnapshotForShare } from "@/server/template-service";

const createShareSchema = z.object({
  subjectId: z.string().uuid(),
  shareType: z.enum(["subject", "deck"]).default("subject"),
  title: z.string().trim().min(1).max(160).optional(),
  description: z.string().trim().max(600).optional(),
  category: z.string().trim().max(60).optional(),
  tags: z.array(z.string().trim().max(32)).max(10).optional(),
  includeLessons: z.boolean().optional(),
  includePractice: z.boolean().default(true),
  isPublic: z.boolean().default(true),
});

export async function GET() {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const rows = await db
    .select()
    .from(sharedPackages)
    .where(eq(sharedPackages.ownerUserId, user.id))
    .orderBy(desc(sharedPackages.updatedAt));

  return NextResponse.json({
    shares: rows.map((r) => ({
      id: r.id,
      slug: r.slug,
      subjectId: r.subjectId,
      shareType: r.shareType,
      title: r.title,
      description: r.description,
      category: r.category,
      tags: r.tags,
      language: r.language,
      authorName: r.authorName,
      includeLessons: r.includeLessons,
      includePractice: r.includePractice,
      isPublic: r.isPublic,
      isActive: r.isActive,
      viewCount: r.viewCount,
      cloneCount: r.cloneCount,
      createdAt: r.createdAt.toISOString(),
      updatedAt: r.updatedAt.toISOString(),
    })),
  });
}

export async function POST(request: Request) {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const body = await request.json().catch(() => null);
  const parsed = createShareSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Invalid share request", details: parsed.error.flatten() },
      { status: 400 },
    );
  }

  try {
    const includeLessons = parsed.data.includeLessons ?? parsed.data.shareType === "subject";
    const suffix = randomBytes(4).toString("hex");
    const tempSlug = generateShareSlug(parsed.data.title || "evalia", suffix);

    const { subject, bundle } = await buildSubjectSnapshotForShare({
      subjectId: parsed.data.subjectId,
      userId: user.id,
      templateId: tempSlug,
      shareType: parsed.data.shareType,
      titleOverride: parsed.data.title,
      descriptionOverride: parsed.data.description,
      category: parsed.data.category,
      tags: parsed.data.tags,
      authorName: user.name,
      includeLessons,
      includePractice: parsed.data.includePractice,
    });

    const slug = generateShareSlug(bundle.title, suffix);
    bundle.templateId = slug;

    const [created] = await db
      .insert(sharedPackages)
      .values({
        slug,
        subjectId: subject.id,
        ownerUserId: user.id,
        shareType: parsed.data.shareType,
        title: bundle.title,
        description: bundle.description,
        category: bundle.category,
        tags: bundle.tags,
        language: bundle.language,
        authorName: bundle.authorName,
        includeLessons,
        includePractice: parsed.data.includePractice,
        isPublic: parsed.data.isPublic,
        isActive: true,
        snapshot: bundle as unknown as Record<string, unknown>,
      })
      .returning();

    return NextResponse.json(
      {
        share: {
          ...created!,
          sharePath: `/share/${created!.slug}`,
        },
      },
      { status: 201 },
    );
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Failed to create share link" },
      { status: 400 },
    );
  }
}
