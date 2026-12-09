import {
  EvaliaApiError,
  isRetryableHttpStatus,
  mapHttpStatusToErrorCode,
  normalizeApiError,
} from "./errors.ts";
import {
  type InstanceUrlValidationResult,
  validateInstanceUrl,
} from "./network-policy.ts";
import { buildClientOAuthStartUrl } from "./pkce.ts";
import type {
  AnalyticsOverviewResponse,
  BackgroundJob,
  ConceptTreeGenerationResult,
  QueuedJobResponse,
  WaitForJobOptions,
  ClientAuthSession,
  ClientBootstrapInfo,
  ClientSessionResponse,
  ConceptNode,
  EvaliaLocale,
  HealthResponse,
  ImportSourceResponse,
  OfflineReviewSyncItem,
  OfflineReviewSyncResponse,
  PairingCodeResponse,
  PdfParserMode,
  PracticeItem,
  PracticeItemType,
  PracticeQueueResponse,
  PracticeReviewPayload,
  PracticeReviewResponse,
  PracticeVariantResponse,
  QueuedSourceImportResponse,
  ShortAnswerGradingPayload,
  ShortAnswerGradingResult,
  Subject,
  SubjectDetailResponse,
  SubjectSummary,
  TutorMode,
  TutorReplyResponse,
  TutorThreadResponse,
  UploadableFile,
} from "./types.ts";

export interface EvaliaClientOptions {
  baseUrl: string;
  token?: string | null;
  clientName?: string;
  timeoutMs?: number;
  allowPublicHttp?: boolean;
  fetch?: typeof globalThis.fetch;
  onUnauthorized?: () => void;
}

export interface RetrySyncOptions {
  maxAttempts?: number;
  baseDelayMs?: number;
  maxDelayMs?: number;
  sleep?: (ms: number) => Promise<void>;
}

const DEFAULT_CLIENT_NAME = "evalia-sdk/0.3.0";
const DEFAULT_TIMEOUT_MS = 30_000;

function defaultSleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function parseRetryAfterHeader(value: string | null): number | undefined {
  if (!value) return undefined;
  const numeric = Number(value);
  if (Number.isFinite(numeric) && numeric >= 0) {
    return Math.ceil(numeric);
  }
  const timestamp = Date.parse(value);
  if (Number.isFinite(timestamp)) {
    return Math.max(1, Math.ceil((timestamp - Date.now()) / 1000));
  }
  return undefined;
}

export class EvaliaClient {
  private readonly baseUrl: string;
  private readonly urlValidation: Extract<InstanceUrlValidationResult, { ok: true }>;
  private token: string | null;
  private readonly clientName: string;
  private readonly timeoutMs: number;
  private readonly fetchImpl: typeof globalThis.fetch;
  private readonly onUnauthorized?: () => void;

  constructor(options: EvaliaClientOptions) {
    const validated = validateInstanceUrl(options.baseUrl, {
      allowPublicHttp: options.allowPublicHttp,
    });
    if (!validated.ok) {
      throw new EvaliaApiError({
        message: validated.message,
        status: 0,
        code: "insecure_url",
        retryable: false,
        details: { reason: validated.reason, policy: validated.policy },
      });
    }

    this.urlValidation = validated;
    this.baseUrl = validated.normalizedUrl;
    this.token = options.token?.trim() || null;
    this.clientName = options.clientName?.trim() || DEFAULT_CLIENT_NAME;
    this.timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS;
    this.fetchImpl = options.fetch ?? globalThis.fetch;
    this.onUnauthorized = options.onUnauthorized;
  }

  getBaseUrl(): string {
    return this.baseUrl;
  }

  getUrlValidation(): Extract<InstanceUrlValidationResult, { ok: true }> {
    return this.urlValidation;
  }

  getToken(): string | null {
    return this.token;
  }

  setToken(token: string | null): void {
    this.token = token?.trim() || null;
  }

