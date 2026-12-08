/**
 * Minimal async SQL driver interface compatible with `expo-sqlite`'s `SQLiteDatabase`
 * as well as in-memory test drivers (Node `node:sqlite`) for unit testing.
 */
export interface OfflineSqlDriver {
  execAsync(source: string): Promise<void>;
  runAsync(source: string, ...params: unknown[]): Promise<{ changes?: number }>;
  getFirstAsync<T>(source: string, ...params: unknown[]): Promise<T | null>;
  getAllAsync<T>(source: string, ...params: unknown[]): Promise<T[]>;
}

/**
 * Progressive offline SQLite schema matching Evalia's multi-client architecture plan:
 * - cached_subjects
 * - cached_nodes
 * - cached_practice_items
 * - pending_reviews
 * - sync_meta
 *
 * Every table is partitioned by `instance_id` so multi-instance users never mix cached
 * data or offline review queues across different Evalia servers.
 */
export const OFFLINE_SCHEMA_SQL = `
CREATE TABLE IF NOT EXISTS cached_subjects (
  instance_id TEXT NOT NULL,
  id TEXT NOT NULL,
  json TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  PRIMARY KEY (instance_id, id)
);

CREATE TABLE IF NOT EXISTS cached_nodes (
  instance_id TEXT NOT NULL,
  subject_id TEXT NOT NULL,
  id TEXT NOT NULL,
  json TEXT NOT NULL,
  lesson_cached INTEGER NOT NULL DEFAULT 0,
  updated_at TEXT NOT NULL,
  PRIMARY KEY (instance_id, id)
);
CREATE INDEX IF NOT EXISTS idx_cached_nodes_subject
  ON cached_nodes (instance_id, subject_id);

CREATE TABLE IF NOT EXISTS cached_practice_items (
  instance_id TEXT NOT NULL,
  subject_id TEXT NOT NULL,
  concept_node_id TEXT NOT NULL,
  id TEXT NOT NULL,
  due_at TEXT NOT NULL,
  json TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  PRIMARY KEY (instance_id, id)
);
CREATE INDEX IF NOT EXISTS idx_cached_practice_due
  ON cached_practice_items (instance_id, due_at);

CREATE TABLE IF NOT EXISTS pending_reviews (
  client_review_id TEXT PRIMARY KEY,
  instance_id TEXT NOT NULL,
  practice_item_id TEXT NOT NULL,
  payload_json TEXT NOT NULL,
  reviewed_at TEXT NOT NULL,
  created_at TEXT NOT NULL,
  retry_count INTEGER NOT NULL DEFAULT 0,
  last_error TEXT
);
CREATE INDEX IF NOT EXISTS idx_pending_reviews_instance
  ON pending_reviews (instance_id, reviewed_at);

CREATE TABLE IF NOT EXISTS sync_meta (
  instance_id TEXT NOT NULL,
  key TEXT NOT NULL,
  value TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  PRIMARY KEY (instance_id, key)
);
`;
