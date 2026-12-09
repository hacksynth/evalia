export type EvaliaLocale = "en" | "zh-CN";
export type EvaliaUserRole = "admin" | "user";
export type EvaliaAuthMode = "standard" | "local_single_user";
export type OAuthProviderId = "github" | "google";
export type OidcProviderPreset =
  | "oidc_generic"
  | "keycloak"
  | "microsoft_entra"
  | "okta"
  | "auth0"
  | "authentik"
  | "casdoor";

export type MasteryStatus = "unstarted" | "learning" | "practicing" | "mastered" | "at_risk";
export type LessonStatus = "empty" | "generating" | "ready";
export type SourceType = "pdf" | "markdown" | "txt" | "url" | "image";
export type ParseStatus = "pending" | "processing" | "ready" | "failed";
export type PdfParserMode = "auto" | "builtin-pdf" | "vision-pdf" | "external-http";
export type TutorMode = "socratic" | "feynman" | "qa";
export type PracticeItemType =
  | "flashcard"
  | "single_choice"
  | "multiple_choice"
  | "fill_blank"
  | "short_answer";
export type PracticeOrigin =
  | "ai_generated"
  | "tutor_converted"
  | "exam_mistake"
  | "manual"
  | "imported";
export type EvaliaRating = 1 | 2 | 3 | 4;

// =============================================================================
// Multi-Instance & Auth Types
// =============================================================================

export interface EvaliaInstanceProfile {
  id: string;
  name: string;
  serverUrl: string;
  insecureLan: boolean;
  version?: string;
  authMode?: EvaliaAuthMode;
  lastConnectedAt?: string;
}

export interface HealthResponse {
  status: "ok" | "degraded";
  service: string;
  version: string;
  timestamp: string;
}

export interface SsoProviderInfo {
  providerId: string;
  name: string;
  preset: OidcProviderPreset;
}

export interface ClientBootstrapInfo {
  service: "evalia";
  version: string;
  protocolVersion: number;
  authMode: EvaliaAuthMode;
  signupAllowed: boolean;
  oauthProviders: OAuthProviderId[];
  ssoProviders: SsoProviderInfo[];
  pairingEnabled: boolean;
}

export interface ClientUser {
  id: string;
  name: string;
  email: string;
  role: EvaliaUserRole;
  locale: EvaliaLocale;
  isLocalSingleUser: boolean;
}

export interface ClientAuthSession {
  token: string;
  expiresAt?: string;
  user: ClientUser;
}

export interface ClientSessionResponse {
  authenticated: true;
  user: ClientUser;
  instance: {
    service: string;
    version: string;
    protocolVersion: number;
    authMode: EvaliaAuthMode;
  };
}

export interface PairingCodeResponse {
  code: string;
  formattedCode: string;
  pairingUri: string;
  serverUrl: string;
  expiresAt: string;
  ttlSeconds: number;
}

// =============================================================================
// Domain Models
// =============================================================================

export interface SourceCitation {
  chunkId: string;
  sourceId: string;
  sourceTitle: string;
  pageNumber?: number;
  headingPath?: string[];
  excerpt: string;
}

export interface RubricCriterion {
  id: string;
  criterion: string;
  weight: number;
  expectedKeyPoints: string[];
}

export interface PracticePromptData {
  question: string;
  options?: Array<{ id: string; text: string }>;
  correctOptionIds?: string[];
  answer?: string;
  acceptedAnswers?: string[];
  explanation: string;
  hints?: string[];
}

