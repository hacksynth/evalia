import type { ImportSourceResponse, QueuedSourceImportResponse } from "@evalia/sdk";
import { invoke } from "@tauri-apps/api/core";
import { listen, type UnlistenFn } from "@tauri-apps/api/event";
import { open as openFileDialog } from "@tauri-apps/plugin-dialog";
import type {
  DesktopAuthCompletedEvent,
  DesktopDeepLinkNotice,
  DesktopInstanceRecord,
  DesktopPreferences,
  DesktopStateSnapshot,
  DueStatusSnapshot,
  NativeUploadFileInput,
  OfflinePayload,
  ProxyHttpRequest,
  ProxyHttpResponse,
  UpdateCheckResult,
} from "./types.ts";

const PREVIEW_STORAGE_KEY = "evalia.desktop.preview.state.v1";

export function isTauriRuntime(): boolean {
  return (
    typeof window !== "undefined" &&
    "__TAURI_INTERNALS__" in window &&
    Boolean((window as unknown as Record<string, unknown>).__TAURI_INTERNALS__)
  );
}

const DEFAULT_PREFERENCES: DesktopPreferences = {
  locale: "zh-CN",
  theme: "system",
  closeToTray: true,
  quickCaptureShortcut: "CommandOrControl+Shift+E",
  notificationsEnabled: true,
  reminderIntervalMinutes: 15,
};

function readPreviewState(): DesktopStateSnapshot {
  try {
    const raw = localStorage.getItem(PREVIEW_STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as DesktopStateSnapshot;
      return {
        ...parsed,
        preferences: { ...DEFAULT_PREFERENCES, ...parsed.preferences },
      };
    }
  } catch {
    // ignore corrupted local preview storage
  }
  return {
    instances: [],
    activeInstanceId: null,
    preferences: { ...DEFAULT_PREFERENCES },
    dueSummary: { dueCount: 0, nextDueAt: null, lastCheckedAt: null },
    updaterConfigured: false,
    appVersion: "0.5.0-preview",
  };
}

function writePreviewState(state: DesktopStateSnapshot): void {
  try {
    localStorage.setItem(PREVIEW_STORAGE_KEY, JSON.stringify(state));
  } catch {
    // ignore
  }
}

export async function getDesktopState(): Promise<DesktopStateSnapshot> {
  if (!isTauriRuntime()) {
    return readPreviewState();
  }
  return invoke<DesktopStateSnapshot>("get_desktop_state");
}

export async function upsertInstance(
  instance: Omit<DesktopInstanceRecord, "createdAt" | "hasToken"> & { createdAt?: string },
): Promise<DesktopStateSnapshot> {
  if (!isTauriRuntime()) {
    const state = readPreviewState();
    const existingIdx = state.instances.findIndex((i) => i.id === instance.id);
    const record: DesktopInstanceRecord = {
      ...instance,
      createdAt: instance.createdAt ?? new Date().toISOString(),
      hasToken: existingIdx >= 0 ? state.instances[existingIdx]?.hasToken : false,
    };
    if (existingIdx >= 0) {
      state.instances[existingIdx] = record;
    } else {
      state.instances.push(record);
    }
    if (!state.activeInstanceId) {
      state.activeInstanceId = record.id;
    }
    writePreviewState(state);
    return state;
  }
  return invoke<DesktopStateSnapshot>("upsert_instance", { instance });
}

export async function deleteInstance(instanceId: string): Promise<DesktopStateSnapshot> {
  if (!isTauriRuntime()) {
    const state = readPreviewState();
    state.instances = state.instances.filter((i) => i.id !== instanceId);
    if (state.activeInstanceId === instanceId) {
      state.activeInstanceId = state.instances[0]?.id ?? null;
    }
    localStorage.removeItem(`${PREVIEW_STORAGE_KEY}.token.${instanceId}`);
    writePreviewState(state);
    return state;
  }
  return invoke<DesktopStateSnapshot>("delete_instance", { instanceId });
}

