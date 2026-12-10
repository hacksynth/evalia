import { sql } from "drizzle-orm";
import {
  type AnyPgColumn,
  boolean,
  customType,
  index,
  integer,
  jsonb,
  pgEnum,
  pgTable,
  real,
  text,
  timestamp,
  uniqueIndex,
  uuid,
  vector,
} from "drizzle-orm/pg-core";

// =============================================================================
// Custom Column Types
// =============================================================================

const tsvector = customType<{ data: string }>({
  dataType() {
    return "tsvector";
  },
});

const EMBEDDING_DIM = Number(process.env.EMBEDDING_DIMENSIONS ?? 1536);

// =============================================================================
// Enums
// =============================================================================

export const userRoleEnum = pgEnum("user_role", ["admin", "user"]);
export const localeEnum = pgEnum("locale", ["en", "zh-CN"]);

export const aiProviderTypeEnum = pgEnum("ai_provider_type", [
  "openai",
  "anthropic",
  "google",
  "openai_compatible",
  "ollama",
]);

export const aiRoleEnum = pgEnum("ai_role", ["reasoning", "fast", "embedding"]);

export const sourceTypeEnum = pgEnum("source_type", ["pdf", "markdown", "txt", "url", "image"]);
export const parseStatusEnum = pgEnum("parse_status", [
  "pending",
  "processing",
  "ready",
  "failed",
]);

export const lessonStatusEnum = pgEnum("lesson_status", ["empty", "generating", "ready"]);
export const masteryStatusEnum = pgEnum("mastery_status", [
  "unstarted",
  "learning",
  "practicing",
  "mastered",
  "at_risk",
]);

export const tutorModeEnum = pgEnum("tutor_mode", ["socratic", "feynman", "qa"]);
export const messageRoleEnum = pgEnum("message_role", ["user", "assistant", "system"]);

export const practiceItemTypeEnum = pgEnum("practice_item_type", [
  "flashcard",
  "single_choice",
  "multiple_choice",
  "fill_blank",
  "short_answer",
]);

export const practiceOriginEnum = pgEnum("practice_origin", [
  "ai_generated",
  "tutor_converted",
  "exam_mistake",
  "manual",
  "imported",
]);

export const reviewModeEnum = pgEnum("review_mode", ["exact", "variant", "exam_sync"]);

export const examStatusEnum = pgEnum("exam_status", [
  "generating",
  "ready",
  "in_progress",
  "grading",
  "graded",
  "failed",
]);

export const gradingStatusEnum = pgEnum("grading_status", ["pending", "graded", "failed"]);

export const jobStatusEnum = pgEnum("job_status", [
  "queued",
  "running",
  "completed",
  "failed",
  "cancelled",
]);

export const catStatusEnum = pgEnum("cat_status", ["in_progress", "completed", "abandoned"]);
export const shareTypeEnum = pgEnum("share_type", ["subject", "deck"]);
export const ssoPresetEnum = pgEnum("sso_preset", [
  "oidc_generic",
  "keycloak",
  "microsoft_entra",
  "okta",
  "auth0",
  "authentik",
  "casdoor",
]);

export const clientAuthCodeKindEnum = pgEnum("client_auth_code_kind", [
  "oauth_handoff",
  "qr_pairing",
]);

// =============================================================================
// JSONB Domain Payload Types
// =============================================================================

export interface SourceCitation {
  chunkId: string;
  sourceId: string;
  sourceTitle: string;
  pageNumber?: number;
  headingPath?: string[];
  excerpt: string;
}