  private async requestRaw(
    path: string,
    init: {
      method?: string;
      body?: unknown;
      formData?: FormData;
      headers?: Record<string, string>;
      timeoutMs?: number;
      skipAuth?: boolean;
      signal?: AbortSignal;
    } = {},
  ): Promise<Response> {
    const url = `${this.baseUrl}${path.startsWith("/") ? path : `/${path}`}`;
    const headers = new Headers(init.headers);
    headers.set("Accept", "application/json");
    headers.set("X-Evalia-Client", this.clientName);

    if (!init.skipAuth && this.token) {
      headers.set("Authorization", `Bearer ${this.token}`);
    }

    let requestBody: BodyInit | undefined;
    if (init.formData) {
      requestBody = init.formData;
    } else if (init.body !== undefined) {
      headers.set("Content-Type", "application/json");
      requestBody = JSON.stringify(init.body);
    }

    const controller = new AbortController();
    const timeoutMs = init.timeoutMs ?? this.timeoutMs;
    const timer = timeoutMs > 0 ? setTimeout(() => controller.abort(), timeoutMs) : null;

    const onExternalAbort = () => controller.abort();
    if (init.signal) {
      if (init.signal.aborted) {
        controller.abort();
      } else {
        init.signal.addEventListener("abort", onExternalAbort, { once: true });
      }
    }

    try {
      const response = await this.fetchImpl(url, {
        method: init.method ?? "GET",
        headers,
        body: requestBody,
        signal: controller.signal,
      });

      if (!response.ok) {
        const text = await response.text().catch(() => "");
        let parsedJson: Record<string, unknown> | null = null;
        try {
          parsedJson = text ? (JSON.parse(text) as Record<string, unknown>) : null;
        } catch {
          parsedJson = null;
        }

        const errorMessage =
          (typeof parsedJson?.error === "string" && parsedJson.error) ||
          (typeof parsedJson?.message === "string" && parsedJson.message) ||
          text.trim() ||
          `HTTP ${response.status} ${response.statusText}`;

        const retryAfterSeconds =
          typeof parsedJson?.retryAfterSeconds === "number"
            ? parsedJson.retryAfterSeconds
            : parseRetryAfterHeader(response.headers.get("retry-after"));

        const apiErr = new EvaliaApiError({
          message: errorMessage,
          status: response.status,
          code: mapHttpStatusToErrorCode(response.status),
          retryable: isRetryableHttpStatus(response.status),
          retryAfterSeconds,
          details: parsedJson?.details,
        });

        if (response.status === 401 && !init.skipAuth) {
          this.onUnauthorized?.();
        }
        throw apiErr;
      }

      return response;
    } catch (err) {
      throw normalizeApiError(err);
    } finally {
      if (timer) clearTimeout(timer);
      if (init.signal) {
        init.signal.removeEventListener("abort", onExternalAbort);
      }
    }
  }

  private async requestJson<T>(
    path: string,
    init?: Parameters<EvaliaClient["requestRaw"]>[1],
  ): Promise<T> {
    const response = await this.requestRaw(path, init);
    if (response.status === 204) {
      return undefined as T;
    }
    return (await response.json()) as T;
  }

  // ===========================================================================
  // 1. Instance Discovery, Authentication & Pairing
  // ===========================================================================

  async health(signal?: AbortSignal): Promise<HealthResponse> {
    return this.requestJson<HealthResponse>("/api/health", { skipAuth: true, signal });
  }

  async bootstrap(signal?: AbortSignal): Promise<ClientBootstrapInfo> {
    return this.requestJson<ClientBootstrapInfo>("/api/client/bootstrap", {
      skipAuth: true,
      signal,
    });
  }

  async getSession(signal?: AbortSignal): Promise<ClientSessionResponse> {
    return this.requestJson<ClientSessionResponse>("/api/client/session", { signal });
  }

  async signInWithEmail(input: {
    email: string;
    password: string;
  }): Promise<ClientAuthSession> {
    const response = await this.requestRaw("/api/auth/sign-in/email", {
      method: "POST",
      skipAuth: true,
      body: {
        email: input.email.trim(),
        password: input.password,
      },
    });
    const data = (await response.json()) as {
      token?: string;
      user?: {
        id: string;
        name: string;
        email: string;
        role?: "admin" | "user";
        locale?: EvaliaLocale;
      };
    };

    const token = response.headers.get("set-auth-token")?.trim() || data.token?.trim() || "";
    if (!token) {
      throw new EvaliaApiError({
        message: "Server did not return a bearer session token.",
        status: 502,
        code: "server_error",
        retryable: false,
      });
    }

    this.setToken(token);
    const session = await this.getSession();
    return {
      token,
      user: session.user,
    };
  }

