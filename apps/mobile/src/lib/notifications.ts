import type { EvaliaLocale } from "@evalia/sdk";

export interface NotificationSettings {
  enabled: boolean;
  dailyHour: number; // 0-23
  dailyMinute: number; // 0-59
  quietHoursEnabled: boolean;
  quietStartHour: number; // default 22
  quietEndHour: number; // default 8
}

export const DEFAULT_NOTIFICATION_SETTINGS: NotificationSettings = {
  enabled: false,
  dailyHour: 20,
  dailyMinute: 0,
  quietHoursEnabled: true,
  quietStartHour: 22,
  quietEndHour: 8,
};

export interface PlannedNotification {
  id: string;
  kind: "due_batch" | "daily_reminder";
  fireAt: Date;
  title: string;
  body: string;
  dueCount: number;
}

/**
 * Checks whether a given local Date falls within the configured quiet hours window.
 * Supports wrap-around windows such as 22:00 -> 08:00 as well as daytime windows.
 */
export function isInQuietHours(date: Date, settings: NotificationSettings): boolean {
  if (!settings.quietHoursEnabled) return false;
  const hour = date.getHours();
  const { quietStartHour, quietEndHour } = settings;
  if (quietStartHour === quietEndHour) return false;
  if (quietStartHour > quietEndHour) {
    // Overnight window e.g. 22 -> 8
    return hour >= quietStartHour || hour < quietEndHour;
  }
  return hour >= quietStartHour && hour < quietEndHour;
}

/**
 * Shifts a target timestamp out of quiet hours if needed (to quietEndHour:00).
 */
export function adjustForQuietHours(date: Date, settings: NotificationSettings): Date {
  if (!isInQuietHours(date, settings)) {
    return new Date(date.getTime());
  }

  const shifted = new Date(date.getTime());
  const { quietStartHour, quietEndHour } = settings;
  if (quietStartHour > quietEndHour && shifted.getHours() >= quietStartHour) {
    shifted.setDate(shifted.getDate() + 1);
  }
  shifted.setHours(quietEndHour, 0, 0, 0);
  return shifted;
}

/**
 * Computes a local FSRS notification schedule from due card timestamps.
 * Runs 100% on-device with zero remote push server dependency.
 */
export function computeNotificationPlan(
  dueAtIsoList: string[],
  settings: NotificationSettings,
  locale: EvaliaLocale = "en",
  now: Date = new Date(),
): PlannedNotification[] {
  if (!settings.enabled) return [];

  const plan: PlannedNotification[] = [];
  const nowMs = now.getTime();
  const minFutureMs = nowMs + 60_000; // never schedule within the next 60s

  const parsedDueDates = dueAtIsoList
    .map((iso) => new Date(iso))
    .filter((d) => !Number.isNaN(d.getTime()))
    .sort((a, b) => a.getTime() - b.getTime());

  // 1. Next upcoming due batch notification (within the next 7 days)
  const sevenDaysMs = nowMs + 7 * 24 * 60 * 60 * 1000;
  const upcoming = parsedDueDates.filter((d) => d.getTime() > minFutureMs && d.getTime() <= sevenDaysMs);
  const alreadyDueCount = parsedDueDates.filter((d) => d.getTime() <= minFutureMs).length;

  if (upcoming.length > 0) {
    const firstUpcoming = upcoming[0]!;
    // Group cards due within a 30-minute window around the earliest upcoming card
    const batchCutoffMs = firstUpcoming.getTime() + 30 * 60_000;
    const batchCount =
      alreadyDueCount + upcoming.filter((d) => d.getTime() <= batchCutoffMs).length;

    const fireAt = adjustForQuietHours(firstUpcoming, settings);
    if (fireAt.getTime() > minFutureMs) {
      plan.push({
        id: "evalia-fsrs-due-batch",
        kind: "due_batch",
        fireAt,
        dueCount: batchCount,
        title: locale === "zh-CN" ? "Evalia 复习提醒" : "Evalia Review Ready",
        body:
          locale === "zh-CN"
            ? `你有 ${batchCount} 张 FSRS 卡片已到期，趁记忆清晰快速巩固吧。`
            : `You have ${batchCount} FSRS card${batchCount === 1 ? "" : "s"} due for review.`,
      });
    }
  }

  // 2. Daily reminder at user's preferred time (for the next 3 days so it survives without background fetch)
  const totalDueByTomorrow = parsedDueDates.filter(
    (d) => d.getTime() <= nowMs + 36 * 60 * 60 * 1000,
  ).length;

  for (let dayOffset = 0; dayOffset < 3; dayOffset++) {
    const candidate = new Date(now.getTime());
    candidate.setDate(candidate.getDate() + dayOffset);
    candidate.setHours(settings.dailyHour, settings.dailyMinute, 0, 0);

    if (candidate.getTime() <= minFutureMs) continue;
    const adjusted = adjustForQuietHours(candidate, settings);

    // Avoid firing within 45 minutes of the due_batch reminder
    const tooCloseToBatch = plan.some(
      (existing) => Math.abs(existing.fireAt.getTime() - adjusted.getTime()) < 45 * 60_000,
    );
    if (tooCloseToBatch) continue;

    const countHint = dayOffset === 0 ? Math.max(alreadyDueCount, totalDueByTomorrow) : totalDueByTomorrow;
    plan.push({
      id: `evalia-fsrs-daily-${dayOffset}`,
      kind: "daily_reminder",
      fireAt: adjusted,
      dueCount: countHint,
      title: locale === "zh-CN" ? "Evalia 每日复习" : "Daily Study Reminder",
      body:
        countHint > 0
          ? locale === "zh-CN"
            ? `今天还有约 ${countHint} 张到期卡片待巩固，打开 Evalia 保持学习连胜。`
            : `About ${countHint} card${countHint === 1 ? "" : "s"} are ready for spaced review.`
          : locale === "zh-CN"
            ? "打开 Evalia 回顾知识点，保持你的记忆曲线稳定。"
            : "Open Evalia for a quick review session to keep your streak alive.",
    });
  }

  return plan.sort((a, b) => a.fireAt.getTime() - b.fireAt.getTime());
}
