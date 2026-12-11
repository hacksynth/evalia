import { backgroundJobs, db, enqueueJob, subjects } from "@evalia/db";
import { and, eq, inArray, sql } from "drizzle-orm";
import { NextResponse } from "next/server";
import { AiModelNotConfiguredError, getUserChatModel } from "@/server/ai-router";
import { getCurrentUser } from "@/server/auth";
import { generateConceptTree } from "@/server/concept-tree";
import { wantsAsync } from "@/server/jobs/async-request";
import { enforceAiRateLimit } from "@/server/rate-limit";

export async function POST(
  request: Request,
  context: { params: Promise<{ id: string }> },
) {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const limited = enforceAiRateLimit(user.id);
  if (limited) return limited;
  const { id: subjectId } = await context.params;

  const [subject] = await db
    .select()
    .from(subjects)
    .where(and(eq(subjects.id, subjectId), eq(subjects.userId, user.id)));

  if (!subject) {
    return NextResponse.json({ error: "Subject not found" }, { status: 404 });
  }

  const body = (await request.json().catch(() => ({}))) as {
    replaceExisting?: boolean;
    goalOverride?: string;
  };

  const [running] = await db
    .select({ id: backgroundJobs.id })
    .from(backgroundJobs)
    .where(
      and(
        eq(backgroundJobs.userId, user.id),
        eq(backgroundJobs.jobType, "generate_concept_tree"),
        inArray(backgroundJobs.status, ["queued", "running"]),
        sql`${backgroundJobs.payload}->>'subjectId' = ${subjectId}`,
      ),
    )
    .limit(1);
  if (running) {
    return NextResponse.json(
      {
        error: "A concept tree is already being generated for this subject",
        job: { id: running.id },
      },
      { status: 409 },
    );
  }

  try {
    if (wantsAsync(request)) {
      // Fail fast on a missing model instead of queueing a job that can never succeed.
      await getUserChatModel(user.id, "reasoning");
      const job = await enqueueJob({
        userId: user.id,
        jobType: "generate_concept_tree",
        payload: {
          subjectId,
          replaceExisting: Boolean(body.replaceExisting),
          ...(body.goalOverride ? { goalOverride: body.goalOverride } : {}),
        },
      });
      return NextResponse.json(
        { job: { id: job!.id, status: job!.status } },
        { status: 202, headers: { Location: `/api/jobs/${job!.id}` } },
      );
    }

    const result = await generateConceptTree({
      subjectId,
      userId: user.id,
      replaceExisting: body.replaceExisting,
      goalOverride: body.goalOverride,
    });
    return NextResponse.json(result, { status: 201 });
  } catch (err) {
    if (err instanceof AiModelNotConfiguredError) {
      return NextResponse.json({ error: err.message }, { status: 412 });
    }
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Failed to generate concept tree" },
      { status: 500 },
    );
  }
}
