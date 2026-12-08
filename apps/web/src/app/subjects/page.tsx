import { conceptNodes, db, practiceItems, sources, subjects } from "@evalia/db";
import { and, desc, eq, lte } from "drizzle-orm";
import { redirect } from "next/navigation";
import { AppShell } from "@/components/app-shell";
import { type SubjectListItem, SubjectsClient } from "@/components/subjects-client";
import { getCurrentUser } from "@/server/auth";

export const dynamic = "force-dynamic";

export default async function SubjectsPage() {
  const user = await getCurrentUser();
  if (!user) redirect("/login");

  let initialSubjects: SubjectListItem[] = [];
  try {
    const rows = await db
      .select()
      .from(subjects)
      .where(eq(subjects.userId, user.id))
      .orderBy(desc(subjects.updatedAt));

    initialSubjects = await Promise.all(
      rows.map(async (subject) => {
        const [nodes, sourceRows, dueRows] = await Promise.all([
          db
            .select({
              id: conceptNodes.id,
              parentId: conceptNodes.parentId,
              masteryScore: conceptNodes.masteryScore,
              masteryStatus: conceptNodes.masteryStatus,
            })
            .from(conceptNodes)
            .where(eq(conceptNodes.subjectId, subject.id)),
          db
            .select({ id: sources.id })
            .from(sources)
            .where(eq(sources.subjectId, subject.id)),
          db
            .select({ id: practiceItems.id })
            .from(practiceItems)
            .where(
              and(
                eq(practiceItems.subjectId, subject.id),
                eq(practiceItems.userId, user.id),
                eq(practiceItems.isSuspended, false),
                lte(practiceItems.dueAt, new Date()),
              ),
            ),
        ]);

        const roots = nodes.filter((n) => n.parentId === null);
        const avg =
          roots.length > 0
            ? Math.round(
                (roots.reduce((acc, n) => acc + n.masteryScore, 0) / roots.length) * 10,
              ) / 10
            : 0;

        return {
          id: subject.id,
          title: subject.title,
          description: subject.description,
          goalPrompt: subject.goalPrompt,
          language: subject.language,
          nodeCount: nodes.length,
          sourceCount: sourceRows.length,
          dueCount: dueRows.length,
          atRiskCount: nodes.filter((n) => n.masteryStatus === "at_risk").length,
          averageMastery: avg,
        };
      }),
    );
  } catch {
    initialSubjects = [];
  }

  return (
    <AppShell user={user}>
      <SubjectsClient initialSubjects={initialSubjects} />
    </AppShell>
  );
}
