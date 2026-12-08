import type { ConceptNode, PracticeItem } from "@evalia/sdk";
import { Ionicons } from "@expo/vector-icons";
import { Stack, useFocusEffect, useLocalSearchParams, useRouter } from "expo-router";
import { useCallback, useState } from "react";
import {
  ActivityIndicator,
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from "react-native";
import { useAuth } from "../../src/auth/AuthContext.tsx";
import { OfflineMarkdownView } from "../../src/components/OfflineMarkdownView.tsx";
import { Badge, Banner, Button, Card, EmptyState } from "../../src/components/UiPrimitives.tsx";
import { useI18n } from "../../src/i18n/I18nProvider.tsx";
import { useTheme } from "../../src/theme/ThemeProvider.tsx";
import {
  getMasteryColor,
  getMasterySoftBg,
  RADIUS,
  SPACING,
} from "../../src/theme/tokens.ts";

export default function LessonReaderScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { colors } = useTheme();
  const { t, fmt } = useI18n();
  const router = useRouter();
  const { client, repo, activeInstance, isOnline } = useAuth();

  const [node, setNode] = useState<ConceptNode | null>(null);
  const [practiceItems, setPracticeItems] = useState<PracticeItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [generatingLesson, setGeneratingLesson] = useState(false);
  const [generatingCards, setGeneratingCards] = useState(false);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [offlineMode, setOfflineMode] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [showCitations, setShowCitations] = useState(false);

  const loadNode = useCallback(async () => {
    if (!id || !activeInstance) return;
    setLoading(true);
    setError(null);

    try {
      if (client && isOnline) {
        const res = await client.getNode(id);
        setNode(res.node);
        setPracticeItems(res.practiceItems);
        setOfflineMode(false);
        if (repo) {
          await repo.saveNode(activeInstance.id, res.node);
        }
        return;
      }
      throw new Error("offline");
    } catch (err) {
      if (repo) {
        const cached = await repo.getCachedNode(activeInstance.id, id);
        if (cached) {
          setNode(cached);
          setOfflineMode(true);
          return;
        }
      }
      if (err instanceof Error && err.message !== "offline") {
        setError(err.message);
      }
    } finally {
      setLoading(false);
    }
  }, [id, activeInstance, client, repo, isOnline]);

  useFocusEffect(
    useCallback(() => {
      void loadNode();
    }, [loadNode]),
  );

  const handleGenerateLesson = async () => {
    if (!client || !id || !activeInstance) return;
    setGeneratingLesson(true);
    setError(null);
    try {
      const updated = await client.generateLesson(id);
      setNode(updated);
      if (repo) {
        await repo.saveNode(activeInstance.id, updated);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setGeneratingLesson(false);
    }
  };

  const handleGenerateCards = async () => {
    if (!client || !id) return;
    setGeneratingCards(true);
    setError(null);
    setStatusMessage(null);
    try {
      const items = await client.generatePracticeItems(id, { count: 4 });
      setPracticeItems((prev) => [...prev, ...items]);
      setStatusMessage(fmt(t.lesson.cardsCreated, { count: items.length }));
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setGeneratingCards(false);
    }
  };

  if (loading && !node) {
    return (
      <View style={[styles.center, { backgroundColor: colors.canvas }]}>
        <ActivityIndicator size="large" color={colors.ink} />
      </View>
    );
  }

  const citations = node?.sourceCitations ?? [];

  return (
    <View style={[styles.container, { backgroundColor: colors.canvas }]}>
      <Stack.Screen options={{ title: node?.title ?? t.lesson.title }} />

      <ScrollView contentContainerStyle={styles.scroll}>
        {offlineMode || !isOnline ? (
          <Banner text={t.lesson.offlineNotice} tone="warning" />
        ) : null}
        {statusMessage ? <Banner text={statusMessage} tone="success" /> : null}
        {error ? <Banner text={error} tone="error" /> : null}

        {node ? (
          <>
            <View style={styles.headerBlock}>
              <Text style={[styles.title, { color: colors.ink }]}>{node.title}</Text>
              {node.summary ? (
                <Text style={[styles.summary, { color: colors.body }]}>{node.summary}</Text>
              ) : null}
              <View style={styles.badges}>
                <Badge
                  label={t.subjectDetail.mastery[node.masteryStatus]}
                  color={getMasteryColor(node.masteryStatus, colors)}
                  backgroundColor={getMasterySoftBg(node.masteryStatus, colors)}
                />
                {citations.length > 0 ? (
                  <Pressable onPress={() => setShowCitations(true)}>
                    <Badge
                      label={fmt(t.lesson.citations, { count: citations.length })}
                      color={colors.linkDeep}
                      backgroundColor={colors.linkSoft}
                    />
                  </Pressable>
                ) : null}
                {practiceItems.length > 0 ? (
                  <Badge label={`${practiceItems.length} cards`} />
                ) : null}
              </View>
            </View>

            {node.learningObjectives.length > 0 ? (
              <Card style={styles.objectivesCard}>
                <Text style={[styles.sectionHeading, { color: colors.ink }]}>
                  {t.lesson.objectives}
                </Text>
                {node.learningObjectives.map((obj) => (
                  <View key={obj} style={styles.objectiveRow}>
                    <Ionicons name="checkmark-circle-outline" size={16} color={colors.success} />
                    <Text style={[styles.objectiveText, { color: colors.body }]}>{obj}</Text>
                  </View>
                ))}
              </Card>
            ) : null}

            {/* Offline KaTeX + Markdown Lesson Content */}
            {node.lessonMarkdown && node.lessonMarkdown.trim().length > 0 ? (
              <Card style={styles.lessonCard}>
                <OfflineMarkdownView markdown={node.lessonMarkdown} minHeight={200} />
              </Card>
            ) : (
              <EmptyState
                icon={<Ionicons name="document-text-outline" size={40} color={colors.mute} />}
                title={t.lesson.emptyBody}
                action={
                  isOnline ? (
                    <Button
                      label={
                        generatingLesson ? t.lesson.generatingLesson : t.lesson.generateLesson
                      }
                      onPress={() => void handleGenerateLesson()}
                      loading={generatingLesson}
                    />
                  ) : undefined
                }
              />
            )}
          </>
        ) : null}
      </ScrollView>

      {/* Persistent Study Action Footer */}
      {node ? (
        <View
          style={[
            styles.footerBar,
            {
              backgroundColor: colors.canvasElevated,
              borderTopColor: colors.hairline,
            },
          ]}
        >
          <Button
            label={t.lesson.askTutor}
            variant="secondary"
            onPress={() =>
              router.push({ pathname: "/tutor/[nodeId]", params: { nodeId: node.id } })
            }
            icon={<Ionicons name="chatbubble-ellipses-outline" size={16} color={colors.ink} />}
            style={styles.flex}
          />
          {citations.length > 0 ? (
            <Pressable
              onPress={() => setShowCitations(true)}
              style={[
                styles.iconActionBtn,
                { borderColor: colors.hairlineStrong, backgroundColor: colors.canvas },
              ]}
            >
              <Ionicons name="library-outline" size={18} color={colors.ink} />
            </Pressable>
          ) : null}
          {isOnline && practiceItems.length === 0 ? (
            <Button
              label={generatingCards ? t.lesson.generatingCards : t.lesson.generateCards}
              onPress={() => void handleGenerateCards()}
              loading={generatingCards}
              style={styles.flex}
            />
          ) : (
            <Button
              label={t.lesson.practiceNode}
              onPress={() =>
                router.push({
                  pathname: "/(tabs)/practice",
                  params: { conceptNodeId: node.id, subjectId: node.subjectId },
                })
              }
              icon={<Ionicons name="flash" size={16} color={colors.onPrimary} />}
              style={styles.flex}
            />
          )}
        </View>
      ) : null}

      {/* Source Citations Drawer Modal */}
      <Modal
        visible={showCitations}
        animationType="slide"
        transparent
        onRequestClose={() => setShowCitations(false)}
      >
        <View style={[styles.modalOverlay, { backgroundColor: colors.overlay }]}>
          <View style={[styles.modalSheet, { backgroundColor: colors.canvasElevated }]}>
            <View style={styles.modalHeader}>
              <Text style={[styles.modalTitle, { color: colors.ink }]}>
                {t.lesson.citationsTitle}
              </Text>
              <Pressable onPress={() => setShowCitations(false)} hitSlop={10}>
                <Ionicons name="close" size={22} color={colors.mute} />
              </Pressable>
            </View>
            <ScrollView contentContainerStyle={styles.citationList}>
              {citations.length === 0 ? (
                <Text style={{ color: colors.mute }}>{t.lesson.noCitations}</Text>
              ) : (
                citations.map((cit) => (
                  <Card key={`${cit.chunkId}-${cit.sourceId}-${cit.pageNumber ?? 0}`} style={styles.citationCard}>
                    <View style={styles.citationHeader}>
                      <Text style={[styles.citationSource, { color: colors.ink }]} numberOfLines={1}>
                        {cit.sourceTitle}
                      </Text>
                      {cit.pageNumber ? (
                        <Badge label={fmt(t.lesson.pageLabel, { page: cit.pageNumber })} />
                      ) : null}
                    </View>
                    {cit.headingPath && cit.headingPath.length > 0 ? (
                      <Text style={[styles.citationPath, { color: colors.mute }]}>
                        {cit.headingPath.join(" › ")}
                      </Text>
                    ) : null}
                    <Text style={[styles.citationExcerpt, { color: colors.body }]}>
                      “{cit.excerpt}”
                    </Text>
                  </Card>
                ))
              )}
            </ScrollView>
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
  scroll: {
    padding: SPACING.lg,
    gap: SPACING.md,
    paddingBottom: 28,
  },
  headerBlock: {
    gap: SPACING.xs,
  },
  title: {
    fontSize: 22,
    fontWeight: "700",
    letterSpacing: -0.4,
  },
  summary: {
    fontSize: 15,
    lineHeight: 22,
  },
  badges: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 6,
    marginTop: 4,
  },
  objectivesCard: {
    gap: SPACING.sm,
  },
  sectionHeading: {
    fontSize: 14,
    fontWeight: "700",
  },
  objectiveRow: {
    flexDirection: "row",
    alignItems: "flex-start",
    gap: SPACING.sm,
  },
  objectiveText: {
    flex: 1,
    fontSize: 14,
    lineHeight: 20,
  },
  lessonCard: {
    padding: SPACING.md,
  },
  footerBar: {
    flexDirection: "row",
    alignItems: "center",
    gap: SPACING.sm,
    paddingHorizontal: SPACING.lg,
    paddingVertical: SPACING.md,
    borderTopWidth: StyleSheet.hairlineWidth,
  },
  iconActionBtn: {
    width: 44,
    height: 44,
    borderRadius: RADIUS.sm,
    borderWidth: 1,
    alignItems: "center",
    justifyContent: "center",
  },
  modalOverlay: {
    flex: 1,
    justifyContent: "flex-end",
  },
  modalSheet: {
    maxHeight: "78%",
    borderTopLeftRadius: RADIUS.lg,
    borderTopRightRadius: RADIUS.lg,
    padding: SPACING.xl,
  },
  modalHeader: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    marginBottom: SPACING.md,
  },
  modalTitle: {
    fontSize: 18,
    fontWeight: "700",
  },
  citationList: {
    gap: SPACING.sm,
    paddingBottom: SPACING.xl,
  },
  citationCard: {
    gap: 6,
    padding: SPACING.md,
  },
  citationHeader: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: SPACING.sm,
  },
  citationSource: {
    fontSize: 14,
    fontWeight: "600",
    flex: 1,
  },
  citationPath: {
    fontSize: 12,
  },
  citationExcerpt: {
    fontSize: 13,
    lineHeight: 19,
  },
});