export interface ChunkMetadata {
  pageNumber?: number;
  headingPath?: string[];
  charStart?: number;
  charEnd?: number;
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

export interface ExamBlueprint {
  scope: "full_subject" | "weak_nodes" | "custom_nodes";
  conceptNodeIds?: string[];
  durationMinutes: number;
  questionDistribution: Partial<Record<
    "single_choice" | "multiple_choice" | "fill_blank" | "short_answer",
    number
  >>;
  difficultyDistribution?: { easy: number; medium: number; hard: number };
}

export interface DiagnosticReport {
  summary: string;
  strengths: string[];
  weaknesses: string[];
  recommendedOrder: string[];
  conceptBreakdown: Array<{
    conceptNodeId: string;
    title: string;
    earnedPoints: number;
    totalPoints: number;
    percentage: number;
    masteryBefore: number;
    masteryAfter: number;
  }>;
}

export interface CatThetaStep {
  step: number;
  conceptNodeId: string;
  conceptTitle: string;
  difficultyB: number;
  scoreRatio: number;
  isCorrect: boolean;
  theta: number;
  standardError: number;
  abilityScore: number;
}

export interface CatSummaryReport {
  stopReason: string;
  overallTheta: number;
  overallStandardError: number;
  abilityScore: number;
  questionsAnswered: number;
  accuracyRate: number;
  strengths: string[];
  weaknesses: string[];
  recommendedOrder: string[];
  syncedPracticeCount: number;
  conceptBreakdown: Array<{
    conceptNodeId: string;
    title: string;
    questionsAnswered: number;
    correctCount: number;
    averageScoreRatio: number;
    estimatedTheta: number;
    estimatedMastery: number;
    recommendedStatus: "unstarted" | "learning" | "practicing" | "mastered" | "at_risk";
  }>;
}

// =============================================================================
// 1. Auth & System Settings (Better Auth compatible)
// =============================================================================

export const users = pgTable("users", {
  id: text("id").primaryKey(),
  name: text("name").notNull(),
  email: text("email").notNull().unique(),
  emailVerified: boolean("email_verified").notNull().default(false),
  image: text("image"),
  role: userRoleEnum("role").notNull().default("user"),
  locale: localeEnum("locale").notNull().default("zh-CN"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

export const sessions = pgTable("sessions", {
  id: text("id").primaryKey(),
  expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
  token: text("token").notNull().unique(),
  ipAddress: text("ip_address"),
  userAgent: text("user_agent"),
  userId: text("user_id")
    .notNull()
    .references(() => users.id, { onDelete: "cascade" }),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

export const accounts = pgTable("accounts", {
  id: text("id").primaryKey(),
  accountId: text("account_id").notNull(),
  providerId: text("provider_id").notNull(),
  userId: text("user_id")
    .notNull()
    .references(() => users.id, { onDelete: "cascade" }),
  accessToken: text("access_token"),
  refreshToken: text("refresh_token"),
  idToken: text("id_token"),
  accessTokenExpiresAt: timestamp("access_token_expires_at", { withTimezone: true }),
  refreshTokenExpiresAt: timestamp("refresh_token_expires_at", { withTimezone: true }),
  scope: text("scope"),
  password: text("password"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

export const verifications = pgTable("verifications", {
  id: text("id").primaryKey(),
  identifier: text("identifier").notNull(),
  value: text("value").notNull(),
  expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

export const systemSettings = pgTable("system_settings", {
  key: text("key").primaryKey(),
  value: jsonb("value").notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

// =============================================================================
// 2. AI Provider Configs & Role-Based Model Routing (BYOK)
// =============================================================================

export const aiProviderConfigs = pgTable(
  "ai_provider_configs",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    userId: text("user_id").references(() => users.id, { onDelete: "cascade" }),
    providerType: aiProviderTypeEnum("provider_type").notNull(),
    name: text("name").notNull(),
    baseUrl: text("base_url"),
    apiKeyEncrypted: text("api_key_encrypted"),
    isEnabled: boolean("is_enabled").notNull().default(true),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [index("ai_provider_configs_user_idx").on(table.userId)],
);

export const aiRoleRoutes = pgTable(
  "ai_role_routes",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    userId: text("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    role: aiRoleEnum("role").notNull(),
    providerConfigId: uuid("provider_config_id")
      .notNull()
      .references(() => aiProviderConfigs.id, { onDelete: "cascade" }),
    modelId: text("model_id").notNull(),
    embeddingDimensions: integer("embedding_dimensions"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [uniqueIndex("ai_role_routes_user_role_uidx").on(table.userId, table.role)],
);

// =============================================================================
// 3. Subjects, Sources, Chunks & Knowledge Concept Tree
// =============================================================================

export const subjects = pgTable(
  "subjects",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    userId: text("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    title: text("title").notNull(),
    description: text("description"),
    goalPrompt: text("goal_prompt"),
    language: localeEnum("language").notNull().default("zh-CN"),
    embeddingModelFingerprint: text("embedding_model_fingerprint"),
    archivedAt: timestamp("archived_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [index("subjects_user_idx").on(table.userId)],
);

export const sources = pgTable(
  "sources",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    subjectId: uuid("subject_id")
      .notNull()
      .references(() => subjects.id, { onDelete: "cascade" }),
    userId: text("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    sourceType: sourceTypeEnum("source_type").notNull(),
    title: text("title").notNull(),
    originalFilename: text("original_filename"),
    sourceUrl: text("source_url"),
    storageKey: text("storage_key"),
    mimeType: text("mime_type"),
    byteSize: integer("byte_size"),
    contentHash: text("content_hash"),
    parserId: text("parser_id"),
    parseStatus: parseStatusEnum("parse_status").notNull().default("pending"),
    parseError: text("parse_error"),
    pageCount: integer("page_count"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index("sources_subject_idx").on(table.subjectId),
    index("sources_user_idx").on(table.userId),
  ],
);

export const sourceChunks = pgTable(
  "source_chunks",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    sourceId: uuid("source_id")
      .notNull()
      .references(() => sources.id, { onDelete: "cascade" }),
    subjectId: uuid("subject_id")
      .notNull()
      .references(() => subjects.id, { onDelete: "cascade" }),
    chunkIndex: integer("chunk_index").notNull(),
    content: text("content").notNull(),
    tokenCount: integer("token_count").notNull().default(0),
    metadata: jsonb("metadata").$type<ChunkMetadata>().notNull().default({}),
    contentTsv: tsvector("content_tsv").generatedAlwaysAs(
      sql`to_tsvector('simple', coalesce(content, ''))`,
    ),
    embedding: vector("embedding", { dimensions: EMBEDDING_DIM }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index("source_chunks_source_idx").on(table.sourceId, table.chunkIndex),
    index("source_chunks_subject_idx").on(table.subjectId),
    index("source_chunks_tsv_gin_idx").using("gin", table.contentTsv),
    index("source_chunks_embedding_hnsw_idx").using(
      "hnsw",
      table.embedding.op("vector_cosine_ops"),
    ),
  ],
);

export const conceptNodes = pgTable(
  "concept_nodes",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    subjectId: uuid("subject_id")
      .notNull()
      .references(() => subjects.id, { onDelete: "cascade" }),
    parentId: uuid("parent_id").references((): AnyPgColumn => conceptNodes.id, {
      onDelete: "cascade",
    }),
    orderIndex: integer("order_index").notNull().default(0),
    depth: integer("depth").notNull().default(0),
    title: text("title").notNull(),
    summary: text("summary"),
    learningObjectives: jsonb("learning_objectives").$type<string[]>().notNull().default([]),
    lessonMarkdown: text("lesson_markdown"),
    lessonStatus: lessonStatusEnum("lesson_status").notNull().default("empty"),
    sourceCitations: jsonb("source_citations").$type<SourceCitation[]>().notNull().default([]),
    masteryScore: real("mastery_score").notNull().default(0),
    masteryStatus: masteryStatusEnum("mastery_status").notNull().default("unstarted"),
    masteryUpdatedAt: timestamp("mastery_updated_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index("concept_nodes_subject_parent_idx").on(
      table.subjectId,
      table.parentId,
      table.orderIndex,
    ),
  ],
);

// =============================================================================
// 4. Context AI Tutor
// =============================================================================

export const tutorThreads = pgTable(
  "tutor_threads",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    subjectId: uuid("subject_id")
      .notNull()
      .references(() => subjects.id, { onDelete: "cascade" }),
    conceptNodeId: uuid("concept_node_id").references(() => conceptNodes.id, {
      onDelete: "set null",
    }),
    userId: text("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    mode: tutorModeEnum("mode").notNull().default("socratic"),
    title: text("title"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [index("tutor_threads_subject_node_idx").on(table.subjectId, table.conceptNodeId)],
);

export const tutorMessages = pgTable(
  "tutor_messages",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    threadId: uuid("thread_id")
      .notNull()
      .references(() => tutorThreads.id, { onDelete: "cascade" }),
    role: messageRoleEnum("role").notNull(),
    content: text("content").notNull(),
    selectedExcerpt: text("selected_excerpt"),
    citations: jsonb("citations").$type<SourceCitation[]>().notNull().default([]),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [index("tutor_messages_thread_idx").on(table.threadId, table.createdAt)],
);

// =============================================================================
// 5. Spaced Practice (FSRS)
// =============================================================================

export const practiceItems = pgTable(
  "practice_items",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    subjectId: uuid("subject_id")
      .notNull()
      .references(() => subjects.id, { onDelete: "cascade" }),
    conceptNodeId: uuid("concept_node_id")
      .notNull()
      .references(() => conceptNodes.id, { onDelete: "cascade" }),
    userId: text("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    itemType: practiceItemTypeEnum("item_type").notNull(),
    promptData: jsonb("prompt_data").$type<PracticePromptData>().notNull(),
    rubric: jsonb("rubric").$type<RubricCriterion[]>(),
    sourceCitations: jsonb("source_citations").$type<SourceCitation[]>().notNull().default([]),
    allowVariants: boolean("allow_variants").notNull().default(true),
    origin: practiceOriginEnum("origin").notNull().default("ai_generated"),

    // ts-fsrs scheduling fields
    fsrsState: integer("fsrs_state").notNull().default(0),
    dueAt: timestamp("due_at", { withTimezone: true }).notNull().defaultNow(),
    stability: real("stability").notNull().default(0),
    difficulty: real("difficulty").notNull().default(0),
    elapsedDays: integer("elapsed_days").notNull().default(0),
    scheduledDays: integer("scheduled_days").notNull().default(0),
    reps: integer("reps").notNull().default(0),
    lapses: integer("lapses").notNull().default(0),
    lastReviewAt: timestamp("last_review_at", { withTimezone: true }),
    isSuspended: boolean("is_suspended").notNull().default(false),

    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index("practice_items_user_due_idx").on(table.userId, table.dueAt),
    index("practice_items_concept_idx").on(table.conceptNodeId),
    index("practice_items_subject_idx").on(table.subjectId),
  ],
);

export const practiceReviews = pgTable(
  "practice_reviews",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    practiceItemId: uuid("practice_item_id")
      .notNull()
      .references(() => practiceItems.id, { onDelete: "cascade" }),
    userId: text("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    reviewedAt: timestamp("reviewed_at", { withTimezone: true }).notNull().defaultNow(),
    reviewMode: reviewModeEnum("review_mode").notNull().default("exact"),
    renderedPrompt: jsonb("rendered_prompt").$type<PracticePromptData>().notNull(),
    userAnswer: jsonb("user_answer"),
    isCorrect: boolean("is_correct"),
    aiScore: real("ai_score"),
    aiFeedback: jsonb("ai_feedback"),
    rating: integer("rating").notNull(), // 1=Again, 2=Hard, 3=Good, 4=Easy
    durationMs: integer("duration_ms"),
    clientReviewId: text("client_review_id"),
    fsrsBefore: jsonb("fsrs_before"),
    fsrsAfter: jsonb("fsrs_after"),
  },
  (table) => [
    index("practice_reviews_item_idx").on(table.practiceItemId, table.reviewedAt),
    uniqueIndex("practice_reviews_user_client_uidx").on(table.userId, table.clientReviewId),
  ],
);

// =============================================================================
// 6. Exams & Closed-Loop Diagnosis
// =============================================================================

export const exams = pgTable(
  "exams",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    subjectId: uuid("subject_id")
      .notNull()
      .references(() => subjects.id, { onDelete: "cascade" }),
    userId: text("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    title: text("title").notNull(),
    blueprint: jsonb("blueprint").$type<ExamBlueprint>().notNull(),
    status: examStatusEnum("status").notNull().default("generating"),
    startedAt: timestamp("started_at", { withTimezone: true }),
    submittedAt: timestamp("submitted_at", { withTimezone: true }),
    expiresAt: timestamp("expires_at", { withTimezone: true }),
    totalPoints: real("total_points").notNull().default(0),
    earnedPoints: real("earned_points"),
    percentageScore: real("percentage_score"),
    diagnosticReport: jsonb("diagnostic_report").$type<DiagnosticReport>(),
    feedbackSyncedAt: timestamp("feedback_synced_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index("exams_subject_idx").on(table.subjectId),
    index("exams_user_idx").on(table.userId),
  ],
);

export const examQuestions = pgTable(
  "exam_questions",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    examId: uuid("exam_id")
      .notNull()
      .references(() => exams.id, { onDelete: "cascade" }),
    conceptNodeId: uuid("concept_node_id")
      .notNull()
      .references(() => conceptNodes.id, { onDelete: "cascade" }),
    sourcePracticeItemId: uuid("source_practice_item_id").references(() => practiceItems.id, {
      onDelete: "set null",
    }),
    orderIndex: integer("order_index").notNull(),
    questionType: practiceItemTypeEnum("question_type").notNull(),
    points: real("points").notNull().default(1),
    promptData: jsonb("prompt_data").$type<PracticePromptData>().notNull(),
    rubric: jsonb("rubric").$type<RubricCriterion[]>(),
    userAnswer: jsonb("user_answer"),
    flagged: boolean("flagged").notNull().default(false),
    earnedPoints: real("earned_points"),
    gradingStatus: gradingStatusEnum("grading_status").notNull().default("pending"),
    gradingDetail: jsonb("grading_detail"),
    syncedPracticeItemId: uuid("synced_practice_item_id").references(() => practiceItems.id, {
      onDelete: "set null",
    }),
  },
  (table) => [
    index("exam_questions_exam_order_idx").on(table.examId, table.orderIndex),
    index("exam_questions_concept_idx").on(table.conceptNodeId),
  ],
);

// =============================================================================
// 7. Postgres-Backed Async Job Queue (FOR UPDATE SKIP LOCKED)
// =============================================================================

export const backgroundJobs = pgTable(
  "background_jobs",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    userId: text("user_id").references(() => users.id, { onDelete: "cascade" }),
    jobType: text("job_type").notNull(),
    payload: jsonb("payload").notNull().default({}),
    status: jobStatusEnum("status").notNull().default("queued"),
    progress: integer("progress").notNull().default(0),
    progressMessage: text("progress_message"),
    attempts: integer("attempts").notNull().default(0),
    maxAttempts: integer("max_attempts").notNull().default(3),
    runAfter: timestamp("run_after", { withTimezone: true }).notNull().defaultNow(),
    lockedAt: timestamp("locked_at", { withTimezone: true }),
    lockedBy: text("locked_by"),
    result: jsonb("result"),
    errorMessage: text("error_message"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index("background_jobs_queue_idx").on(table.status, table.runAfter),
    index("background_jobs_user_created_idx").on(table.userId, table.createdAt),
  ],
);

/** Timeline of what happened to a job (claimed, progress, errors, retries), shown in the jobs view. */
export const backgroundJobLogs = pgTable(
  "background_job_logs",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    jobId: uuid("job_id")
      .notNull()
      .references(() => backgroundJobs.id, { onDelete: "cascade" }),
    level: text("level").notNull().default("info"),
    message: text("message").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [index("background_job_logs_job_idx").on(table.jobId, table.createdAt)],
);

// =============================================================================
// 8. Computerized Adaptive Testing (CAT) Diagnostic Mode (v0.3)
// =============================================================================

export const catSessions = pgTable(
  "cat_sessions",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    subjectId: uuid("subject_id")
      .notNull()
      .references(() => subjects.id, { onDelete: "cascade" }),
    userId: text("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    title: text("title").notNull(),
    status: catStatusEnum("status").notNull().default("in_progress"),
    minQuestions: integer("min_questions").notNull().default(6),
    maxQuestions: integer("max_questions").notNull().default(12),
    seThreshold: real("se_threshold").notNull().default(0.38),
    theta: real("theta").notNull().default(0),
    standardError: real("standard_error").notNull().default(1),
    abilityScore: real("ability_score").notNull().default(50),
    thetaHistory: jsonb("theta_history").$type<CatThetaStep[]>().notNull().default([]),
    summaryReport: jsonb("summary_report").$type<CatSummaryReport>(),
    feedbackSyncedAt: timestamp("feedback_synced_at", { withTimezone: true }),
    startedAt: timestamp("started_at", { withTimezone: true }).notNull().defaultNow(),
    completedAt: timestamp("completed_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index("cat_sessions_user_idx").on(table.userId, table.createdAt),
    index("cat_sessions_subject_idx").on(table.subjectId),
  ],
);

export const catResponses = pgTable(
  "cat_responses",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    sessionId: uuid("session_id")
      .notNull()
      .references(() => catSessions.id, { onDelete: "cascade" }),
    conceptNodeId: uuid("concept_node_id")
      .notNull()
      .references(() => conceptNodes.id, { onDelete: "cascade" }),
    sourcePracticeItemId: uuid("source_practice_item_id").references(() => practiceItems.id, {
      onDelete: "set null",
    }),
    orderIndex: integer("order_index").notNull(),
    questionType: practiceItemTypeEnum("question_type").notNull(),
    difficultyB: real("difficulty_b").notNull().default(0),
    discriminationA: real("discrimination_a").notNull().default(1.2),
    promptData: jsonb("prompt_data").$type<PracticePromptData>().notNull(),
    rubric: jsonb("rubric").$type<RubricCriterion[]>(),
    userAnswer: jsonb("user_answer"),
    isCorrect: boolean("is_correct"),
    scoreRatio: real("score_ratio"),
    aiFeedback: jsonb("ai_feedback"),
    thetaBefore: real("theta_before"),
    thetaAfter: real("theta_after"),
    seAfter: real("se_after"),
    answeredAt: timestamp("answered_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index("cat_responses_session_order_idx").on(table.sessionId, table.orderIndex),
    index("cat_responses_concept_idx").on(table.conceptNodeId),
  ],
);

// =============================================================================
// 9. Read-Only Subject/Deck Sharing & Community Templates (v0.3)
// =============================================================================

export const sharedPackages = pgTable(
  "shared_packages",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    slug: text("slug").notNull().unique(),
    subjectId: uuid("subject_id").references(() => subjects.id, { onDelete: "set null" }),
    ownerUserId: text("owner_user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    shareType: shareTypeEnum("share_type").notNull().default("subject"),
    title: text("title").notNull(),
    description: text("description").notNull().default(""),
    category: text("category").notNull().default("General"),
    tags: jsonb("tags").$type<string[]>().notNull().default([]),
    language: localeEnum("language").notNull().default("zh-CN"),
    authorName: text("author_name").notNull().default("Evalia Learner"),
    includeLessons: boolean("include_lessons").notNull().default(true),
    includePractice: boolean("include_practice").notNull().default(true),
    isPublic: boolean("is_public").notNull().default(true),
    isActive: boolean("is_active").notNull().default(true),
    snapshot: jsonb("snapshot").$type<Record<string, unknown>>().notNull(),
    viewCount: integer("view_count").notNull().default(0),
    cloneCount: integer("clone_count").notNull().default(0),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index("shared_packages_owner_idx").on(table.ownerUserId),
    index("shared_packages_public_idx").on(table.isPublic, table.isActive, table.createdAt),
  ],
);

// =============================================================================
// 10. Enterprise / Campus OIDC SSO Providers (v0.3)
// =============================================================================

export const ssoProviders = pgTable(
  "sso_providers",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    providerId: text("provider_id").notNull().unique(),
    name: text("name").notNull(),
    preset: ssoPresetEnum("preset").notNull().default("oidc_generic"),
    issuerUrl: text("issuer_url").notNull(),
    discoveryUrl: text("discovery_url").notNull(),
    clientId: text("client_id").notNull(),
    clientSecretEncrypted: text("client_secret_encrypted"),
    scopes: text("scopes").notNull().default("openid profile email"),
    allowedDomains: jsonb("allowed_domains").$type<string[]>().notNull().default([]),
    pkce: boolean("pkce").notNull().default(true),
    autoProvision: boolean("auto_provision").notNull().default(true),
    isEnabled: boolean("is_enabled").notNull().default(true),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [index("sso_providers_enabled_idx").on(table.isEnabled)],
);

// =============================================================================
// 11. Multi-Client Auth Handoff & QR Pairing Codes (Desktop / Mobile)
// =============================================================================

export const clientAuthCodes = pgTable(
  "client_auth_codes",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    codeHash: text("code_hash").notNull().unique(),
    kind: clientAuthCodeKindEnum("kind").notNull(),
    userId: text("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    codeChallenge: text("code_challenge"),
    deviceLabel: text("device_label"),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    consumedAt: timestamp("consumed_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index("client_auth_codes_user_idx").on(table.userId),
    index("client_auth_codes_expires_idx").on(table.expiresAt),
  ],
);
