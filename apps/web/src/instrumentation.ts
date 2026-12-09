import { existsSync } from "node:fs";
import path from "node:path";

/** Arbitrary constant key for the Postgres advisory lock guarding migrations across replicas. */
const MIGRATION_LOCK_KEY = 72_917_331;

function fatal(message: string, err?: unknown): never {
  console.error(`[evalia] ${message}`, err ?? "");
  process.exit(1);
}

async function assertProductionSecrets(): Promise<void> {
  if (process.env.NODE_ENV !== "production") return;
  const { findInsecureSecrets, describeSecretIssues } = await import("@evalia/core");
  const issues = findInsecureSecrets(process.env);
  if (issues.length === 0) return;

  if (process.env.EVALIA_ALLOW_INSECURE_SECRETS === "true") {
    console.warn(
      `[evalia] WARNING: EVALIA_ALLOW_INSECURE_SECRETS=true, starting with insecure secrets:\n${issues
        .map((i) => `  - ${i.variable} (${i.problem})`)
        .join("\n")}`,
    );
    return;
  }
  fatal(describeSecretIssues(issues));
}

function warnLocalSingleUserMode(): void {
  if (process.env.EVALIA_AUTH_MODE !== "local_single_user") return;
  console.warn(
    [
      "[evalia] ====================================================================",
      "[evalia] EVALIA_AUTH_MODE=local_single_user: authentication is DISABLED.",
      "[evalia] Every visitor is treated as the admin. Never expose this instance",
      "[evalia] beyond localhost or a trusted private network.",
      "[evalia] ====================================================================",
    ].join("\n"),
  );
}

async function runMigrations(): Promise<void> {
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
    fatal("EVALIA_AUTO_MIGRATE=true, but the drizzle migrations folder was not found.");
  }

  const [{ db, getPool, ensurePgVectorExtension }, { migrate }] = await Promise.all([
    import("@evalia/db"),
    import("drizzle-orm/node-postgres/migrator"),
  ]);

  let lockClient: Awaited<ReturnType<typeof connectLockClient>> | undefined;
  async function connectLockClient() {
    const client = await getPool().connect();
    await client.query("SELECT pg_advisory_lock($1)", [MIGRATION_LOCK_KEY]);
    return client;
  }

  try {
    // Serialize migrations when several replicas boot at once.
    lockClient = await connectLockClient();
    await ensurePgVectorExtension();
    await migrate(db, { migrationsFolder });
    console.log(`[evalia] Database migrations verified from ${migrationsFolder}`);
  } catch (err) {
    // Serving traffic on a half-migrated schema fails later in confusing ways; exit so the
    // orchestrator restarts the container and the error is visible.
    fatal("Auto-migration failed, shutting down:", err);
  } finally {
    if (lockClient) {
      await lockClient.query("SELECT pg_advisory_unlock($1)", [MIGRATION_LOCK_KEY]).catch(() => undefined);
      lockClient.release();
    }
  }
}

/**
 * Next.js server boot hook: validates production secrets, warns about unsafe auth modes,
 * (when EVALIA_AUTO_MIGRATE=true) applies pending Drizzle migrations before serving traffic,
 * and starts the in-process background job worker unless EVALIA_WORKER_MODE=off.
 */
export async function register() {
  if (process.env.NEXT_RUNTIME !== "nodejs") {
    return;
  }

  await assertProductionSecrets();
  warnLocalSingleUserMode();
  await runMigrations();

  const { startJobWorker } = await import("@/server/jobs/worker");
  startJobWorker();
}
