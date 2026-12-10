import { and, asc, desc, eq, inArray, lt, sql } from "drizzle-orm";
import { db } from "./client.ts";
import { backgroundJobLogs, backgroundJobs } from "./schema.ts";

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

export type FailJobOutcome = "queued" | "failed" | "missing";

/**
 * Records a failed attempt. When retryAfterSeconds is given and attempts remain, the job goes
 * back to the queue after that delay; otherwise it is marked failed for good.
 */
export async function failJob(
  jobId: string,
  errorMessage: string,
  retryAfterSeconds?: number,
): Promise<FailJobOutcome> {
  const [existing] = await db
    .select()
    .from(backgroundJobs)
    .where(eq(backgroundJobs.id, jobId));

  if (!existing) return "missing";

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

  return shouldRetry ? "queued" : "failed";
}

/** Refreshes the lock of a running job so the stale-lock reaper leaves it alone. */
export async function touchJobLock(jobId: string, workerId: string) {
  await db.execute(sql`
    UPDATE background_jobs
    SET locked_at = NOW(), updated_at = NOW()
    WHERE id = ${jobId} AND status = 'running' AND locked_by = ${workerId}
  `);
}

export interface ReclaimedJob {
  id: string;
  jobType: string;
  payload: Record<string, unknown>;
  userId: string | null;
  status: "queued" | "failed";
}

/**
 * Returns jobs whose worker vanished (crash, OOM kill, redeploy) to the queue, or fails them
 * when they have used all their attempts. A job counts as abandoned once its lock has not been
 * refreshed for staleAfterSeconds.
 */
export async function reclaimStaleJobs(staleAfterSeconds: number): Promise<ReclaimedJob[]> {
  const result = await db.execute(sql`
    UPDATE background_jobs
    SET status = CASE WHEN attempts >= max_attempts THEN 'failed'::job_status ELSE 'queued'::job_status END,
        error_message = COALESCE(error_message, 'Worker stopped before finishing the job'),
        locked_at = NULL,
        locked_by = NULL,
        updated_at = NOW()
    WHERE status = 'running'
      AND locked_at < NOW() - make_interval(secs => ${staleAfterSeconds})
    RETURNING id, job_type, payload, user_id, status
  `);

  return (result.rows as Array<Record<string, unknown>>).map((row) => ({
    id: String(row.id),
    jobType: String(row.job_type),
    payload: (row.payload as Record<string, unknown> | null) ?? {},
    userId: (row.user_id as string | null) ?? null,
    status: row.status === "failed" ? "failed" : "queued",
  }));
}

/** Reads a job owned by the given user, or null when it does not exist or belongs to someone else. */
export async function getJobForUser(jobId: string, userId: string) {
  const [job] = await db
    .select()
    .from(backgroundJobs)
    .where(and(eq(backgroundJobs.id, jobId), eq(backgroundJobs.userId, userId)));
  return job ?? null;
}

export type JobLogLevel = "info" | "warn" | "error";
export type JobStatus = (typeof backgroundJobs.$inferSelect)["status"];

const MAX_LOG_MESSAGE = 4000;

/** Appends one line to a job's timeline. NULs are dropped and long messages capped. */
export async function appendJobLog(jobId: string, level: JobLogLevel, message: string) {
  // biome-ignore lint/suspicious/noControlCharactersInRegex: NUL breaks Postgres text columns
  let text = message.replace(/\u0000/g, "");
  if (text.length > MAX_LOG_MESSAGE) text = `${text.slice(0, MAX_LOG_MESSAGE - 1)}\u2026`;
  await db.insert(backgroundJobLogs).values({ jobId, level, message: text });
}

export interface ListJobsOptions {
  statuses?: JobStatus[];
  limit?: number;
  /** Only jobs created before this time (pagination). */
  before?: Date;
}

/** Newest-first jobs of one user. */
export async function listJobsForUser(userId: string, options: ListJobsOptions = {}) {
  const limit = Math.max(1, Math.min(200, options.limit ?? 50));
  const conditions = [eq(backgroundJobs.userId, userId)];
  if (options.statuses?.length) conditions.push(inArray(backgroundJobs.status, options.statuses));
  if (options.before) conditions.push(lt(backgroundJobs.createdAt, options.before));
  return db
    .select()
    .from(backgroundJobs)
    .where(and(...conditions))
    .orderBy(desc(backgroundJobs.createdAt))
    .limit(limit);
}

/** Timeline of a job owned by the user, oldest first, or null when the job is not theirs. */
export async function listJobLogsForUser(jobId: string, userId: string, limit = 500) {
  const job = await getJobForUser(jobId, userId);
  if (!job) return null;
  const logs = await db
    .select()
    .from(backgroundJobLogs)
    .where(eq(backgroundJobLogs.jobId, jobId))
    .orderBy(asc(backgroundJobLogs.createdAt))
    .limit(Math.max(1, Math.min(2000, limit)));
  return { job, logs };
}

/** Puts a failed or cancelled job back in the queue with a fresh set of attempts. */
export async function retryJobForUser(jobId: string, userId: string) {
  const [job] = await db
    .update(backgroundJobs)
    .set({
      status: "queued",
      attempts: 0,
      progress: 0,
      progressMessage: null,
      errorMessage: null,
      runAfter: new Date(),
      lockedAt: null,
      lockedBy: null,
      updatedAt: new Date(),
    })
    .where(
      and(
        eq(backgroundJobs.id, jobId),
        eq(backgroundJobs.userId, userId),
        inArray(backgroundJobs.status, ["failed", "cancelled"]),
      ),
    )
    .returning();
  return job ?? null;
}

/** Cancels a job that has not started yet. Running jobs cannot be interrupted. */
export async function cancelJobForUser(jobId: string, userId: string) {
  const [job] = await db
    .update(backgroundJobs)
    .set({ status: "cancelled", lockedAt: null, lockedBy: null, updatedAt: new Date() })
    .where(
      and(
        eq(backgroundJobs.id, jobId),
        eq(backgroundJobs.userId, userId),
        eq(backgroundJobs.status, "queued"),
      ),
    )
    .returning();
  return job ?? null;
}
