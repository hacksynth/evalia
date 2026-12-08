import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { describe, it } from "node:test";
import type {
  ConceptNode,
  OfflineReviewSyncItem,
  PracticeQueueItem,
  SubjectSummary,
} from "@evalia/sdk";
import {
  gradePracticeItemLocally,
  OfflineRepository,
} from "../src/offline/repository.ts";
import type { OfflineSqlDriver } from "../src/offline/schema.ts";

function createInMemorySqliteDriver(): OfflineSqlDriver {
  const db = new DatabaseSync(":memory:");
  return {
    async execAsync(source: string) {
      db.exec(source);
    },
    async runAsync(source: string, ...params: unknown[]) {
      const stmt = db.prepare(source);
      const info = stmt.run(...(params as Array<string | number | null | Uint8Array>));
      return { changes: Number(info.changes) };
    },
    async getFirstAsync<T>(source: string, ...params: unknown[]) {
      const stmt = db.prepare(source);
      const row = stmt.get(...(params as Array<string | number | null | Uint8Array>));
      return (row as T | undefined) ?? null;
    },
    async getAllAsync<T>(source: string, ...params: unknown[]) {
      const stmt = db.prepare(source);
      const rows = stmt.all(...(params as Array<string | number | null | Uint8Array>));
      return rows as T[];
    },
  };
}

function makeSubject(id: string, title: string): SubjectSummary {
  const now = new Date().toISOString();
  return {
    id,
    userId: "u1",
    title,
    description: "Test subject",
    goalPrompt: null,
    language: "en",
    embeddingModelFingerprint: null,
    archivedAt: null,
    createdAt: now,
    updatedAt: now,
    nodeCount: 2,
    sourceCount: 1,
    dueCount: 1,
    atRiskCount: 0,
    averageMastery: 0.5,
  };
}

function makeNode(id: string, subjectId: string, lessonMarkdown: string | null): ConceptNode {
  const now = new Date().toISOString();
  return {
    id,
    subjectId,
    parentId: null,
    orderIndex: 0,
    depth: 0,
    title: "Eigenvalues",
    summary: "Linear transformations",
    learningObjectives: ["Compute eigenvalues"],
    lessonMarkdown,
    lessonStatus: lessonMarkdown ? "ready" : "empty",
    sourceCitations: [],
    masteryScore: 0.4,
    masteryStatus: "learning",
    masteryUpdatedAt: now,
    createdAt: now,
    updatedAt: now,
  };
}

function makePracticeItem(overrides: Partial<PracticeQueueItem> = {}): PracticeQueueItem {
  const pastDue = new Date("2026-01-01T00:00:00.000Z").toISOString();
  return {
    id: "11111111-1111-4111-8111-111111111111",
    subjectId: "subj-1",
    conceptNodeId: "node-1",
    userId: "u1",
    itemType: "single_choice",
    promptData: {
      question: "What is 2 + 2?",
      options: [
        { id: "A", text: "3" },
        { id: "B", text: "4" },
      ],
      correctOptionIds: ["B"],
      explanation: "Basic arithmetic.",
    },
    rubric: null,
    sourceCitations: [],
    allowVariants: true,
    origin: "ai_generated",
    fsrsState: 0,
    dueAt: pastDue,
    stability: 0,
    difficulty: 0,
    elapsedDays: 0,
    scheduledDays: 0,
    reps: 0,
    lapses: 0,
    lastReviewAt: null,
    isSuspended: false,
    createdAt: pastDue,
    updatedAt: pastDue,
    conceptTitle: "Arithmetic",
    subjectTitle: "Math",
    subjectLanguage: "en",
    intervalPreviews: {
      1: { rating: 1, dueAt: pastDue, scheduledDays: 0, label: "<10m" },
      2: { rating: 2, dueAt: pastDue, scheduledDays: 0, label: "<1d" },
      3: { rating: 3, dueAt: pastDue, scheduledDays: 1, label: "1d" },
      4: { rating: 4, dueAt: pastDue, scheduledDays: 4, label: "4d" },
    },
    ...overrides,
  };
}

