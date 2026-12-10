import { hostname } from "node:os";
import {
  appendJobLog,
  claimNextJob,
  completeJob,
  failJob,
  reclaimStaleJobs,
  touchJobLock,
  updateJobProgress,
} from "@evalia/db";
import { jobHandlers } from "./handlers";
import { type ClaimedJob, createWorker, type WorkerStore } from "./worker-loop";

function intEnv(name: string, fallback: number, min: number): number {
  const parsed = Number.parseInt(process.env[name] ?? "", 10);
  return Number.isFinite(parsed) && parsed >= min ? parsed : fallback;
}

function toClaimedJob(row: Record<string, unknown>): ClaimedJob {
  return {
    id: String(row.id),
    jobType: String(row.job_type),
    payload: (row.payload as Record<string, unknown> | null) ?? {},
    userId: (row.user_id as string | null) ?? null,
    attempts: Number(row.attempts ?? 1),
    maxAttempts: Number(row.max_attempts ?? 3),
  };
}

const store: WorkerStore = {
  async claim(workerId) {
    const row = await claimNextJob(workerId);
    return row ? toClaimedJob(row) : null;
  },
  complete: completeJob,
  fail: failJob,
  progress: updateJobProgress,
  heartbeat: touchJobLock,
  log: appendJobLog,
  reclaim: reclaimStaleJobs,
};

declare global {
  var __evaliaWorker: ReturnType<typeof createWorker> | undefined;
}

/**
 * Starts the in-process job worker once per Node process (dev hot reloads reuse it).
 * EVALIA_WORKER_MODE=off disables it, e.g. on web replicas when another replica runs the worker.
 */
export function startJobWorker(): void {
  const mode = (process.env.EVALIA_WORKER_MODE ?? "inline").trim().toLowerCase();
  if (mode === "off" || !process.env.DATABASE_URL) return;
  if (globalThis.__evaliaWorker) return;

  const worker = createWorker(
    store,
    jobHandlers,
    {
      workerId: `${hostname()}:${process.pid}`,
      concurrency: intEnv("EVALIA_WORKER_CONCURRENCY", 2, 1),
      pollIntervalMs: intEnv("EVALIA_WORKER_POLL_MS", 2000, 100),
      heartbeatIntervalMs: 30_000,
      staleAfterSeconds: intEnv("EVALIA_JOB_STALE_SECONDS", 300, 60),
      reclaimIntervalMs: 60_000,
    },
    {
      info: (message) => console.log(`[evalia-worker] ${message}`),
      error: (message, err) => console.error(`[evalia-worker] ${message}`, err ?? ""),
    },
  );
  globalThis.__evaliaWorker = worker;
  worker.start();

  const shutdown = () => {
    void worker.stop(25_000).finally(() => process.exit(0));
  };
  process.once("SIGTERM", shutdown);
  process.once("SIGINT", shutdown);
}
