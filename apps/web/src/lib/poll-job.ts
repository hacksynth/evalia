export interface PolledJob {
  id: string;
  status: "queued" | "running" | "completed" | "failed" | "cancelled";
  progress: number;
  progressMessage: string | null;
  result: Record<string, unknown> | null;
  errorMessage: string | null;
}

/**
 * Polls GET /api/jobs/:jobId until the job finishes. Resolves with the final job, or null when the
 * job can no longer be read (deleted, signed out) or the timeout passes.
 */
export async function pollJob(
  jobId: string,
  options: { intervalMs?: number; timeoutMs?: number; onUpdate?: (job: PolledJob) => void } = {},
): Promise<PolledJob | null> {
  const intervalMs = options.intervalMs ?? 2000;
  const deadline = Date.now() + (options.timeoutMs ?? 15 * 60_000);
  while (Date.now() < deadline) {
    await new Promise((resolve) => setTimeout(resolve, intervalMs));
    const res = await fetch(`/api/jobs/${encodeURIComponent(jobId)}`, { cache: "no-store" });
    if (!res.ok) return null;
    const { job } = (await res.json()) as { job: PolledJob };
    options.onUpdate?.(job);
    if (job.status === "completed" || job.status === "failed" || job.status === "cancelled") {
      return job;
    }
  }
  return null;
}
