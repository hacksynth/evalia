import { conceptNodes, db, sources, subjects } from "@evalia/db";
import { and, asc, desc, eq } from "drizzle-orm";
import { notFound, redirect } from "next/navigation";
import { StudyWorkspace } from "@/components/study-workspace";
import { getCurrentUser } from "@/server/auth";

export const dynamic = "force-dynamic";

export default async function SubjectDetailPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ nodeId?: string }>;
}) {
  const user = await getCurrentUser();
  if (!user) redirect("/login");
  const { id } = await params;
  const { nodeId } = await searchParams;

  const [subject] = await db
    .select()
    .from(subjects)
    .where(and(eq(subjects.id, id), eq(subjects.userId, user.id)));

  if (!subject) notFound();

  const [nodeRows, sourceRows] = await Promise.all([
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
  ]);

  return (
    <StudyWorkspace
      subject={{
        id: subject.id,
        title: subject.title,
        description: subject.description,
        goalPrompt: subject.goalPrompt,
        language: subject.language,
      }}
      initialNodes={nodeRows}
      initialSources={sourceRows}
      initialNodeId={nodeId}
    />
  );
}
