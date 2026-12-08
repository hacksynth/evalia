import * as SQLite from "expo-sqlite";
import { OfflineRepository } from "./repository.ts";
import type { OfflineSqlDriver } from "./schema.ts";

let singletonRepo: OfflineRepository | null = null;
let openPromise: Promise<OfflineRepository> | null = null;

/**
 * Opens the singleton `expo-sqlite` database (`evalia_offline_v1.db`) wrapped
 * in `OfflineRepository` for progressive offline caching and FSRS review queueing.
 */
export async function getOfflineRepository(): Promise<OfflineRepository> {
  if (singletonRepo) return singletonRepo;
  if (openPromise) return openPromise;

  openPromise = (async () => {
    const db = await SQLite.openDatabaseAsync("evalia_offline_v1.db");
    const driver: OfflineSqlDriver = {
      execAsync: (sql) => db.execAsync(sql),
      runAsync: async (sql, ...params) => {
        const res = await db.runAsync(sql, ...(params as SQLite.SQLiteBindValue[]));
        return { changes: res.changes };
      },
      getFirstAsync: <T,>(sql: string, ...params: unknown[]) =>
        db.getFirstAsync<T>(sql, ...(params as SQLite.SQLiteBindValue[])),
      getAllAsync: <T,>(sql: string, ...params: unknown[]) =>
        db.getAllAsync<T>(sql, ...(params as SQLite.SQLiteBindValue[])),
    };
    const repo = new OfflineRepository(driver);
    await repo.init();
    singletonRepo = repo;
    return repo;
  })();

  return openPromise;
}
