import {
  type FsrsCardSnapshot,
  previewFsrsIntervals,
  schedulePracticeReview,
} from "@evalia/core/fsrs";
import { gradeObjectiveQuestion } from "@evalia/core/grader";
import { normalizeOfflineReviewBatch } from "@evalia/core/offline-sync";
import type {
  ConceptNode,
  EvaliaClient,
  EvaliaRating,
  FsrsIntervalPreviews,
  OfflineReviewSyncItem,
  OfflineReviewSyncResponse,
  PracticePromptData,
  PracticeQueueItem,
  SubjectSummary,
} from "@evalia/sdk";
import { OFFLINE_SCHEMA_SQL, type OfflineSqlDriver } from "./schema.ts";

export interface OfflineCacheStats {
  subjectCount: number;
  nodeCount: number;
  lessonCachedCount: number;
  practiceItemCount: number;
  pendingReviewCount: number;
  lastSyncedAt: string | null;
}

export interface OfflineReviewSubmission {
  item: PracticeQueueItem;
  rating: EvaliaRating;
  reviewMode?: "exact" | "variant";
  renderedPrompt?: PracticePromptData;
  userAnswer?: unknown;
  isCorrect?: boolean | null;
  durationMs?: number;
  reviewedAt?: Date;
}

export interface OfflineReviewOutcome {
  clientReviewId: string;
  updatedItem: PracticeQueueItem;
  computedIsCorrect: boolean | null;
}

function generateClientReviewId(): string {
  const cryptoObj = globalThis.crypto;
  if (cryptoObj && typeof cryptoObj.randomUUID === "function") {
    return `mob_${cryptoObj.randomUUID()}`;
  }
  const rand = Math.random().toString(36).slice(2, 12);
  return `mob_${Date.now().toString(36)}_${rand}`;
}

export function formatIntervalLabel(scheduledDays: number, rating: EvaliaRating): string {
  if (scheduledDays <= 0) {
    return rating === 1 ? "<10m" : "<1d";
  }
  if (scheduledDays < 30) {
    return `${scheduledDays}d`;
  }
  if (scheduledDays < 365) {
    return `${Math.round(scheduledDays / 30)}mo`;
  }
  return `${(scheduledDays / 365).toFixed(1)}y`;
}

export function toFsrsSnapshotFromItem(item: PracticeQueueItem): FsrsCardSnapshot {
  return {
    fsrsState: item.fsrsState,
    dueAt: new Date(item.dueAt),
    stability: item.stability,
    difficulty: item.difficulty,
    elapsedDays: item.elapsedDays,
    scheduledDays: item.scheduledDays,
    reps: item.reps,
    lapses: item.lapses,
    lastReviewAt: item.lastReviewAt ? new Date(item.lastReviewAt) : null,
  };
}

export function buildIntervalPreviewsFromSnapshot(
  snapshot: FsrsCardSnapshot,
  now: Date = new Date(),
): FsrsIntervalPreviews {
  const list = previewFsrsIntervals(snapshot, now);
  const record = {} as FsrsIntervalPreviews;
  for (const entry of list) {
    record[entry.rating] = {
      rating: entry.rating,
      dueAt: entry.dueAt.toISOString(),
      scheduledDays: entry.scheduledDays,
      label: formatIntervalLabel(entry.scheduledDays, entry.rating),
    };
  }
  return record;
}

/**
 * Evaluates objective practice items (single_choice, multiple_choice, fill_blank)
 * locally using `@evalia/core/grader` so offline practice works identically to server grading.
 */
export function gradePracticeItemLocally(
  item: Pick<PracticeQueueItem, "itemType" | "promptData">,
  userAnswer: string | string[],
  overridePrompt?: PracticePromptData,
): { isCorrect: boolean; scoreRatio: number } | null {
  const prompt = overridePrompt ?? item.promptData;
  if (
    item.itemType === "single_choice" ||
    item.itemType === "multiple_choice" ||
    item.itemType === "fill_blank"
  ) {
    const result = gradeObjectiveQuestion({
      questionType: item.itemType,
      points: 1,
      correctOptionIds: prompt.correctOptionIds,
      acceptedAnswers:
        prompt.acceptedAnswers && prompt.acceptedAnswers.length > 0
          ? prompt.acceptedAnswers
          : prompt.answer
            ? [prompt.answer]
            : [],
      userAnswer,
    });
    return {
      isCorrect: result.isCorrect,
      scoreRatio: result.scoreRatio,
    };
  }
  return null;
}

