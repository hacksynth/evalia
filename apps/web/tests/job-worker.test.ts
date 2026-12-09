import assert from "node:assert/strict";
import test from "node:test";
import {
  type ClaimedJob,
  createWorker,
  type JobHandler,
  NonRetryableJobError,
  retryDelaySeconds,
  type WorkerStore,
} from "../src/server/jobs/worker-loop.ts";

const OPTIONS = {
  workerId: "test-worker",
  concurrency: 2,
  pollIntervalMs: 10,
  heartbeatIntervalMs: 60_000,
  staleAfterSeconds: 300,
  reclaimIntervalMs: 60_000,
};

function job(id: string, overrides: Partial<ClaimedJob> = {}): ClaimedJob {
  return {
    id,
    jobType: "parse_source",
    payload: { sourceId: `src-${id}` },
    userId: "user-1",
    attempts: 1,
    maxAttempts: 3,
    ...overrides,
  };
}

function memoryStore(queue: ClaimedJob[]) {
  const events: string[] = [];
  const store: WorkerStore = {
    async claim() {
      return queue.shift() ?? null;
    },
    async complete(id) {
      events.push(`complete:${id}`);
    },
    async fail(id, message, retryAfter) {
      events.push(`fail:${id}:${message}:${retryAfter ?? "none"}`);
      return retryAfter === undefined ? "failed" : "queued";
    },
    async progress(id, value) {
      events.push(`progress:${id}:${value}`);
    },
    async heartbeat() {},
    async reclaim() {
      return [];
    },
  };
  return { store, events };
}

async function settle(worker: ReturnType<typeof createWorker>) {
  while (worker.activeCount > 0) await new Promise((r) => setTimeout(r, 1));
}

test("retry delay backs off exponentially and caps at 10 minutes", () => {
  assert.equal(retryDelaySeconds(1), 30);
  assert.equal(retryDelaySeconds(2), 60);
  assert.equal(retryDelaySeconds(3), 120);
  assert.equal(retryDelaySeconds(10), 600);
});

test("tick claims up to the concurrency limit and completes jobs", async () => {
  const { store, events } = memoryStore([job("a"), job("b"), job("c")]);
  const handler: JobHandler = {
    async run(j, ctx) {
      await ctx.progress(50);
      return { ok: j.id };
    },
  };
  const worker = createWorker(store, { parse_source: handler }, OPTIONS);
  assert.equal(await worker.tick(), 2);
  await settle(worker);
  assert.equal(await worker.tick(), 1);
  await settle(worker);
  assert.deepEqual(
    events.filter((e) => e.startsWith("complete")),
    ["complete:a", "complete:b", "complete:c"],
  );
});

test("a thrown error is retried with backoff and the final-failure hook stays quiet", async () => {
  const { store, events } = memoryStore([job("a", { attempts: 2 })]);
  let hookCalls = 0;
  const worker = createWorker(
    store,
    {
      parse_source: {
        async run() {
          throw new Error("boom");
        },
        async onFinalFailure() {
          hookCalls += 1;
        },
      },
    },
    OPTIONS,
  );
  await worker.tick();
  await settle(worker);
  assert.deepEqual(events, ["fail:a:boom:60"]);
  assert.equal(hookCalls, 0);
});

test("non-retryable errors and unknown job types fail at once and fire the hook", async () => {
  const { store, events } = memoryStore([job("a"), job("b", { jobType: "mystery" })]);
  const failed: string[] = [];
  const worker = createWorker(
    store,
    {
      parse_source: {
        async run() {
          throw new NonRetryableJobError("gone");
        },
        async onFinalFailure(j, message) {
          failed.push(`${j.id}:${message}`);
        },
      },
    },
    OPTIONS,
  );
  await worker.tick();
  await settle(worker);
  assert.ok(events.includes("fail:a:gone:none"));
  assert.ok(events.some((e) => e.startsWith("fail:b:No handler registered")));
  assert.deepEqual(failed, ["a:gone"]);
});

test("reclaimed jobs that ran out of attempts fire the final-failure hook", async () => {
  const { store } = memoryStore([]);
  store.reclaim = async () => [
    { id: "x", jobType: "parse_source", payload: {}, userId: "u", status: "failed" },
    { id: "y", jobType: "parse_source", payload: {}, userId: "u", status: "queued" },
  ];
  const failed: string[] = [];
  const worker = createWorker(
    store,
    {
      parse_source: {
        async run() {
          return undefined;
        },
        async onFinalFailure(j) {
          failed.push(j.id);
        },
      },
    },
    OPTIONS,
  );
  await worker.tick(Date.now() + 120_000);
  assert.deepEqual(failed, ["x"]);
});

test("stop waits for running jobs to finish", async () => {
  const { store, events } = memoryStore([job("a")]);
  let release: () => void = () => undefined;
  const worker = createWorker(
    store,
    {
      parse_source: {
        run: () =>
          new Promise((resolve) => {
            release = () => resolve(undefined);
          }),
      },
    },
    OPTIONS,
  );
  worker.start();
  while (worker.activeCount === 0) await new Promise((r) => setTimeout(r, 1));
  const stopped = worker.stop(5000);
  release();
  await stopped;
  assert.deepEqual(events, ["complete:a"]);
});
