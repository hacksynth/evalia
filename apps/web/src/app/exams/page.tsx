import { catSessions, db, exams, subjects } from "@evalia/db";
import { desc, eq } from "drizzle-orm";
import { redirect } from "next/navigation";
import { AppShell } from "@/components/app-shell";
import { type CatSessionListItem, type ExamListItem, ExamsClient } from "@/components/exams-client";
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
  let catList: CatSessionListItem[] = [];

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

    const catRows = await db
      .select({ session: catSessions, subjectTitle: subjects.title })
      .from(catSessions)
      .innerJoin(subjects, eq(catSessions.subjectId, subjects.id))
      .where(eq(catSessions.userId, user.id))
      .orderBy(desc(catSessions.createdAt));

    catList = catRows.map(({ session, subjectTitle }) => ({
      id: session.id,
      subjectId: session.subjectId,
      subjectTitle,
      title: session.title,
      status: session.status,
      theta: session.theta,
      standardError: session.standardError,
      abilityScore: session.abilityScore,
      questionsAnswered: session.thetaHistory?.length ?? 0,
      maxQuestions: session.maxQuestions,
      createdAt: session.createdAt.toISOString(),
    }));
  } catch {
    subjectRows = [];
    examList = [];
    catList = [];
  }

  return (
    <AppShell user={user}>
      <ExamsClient
        subjects={subjectRows}
        initialExams={examList}
        initialCatSessions={catList}
        preselectedSubjectId={subjectId}
      />
    </AppShell>
  );
}
