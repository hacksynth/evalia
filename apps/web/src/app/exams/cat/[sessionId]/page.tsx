import { catResponses, catSessions, conceptNodes, db, subjects } from "@evalia/db";
import { and, asc, eq } from "drizzle-orm";
import { notFound, redirect } from "next/navigation";
import {
  type CatActiveQuestion,
  CatSessionRoom,
  type CatSessionView,
} from "@/components/cat-session-room";
import { getCurrentUser } from "@/server/auth";
import { sanitizeUnansweredCatPrompt } from "@/server/cat-service";

export const dynamic = "force-dynamic";

export default async function CatDiagnosticPage({
  params,
}: {
  params: Promise<{ sessionId: string }>;
}) {
  const user = await getCurrentUser();
  if (!user) redirect("/login");
  const { sessionId } = await params;

  const [row] = await db
    .select({
      session: catSessions,
      subjectTitle: subjects.title,
    })
    .from(catSessions)
    .innerJoin(subjects, eq(catSessions.subjectId, subjects.id))
    .where(and(eq(catSessions.id, sessionId), eq(catSessions.userId, user.id)));

  if (!row) notFound();

  const responses = await db
    .select({
      response: catResponses,
      conceptTitle: conceptNodes.title,
    })
    .from(catResponses)
    .innerJoin(conceptNodes, eq(catResponses.conceptNodeId, conceptNodes.id))
    .where(eq(catResponses.sessionId, sessionId))
    .orderBy(asc(catResponses.orderIndex));

  const unanswered = responses.find((r) => r.response.answeredAt === null);

  const initialSession: CatSessionView = {
    id: row.session.id,
    subjectId: row.session.subjectId,
    subjectTitle: row.subjectTitle,
    title: row.session.title,
    status: row.session.status,
    minQuestions: row.session.minQuestions,
    maxQuestions: row.session.maxQuestions,
    seThreshold: row.session.seThreshold,
    theta: row.session.theta,
    standardError: row.session.standardError,
    abilityScore: row.session.abilityScore,
    thetaHistory: row.session.thetaHistory ?? [],
    summaryReport: row.session.summaryReport ?? null,
  };

  const initialActiveQuestion: CatActiveQuestion | null =
    row.session.status === "in_progress" && unanswered
      ? {
          id: unanswered.response.id,
          conceptNodeId: unanswered.response.conceptNodeId,
          conceptTitle: unanswered.conceptTitle,
          orderIndex: unanswered.response.orderIndex,
          questionType: unanswered.response.questionType as CatActiveQuestion["questionType"],
          difficultyB: unanswered.response.difficultyB,
          promptData: sanitizeUnansweredCatPrompt(unanswered.response.promptData),
        }
      : null;

  return (
    <CatSessionRoom
      initialSession={initialSession}
      initialActiveQuestion={initialActiveQuestion}
    />
  );
}
