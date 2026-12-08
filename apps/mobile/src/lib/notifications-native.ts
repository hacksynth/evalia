import type { EvaliaLocale } from "@evalia/sdk";
import * as Notifications from "expo-notifications";
import { Platform } from "react-native";
import { computeNotificationPlan, type NotificationSettings } from "./notifications.ts";

Notifications.setNotificationHandler({
  handleNotification: async () => ({
    shouldShowAlert: true,
    shouldPlaySound: true,
    shouldSetBadge: true,
    shouldShowBanner: true,
    shouldShowList: true,
  }),
});

const ANDROID_CHANNEL_ID = "evalia-fsrs-reminders";

async function ensureAndroidChannel(): Promise<void> {
  if (Platform.OS !== "android") return;
  await Notifications.setNotificationChannelAsync(ANDROID_CHANNEL_ID, {
    name: "FSRS Study Reminders",
    importance: Notifications.AndroidImportance.DEFAULT,
    vibrationPattern: [0, 200, 100, 200],
    lightColor: "#0070f3",
  });
}

export async function requestNotificationPermission(): Promise<boolean> {
  await ensureAndroidChannel();
  const current = await Notifications.getPermissionsAsync();
  if (current.status === "granted") return true;
  const requested = await Notifications.requestPermissionsAsync();
  return requested.status === "granted";
}

export async function rescheduleLocalFsrsNotifications(
  dueAtIsoList: string[],
  settings: NotificationSettings,
  locale: EvaliaLocale,
): Promise<number> {
  try {
    await Notifications.cancelAllScheduledNotificationsAsync();
    if (!settings.enabled) return 0;

    const granted = await requestNotificationPermission();
    if (!granted) return 0;

    const plan = computeNotificationPlan(dueAtIsoList, settings, locale);
    for (const item of plan) {
      await Notifications.scheduleNotificationAsync({
        content: {
          title: item.title,
          body: item.body,
          data: {
            kind: item.kind,
            route: "/(tabs)/practice",
          },
          ...(Platform.OS === "android" ? { channelId: ANDROID_CHANNEL_ID } : {}),
        },
        trigger: {
          type: Notifications.SchedulableTriggerInputTypes.DATE,
          date: item.fireAt,
        },
      });
    }
    return plan.length;
  } catch {
    return 0;
  }
}

export async function getScheduledNotificationCount(): Promise<number> {
  try {
    const items = await Notifications.getAllScheduledNotificationsAsync();
    return items.length;
  } catch {
    return 0;
  }
}