export class OfflineRepository {
  private readonly db: OfflineSqlDriver;
  private initialized = false;

  constructor(db: OfflineSqlDriver) {
    this.db = db;
  }

  async init(): Promise<void> {
    if (this.initialized) return;
    await this.db.execAsync(OFFLINE_SCHEMA_SQL);
    this.initialized = true;
  }

  // =========================================================================
  // Subjects
  // =========================================================================

  async saveSubjects(instanceId: string, subjects: SubjectSummary[]): Promise<void> {
    await this.init();
    const now = new Date().toISOString();
    await this.db.runAsync("DELETE FROM cached_subjects WHERE instance_id = ?", instanceId);
    for (const subject of subjects) {
      await this.db.runAsync(
        `INSERT OR REPLACE INTO cached_subjects (instance_id, id, json, updated_at)
         VALUES (?, ?, ?, ?)`,
        instanceId,
        subject.id,
        JSON.stringify(subject),
        now,
      );
    }
    await this.setSyncMeta(instanceId, "subjects_synced_at", now);
  }

  async getCachedSubjects(instanceId: string): Promise<SubjectSummary[]> {
    await this.init();
    const rows = await this.db.getAllAsync<{ json: string }>(
      "SELECT json FROM cached_subjects WHERE instance_id = ? ORDER BY updated_at DESC",
      instanceId,
    );
    return rows.map((row) => JSON.parse(row.json) as SubjectSummary);
  }

  // =========================================================================
  // Concept Nodes & Lessons
  // =========================================================================

  async saveSubjectNodes(
    instanceId: string,
    subjectId: string,
    nodes: ConceptNode[],
  ): Promise<void> {
    await this.init();
    const now = new Date().toISOString();
    for (const node of nodes) {
      const hasLesson = Boolean(node.lessonMarkdown && node.lessonMarkdown.trim().length > 0);
      // Preserve previously cached lessonMarkdown if incoming tree summary omitted it
      const existing = await this.db.getFirstAsync<{ json: string }>(
        "SELECT json FROM cached_nodes WHERE instance_id = ? AND id = ?",
        instanceId,
        node.id,
      );
      let merged = node;
      if (!hasLesson && existing) {
        const prev = JSON.parse(existing.json) as ConceptNode;
        if (prev.lessonMarkdown) {
          merged = {
            ...node,
            lessonMarkdown: prev.lessonMarkdown,
            sourceCitations:
              node.sourceCitations.length > 0 ? node.sourceCitations : prev.sourceCitations,
          };
        }
      }
      const cachedFlag =
        merged.lessonMarkdown && merged.lessonMarkdown.trim().length > 0 ? 1 : 0;

      await this.db.runAsync(
        `INSERT OR REPLACE INTO cached_nodes
         (instance_id, subject_id, id, json, lesson_cached, updated_at)
         VALUES (?, ?, ?, ?, ?, ?)`,
        instanceId,
        subjectId,
        node.id,
        JSON.stringify(merged),
        cachedFlag,
        now,
      );
    }
  }

  async saveNode(instanceId: string, node: ConceptNode): Promise<void> {
    await this.saveSubjectNodes(instanceId, node.subjectId, [node]);
  }

  async getCachedSubjectNodes(instanceId: string, subjectId: string): Promise<ConceptNode[]> {
    await this.init();
    const rows = await this.db.getAllAsync<{ json: string }>(
      "SELECT json FROM cached_nodes WHERE instance_id = ? AND subject_id = ?",
      instanceId,
      subjectId,
    );
    return rows
      .map((row) => JSON.parse(row.json) as ConceptNode)
      .sort((a, b) => a.depth - b.depth || a.orderIndex - b.orderIndex);
  }

  async getCachedNode(instanceId: string, nodeId: string): Promise<ConceptNode | null> {
    await this.init();
    const row = await this.db.getFirstAsync<{ json: string }>(
      "SELECT json FROM cached_nodes WHERE instance_id = ? AND id = ?",
      instanceId,
      nodeId,
    );
    return row ? (JSON.parse(row.json) as ConceptNode) : null;
  }

