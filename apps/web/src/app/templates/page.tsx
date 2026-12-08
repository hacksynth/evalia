import { BUILTIN_COMMUNITY_TEMPLATES } from "@evalia/core";
import { db, sharedPackages, subjects } from "@evalia/db";
import { and, desc, eq } from "drizzle-orm";
import { redirect } from "next/navigation";
import { AppShell } from "@/components/app-shell";
import {
  type CommunityTemplateSummary,
  type MyShareSummary,
  TemplatesHubClient,
} from "@/components/templates-hub-client";
import { getCurrentUser } from "@/server/auth";

export const dynamic = "force-dynamic";

export default async function TemplatesPage() {
  const user = await getCurrentUser();
  if (!user) redirect("/login");

  const builtin: CommunityTemplateSummary[] = BUILTIN_COMMUNITY_TEMPLATES.map((tpl) => ({
    id: tpl.templateId,
    source: "builtin",
    slug: null,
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

  let publicShares: CommunityTemplateSummary[] = [];
  let myShares: MyShareSummary[] = [];
  let mySubjects: Array<{ id: string; title: string }> = [];

  try {
    const [publicRows, ownRows, subjRows] = await Promise.all([
      db
        .select()
        .from(sharedPackages)
        .where(and(eq(sharedPackages.isPublic, true), eq(sharedPackages.isActive, true)))
        .orderBy(desc(sharedPackages.cloneCount), desc(sharedPackages.updatedAt))
        .limit(30),
      db
        .select()
        .from(sharedPackages)
        .where(eq(sharedPackages.ownerUserId, user.id))
        .orderBy(desc(sharedPackages.updatedAt)),
      db
        .select({ id: subjects.id, title: subjects.title })
        .from(subjects)
        .where(eq(subjects.userId, user.id))
        .orderBy(desc(subjects.updatedAt)),
    ]);

    publicShares = publicRows.map((row) => {
      const snap = row.snapshot as {
        conceptNodes?: unknown[];
        practiceItems?: unknown[];
        difficulty?: "beginner" | "intermediate" | "advanced";
        estimatedHours?: number;
      };
      return {
        id: row.id,
        source: "shared",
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

    myShares = ownRows.map((r) => ({
      id: r.id,
      slug: r.slug,
      subjectId: r.subjectId,
      shareType: r.shareType,
      title: r.title,
      language: r.language,
      isPublic: r.isPublic,
      isActive: r.isActive,
      viewCount: r.viewCount,
      cloneCount: r.cloneCount,
      updatedAt: r.updatedAt.toISOString(),
    }));

    mySubjects = subjRows;
  } catch {
    publicShares = [];
    myShares = [];
    mySubjects = [];
  }

  return (
    <AppShell user={user}>
      <TemplatesHubClient
        initialTemplates={[...builtin, ...publicShares]}
        initialMyShares={myShares}
        mySubjects={mySubjects}
      />
    </AppShell>
  );
}
