import { appendJobLog, cancelJobForUser, getJobForUser } from "@evalia/db";
import { NextResponse } from "next/server";
import { getCurrentUser } from "@/server/auth";
import { describeJobs } from "@/server/jobs/describe";
import { jobHandlers } from "@/server/jobs/handlers";

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Cancels a job that has not started yet. */
export async function POST(_request: Request, context: { params: Promise<{ jobId: string }> }) {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const { jobId } = await context.params;
  if (!UUID_RE.test(jobId)) return NextResponse.json({ error: "Job not found" }, { status: 404 });

  const job = await cancelJobForUser(jobId, user.id);
  if (!job) {
    const existing = await getJobForUser(jobId, user.id);
    return existing
      ? NextResponse.json({ error: `Only queued jobs can be cancelled (job is ${existing.status})` }, { status: 409 })
      : NextResponse.json({ error: "Job not found" }, { status: 404 });
  }
  await appendJobLog(job.id, "warn", "Cancelled by user").catch(() => undefined);
  // Let the job's owner record (source, exam) leave its in-progress state.
  await jobHandlers[job.jobType]
    ?.onFinalFailure?.(
      { id: job.id, jobType: job.jobType, payload: (job.payload as Record<string, unknown>) ?? {}, userId: job.userId },
      "Cancelled by user",
    )
    .catch(() => undefined);
  const [view] = await describeJobs([job], user.id);
  return NextResponse.json({ job: view });
}