describe("OfflineRepository (SQLite + @evalia/core integration)", () => {
  it("isolates cached subjects and nodes per instanceId and preserves cached lessons", async () => {
    const repo = new OfflineRepository(createInMemorySqliteDriver());
    await repo.saveSubjects("inst-a", [makeSubject("s1", "Physics")]);
    await repo.saveSubjects("inst-b", [makeSubject("s2", "History")]);

    const aSubjects = await repo.getCachedSubjects("inst-a");
    const bSubjects = await repo.getCachedSubjects("inst-b");
    assert.equal(aSubjects.length, 1);
    assert.equal(aSubjects[0]?.title, "Physics");
    assert.equal(bSubjects.length, 1);
    assert.equal(bSubjects[0]?.title, "History");

    // Save node with lessonMarkdown, then save summary update without lessonMarkdown
    await repo.saveNode("inst-a", makeNode("n1", "s1", "# Full Lesson\n$E=mc^2$"));
    await repo.saveSubjectNodes("inst-a", "s1", [makeNode("n1", "s1", null)]);

    const restored = await repo.getCachedNode("inst-a", "n1");
    assert.equal(restored?.lessonMarkdown, "# Full Lesson\n$E=mc^2$");
  });

  it("grades objective items locally using @evalia/core/grader", () => {
    const item = makePracticeItem();
    assert.deepEqual(gradePracticeItemLocally(item, "B"), { isCorrect: true, scoreRatio: 1 });
    assert.deepEqual(gradePracticeItemLocally(item, "A"), { isCorrect: false, scoreRatio: 0 });

    const fillItem = makePracticeItem({
      itemType: "fill_blank",
      promptData: {
        question: "Capital of France?",
        acceptedAnswers: ["Paris"],
        explanation: "Paris is the capital.",
      },
    });
    assert.deepEqual(gradePracticeItemLocally(fillItem, "  paris "), {
      isCorrect: true,
      scoreRatio: 1,
    });
  });

  it("advances FSRS state offline, queues pending reviews, and syncs idempotently", async () => {
    const repo = new OfflineRepository(createInMemorySqliteDriver());
    const item = makePracticeItem();
    await repo.savePracticeQueue("inst-a", [item]);

    const reviewTime = new Date("2026-02-01T10:00:00.000Z");
    const outcome = await repo.recordOfflineReview("inst-a", {
      item,
      rating: 3, // Good
      userAnswer: "B",
      durationMs: 4200,
      reviewedAt: reviewTime,
    });

    assert.equal(outcome.computedIsCorrect, true);
    assert.equal(outcome.updatedItem.reps, 1);
    assert.ok(new Date(outcome.updatedItem.dueAt).getTime() > reviewTime.getTime());
    assert.equal(await repo.getPendingReviewCount("inst-a"), 1);

    // Clearing cache must preserve unsynced pending_reviews by default
    await repo.clearInstanceCache("inst-a");
    assert.equal(await repo.getPendingReviewCount("inst-a"), 1);

    const sentBatches: OfflineReviewSyncItem[][] = [];
    const syncRes = await repo.flushPendingReviews("inst-a", {
      async syncOfflineReviewsWithRetry(batch) {
        sentBatches.push(batch);
        return {
          ok: true,
          syncedIds: batch.map((b) => b.clientReviewId),
          skippedIds: [],
          failed: [],
          syncedCount: batch.length,
        };
      },
    });

    assert.equal(sentBatches.length, 1);
    assert.equal(sentBatches[0]?.[0]?.clientReviewId, outcome.clientReviewId);
    assert.equal(sentBatches[0]?.[0]?.isCorrect, true);
    assert.equal(syncRes.syncedIds.length, 1);
    assert.equal(await repo.getPendingReviewCount("inst-a"), 0);
  });
});
