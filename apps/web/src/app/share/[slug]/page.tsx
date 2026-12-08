import { parseCommunityTemplateJson } from "@evalia/core";
import { db, sharedPackages } from "@evalia/db";
import { and, eq, sql } from "drizzle-orm";
import { notFound } from "next/navigation";
import { SharedPackageView } from "@/components/shared-package-view";
import { getCurrentUser } from "@/server/auth";

export const dynamic = "force-dynamic";

export default async function PublicSharePage({
  params,
}: {
  params: Promise<{ slug: string }>;
}) {
  const { slug } = await params;

  const [pkg] = await db
    .select()
    .from(sharedPackages)
    .where(and(eq(sharedPackages.slug, slug), eq(sharedPackages.isActive, true)));

  if (!pkg) {
    notFound();
  }

  try {
    await db
      .update(sharedPackages)
      .set({ viewCount: sql`${sharedPackages.viewCount} + 1` })
      .where(eq(sharedPackages.id, pkg.id));
  } catch {
    // ignore view count failure
  }

  const bundle = parseCommunityTemplateJson(JSON.stringify(pkg.snapshot));
  const user = await getCurrentUser();

  return (
    <SharedPackageView
      slug={pkg.slug}
      isAuthenticated={Boolean(user)}
      meta={{
        shareType: pkg.shareType,
        authorName: pkg.authorName,
        category: pkg.category,
        tags: pkg.tags ?? [],
        viewCount: pkg.viewCount + 1,
        cloneCount: pkg.cloneCount,
        updatedAt: pkg.updatedAt.toISOString(),
      }}
      bundle={bundle}
    />
  );
}