export async function setActiveInstance(instanceId: string): Promise<DesktopStateSnapshot> {
  if (!isTauriRuntime()) {
    const state = readPreviewState();
    state.activeInstanceId = instanceId;
    writePreviewState(state);
    return state;
  }
  return invoke<DesktopStateSnapshot>("set_active_instance", { instanceId });
}

export async function saveInstanceToken(
  instanceId: string,
  token: string,
  userEmail?: string,
  userName?: string,
): Promise<DesktopStateSnapshot> {
  if (!isTauriRuntime()) {
    localStorage.setItem(`${PREVIEW_STORAGE_KEY}.token.${instanceId}`, token);
    const state = readPreviewState();
    state.instances = state.instances.map((item) =>
      item.id === instanceId
        ? {
            ...item,
            hasToken: true,
            userEmail: userEmail ?? item.userEmail,
            userName: userName ?? item.userName,
          }
        : item,
    );
    writePreviewState(state);
    return state;
  }
  return invoke<DesktopStateSnapshot>("save_instance_token", {
    instanceId,
    token,
    userEmail: userEmail ?? null,
    userName: userName ?? null,
  });
}

export async function clearInstanceToken(instanceId: string): Promise<DesktopStateSnapshot> {
  if (!isTauriRuntime()) {
    localStorage.removeItem(`${PREVIEW_STORAGE_KEY}.token.${instanceId}`);
    const state = readPreviewState();
    state.instances = state.instances.map((item) =>
      item.id === instanceId
        ? { ...item, hasToken: false, userEmail: undefined, userName: undefined }
        : item,
    );
    writePreviewState(state);
    return state;
  }
  return invoke<DesktopStateSnapshot>("clear_instance_token", { instanceId });
}

export async function getInstanceToken(instanceId: string): Promise<string | null> {
  if (!isTauriRuntime()) {
    return localStorage.getItem(`${PREVIEW_STORAGE_KEY}.token.${instanceId}`);
  }
  return invoke<string | null>("get_instance_token", { instanceId });
}

export async function updatePreferences(
  preferences: DesktopPreferences,
): Promise<DesktopStateSnapshot> {
  if (!isTauriRuntime()) {
    const state = readPreviewState();
    state.preferences = preferences;
    writePreviewState(state);
    return state;
  }
  return invoke<DesktopStateSnapshot>("update_preferences", { preferences });
}

export async function openWorkspace(instanceId: string, relativePath = "/"): Promise<void> {
  if (!isTauriRuntime()) {
    const state = readPreviewState();
    const target = state.instances.find((i) => i.id === instanceId);
    if (target) {
      window.open(`${target.serverUrl}${relativePath}`, "_blank", "noopener,noreferrer");
    }
    return;
  }
  await invoke("open_workspace", { instanceId, relativePath });
}

export async function startBrowserOAuth(instanceId: string, provider: string): Promise<void> {
  if (!isTauriRuntime()) {
    throw new Error("System browser OAuth handoff requires the native Evalia Desktop app.");
  }
  await invoke("start_browser_oauth", { instanceId, provider });
}

export async function openQuickCaptureWindow(): Promise<void> {
  if (!isTauriRuntime()) {
    window.location.hash = "#quick-capture";
    return;
  }
  await invoke("open_quick_capture");
}

export async function hideQuickCaptureWindow(): Promise<void> {
  if (!isTauriRuntime()) {
    window.location.hash = "#instances";
    return;
  }
  await invoke("hide_quick_capture");
}

export async function openInstanceManagerWindow(): Promise<void> {
  if (!isTauriRuntime()) {
    window.location.hash = "#instances";
    return;
  }
  await invoke("show_instance_manager");
}

export async function getOfflinePayload(): Promise<OfflinePayload | null> {
  if (!isTauriRuntime()) {
    return null;
  }
  return invoke<OfflinePayload | null>("get_offline_payload");
}

