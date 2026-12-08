import type {
  EvaliaRating,
  PracticePromptData,
  PracticeQueueItem,
  RubricCriterion,
  ShortAnswerGradingResult,
  SubjectSummary,
} from "@evalia/sdk";
import { Ionicons } from "@expo/vector-icons";
import * as Haptics from "expo-haptics";
import { useFocusEffect, useLocalSearchParams } from "expo-router";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  ActivityIndicator,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from "react-native";
import { Gesture, GestureDetector } from "react-native-gesture-handler";
import Animated, {
  runOnJS,
  useAnimatedStyle,
  useSharedValue,
  withSpring,
} from "react-native-reanimated";
import { useAuth } from "../../src/auth/AuthContext.tsx";
import { OfflineMarkdownView } from "../../src/components/OfflineMarkdownView.tsx";
import { Badge, Banner, Button, Card, EmptyState } from "../../src/components/UiPrimitives.tsx";
import { useI18n } from "../../src/i18n/I18nProvider.tsx";
import { gradePracticeItemLocally } from "../../src/offline/repository.ts";
import { useTheme } from "../../src/theme/ThemeProvider.tsx";
import {
  getRatingColor,
  getRatingSoftBg,
  RADIUS,
  SPACING,
} from "../../src/theme/tokens.ts";

