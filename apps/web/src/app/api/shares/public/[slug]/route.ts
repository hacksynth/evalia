import { parseCommunityTemplateJson } from "@evalia/core";
import { db, sharedPackages } from "@evalia/db";
import { and, eq, sql } from "drizzle-orm";
import { NextResponse } from "next/server";

export async function GET(
  _request: Request,
  context: { params: Promise<{ slug: string }> },
) {
  const { slug } = await context.params;

  const [pkg] = await db
    .select()
    .from(sharedPackages)
    .where(and(eq(sharedPackages.slug, slug), eq(sharedPackages.isActive, true)));

  if (!pkg) {
    return NextResponse.json({ error: "Shared package not found or revoked" }, { status: 404 });
  }

  await db
    .update(sharedPackages)
    .set({ viewCount: sql`${sharedPackages.viewCount} + 1` })
    .where(eq(sharedPackages.id, pkg.id));

  const bundle = parseCommunityTemplateJson(JSON.stringify(pkg.snapshot));

  return NextResponse.json({
    share: {
      slug: pkg.slug,
      shareType: pkg.shareType,
      title: pkg.title,
      description: pkg.description,
      category: pkg.category,
      tags: pkg.tags,
      language: pkg.language,
      authorName: pkg.authorName,
      includeLessons: pkg.includeLessons,
      includePractice: pkg.includePractice,
      viewCount: pkg.viewCount + 1,
      cloneCount: pkg.cloneCount,
      updatedAt: pkg.updatedAt.toISOString(),
    },
    bundle,
  });
}
