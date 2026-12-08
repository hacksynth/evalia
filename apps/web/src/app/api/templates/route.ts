import { BUILTIN_COMMUNITY_TEMPLATES } from "@evalia/core";
import { db, sharedPackages } from "@evalia/db";
import { and, desc, eq } from "drizzle-orm";
import { NextResponse } from "next/server";

export async function GET() {
  const builtin = BUILTIN_COMMUNITY_TEMPLATES.map((tpl) => ({
    id: tpl.templateId,
    source: "builtin" as const,
    slug: null as string | null,
    shareType: tpl.shareType,
    title: tpl.title,
    description: tpl.description,
    category: tpl.category,
    tags: tpl.tags,
    language: tpl.language,
    difficulty: tpl.difficulty,
    estimatedHours: tpl.estimatedHours,
    authorName: tpl.authorName,
    nodeCount: tpl.conceptNodes.length,
    itemCount: tpl.practiceItems.length,
    viewCount: 0,
    cloneCount: 0,
  }));

  let communityShares: Array<{
    id: string;
    source: "shared";
    slug: string;
    shareType: "subject" | "deck";
    title: string;
    description: string;
    category: string;
    tags: string[];
    language: "en" | "zh-CN";
    difficulty: "beginner" | "intermediate" | "advanced";
    estimatedHours: number;
    authorName: string;
    nodeCount: number;
    itemCount: number;
    viewCount: number;
    cloneCount: number;
  }> = [];

  try {
    const rows = await db
      .select()
      .from(sharedPackages)
      .where(and(eq(sharedPackages.isPublic, true), eq(sharedPackages.isActive, true)))
      .orderBy(desc(sharedPackages.cloneCount), desc(sharedPackages.updatedAt))
      .limit(40);

    communityShares = rows.map((row) => {
      const snap = row.snapshot as {
        conceptNodes?: unknown[];
        practiceItems?: unknown[];
        difficulty?: "beginner" | "intermediate" | "advanced";
        estimatedHours?: number;
      };
      return {
        id: row.id,
        source: "shared" as const,
        slug: row.slug,
        shareType: row.shareType,
        title: row.title,
        description: row.description,
        category: row.category,
        tags: row.tags ?? [],
        language: row.language,
        difficulty: snap.difficulty ?? "intermediate",
        estimatedHours: snap.estimatedHours ?? 8,
        authorName: row.authorName,
        nodeCount: Array.isArray(snap.conceptNodes) ? snap.conceptNodes.length : 0,
        itemCount: Array.isArray(snap.practiceItems) ? snap.practiceItems.length : 0,
        viewCount: row.viewCount,
        cloneCount: row.cloneCount,
      };
    });
  } catch {
    communityShares = [];
  }

  return NextResponse.json({
    templates: [...builtin, ...communityShares],
  });
}
