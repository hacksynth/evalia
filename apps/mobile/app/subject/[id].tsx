import type { ConceptNode, SourceDocument, Subject } from "@evalia/sdk";
import { Ionicons } from "@expo/vector-icons";
import { Stack, useFocusEffect, useLocalSearchParams, useRouter } from "expo-router";
import { useCallback, useMemo, useState } from "react";
import {
  ActivityIndicator,
  Alert,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from "react-native";
import { useAuth } from "../../src/auth/AuthContext.tsx";
import { Badge, Banner, Button, Card, EmptyState } from "../../src/components/UiPrimitives.tsx";
import { useI18n } from "../../src/i18n/I18nProvider.tsx";
import { useTheme } from "../../src/theme/ThemeProvider.tsx";
import {
  getMasteryColor,
  getMasterySoftBg,
  RADIUS,
  SPACING,
} from "../../src/theme/tokens.ts";

interface TreeItem {
  node: ConceptNode;
  children: TreeItem[];
}

function buildConceptTree(nodes: ConceptNode[]): TreeItem[] {
  const map = new Map<string, TreeItem>();
  for (const node of nodes) {
    map.set(node.id, { node, children: [] });
  }
  const roots: TreeItem[] = [];
  for (const node of nodes) {
    const item = map.get(node.id)!;
    if (node.parentId && map.has(node.parentId)) {
      map.get(node.parentId)!.children.push(item);
    } else {
      roots.push(item);
    }
  }
  const sortItems = (list: TreeItem[]) => {
    list.sort((a, b) => a.node.orderIndex - b.node.orderIndex);
    for (const child of list) sortItems(child.children);
  };
  sortItems(roots);
  return roots;
}

export default function SubjectDetailScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { colors } = useTheme();
  const { t, fmt } = useI18n();
  const router = useRouter();
  const { client, repo, activeInstance, isOnline } = useAuth();

  const [subject, setSubject] = useState<Subject | null>(null);
  const [nodes, setNodes] = useState<ConceptNode[]>([]);
  const [sources, setSources] = useState<SourceDocument[]>([]);
  const [dueCount, setDueCount] = useState(0);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [generatingTree, setGeneratingTree] = useState(false);
  const [offlineMode, setOfflineMode] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [collapsedIds, setCollapsedIds] = useState<Set<string>>(() => new Set());

  const loadDetail = useCallback(
    async (isRefresh = false) => {
      if (!id || !activeInstance) return;
      if (isRefresh) setRefreshing(true);
      else setLoading(true);
      setError(null);

      try {
        if (client && isOnline) {
          const detail = await client.getSubject(id);
          setSubject(detail.subject);
          setNodes(detail.nodes);
          setSources(detail.sources);
          setDueCount(detail.practiceStats.due);
          setOfflineMode(false);
          if (repo) {
            await repo.saveSubjectNodes(activeInstance.id, id, detail.nodes);
          }
          return;
        }
        throw new Error("offline");
      } catch (err) {
        if (repo) {
          const [cachedSubjects, cachedNodes, cachedQueue] = await Promise.all([
            repo.getCachedSubjects(activeInstance.id),
            repo.getCachedSubjectNodes(activeInstance.id, id),
            repo.getCachedPracticeQueue(activeInstance.id, { subjectId: id }),
          ]);
          const foundSubject = cachedSubjects.find((s) => s.id === id) ?? null;
          setSubject(foundSubject);
          setNodes(cachedNodes);
          setDueCount(cachedQueue.length);
          setOfflineMode(true);
          if (!foundSubject && cachedNodes.length === 0 && isOnline && err instanceof Error && err.message !== "offline") {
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
    [id, activeInstance, client, repo, isOnline],
  );

  useFocusEffect(
    useCallback(() => {
      void loadDetail(false);
    }, [loadDetail]),
  );

  const tree = useMemo(() => buildConceptTree(nodes), [nodes]);

  const toggleCollapse = (nodeId: string) => {
    setCollapsedIds((prev) => {
      const next = new Set(prev);
      if (next.has(nodeId)) next.delete(nodeId);
      else next.add(nodeId);
      return next;
    });
  };

  const runGenerateTree = async () => {
    if (!client || !id) return;
    setGeneratingTree(true);
    setError(null);
    try {
      // Regenerating always replaces the tree: appending a second AI tree only duplicates nodes.
      await client.runConceptTreeGeneration(id, { replaceExisting: true });
      await loadDetail(false);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setGeneratingTree(false);
    }
  };

  const handleGenerateTree = () => {
    if (nodes.length === 0) {
      void runGenerateTree();
      return;
    }
    Alert.alert(
      t.subjectDetail.rebuildTreeTitle,
      fmt(t.subjectDetail.rebuildTreeBody, { count: nodes.length }),
      [
        { text: t.common.cancel, style: "cancel" },
        {
          text: t.subjectDetail.rebuildTreeConfirm,
          style: "destructive",
          onPress: () => void runGenerateTree(),
        },
      ],
    );
  };

  const renderTreeItem = (item: TreeItem, level: number) => {
    const { node, children } = item;
    const hasChildren = children.length > 0;
    const isCollapsed = collapsedIds.has(node.id);
    const dotColor = getMasteryColor(node.masteryStatus, colors);
    const softBg = getMasterySoftBg(node.masteryStatus, colors);
    const hasCachedLesson = Boolean(node.lessonMarkdown && node.lessonMarkdown.trim().length > 0);

    return (
      <View key={node.id}>
        <Pressable
          onPress={() => router.push({ pathname: "/node/[id]", params: { id: node.id } })}
          style={({ pressed }) => [
            styles.nodeRow,
            {
              marginLeft: Math.min(level, 3) * 16,
              backgroundColor: pressed ? colors.hairlineSoft : colors.canvasElevated,
              borderColor: colors.hairline,
            },
          ]}
        >
          {hasChildren ? (
            <Pressable
              onPress={() => toggleCollapse(node.id)}
              hitSlop={10}
              style={styles.chevronBtn}
            >
              <Ionicons
                name={isCollapsed ? "chevron-forward" : "chevron-down"}
                size={16}
                color={colors.mute}
              />
            </Pressable>
          ) : (
            <View style={styles.chevronSpacer} />
          )}

          <View style={[styles.masteryDot, { backgroundColor: dotColor }]} />

          <View style={styles.nodeBody}>
            <Text style={[styles.nodeTitle, { color: colors.ink }]} numberOfLines={2}>
              {node.title}
            </Text>
            {node.summary ? (
              <Text style={[styles.nodeSummary, { color: colors.mute }]} numberOfLines={1}>
                {node.summary}
              </Text>
            ) : null}
            <View style={styles.nodeBadges}>
              <Badge
                label={t.subjectDetail.mastery[node.masteryStatus]}
                color={dotColor}
                backgroundColor={softBg}
              />
              <Badge
                label={
                  node.lessonStatus === "ready"
                    ? t.subjectDetail.lessonReady
                    : node.lessonStatus === "generating"
                      ? t.subjectDetail.lessonGenerating
                      : t.subjectDetail.lessonEmpty
                }
              />
              {hasCachedLesson ? (
                <Badge
                  label={t.subjectDetail.cachedBadge}
                  color={colors.success}
                  backgroundColor={colors.successSoft}
                />
              ) : null}
            </View>
          </View>

          <Ionicons name="chevron-forward" size={16} color={colors.faint} />
        </Pressable>

        {hasChildren && !isCollapsed
          ? children.map((child) => renderTreeItem(child, level + 1))
          : null}
      </View>
    );
  };

  return (
    <View style={[styles.container, { backgroundColor: colors.canvas }]}>
      <Stack.Screen options={{ title: subject?.title ?? t.subjectDetail.knowledgeTree }} />

      {loading && nodes.length === 0 ? (
        <View style={styles.center}>
          <ActivityIndicator size="large" color={colors.ink} />
        </View>
      ) : (
        <ScrollView
          contentContainerStyle={styles.scroll}
          refreshControl={
            <RefreshControl
              refreshing={refreshing}
              onRefresh={() => void loadDetail(true)}
              tintColor={colors.ink}
            />
          }
        >
          {offlineMode || !isOnline ? (
            <Banner text={t.common.offlineBanner} tone="warning" />
          ) : null}
          {error ? <Banner text={error} tone="error" /> : null}

          {subject?.description ? (
            <Card>
              <Text style={[styles.descText, { color: colors.body }]}>{subject.description}</Text>
            </Card>
          ) : null}

          {/* Quick Actions */}
          <View style={styles.actionBar}>
            <Button
              label={fmt(t.subjectDetail.practiceSubject, { count: dueCount })}
              onPress={() =>
                router.push({ pathname: "/(tabs)/practice", params: { subjectId: id } })
              }
              icon={<Ionicons name="flash" size={16} color={colors.onPrimary} />}
              style={styles.flex}
            />
            <Button
              label={t.subjectDetail.importMaterial}
              variant="secondary"
              onPress={() =>
                router.push({ pathname: "/(tabs)/capture", params: { subjectId: id } })
              }
              disabled={!isOnline}
              icon={<Ionicons name="cloud-upload-outline" size={16} color={colors.ink} />}
              style={styles.flex}
            />
          </View>

          <View style={styles.sectionHeader}>
            <Text style={[styles.sectionTitle, { color: colors.ink }]}>
              {t.subjectDetail.knowledgeTree} ({nodes.length})
            </Text>
            {isOnline ? (
              <Pressable
                onPress={handleGenerateTree}
                disabled={generatingTree}
                style={({ pressed }) => [
                  styles.inlineAction,
                  { opacity: generatingTree ? 0.5 : pressed ? 0.7 : 1 },
                ]}
              >
                {generatingTree ? (
                  <ActivityIndicator size="small" color={colors.link} />
                ) : (
                  <Ionicons name="sparkles-outline" size={15} color={colors.link} />
                )}
                <Text style={[styles.inlineActionText, { color: colors.link }]}>
                  {generatingTree
                    ? t.subjectDetail.generatingTree
                    : t.subjectDetail.generateTree}
                </Text>
              </Pressable>
            ) : null}
          </View>

          {tree.length === 0 ? (
            <EmptyState
              icon={<Ionicons name="git-network-outline" size={38} color={colors.mute} />}
              title={t.subjectDetail.emptyTreeTitle}
              body={t.subjectDetail.emptyTreeBody}
              action={
                isOnline ? (
                  <Button
                    label={t.subjectDetail.generateTree}
                    onPress={handleGenerateTree}
                    loading={generatingTree}
                  />
                ) : undefined
              }
            />
          ) : (
            <View style={styles.treeList}>{tree.map((item) => renderTreeItem(item, 0))}</View>
          )}

          {sources.length > 0 ? (
            <View style={styles.sourcesSection}>
              <Text style={[styles.sectionTitle, { color: colors.ink }]}>
                {t.subjectDetail.sources} ({sources.length})
              </Text>
              {sources.map((src) => (
                <Card key={src.id} style={styles.sourceCard}>
                  <View style={styles.sourceRow}>
                    <Ionicons name="document-text-outline" size={18} color={colors.mute} />
                    <View style={styles.flex}>
                      <Text style={[styles.sourceTitle, { color: colors.ink }]} numberOfLines={1}>
                        {src.title}
                      </Text>
                      <Text style={[styles.sourceMeta, { color: colors.mute }]}>
                        {src.sourceType.toUpperCase()} · {src.parseStatus}
                      </Text>
                    </View>
                  </View>
                </Card>
              ))}
            </View>
          ) : null}
        </ScrollView>
      )}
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
    paddingBottom: 40,
  },
  descText: {
    fontSize: 14,
    lineHeight: 21,
  },
  actionBar: {
    flexDirection: "row",
    gap: SPACING.sm,
  },
  sectionHeader: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    marginTop: SPACING.xs,
  },
  sectionTitle: {
    fontSize: 16,
    fontWeight: "700",
    letterSpacing: -0.2,
  },
  inlineAction: {
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
  },
  inlineActionText: {
    fontSize: 13,
    fontWeight: "600",
  },
  treeList: {
    gap: SPACING.sm,
  },
  nodeRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: SPACING.sm,
    padding: SPACING.md,
    borderRadius: RADIUS.md,
    borderWidth: StyleSheet.hairlineWidth,
  },
  chevronBtn: {
    width: 24,
    height: 24,
    alignItems: "center",
    justifyContent: "center",
  },
  chevronSpacer: {
    width: 14,
  },
  masteryDot: {
    width: 9,
    height: 9,
    borderRadius: 5,
  },
  nodeBody: {
    flex: 1,
    gap: 4,
  },
  nodeTitle: {
    fontSize: 15,
    fontWeight: "600",
  },
  nodeSummary: {
    fontSize: 13,
  },
  nodeBadges: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 5,
    marginTop: 2,
  },
  sourcesSection: {
    marginTop: SPACING.md,
    gap: SPACING.sm,
  },
  sourceCard: {
    padding: SPACING.md,
  },
  sourceRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: SPACING.md,
  },
  sourceTitle: {
    fontSize: 14,
    fontWeight: "600",
  },
  sourceMeta: {
    fontSize: 12,
    marginTop: 2,
  },
});