  async signUpWithEmail(input: {
    name: string;
    email: string;
    password: string;
  }): Promise<ClientAuthSession> {
    const response = await this.requestRaw("/api/auth/sign-up/email", {
      method: "POST",
      skipAuth: true,
      body: {
        name: input.name.trim(),
        email: input.email.trim(),
        password: input.password,
      },
    });
    const data = (await response.json()) as { token?: string };

    const token = response.headers.get("set-auth-token")?.trim() || data.token?.trim() || "";
    if (!token) {
      throw new EvaliaApiError({
        message: "Server did not return a bearer session token after registration.",
        status: 502,
        code: "server_error",
        retryable: false,
      });
    }

    this.setToken(token);
    const session = await this.getSession();
    return {
      token,
      user: session.user,
    };
  }

  async signOut(): Promise<void> {
    try {
      await this.requestRaw("/api/auth/sign-out", {
        method: "POST",
        body: {},
      });
    } finally {
      this.setToken(null);
    }
  }

  buildOAuthStartUrl(params: {
    provider: string;
    state: string;
    codeChallenge: string;
    redirectUri?: string;
  }): string {
    return buildClientOAuthStartUrl(this.baseUrl, params);
  }

  async exchangeOAuthCode(input: {
    code: string;
    codeVerifier: string;
    deviceName?: string;
  }): Promise<ClientAuthSession> {
    const session = await this.requestJson<ClientAuthSession>("/api/client/auth/exchange", {
      method: "POST",
      skipAuth: true,
      body: input,
    });
    this.setToken(session.token);
    return session;
  }

  async createPairingCode(input?: { deviceLabel?: string }): Promise<PairingCodeResponse> {
    return this.requestJson<PairingCodeResponse>("/api/client/pairing", {
      method: "POST",
      body: input ?? {},
    });
  }

  async redeemPairingCode(input: {
    code: string;
    deviceName?: string;
  }): Promise<ClientAuthSession> {
    const session = await this.requestJson<ClientAuthSession>("/api/client/pairing/redeem", {
      method: "POST",
      skipAuth: true,
      body: input,
    });
    this.setToken(session.token);
    return session;
  }

  // ===========================================================================
  // 2. Subjects & Knowledge Concept Tree
  // ===========================================================================

  async listSubjects(signal?: AbortSignal): Promise<SubjectSummary[]> {
    const res = await this.requestJson<{ subjects: SubjectSummary[] }>("/api/subjects", { signal });
    return res.subjects;
  }

  async createSubject(input: {
    title: string;
    description?: string;
    goalPrompt?: string;
    language?: EvaliaLocale;
  }): Promise<Subject> {
    const res = await this.requestJson<{ subject: Subject }>("/api/subjects", {
      method: "POST",
      body: input,
    });
    return res.subject;
  }

  async getSubject(subjectId: string, signal?: AbortSignal): Promise<SubjectDetailResponse> {
    return this.requestJson<SubjectDetailResponse>(
      `/api/subjects/${encodeURIComponent(subjectId)}`,
      { signal },
    );
  }

  async updateSubject(
    subjectId: string,
    input: {
      title?: string;
      description?: string | null;
      goalPrompt?: string | null;
      language?: EvaliaLocale;
    },
  ): Promise<Subject> {
    const res = await this.requestJson<{ subject: Subject }>(
      `/api/subjects/${encodeURIComponent(subjectId)}`,
      {
        method: "PATCH",
        body: input,
      },
    );
    return res.subject;
  }

  async deleteSubject(subjectId: string): Promise<{ ok: true }> {
    return this.requestJson<{ ok: true }>(`/api/subjects/${encodeURIComponent(subjectId)}`, {
      method: "DELETE",
    });
  }

  async createConceptNode(
    subjectId: string,
    input: {
      title: string;
      summary?: string;
      parentId?: string | null;
      learningObjectives?: string[];
    },
  ): Promise<ConceptNode> {
    const res = await this.requestJson<{ node: ConceptNode }>(
      `/api/subjects/${encodeURIComponent(subjectId)}/nodes`,
      {
        method: "POST",
        body: input,
      },
    );
    return res.node;
  }