export async function refreshDueStatus(): Promise<DueStatusSnapshot> {
  if (!isTauriRuntime()) {
    return { dueCount: 0, nextDueAt: null, lastCheckedAt: new Date().toISOString() };
  }
  return invoke<DueStatusSnapshot>("refresh_due_status");
}

export async function checkForUpdates(): Promise<UpdateCheckResult> {
  if (!isTauriRuntime()) {
    return {
      configured: false,
      available: false,
      currentVersion: "0.5.0-preview",
      message: "Updater is only available in packaged desktop builds.",
    };
  }
  return invoke<UpdateCheckResult>("check_for_updates");
}

export async function installAvailableUpdate(): Promise<void> {
  if (!isTauriRuntime()) return;
  await invoke("install_available_update");
}

export async function proxyHttpRequest(request: ProxyHttpRequest): Promise<ProxyHttpResponse> {
  return invoke<ProxyHttpResponse>("proxy_http_request", { request });
}

/** Returns the finished import, or `{ source, job }` when `preferAsync` was set and the server queued it. */
export async function uploadNativeSourceFile(
  input: NativeUploadFileInput,
): Promise<ImportSourceResponse | QueuedSourceImportResponse> {
  return invoke("upload_native_source_file", { input });
}

export async function pickLocalFileForCapture(): Promise<string | null> {
  if (!isTauriRuntime()) return null;
  const selected = await openFileDialog({
    multiple: false,
    filters: [
      {
        name: "Study Materials",
        extensions: ["pdf", "md", "markdown", "txt", "png", "jpg", "jpeg", "webp"],
      },
    ],
  });
  if (typeof selected === "string") return selected;
  if (Array.isArray(selected) && typeof selected[0] === "string") return selected[0];
  return null;
}

export async function subscribeDesktopEvents(handlers: {
  onStateUpdated?: (state: DesktopStateSnapshot) => void;
  onOffline?: (payload: OfflinePayload) => void;
  onAuthCompleted?: (event: DesktopAuthCompletedEvent) => void;
  onDeepLinkNotice?: (notice: DesktopDeepLinkNotice) => void;
  onShowView?: (view: string) => void;
  onNativeFileDrop?: (paths: string[]) => void;
}): Promise<() => void> {
  if (!isTauriRuntime()) {
    return () => {};
  }

  const unlisteners: UnlistenFn[] = [];
  if (handlers.onStateUpdated) {
    unlisteners.push(
      await listen<DesktopStateSnapshot>("evalia://state-updated", (ev) =>
        handlers.onStateUpdated?.(ev.payload),
      ),
    );
  }
  if (handlers.onOffline) {
    unlisteners.push(
      await listen<OfflinePayload>("evalia://offline", (ev) => handlers.onOffline?.(ev.payload)),
    );
  }
  if (handlers.onAuthCompleted) {
    unlisteners.push(
      await listen<DesktopAuthCompletedEvent>("evalia://auth-completed", (ev) =>
        handlers.onAuthCompleted?.(ev.payload),
      ),
    );
  }
  if (handlers.onDeepLinkNotice) {
    unlisteners.push(
      await listen<DesktopDeepLinkNotice>("evalia://notice", (ev) =>
        handlers.onDeepLinkNotice?.(ev.payload),
      ),
    );
  }
  if (handlers.onShowView) {
    unlisteners.push(
      await listen<string>("evalia://show-view", (ev) => handlers.onShowView?.(ev.payload)),
    );
  }
  if (handlers.onNativeFileDrop) {
    unlisteners.push(
      await listen<{ paths?: string[] }>("tauri://drag-drop", (ev) => {
        if (ev.payload?.paths && ev.payload.paths.length > 0) {
          handlers.onNativeFileDrop?.(ev.payload.paths);
        }
      }),
    );
  }

  return () => {
    for (const unlisten of unlisteners) {
      unlisten();
    }
  };
}
