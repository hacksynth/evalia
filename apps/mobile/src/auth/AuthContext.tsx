import {
  type ClientBootstrapInfo,
  type ClientUser,
  createPkceSession,
  EvaliaClient,
  type EvaliaInstanceProfile,
  normalizeApiError,
  parseOAuthCallbackUri,
  parsePairingUri,
  validateInstanceUrl,
} from "@evalia/sdk";
import NetInfo from "@react-native-community/netinfo";
import * as Device from "expo-device";
import * as Linking from "expo-linking";
import { useShareIntent } from "expo-share-intent";
import * as WebBrowser from "expo-web-browser";
import {
  createContext,
  type ReactNode,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { AppState, Platform } from "react-native";
import type { LocalePreference } from "../i18n/translations.ts";
import type { NotificationSettings } from "../lib/notifications.ts";
import {
  getScheduledNotificationCount,
  rescheduleLocalFsrsNotifications,
} from "../lib/notifications-native.ts";
import {
  type CapturedSharePayload,
  normalizeIncomingShare,
} from "../lib/share-intent.ts";
import type { OfflineRepository } from "../offline/repository.ts";
import { getOfflineRepository } from "../offline/sqlite-adapter.ts";
import type { ThemeMode } from "../theme/tokens.ts";
import {
  DEFAULT_APP_PREFERENCES,
  loadActiveInstanceId,
  loadInstances,
  loadInstanceToken,
  loadPreferences,
  saveActiveInstanceId,
  saveInstances,
  saveInstanceToken,
  savePreferences,
  type StoredAppPreferences,
} from "./instance-store.ts";

WebBrowser.maybeCompleteAuthSession();

const CLIENT_HEADER_NAME = `evalia-mobile/0.3.0 (${Platform.OS})`;
const AUTH_CALLBACK_URI = "evalia://auth/callback";

function getDeviceLabel(): string {
  const model = Device.modelName || Device.deviceName || Platform.OS;
  return `Evalia Mobile (${model})`;
}

function makeInstanceId(normalizedUrl: string): string {
  return normalizedUrl
    .replace(/^https?:\/\//, "")
    .replace(/[^a-zA-Z0-9._-]/g, "_")
    .slice(0, 64);
}

export interface ServerProbeResult {
  normalizedUrl: string;
  hostname: string;
  insecureLan: boolean;
  warning?: string;
  bootstrap: ClientBootstrapInfo;
}

export interface PrefetchOfflineResult {
  subjects: number;
  nodes: number;
  cards: number;
}

interface AuthContextValue {
  ready: boolean;
  instances: EvaliaInstanceProfile[];
  activeInstance: EvaliaInstanceProfile | null;
  user: ClientUser | null;
  client: EvaliaClient | null;
  repo: OfflineRepository | null;
  isAuthenticated: boolean;
  isOnline: boolean;
  pendingReviewCount: number;
  syncingReviews: boolean;
  lastSyncError: string | null;
  preferences: StoredAppPreferences;
  scheduledNotificationCount: number;
  incomingShare: CapturedSharePayload | null;
  clearIncomingShare: () => void;

  probeServer: (rawUrl: string) => Promise<ServerProbeResult>;
  connectLocalSingleUser: (
    probe: ServerProbeResult,
    customName?: string,
  ) => Promise<EvaliaInstanceProfile>;
  signInWithEmail: (
    probe: ServerProbeResult,
    input: { email: string; password: string; customName?: string },
  ) => Promise<EvaliaInstanceProfile>;
  signUpWithEmail: (
    probe: ServerProbeResult,
    input: { name: string; email: string; password: string; customName?: string },
  ) => Promise<EvaliaInstanceProfile>;
  signInWithOAuth: (
    probe: ServerProbeResult,
    provider: string,
    customName?: string,
  ) => Promise<EvaliaInstanceProfile>;
  redeemPairingCode: (
    probe: ServerProbeResult,
    code: string,
    customName?: string,
  ) => Promise<EvaliaInstanceProfile>;
  handlePairingUri: (rawUri: string) => Promise<EvaliaInstanceProfile>;
  switchInstance: (instanceId: string) => Promise<boolean>;
  removeInstance: (instanceId: string) => Promise<void>;
  signOut: () => Promise<void>;

  refreshPendingCount: () => Promise<number>;
  syncPendingReviewsNow: () => Promise<number>;
  refreshNotificationSchedule: (explicitDueDates?: string[]) => Promise<number>;
  prefetchAllOfflineData: () => Promise<PrefetchOfflineResult>;
  updateThemeMode: (mode: ThemeMode) => Promise<void>;
  updateLocalePreference: (locale: LocalePreference) => Promise<void>;
  updateNotificationSettings: (next: Partial<NotificationSettings>) => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({
  onPreferencesLoaded,
  children,
}: {
  onPreferencesLoaded?: (prefs: StoredAppPreferences) => void;
  children: ReactNode;
}) {
  const [ready, setReady] = useState(false);
  const [instances, setInstances] = useState<EvaliaInstanceProfile[]>([]);
  const [activeInstance, setActiveInstance] = useState<EvaliaInstanceProfile | null>(null);
  const [user, setUser] = useState<ClientUser | null>(null);
  const [client, setClient] = useState<EvaliaClient | null>(null);
  const [repo, setRepo] = useState<OfflineRepository | null>(null);
  const [isOnline, setIsOnline] = useState(true);
  const [pendingReviewCount, setPendingReviewCount] = useState(0);
  const [syncingReviews, setSyncingReviews] = useState(false);
  const [lastSyncError, setLastSyncError] = useState<string | null>(null);
  const [preferences, setPreferences] = useState<StoredAppPreferences>(DEFAULT_APP_PREFERENCES);
  const [scheduledNotificationCount, setScheduledNotificationCount] = useState(0);
  const [incomingShare, setIncomingShare] = useState<CapturedSharePayload | null>(null);

  const syncingRef = useRef(false);
  const prefsRef = useRef(preferences);
  prefsRef.current = preferences;

  const { hasShareIntent, shareIntent, resetShareIntent } = useShareIntent({
    debug: false,
    resetOnBackground: false,
  });

  useEffect(() => {
    if (!hasShareIntent) return;
    const normalized = normalizeIncomingShare(shareIntent);
    if (normalized) {
      setIncomingShare(normalized);
    }
  }, [hasShareIntent, shareIntent]);

  const clearIncomingShare = useCallback(() => {
    setIncomingShare(null);
    try {
      resetShareIntent();
    } catch {
      // Ignore if native module is unavailable in Expo Go
    }
  }, [resetShareIntent]);

  const createSdkClient = useCallback((baseUrl: string, token?: string | null) => {
    return new EvaliaClient({
      baseUrl,
      token: token ?? undefined,
      clientName: CLIENT_HEADER_NAME,
    });
  }, []);

  const persistInstanceAndActivate = useCallback(
    async (
      probe: ServerProbeResult,
      sessionToken: string | null,
      sessionUser: ClientUser,
      customName?: string,
    ): Promise<EvaliaInstanceProfile> => {
      const id = makeInstanceId(probe.normalizedUrl);
      const profile: EvaliaInstanceProfile = {
        id,
        name: customName?.trim() || probe.hostname,
        serverUrl: probe.normalizedUrl,
        insecureLan: probe.insecureLan,
        version: probe.bootstrap.version,
        authMode: probe.bootstrap.authMode,
        lastConnectedAt: new Date().toISOString(),
      };

      const existing = await loadInstances();
      const nextInstances = [profile, ...existing.filter((item) => item.id !== profile.id)];
      await saveInstances(nextInstances);
      await saveActiveInstanceId(profile.id);
      await saveInstanceToken(profile.id, sessionToken);

      const sdkClient = createSdkClient(profile.serverUrl, sessionToken);
      setInstances(nextInstances);
      setActiveInstance(profile);
      setUser(sessionUser);
      setClient(sdkClient);

      const offlineRepo = repo ?? (await getOfflineRepository());
      setRepo(offlineRepo);
      const count = await offlineRepo.getPendingReviewCount(profile.id);
      setPendingReviewCount(count);

      return profile;
    },
    [createSdkClient, repo],
  );

  // Initial bootstrap: load SecureStore instances, preferences, SQLite repo & verify session
  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const [loadedPrefs, loadedInstances, activeId, offlineRepo] = await Promise.all([
          loadPreferences(),
          loadInstances(),
          loadActiveInstanceId(),
          getOfflineRepository(),
        ]);

        if (cancelled) return;
        setPreferences(loadedPrefs);
        onPreferencesLoaded?.(loadedPrefs);
        setInstances(loadedInstances);
        setRepo(offlineRepo);

        const target =
          loadedInstances.find((i) => i.id === activeId) ?? loadedInstances[0] ?? null;

        if (target) {
          const token = await loadInstanceToken(target.id);
          const sdkClient = createSdkClient(target.serverUrl, token);
          const pending = await offlineRepo.getPendingReviewCount(target.id);
          if (!cancelled) {
            setPendingReviewCount(pending);
          }

          if (token || target.authMode === "local_single_user") {
            try {
              const session = await sdkClient.getSession();
              if (!cancelled) {
                setActiveInstance(target);
                setUser(session.user);
                setClient(sdkClient);
              }
            } catch (err) {
              const normalized = normalizeApiError(err);
              // Offline startup: allow entering workspace with cached user placeholder
              if (normalized.code === "network_error" || normalized.code === "timeout") {
                if (!cancelled) {
                  setIsOnline(false);
                  setActiveInstance(target);
                  setClient(sdkClient);
                  setUser({
                    id: "offline-cached",
                    name: target.name,
                    email: target.serverUrl,
                    role: "user",
                    locale: loadedPrefs.localePreference === "zh-CN" ? "zh-CN" : "en",
                    isLocalSingleUser: target.authMode === "local_single_user",
                  });
                }
              } else {
                // Token expired / revoked -> stay on connect screen with saved instances
                if (!cancelled) {
                  setActiveInstance(target);
                }
              }
            }
          } else if (!cancelled) {
            setActiveInstance(target);
          }
        }

        const scheduled = await getScheduledNotificationCount();
        if (!cancelled) {
          setScheduledNotificationCount(scheduled);
        }
      } finally {
        if (!cancelled) setReady(true);
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [createSdkClient, onPreferencesLoaded]);

  const refreshPendingCount = useCallback(async (): Promise<number> => {
    if (!repo || !activeInstance) return 0;
    const count = await repo.getPendingReviewCount(activeInstance.id);
    setPendingReviewCount(count);
    return count;
  }, [repo, activeInstance]);

  const refreshNotificationSchedule = useCallback(
    async (explicitDueDates?: string[]): Promise<number> => {
      if (!activeInstance) return 0;
      const dueDates =
        explicitDueDates ??
        (repo ? await repo.getAllCachedDueDates(activeInstance.id) : []);
      const resolvedLocale =
        prefsRef.current.localePreference === "auto"
          ? user?.locale ?? "en"
          : prefsRef.current.localePreference;
      const scheduled = await rescheduleLocalFsrsNotifications(
        dueDates,
        prefsRef.current.notifications,
        resolvedLocale,
      );
      setScheduledNotificationCount(scheduled);
      return scheduled;
    },
    [activeInstance, repo, user?.locale],
  );

  const syncPendingReviewsNow = useCallback(async (): Promise<number> => {
    if (!repo || !client || !activeInstance || syncingRef.current) return 0;
    const pending = await repo.getPendingReviewCount(activeInstance.id);
    if (pending === 0) {
      setPendingReviewCount(0);
      return 0;
    }

    syncingRef.current = true;
    setSyncingReviews(true);
    setLastSyncError(null);
    try {
      const result = await repo.flushPendingReviews(activeInstance.id, client);
      const remaining = await repo.getPendingReviewCount(activeInstance.id);
      setPendingReviewCount(remaining);
      // Refresh cached queue and reschedule local FSRS reminders after syncing
      try {
        const freshQueue = await client.getPracticeQueue({ includeUpcoming: true });
        await repo.savePracticeQueue(activeInstance.id, freshQueue.queue);
        await refreshNotificationSchedule(freshQueue.queue.map((q) => q.dueAt));
      } catch {
        // Non-fatal if secondary queue refresh fails
      }
      return result.syncedIds.length;
    } catch (err) {
      const normalized = normalizeApiError(err);
      setLastSyncError(normalized.message);
      return 0;
    } finally {
      syncingRef.current = false;
      setSyncingReviews(false);
    }
  }, [repo, client, activeInstance, refreshNotificationSchedule]);

  // Monitor network status and auto-sync queued offline reviews on reconnect
  useEffect(() => {
    const unsubscribe = NetInfo.addEventListener((state) => {
      const connected = Boolean(state.isConnected && state.isInternetReachable !== false);
      setIsOnline(connected);
      if (connected) {
        void syncPendingReviewsNow();
      }
    });
    return () => unsubscribe();
  }, [syncPendingReviewsNow]);

  // Also sync when app returns to foreground
  useEffect(() => {
    const sub = AppState.addEventListener("change", (nextState) => {
      if (nextState === "active" && isOnline) {
        void syncPendingReviewsNow();
      }
    });
    return () => sub.remove();
  }, [isOnline, syncPendingReviewsNow]);

  const probeServer = useCallback(
    async (rawUrl: string): Promise<ServerProbeResult> => {
      const validation = validateInstanceUrl(rawUrl);
      if (!validation.ok) {
        throw new Error(validation.message);
      }
      const sdkClient = createSdkClient(validation.normalizedUrl);
      const bootstrap = await sdkClient.bootstrap();
      return {
        normalizedUrl: validation.normalizedUrl,
        hostname: validation.hostname,
        insecureLan: validation.insecureLan,
        warning: validation.warning,
        bootstrap,
      };
    },
    [createSdkClient],
  );

  const connectLocalSingleUser = useCallback(
    async (probe: ServerProbeResult, customName?: string): Promise<EvaliaInstanceProfile> => {
      const sdkClient = createSdkClient(probe.normalizedUrl);
      const session = await sdkClient.getSession();
      return persistInstanceAndActivate(probe, null, session.user, customName);
    },
    [createSdkClient, persistInstanceAndActivate],
  );

  const signInWithEmail = useCallback(
    async (
      probe: ServerProbeResult,
      input: { email: string; password: string; customName?: string },
    ): Promise<EvaliaInstanceProfile> => {
      const sdkClient = createSdkClient(probe.normalizedUrl);
      const authSession = await sdkClient.signInWithEmail({
        email: input.email,
        password: input.password,
      });
      return persistInstanceAndActivate(
        probe,
        authSession.token,
        authSession.user,
        input.customName,
      );
    },
    [createSdkClient, persistInstanceAndActivate],
  );

  const signUpWithEmail = useCallback(
    async (
      probe: ServerProbeResult,
      input: { name: string; email: string; password: string; customName?: string },
    ): Promise<EvaliaInstanceProfile> => {
      const sdkClient = createSdkClient(probe.normalizedUrl);
      const authSession = await sdkClient.signUpWithEmail({
        name: input.name,
        email: input.email,
        password: input.password,
      });
      return persistInstanceAndActivate(
        probe,
        authSession.token,
        authSession.user,
        input.customName,
      );
    },
    [createSdkClient, persistInstanceAndActivate],
  );

  const signInWithOAuth = useCallback(
    async (
      probe: ServerProbeResult,
      provider: string,
      customName?: string,
    ): Promise<EvaliaInstanceProfile> => {
      const sdkClient = createSdkClient(probe.normalizedUrl);
      const pkce = createPkceSession();
      const startUrl = sdkClient.buildOAuthStartUrl({
        provider,
        state: pkce.state,
        codeChallenge: pkce.codeChallenge,
        redirectUri: AUTH_CALLBACK_URI,
      });

      const result = await WebBrowser.openAuthSessionAsync(startUrl, AUTH_CALLBACK_URI);
      if (result.type !== "success" || !result.url) {
        throw new Error("Sign-in was cancelled.");
      }

      const callback = parseOAuthCallbackUri(result.url);
      if (!callback) {
        throw new Error("Invalid OAuth callback URL returned by browser.");
      }
      if (callback.error) {
        throw new Error(`Authentication failed: ${callback.error}`);
      }
      if (!callback.code || callback.state !== pkce.state) {
        throw new Error("OAuth state verification failed. Please try again.");
      }

      const authSession = await sdkClient.exchangeOAuthCode({
        code: callback.code,
        codeVerifier: pkce.codeVerifier,
        deviceName: getDeviceLabel(),
      });

      return persistInstanceAndActivate(probe, authSession.token, authSession.user, customName);
    },
    [createSdkClient, persistInstanceAndActivate],
  );

  const redeemPairingCode = useCallback(
    async (
      probe: ServerProbeResult,
      code: string,
      customName?: string,
    ): Promise<EvaliaInstanceProfile> => {
      const sdkClient = createSdkClient(probe.normalizedUrl);
      const cleanCode = code.replace(/[\s-]+/g, "").toUpperCase();
      const authSession = await sdkClient.redeemPairingCode({
        code: cleanCode,
        deviceName: getDeviceLabel(),
      });
      return persistInstanceAndActivate(probe, authSession.token, authSession.user, customName);
    },
    [createSdkClient, persistInstanceAndActivate],
  );

  const handlePairingUri = useCallback(
    async (rawUri: string): Promise<EvaliaInstanceProfile> => {
      const parsed = parsePairingUri(rawUri);
      if (!parsed) {
        throw new Error("Not a valid Evalia pairing QR code or link.");
      }
      if (!parsed.validation.ok) {
        throw new Error(parsed.validation.message);
      }
      const probe = await probeServer(parsed.serverUrl);
      return redeemPairingCode(probe, parsed.code);
    },
    [probeServer, redeemPairingCode],
  );

  // Listen for evalia://pair?... deep links arriving from external QR scanners / browser
  useEffect(() => {
    const handleUrl = async (url: string) => {
      if (url.startsWith("evalia://pair")) {
        try {
          await handlePairingUri(url);
        } catch {
          // Handled silently or surfaced when user scans explicitly
        }
      }
    };

    void Linking.getInitialURL().then((initial) => {
      if (initial) void handleUrl(initial);
    });
    const sub = Linking.addEventListener("url", (event) => {
      void handleUrl(event.url);
    });
    return () => sub.remove();
  }, [handlePairingUri]);

  const switchInstance = useCallback(
    async (instanceId: string): Promise<boolean> => {
      const target = instances.find((i) => i.id === instanceId);
      if (!target) return false;

      await saveActiveInstanceId(target.id);
      const token = await loadInstanceToken(target.id);
      const sdkClient = createSdkClient(target.serverUrl, token);

      if (repo) {
        setPendingReviewCount(await repo.getPendingReviewCount(target.id));
      }

      if (!token && target.authMode !== "local_single_user") {
        setActiveInstance(target);
        setClient(null);
        setUser(null);
        return false;
      }

      try {
        const session = await sdkClient.getSession();
        setActiveInstance(target);
        setClient(sdkClient);
        setUser(session.user);
        return true;
      } catch (err) {
        const normalized = normalizeApiError(err);
        if (normalized.code === "network_error" || normalized.code === "timeout") {
          setActiveInstance(target);
          setClient(sdkClient);
          setUser({
            id: "offline-cached",
            name: target.name,
            email: target.serverUrl,
            role: "user",
            locale: "en",
            isLocalSingleUser: target.authMode === "local_single_user",
          });
          return true;
        }
        setActiveInstance(target);
        setClient(null);
        setUser(null);
        return false;
      }
    },
    [instances, createSdkClient, repo],
  );

  const removeInstance = useCallback(
    async (instanceId: string): Promise<void> => {
      const next = instances.filter((i) => i.id !== instanceId);
      await saveInstances(next);
      await saveInstanceToken(instanceId, null);
      if (repo) {
        await repo.clearInstanceCache(instanceId, { includePendingReviews: true });
      }
      setInstances(next);

      if (activeInstance?.id === instanceId) {
        const fallback = next[0] ?? null;
        await saveActiveInstanceId(fallback?.id ?? null);
        setActiveInstance(fallback);
        setClient(null);
        setUser(null);
        setPendingReviewCount(0);
      }
    },
    [instances, activeInstance, repo],
  );

  const signOut = useCallback(async (): Promise<void> => {
    if (client) {
      try {
        await client.signOut();
      } catch {
        // Ignore network errors during sign-out
      }
    }
    if (activeInstance) {
      await saveInstanceToken(activeInstance.id, null);
    }
    setUser(null);
    setClient(null);
  }, [client, activeInstance]);

  const prefetchAllOfflineData = useCallback(async (): Promise<PrefetchOfflineResult> => {
    if (!client || !repo || !activeInstance) {
      return { subjects: 0, nodes: 0, cards: 0 };
    }
    const subjects = await client.listSubjects();
    await repo.saveSubjects(activeInstance.id, subjects);

    let totalNodes = 0;
    for (const subject of subjects) {
      try {
        const detail = await client.getSubject(subject.id);
        await repo.saveSubjectNodes(activeInstance.id, subject.id, detail.nodes);
        totalNodes += detail.nodes.length;
      } catch {
        // Continue prefetching remaining subjects
      }
    }

    const queueRes = await client.getPracticeQueue({ includeUpcoming: true });
    await repo.savePracticeQueue(activeInstance.id, queueRes.queue);
    await refreshNotificationSchedule(queueRes.queue.map((q) => q.dueAt));

    return {
      subjects: subjects.length,
      nodes: totalNodes,
      cards: queueRes.queue.length,
    };
  }, [client, repo, activeInstance, refreshNotificationSchedule]);

  const persistPrefs = useCallback(async (next: StoredAppPreferences) => {
    setPreferences(next);
    await savePreferences(next);
  }, []);

  const updateThemeMode = useCallback(
    async (mode: ThemeMode) => {
      await persistPrefs({ ...prefsRef.current, themeMode: mode });
    },
    [persistPrefs],
  );

  const updateLocalePreference = useCallback(
    async (localePreference: LocalePreference) => {
      await persistPrefs({ ...prefsRef.current, localePreference });
    },
    [persistPrefs],
  );

  const updateNotificationSettings = useCallback(
    async (partial: Partial<NotificationSettings>) => {
      const next: StoredAppPreferences = {
        ...prefsRef.current,
        notifications: {
          ...prefsRef.current.notifications,
          ...partial,
        },
      };
      await persistPrefs(next);
      const dueDates =
        repo && activeInstance ? await repo.getAllCachedDueDates(activeInstance.id) : [];
      const resolvedLocale =
        next.localePreference === "auto" ? user?.locale ?? "en" : next.localePreference;
      const count = await rescheduleLocalFsrsNotifications(
        dueDates,
        next.notifications,
        resolvedLocale,
      );
      setScheduledNotificationCount(count);
    },
    [persistPrefs, repo, activeInstance, user?.locale],
  );

  const value = useMemo<AuthContextValue>(
    () => ({
      ready,
      instances,
      activeInstance,
      user,
      client,
      repo,
      isAuthenticated: Boolean(activeInstance && user && client),
      isOnline,
      pendingReviewCount,
      syncingReviews,
      lastSyncError,
      preferences,
      scheduledNotificationCount,
      incomingShare,
      clearIncomingShare,
      probeServer,
      connectLocalSingleUser,
      signInWithEmail,
      signUpWithEmail,
      signInWithOAuth,
      redeemPairingCode,
      handlePairingUri,
      switchInstance,
      removeInstance,
      signOut,
      refreshPendingCount,
      syncPendingReviewsNow,
      refreshNotificationSchedule,
      prefetchAllOfflineData,
      updateThemeMode,
      updateLocalePreference,
      updateNotificationSettings,
    }),
    [
      ready,
      instances,
      activeInstance,
      user,
      client,
      repo,
      isOnline,
      pendingReviewCount,
      syncingReviews,
      lastSyncError,
      preferences,
      scheduledNotificationCount,
      incomingShare,
      clearIncomingShare,
      probeServer,
      connectLocalSingleUser,
      signInWithEmail,
      signUpWithEmail,
      signInWithOAuth,
      redeemPairingCode,
      handlePairingUri,
      switchInstance,
      removeInstance,
      signOut,
      refreshPendingCount,
      syncPendingReviewsNow,
      refreshNotificationSchedule,
      prefetchAllOfflineData,
      updateThemeMode,
      updateLocalePreference,
      updateNotificationSettings,
    ],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) {
    throw new Error("useAuth must be used within an AuthProvider");
  }
  return ctx;
}
