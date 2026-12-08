import { drizzle } from "drizzle-orm/node-postgres";
import { Pool } from "pg";
import * as schema from "./schema.ts";

const globalForDb = globalThis as unknown as {
  evaliaPgPool?: Pool;
};

export function getPool(): Pool {
  if (!globalForDb.evaliaPgPool) {
    globalForDb.evaliaPgPool = new Pool({
      connectionString:
        process.env.DATABASE_URL ?? "postgresql://evalia:evalia@localhost:5432/evalia",
      max: Number(process.env.DATABASE_POOL_MAX ?? 10),
    });
  }
  return globalForDb.evaliaPgPool;
}

export const db = drizzle(getPool(), { schema });

export type EvaliaDb = typeof db;

export async function checkDatabaseHealth(): Promise<{
  ok: boolean;
  pgvector: boolean;
  latencyMs: number;
  error?: string;
}> {
  const start = Date.now();
  try {
    const pool = getPool();
    await pool.query("SELECT 1");
    const ext = await pool.query(
      "SELECT extname FROM pg_extension WHERE extname = 'vector'",
    );
    return {
      ok: true,
      pgvector: ext.rows.length > 0,
      latencyMs: Date.now() - start,
    };
  } catch (err) {
    return {
      ok: false,
      pgvector: false,
      latencyMs: Date.now() - start,
      error: err instanceof Error ? err.message : String(err),
    };
  }
}

export async function ensurePgVectorExtension(): Promise<void> {
  const pool = getPool();
  await pool.query("CREATE EXTENSION IF NOT EXISTS vector");
}
