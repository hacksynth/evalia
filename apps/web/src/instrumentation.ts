import { existsSync } from "node:fs";
import path from "node:path";

/**
 * Next.js 15 server boot hook.
 * When EVALIA_AUTO_MIGRATE=true, automatically ensures the pgvector extension
 * and applies pending Drizzle SQL migrations before serving traffic.
 */
export async function register() {
  if (process.env.NEXT_RUNTIME !== "nodejs") {
    return;
  }

  if (process.env.EVALIA_AUTO_MIGRATE !== "true" || !process.env.DATABASE_URL) {
    return;
  }

  const candidateDirs = [
    process.env.EVALIA_MIGRATIONS_DIR,
    path.resolve(process.cwd(), "packages/db/drizzle"),
    path.resolve(process.cwd(), "../../packages/db/drizzle"),
    "/app/packages/db/drizzle",
  ].filter((d): d is string => Boolean(d));

  const migrationsFolder = candidateDirs.find((dir) =>
    existsSync(path.join(dir, "meta/_journal.json")),
  );

  if (!migrationsFolder) {
    console.warn("[evalia] EVALIA_AUTO_MIGRATE=true, but drizzle migrations folder was not found.");
    return;
  }

  try {
    const [{ db, ensurePgVectorExtension }, { migrate }] = await Promise.all([
      import("@evalia/db"),
      import("drizzle-orm/node-postgres/migrator"),
    ]);

    await ensurePgVectorExtension();
    await migrate(db, { migrationsFolder });
    console.log(`[evalia] Database migrations verified from ${migrationsFolder}`);
  } catch (err) {
    console.error("[evalia] Auto-migration failed:", err);
  }
}
