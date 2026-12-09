"use client";

import type { DiagnosticReport, PracticePromptData } from "@evalia/db";
import {
  ArrowLeft,
  CalendarClock,
  CheckCircle2,
  Clock,
  Flag,
  Send,
  XCircle,
} from "lucide-react";
import Link from "next/link";
import { useLocale } from "next-intl";
import { useCallback, useEffect, useState } from "react";
import { MarkdownRenderer } from "@/components/markdown-renderer";
import { pollJob } from "@/lib/poll-job";

interface ExamDetail {
  id: string;
  subjectId: string;
  subjectTitle: string;
  title: string;
  status: string;
  blueprint: { durationMinutes: number };
  expiresAt: string | null;
  totalPoints: number;
  earnedPoints: number | null;
  percentageScore: number | null;
  diagnosticReport: DiagnosticReport | null;
}

interface ExamQuestionItem {
  id: string;
  conceptNodeId: string;
  conceptTitle: string;
  orderIndex: number;
  questionType: "flashcard" | "single_choice" | "multiple_choice" | "fill_blank" | "short_answer";
  points: number;
  promptData: Partial<PracticePromptData> & { question: string };
  userAnswer: unknown;
  flagged: boolean;
  earnedPoints: number | null;
  gradingDetail: Record<string, unknown> | null;
  syncedPracticeItemId: string | null;
}

