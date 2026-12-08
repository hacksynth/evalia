"use client";

import type { PracticePromptData, RubricCriterion } from "@evalia/db";
import {
  ArrowLeft,
  CheckCircle2,
  CloudOff,
  Download,
  RefreshCw,
  Sparkles,
  XCircle,
} from "lucide-react";
import Link from "next/link";
import { useLocale } from "next-intl";
import { useCallback, useEffect, useRef, useState } from "react";
import { MarkdownRenderer } from "@/components/markdown-renderer";
import { usePwa } from "@/components/pwa-provider";
import {
  enqueueOfflineReview,
  loadCachedPracticeQueue,
  saveCachedPracticeQueue,
} from "@/lib/offline-store";

interface IntervalPreview {
  rating: 1 | 2 | 3 | 4;
  label: "again" | "hard" | "good" | "easy";
  dueAt: string;
  scheduledDays: number;
}

export interface PracticeQueueItem {
  id: string;
  subjectId: string;
  conceptNodeId: string;
  conceptTitle: string;
  subjectTitle: string;
  itemType: "flashcard" | "single_choice" | "multiple_choice" | "fill_blank" | "short_answer";
  promptData: PracticePromptData;
  rubric: RubricCriterion[] | null;
  allowVariants: boolean;
  intervalPreviews: IntervalPreview[];
}

interface ShortAnswerGrading {
  criteriaResults: Array<{
    criterionId: string;
    verdict: "hit" | "partial" | "miss";
    earnedPoints: number;
    maxPoints: number;
    comment: string;
  }>;
  totalScoreRatio: number;
  overallFeedback: string;
  suggestedFsrsRating: 1 | 2 | 3 | 4;
  improvedAnswerExample: string;
}

function formatInterval(preview: IntervalPreview, isZh: boolean): string {
  if (preview.scheduledDays >= 1) {
    return isZh ? `${preview.scheduledDays} 天` : `${preview.scheduledDays}d`;
  }
  const mins = Math.max(
    1,
    Math.round((new Date(preview.dueAt).getTime() - Date.now()) / 60_000),
  );
  if (mins < 60) return isZh ? `${mins} 分钟` : `${mins}m`;
  const hrs = Math.round(mins / 60);
  return isZh ? `${hrs} 小时` : `${hrs}h`;
}

