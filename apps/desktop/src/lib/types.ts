import type {
  ClientBootstrapInfo,
  ClientUser,
  EvaliaAuthMode,
  EvaliaLocale,
} from "@evalia/sdk";

export interface DesktopInstanceRecord {
  id: string;
  name: string;
  serverUrl: string;
  insecureLan: boolean;
  version?: string;
  authMode?: EvaliaAuthMode;
  userEmail?: string;
  userName?: string;
  lastConnectedAt?: string;
  createdAt: string;
  hasToken?: boolean;
}

export interface DesktopPreferences {
  locale: EvaliaLocale;
  theme: "system" | "light" | "dark";
  closeToTray: boolean;
  quickCaptureShortcut: string;
  notificationsEnabled: boolean;
  reminderIntervalMinutes: number;
}

export interface DesktopStateSnapshot {
  instances: DesktopInstanceRecord[];
  activeInstanceId: string | null;
  preferences: DesktopPreferences;
  dueSummary: DueStatusSnapshot;
  updaterConfigured: boolean;
  appVersion: string;
}

export interface DueStatusSnapshot {
  dueCount: number;
  nextDueAt: string | null;
  lastCheckedAt: string | null;
}

export interface OfflinePayload {
  instanceId: string;
  instanceName: string;
  serverUrl: string;
  reason: string;
  occurredAt: string;
}

export interface UpdateCheckResult {
  configured: boolean;
  available: boolean;
  currentVersion: string;
  latestVersion?: string;
  notes?: string;
  message: string;
}

export interface ProxyHttpRequest {
  method: string;
  url: string;
  headers: Record<string, string>;
  bodyText?: string;
  timeoutMs?: number;
}

export interface ProxyHttpResponse {
  status: number;
  statusText: string;
  headers: Record<string, string>;
  bodyText: string;
}

export interface NativeUploadFileInput {
  instanceId: string;
  subjectId: string;
  filePath: string;
  title?: string;
  parserMode?: string;
  /** Ask the server to parse on its background worker (HTTP 202 + job). */
  preferAsync?: boolean;
}

export interface DesktopAuthCompletedEvent {
  instanceId: string;
  user: ClientUser;
  source: "oauth" | "pairing";
}

export interface DesktopDeepLinkNotice {
  kind: "oauth_error" | "pairing_error" | "pairing_success" | "oauth_success" | "info";
  message: string;
}

export interface ProbedServerState {
  normalizedUrl: string;
  insecureLan: boolean;
  warning?: string;
  bootstrap: ClientBootstrapInfo;
}