export interface Subject {
  id: string;
  userId: string;
  title: string;
  description: string | null;
  goalPrompt: string | null;
  language: EvaliaLocale;
  embeddingModelFingerprint: string | null;
  archivedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface SubjectSummary extends Subject {
  nodeCount: number;
  sourceCount: number;
  dueCount: number;
  atRiskCount: number;
  averageMastery: number;
}

export interface SourceDocument {
  id: string;
  subjectId: string;
  userId: string;
  sourceType: SourceType;
  title: string;
  originalFilename: string | null;
  sourceUrl: string | null;
  storageKey: string | null;
  mimeType: string | null;
  byteSize: number | null;
  contentHash: string | null;
  parserId: string | null;
  parseStatus: ParseStatus;
  parseError: string | null;
  pageCount: number | null;
  createdAt: string;
  updatedAt: string;
}

export interface ConceptNode {
  id: string;
  subjectId: string;
  parentId: string | null;
  orderIndex: number;
  depth: number;
  title: string;
  summary: string | null;
  learningObjectives: string[];
  lessonMarkdown: string | null;
  lessonStatus: LessonStatus;
  sourceCitations: SourceCitation[];
  masteryScore: number;
  masteryStatus: MasteryStatus;
  masteryUpdatedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface SubjectDetailResponse {
  subject: Subject;
  nodes: ConceptNode[];
  sources: SourceDocument[];
  practiceStats: {
    total: number;
    due: number;
  };
}

export interface ImportSourceResponse {
  source: SourceDocument;
  parserId: string;
  chunkCount: number;
  embeddedCount: number;
}

export type BackgroundJobStatus = "queued" | "running" | "completed" | "failed" | "cancelled";

/** Returned with HTTP 202 when a source import was queued (`async: true`). */
export interface QueuedSourceImportResponse {
  source: SourceDocument;
  job: { id: string; status: BackgroundJobStatus };
}

/** Returned with HTTP 202 by any endpoint that queued its work on the background job worker. */
export interface QueuedJobResponse {
  job: { id: string; status: BackgroundJobStatus };
}

export interface ConceptTreeGenerationResult {
  insertedCount: number;
  /** Present on synchronous responses. */
  nodes?: ConceptNode[];
  /** Present when the tree was generated by a background job. */
  nodeCount?: number;
}

export interface WaitForJobOptions {
  intervalMs?: number;
  timeoutMs?: number;
  signal?: AbortSignal;
  onProgress?: (job: BackgroundJob) => void;
}

export interface BackgroundJob {
  id: string;
  jobType: string;
  status: BackgroundJobStatus;
  progress: number;
  progressMessage: string | null;
  attempts: number;
  maxAttempts: number;
  result: Record<string, unknown> | null;
  errorMessage: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface TutorThread {
  id: string;
  subjectId: string;
  conceptNodeId: string | null;
  userId: string;
  mode: TutorMode;
  title: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface TutorMessage {
  id: string;
  threadId: string;
  role: "user" | "assistant" | "system";
  content: string;
  selectedExcerpt: string | null;
  citations: SourceCitation[];
  createdAt: string;
}

export interface TutorThreadResponse {
  thread: TutorThread | null;
  messages: TutorMessage[];
}

export interface TutorReplyResponse {
  threadId: string;
  userMessage: TutorMessage;
  assistantMessage: TutorMessage;
}

export interface PracticeItem {
  id: string;
  subjectId: string;
  conceptNodeId: string;
  userId: string;
  itemType: PracticeItemType;
  promptData: PracticePromptData;
  rubric: RubricCriterion[] | null;
  sourceCitations: SourceCitation[];
  allowVariants: boolean;
  origin: PracticeOrigin;
  fsrsState: number;
  dueAt: string;
  stability: number;
  difficulty: number;
  elapsedDays: number;
  scheduledDays: number;
  reps: number;
  lapses: number;
  lastReviewAt: string | null;
  isSuspended: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface FsrsIntervalPreviewEntry {
  rating: EvaliaRating;
  dueAt: string;
  scheduledDays: number;
  label: string;
}

export type FsrsIntervalPreviews = Record<EvaliaRating, FsrsIntervalPreviewEntry>;

export interface PracticeQueueItem extends PracticeItem {
  conceptTitle: string;
  subjectTitle: string;
  subjectLanguage: EvaliaLocale;
  intervalPreviews: FsrsIntervalPreviews;
}

export interface PracticeQueueResponse {
  queue: PracticeQueueItem[];
  totalDue: number;
}

export interface PracticeReviewPayload {
  rating: EvaliaRating;
  reviewMode?: "exact" | "variant";
  renderedPrompt?: PracticePromptData;
  userAnswer?: unknown;
  isCorrect?: boolean | null;
  aiScore?: number | null;
  aiFeedback?: unknown;
  durationMs?: number;
}

export interface PracticeReviewResponse {
  item: PracticeItem;
  nodeMastery: {
    score: number;
    status: MasteryStatus;
  } | null;
}

export interface PracticeVariantResponse {
  variant: {
    itemType: PracticeItemType;
    promptData: PracticePromptData;
    rubric: RubricCriterion[] | null;
  };
}

export interface ShortAnswerGradingPayload {
  userAnswer: string;
  overrideQuestion?: string;
  overrideReferenceAnswer?: string;
  overrideRubric?: RubricCriterion[];
}

export interface ShortAnswerGradingResult {
  scoreRatio: number;
  earnedPoints?: number;
  maxPoints?: number;
  overallFeedback: string;
  criterionResults?: Array<{
    criterionId: string;
    earned: number;
    max: number;
    comment: string;
  }>;
  missingKeyPoints?: string[];
  suggestedRating?: EvaliaRating;
}

export interface OfflineReviewSyncItem {
  clientReviewId: string;
  practiceItemId: string;
  rating: EvaliaRating;
  reviewMode?: "exact" | "variant";
  renderedPrompt?: PracticePromptData;
  userAnswer?: unknown;
  isCorrect?: boolean | null;
  durationMs?: number;
  reviewedAt: string;
}

export interface OfflineReviewSyncResponse {
  ok?: boolean;
  syncedIds: string[];
  skippedIds: string[];
  failed: Array<{ clientReviewId: string; error: string }>;
  syncedCount?: number;
  affectedSubjects?: number;
}

export interface AnalyticsOverviewResponse {
  selectedSubjectId: string | null;
  subjects: Array<{ id: string; title: string; language: EvaliaLocale }>;
  summary: {
    totalCards: number;
    reviewedCards: number;
    dueToday: number;
    currentAvgRetrievability: number;
    retentionRate30d: number;
    currentStreakDays: number;
    longestStreakDays: number;
    totalReviews30d: number;
    gradedExamCount: number;
    averageExamScore: number;
    totalConcepts: number;
  };
  forgettingForecast: {
    reviewedCardCount: number;
    currentAvgRetrievability: number;
    points: Array<{
      dayOffset: number;
      date: string;
      avgRetrievability: number;
      dueCount: number;
      atRiskCount: number;
    }>;
  };
  reviewHeatmap: {
    days: Array<{
      date: string;
      count: number;
      passCount: number;
      level: 0 | 1 | 2 | 3 | 4;
    }>;
    upcomingDue: Array<{
      date: string;
      count: number;
    }>;
    retentionRate30d: number;
    currentStreakDays: number;
    longestStreakDays: number;
    totalReviews30d: number;
  };
  examTrends: {
    gradedCount: number;
    averageScore: number;
    latestScore: number | null;
    deltaFromPrevious: number | null;
    points: Array<{
      id: string;
      title: string;
      subjectId: string;
      subjectTitle: string;
      submittedAt: string;
      percentageScore: number;
      earnedPoints: number;
      totalPoints: number;
    }>;
  };
  masteryDistribution: Record<MasteryStatus, number>;
}

/**
 * Cross-platform file upload representation: supports Web File/Blob as well as
 * React Native FormData file descriptors `{ uri, name, type }`.
 */
export type UploadableFile =
  | Blob
  | {
      uri: string;
      name: string;
      type: string;
    };