  // =========================================================================
  // Practice Queue & Offline FSRS Progression
  // =========================================================================

  async savePracticeQueue(
    instanceId: string,
    items: PracticeQueueItem[],
    options: { replaceScope?: { subjectId?: string; conceptNodeId?: string } } = {},
  ): Promise<void> {
    await this.init();
    const now = new Date().toISOString();

    if (options.replaceScope) {
      const { subjectId, conceptNodeId } = options.replaceScope;
      if (conceptNodeId) {
        await this.db.runAsync(
          "DELETE FROM cached_practice_items WHERE instance_id = ? AND concept_node_id = ?",
          instanceId,
          conceptNodeId,
        );
      } else if (subjectId) {
        await this.db.runAsync(
          "DELETE FROM cached_practice_items WHERE instance_id = ? AND subject_id = ?",
          instanceId,
          subjectId,
        );
      }
    }

    for (const item of items) {
      await this.db.runAsync(
        `INSERT OR REPLACE INTO cached_practice_items
         (instance_id, subject_id, concept_node_id, id, due_at, json, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?)`,
        instanceId,
        item.subjectId,
        item.conceptNodeId,
        item.id,
        item.dueAt,
        JSON.stringify(item),
        now,
      );
    }
    await this.setSyncMeta(instanceId, "practice_synced_at", now);
  }

  async getCachedPracticeQueue(
    instanceId: string,
    params: {
      subjectId?: string;
      conceptNodeId?: string;
      includeUpcoming?: boolean;
      now?: Date;
    } = {},
  ): Promise<PracticeQueueItem[]> {
    await this.init();
    const nowIso = (params.now ?? new Date()).toISOString();

    const clauses = ["instance_id = ?"];
    const args: unknown[] = [instanceId];

    if (params.subjectId) {
      clauses.push("subject_id = ?");
      args.push(params.subjectId);
    }
    if (params.conceptNodeId) {
      clauses.push("concept_node_id = ?");
      args.push(params.conceptNodeId);
    }
    if (!params.includeUpcoming) {
      clauses.push("due_at <= ?");
      args.push(nowIso);
    }

    const rows = await this.db.getAllAsync<{ json: string }>(
      `SELECT json FROM cached_practice_items WHERE ${clauses.join(" AND ")} ORDER BY due_at ASC`,
      ...args,
    );

    const now = params.now ?? new Date();
    return rows.map((row) => {
      const item = JSON.parse(row.json) as PracticeQueueItem;
      return {
        ...item,
        intervalPreviews: buildIntervalPreviewsFromSnapshot(toFsrsSnapshotFromItem(item), now),
      };
    });
  }

  async getAllCachedDueDates(instanceId: string): Promise<string[]> {
    await this.init();
    const rows = await this.db.getAllAsync<{ due_at: string }>(
      "SELECT due_at FROM cached_practice_items WHERE instance_id = ? ORDER BY due_at ASC",
      instanceId,
    );
    return rows.map((r) => r.due_at);
  }