export function PracticeRunner({
  initialSubjectId,
  initialConceptNodeId,
  initialIncludeUpcoming,
}: {
  initialSubjectId?: string;
  initialConceptNodeId?: string;
  initialIncludeUpcoming?: boolean;
}) {
  const locale = useLocale();
  const isZh = locale === "zh-CN";
  const { isOnline, pendingSyncCount, syncing, triggerSync, refreshPendingCount } = usePwa();

  const [queue, setQueue] = useState<PracticeQueueItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [usingOfflineCache, setUsingOfflineCache] = useState(false);
  const [cachedAt, setCachedAt] = useState<string | null>(null);
  const [includeUpcoming, setIncludeUpcoming] = useState(Boolean(initialIncludeUpcoming));
  const [currentIndex, setCurrentIndex] = useState(0);
  const [completedCount, setCompletedCount] = useState(0);
  const touchStartX = useRef<number | null>(null);

  // Per-card interactive state
  const [mode, setMode] = useState<"exact" | "variant">("exact");
  const [variantPrompt, setVariantPrompt] = useState<PracticePromptData | null>(null);
  const [variantRubric, setVariantRubric] = useState<RubricCriterion[] | null>(null);
  const [loadingVariant, setLoadingVariant] = useState(false);

  const [revealed, setRevealed] = useState(false);
  const [selectedOptions, setSelectedOptions] = useState<string[]>([]);
  const [textAnswer, setTextAnswer] = useState("");
  const [isCorrect, setIsCorrect] = useState<boolean | null>(null);
  const [gradingShort, setGradingShort] = useState(false);
  const [shortGrading, setShortGrading] = useState<ShortAnswerGrading | null>(null);
  const [submittingRating, setSubmittingRating] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [cardStartMs, setCardStartMs] = useState<number>(Date.now());

  const currentItem = queue[currentIndex] ?? null;
  const activePrompt = mode === "variant" && variantPrompt ? variantPrompt : currentItem?.promptData ?? null;
  const activeRubric = mode === "variant" && variantRubric ? variantRubric : currentItem?.rubric ?? null;

  const resetCardState = useCallback(() => {
    setMode("exact");
    setVariantPrompt(null);
    setVariantRubric(null);
    setRevealed(false);
    setSelectedOptions([]);
    setTextAnswer("");
    setIsCorrect(null);
    setShortGrading(null);
    setError(null);
    setCardStartMs(Date.now());
  }, []);

  const fetchQueue = useCallback(async () => {
    setLoading(true);
    try {
      const qs = new URLSearchParams();
      if (initialSubjectId) qs.set("subjectId", initialSubjectId);
      if (initialConceptNodeId) qs.set("conceptNodeId", initialConceptNodeId);
      if (includeUpcoming) qs.set("includeUpcoming", "true");

      const res = await fetch(`/api/practice/queue?${qs.toString()}`);
      if (res.ok) {
        const data = await res.json();
        const items: PracticeQueueItem[] = data.queue ?? [];
        if (data.offlineFallback && items.length === 0) {
          const cached = await loadCachedPracticeQueue();
          if (cached && cached.items.length > 0) {
            setQueue(cached.items);
            setUsingOfflineCache(true);
            setCachedAt(cached.savedAt);
            setCurrentIndex(0);
            resetCardState();
            return;
          }
        }
        setQueue(items);
        setUsingOfflineCache(Boolean(data.offlineFallback));
        setCurrentIndex(0);
        resetCardState();
        if (items.length > 0 && !data.offlineFallback) {
          void saveCachedPracticeQueue(items);
          setCachedAt(new Date().toISOString());
        }
        return;
      }
    } catch {
      const cached = await loadCachedPracticeQueue();
      if (cached) {
        const filtered = cached.items.filter((item) => {
          if (initialSubjectId && item.subjectId !== initialSubjectId) return false;
          if (initialConceptNodeId && item.conceptNodeId !== initialConceptNodeId) return false;
          return true;
        });
        setQueue(filtered);
        setUsingOfflineCache(true);
        setCachedAt(cached.savedAt);
        setCurrentIndex(0);
        resetCardState();
      }
    } finally {
      setLoading(false);
    }
  }, [initialSubjectId, initialConceptNodeId, includeUpcoming, resetCardState]);

  useEffect(() => {
    void fetchQueue();
  }, [fetchQueue]);

  async function handleSwitchMode(nextMode: "exact" | "variant") {
    if (!currentItem || nextMode === mode) return;
    if (nextMode === "exact") {
      setMode("exact");
      return;
    }
    if (variantPrompt) {
      setMode("variant");
      return;
    }
    setLoadingVariant(true);
    setError(null);
    try {
      const res = await fetch(`/api/practice/${currentItem.id}/variant`, {
        method: "POST",
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error ?? "Variant generation failed");
        return;
      }
      setVariantPrompt(data.variant.promptData);
      setVariantRubric(data.variant.rubric ?? null);
      setMode("variant");
      setRevealed(false);
      setSelectedOptions([]);
      setTextAnswer("");
      setIsCorrect(null);
      setShortGrading(null);
    } finally {
      setLoadingVariant(false);
    }
  }

  async function handleCheckAnswer() {
    if (!currentItem || !activePrompt) return;
    setError(null);

    if (currentItem.itemType === "flashcard") {
      setRevealed(true);
      return;
    }

    if (currentItem.itemType === "single_choice") {
      const expected = activePrompt.correctOptionIds?.[0] ?? "";
      setIsCorrect(expected !== "" && selectedOptions[0] === expected);
      setRevealed(true);
      return;
    }

    if (currentItem.itemType === "multiple_choice") {
      const expectedSet = new Set(activePrompt.correctOptionIds ?? []);
      const actualSet = new Set(selectedOptions);
      const ok =
        expectedSet.size > 0 &&
        expectedSet.size === actualSet.size &&
        [...expectedSet].every((id) => actualSet.has(id));
      setIsCorrect(ok);
      setRevealed(true);
      return;
    }

    if (currentItem.itemType === "fill_blank") {
      const norm = (s: string) => s.trim().toLowerCase().replace(/\s+/g, " ");
      const accepted = (activePrompt.acceptedAnswers ?? [activePrompt.answer ?? ""])
        .map(norm)
        .filter(Boolean);
      setIsCorrect(accepted.includes(norm(textAnswer)));
      setRevealed(true);
      return;
    }

    // short_answer -> Rubric AI grading (or self-check fallback when offline)
    if (!isOnline) {
      setError(
        isZh
          ? "当前处于离线模式，简答题暂不调用 AI 批改；请对照参考答案自评并选择下方 FSRS 档位。"
          : "Offline mode: AI rubric grading is paused. Compare with the reference answer and self-rate below.",
      );
      setRevealed(true);
      return;
    }

    setGradingShort(true);
    try {
      const res = await fetch(`/api/practice/${currentItem.id}/grade-short-answer`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          userAnswer: textAnswer,
          overrideQuestion: mode === "variant" ? activePrompt.question : undefined,
          overrideReferenceAnswer: mode === "variant" ? activePrompt.answer : undefined,
          overrideRubric: mode === "variant" ? activeRubric ?? undefined : undefined,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error ?? "AI grading failed; you can still self-rate below.");
        setRevealed(true);
        return;
      }
      setShortGrading(data.grading);
      setIsCorrect(data.grading.totalScoreRatio >= 0.7);
      setRevealed(true);
    } finally {
      setGradingShort(false);
    }
  }

  const handleRate = useCallback(
    async (rating: 1 | 2 | 3 | 4) => {
      if (!currentItem || !activePrompt || submittingRating) return;
      setSubmittingRating(true);

      const userAnswerPayload =
        currentItem.itemType === "single_choice" || currentItem.itemType === "multiple_choice"
          ? selectedOptions
          : textAnswer;
      const durationMs = Math.max(0, Date.now() - cardStartMs);

      const saveOffline = async () => {
        const clientReviewId =
          typeof crypto !== "undefined" && "randomUUID" in crypto
            ? crypto.randomUUID()
            : `offline-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
        await enqueueOfflineReview({
          clientReviewId,
          practiceItemId: currentItem.id,
          rating,
          reviewMode: mode,
          renderedPrompt: activePrompt,
          userAnswer: userAnswerPayload,
          isCorrect,
          durationMs,
          reviewedAt: new Date().toISOString(),
        });
        await refreshPendingCount();
      };

      try {
        if (!isOnline) {
          await saveOffline();
        } else {
          try {
            const res = await fetch(`/api/practice/${currentItem.id}/review`, {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({
                rating,
                reviewMode: mode,
                renderedPrompt: activePrompt,
                userAnswer: userAnswerPayload,
                isCorrect,
                aiScore: shortGrading?.totalScoreRatio ?? null,
                aiFeedback: shortGrading ?? null,
                durationMs,
              }),
            });
            if (!res.ok) {
              await saveOffline();
            }
          } catch {
            await saveOffline();
          }
        }
        setCompletedCount((c) => c + 1);
        setCurrentIndex((idx) => idx + 1);
        resetCardState();
      } finally {
        setSubmittingRating(false);
      }
    },
    [
      currentItem,
      activePrompt,
      submittingRating,
      mode,
      selectedOptions,
      textAnswer,
      isCorrect,
      shortGrading,
      cardStartMs,
      isOnline,
      refreshPendingCount,
      resetCardState,
    ],
  );

  // Keyboard shortcuts: Space reveal, 1-4 rate, V toggle variant
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === "INPUT" || tag === "TEXTAREA") return;
      if (!currentItem) return;

      if (e.code === "Space" && !revealed && currentItem.itemType === "flashcard") {
        e.preventDefault();
        setRevealed(true);
      } else if (revealed && ["1", "2", "3", "4"].includes(e.key)) {
        e.preventDefault();
        void handleRate(Number(e.key) as 1 | 2 | 3 | 4);
      } else if (e.key.toLowerCase() === "v" && currentItem.allowVariants) {
        e.preventDefault();
        void handleSwitchMode(mode === "exact" ? "variant" : "exact");
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  });

  const ratingLabels: Record<1 | 2 | 3 | 4, string> = {
    1: isZh ? "重来" : "Again",
    2: isZh ? "困难" : "Hard",
    3: isZh ? "良好" : "Good",
    4: isZh ? "简单" : "Easy",
  };

  return (
    <div className="shell-focus">
      <header className="top-header">
        <div className="flex items-center gap-3">
          <Link href="/" className="btn btn-secondary btn-sm no-underline">
            <ArrowLeft size={14} />
            <span>{isZh ? "退出练习" : "Exit"}</span>
          </Link>
          <span className="type-mono-eyebrow">FSRS SPACED PRACTICE</span>
        </div>

        <div className="flex items-center gap-2.5">
          {(!isOnline || usingOfflineCache) && (
            <span className="badge-mastery" data-status="learning">
              <CloudOff size={12} />
              <span>{isZh ? "离线刷卡模式" : "Offline Mode"}</span>
            </span>
          )}
          {pendingSyncCount > 0 && (
            <button
              type="button"
              disabled={!isOnline || syncing}
              onClick={() => void triggerSync()}
              className="btn btn-secondary btn-sm"
            >
              <RefreshCw size={12} className={syncing ? "animate-spin" : ""} />
              <span className="tabular-nums">
                {pendingSyncCount} {isZh ? "条待同步" : "to sync"}
              </span>
            </button>
          )}
          {isOnline && queue.length > 0 && (
            <button
              type="button"
              onClick={() => {
                void saveCachedPracticeQueue(queue);
                setCachedAt(new Date().toISOString());
              }}
              className="btn btn-secondary btn-sm hidden sm:inline-flex"
              title={
                cachedAt
                  ? isZh
                    ? `已离线缓存 (${new Date(cachedAt).toLocaleTimeString()})`
                    : `Cached offline (${new Date(cachedAt).toLocaleTimeString()})`
                  : isZh
                    ? "缓存当前队列以便离线刷卡"
                    : "Cache queue for offline practice"
              }
            >
              <Download size={12} />
              <span>{isZh ? "离线缓存" : "Cache Offline"}</span>
            </button>
          )}
          <span className="tabular-nums font-mono text-[13px] text-[var(--color-body)]">
            {completedCount} / {queue.length}
          </span>
          <label className="flex items-center gap-1.5 text-[12px] text-[var(--color-body)]">
            <input
              type="checkbox"
              checked={includeUpcoming}
              onChange={(e) => setIncludeUpcoming(e.target.checked)}
              className="accent-[var(--color-primary)]"
            />
            <span>{isZh ? "含未到期" : "Include upcoming"}</span>
          </label>
        </div>
      </header>

      <div className="shell-focus-body">
        {loading ? (
          <div className="practice-card text-center py-12 text-[var(--color-mute)]">
            {isZh ? "加载 FSRS 复习队列中..." : "Loading FSRS review queue..."}
          </div>
        ) : !currentItem || !activePrompt ? (
          <div className="practice-card text-center py-12">
            <div className="type-mono-eyebrow mb-2">QUEUE COMPLETE</div>
            <h1 className="type-heading-md m-0">
              {completedCount > 0
                ? isZh
                  ? `本轮已完成 ${completedCount} 次间隔复习`
                  : `Completed ${completedCount} spaced reviews`
                : isZh
                  ? "当前暂无到期卡片"
                  : "No cards due right now"}
            </h1>
            <p className="mt-2 text-[14px] text-[var(--color-body)]">
              {isZh
                ? "你可以勾选右上角「含未到期」提前加练，或回到科目空间生成更多练习题。"
                : "Toggle 'Include upcoming' above to practice ahead, or return to a Subject to generate more items."}
            </p>
            <div className="mt-5 flex justify-center gap-2">
              <Link href="/subjects" className="btn btn-primary btn-sm no-underline">
                {isZh ? "前往科目空间" : "Go to Subjects"}
              </Link>
              <button
                type="button"
                onClick={() => void fetchQueue()}
                className="btn btn-secondary btn-sm"
              >
                <RefreshCw size={13} />
                <span>{isZh ? "刷新队列" : "Refresh"}</span>
              </button>
            </div>
          </div>
        ) : (
          <div
            className="practice-card"
            onTouchStart={(e) => {
              touchStartX.current = e.touches[0]?.clientX ?? null;
            }}
            onTouchEnd={(e) => {
              const start = touchStartX.current;
              const end = e.changedTouches[0]?.clientX ?? null;
              touchStartX.current = null;
              if (start === null || end === null) return;
              const dx = end - start;
              if (Math.abs(dx) < 64) return;
              if (!revealed && currentItem.itemType === "flashcard") {
                setRevealed(true);
              } else if (revealed) {
                // Swipe right -> Good (3), Swipe left -> Again (1)
                void handleRate(dx > 0 ? 3 : 1);
              }
            }}
          >
            <div className="mb-5 flex flex-wrap items-center justify-between gap-2 border-b border-[var(--color-hairline)] pb-3.5">
              <div className="flex flex-wrap items-center gap-2">
                <span className="badge-mastery" data-status="mastered">
                  {currentItem.itemType}
                </span>
                <span className="text-[13px] text-[var(--color-body)]">
                  {currentItem.subjectTitle} / {currentItem.conceptTitle}
                </span>
              </div>

              {currentItem.allowVariants && (
                <div className="segmented-control">
                  <button
                    type="button"
                    className="segmented-item !h-[26px] !px-2.5 !text-[12px]"
                    data-state={mode === "exact" ? "active" : "inactive"}
                    onClick={() => void handleSwitchMode("exact")}
                  >
                    {isZh ? "原题" : "Original"}
                  </button>
                  <button
                    type="button"
                    disabled={loadingVariant}
                    className="segmented-item !h-[26px] !px-2.5 !text-[12px]"
                    data-state={mode === "variant" ? "active" : "inactive"}
                    onClick={() => void handleSwitchMode("variant")}
                  >
                    <Sparkles size={11} className="mr-1 inline" />
                    {loadingVariant
                      ? isZh
                        ? "变式生成中..."
                        : "Generating..."
                      : isZh
                        ? "AI 变式"
                        : "AI Variant"}
                  </button>
                </div>
              )}
            </div>

            {/* Question Stem */}
            <div className="mb-5">
              <MarkdownRenderer content={activePrompt.question} />
            </div>

            {error && (
              <div className="mb-4 rounded-[6px] bg-[var(--color-error-soft)] px-3 py-2 text-[13px] text-[var(--color-error-deep)]">
                {error}
              </div>
            )}

            {/* Answer Interaction by Type */}
            {(currentItem.itemType === "single_choice" ||
              currentItem.itemType === "multiple_choice") &&
              activePrompt.options && (
                <div className="mb-5 flex flex-col gap-2">
                  {activePrompt.options.map((opt) => {
                    const isSelected = selectedOptions.includes(opt.id);
                    const isExpected = activePrompt.correctOptionIds?.includes(opt.id);
                    let state = isSelected ? "selected" : "idle";
                    if (revealed) {
                      if (isExpected) state = "correct";
                      else if (isSelected && !isExpected) state = "wrong";
                    }
                    return (
                      <button
                        key={opt.id}
                        type="button"
                        disabled={revealed}
                        data-state={state}
                        onClick={() => {
                          if (currentItem.itemType === "single_choice") {
                            setSelectedOptions([opt.id]);
                          } else {
                            setSelectedOptions((prev) =>
                              prev.includes(opt.id)
                                ? prev.filter((x) => x !== opt.id)
                                : [...prev, opt.id],
                            );
                          }
                        }}
                        className="choice-option"
                      >
                        <span className="kbd mt-0.5">{opt.id}</span>
                        <span className="flex-1">{opt.text}</span>
                      </button>
                    );
                  })}
                </div>
              )}

            {currentItem.itemType === "fill_blank" && (
              <div className="mb-5">
                <input
                  type="text"
                  disabled={revealed}
                  value={textAnswer}
                  onChange={(e) => setTextAnswer(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter" && !revealed) void handleCheckAnswer();
                  }}
                  placeholder={isZh ? "输入填空答案..." : "Type your answer..."}
                  className="input"
                />
              </div>
            )}

            {currentItem.itemType === "short_answer" && (
              <div className="mb-5">
                <textarea
                  disabled={revealed || gradingShort}
                  value={textAnswer}
                  onChange={(e) => setTextAnswer(e.target.value)}
                  placeholder={
                    isZh
                      ? "写出你的核心推导或费曼解释，提交后 AI 将按评分要点批改..."
                      : "Write your explanation. AI will grade it criterion-by-criterion against the rubric..."
                  }
                  className="textarea"
                />
              </div>
            )}

            {!revealed ? (
              <div className="flex justify-end">
                <button
                  type="button"
                  disabled={gradingShort}
                  onClick={() => void handleCheckAnswer()}
                  className="btn btn-primary"
                >
                  {gradingShort
                    ? isZh
                      ? "AI 正在按要点批改..."
                      : "AI Rubric Grading..."
                    : currentItem.itemType === "flashcard"
                      ? isZh
                        ? "显示答案 (Space)"
                        : "Show Answer (Space)"
                      : isZh
                        ? "提交检查"
                        : "Check Answer"}
                </button>
              </div>
            ) : (
              <div className="mt-5 border-t border-[var(--color-hairline)] pt-5">
                {isCorrect !== null && (
                  <div
                    className={`mb-3 flex items-center gap-2 text-[14px] font-medium ${
                      isCorrect ? "text-[var(--color-link)]" : "text-[var(--color-error-deep)]"
                    }`}
                  >
                    {isCorrect ? <CheckCircle2 size={16} /> : <XCircle size={16} />}
                    <span>
                      {isCorrect
                        ? isZh
                          ? "回答准确"
                          : "Correct"
                        : isZh
                          ? "需要巩固"
                          : "Needs reinforcement"}
                      {shortGrading
                        ? ` · ${Math.round(shortGrading.totalScoreRatio * 100)}%`
                        : ""}
                    </span>
                  </div>
                )}

                {activePrompt.answer && (
                  <div className="mb-3 rounded-[8px] border border-[var(--color-hairline)] bg-[var(--color-canvas)] p-3.5">
                    <div className="type-mono-eyebrow mb-1">
                      {isZh ? "参考答案" : "REFERENCE ANSWER"}
                    </div>
                    <MarkdownRenderer content={activePrompt.answer} compact />
                  </div>
                )}

                {activePrompt.explanation && (
                  <div className="mb-3 text-[13.5px] text-[var(--color-body)]">
                    <div className="type-mono-eyebrow mb-1">
                      {isZh ? "解析" : "EXPLANATION"}
                    </div>
                    <MarkdownRenderer content={activePrompt.explanation} compact />
                  </div>
                )}

                {shortGrading && (
                  <div className="rubric-list">
                    <div className="type-mono-eyebrow">AI RUBRIC FEEDBACK</div>
                    <p className="m-0 text-[13px] text-[var(--color-ink)]">
                      {shortGrading.overallFeedback}
                    </p>
                    {shortGrading.criteriaResults.map((cr) => (
                      <div key={cr.criterionId} className="rubric-item" data-verdict={cr.verdict}>
                        <div>
                          <div className="font-medium text-[var(--color-ink)]">
                            {cr.criterionId} · {cr.verdict.toUpperCase()}
                          </div>
                          <div className="text-[var(--color-body)]">{cr.comment}</div>
                        </div>
                        <span className="tabular-nums font-mono text-[12px] font-medium">
                          {cr.earnedPoints}/{cr.maxPoints}
                        </span>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}
          </div>
        )}
      </div>

      {/* Sticky FSRS 4-Key Rating Bar */}
      {currentItem && revealed && (
        <div className="fsrs-rating-bar">
          <div className="fsrs-rating-grid">
            {currentItem.intervalPreviews.map((p) => (
              <button
                key={p.rating}
                type="button"
                disabled={submittingRating}
                data-rating={p.label}
                data-recommended={
                  shortGrading?.suggestedFsrsRating === p.rating ? "true" : "false"
                }
                onClick={() => void handleRate(p.rating)}
                className="fsrs-btn"
              >
                <div className="flex items-center gap-1.5 text-[13px] font-medium">
                  <span className="kbd">{p.rating}</span>
                  <span>{ratingLabels[p.rating]}</span>
                </div>
                <span className="font-mono text-[11px] opacity-80">
                  {formatInterval(p, isZh)}
                </span>
              </button>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
