import { catResponses, catSessions, conceptNodes, db, subjects } from "@evalia/db";
import { and, asc, eq } from "drizzle-orm";
import { NextResponse } from "next/server";
import { getCurrentUser } from "@/server/auth";
import { sanitizeUnansweredCatPrompt } from "@/server/cat-service";

export async function GET(
  _request: Request,
  context: { params: Promise<{ sessionId: string }> },
) {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const { sessionId } = await context.params;

  const [row] = await db
    .select({
      session: catSessions,
      subjectTitle: subjects.title,
    })
    .from(catSessions)
    .innerJoin(subjects, eq(catSessions.subjectId, subjects.id))
    .where(and(eq(catSessions.id, sessionId), eq(catSessions.userId, user.id)));

  if (!row) {
    return NextResponse.json({ error: "CAT session not found" }, { status: 404 });
  }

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
  const answeredHistory = responses
    .filter((r) => r.response.answeredAt !== null)
    .map(({ response, conceptTitle }) => ({
      ...response,
      conceptTitle,
    }));

  return NextResponse.json({
    session: { ...row.session, subjectTitle: row.subjectTitle },
    activeQuestion:
      row.session.status === "in_progress" && unanswered
        ? {
            ...unanswered.response,
            conceptTitle: unanswered.conceptTitle,
            promptData: sanitizeUnansweredCatPrompt(unanswered.response.promptData),
            rubric: null,
          }
        : null,
    answeredHistory,
  });
}

export async function DELETE(
  _request: Request,
  context: { params: Promise<{ sessionId: string }> },
) {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const { sessionId } = await context.params;

  await db
    .delete(catSessions)
    .where(and(eq(catSessions.id, sessionId), eq(catSessions.userId, user.id)));

  return NextResponse.json({ ok: true });
}