  async generateConceptTree(
    subjectId: string,
    options?: { replaceExisting?: boolean; goalOverride?: string },
  ): Promise<{ insertedCount: number; nodes: ConceptNode[] }> {
    return this.requestJson<{ insertedCount: number; nodes: ConceptNode[] }>(
      `/api/subjects/${encodeURIComponent(subjectId)}/tree/generate`,
      {
        method: "POST",
        body: options ?? {},
        timeoutMs: 120_000,
      },
    );
  }

  /**
   * Asks the server to generate the tree on its background worker. Returns `{ job }` (HTTP 202) when it
   * was queued; servers without the worker answer with the finished result instead.
   */
  async queueConceptTreeGeneration(
    subjectId: string,
    options?: { replaceExisting?: boolean; goalOverride?: string },
  ): Promise<QueuedJobResponse | ConceptTreeGenerationResult> {
    return this.requestJson<QueuedJobResponse | ConceptTreeGenerationResult>(
      `/api/subjects/${encodeURIComponent(subjectId)}/tree/generate`,
      {
        method: "POST",
        body: options ?? {},
        headers: { Prefer: "respond-async" },
        timeoutMs: 120_000,
      },
    );
  }

  /**
   * Generates the concept tree, using the background worker when the server has one, and resolves once
   * the tree is written. Throws if the job fails.
   */
  async runConceptTreeGeneration(
    subjectId: string,
    options?: { replaceExisting?: boolean; goalOverride?: string },
    wait: WaitForJobOptions = {},
  ): Promise<ConceptTreeGenerationResult> {
    const res = await this.queueConceptTreeGeneration(subjectId, options);
    if (!isQueuedJobResponse(res)) return res;
    const job = await this.waitForJobSuccess(res.job.id, wait);
    const result = job.result ?? {};
    return {
      insertedCount: Number(result.insertedCount ?? 0),
      nodeCount: typeof result.nodeCount === "number" ? result.nodeCount : undefined,
    };
  }

  // ===========================================================================
  // 3. Sources & Quick Capture Imports
  // ===========================================================================

  async importSourceUrl(
    subjectId: string,
    input: { url: string; title?: string },
  ): Promise<ImportSourceResponse> {
    return this.requestJson<ImportSourceResponse>(
      `/api/subjects/${encodeURIComponent(subjectId)}/sources`,
      {
        method: "POST",
        body: input,
        timeoutMs: 120_000,
      },
    );
  }

  async importSourceText(
    subjectId: string,
    input: { text: string; title?: string },
  ): Promise<ImportSourceResponse> {
    return this.requestJson<ImportSourceResponse>(
      `/api/subjects/${encodeURIComponent(subjectId)}/sources`,
      {
        method: "POST",
        body: input,
        timeoutMs: 120_000,
      },
    );
  }

  /**
   * Queues a URL or pasted-text import for the server's background worker and returns at once.
   * Poll `getJob(job.id)` (or `waitForJob`) until it completes. Servers without the background job worker
   * ignore the preference and answer with the finished import instead (no `job` field).
   */
  async queueSourceImport(
    subjectId: string,
    input: { url: string; title?: string } | { text: string; title?: string },
  ): Promise<QueuedSourceImportResponse | ImportSourceResponse> {
    return this.requestJson<QueuedSourceImportResponse | ImportSourceResponse>(
      `/api/subjects/${encodeURIComponent(subjectId)}/sources`,
      {
        method: "POST",
        body: input,
        headers: { Prefer: "respond-async" },
        timeoutMs: 120_000,
      },
    );
  }

  /** Same as `uploadSourceFile`, but asks the server to parse the file on its background worker. */
  async queueSourceUpload(
    subjectId: string,
    input: {
      file: UploadableFile;
      filename?: string;
      title?: string;
      parserMode?: PdfParserMode;
    },
  ): Promise<QueuedSourceImportResponse | ImportSourceResponse> {
    return this.requestJson<QueuedSourceImportResponse | ImportSourceResponse>(
      `/api/subjects/${encodeURIComponent(subjectId)}/sources`,
      {
        method: "POST",
        formData: buildSourceFormData(input),
        headers: { Prefer: "respond-async" },
        timeoutMs: 180_000,
      },
    );
  }

