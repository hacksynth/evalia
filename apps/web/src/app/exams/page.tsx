import { db, exams, subjects } from "@evalia/db";
import { desc, eq } from "drizzle-orm";
import { redirect } from "next/navigation";
import { AppShell } from "@/components/app-shell";
import { type ExamListItem, ExamsClient } from "@/components/exams-client";
import { getCurrentUser } from "@/server/auth";

export const dynamic = "force-dynamic";

export default async function ExamsPage({
  searchParams,
}: {
  searchParams: Promise<{ subjectId?: string }>;
}) {
  const user = await getCurrentUser();
  if (!user) redirect("/login");
  const { subjectId } = await searchParams;

  let subjectRows: Array<{ id: string; title: string }> = [];
  let examList: ExamListItem[] = [];

  try {
    subjectRows = await db
      .select({ id: subjects.id, title: subjects.title })
      .from(subjects)
      .where(eq(subjects.userId, user.id))
      .orderBy(desc(subjects.updatedAt));

    const rows = await db
      .select({ exam: exams, subjectTitle: subjects.title })
      .from(exams)
      .innerJoin(subjects, eq(exams.subjectId, subjects.id))
      .where(eq(exams.userId, user.id))
      .orderBy(desc(exams.createdAt));

    examList = rows.map(({ exam, subjectTitle }) => ({
      id: exam.id,
      subjectId: exam.subjectId,
      subjectTitle,
      title: exam.title,
      status: exam.status,
      totalPoints: exam.totalPoints,
      earnedPoints: exam.earnedPoints,
      percentageScore: exam.percentageScore,
      createdAt: exam.createdAt.toISOString(),
    }));
  } catch {
    subjectRows = [];
    examList = [];
  }

  return (
    <AppShell user={user}>
      <ExamsClient
        subjects={subjectRows}
        initialExams={examList}
        preselectedSubjectId={subjectId}
      />
    </AppShell>
  );
}
