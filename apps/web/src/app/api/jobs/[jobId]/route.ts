import { getJobForUser } from "@evalia/db";
import { NextResponse } from "next/server";
import { getCurrentUser } from "@/server/auth";

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Status of a background job the current user enqueued (poll after a 202 response). */
export async function GET(_request: Request, context: { params: Promise<{ jobId: string }> }) {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const { jobId } = await context.params;
  if (!UUID_RE.test(jobId)) {
    return NextResponse.json({ error: "Job not found" }, { status: 404 });
  }

  const job = await getJobForUser(jobId, user.id);
  if (!job) return NextResponse.json({ error: "Job not found" }, { status: 404 });

  return NextResponse.json(
    {
      job: {
        id: job.id,
        jobType: job.jobType,
        status: job.status,
        progress: job.progress,
        progressMessage: job.progressMessage,
        attempts: job.attempts,
        maxAttempts: job.maxAttempts,
        result: job.result,
        errorMessage: job.errorMessage,
        createdAt: job.createdAt,
        updatedAt: job.updatedAt,
      },
    },
    { headers: { "Cache-Control": "no-store" } },
  );
}
