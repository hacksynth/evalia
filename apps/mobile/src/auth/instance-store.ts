import type { EvaliaInstanceProfile } from "@evalia/sdk";
import * as SecureStore from "expo-secure-store";
import type { LocalePreference } from "../i18n/translations.ts";
import {
  DEFAULT_NOTIFICATION_SETTINGS,
  type NotificationSettings,
} from "../lib/notifications.ts";
import type { ThemeMode } from "../theme/tokens.ts";

const INSTANCES_KEY = "evalia.instances.v1";
const ACTIVE_INSTANCE_KEY = "evalia.active_instance.v1";
const PREFS_KEY = "evalia.preferences.v1";

function tokenKeyForInstance(instanceId: string): string {
  // expo-secure-store keys must contain only alphanumeric, ".", "-", "_"
  const safe = instanceId.replace(/[^a-zA-Z0-9._-]/g, "_");
  return `evalia.token.${safe}`;
}

export interface StoredAppPreferences {
  themeMode: ThemeMode;
  localePreference: LocalePreference;
  notifications: NotificationSettings;
}

export const DEFAULT_APP_PREFERENCES: StoredAppPreferences = {
  themeMode: "system",
  localePreference: "auto",
  notifications: DEFAULT_NOTIFICATION_SETTINGS,
};

export async function loadInstances(): Promise<EvaliaInstanceProfile[]> {
  try {
    const raw = await SecureStore.getItemAsync(INSTANCES_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as unknown;
    return Array.isArray(parsed) ? (parsed as EvaliaInstanceProfile[]) : [];
  } catch {
    return [];
  }
}

export async function saveInstances(instances: EvaliaInstanceProfile[]): Promise<void> {
  await SecureStore.setItemAsync(INSTANCES_KEY, JSON.stringify(instances));
}

export async function loadActiveInstanceId(): Promise<string | null> {
  try {
    return (await SecureStore.getItemAsync(ACTIVE_INSTANCE_KEY)) || null;
  } catch {
    return null;
  }
}

export async function saveActiveInstanceId(instanceId: string | null): Promise<void> {
  if (!instanceId) {
    await SecureStore.deleteItemAsync(ACTIVE_INSTANCE_KEY);
    return;
  }
  await SecureStore.setItemAsync(ACTIVE_INSTANCE_KEY, instanceId);
}

export async function loadInstanceToken(instanceId: string): Promise<string | null> {
  try {
    return (await SecureStore.getItemAsync(tokenKeyForInstance(instanceId))) || null;
  } catch {
    return null;
  }
}

export async function saveInstanceToken(instanceId: string, token: string | null): Promise<void> {
  const key = tokenKeyForInstance(instanceId);
  if (!token) {
    await SecureStore.deleteItemAsync(key);
    return;
  }
  await SecureStore.setItemAsync(key, token);
}

export async function loadPreferences(): Promise<StoredAppPreferences> {
  try {
    const raw = await SecureStore.getItemAsync(PREFS_KEY);
    if (!raw) return DEFAULT_APP_PREFERENCES;
    const parsed = JSON.parse(raw) as Partial<StoredAppPreferences>;
    return {
      themeMode: parsed.themeMode ?? "system",
      localePreference: parsed.localePreference ?? "auto",
      notifications: {
        ...DEFAULT_NOTIFICATION_SETTINGS,
        ...(parsed.notifications ?? {}),
      },
    };
  } catch {
    return DEFAULT_APP_PREFERENCES;
  }
}

export async function savePreferences(prefs: StoredAppPreferences): Promise<void> {
  await SecureStore.setItemAsync(PREFS_KEY, JSON.stringify(prefs));
}
