import { parseCommunityTemplateJson } from "@evalia/core";
import { db, sharedPackages } from "@evalia/db";
import { and, eq, sql } from "drizzle-orm";
import { NextResponse } from "next/server";
import { getCurrentUser } from "@/server/auth";
import { cloneTemplateIntoUserWorkspace } from "@/server/template-service";

export async function POST(
  request: Request,
  context: { params: Promise<{ slug: string }> },
) {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const { slug } = await context.params;

  const [pkg] = await db
    .select()
    .from(sharedPackages)
    .where(and(eq(sharedPackages.slug, slug), eq(sharedPackages.isActive, true)));

  if (!pkg) {
    return NextResponse.json({ error: "Shared package not found or revoked" }, { status: 404 });
  }

  const body = (await request.json().catch(() => ({}))) as { titleOverride?: string };
  const bundle = parseCommunityTemplateJson(JSON.stringify(pkg.snapshot));

  const cloned = await cloneTemplateIntoUserWorkspace({
    userId: user.id,
    bundle,
    titleOverride: typeof body.titleOverride === "string" ? body.titleOverride : undefined,
  });

  await db
    .update(sharedPackages)
    .set({ cloneCount: sql`${sharedPackages.cloneCount} + 1` })
    .where(eq(sharedPackages.id, pkg.id));

  return NextResponse.json(
    {
      ok: true,
      subject: cloned.subject,
      imported: {
        nodes: cloned.nodesCreated,
        practiceItems: cloned.itemsCreated,
      },
    },
    { status: 201 },
  );
}