export default function PracticeTabScreen() {
  const params = useLocalSearchParams<{ subjectId?: string; conceptNodeId?: string }>();
  const { colors } = useTheme();
  const { t, fmt } = useI18n();
  const {
    client,
    repo,
    activeInstance,
    isOnline,
    pendingReviewCount,
    syncingReviews,
    syncPendingReviewsNow,
    refreshPendingCount,
    refreshNotificationSchedule,
  } = useAuth();

  const [subjects, setSubjects] = useState<SubjectSummary[]>([]);
  const [selectedSubjectId, setSelectedSubjectId] = useState<string | undefined>(
    params.subjectId || undefined,
  );
  const [conceptNodeId, setConceptNodeId] = useState<string | undefined>(
    params.conceptNodeId || undefined,
  );
  const [includeUpcoming, setIncludeUpcoming] = useState(false);

  const [queue, setQueue] = useState<PracticeQueueItem[]>([]);
  const [currentIndex, setCurrentIndex] = useState(0);
  const [loading, setLoading] = useState(true);
  const [offlineQueueActive, setOfflineQueueActive] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Active card interaction state
  const [revealed, setRevealed] = useState(false);
  const [selectedOptionIds, setSelectedOptionIds] = useState<string[]>([]);
  const [textAnswer, setTextAnswer] = useState("");
  const [localGradeResult, setLocalGradeResult] = useState<{
    isCorrect: boolean;
    scoreRatio: number;
  } | null>(null);
  const [aiGradingResult, setAiGradingResult] = useState<ShortAnswerGradingResult | null>(null);
  const [gradingAi, setGradingAi] = useState(false);
  const [submittingRating, setSubmittingRating] = useState(false);

  // AI Variant state
  const [variantPrompt, setVariantPrompt] = useState<PracticePromptData | null>(null);
  const [variantRubric, setVariantRubric] = useState<RubricCriterion[] | null>(null);
  const [generatingVariant, setGeneratingVariant] = useState(false);

  const cardShownAtRef = useRef<number>(Date.now());
  const translateX = useSharedValue(0);

  useEffect(() => {
    if (params.subjectId !== undefined) {
      setSelectedSubjectId(params.subjectId || undefined);
    }
    if (params.conceptNodeId !== undefined) {
      setConceptNodeId(params.conceptNodeId || undefined);
    }
  }, [params.subjectId, params.conceptNodeId]);

  const resetCardState = useCallback(() => {
    setRevealed(false);
    setSelectedOptionIds([]);
    setTextAnswer("");
    setLocalGradeResult(null);
    setAiGradingResult(null);
    setVariantPrompt(null);
    setVariantRubric(null);
    cardShownAtRef.current = Date.now();
    translateX.value = 0;
  }, [translateX]);

  const loadSubjectsFilter = useCallback(async () => {
    if (!activeInstance) return;
    try {
      if (client && isOnline) {
        const list = await client.listSubjects();
        setSubjects(list);
        if (repo) await repo.saveSubjects(activeInstance.id, list);
        return;
      }
      if (repo) {
        setSubjects(await repo.getCachedSubjects(activeInstance.id));
      }
    } catch {
      if (repo) {
        setSubjects(await repo.getCachedSubjects(activeInstance.id));
      }
    }
  }, [activeInstance, client, repo, isOnline]);

  const loadQueue = useCallback(
    async (upcoming = includeUpcoming) => {
      if (!activeInstance) return;
      setLoading(true);
      setError(null);
      resetCardState();

      try {
        if (client && isOnline) {
          const res = await client.getPracticeQueue({
            subjectId: selectedSubjectId,
            conceptNodeId,
            includeUpcoming: upcoming,
          });
          setQueue(res.queue);
          setCurrentIndex(0);
          setOfflineQueueActive(false);

          if (repo) {
            await repo.savePracticeQueue(activeInstance.id, res.queue, {
              replaceScope:
                !upcoming && (selectedSubjectId || conceptNodeId)
                  ? { subjectId: selectedSubjectId, conceptNodeId }
                  : undefined,
            });
          }
          // Reschedule local FSRS reminders from fresh due timestamps
          void refreshNotificationSchedule(res.queue.map((q) => q.dueAt));
          return;
        }
        throw new Error("offline");
      } catch (err) {
        if (repo) {
          const cached = await repo.getCachedPracticeQueue(activeInstance.id, {
            subjectId: selectedSubjectId,
            conceptNodeId,
            includeUpcoming: upcoming,
          });
          setQueue(cached);
          setCurrentIndex(0);
          setOfflineQueueActive(true);
          if (cached.length === 0 && isOnline && err instanceof Error && err.message !== "offline") {
            setError(err.message);
          }
        } else if (err instanceof Error && err.message !== "offline") {
          setError(err.message);
        }
      } finally {
        setLoading(false);
      }
    },
    [
      activeInstance,
      client,
      repo,
      isOnline,
      selectedSubjectId,
      conceptNodeId,
      includeUpcoming,
      resetCardState,
      refreshNotificationSchedule,
    ],
  );

  useFocusEffect(
    useCallback(() => {
      void loadSubjectsFilter();
      void loadQueue(includeUpcoming);
    }, [loadSubjectsFilter, loadQueue, includeUpcoming]),
  );

  const currentItem = queue[currentIndex] ?? null;
  const activePrompt = variantPrompt ?? currentItem?.promptData ?? null;
  const activeRubric = variantRubric ?? currentItem?.rubric ?? null;
  const remainingCount = Math.max(0, queue.length - currentIndex);

  const triggerReveal = useCallback(() => {
    void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    setRevealed(true);
  }, []);

  const swipeGesture = useMemo(
    () =>
      Gesture.Pan()
        .activeOffsetX([-18, 18])
        .onUpdate((e) => {
          translateX.value = Math.max(-90, Math.min(90, e.translationX));
        })
        .onEnd((e) => {
          if (Math.abs(e.translationX) > 48) {
            runOnJS(triggerReveal)();
          }
          translateX.value = withSpring(0, { damping: 18, stiffness: 220 });
        }),
    [translateX, triggerReveal],
  );

  const animatedCardStyle = useAnimatedStyle(() => ({
    transform: [
      { translateX: translateX.value },
      { rotate: `${translateX.value / 42}deg` },
    ],
  }));

  const handleToggleOption = (optionId: string) => {
    if (!currentItem || revealed) return;
    if (currentItem.itemType === "single_choice") {
      setSelectedOptionIds([optionId]);
    } else {
      setSelectedOptionIds((prev) =>
        prev.includes(optionId) ? prev.filter((id) => id !== optionId) : [...prev, optionId],
      );
    }
  };

  const handleCheckObjective = () => {
    if (!currentItem || !activePrompt) return;
    const answerPayload =
      currentItem.itemType === "fill_blank"
        ? textAnswer
        : currentItem.itemType === "single_choice"
          ? (selectedOptionIds[0] ?? "")
          : selectedOptionIds;
    const graded = gradePracticeItemLocally(currentItem, answerPayload, activePrompt);
    setLocalGradeResult(graded);
    setRevealed(true);
    void Haptics.notificationAsync(
      graded?.isCorrect
        ? Haptics.NotificationFeedbackType.Success
        : Haptics.NotificationFeedbackType.Warning,
    );
  };

  const handleGradeShortAnswer = async () => {
    if (!currentItem || !activePrompt) return;
    if (!isOnline || !client) {
      setRevealed(true);
      return;
    }
    setGradingAi(true);
    setError(null);
    try {
      const grading = await client.gradeShortAnswer(currentItem.id, {
        userAnswer: textAnswer.trim(),
        overrideQuestion: variantPrompt ? variantPrompt.question : undefined,
        overrideReferenceAnswer: variantPrompt ? variantPrompt.answer : undefined,
        overrideRubric: activeRubric ?? undefined,
      });
      setAiGradingResult(grading);
      setRevealed(true);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
      setRevealed(true);
    } finally {
      setGradingAi(false);
    }
  };

  const handleGenerateVariant = async () => {
    if (!client || !currentItem || !isOnline || generatingVariant) return;
    setGeneratingVariant(true);
    setError(null);
    try {
      const res = await client.generatePracticeVariant(currentItem.id);
      setVariantPrompt(res.variant.promptData);
      setVariantRubric(res.variant.rubric);
      setRevealed(false);
      setSelectedOptionIds([]);
      setTextAnswer("");
      setLocalGradeResult(null);
      setAiGradingResult(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setGeneratingVariant(false);
    }
  };

  const handleRate = async (rating: EvaliaRating) => {
    if (!currentItem || !activeInstance || submittingRating) return;
    setSubmittingRating(true);
    setError(null);
    void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);

    const durationMs = Math.max(0, Date.now() - cardShownAtRef.current);
    const reviewMode: "exact" | "variant" = variantPrompt ? "variant" : "exact";
    const userAnswer =
      currentItem.itemType === "single_choice"
        ? (selectedOptionIds[0] ?? null)
        : currentItem.itemType === "multiple_choice"
          ? selectedOptionIds
          : currentItem.itemType === "fill_blank" || currentItem.itemType === "short_answer"
            ? textAnswer.trim()
            : null;
    const isCorrect =
      localGradeResult !== null
        ? localGradeResult.isCorrect
        : aiGradingResult !== null
          ? aiGradingResult.scoreRatio >= 0.7
          : rating >= 3;

    const persistOffline = async () => {
      if (!repo) return;
      await repo.recordOfflineReview(activeInstance.id, {
        item: currentItem,
        rating,
        reviewMode,
        renderedPrompt: activePrompt ?? currentItem.promptData,
        userAnswer,
        isCorrect,
        durationMs,
      });
      await refreshPendingCount();
      setOfflineQueueActive(true);
    };

    try {
      if (client && isOnline && !offlineQueueActive) {
        try {
          const res = await client.submitPracticeReview(currentItem.id, {
            rating,
            reviewMode,
            renderedPrompt: activePrompt ?? undefined,
            userAnswer,
            isCorrect,
            aiScore: aiGradingResult?.scoreRatio ?? null,
            aiFeedback: aiGradingResult ?? null,
            durationMs,
          });
          // Update cached item due date in SQLite so offline view stays consistent
          if (repo) {
            await repo.savePracticeQueue(activeInstance.id, [
              { ...currentItem, ...res.item },
            ]);
          }
        } catch {
          // Network dropped mid-session -> seamlessly fall back to local FSRS + SQLite queue
          await persistOffline();
        }
      } else {
        await persistOffline();
      }

      // Advance to next card
      setCurrentIndex((prev) => prev + 1);
      resetCardState();
      void refreshNotificationSchedule();
    } finally {
      setSubmittingRating(false);
    }
  };

  return (
    <View style={[styles.container, { backgroundColor: colors.canvas }]}>
      {/* Subject Filter Strip */}
      <View
        style={[
          styles.filterBar,
          { backgroundColor: colors.canvasElevated, borderBottomColor: colors.hairline },
        ]}
      >
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={styles.filterScroll}
        >
          <Pressable
            onPress={() => {
              setSelectedSubjectId(undefined);
              setConceptNodeId(undefined);
            }}
            style={[
              styles.chip,
              {
                backgroundColor: !selectedSubjectId ? colors.primary : colors.hairlineSoft,
              },
            ]}
          >
            <Text
              style={{
                color: !selectedSubjectId ? colors.onPrimary : colors.body,
                fontSize: 13,
                fontWeight: "600",
              }}
            >
              {t.practice.allSubjects}
            </Text>
          </Pressable>

          {subjects.map((sub) => {
            const active = selectedSubjectId === sub.id;
            return (
              <Pressable
                key={sub.id}
                onPress={() => {
                  setSelectedSubjectId(sub.id);
                  setConceptNodeId(undefined);
                }}
                style={[
                  styles.chip,
                  { backgroundColor: active ? colors.primary : colors.hairlineSoft },
                ]}
              >
                <Text
                  style={{
                    color: active ? colors.onPrimary : colors.body,
                    fontSize: 13,
                    fontWeight: "600",
                  }}
                  numberOfLines={1}
                >
                  {sub.title}
                </Text>
              </Pressable>
            );
          })}
        </ScrollView>

        <View style={styles.statusRow}>
          <Badge
            label={fmt(t.practice.dueRemaining, { count: remainingCount })}
            color={colors.linkDeep}
            backgroundColor={colors.linkSoft}
          />
          {offlineQueueActive || !isOnline ? (
            <Badge
              label={t.practice.offlineMode}
              color={colors.warningDeep}
              backgroundColor={colors.warningSoft}
            />
          ) : null}
          {pendingReviewCount > 0 ? (
            <Pressable
              onPress={() => void syncPendingReviewsNow()}
              disabled={!isOnline || syncingReviews}
            >
              <Badge
                label={
                  syncingReviews
                    ? t.practice.syncing
                    : `${fmt(t.practice.pendingSync, { count: pendingReviewCount })}${isOnline ? ` · ${t.practice.syncNow}` : ""}`
                }
                color={colors.violet}
                backgroundColor={colors.violetSoft}
              />
            </Pressable>
          ) : null}
        </View>
      </View>

      {error ? (
        <View style={{ paddingHorizontal: SPACING.lg, paddingTop: SPACING.sm }}>
          <Banner text={error} tone="error" />
        </View>
      ) : null}

      {loading ? (
        <View style={styles.center}>
          <ActivityIndicator size="large" color={colors.ink} />
        </View>
      ) : !currentItem || !activePrompt ? (
        <View style={styles.center}>
          <EmptyState
            icon={<Ionicons name="checkmark-circle-outline" size={48} color={colors.success} />}
            title={t.practice.completeTitle}
            body={t.practice.completeBody}
            action={
              <View style={styles.emptyActions}>
                <Button
                  label={t.practice.refreshQueue}
                  onPress={() => {
                    setIncludeUpcoming(false);
                    void loadQueue(false);
                  }}
                />
                {!includeUpcoming ? (
                  <Button
                    label={t.practice.practiceUpcoming}
                    variant="secondary"
                    onPress={() => {
                      setIncludeUpcoming(true);
                      void loadQueue(true);
                    }}
                  />
                ) : null}
              </View>
            }
          />
        </View>
      ) : (
        <View style={styles.flex}>
          <ScrollView
            contentContainerStyle={styles.cardScroll}
            keyboardShouldPersistTaps="handled"
          >
            <GestureDetector gesture={swipeGesture}>
              <Animated.View style={animatedCardStyle}>
                <Card style={styles.practiceCard}>
                  {/* Card Meta Header */}
                  <View style={styles.cardTopMeta}>
                    <View style={styles.flex}>
                      <Text style={[styles.subjectMeta, { color: colors.mute }]} numberOfLines={1}>
                        {currentItem.subjectTitle} · {currentItem.conceptTitle}
                      </Text>
                      <View style={styles.typeBadges}>
                        <Badge label={t.practice.types[currentItem.itemType]} />
                        {variantPrompt ? (
                          <Badge
                            label={t.practice.variantBadge}
                            color={colors.violet}
                            backgroundColor={colors.violetSoft}
                          />
                        ) : null}
                      </View>
                    </View>

                    {currentItem.allowVariants && isOnline ? (
                      <Pressable
                        onPress={() => void handleGenerateVariant()}
                        disabled={generatingVariant}
                        style={[
                          styles.variantBtn,
                          { borderColor: colors.hairlineStrong, backgroundColor: colors.canvas },
                        ]}
                      >
                        {generatingVariant ? (
                          <ActivityIndicator size="small" color={colors.link} />
                        ) : (
                          <Ionicons name="shuffle-outline" size={15} color={colors.link} />
                        )}
                        <Text style={[styles.variantText, { color: colors.link }]}>
                          {generatingVariant
                            ? t.practice.generatingVariant
                            : t.practice.variantButton}
                        </Text>
                      </Pressable>
                    ) : null}
                  </View>

                  {/* Question Prompt (Native Text for plain cards; Offline KaTeX for math/markdown) */}
                  <View style={styles.promptWrap}>
                    <OfflineMarkdownView
                      markdown={activePrompt.question}
                      preferNativeForPlainText
                      compact
                      fontSize={17}
                      minHeight={36}
                      plainTextStyle={styles.questionPlainText}
                    />
                  </View>

                  {/* Interactive Answer Zone by Item Type */}
                  {currentItem.itemType === "flashcard" && !revealed ? (
                    <Pressable
                      onPress={triggerReveal}
                      style={[
                        styles.flashcardHint,
                        {
                          backgroundColor: colors.hairlineSoft,
                          borderColor: colors.hairline,
                        },
                      ]}
                    >
                      <Ionicons name="hand-left-outline" size={18} color={colors.mute} />
                      <Text style={[styles.hintLabel, { color: colors.mute }]}>
                        {t.practice.tapToReveal}
                      </Text>
                    </Pressable>
                  ) : null}

                  {(currentItem.itemType === "single_choice" ||
                    currentItem.itemType === "multiple_choice") &&
                  activePrompt.options ? (
                    <View style={styles.optionsStack}>
                      {activePrompt.options.map((opt) => {
                        const selected = selectedOptionIds.includes(opt.id);
                        const isExpected = (activePrompt.correctOptionIds ?? []).includes(opt.id);

                        let borderColor = selected ? colors.link : colors.hairlineStrong;
                        let bgColor = selected ? colors.linkSoft : colors.canvas;
                        if (revealed) {
                          if (isExpected) {
                            borderColor = colors.success;
                            bgColor = colors.successSoft;
                          } else if (selected && !isExpected) {
                            borderColor = colors.error;
                            bgColor = colors.errorSoft;
                          }
                        }

                        return (
                          <Pressable
                            key={opt.id}
                            onPress={() => handleToggleOption(opt.id)}
                            disabled={revealed}
                            style={[
                              styles.optionCard,
                              { borderColor, backgroundColor: bgColor },
                            ]}
                          >
                            <View style={[styles.optionKey, { borderColor }]}>
                              <Text style={[styles.optionKeyText, { color: colors.ink }]}>
                                {opt.id}
                              </Text>
                            </View>
                            <View style={styles.flex}>
                              <OfflineMarkdownView
                                markdown={opt.text}
                                preferNativeForPlainText
                                compact
                                fontSize={15}
                                minHeight={22}
                                plainTextStyle={{ fontSize: 15, lineHeight: 21 }}
                              />
                            </View>
                          </Pressable>
                        );
                      })}
                    </View>
                  ) : null}

                  {currentItem.itemType === "fill_blank" ? (
                    <TextInput
                      value={textAnswer}
                      onChangeText={setTextAnswer}
                      editable={!revealed}
                      placeholder={t.practice.answerPlaceholder}
                      placeholderTextColor={colors.faint}
                      style={[
                        styles.answerInput,
                        {
                          color: colors.ink,
                          backgroundColor: colors.canvas,
                          borderColor: colors.hairlineStrong,
                        },
                      ]}
                    />
                  ) : null}

                  {currentItem.itemType === "short_answer" ? (
                    <TextInput
                      value={textAnswer}
                      onChangeText={setTextAnswer}
                      editable={!revealed}
                      multiline
                      placeholder={t.practice.shortAnswerPlaceholder}
                      placeholderTextColor={colors.faint}
                      style={[
                        styles.answerInput,
                        styles.shortAnswerInput,
                        {
                          color: colors.ink,
                          backgroundColor: colors.canvas,
                          borderColor: colors.hairlineStrong,
                        },
                      ]}
                    />
                  ) : null}

                  {/* Submit / Reveal Action Button */}
                  {!revealed ? (
                    <View style={{ marginTop: SPACING.md }}>
                      {currentItem.itemType === "flashcard" ? (
                        <Button label={t.practice.showAnswer} onPress={triggerReveal} />
                      ) : currentItem.itemType === "short_answer" ? (
                        <Button
                          label={
                            gradingAi
                              ? t.practice.gradingAi
                              : isOnline
                                ? t.practice.gradeWithAi
                                : t.practice.showAnswer
                          }
                          onPress={() => void handleGradeShortAnswer()}
                          loading={gradingAi}
                        />
                      ) : (
                        <Button
                          label={t.practice.submitAnswer}
                          onPress={handleCheckObjective}
                          disabled={
                            currentItem.itemType === "fill_blank"
                              ? !textAnswer.trim()
                              : selectedOptionIds.length === 0
                          }
                        />
                      )}
                    </View>
                  ) : null}

                  {/* Revealed Answer, Grading & Explanation */}
                  {revealed ? (
                    <View style={[styles.revealSection, { borderTopColor: colors.hairline }]}>
                      {localGradeResult ? (
                        <Banner
                          text={
                            localGradeResult.isCorrect
                              ? t.practice.correctBanner
                              : t.practice.incorrectBanner
                          }
                          tone={localGradeResult.isCorrect ? "success" : "error"}
                        />
                      ) : null}

                      {aiGradingResult ? (
                        <View
                          style={[
                            styles.aiFeedbackBox,
                            {
                              backgroundColor: colors.linkSoft,
                              borderColor: colors.link,
                            },
                          ]}
                        >
                          <View style={styles.aiHeader}>
                            <Text style={[styles.aiScoreText, { color: colors.linkDeep }]}>
                              {fmt(t.practice.aiScore, {
                                score: Math.round(aiGradingResult.scoreRatio * 100),
                              })}
                            </Text>
                            {aiGradingResult.suggestedRating ? (
                              <Badge
                                label={fmt(t.practice.suggestedRating, {
                                  label: t.practice.ratings[aiGradingResult.suggestedRating],
                                })}
                                color={colors.linkDeep}
                                backgroundColor={colors.canvasElevated}
                              />
                            ) : null}
                          </View>
                          <Text style={[styles.aiBody, { color: colors.ink }]}>
                            {aiGradingResult.overallFeedback}
                          </Text>
                          {aiGradingResult.missingKeyPoints &&
                          aiGradingResult.missingKeyPoints.length > 0 ? (
                            <View style={{ marginTop: 6 }}>
                              <Text style={[styles.subLabel, { color: colors.linkDeep }]}>
                                {t.practice.missingPoints}
                              </Text>
                              {aiGradingResult.missingKeyPoints.map((pt) => (
                                <Text key={pt} style={{ color: colors.body, fontSize: 13 }}>
                                  • {pt}
                                </Text>
                              ))}
                            </View>
                          ) : null}
                        </View>
                      ) : currentItem.itemType === "short_answer" && !isOnline ? (
                        <Banner text={t.practice.selfAssessOffline} tone="info" />
                      ) : null}

                      {activePrompt.answer ? (
                        <View style={styles.answerBlock}>
                          <Text style={[styles.subLabel, { color: colors.mute }]}>
                            {t.practice.referenceAnswer}
                          </Text>
                          <OfflineMarkdownView
                            markdown={activePrompt.answer}
                            preferNativeForPlainText
                            compact
                            fontSize={16}
                            minHeight={28}
                          />
                        </View>
                      ) : null}

                      {activePrompt.explanation ? (
                        <View style={styles.answerBlock}>
                          <Text style={[styles.subLabel, { color: colors.mute }]}>
                            {t.practice.explanation}
                          </Text>
                          <OfflineMarkdownView
                            markdown={activePrompt.explanation}
                            preferNativeForPlainText
                            compact
                            fontSize={15}
                            minHeight={28}
                          />
                        </View>
                      ) : null}
                    </View>
                  ) : null}
                </Card>
              </Animated.View>
            </GestureDetector>
          </ScrollView>

          {/* 4-Grade FSRS Rating Footer */}
          {revealed ? (
            <View
              style={[
                styles.ratingBar,
                {
                  backgroundColor: colors.canvasElevated,
                  borderTopColor: colors.hairline,
                },
              ]}
            >
              <Text style={[styles.ratePrompt, { color: colors.mute }]}>
                {t.practice.ratePrompt}
              </Text>
              <View style={styles.ratingRow}>
                {([1, 2, 3, 4] as EvaliaRating[]).map((rating) => {
                  const preview = currentItem.intervalPreviews?.[rating];
                  const fg = getRatingColor(rating, colors);
                  const bg = getRatingSoftBg(rating, colors);
                  return (
                    <Pressable
                      key={rating}
                      disabled={submittingRating}
                      onPress={() => void handleRate(rating)}
                      style={({ pressed }) => [
                        styles.ratingBtn,
                        {
                          backgroundColor: bg,
                          borderColor: fg,
                          opacity: submittingRating ? 0.5 : pressed ? 0.78 : 1,
                        },
                      ]}
                    >
                      <Text style={[styles.ratingLabel, { color: fg }]}>
                        {t.practice.ratings[rating]}
                      </Text>
                      <Text style={[styles.ratingInterval, { color: fg }]}>
                        {preview?.label ?? "—"}
                      </Text>
                    </Pressable>
                  );
                })}
              </View>
            </View>
          ) : null}
        </View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  flex: { flex: 1 },
  center: { flex: 1, alignItems: "center", justifyContent: "center" },
  filterBar: {
    paddingVertical: SPACING.sm,
    borderBottomWidth: StyleSheet.hairlineWidth,
    gap: SPACING.sm,
  },
  filterScroll: {
    paddingHorizontal: SPACING.lg,
    gap: SPACING.sm,
  },
  chip: {
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: RADIUS.full,
    maxWidth: 160,
  },
  statusRow: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 6,
    paddingHorizontal: SPACING.lg,
  },
  cardScroll: {
    padding: SPACING.lg,
    paddingBottom: 28,
  },
  practiceCard: {
    gap: SPACING.md,
  },
  cardTopMeta: {
    flexDirection: "row",
    alignItems: "flex-start",
    justifyContent: "space-between",
    gap: SPACING.sm,
  },
  subjectMeta: {
    fontSize: 12,
    fontWeight: "600",
    marginBottom: 4,
  },
  typeBadges: {
    flexDirection: "row",
    gap: 6,
  },
  variantBtn: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: RADIUS.sm,
    borderWidth: 1,
  },
  variantText: {
    fontSize: 12,
    fontWeight: "600",
  },
  promptWrap: {
    paddingVertical: SPACING.xs,
  },
  questionPlainText: {
    fontSize: 18,
    lineHeight: 26,
    fontWeight: "600",
  },
  flashcardHint: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: SPACING.sm,
    paddingVertical: SPACING.xl,
    borderRadius: RADIUS.md,
    borderWidth: 1,
    borderStyle: "dashed",
  },
  hintLabel: {
    fontSize: 14,
    fontWeight: "500",
  },
  optionsStack: {
    gap: SPACING.sm,
  },
  optionCard: {
    flexDirection: "row",
    alignItems: "center",
    gap: SPACING.md,
    padding: SPACING.md,
    borderRadius: RADIUS.sm,
    borderWidth: 1.2,
  },
  optionKey: {
    width: 26,
    height: 26,
    borderRadius: RADIUS.full,
    borderWidth: 1,
    alignItems: "center",
    justifyContent: "center",
  },
  optionKeyText: {
    fontSize: 12,
    fontWeight: "700",
  },
  answerInput: {
    minHeight: 46,
    borderWidth: 1,
    borderRadius: RADIUS.sm,
    paddingHorizontal: SPACING.md,
    paddingVertical: 10,
    fontSize: 15,
  },
  shortAnswerInput: {
    minHeight: 110,
    textAlignVertical: "top",
  },
  revealSection: {
    marginTop: SPACING.sm,
    paddingTop: SPACING.md,
    borderTopWidth: StyleSheet.hairlineWidth,
    gap: SPACING.md,
  },
  answerBlock: {
    gap: 4,
  },
  subLabel: {
    fontSize: 12,
    fontWeight: "700",
    textTransform: "uppercase",
    letterSpacing: 0.4,
  },
  aiFeedbackBox: {
    padding: SPACING.md,
    borderRadius: RADIUS.sm,
    borderWidth: 1,
    gap: 6,
  },
  aiHeader: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
  },
  aiScoreText: {
    fontSize: 15,
    fontWeight: "700",
  },
  aiBody: {
    fontSize: 14,
    lineHeight: 20,
  },
  ratingBar: {
    paddingHorizontal: SPACING.md,
    paddingVertical: SPACING.md,
    borderTopWidth: StyleSheet.hairlineWidth,
    gap: SPACING.sm,
  },
  ratePrompt: {
    fontSize: 12,
    fontWeight: "600",
    textAlign: "center",
  },
  ratingRow: {
    flexDirection: "row",
    gap: SPACING.sm,
  },
  ratingBtn: {
    flex: 1,
    paddingVertical: 10,
    borderRadius: RADIUS.sm,
    borderWidth: 1,
    alignItems: "center",
    gap: 2,
  },
  ratingLabel: {
    fontSize: 14,
    fontWeight: "700",
  },
  ratingInterval: {
    fontSize: 11,
    fontWeight: "600",
  },
  emptyActions: {
    gap: SPACING.sm,
    minWidth: 220,
  },
});
