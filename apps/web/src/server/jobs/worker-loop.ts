/**
 * Database-agnostic background worker loop. All I/O is injected so the scheduling, retry and
 * shutdown logic can be unit tested without Postgres; `worker.ts` wires it to @evalia/db.
 */

export interface ClaimedJob {
  id: string;
  jobType: string;
  payload: Record<string, unknown>;
  userId: string | null;
  attempts: number;
  maxAttempts: number;
}

export interface JobContext {
  /** Reports progress (0-100) with an optional human-readable message. */
  progress(progress: number, message?: string): Promise<void>;
}

export interface JobHandler {
  run(job: ClaimedJob, ctx: JobContext): Promise<Record<string, unknown> | undefined>;
  /** Called once when the job will not be retried again (final attempt failed or lock lost for good). */
  onFinalFailure?(
    job: Pick<ClaimedJob, "id" | "jobType" | "payload" | "userId">,
    errorMessage: string,
  ): Promise<void>;
}

/** Throw from a handler when retrying cannot help (bad input, deleted record). */
export class NonRetryableJobError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "NonRetryableJobError";
  }
}

export interface WorkerStore {
  claim(workerId: string): Promise<ClaimedJob | null>;
  complete(jobId: string, result?: Record<string, unknown>): Promise<void>;
  fail(
    jobId: string,
    errorMessage: string,
    retryAfterSeconds?: number,
  ): Promise<"queued" | "failed" | "missing">;
  progress(jobId: string, progress: number, message?: string): Promise<void>;
  heartbeat(jobId: string, workerId: string): Promise<void>;
  reclaim(staleAfterSeconds: number): Promise<
    Array<Pick<ClaimedJob, "id" | "jobType" | "payload" | "userId"> & { status: "queued" | "failed" }>
  >;
}

export interface WorkerOptions {
  workerId: string;
  concurrency: number;
  pollIntervalMs: number;
  heartbeatIntervalMs: number;
  staleAfterSeconds: number;
  reclaimIntervalMs: number;
}

export interface WorkerLogger {
  info(message: string): void;
  error(message: string, err?: unknown): void;
}

/** Exponential backoff: 30s, 60s, 120s ... capped at 10 minutes. */
export function retryDelaySeconds(attempts: number): number {
  return Math.min(30 * 2 ** Math.max(0, attempts - 1), 600);
}

export function errorMessageOf(err: unknown): string {
  if (err instanceof Error) return err.message || err.name;
  return String(err);
}

export function createWorker(
  store: WorkerStore,
  handlers: Record<string, JobHandler>,
  options: WorkerOptions,
  logger: WorkerLogger = { info: () => undefined, error: () => undefined },
) {
  const active = new Set<Promise<void>>();
  let running = false;
  let wakeTimer: ReturnType<typeof setTimeout> | null = null;
  let wakeResolve: (() => void) | null = null;
  let loopPromise: Promise<void> | null = null;
  let lastReclaim = 0;

  async function runJob(job: ClaimedJob): Promise<void> {
    const handler = handlers[job.jobType];
    const heartbeat = setInterval(() => {
      store.heartbeat(job.id, options.workerId).catch((err) => {
        logger.error(`heartbeat failed for job ${job.id}`, err);
      });
    }, options.heartbeatIntervalMs);
    heartbeat.unref?.();

    try {
      if (!handler) {
        throw new NonRetryableJobError(`No handler registered for job type "${job.jobType}"`);
      }
      const result = await handler.run(job, {
        progress: (value, message) => store.progress(job.id, value, message),
      });
      await store.complete(job.id, result);
      logger.info(`job ${job.id} (${job.jobType}) completed`);
    } catch (err) {
      const message = errorMessageOf(err);
      const retryAfter =
        err instanceof NonRetryableJobError ? undefined : retryDelaySeconds(job.attempts);
      const outcome = await store.fail(job.id, message, retryAfter).catch((failErr) => {
        logger.error(`could not record failure of job ${job.id}`, failErr);
        return "missing" as const;
      });
      logger.error(
        `job ${job.id} (${job.jobType}) attempt ${job.attempts}/${job.maxAttempts} failed` +
          (outcome === "queued" ? `, retrying in ${retryAfter}s` : ""),
        err,
      );
      if (outcome === "failed" && handler?.onFinalFailure) {
        await handler.onFinalFailure(job, message).catch((hookErr) => {
          logger.error(`onFinalFailure hook failed for job ${job.id}`, hookErr);
        });
      }
    } finally {
      clearInterval(heartbeat);
    }
  }

  async function reclaimIfDue(now: number): Promise<void> {
    if (now - lastReclaim < options.reclaimIntervalMs) return;
    lastReclaim = now;
    const reclaimed = await store.reclaim(options.staleAfterSeconds);
    for (const job of reclaimed) {
      logger.info(`reclaimed stale job ${job.id} (${job.jobType}) -> ${job.status}`);
      if (job.status === "failed") {
        await handlers[job.jobType]
          ?.onFinalFailure?.(job, "Worker stopped before finishing the job")
          .catch((err) => logger.error(`onFinalFailure hook failed for job ${job.id}`, err));
      }
    }
  }

  /** Fills free slots with claimed jobs. Returns how many jobs were started. */
  async function tick(now = Date.now()): Promise<number> {
    try {
      await reclaimIfDue(now);
    } catch (err) {
      logger.error("stale job reclaim failed", err);
    }

    let started = 0;
    while (active.size < options.concurrency) {
      const job = await store.claim(options.workerId);
      if (!job) break;
      started += 1;
      const p = runJob(job).finally(() => {
        active.delete(p);
        wake();
      });
      active.add(p);
    }
    return started;
  }

  function wake() {
    if (wakeTimer) clearTimeout(wakeTimer);
    wakeTimer = null;
    wakeResolve?.();
    wakeResolve = null;
  }

  function sleep(ms: number): Promise<void> {
    return new Promise((resolve) => {
      wakeResolve = resolve;
      wakeTimer = setTimeout(wake, ms);
      wakeTimer.unref?.();
    });
  }

  async function loop() {
    while (running) {
      let started = 0;
      try {
        started = await tick();
      } catch (err) {
        logger.error("job claim failed", err);
      }
      if (!running) break;
      // Busy queue: claim again right away once a slot frees up; idle queue: poll.
      if (started === 0 || active.size >= options.concurrency) {
        await sleep(options.pollIntervalMs);
      }
    }
  }

  return {
    tick,
    /** Number of jobs currently executing. */
    get activeCount() {
      return active.size;
    },
    start() {
      if (running) return;
      running = true;
      logger.info(
        `worker ${options.workerId} started (concurrency ${options.concurrency}, poll ${options.pollIntervalMs}ms)`,
      );
      loopPromise = loop();
    },
    /** Stops claiming new jobs and waits for running ones, up to timeoutMs. */
    async stop(timeoutMs = 30_000) {
      running = false;
      wake();
      await loopPromise;
      if (active.size === 0) return;
      await Promise.race([
        Promise.allSettled([...active]),
        new Promise((resolve) => setTimeout(resolve, timeoutMs).unref?.()),
      ]);
    },
  };
}