  /**
   * Imports a URL, pasted text, or file, using the background worker when the server has one, and resolves
   * with the finished import. Throws if parsing fails.
   */
  async importSource(
    subjectId: string,
    input:
      | { url: string; title?: string }
      | { text: string; title?: string }
      | { file: UploadableFile; filename?: string; title?: string; parserMode?: PdfParserMode },
    wait: WaitForJobOptions = {},
  ): Promise<ImportSourceResponse> {
    const res =
      "file" in input
        ? await this.queueSourceUpload(subjectId, input)
        : await this.queueSourceImport(subjectId, input);
    return this.finishSourceImport(res, wait);
  }

  /**
   * Turns a queued import (HTTP 202) into the finished import by waiting for its job. A response that is
   * already finished is returned as is.
   */
  async finishSourceImport(
    res: QueuedSourceImportResponse | ImportSourceResponse,
    wait: WaitForJobOptions = {},
  ): Promise<ImportSourceResponse> {
    if (!isQueuedJobResponse(res)) return res;
    const job = await this.waitForJobSuccess(res.job.id, wait);
    const result = job.result ?? {};
    return {
      source: { ...res.source, parseStatus: "ready" },
      parserId: typeof result.parserId === "string" ? result.parserId : (res.source.parserId ?? "auto"),
      chunkCount: Number(result.chunkCount ?? 0),
      embeddedCount: Number(result.embeddedCount ?? 0),
    };
  }

  /** Waits for a job and throws an `EvaliaApiError` carrying the job's error when it does not complete. */
  async waitForJobSuccess(jobId: string, wait: WaitForJobOptions = {}): Promise<BackgroundJob> {
    const job = await this.waitForJob(jobId, wait);
    if (job.status !== "completed") {
      throw new EvaliaApiError({
        message: job.errorMessage || `Job ${job.status}`,
        status: 0,
        code: "server_error",
        retryable: false,
        details: job,
      });
    }
    return job;
  }

  async getJob(jobId: string, signal?: AbortSignal): Promise<BackgroundJob> {
    const data = await this.requestJson<{ job: BackgroundJob }>(
      `/api/jobs/${encodeURIComponent(jobId)}`,
      { signal },
    );
    return data.job;
  }

  /** Polls a background job until it completes, fails, or is cancelled. */
  async waitForJob(jobId: string, options: WaitForJobOptions = {}): Promise<BackgroundJob> {
    const intervalMs = options.intervalMs ?? 2000;
    const deadline = Date.now() + (options.timeoutMs ?? 15 * 60_000);
    for (;;) {
      const job = await this.getJob(jobId, options.signal);
      options.onProgress?.(job);
      if (job.status === "completed" || job.status === "failed" || job.status === "cancelled") {
        return job;
      }
      if (Date.now() + intervalMs > deadline) {
        throw new EvaliaApiError({
          message: `Job ${jobId} did not finish in time`,
          status: 0,
          code: "timeout",
          retryable: true,
        });
      }
      await new Promise((resolve) => setTimeout(resolve, intervalMs));
      if (options.signal?.aborted) throw normalizeApiError(options.signal.reason);
    }
  }

  async uploadSourceFile(
    subjectId: string,
    input: {
      file: UploadableFile;
      filename?: string;
      title?: string;
      parserMode?: PdfParserMode;
    },
  ): Promise<ImportSourceResponse> {
    return this.requestJson<ImportSourceResponse>(
      `/api/subjects/${encodeURIComponent(subjectId)}/sources`,
      {
        method: "POST",
        formData: buildSourceFormData(input),
        timeoutMs: 180_000,
      },
    );
  }

  async deleteSource(subjectId: string, sourceId: string): Promise<{ ok: true }> {
    const params = new URLSearchParams({ sourceId });
    return this.requestJson<{ ok: true }>(
      `/api/subjects/${encodeURIComponent(subjectId)}/sources?${params.toString()}`,
      {
        method: "DELETE",
      },
    );
  }

