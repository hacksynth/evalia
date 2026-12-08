import type { AnalyticsOverviewResponse, MasteryStatus } from "@evalia/sdk";
import { Ionicons } from "@expo/vector-icons";
import { useFocusEffect, useRouter } from "expo-router";
import { useCallback, useState } from "react";
import {
  ActivityIndicator,
  Alert,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Switch,
  Text,
  View,
} from "react-native";
import { useAuth } from "../../src/auth/AuthContext.tsx";
import { Badge, Banner, Button, Card } from "../../src/components/UiPrimitives.tsx";
import { useI18n } from "../../src/i18n/I18nProvider.tsx";
import type { LocalePreference } from "../../src/i18n/translations.ts";
import type { OfflineCacheStats } from "../../src/offline/repository.ts";
import { useTheme } from "../../src/theme/ThemeProvider.tsx";
import {
  getMasteryColor,
  RADIUS,
  SPACING,
  type ThemeMode,
} from "../../src/theme/tokens.ts";

const REMINDER_HOURS = [8, 12, 18, 20, 21] as const;

export default function AnalyticsSettingsTabScreen() {
  const { colors, setMode: setThemeContextMode } = useTheme();
  const { t, fmt, setPreference: setI18nPreference } = useI18n();
  const router = useRouter();
  const {
    client,
    repo,
    activeInstance,
    user,
    isOnline,
    pendingReviewCount,
    syncingReviews,
    preferences,
    scheduledNotificationCount,
    syncPendingReviewsNow,
    prefetchAllOfflineData,
    updateThemeMode,
    updateLocalePreference,
    updateNotificationSettings,
    signOut,
  } = useAuth();

  const [analytics, setAnalytics] = useState<AnalyticsOverviewResponse | null>(null);
  const [cacheStats, setCacheStats] = useState<OfflineCacheStats | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [prefetching, setPrefetching] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const loadData = useCallback(
    async (isPull = false) => {
      if (!activeInstance) return;
      if (isPull) setRefreshing(true);
      else setLoading(true);
      setError(null);

      try {
        if (repo) {
          setCacheStats(await repo.getCacheStats(activeInstance.id));
        }
        if (client && isOnline) {
          const overview = await client.getAnalytics();
          setAnalytics(overview);
        }
      } catch (err) {
        if (isOnline) {
          setError(err instanceof Error ? err.message : String(err));
        }
      } finally {
        setLoading(false);
        setRefreshing(false);
      }
    },
    [activeInstance, client, repo, isOnline],
  );

  useFocusEffect(
    useCallback(() => {
      void loadData(false);
    }, [loadData]),
  );

  const handlePrefetch = async () => {
    setPrefetching(true);
    setNotice(null);
    setError(null);
    try {
      const res = await prefetchAllOfflineData();
      setNotice(
        fmt(t.settings.prefetchDone, {
          subjects: res.subjects,
          nodes: res.nodes,
          cards: res.cards,
        }),
      );
      if (repo && activeInstance) {
        setCacheStats(await repo.getCacheStats(activeInstance.id));
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setPrefetching(false);
    }
  };

  const handleClearCache = () => {
    if (!repo || !activeInstance) return;
    Alert.alert(t.settings.clearCache, t.settings.clearCacheConfirm, [
      { text: t.common.cancel, style: "cancel" },
      {
        text: t.common.confirm,
        style: "destructive",
        onPress: () => {
          void (async () => {
            await repo.clearInstanceCache(activeInstance.id);
            setCacheStats(await repo.getCacheStats(activeInstance.id));
          })();
        },
      },
    ]);
  };

  const handleSignOut = () => {
    Alert.alert(
      t.settings.signOut,
      fmt(t.settings.signOutConfirm, { server: activeInstance?.name ?? "Evalia" }),
      [
        { text: t.common.cancel, style: "cancel" },
        {
          text: t.settings.signOut,
          style: "destructive",
          onPress: () => {
            void (async () => {
              await signOut();
              router.replace("/connect");
            })();
          },
        },
      ],
    );
  };

  const handleThemeChange = async (mode: ThemeMode) => {
    setThemeContextMode(mode);
    await updateThemeMode(mode);
  };

  const handleLocaleChange = async (pref: LocalePreference) => {
    setI18nPreference(pref);
    await updateLocalePreference(pref);
  };

  const heatmapDays = analytics?.reviewHeatmap.days.slice(-30) ?? [];
  const forecastPoints = analytics?.forgettingForecast.points.slice(0, 7) ?? [];
  const masteryDist = analytics?.masteryDistribution;
  const totalMasteryNodes = masteryDist
    ? Object.values(masteryDist).reduce((sum, v) => sum + v, 0)
    : 0;

  const heatmapColorForLevel = (level: 0 | 1 | 2 | 3 | 4): string => {
    switch (level) {
      case 0:
        return colors.hairlineSoft;
      case 1:
        return colors.linkSoft;
      case 2:
        return colors.link;
      case 3:
        return colors.successSoft;
      case 4:
        return colors.success;
    }
  };

  return (
    <ScrollView
      style={[styles.container, { backgroundColor: colors.canvas }]}
      contentContainerStyle={styles.scroll}
      refreshControl={
        <RefreshControl
          refreshing={refreshing}
          onRefresh={() => void loadData(true)}
          tintColor={colors.ink}
        />
      }
    >
      {!isOnline ? <Banner text={t.common.offlineBanner} tone="warning" /> : null}
      {notice ? <Banner text={notice} tone="success" /> : null}
      {error ? <Banner text={error} tone="error" /> : null}

      {/* 1. Learning Analytics Summary */}
      <Text style={[styles.sectionTitle, { color: colors.ink }]}>
        {t.settings.analyticsSection}
      </Text>

      {loading && !analytics ? (
        <Card style={styles.loadingCard}>
          <ActivityIndicator size="small" color={colors.ink} />
        </Card>
      ) : analytics ? (
        <>
          <View style={styles.metricsGrid}>
            <Card style={styles.metricCard}>
              <Text style={[styles.metricValue, { color: colors.link }]}>
                {analytics.summary.dueToday}
              </Text>
              <Text style={[styles.metricLabel, { color: colors.mute }]}>
                {t.settings.dueToday}
              </Text>
            </Card>
            <Card style={styles.metricCard}>
              <Text style={[styles.metricValue, { color: colors.success }]}>
                {Math.round(analytics.summary.retentionRate30d * 100)}%
              </Text>
              <Text style={[styles.metricLabel, { color: colors.mute }]}>
                {t.settings.retention30d}
              </Text>
            </Card>
            <Card style={styles.metricCard}>
              <Text style={[styles.metricValue, { color: colors.ink }]}>
                {fmt(t.settings.streakDays, { days: analytics.summary.currentStreakDays })}
              </Text>
              <Text style={[styles.metricLabel, { color: colors.mute }]}>
                {t.settings.streak}
              </Text>
            </Card>
            <Card style={styles.metricCard}>
              <Text style={[styles.metricValue, { color: colors.violet }]}>
                {Math.round(analytics.summary.currentAvgRetrievability * 100)}%
              </Text>
              <Text style={[styles.metricLabel, { color: colors.mute }]}>
                {t.settings.avgRetrievability}
              </Text>
            </Card>
          </View>

          {/* 30-Day Review Activity Heatmap */}
          {heatmapDays.length > 0 ? (
            <Card style={styles.sectionCard}>
              <View style={styles.rowBetween}>
                <Text style={[styles.cardTitle, { color: colors.ink }]}>
                  {t.settings.heatmapTitle}
                </Text>
                <Text style={[styles.mutedSmall, { color: colors.mute }]}>
                  {analytics.summary.totalReviews30d} reviews
                </Text>
              </View>
              <View style={styles.heatmapGrid}>
                {heatmapDays.map((day) => (
                  <View
                    key={day.date}
                    style={[
                      styles.heatCell,
                      {
                        backgroundColor: heatmapColorForLevel(day.level),
                        borderColor: colors.hairline,
                      },
                    ]}
                  />
                ))}
              </View>
            </Card>
          ) : null}

          {/* 7-Day Forgetting Forecast */}
          {forecastPoints.length > 0 ? (
            <Card style={styles.sectionCard}>
              <Text style={[styles.cardTitle, { color: colors.ink }]}>
                {t.settings.forecastTitle}
              </Text>
              <View style={styles.forecastBars}>
                {forecastPoints.map((pt) => {
                  const pct = Math.round(Math.max(0.08, pt.avgRetrievability) * 100);
                  return (
                    <View key={pt.date} style={styles.forecastCol}>
                      <Text style={[styles.forecastVal, { color: colors.mute }]}>{pct}%</Text>
                      <View style={[styles.barTrack, { backgroundColor: colors.hairlineSoft }]}>
                        <View
                          style={[
                            styles.barFill,
                            {
                              height: `${pct}%`,
                              backgroundColor: pct >= 80 ? colors.success : colors.link,
                            },
                          ]}
                        />
                      </View>
                      <Text style={[styles.forecastDay, { color: colors.mute }]}>
                        +{pt.dayOffset}d
                      </Text>
                    </View>
                  );
                })}
              </View>
            </Card>
          ) : null}

          {/* Mastery Distribution */}
          {masteryDist && totalMasteryNodes > 0 ? (
            <Card style={styles.sectionCard}>
              <Text style={[styles.cardTitle, { color: colors.ink }]}>
                {t.settings.masteryTitle}
              </Text>
              <View style={[styles.stackedBar, { backgroundColor: colors.hairlineSoft }]}>
                {(["mastered", "practicing", "learning", "at_risk", "unstarted"] as MasteryStatus[]).map(
                  (status) => {
                    const count = masteryDist[status] ?? 0;
                    if (count <= 0) return null;
                    return (
                      <View
                        key={status}
                        style={{
                          flex: count,
                          height: "100%",
                          backgroundColor: getMasteryColor(status, colors),
                        }}
                      />
                    );
                  },
                )}
              </View>
              <View style={styles.legendRow}>
                {(["mastered", "practicing", "learning", "at_risk", "unstarted"] as MasteryStatus[]).map(
                  (status) => (
                    <View key={status} style={styles.legendItem}>
                      <View
                        style={[
                          styles.legendDot,
                          { backgroundColor: getMasteryColor(status, colors) },
                        ]}
                      />
                      <Text style={[styles.legendText, { color: colors.body }]}>
                        {t.subjectDetail.mastery[status]} ({masteryDist[status] ?? 0})
                      </Text>
                    </View>
                  ),
                )}
              </View>
            </Card>
          ) : null}
        </>
      ) : null}

      {/* 2. Server & Multi-Instance */}
      <Text style={[styles.sectionTitle, { color: colors.ink }]}>
        {t.settings.instanceSection}
      </Text>
      <Card style={styles.sectionCard}>
        <View style={styles.rowBetween}>
          <View style={styles.flex}>
            <Text style={[styles.cardTitle, { color: colors.ink }]}>
              {activeInstance?.name}
            </Text>
            <Text style={[styles.mutedSmall, { color: colors.mute }]} numberOfLines={1}>
              {activeInstance?.serverUrl}
            </Text>
            {user ? (
              <Text style={[styles.mutedSmall, { color: colors.body, marginTop: 4 }]}>
                {fmt(t.settings.signedInAs, { email: user.email })}
              </Text>
            ) : null}
          </View>
          {activeInstance ? (
            <Badge
              label={activeInstance.insecureLan ? t.connect.lanHttpBadge : t.connect.httpsBadge}
              color={activeInstance.insecureLan ? colors.warningDeep : colors.success}
              backgroundColor={activeInstance.insecureLan ? colors.warningSoft : colors.successSoft}
            />
          ) : null}
        </View>
        <Button
          label={t.settings.switchServer}
          variant="secondary"
          onPress={() => router.push("/instances")}
          icon={<Ionicons name="server-outline" size={16} color={colors.ink} />}
          style={{ marginTop: SPACING.sm }}
        />
      </Card>

      {/* 3. Local FSRS Notifications */}
      <Text style={[styles.sectionTitle, { color: colors.ink }]}>
        {t.settings.notificationsSection}
      </Text>
      <Card style={styles.sectionCard}>
        <View style={styles.rowBetween}>
          <View style={styles.flex}>
            <Text style={[styles.cardTitle, { color: colors.ink }]}>
              {t.settings.notificationsEnable}
            </Text>
            <Text style={[styles.mutedSmall, { color: colors.mute, marginTop: 2 }]}>
              {t.settings.notificationsHint}
            </Text>
          </View>
          <Switch
            value={preferences.notifications.enabled}
            onValueChange={(val) => void updateNotificationSettings({ enabled: val })}
          />
        </View>

        {preferences.notifications.enabled ? (
          <>
            <Text style={[styles.subLabel, { color: colors.body, marginTop: SPACING.sm }]}>
              {t.settings.reminderTime}
            </Text>
            <View style={styles.chipRow}>
              {REMINDER_HOURS.map((hour) => {
                const active = preferences.notifications.dailyHour === hour;
                return (
                  <Pressable
                    key={hour}
                    onPress={() =>
                      void updateNotificationSettings({ dailyHour: hour, dailyMinute: 0 })
                    }
                    style={[
                      styles.choiceChip,
                      {
                        backgroundColor: active ? colors.primary : colors.canvas,
                        borderColor: active ? colors.primary : colors.hairlineStrong,
                      },
                    ]}
                  >
                    <Text
                      style={{
                        color: active ? colors.onPrimary : colors.ink,
                        fontSize: 13,
                        fontWeight: "600",
                      }}
                    >
                      {String(hour).padStart(2, "0")}:00
                    </Text>
                  </Pressable>
                );
              })}
            </View>

            <View style={[styles.rowBetween, { marginTop: SPACING.sm }]}>
              <Text style={[styles.cardSub, { color: colors.ink }]}>
                {t.settings.quietHours}
              </Text>
              <Switch
                value={preferences.notifications.quietHoursEnabled}
                onValueChange={(val) =>
                  void updateNotificationSettings({ quietHoursEnabled: val })
                }
              />
            </View>

            <Text style={[styles.mutedSmall, { color: colors.success, marginTop: 2 }]}>
              {fmt(t.settings.scheduledCount, { count: scheduledNotificationCount })}
            </Text>
          </>
        ) : null}
      </Card>

      {/* 4. Offline Cache & Sync */}
      <Text style={[styles.sectionTitle, { color: colors.ink }]}>
        {t.settings.offlineSection}
      </Text>
      <Card style={styles.sectionCard}>
        {cacheStats ? (
          <Text style={[styles.cardSub, { color: colors.body }]}>
            {fmt(t.settings.cachedStats, {
              subjects: cacheStats.subjectCount,
              nodes: cacheStats.lessonCachedCount,
              cards: cacheStats.practiceItemCount,
            })}
          </Text>
        ) : null}
        {pendingReviewCount > 0 ? (
          <Text style={[styles.mutedSmall, { color: colors.warningDeep }]}>
            {fmt(t.settings.pendingReviewsCount, { count: pendingReviewCount })}
          </Text>
        ) : null}

        <View style={styles.buttonStack}>
          {pendingReviewCount > 0 ? (
            <Button
              label={syncingReviews ? t.practice.syncing : t.settings.syncPendingNow}
              onPress={() => void syncPendingReviewsNow()}
              loading={syncingReviews}
              disabled={!isOnline}
            />
          ) : null}
          <Button
            label={prefetching ? t.settings.prefetching : t.settings.prefetchOffline}
            variant="secondary"
            onPress={() => void handlePrefetch()}
            loading={prefetching}
            disabled={!isOnline}
            icon={<Ionicons name="cloud-download-outline" size={16} color={colors.ink} />}
          />
          <Button
            label={t.settings.clearCache}
            variant="ghost"
            onPress={handleClearCache}
          />
        </View>
      </Card>

      {/* 5. Preferences */}
      <Text style={[styles.sectionTitle, { color: colors.ink }]}>
        {t.settings.preferencesSection}
      </Text>
      <Card style={styles.sectionCard}>
        <Text style={[styles.subLabel, { color: colors.body }]}>{t.settings.themeLabel}</Text>
        <View style={styles.chipRow}>
          {(
            [
              { id: "system", label: t.settings.themeSystem },
              { id: "light", label: t.settings.themeLight },
              { id: "dark", label: t.settings.themeDark },
            ] as const
          ).map((item) => {
            const active = preferences.themeMode === item.id;
            return (
              <Pressable
                key={item.id}
                onPress={() => void handleThemeChange(item.id)}
                style={[
                  styles.choiceChip,
                  {
                    backgroundColor: active ? colors.primary : colors.canvas,
                    borderColor: active ? colors.primary : colors.hairlineStrong,
                  },
                ]}
              >
                <Text
                  style={{
                    color: active ? colors.onPrimary : colors.ink,
                    fontSize: 13,
                    fontWeight: "600",
                  }}
                >
                  {item.label}
                </Text>
              </Pressable>
            );
          })}
        </View>

        <Text style={[styles.subLabel, { color: colors.body, marginTop: SPACING.md }]}>
          {t.settings.languageLabel}
        </Text>
        <View style={styles.chipRow}>
          {(
            [
              { id: "auto", label: t.settings.languageAuto },
              { id: "zh-CN", label: "简体中文" },
              { id: "en", label: "English" },
            ] as const
          ).map((item) => {
            const active = preferences.localePreference === item.id;
            return (
              <Pressable
                key={item.id}
                onPress={() => void handleLocaleChange(item.id)}
                style={[
                  styles.choiceChip,
                  {
                    backgroundColor: active ? colors.primary : colors.canvas,
                    borderColor: active ? colors.primary : colors.hairlineStrong,
                  },
                ]}
              >
                <Text
                  style={{
                    color: active ? colors.onPrimary : colors.ink,
                    fontSize: 13,
                    fontWeight: "600",
                  }}
                >
                  {item.label}
                </Text>
              </Pressable>
            );
          })}
        </View>
      </Card>

      {/* Sign Out */}
      <Button
        label={t.settings.signOut}
        variant="danger"
        onPress={handleSignOut}
        icon={<Ionicons name="log-out-outline" size={18} color={colors.error} />}
      />

      <Text style={[styles.versionFooter, { color: colors.faint }]}>
        {t.settings.versionFooter}
      </Text>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  flex: { flex: 1 },
  scroll: {
    padding: SPACING.lg,
    gap: SPACING.md,
    paddingBottom: 48,
  },
  sectionTitle: {
    fontSize: 15,
    fontWeight: "700",
    letterSpacing: -0.2,
    marginTop: SPACING.xs,
  },
  sectionCard: {
    gap: SPACING.sm,
  },
  loadingCard: {
    alignItems: "center",
    paddingVertical: SPACING.xl,
  },
  metricsGrid: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: SPACING.sm,
  },
  metricCard: {
    width: "48.5%",
    alignItems: "flex-start",
    gap: 2,
    padding: SPACING.md,
  },
  metricValue: {
    fontSize: 24,
    fontWeight: "700",
    letterSpacing: -0.5,
  },
  metricLabel: {
    fontSize: 12,
    fontWeight: "600",
  },
  rowBetween: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: SPACING.md,
  },
  cardTitle: {
    fontSize: 15,
    fontWeight: "600",
  },
  cardSub: {
    fontSize: 14,
  },
  mutedSmall: {
    fontSize: 12,
    lineHeight: 17,
  },
  heatmapGrid: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 5,
    marginTop: 4,
  },
  heatCell: {
    width: 24,
    height: 24,
    borderRadius: 5,
    borderWidth: StyleSheet.hairlineWidth,
  },
  forecastBars: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "flex-end",
    height: 112,
    marginTop: SPACING.sm,
    gap: 6,
  },
  forecastCol: {
    flex: 1,
    alignItems: "center",
    gap: 4,
    height: "100%",
  },
  forecastVal: {
    fontSize: 10,
    fontWeight: "600",
  },
  barTrack: {
    flex: 1,
    width: 18,
    borderRadius: RADIUS.full,
    overflow: "hidden",
    justifyContent: "flex-end",
  },
  barFill: {
    width: "100%",
    borderRadius: RADIUS.full,
  },
  forecastDay: {
    fontSize: 11,
    fontWeight: "600",
  },
  stackedBar: {
    height: 10,
    borderRadius: RADIUS.full,
    overflow: "hidden",
    flexDirection: "row",
  },
  legendRow: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: SPACING.sm,
    marginTop: 4,
  },
  legendItem: {
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
  },
  legendDot: {
    width: 8,
    height: 8,
    borderRadius: 4,
  },
  legendText: {
    fontSize: 12,
  },
  subLabel: {
    fontSize: 13,
    fontWeight: "600",
  },
  chipRow: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: SPACING.sm,
  },
  choiceChip: {
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: RADIUS.sm,
    borderWidth: 1,
  },
  buttonStack: {
    gap: SPACING.sm,
    marginTop: SPACING.xs,
  },
  versionFooter: {
    textAlign: "center",
    fontSize: 12,
    marginTop: SPACING.sm,
  },
});
