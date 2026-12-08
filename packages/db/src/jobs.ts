import { eq, sql } from "drizzle-orm";
import { db } from "./client.ts";
import { backgroundJobs } from "./schema.ts";

export type EvaliaJobType =
  | "parse_source"
  | "embed_chunks"
  | "generate_concept_tree"
  | "generate_lesson"
  | "generate_exam"
  | "grade_exam";

export interface EnqueueJobInput {
  userId?: string;
  jobType: EvaliaJobType;
  payload: Record<string, unknown>;
  maxAttempts?: number;
  runAfter?: Date;
}

export async function enqueueJob(input: EnqueueJobInput) {
  const [job] = await db
    .insert(backgroundJobs)
    .values({
      userId: input.userId,
      jobType: input.jobType,
      payload: input.payload,
      maxAttempts: input.maxAttempts ?? 3,
      runAfter: input.runAfter ?? new Date(),
      status: "queued",
    })
    .returning();
  return job;
}

export async function claimNextJob(workerId: string) {
  const result = await db.execute(sql`
    UPDATE background_jobs
    SET status = 'running',
        locked_at = NOW(),
        locked_by = ${workerId},
        attempts = attempts + 1,
        updated_at = NOW()
    WHERE id = (
      SELECT id
      FROM background_jobs
      WHERE status = 'queued'
        AND run_after <= NOW()
      ORDER BY run_after ASC, created_at ASC
      FOR UPDATE SKIP LOCKED
      LIMIT 1
    )
    RETURNING *
  `);

  return (result.rows[0] as Record<string, unknown> | undefined) ?? null;
}

export async function updateJobProgress(
  jobId: string,
  progress: number,
  progressMessage?: string,
) {
  const clamped = Math.max(0, Math.min(100, Math.round(progress)));
  await db
    .update(backgroundJobs)
    .set({
      progress: clamped,
      progressMessage: progressMessage ?? null,
      updatedAt: new Date(),
    })
    .where(eq(backgroundJobs.id, jobId));
}

export async function completeJob(jobId: string, result?: Record<string, unknown>) {
  await db
    .update(backgroundJobs)
    .set({
      status: "completed",
      progress: 100,
      result: result ?? null,
      updatedAt: new Date(),
    })
    .where(eq(backgroundJobs.id, jobId));
}

export async function failJob(jobId: string, errorMessage: string, retryAfterSeconds?: number) {
  const [existing] = await db
    .select()
    .from(backgroundJobs)
    .where(eq(backgroundJobs.id, jobId));

  if (!existing) return;

  const shouldRetry = existing.attempts < existing.maxAttempts && retryAfterSeconds !== undefined;

  await db
    .update(backgroundJobs)
    .set({
      status: shouldRetry ? "queued" : "failed",
      errorMessage,
      runAfter: shouldRetry
        ? new Date(Date.now() + retryAfterSeconds * 1000)
        : existing.runAfter,
      lockedAt: null,
      lockedBy: null,
      updatedAt: new Date(),
    })
    .where(eq(backgroundJobs.id, jobId));
}