  // ===========================================================================
  // 4. Concept Nodes, Lessons & AI Tutor
  // ===========================================================================

  async getNode(
    nodeId: string,
    signal?: AbortSignal,
  ): Promise<{ node: ConceptNode; practiceItems: PracticeItem[] }> {
    return this.requestJson<{ node: ConceptNode; practiceItems: PracticeItem[] }>(
      `/api/nodes/${encodeURIComponent(nodeId)}`,
      { signal },
    );
  }

  async updateNode(
    nodeId: string,
    input: {
      title?: string;
      summary?: string | null;
      lessonMarkdown?: string | null;
      learningObjectives?: string[];
    },
  ): Promise<ConceptNode> {
    const res = await this.requestJson<{ node: ConceptNode }>(
      `/api/nodes/${encodeURIComponent(nodeId)}`,
      {
        method: "PATCH",
        body: input,
      },
    );
    return res.node;
  }

  async deleteNode(nodeId: string): Promise<{ ok: true }> {
    return this.requestJson<{ ok: true }>(`/api/nodes/${encodeURIComponent(nodeId)}`, {
      method: "DELETE",
    });
  }

  async generateLesson(nodeId: string): Promise<ConceptNode> {
    const res = await this.requestJson<{ node: ConceptNode }>(
      `/api/nodes/${encodeURIComponent(nodeId)}/lesson/generate`,
      {
        method: "POST",
        timeoutMs: 120_000,
      },
    );
    return res.node;
  }

  async generatePracticeItems(
    nodeId: string,
    options?: { count?: number; itemTypes?: PracticeItemType[] },
  ): Promise<PracticeItem[]> {
    const res = await this.requestJson<{ items: PracticeItem[] }>(
      `/api/nodes/${encodeURIComponent(nodeId)}/practice/generate`,
      {
        method: "POST",
        body: options ?? {},
        timeoutMs: 120_000,
      },
    );
    return res.items;
  }

  async getTutorThread(nodeId: string, signal?: AbortSignal): Promise<TutorThreadResponse> {
    return this.requestJson<TutorThreadResponse>(
      `/api/nodes/${encodeURIComponent(nodeId)}/tutor`,
      { signal },
    );
  }

  async sendTutorMessage(
    nodeId: string,
    input: { message: string; mode?: TutorMode; selectedExcerpt?: string },
  ): Promise<TutorReplyResponse> {
    return this.requestJson<TutorReplyResponse>(
      `/api/nodes/${encodeURIComponent(nodeId)}/tutor`,
      {
        method: "POST",
        body: input,
        timeoutMs: 90_000,
      },
    );
  }

  async convertTutorExcerptToCard(
    nodeId: string,
    input: { excerpt: string; preferredType?: PracticeItemType },
  ): Promise<PracticeItem> {
    const res = await this.requestJson<{ item: PracticeItem }>(
      `/api/nodes/${encodeURIComponent(nodeId)}/tutor/convert-card`,
      {
        method: "POST",
        body: input,
        timeoutMs: 90_000,
      },
    );
    return res.item;
  }

  // ===========================================================================
  // 5. FSRS Spaced Practice & Offline Sync
  // ===========================================================================

  async getPracticeQueue(
    params?: {
      subjectId?: string;
      conceptNodeId?: string;
      includeUpcoming?: boolean;
    },
    signal?: AbortSignal,
  ): Promise<PracticeQueueResponse> {
    const query = new URLSearchParams();
    if (params?.subjectId) query.set("subjectId", params.subjectId);
    if (params?.conceptNodeId) query.set("conceptNodeId", params.conceptNodeId);
    if (params?.includeUpcoming) query.set("includeUpcoming", "true");
    const suffix = query.size > 0 ? `?${query.toString()}` : "";
    return this.requestJson<PracticeQueueResponse>(`/api/practice/queue${suffix}`, { signal });
  }

  async submitPracticeReview(
    itemId: string,
    payload: PracticeReviewPayload,
  ): Promise<PracticeReviewResponse> {
    return this.requestJson<PracticeReviewResponse>(
      `/api/practice/${encodeURIComponent(itemId)}/review`,
      {
        method: "POST",
        body: payload,
      },
    );
  }

