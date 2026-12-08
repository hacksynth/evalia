import { catSessions, db } from "@evalia/db";
import { and, eq } from "drizzle-orm";
import { NextResponse } from "next/server";
import { getCurrentUser } from "@/server/auth";
import { finalizeCatSession } from "@/server/cat-service";

export async function POST(
  _request: Request,
  context: { params: Promise<{ sessionId: string }> },
) {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const { sessionId } = await context.params;

  const [session] = await db
    .select()
    .from(catSessions)
    .where(and(eq(catSessions.id, sessionId), eq(catSessions.userId, user.id)));

  if (!session) {
    return NextResponse.json({ error: "CAT session not found" }, { status: 404 });
  }

  const summaryReport = await finalizeCatSession({
    sessionId: session.id,
    userId: user.id,
    stopReason: "manual_finish",
  });

  return NextResponse.json({ ok: true, summaryReport });
}