export function ExamRoom({ examId }: { examId: string }) {
  const locale = useLocale();
  const isZh = locale === "zh-CN";

  const [exam, setExam] = useState<ExamDetail | null>(null);
  const [questions, setQuestions] = useState<ExamQuestionItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [currentIdx, setCurrentIdx] = useState(0);
  const [answers, setAnswers] = useState<Record<string, unknown>>({});
  const [flags, setFlags] = useState<Record<string, boolean>>({});
  const [remainingSec, setRemainingSec] = useState<number | null>(null);
  const [starting, setStarting] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const loadExam = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch(`/api/exams/${examId}`);
      if (!res.ok) {
        setError("Exam not found");
        return;
      }
      const data = await res.json();
      setExam(data.exam);
      setQuestions(data.questions ?? []);
      const initAnswers: Record<string, unknown> = {};
      const initFlags: Record<string, boolean> = {};
      for (const q of data.questions ?? []) {
        if (q.userAnswer !== null && q.userAnswer !== undefined) {
          initAnswers[q.id] = q.userAnswer;
        }
        initFlags[q.id] = Boolean(q.flagged);
      }
      setAnswers(initAnswers);
      setFlags(initFlags);
    } finally {
      setLoading(false);
    }
  }, [examId]);

  useEffect(() => {
    void loadExam();
  }, [loadExam]);

  // Reopened while a background grading job runs: re-check until it finishes.
  useEffect(() => {
    if (exam?.status !== "grading" || submitting) return;
    const id = setInterval(async () => {
      const res = await fetch(`/api/exams/${examId}`, { cache: "no-store" });
      if (!res.ok) return;
      const data = await res.json();
      if (data.exam?.status !== "grading") void loadExam();
    }, 3000);
    return () => clearInterval(id);
  }, [exam?.status, examId, loadExam, submitting]);

  // Countdown timer when in_progress
  useEffect(() => {
    if (exam?.status !== "in_progress" || !exam.expiresAt) {
      setRemainingSec(null);
      return;
    }
    const tick = () => {
      const diff = Math.max(
        0,
        Math.floor((new Date(exam.expiresAt!).getTime() - Date.now()) / 1000),
      );
      setRemainingSec(diff);
    };
    tick();
    const id = setInterval(tick, 1000);
    return () => clearInterval(id);
  }, [exam]);

  async function handleStart() {
    setStarting(true);
    try {
      const res = await fetch(`/api/exams/${examId}/start`, { method: "POST" });
      if (res.ok) {
        await loadExam();
      }
    } finally {
      setStarting(false);
    }
  }

  async function saveDraft(questionId: string, nextAnswer?: unknown, nextFlag?: boolean) {
    await fetch(`/api/exams/${examId}/answers`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        questionId,
        userAnswer: nextAnswer,
        flagged: nextFlag,
      }),
    });
  }

  async function handleSubmitExam() {
    setSubmitting(true);
    setError(null);
    try {
      const res = await fetch(`/api/exams/${examId}/submit`, {
        method: "POST",
        headers: { "Content-Type": "application/json", Prefer: "respond-async" },
        body: JSON.stringify({ answers }),
      });
      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        setError(data.error ?? "Submit failed");
        return;
      }
      const data = await res.json().catch(() => ({}));
      if (res.status === 202 && data.job?.id) {
        setExam((prev) => (prev ? { ...prev, status: "grading" } : prev));
        const job = await pollJob(data.job.id, { intervalMs: 2500 });
        if (job?.status === "failed") {
          setError(
            isZh
              ? `阅卷失败：${job.errorMessage ?? "未知错误"}。答案已保存，可以重新提交。`
              : `Grading failed: ${job.errorMessage ?? "unknown error"}. Your answers are saved; submit again.`,
          );
        }
      }
      await loadExam();
    } finally {
      setSubmitting(false);
    }
  }

  if (loading) {
    return (
      <div className="shell-focus items-center justify-center p-8 text-[var(--color-mute)]">
        {isZh ? "加载试卷中..." : "Loading exam..."}
      </div>
    );
  }

  if (!exam) {
    return (
      <div className="shell-focus items-center justify-center p-8">
        <div className="feature-card text-center">
          <p className="m-0 text-[var(--color-error-deep)]">{error ?? "Exam not found"}</p>
          <Link href="/exams" className="btn btn-secondary btn-sm mt-4 no-underline">
            {isZh ? "返回考试中心" : "Back to Exams"}
          </Link>
        </div>
      </div>
    );
  }

  if (exam.status === "grading") {
    return (
      <div className="shell-focus items-center justify-center p-8">
        <div className="feature-card text-center">
          <p className="m-0 font-medium">{isZh ? "正在阅卷…" : "Grading your exam…"}</p>
          <p className="m-0 mt-2 text-sm text-[var(--color-mute)]">
            {isZh
              ? "主观题由 AI 按评分细则批改，可能需要一两分钟。可以离开本页，稍后回来查看报告。"
              : "Short answers are graded by AI against the rubric, which can take a minute or two. You can leave and come back for the report."}
          </p>
        </div>
      </div>
    );
  }

  // 1. Pre-start screen
  if (exam.status === "ready") {
    return (
      <div className="shell-focus">
        <header className="top-header">
          <Link href="/exams" className="btn btn-secondary btn-sm no-underline">
            <ArrowLeft size={14} />
            <span>{isZh ? "考试中心" : "Exams"}</span>
          </Link>
          <span className="type-mono-eyebrow">EXAM BRIEFING</span>
        </header>
        <div className="shell-focus-body flex items-center justify-center">
          <div className="feature-card-elevated w-full max-w-[540px] text-center">
            <div className="type-mono-eyebrow mb-2">{exam.subjectTitle}</div>
            <h1 className="type-heading-lg m-0 !text-[26px]">{exam.title}</h1>
            <div className="my-5 flex justify-center gap-6 font-mono text-[13px] text-[var(--color-body)]">
              <span>
                {questions.length} {isZh ? "道题目" : "questions"}
              </span>
              <span>
                {exam.totalPoints} {isZh ? "总分" : "points"}
              </span>
              <span>
                {exam.blueprint.durationMinutes} {isZh ? "分钟" : "min"}
              </span>
            </div>
            <p className="mb-6 text-[13.5px] text-[var(--color-body)]">
              {isZh
                ? "开考后将进入零干扰计时考场，屏蔽 AI 提示。交卷后自动执行客观即判与 Rubric AI 主观阅卷，并自动将错题同步到你的 FSRS 复习队列。"
                : "Entering timed distraction-free mode with hints disabled. Upon submission, objective and rubric AI grading run automatically and mistakes sync to FSRS."}
            </p>
            <button
              type="button"
              disabled={starting}
              onClick={handleStart}
              className="btn btn-primary"
            >
              {starting ? (isZh ? "正在开考..." : "Starting...") : isZh ? "开始计时考试" : "Start Timed Exam"}
            </button>
          </div>
        </div>
      </div>
    );
  }

  // 2. Post-Exam Diagnostic Report (status === 'graded')
  if (exam.status === "graded") {
    const report = exam.diagnosticReport;
    const syncedCount = questions.filter((q) => Boolean(q.syncedPracticeItemId)).length;
    return (
      <div className="shell-focus">
        <header className="top-header">
          <div className="flex items-center gap-3">
            <Link href="/exams" className="btn btn-secondary btn-sm no-underline">
              <ArrowLeft size={14} />
              <span>{isZh ? "考试中心" : "Exams"}</span>
            </Link>
            <span className="font-medium text-[var(--color-ink)]">{exam.title}</span>
          </div>
          <Link
            href={`/practice?subjectId=${exam.subjectId}`}
            className="btn btn-primary btn-sm no-underline"
          >
            <CalendarClock size={14} />
            <span>{isZh ? `立即复习错题 (${syncedCount})` : `Practice Mistakes (${syncedCount})`}</span>
          </Link>
        </header>

        <div className="shell-focus-body !max-w-[920px] flex flex-col gap-6">
          {/* Score Summary */}
          <section className="feature-card flex flex-wrap items-center justify-between gap-4">
            <div>
              <div className="type-mono-eyebrow mb-1">DIAGNOSTIC REPORT</div>
              <h1 className="type-heading-lg m-0">{exam.title}</h1>
              {report?.summary && (
                <p className="mt-2 mb-0 max-w-[64ch] text-[14px] text-[var(--color-body)]">
                  {report.summary}
                </p>
              )}
            </div>
            <div className="text-right">
              <div className="tabular-nums font-mono text-[36px] font-semibold leading-none text-[var(--color-ink)]">
                {exam.percentageScore ?? 0}%
              </div>
              <div className="mt-1 font-mono text-[13px] text-[var(--color-mute)]">
                {exam.earnedPoints ?? 0} / {exam.totalPoints} pts
              </div>
            </div>
          </section>

          {/* Concept Tree Mastery Delta Breakdown */}
          {report && report.conceptBreakdown.length > 0 && (
            <section className="feature-card flex flex-col gap-3">
              <div className="type-mono-eyebrow">
                {isZh ? "知识概念树诊断与掌握度变化" : "KNOWLEDGE TREE MASTERY DELTA"}
              </div>
              <div className="flex flex-col gap-2.5">
                {report.conceptBreakdown.map((item) => {
                  const delta = Math.round((item.masteryAfter - item.masteryBefore) * 10) / 10;
                  return (
                    <div
                      key={item.conceptNodeId}
                      className="rounded-[8px] border border-[var(--color-hairline)] p-3.5"
                    >
                      <div className="mb-1.5 flex flex-wrap items-center justify-between gap-2">
                        <Link
                          href={`/subjects/${exam.subjectId}?nodeId=${item.conceptNodeId}`}
                          className="font-medium text-[var(--color-ink)] no-underline hover:underline"
                        >
                          {item.title}
                        </Link>
                        <div className="flex items-center gap-3 font-mono text-[12px]">
                          <span>
                            {item.earnedPoints}/{item.totalPoints} ({item.percentage}%)
                          </span>
                          <span
                            className={
                              delta >= 0
                                ? "text-[var(--color-link)]"
                                : "text-[var(--color-error-deep)]"
                            }
                          >
                            {Math.round(item.masteryBefore)}% → {Math.round(item.masteryAfter)}% (
                            {delta >= 0 ? `+${delta}` : delta}%)
                          </span>
                        </div>
                      </div>
                      <div className="mastery-bar-track">
                        <div
                          className="mastery-bar-fill"
                          style={{ width: `${Math.min(100, item.percentage)}%` }}
                        />
                      </div>
                    </div>
                  );
                })}
              </div>
            </section>
          )}

          {/* Per-Question Grading Detail */}
          <section className="flex flex-col gap-3">
            <div className="type-mono-eyebrow">
              {isZh ? "逐题阅卷与 RUBRIC 评分明细" : "QUESTION & RUBRIC BREAKDOWN"}
            </div>
            {questions.map((q, idx) => {
              const ratio = q.points > 0 ? (q.earnedPoints ?? 0) / q.points : 0;
              const passed = ratio >= 0.7;
              const criteria = Array.isArray(q.gradingDetail?.criteriaResults)
                ? (q.gradingDetail.criteriaResults as Array<{
                    criterionId: string;
                    verdict: "hit" | "partial" | "miss";
                    earnedPoints: number;
                    maxPoints: number;
                    comment: string;
                  }>)
                : [];

              return (
                <div key={q.id} className="feature-card flex flex-col gap-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <span className="kbd">#{idx + 1}</span>
                      <span className="badge-mastery" data-status={passed ? "mastered" : "at_risk"}>
                        {passed ? <CheckCircle2 size={11} /> : <XCircle size={11} />}
                        <span>
                          {q.earnedPoints ?? 0}/{q.points}
                        </span>
                      </span>
                      <span className="text-[13px] text-[var(--color-body)]">
                        {q.conceptTitle}
                      </span>
                    </div>
                    {q.syncedPracticeItemId && (
                      <span className="badge-mastery" data-status="learning">
                        {isZh ? "已回流 FSRS 队列" : "Synced to FSRS"}
                      </span>
                    )}
                  </div>

                  <MarkdownRenderer content={q.promptData.question} compact />

                  <div className="rounded-[6px] border border-[var(--color-hairline)] bg-[var(--color-canvas)] p-3 text-[13px]">
                    <div className="type-mono-eyebrow mb-1">
                      {isZh ? "你的作答" : "YOUR ANSWER"}
                    </div>
                    <div className="text-[var(--color-ink)]">
                      {Array.isArray(q.userAnswer)
                        ? q.userAnswer.join(", ")
                        : String(q.userAnswer ?? (isZh ? "（未作答）" : "(no answer)"))}
                    </div>
                  </div>

                  {q.promptData.explanation && (
                    <div className="text-[13px] text-[var(--color-body)]">
                      <div className="type-mono-eyebrow mb-1">
                        {isZh ? "参考解析" : "EXPLANATION"}
                      </div>
                      <MarkdownRenderer content={q.promptData.explanation} compact />
                    </div>
                  )}

                  {criteria.length > 0 && (
                    <div className="rubric-list">
                      {criteria.map((c) => (
                        <div key={c.criterionId} className="rubric-item" data-verdict={c.verdict}>
                          <div>
                            <div className="font-medium text-[var(--color-ink)]">
                              {c.criterionId} · {c.verdict.toUpperCase()}
                            </div>
                            <div className="text-[var(--color-body)]">{c.comment}</div>
                          </div>
                          <span className="tabular-nums font-mono text-[12px]">
                            {c.earnedPoints}/{c.maxPoints}
                          </span>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              );
            })}
          </section>
        </div>
      </div>
    );
  }

  // 3. Timed Distraction-Free Exam Room (in_progress)
  const currentQ = questions[currentIdx];
  const mins = remainingSec !== null ? Math.floor(remainingSec / 60) : 0;
  const secs = remainingSec !== null ? remainingSec % 60 : 0;
  const urgency =
    remainingSec !== null && remainingSec < 60
      ? "critical"
      : remainingSec !== null && remainingSec < 300
        ? "warn"
        : "normal";

  const answeredCount = questions.filter((q) => {
    const val = answers[q.id];
    if (Array.isArray(val)) return val.length > 0;
    return typeof val === "string" ? val.trim().length > 0 : Boolean(val);
  }).length;

  return (
    <div className="shell-focus">
      <header className="top-header">
        <div className="flex items-center gap-3">
          <span className="font-medium text-[var(--color-ink)]">{exam.title}</span>
          <span className="font-mono text-[12px] text-[var(--color-mute)]">
            {currentIdx + 1} / {questions.length}
          </span>
        </div>

        <div className="exam-timer" data-urgency={urgency}>
          <Clock size={14} />
          <span>
            {String(mins).padStart(2, "0")}:{String(secs).padStart(2, "0")}
          </span>
        </div>

        <button
          type="button"
          disabled={submitting}
          onClick={() => void handleSubmitExam()}
          className="btn btn-primary btn-sm"
        >
          <Send size={13} />
          <span>
            {submitting
              ? isZh
                ? "AI 阅卷中..."
                : "Grading..."
              : isZh
                ? `交卷 (${answeredCount}/${questions.length})`
                : `Submit (${answeredCount}/${questions.length})`}
          </span>
        </button>
      </header>

      <div className="shell-focus-body !max-w-[960px] grid grid-cols-1 gap-6 md:grid-cols-12">
        {/* Main Question Area */}
        <div className="md:col-span-8">
          {currentQ && (
            <div className="practice-card !max-w-none">
              <div className="mb-4 flex items-center justify-between border-b border-[var(--color-hairline)] pb-3">
                <div className="flex items-center gap-2">
                  <span className="kbd">#{currentIdx + 1}</span>
                  <span className="badge-mastery" data-status="unstarted">
                    {currentQ.questionType} · {currentQ.points} pts
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    const next = !flags[currentQ.id];
                    setFlags((prev) => ({ ...prev, [currentQ.id]: next }));
                    void saveDraft(currentQ.id, undefined, next);
                  }}
                  className={`btn btn-sm ${flags[currentQ.id] ? "btn-primary" : "btn-secondary"}`}
                >
                  <Flag size={13} />
                  <span>{flags[currentQ.id] ? (isZh ? "已标记" : "Flagged") : isZh ? "标记" : "Flag"}</span>
                </button>
              </div>

              <div className="mb-5">
                <MarkdownRenderer content={currentQ.promptData.question} />
              </div>

              {(currentQ.questionType === "single_choice" ||
                currentQ.questionType === "multiple_choice") &&
                currentQ.promptData.options && (
                  <div className="flex flex-col gap-2">
                    {currentQ.promptData.options.map((opt) => {
                      const val = answers[currentQ.id];
                      const selectedList = Array.isArray(val)
                        ? (val as string[])
                        : typeof val === "string"
                          ? [val]
                          : [];
                      const selected = selectedList.includes(opt.id);

                      return (
                        <button
                          key={opt.id}
                          type="button"
                          data-state={selected ? "selected" : "idle"}
                          onClick={() => {
                            const nextVal =
                              currentQ.questionType === "single_choice"
                                ? opt.id
                                : selected
                                  ? selectedList.filter((x) => x !== opt.id)
                                  : [...selectedList, opt.id];
                            setAnswers((prev) => ({ ...prev, [currentQ.id]: nextVal }));
                            void saveDraft(currentQ.id, nextVal);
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

              {currentQ.questionType === "fill_blank" && (
                <input
                  type="text"
                  value={typeof answers[currentQ.id] === "string" ? String(answers[currentQ.id]) : ""}
                  onChange={(e) => {
                    const v = e.target.value;
                    setAnswers((prev) => ({ ...prev, [currentQ.id]: v }));
                  }}
                  onBlur={() => void saveDraft(currentQ.id, answers[currentQ.id])}
                  placeholder={isZh ? "输入填空答案..." : "Type your answer..."}
                  className="input"
                />
              )}

              {currentQ.questionType === "short_answer" && (
                <textarea
                  value={typeof answers[currentQ.id] === "string" ? String(answers[currentQ.id]) : ""}
                  onChange={(e) => {
                    const v = e.target.value;
                    setAnswers((prev) => ({ ...prev, [currentQ.id]: v }));
                  }}
                  onBlur={() => void saveDraft(currentQ.id, answers[currentQ.id])}
                  placeholder={isZh ? "输入你的完整论述..." : "Write your full response..."}
                  className="textarea min-h-[180px]"
                />
              )}

              <div className="mt-6 flex items-center justify-between border-t border-[var(--color-hairline)] pt-4">
                <button
                  type="button"
                  disabled={currentIdx === 0}
                  onClick={() => setCurrentIdx((i) => Math.max(0, i - 1))}
                  className="btn btn-secondary btn-sm"
                >
                  {isZh ? "上一题" : "Previous"}
                </button>
                <button
                  type="button"
                  disabled={currentIdx === questions.length - 1}
                  onClick={() => setCurrentIdx((i) => Math.min(questions.length - 1, i + 1))}
                  className="btn btn-secondary btn-sm"
                >
                  {isZh ? "下一题" : "Next"}
                </button>
              </div>
            </div>
          )}
        </div>

        {/* Question Palette Sidebar */}
        <aside className="md:col-span-4">
          <div className="feature-card flex flex-col gap-3">
            <div className="type-mono-eyebrow">
              {isZh ? "答题卡" : "QUESTION PALETTE"}
            </div>
            <div className="exam-palette-grid">
              {questions.map((q, idx) => {
                const val = answers[q.id];
                const isAnswered = Array.isArray(val)
                  ? val.length > 0
                  : typeof val === "string"
                    ? val.trim().length > 0
                    : Boolean(val);
                return (
                  <button
                    key={q.id}
                    type="button"
                    data-current={idx === currentIdx ? "true" : "false"}
                    data-answered={isAnswered ? "true" : "false"}
                    data-flagged={flags[q.id] ? "true" : "false"}
                    onClick={() => setCurrentIdx(idx)}
                    className="palette-cell"
                  >
                    {idx + 1}
                  </button>
                );
              })}
            </div>
            {error && (
              <div className="rounded-[6px] bg-[var(--color-error-soft)] px-3 py-2 text-[12px] text-[var(--color-error-deep)]">
                {error}
              </div>
            )}
          </div>
        </aside>
      </div>
    </div>
  );
}
