import type { EvaliaLocale, SubjectSummary } from "@evalia/sdk";
import { Ionicons } from "@expo/vector-icons";
import { useFocusEffect, useRouter } from "expo-router";
import { useCallback, useMemo, useState } from "react";
import {
  ActivityIndicator,
  FlatList,
  Modal,
  Pressable,
  RefreshControl,
  StyleSheet,
  Text,
  TextInput,
  View,
} from "react-native";
import { useAuth } from "../../src/auth/AuthContext.tsx";
import { Badge, Banner, Button, Card, EmptyState } from "../../src/components/UiPrimitives.tsx";
import { useI18n } from "../../src/i18n/I18nProvider.tsx";
import { useTheme } from "../../src/theme/ThemeProvider.tsx";
import { RADIUS, SPACING } from "../../src/theme/tokens.ts";

export default function SubjectsTabScreen() {
  const { colors } = useTheme();
  const { t, fmt, locale } = useI18n();
  const router = useRouter();
  const { client, repo, activeInstance, isOnline } = useAuth();

  const [subjects, setSubjects] = useState<SubjectSummary[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [usingOfflineCache, setUsingOfflineCache] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [search, setSearch] = useState("");

  // Create Subject Modal state
  const [showCreate, setShowCreate] = useState(false);
  const [newTitle, setNewTitle] = useState("");
  const [newDesc, setNewDesc] = useState("");
  const [newGoal, setNewGoal] = useState("");
  const [newLang, setNewLang] = useState<EvaliaLocale>(locale);
  const [creating, setCreating] = useState(false);

  const loadSubjects = useCallback(
    async (isPullRefresh = false) => {
      if (!activeInstance) return;
      if (isPullRefresh) setRefreshing(true);
      else setLoading(true);
      setError(null);

      try {
        if (client && isOnline) {
          const remote = await client.listSubjects();
          setSubjects(remote);
          setUsingOfflineCache(false);
          if (repo) {
            await repo.saveSubjects(activeInstance.id, remote);
          }
          return;
        }
        throw new Error("offline");
      } catch (err) {
        if (repo) {
          const cached = await repo.getCachedSubjects(activeInstance.id);
          setSubjects(cached);
          setUsingOfflineCache(true);
          if (cached.length === 0 && isOnline && err instanceof Error && err.message !== "offline") {
            setError(err.message);
          }
        } else if (err instanceof Error && err.message !== "offline") {
          setError(err.message);
        }
      } finally {
        setLoading(false);
        setRefreshing(false);
      }
    },
    [client, repo, activeInstance, isOnline],
  );

  useFocusEffect(
    useCallback(() => {
      void loadSubjects(false);
    }, [loadSubjects]),
  );

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return subjects;
    return subjects.filter(
      (s) =>
        s.title.toLowerCase().includes(q) ||
        (s.description ?? "").toLowerCase().includes(q),
    );
  }, [subjects, search]);

  const handleCreateSubject = async () => {
    if (!client || !newTitle.trim()) return;
    setCreating(true);
    setError(null);
    try {
      const created = await client.createSubject({
        title: newTitle.trim(),
        description: newDesc.trim() || undefined,
        goalPrompt: newGoal.trim() || undefined,
        language: newLang,
      });
      setShowCreate(false);
      setNewTitle("");
      setNewDesc("");
      setNewGoal("");
      await loadSubjects(false);
      router.push({ pathname: "/subject/[id]", params: { id: created.id } });
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setCreating(false);
    }
  };

  return (
    <View style={[styles.container, { backgroundColor: colors.canvas }]}>
      <View style={styles.topControls}>
        {usingOfflineCache || !isOnline ? (
          <Banner text={t.common.offlineBanner} tone="warning" />
        ) : null}
        {activeInstance?.insecureLan ? (
          <Banner text={t.common.insecureLanWarning} tone="warning" />
        ) : null}
        {error ? <Banner text={error} tone="error" actionLabel={t.common.retry} onAction={() => void loadSubjects(false)} /> : null}

        <View style={styles.searchRow}>
          <View
            style={[
              styles.searchBox,
              {
                backgroundColor: colors.canvasElevated,
                borderColor: colors.hairline,
              },
            ]}
          >
            <Ionicons name="search" size={16} color={colors.mute} />
            <TextInput
              value={search}
              onChangeText={setSearch}
              placeholder={t.subjects.searchPlaceholder}
              placeholderTextColor={colors.faint}
              style={[styles.searchInput, { color: colors.ink }]}
            />
          </View>
          <Pressable
            onPress={() => {
              setNewLang(locale);
              setShowCreate(true);
            }}
            disabled={!isOnline}
            style={({ pressed }) => [
              styles.addBtn,
              {
                backgroundColor: colors.primary,
                opacity: !isOnline ? 0.45 : pressed ? 0.8 : 1,
              },
            ]}
          >
            <Ionicons name="add" size={22} color={colors.onPrimary} />
          </Pressable>
        </View>
      </View>

      {loading && subjects.length === 0 ? (
        <View style={styles.center}>
          <ActivityIndicator size="large" color={colors.ink} />
        </View>
      ) : (
        <FlatList
          data={filtered}
          keyExtractor={(item) => item.id}
          contentContainerStyle={styles.listContent}
          refreshControl={
            <RefreshControl
              refreshing={refreshing}
              onRefresh={() => void loadSubjects(true)}
              tintColor={colors.ink}
            />
          }
          ListEmptyComponent={
            <EmptyState
              icon={<Ionicons name="book-outline" size={40} color={colors.mute} />}
              title={t.subjects.emptyTitle}
              body={t.subjects.emptyBody}
              action={
                isOnline ? (
                  <Button
                    label={t.subjects.newSubject}
                    onPress={() => setShowCreate(true)}
                  />
                ) : undefined
              }
            />
          }
          renderItem={({ item }) => {
            const masteryPct = Math.round(Math.max(0, Math.min(1, item.averageMastery)) * 100);
            return (
              <Pressable
                onPress={() =>
                  router.push({ pathname: "/subject/[id]", params: { id: item.id } })
                }
                style={({ pressed }) => [{ opacity: pressed ? 0.85 : 1 }]}
              >
                <Card style={styles.subjectCard}>
                  <View style={styles.cardHeader}>
                    <Text style={[styles.subjectTitle, { color: colors.ink }]} numberOfLines={2}>
                      {item.title}
                    </Text>
                    <Ionicons name="chevron-forward" size={18} color={colors.mute} />
                  </View>

                  {item.description ? (
                    <Text style={[styles.subjectDesc, { color: colors.body }]} numberOfLines={2}>
                      {item.description}
                    </Text>
                  ) : null}

                  <View style={styles.badgeRow}>
                    {item.dueCount > 0 ? (
                      <Badge
                        label={fmt(t.subjects.dueBadge, { count: item.dueCount })}
                        color={colors.linkDeep}
                        backgroundColor={colors.linkSoft}
                      />
                    ) : null}
                    {item.atRiskCount > 0 ? (
                      <Badge
                        label={fmt(t.subjects.atRiskBadge, { count: item.atRiskCount })}
                        color={colors.error}
                        backgroundColor={colors.errorSoft}
                      />
                    ) : null}
                    <Badge label={fmt(t.subjects.nodesCount, { count: item.nodeCount })} />
                    <Badge label={fmt(t.subjects.sourcesCount, { count: item.sourceCount })} />
                    {usingOfflineCache ? (
                      <Badge
                        label={t.subjects.offlineCached}
                        color={colors.success}
                        backgroundColor={colors.successSoft}
                      />
                    ) : null}
                  </View>

                  <View style={styles.masteryWrap}>
                    <View style={styles.masteryHeader}>
                      <Text style={[styles.masteryLabel, { color: colors.mute }]}>
                        {t.subjects.masteryLabel}
                      </Text>
                      <Text style={[styles.masteryPct, { color: colors.ink }]}>
                        {masteryPct}%
                      </Text>
                    </View>
                    <View style={[styles.progressTrack, { backgroundColor: colors.hairlineSoft }]}>
                      <View
                        style={[
                          styles.progressFill,
                          {
                            width: `${masteryPct}%`,
                            backgroundColor: masteryPct >= 75 ? colors.success : colors.link,
                          },
                        ]}
                      />
                    </View>
                  </View>
                </Card>
              </Pressable>
            );
          }}
        />
      )}

      {/* Create Subject Modal */}
      <Modal
        visible={showCreate}
        animationType="slide"
        transparent
        onRequestClose={() => setShowCreate(false)}
      >
        <View style={[styles.modalOverlay, { backgroundColor: colors.overlay }]}>
          <View style={[styles.modalSheet, { backgroundColor: colors.canvasElevated }]}>
            <View style={styles.modalHeader}>
              <Text style={[styles.modalTitle, { color: colors.ink }]}>
                {t.subjects.newSubject}
              </Text>
              <Pressable onPress={() => setShowCreate(false)} hitSlop={10}>
                <Ionicons name="close" size={22} color={colors.mute} />
              </Pressable>
            </View>

            <Text style={[styles.fieldLabel, { color: colors.body }]}>{t.subjects.titleLabel}</Text>
            <TextInput
              value={newTitle}
              onChangeText={setNewTitle}
              placeholder={t.subjects.titlePlaceholder}
              placeholderTextColor={colors.faint}
              style={[
                styles.input,
                { color: colors.ink, backgroundColor: colors.canvas, borderColor: colors.hairlineStrong },
              ]}
            />

            <Text style={[styles.fieldLabel, { color: colors.body }]}>
              {t.subjects.descriptionLabel}
            </Text>
            <TextInput
              value={newDesc}
              onChangeText={setNewDesc}
              placeholder={t.subjects.descriptionPlaceholder}
              placeholderTextColor={colors.faint}
              multiline
              style={[
                styles.input,
                styles.multiline,
                { color: colors.ink, backgroundColor: colors.canvas, borderColor: colors.hairlineStrong },
              ]}
            />

            <Text style={[styles.fieldLabel, { color: colors.body }]}>{t.subjects.goalLabel}</Text>
            <TextInput
              value={newGoal}
              onChangeText={setNewGoal}
              placeholder={t.subjects.goalPlaceholder}
              placeholderTextColor={colors.faint}
              style={[
                styles.input,
                { color: colors.ink, backgroundColor: colors.canvas, borderColor: colors.hairlineStrong },
              ]}
            />

            <Text style={[styles.fieldLabel, { color: colors.body }]}>
              {t.subjects.languageLabel}
            </Text>
            <View style={styles.langRow}>
              {(["zh-CN", "en"] as const).map((langOption) => {
                const active = newLang === langOption;
                return (
                  <Pressable
                    key={langOption}
                    onPress={() => setNewLang(langOption)}
                    style={[
                      styles.langChip,
                      {
                        borderColor: active ? colors.primary : colors.hairlineStrong,
                        backgroundColor: active ? colors.primary : colors.canvas,
                      },
                    ]}
                  >
                    <Text
                      style={{
                        color: active ? colors.onPrimary : colors.ink,
                        fontWeight: "600",
                        fontSize: 13,
                      }}
                    >
                      {langOption === "zh-CN" ? "简体中文" : "English"}
                    </Text>
                  </Pressable>
                );
              })}
            </View>

            <View style={styles.modalActions}>
              <Button
                label={t.common.cancel}
                variant="secondary"
                onPress={() => setShowCreate(false)}
                style={styles.flex}
              />
              <Button
                label={creating ? t.subjects.creating : t.subjects.createButton}
                onPress={() => void handleCreateSubject()}
                loading={creating}
                disabled={!newTitle.trim()}
                style={styles.flex}
              />
            </View>
          </View>
        </View>
      </Modal>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  flex: { flex: 1 },
  center: { flex: 1, alignItems: "center", justifyContent: "center" },
  topControls: {
    paddingHorizontal: SPACING.lg,
    paddingTop: SPACING.md,
    gap: SPACING.sm,
  },
  searchRow: {
    flexDirection: "row",
    gap: SPACING.sm,
    alignItems: "center",
  },
  searchBox: {
    flex: 1,
    flexDirection: "row",
    alignItems: "center",
    gap: SPACING.sm,
    borderWidth: 1,
    borderRadius: RADIUS.sm,
    paddingHorizontal: SPACING.md,
    height: 42,
  },
  searchInput: {
    flex: 1,
    fontSize: 15,
  },
  addBtn: {
    width: 42,
    height: 42,
    borderRadius: RADIUS.sm,
    alignItems: "center",
    justifyContent: "center",
  },
  listContent: {
    padding: SPACING.lg,
    gap: SPACING.md,
    paddingBottom: 32,
  },
  subjectCard: {
    gap: SPACING.sm,
  },
  cardHeader: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: SPACING.sm,
  },
  subjectTitle: {
    fontSize: 17,
    fontWeight: "700",
    letterSpacing: -0.3,
    flex: 1,
  },
  subjectDesc: {
    fontSize: 14,
    lineHeight: 20,
  },
  badgeRow: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 6,
  },
  masteryWrap: {
    marginTop: 4,
    gap: 5,
  },
  masteryHeader: {
    flexDirection: "row",
    justifyContent: "space-between",
  },
  masteryLabel: {
    fontSize: 12,
    fontWeight: "500",
  },
  masteryPct: {
    fontSize: 12,
    fontWeight: "700",
  },
  progressTrack: {
    height: 6,
    borderRadius: RADIUS.full,
    overflow: "hidden",
  },
  progressFill: {
    height: "100%",
    borderRadius: RADIUS.full,
  },
  modalOverlay: {
    flex: 1,
    justifyContent: "flex-end",
  },
  modalSheet: {
    borderTopLeftRadius: RADIUS.lg,
    borderTopRightRadius: RADIUS.lg,
    padding: SPACING.xl,
    gap: SPACING.sm,
  },
  modalHeader: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    marginBottom: SPACING.xs,
  },
  modalTitle: {
    fontSize: 18,
    fontWeight: "700",
  },
  fieldLabel: {
    fontSize: 13,
    fontWeight: "600",
    marginTop: 4,
  },
  input: {
    minHeight: 42,
    borderWidth: 1,
    borderRadius: RADIUS.sm,
    paddingHorizontal: SPACING.md,
    paddingVertical: 8,
    fontSize: 15,
  },
  multiline: {
    minHeight: 72,
    textAlignVertical: "top",
  },
  langRow: {
    flexDirection: "row",
    gap: SPACING.sm,
    marginTop: 4,
  },
  langChip: {
    paddingHorizontal: SPACING.lg,
    paddingVertical: 8,
    borderRadius: RADIUS.sm,
    borderWidth: 1,
  },
  modalActions: {
    flexDirection: "row",
    gap: SPACING.sm,
    marginTop: SPACING.lg,
  },
});
