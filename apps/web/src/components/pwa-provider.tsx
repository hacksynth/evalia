"use client";

import { createContext, useCallback, useContext, useEffect, useState } from "react";
import { flushPendingOfflineReviews, listPendingOfflineReviews } from "@/lib/offline-store";

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: "accepted" | "dismissed" }>;
}

interface PwaContextValue {
  isOnline: boolean;
  canInstall: boolean;
  pendingSyncCount: number;
  syncing: boolean;
  lastSyncedAt: string | null;
  promptInstall: () => Promise<void>;
  triggerSync: () => Promise<void>;
  refreshPendingCount: () => Promise<void>;
}

const PwaContext = createContext<PwaContextValue>({
  isOnline: true,
  canInstall: false,
  pendingSyncCount: 0,
  syncing: false,
  lastSyncedAt: null,
  promptInstall: async () => {},
  triggerSync: async () => {},
  refreshPendingCount: async () => {},
});

export function usePwa() {
  return useContext(PwaContext);
}

export function PwaProvider({ children }: { children: React.ReactNode }) {
  const [isOnline, setIsOnline] = useState(true);
  const [installPrompt, setInstallPrompt] = useState<BeforeInstallPromptEvent | null>(null);
  const [pendingSyncCount, setPendingSyncCount] = useState(0);
  const [syncing, setSyncing] = useState(false);
  const [lastSyncedAt, setLastSyncedAt] = useState<string | null>(null);

  const refreshPendingCount = useCallback(async () => {
    const pending = await listPendingOfflineReviews();
    setPendingSyncCount(pending.length);
  }, []);

  const triggerSync = useCallback(async () => {
    if (typeof navigator !== "undefined" && !navigator.onLine) return;
    setSyncing(true);
    try {
      const result = await flushPendingOfflineReviews();
      setPendingSyncCount(result.remainingCount);
      if (result.syncedCount > 0) {
        setLastSyncedAt(new Date().toISOString());
      }
    } finally {
      setSyncing(false);
    }
  }, []);

  useEffect(() => {
    if (typeof window === "undefined") return;
    setIsOnline(navigator.onLine);
    void refreshPendingCount();

    // Register Service Worker
    if ("serviceWorker" in navigator) {
      navigator.serviceWorker
        .register("/sw.js", { scope: "/" })
        .catch(() => undefined);

      const onSwMessage = (event: MessageEvent) => {
        if (event.data?.type === "EVALIA_TRIGGER_OFFLINE_SYNC") {
          void triggerSync();
        }
      };
      navigator.serviceWorker.addEventListener("message", onSwMessage);

      const onOnline = () => {
        setIsOnline(true);
        void triggerSync();
      };
      const onOffline = () => setIsOnline(false);
      const onBeforeInstall = (e: Event) => {
        e.preventDefault();
        setInstallPrompt(e as BeforeInstallPromptEvent);
      };
      const onVisibility = () => {
        if (document.visibilityState === "visible" && navigator.onLine) {
          void triggerSync();
        }
      };

      window.addEventListener("online", onOnline);
      window.addEventListener("offline", onOffline);
      window.addEventListener("beforeinstallprompt", onBeforeInstall);
      document.addEventListener("visibilitychange", onVisibility);

      // Flush any leftover offline reviews on boot if online
      if (navigator.onLine) {
        void triggerSync();
      }

      return () => {
        navigator.serviceWorker.removeEventListener("message", onSwMessage);
        window.removeEventListener("online", onOnline);
        window.removeEventListener("offline", onOffline);
        window.removeEventListener("beforeinstallprompt", onBeforeInstall);
        document.removeEventListener("visibilitychange", onVisibility);
      };
    }
  }, [refreshPendingCount, triggerSync]);

  const promptInstall = useCallback(async () => {
    if (!installPrompt) return;
    await installPrompt.prompt();
    const choice = await installPrompt.userChoice;
    if (choice.outcome === "accepted") {
      setInstallPrompt(null);
    }
  }, [installPrompt]);

  return (
    <PwaContext.Provider
      value={{
        isOnline,
        canInstall: Boolean(installPrompt),
        pendingSyncCount,
        syncing,
        lastSyncedAt,
        promptInstall,
        triggerSync,
        refreshPendingCount,
      }}
    >
      {children}
    </PwaContext.Provider>
  );
}
