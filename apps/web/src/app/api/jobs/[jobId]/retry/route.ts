import { appendJobLog, getJobForUser, retryJobForUser } from "@evalia/db";
import { NextResponse } from "next/server";
import { getCurrentUser } from "@/server/auth";
import { describeJobs } from "@/server/jobs/describe";

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Re-queues a failed or cancelled job with a fresh set of attempts. */
export async function POST(_request: Request, context: { params: Promise<{ jobId: string }> }) {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const { jobId } = await context.params;
  if (!UUID_RE.test(jobId)) return NextResponse.json({ error: "Job not found" }, { status: 404 });

  const job = await retryJobForUser(jobId, user.id);
  if (!job) {
    const existing = await getJobForUser(jobId, user.id);
    return existing
      ? NextResponse.json({ error: `Only failed or cancelled jobs can be retried (job is ${existing.status})` }, { status: 409 })
      : NextResponse.json({ error: "Job not found" }, { status: 404 });
  }
  await appendJobLog(job.id, "info", "Retried by user").catch(() => undefined);
  const [view] = await describeJobs([job], user.id);
  return NextResponse.json({ job: view });
}