  /**
   * Executes a complete FSRS review locally on-device while offline (or when online submit
   * fails due to a transient network outage), updates the cached card snapshot using
   * `@evalia/core/fsrs`, and enqueues an idempotent sync record in `pending_reviews`.
   */
  async recordOfflineReview(
    instanceId: string,
    input: OfflineReviewSubmission,
  ): Promise<OfflineReviewOutcome> {
    await this.init();
    const reviewedAt = input.reviewedAt ?? new Date();
    const reviewedAtIso = reviewedAt.toISOString();
    const clientReviewId = generateClientReviewId();

    let computedIsCorrect: boolean | null = input.isCorrect ?? null;
    if (
      computedIsCorrect === null &&
      (typeof input.userAnswer === "string" || Array.isArray(input.userAnswer))
    ) {
      const localGrade = gradePracticeItemLocally(
        input.item,
        input.userAnswer as string | string[],
        input.renderedPrompt,
      );
      if (localGrade) {
        computedIsCorrect = localGrade.isCorrect;
      }
    }

    const beforeSnapshot = toFsrsSnapshotFromItem(input.item);
    const nextSnapshot = schedulePracticeReview(beforeSnapshot, input.rating, reviewedAt);
    const nextPreviews = buildIntervalPreviewsFromSnapshot(nextSnapshot, reviewedAt);

    const updatedItem: PracticeQueueItem = {
      ...input.item,
      fsrsState: nextSnapshot.fsrsState,
      dueAt: nextSnapshot.dueAt.toISOString(),
      stability: nextSnapshot.stability,
      difficulty: nextSnapshot.difficulty,
      elapsedDays: nextSnapshot.elapsedDays,
      scheduledDays: nextSnapshot.scheduledDays,
      reps: nextSnapshot.reps,
      lapses: nextSnapshot.lapses,
      lastReviewAt: nextSnapshot.lastReviewAt ? nextSnapshot.lastReviewAt.toISOString() : reviewedAtIso,
      updatedAt: reviewedAtIso,
      intervalPreviews: nextPreviews,
    };

    const syncPayload: OfflineReviewSyncItem = {
      clientReviewId,
      practiceItemId: input.item.id,
      rating: input.rating,
      reviewMode: input.reviewMode ?? "exact",
      renderedPrompt: input.renderedPrompt ?? input.item.promptData,
      userAnswer: input.userAnswer ?? null,
      isCorrect: computedIsCorrect,
      durationMs: Math.max(0, Math.round(input.durationMs ?? 0)),
      reviewedAt: reviewedAtIso,
    };

    await this.db.runAsync(
      `INSERT OR REPLACE INTO cached_practice_items
       (instance_id, subject_id, concept_node_id, id, due_at, json, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
      instanceId,
      updatedItem.subjectId,
      updatedItem.conceptNodeId,
      updatedItem.id,
      updatedItem.dueAt,
      JSON.stringify(updatedItem),
      reviewedAtIso,
    );

    await this.db.runAsync(
      `INSERT INTO pending_reviews
       (client_review_id, instance_id, practice_item_id, payload_json, reviewed_at, created_at, retry_count)
       VALUES (?, ?, ?, ?, ?, ?, 0)`,
      clientReviewId,
      instanceId,
      input.item.id,
      JSON.stringify(syncPayload),
      reviewedAtIso,
      reviewedAtIso,
    );

    return {
      clientReviewId,
      updatedItem,
      computedIsCorrect,
    };
  }

  async getPendingReviews(instanceId: string): Promise<OfflineReviewSyncItem[]> {
    await this.init();
    const rows = await this.db.getAllAsync<{ payload_json: string }>(
      "SELECT payload_json FROM pending_reviews WHERE instance_id = ? ORDER BY reviewed_at ASC",
      instanceId,
    );
    return rows.map((row) => JSON.parse(row.payload_json) as OfflineReviewSyncItem);
  }

  async getPendingReviewCount(instanceId: string): Promise<number> {
    await this.init();
    const row = await this.db.getFirstAsync<{ count: number }>(
      "SELECT COUNT(*) as count FROM pending_reviews WHERE instance_id = ?",
      instanceId,
    );
    return Number(row?.count ?? 0);
  }

  /**
   * Flushes all queued offline reviews for an instance to `POST /api/practice/sync`
   * using `@evalia/core/offline-sync` deduplication + `@evalia/sdk` retry backoff.
   */
  async flushPendingReviews(
    instanceId: string,
    client: Pick<EvaliaClient, "syncOfflineReviewsWithRetry">,
  ): Promise<OfflineReviewSyncResponse> {
    await this.init();
    const rawPending = await this.getPendingReviews(instanceId);
    if (rawPending.length === 0) {
      return { ok: true, syncedIds: [], skippedIds: [], failed: [], syncedCount: 0 };
    }

    // Deduplicate and order chronologically with @evalia/core/offline-sync
    const normalizedBatch = normalizeOfflineReviewBatch(
      rawPending.map((item) => ({
        clientReviewId: item.clientReviewId,
        practiceItemId: item.practiceItemId,
        rating: item.rating,
        reviewMode: item.reviewMode ?? "exact",
        renderedPrompt: item.renderedPrompt ?? { question: "", explanation: "" },
        userAnswer: item.userAnswer ?? null,
        isCorrect: item.isCorrect ?? null,
        durationMs: item.durationMs ?? 0,
        reviewedAt: item.reviewedAt,
      })),
    );

    // Server accepts up to 200 reviews per batch
    const chunk = normalizedBatch.slice(0, 200);
    const response = await client.syncOfflineReviewsWithRetry(chunk);

    const completedIds = [...response.syncedIds, ...response.skippedIds];
    for (const id of completedIds) {
      await this.db.runAsync(
        "DELETE FROM pending_reviews WHERE client_review_id = ? AND instance_id = ?",
        id,
        instanceId,
      );
    }

    for (const fail of response.failed) {
      await this.db.runAsync(
        `UPDATE pending_reviews
         SET retry_count = retry_count + 1, last_error = ?
         WHERE client_review_id = ? AND instance_id = ?`,
        fail.error,
        fail.clientReviewId,
        instanceId,
      );
    }

    await this.setSyncMeta(instanceId, "last_review_sync_at", new Date().toISOString());
    return response;
  }

  // =========================================================================
  // Sync Meta, Stats & Cache Management
  // =========================================================================

  async setSyncMeta(instanceId: string, key: string, value: string): Promise<void> {
    await this.init();
    await this.db.runAsync(
      `INSERT OR REPLACE INTO sync_meta (instance_id, key, value, updated_at)
       VALUES (?, ?, ?, ?)`,
      instanceId,
      key,
      value,
      new Date().toISOString(),
    );
  }

  async getSyncMeta(instanceId: string, key: string): Promise<string | null> {
    await this.init();
    const row = await this.db.getFirstAsync<{ value: string }>(
      "SELECT value FROM sync_meta WHERE instance_id = ? AND key = ?",
      instanceId,
      key,
    );
    return row?.value ?? null;
  }

  async getCacheStats(instanceId: string): Promise<OfflineCacheStats> {
    await this.init();
    const subjects = await this.db.getFirstAsync<{ count: number }>(
      "SELECT COUNT(*) as count FROM cached_subjects WHERE instance_id = ?",
      instanceId,
    );
    const nodes = await this.db.getFirstAsync<{ count: number }>(
      "SELECT COUNT(*) as count FROM cached_nodes WHERE instance_id = ?",
      instanceId,
    );
    const lessons = await this.db.getFirstAsync<{ count: number }>(
      "SELECT COUNT(*) as count FROM cached_nodes WHERE instance_id = ? AND lesson_cached = 1",
      instanceId,
    );
    const cards = await this.db.getFirstAsync<{ count: number }>(
      "SELECT COUNT(*) as count FROM cached_practice_items WHERE instance_id = ?",
      instanceId,
    );
    const pending = await this.db.getFirstAsync<{ count: number }>(
      "SELECT COUNT(*) as count FROM pending_reviews WHERE instance_id = ?",
      instanceId,
    );
    const lastSyncedAt =
      (await this.getSyncMeta(instanceId, "last_review_sync_at")) ??
      (await this.getSyncMeta(instanceId, "practice_synced_at")) ??
      (await this.getSyncMeta(instanceId, "subjects_synced_at"));

    return {
      subjectCount: Number(subjects?.count ?? 0),
      nodeCount: Number(nodes?.count ?? 0),
      lessonCachedCount: Number(lessons?.count ?? 0),
      practiceItemCount: Number(cards?.count ?? 0),
      pendingReviewCount: Number(pending?.count ?? 0),
      lastSyncedAt,
    };
  }

  /**
   * Clears cached subjects, nodes, and practice cards for an instance while
   * intentionally preserving unsynced `pending_reviews` so learners never lose work.
   */
  async clearInstanceCache(
    instanceId: string,
    options: { includePendingReviews?: boolean } = {},
  ): Promise<void> {
    await this.init();
    await this.db.runAsync("DELETE FROM cached_subjects WHERE instance_id = ?", instanceId);
    await this.db.runAsync("DELETE FROM cached_nodes WHERE instance_id = ?", instanceId);
    await this.db.runAsync("DELETE FROM cached_practice_items WHERE instance_id = ?", instanceId);
    await this.db.runAsync("DELETE FROM sync_meta WHERE instance_id = ?", instanceId);
    if (options.includePendingReviews) {
      await this.db.runAsync("DELETE FROM pending_reviews WHERE instance_id = ?", instanceId);
    }
  }
}
