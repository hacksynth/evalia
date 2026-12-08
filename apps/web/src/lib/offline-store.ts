"use client";

import type { OfflineReviewRecord } from "@evalia/core";
import type { PracticeQueueItem } from "@/components/practice-runner";

const DB_NAME = "evalia-offline-v1";
const DB_VERSION = 1;
const STORE_KV = "kv";
const STORE_REVIEWS = "pending_reviews";

const LS_QUEUE_KEY = "evalia:offline:queue:v1";
const LS_REVIEWS_KEY = "evalia:offline:reviews:v1";

export interface CachedPracticeQueuePayload {
  savedAt: string;
  items: PracticeQueueItem[];
}

function openDb(): Promise<IDBDatabase | null> {
  if (typeof window === "undefined" || !("indexedDB" in window)) {
    return Promise.resolve(null);
  }
  return new Promise((resolve) => {
    try {
      const req = window.indexedDB.open(DB_NAME, DB_VERSION);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(STORE_KV)) {
          db.createObjectStore(STORE_KV);
        }
        if (!db.objectStoreNames.contains(STORE_REVIEWS)) {
          db.createObjectStore(STORE_REVIEWS, { keyPath: "clientReviewId" });
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

export async function saveCachedPracticeQueue(items: PracticeQueueItem[]): Promise<void> {
  const payload: CachedPracticeQueuePayload = {
    savedAt: new Date().toISOString(),
    items,
  };

  try {
    localStorage.setItem(LS_QUEUE_KEY, JSON.stringify(payload));
  } catch {
    // ignore storage quota errors
  }

  const db = await openDb();
  if (!db) return;

  await new Promise<void>((resolve) => {
    try {
      const tx = db.transaction(STORE_KV, "readwrite");
      tx.objectStore(STORE_KV).put(payload, "practice_queue");
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    } catch {
      resolve();
    }
  });
}

export async function loadCachedPracticeQueue(): Promise<CachedPracticeQueuePayload | null> {
  const db = await openDb();
  if (db) {
    const fromIdb = await new Promise<CachedPracticeQueuePayload | null>((resolve) => {
      try {
        const tx = db.transaction(STORE_KV, "readonly");
        const req = tx.objectStore(STORE_KV).get("practice_queue");
        req.onsuccess = () => resolve((req.result as CachedPracticeQueuePayload) ?? null);
        req.onerror = () => resolve(null);
      } catch {
        resolve(null);
      }
    });
    if (fromIdb) return fromIdb;
  }

  try {
    const raw = localStorage.getItem(LS_QUEUE_KEY);
    if (!raw) return null;
    return JSON.parse(raw) as CachedPracticeQueuePayload;
  } catch {
    return null;
  }
}

export async function enqueueOfflineReview(review: OfflineReviewRecord): Promise<void> {
  // Update localStorage mirror
  try {
    const existing = await listPendingOfflineReviews();
    const next = [...existing.filter((r) => r.clientReviewId !== review.clientReviewId), review];
    localStorage.setItem(LS_REVIEWS_KEY, JSON.stringify(next));
  } catch {
    // ignore
  }

  const db = await openDb();
  if (!db) return;

  await new Promise<void>((resolve) => {
    try {
      const tx = db.transaction(STORE_REVIEWS, "readwrite");
      tx.objectStore(STORE_REVIEWS).put(review);
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    } catch {
      resolve();
    }
  });

  // Request Background Sync if supported by the browser
  if ("serviceWorker" in navigator) {
    try {
      const reg = await navigator.serviceWorker.ready;
      const syncReg = reg as ServiceWorkerRegistration & {
        sync?: { register: (tag: string) => Promise<void> };
      };
      if (syncReg.sync) {
        await syncReg.sync.register("evalia-offline-reviews");
      }
    } catch {
      // Background Sync optional
    }
  }
}

export async function listPendingOfflineReviews(): Promise<OfflineReviewRecord[]> {
  const db = await openDb();
  if (db) {
    const rows = await new Promise<OfflineReviewRecord[] | null>((resolve) => {
      try {
        const tx = db.transaction(STORE_REVIEWS, "readonly");
        const req = tx.objectStore(STORE_REVIEWS).getAll();
        req.onsuccess = () => resolve((req.result as OfflineReviewRecord[]) ?? []);
        req.onerror = () => resolve(null);
      } catch {
        resolve(null);
      }
    });
    if (rows) return rows;
  }

  try {
    const raw = localStorage.getItem(LS_REVIEWS_KEY);
    return raw ? (JSON.parse(raw) as OfflineReviewRecord[]) : [];
  } catch {
    return [];
  }
}

export async function removePendingOfflineReviews(clientReviewIds: string[]): Promise<void> {
  if (clientReviewIds.length === 0) return;
  const dropSet = new Set(clientReviewIds);

  try {
    const existing = await listPendingOfflineReviews();
    const remaining = existing.filter((r) => !dropSet.has(r.clientReviewId));
    localStorage.setItem(LS_REVIEWS_KEY, JSON.stringify(remaining));
  } catch {
    // ignore
  }

  const db = await openDb();
  if (!db) return;

  await new Promise<void>((resolve) => {
    try {
      const tx = db.transaction(STORE_REVIEWS, "readwrite");
      const store = tx.objectStore(STORE_REVIEWS);
      for (const id of clientReviewIds) {
        store.delete(id);
      }
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    } catch {
      resolve();
    }
  });
}

export async function flushPendingOfflineReviews(): Promise<{
  syncedCount: number;
  remainingCount: number;
  error?: string;
}> {
  const pending = await listPendingOfflineReviews();
  if (pending.length === 0) {
    return { syncedCount: 0, remainingCount: 0 };
  }

  try {
    const res = await fetch("/api/practice/sync", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ reviews: pending }),
    });

    if (!res.ok) {
      const data = await res.json().catch(() => ({}));
      return {
        syncedCount: 0,
        remainingCount: pending.length,
        error: data.error ?? `HTTP ${res.status}`,
      };
    }

    const data = (await res.json()) as {
      syncedIds?: string[];
      skippedIds?: string[];
    };
    const resolvedIds = [...(data.syncedIds ?? []), ...(data.skippedIds ?? [])];
    await removePendingOfflineReviews(resolvedIds);

    const remaining = await listPendingOfflineReviews();
    return {
      syncedCount: resolvedIds.length,
      remainingCount: remaining.length,
    };
  } catch (err) {
    return {
      syncedCount: 0,
      remainingCount: pending.length,
      error: err instanceof Error ? err.message : "Network offline",
    };
  }
}