  async generatePracticeVariant(itemId: string): Promise<PracticeVariantResponse> {
    return this.requestJson<PracticeVariantResponse>(
      `/api/practice/${encodeURIComponent(itemId)}/variant`,
      {
        method: "POST",
        timeoutMs: 90_000,
      },
    );
  }

  async gradeShortAnswer(
    itemId: string,
    payload: ShortAnswerGradingPayload,
  ): Promise<ShortAnswerGradingResult> {
    const res = await this.requestJson<{ grading: ShortAnswerGradingResult }>(
      `/api/practice/${encodeURIComponent(itemId)}/grade-short-answer`,
      {
        method: "POST",
        body: payload,
        timeoutMs: 90_000,
      },
    );
    return res.grading;
  }

  async syncOfflineReviews(reviews: OfflineReviewSyncItem[]): Promise<OfflineReviewSyncResponse> {
    if (reviews.length === 0) {
      return { ok: true, syncedIds: [], skippedIds: [], failed: [], syncedCount: 0 };
    }
    return this.requestJson<OfflineReviewSyncResponse>("/api/practice/sync", {
      method: "POST",
      body: { reviews },
      timeoutMs: 60_000,
    });
  }

  /**
   * Idempotently retries offline review batch sync on transient network/5xx/429 errors
   * using exponential backoff. Non-retryable 4xx errors fail immediately.
   */
  async syncOfflineReviewsWithRetry(
    reviews: OfflineReviewSyncItem[],
    options: RetrySyncOptions = {},
  ): Promise<OfflineReviewSyncResponse> {
    if (reviews.length === 0) {
      return { ok: true, syncedIds: [], skippedIds: [], failed: [], syncedCount: 0 };
    }

    const maxAttempts = Math.max(1, options.maxAttempts ?? 3);
    const baseDelayMs = Math.max(0, options.baseDelayMs ?? 500);
    const maxDelayMs = Math.max(baseDelayMs, options.maxDelayMs ?? 10_000);
    const sleep = options.sleep ?? defaultSleep;

    let lastError: EvaliaApiError | null = null;
    for (let attempt = 1; attempt <= maxAttempts; attempt++) {
      try {
        return await this.syncOfflineReviews(reviews);
      } catch (err) {
        const normalized = normalizeApiError(err);
        lastError = normalized;
        if (!normalized.retryable || attempt >= maxAttempts) {
          throw normalized;
        }
        const retryAfterMs =
          normalized.retryAfterSeconds !== undefined
            ? normalized.retryAfterSeconds * 1000
            : baseDelayMs * 2 ** (attempt - 1);
        await sleep(Math.min(maxDelayMs, retryAfterMs));
      }
    }

    throw lastError!;
  }

  // ===========================================================================
  // 6. Learning Analytics
  // ===========================================================================

  async getAnalytics(
    subjectId?: string,
    signal?: AbortSignal,
  ): Promise<AnalyticsOverviewResponse> {
    const suffix = subjectId ? `?subjectId=${encodeURIComponent(subjectId)}` : "";
    return this.requestJson<AnalyticsOverviewResponse>(`/api/analytics${suffix}`, { signal });
  }
}

/** True for an HTTP 202 body that says the work was queued as a background job. */
export function isQueuedJobResponse<T extends object>(
  res: T | QueuedJobResponse,
): res is Extract<T, QueuedJobResponse> | QueuedJobResponse {
  const job = (res as { job?: unknown }).job;
  return typeof job === "object" && job !== null && typeof (job as { id?: unknown }).id === "string";
}

function buildSourceFormData(input: {
  file: UploadableFile;
  filename?: string;
  title?: string;
  parserMode?: PdfParserMode;
}): FormData {
  const formData = new FormData();
  if (typeof Blob !== "undefined" && input.file instanceof Blob) {
    formData.append("file", input.file, input.filename ?? "upload");
  } else {
    // React Native FormData accepts `{ uri, name, type }` file descriptors
    formData.append("file", input.file as unknown as Blob);
  }
  if (input.title?.trim()) {
    formData.append("title", input.title.trim());
  }
  if (input.parserMode) {
    formData.append("parserMode", input.parserMode);
  }
  return formData;
}
