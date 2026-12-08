"use client";

import type { CatSummaryReport, CatThetaStep, PracticePromptData } from "@evalia/db";
import {
  Activity,
  ArrowLeft,
  ArrowRight,
  CheckCircle2,
  Flag,
  Sparkles,
  Target,
  XCircle,
} from "lucide-react";
import Link from "next/link";
import { useLocale } from "next-intl";
import { useState } from "react";
import { MarkdownRenderer } from "@/components/markdown-renderer";

export interface CatActiveQuestion {
  id: string;
  conceptNodeId: string;
  conceptTitle: string;
  orderIndex: number;
  questionType: "single_choice" | "multiple_choice" | "fill_blank" | "short_answer";
  difficultyB: number;
  promptData: PracticePromptData;
}

export interface CatSessionView {
  id: string;
  subjectId: string;
  subjectTitle: string;
  title: string;
  status: "in_progress" | "completed" | "abandoned";
  minQuestions: number;
  maxQuestions: number;
  seThreshold: number;
  theta: number;
  standardError: number;
  abilityScore: number;
  thetaHistory: CatThetaStep[];
  summaryReport: CatSummaryReport | null;
}

interface GradedFeedback {
  id: string;
  conceptTitle: string;
  difficultyB: number;
  isCorrect: boolean;
  scoreRatio: number;
  promptData: PracticePromptData;
  thetaAfter: number;
  seAfter: number;
  abilityScore: number;
}

function difficultyBadge(b: number, isZh: boolean): { label: string; status: string } {
  if (b <= -0.75) return { label: isZh ? "基础" : "Foundational", status: "unstarted" };
  if (b <= 0.45) return { label: isZh ? "中等" : "Intermediate", status: "learning" };
  if (b <= 1.35) return { label: isZh ? "进阶" : "Advanced", status: "practicing" };
  return { label: isZh ? "专家" : "Expert", status: "at_risk" };
}

function ThetaTrajectoryChart({ steps, isZh }: { steps: CatThetaStep[]; isZh: boolean }) {
  if (steps.length === 0) return null;
  const width = 560;
  const height = 190;
  const padL = 42;
  const padR = 20;
  const padT = 18;
  const padB = 30;
  const plotW = width - padL - padR;
  const plotH = height - padT - padB;

  const points = [
    { step: 0, theta: 0, se: 1, isCorrect: true },
    ...steps.map((s) => ({ step: s.step, theta: s.theta, se: s.standardError, isCorrect: s.isCorrect })),
  ];
  const maxStep = Math.max(1, points[points.length - 1]!.step);

  const xOf = (step: number) => padL + (step / maxStep) * plotW;
  const yOf = (theta: number) => {
    const clamped = Math.max(-3, Math.min(3, theta));
    return padT + ((3 - clamped) / 6) * plotH;
  };

  const upper = points.map((p) => `${xOf(p.step).toFixed(1)},${yOf(p.theta + p.se).toFixed(1)}`);
  const lower = [...points]
    .reverse()
    .map((p) => `${xOf(p.step).toFixed(1)},${yOf(p.theta - p.se).toFixed(1)}`);
  const bandPath = `M ${upper.join(" L ")} L ${lower.join(" L ")} Z`;
  const linePath = points
    .map((p, i) => `${i === 0 ? "M" : "L"} ${xOf(p.step).toFixed(1)},${yOf(p.theta).toFixed(1)}`)
    .join(" ");

  return (
    <div className="w-full overflow-x-auto">
      <svg
        viewBox={`0 0 ${width} ${height}`}
        className="w-full max-w-[640px]"
        role="img"
        aria-label={isZh ? "IRT 能力估计收敛曲线" : "IRT ability convergence trajectory"}
      >
        {[-2, -1, 0, 1, 2].map((tick) => (
          <g key={tick}>
            <line
              x1={padL}
              x2={width - padR}
              y1={yOf(tick)}
              y2={yOf(tick)}
              stroke="var(--color-hairline)"
              strokeDasharray={tick === 0 ? undefined : "3 3"}
            />
            <text
              x={padL - 8}
              y={yOf(tick) + 4}
              textAnchor="end"
              fill="var(--color-mute)"
              fontSize="10"
              fontFamily="var(--font-mono)"
            >
              {tick > 0 ? `+${tick}` : tick}
            </text>
          </g>
        ))}

        <path d={bandPath} fill="var(--color-link-soft)" opacity="0.55" />
        <path
          d={linePath}
          fill="none"
          stroke="var(--color-link)"
          strokeWidth="2.2"
          strokeLinejoin="round"
        />

        {points.slice(1).map((p) => (
          <circle
            key={p.step}
            cx={xOf(p.step)}
            cy={yOf(p.theta)}
            r="4.5"
            fill={p.isCorrect ? "var(--status-mastered)" : "var(--status-at-risk)"}
            stroke="var(--color-canvas-elevated)"
            strokeWidth="1.5"
          />
        ))}

        <text
          x={padL}
          y={height - 6}
          fill="var(--color-mute)"
          fontSize="10"
          fontFamily="var(--font-mono)"
        >
          {isZh ? "题序 (Step 0 -> N) · 阴影带 = θ ± SE 置信区间" : "Step (0 -> N) · Shaded band = θ ± SE"}
        </text>
      </svg>
    </div>
  );
}

export function CatSessionRoom({
  initialSession,
  initialActiveQuestion,
}: {
  initialSession: CatSessionView;
  initialActiveQuestion: CatActiveQuestion | null;
}) {
  const locale = useLocale();
  const isZh = locale === "zh-CN";

  const [session, setSession] = useState<CatSessionView>(initialSession);
  const [activeQuestion, setActiveQuestion] = useState<CatActiveQuestion | null>(
    initialActiveQuestion,
  );
  const [pendingNextQuestion, setPendingNextQuestion] = useState<CatActiveQuestion | null>(null);
  const [gradedFeedback, setGradedFeedback] = useState<GradedFeedback | null>(null);
  const [completedReport, setCompletedReport] = useState<CatSummaryReport | null>(
    initialSession.summaryReport,
  );

  const [selectedOptions, setSelectedOptions] = useState<string[]>([]);
  const [textAnswer, setTextAnswer] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [finishing, setFinishing] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const answeredCount = session.thetaHistory.length;
  const seConvergencePct = Math.round(
    Math.max(0, Math.min(100, ((1 - session.standardError) / (1 - session.seThreshold)) * 100)),
  );

  async function handleSubmitAnswer() {
    if (!activeQuestion || submitting) return;
    setError(null);
    setSubmitting(true);
    try {
      const payloadAnswer =
        activeQuestion.questionType === "single_choice" ||
        activeQuestion.questionType === "multiple_choice"
          ? selectedOptions
          : textAnswer;

      const res = await fetch(`/api/cat/${session.id}/answer`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          responseId: activeQuestion.id,
          userAnswer: payloadAnswer,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error ?? "Failed to submit answer");
        return;
      }

      setGradedFeedback(data.graded);
      setSession((prev) => ({
        ...prev,
        theta: data.estimate.theta,
        standardError: data.estimate.standardError,
        abilityScore: data.estimate.abilityScore,
        thetaHistory: data.thetaHistory ?? prev.thetaHistory,
        status: data.completed ? "completed" : "in_progress",
        summaryReport: data.summaryReport ?? prev.summaryReport,
      }));

      if (data.completed) {
        setPendingNextQuestion(null);
        setCompletedReport(data.summaryReport);
      } else {
        setPendingNextQuestion(data.nextQuestion);
      }
    } finally {
      setSubmitting(false);
    }
  }

  function handleAdvanceNext() {
    setGradedFeedback(null);
    setSelectedOptions([]);
    setTextAnswer("");
    setError(null);
    if (pendingNextQuestion) {
      setActiveQuestion(pendingNextQuestion);
      setPendingNextQuestion(null);
    } else if (completedReport) {
      setActiveQuestion(null);
    }
  }

  async function handleFinishEarly() {
    setFinishing(true);
    setError(null);
    try {
      const res = await fetch(`/api/cat/${session.id}/finish`, { method: "POST" });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error ?? "Failed to finalize CAT diagnostic");
        return;
      }
      setCompletedReport(data.summaryReport);
      setSession((prev) => ({
        ...prev,
        status: "completed",
        summaryReport: data.summaryReport,
      }));
      setActiveQuestion(null);
      setGradedFeedback(null);
    } finally {
      setFinishing(false);
    }
  }

  const isCompletedView = session.status === "completed" && !gradedFeedback && completedReport;

  return (
    <div className="shell-focus">
      <header className="top-header">
        <div className="flex items-center gap-3 min-w-0">
          <Link href="/exams" className="btn btn-secondary btn-sm no-underline shrink-0">
            <ArrowLeft size={14} />
            <span>{isZh ? "返回考试中心" : "Exams"}</span>
          </Link>
          <span className="type-mono-eyebrow hidden sm:inline">CAT ADAPTIVE DIAGNOSTIC</span>
          <span className="truncate text-[13px] font-medium text-[var(--color-ink)]">
            {session.title}
          </span>
        </div>

        <div className="flex items-center gap-3 shrink-0">
          <div className="hidden items-center gap-2 font-mono text-[12px] text-[var(--color-body)] md:flex">
            <Activity size={13} className="text-[var(--color-link)]" />
            <span className="tabular-nums">
              θ = {session.theta >= 0 ? "+" : ""}
              {session.theta.toFixed(2)}
            </span>
            <span className="text-[var(--color-faint)]">|</span>
            <span className="tabular-nums">SE = {session.standardError.toFixed(2)}</span>
          </div>
          <span className="tabular-nums font-mono text-[12px] text-[var(--color-ink)]">
            {answeredCount} / {session.maxQuestions}
          </span>
          {session.status === "in_progress" && answeredCount >= 1 && (
            <button
              type="button"
              disabled={finishing}
              onClick={() => void handleFinishEarly()}
              className="btn btn-secondary btn-sm"
            >
              <Flag size={13} />
              <span>{finishing ? (isZh ? "生成中..." : "Finishing...") : isZh ? "提前结束" : "Finish"}</span>
            </button>
          )}
        </div>
      </header>

      <div className="shell-focus-body">
        {isCompletedView ? (
          <div className="mx-auto flex w-full max-w-[820px] flex-col gap-5">
            <div className="feature-card-elevated flex flex-col gap-4">
              <div className="flex flex-wrap items-start justify-between gap-4">
                <div>
                  <div className="type-mono-eyebrow mb-1">CAT DIAGNOSTIC REPORT</div>
                  <h1 className="type-heading-lg m-0">{session.title}</h1>
                  <p className="mt-1 text-[13px] text-[var(--color-body)]">
                    {isZh
                      ? `基于 2PL IRT 自适应评估完成 ${completedReport.questionsAnswered} 题，已自动校准知识概念树基线并将 ${completedReport.syncedPracticeCount} 道薄弱题同步至 FSRS 间隔队列。`
                      : `Completed ${completedReport.questionsAnswered} adaptive IRT items. Knowledge Concept Tree baseline calibrated and ${completedReport.syncedPracticeCount} weak items synced to FSRS.`}
                  </p>
                </div>
                <div className="rounded-[10px] border border-[var(--color-hairline)] bg-[var(--color-canvas)] px-5 py-3 text-right">
                  <div className="type-mono-eyebrow">ESTIMATED ABILITY</div>
                  <div className="tabular-nums text-[32px] font-semibold leading-tight text-[var(--color-ink)]">
                    {completedReport.abilityScore}%
                  </div>
                  <div className="font-mono text-[11px] text-[var(--color-mute)]">
                    θ = {completedReport.overallTheta >= 0 ? "+" : ""}
                    {completedReport.overallTheta.toFixed(2)} ± {completedReport.overallStandardError.toFixed(2)}
                  </div>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                <div className="rounded-[8px] border border-[var(--color-hairline)] bg-[var(--color-canvas)] p-3">
                  <div className="type-mono-eyebrow">ACCURACY</div>
                  <div className="tabular-nums mt-1 text-[20px] font-semibold text-[var(--color-ink)]">
                    {completedReport.accuracyRate}%
                  </div>
                </div>
                <div className="rounded-[8px] border border-[var(--color-hairline)] bg-[var(--color-canvas)] p-3">
                  <div className="type-mono-eyebrow">PRECISION (SE)</div>
                  <div className="tabular-nums mt-1 text-[20px] font-semibold text-[var(--color-ink)]">
                    {completedReport.overallStandardError.toFixed(2)}
                  </div>
                </div>
                <div className="rounded-[8px] border border-[var(--color-hairline)] bg-[var(--color-canvas)] p-3">
                  <div className="type-mono-eyebrow">FSRS SYNCED</div>
                  <div className="tabular-nums mt-1 text-[20px] font-semibold text-[var(--color-link)]">
                    +{completedReport.syncedPracticeCount}
                  </div>
                </div>
                <div className="rounded-[8px] border border-[var(--color-hairline)] bg-[var(--color-canvas)] p-3">
                  <div className="type-mono-eyebrow">STOP REASON</div>
                  <div className="mt-1 truncate font-mono text-[13px] font-medium text-[var(--color-ink)]">
                    {completedReport.stopReason}
                  </div>
                </div>
              </div>

              <div className="border-t border-[var(--color-hairline)] pt-4">
                <div className="type-mono-eyebrow mb-2">
                  {isZh ? "IRT 能力估计收敛轨迹" : "IRT ABILITY CONVERGENCE TRAJECTORY"}
                </div>
                <ThetaTrajectoryChart steps={session.thetaHistory} isZh={isZh} />
              </div>

              <div className="flex flex-wrap gap-2 border-t border-[var(--color-hairline)] pt-4">
                <Link
                  href={`/practice?subjectId=${session.subjectId}`}
                  className="btn btn-primary btn-sm no-underline"
                >
                  <span>{isZh ? "立即复习同步错题 (FSRS)" : "Practice Synced Gaps (FSRS)"}</span>
                  <ArrowRight size={13} />
                </Link>
                <Link
                  href={`/subjects/${session.subjectId}`}
                  className="btn btn-secondary btn-sm no-underline"
                >
                  <span>{isZh ? "查看校准后的知识概念树" : "Open Knowledge Tree"}</span>
                </Link>
              </div>
            </div>

            {/* Per-Concept Breakdown */}
            <div className="feature-card flex flex-col gap-3">
              <div className="type-mono-eyebrow">
                {isZh ? "各知识节点摸底诊断明细" : "CONCEPT-LEVEL BASELINE CALIBRATION"}
              </div>
              <div className="flex flex-col gap-2.5">
                {completedReport.conceptBreakdown.map((c) => (
                  <div
                    key={c.conceptNodeId}
                    className="rounded-[8px] border border-[var(--color-hairline)] bg-[var(--color-canvas)] p-3"
                  >
                    <div className="mb-1.5 flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-center gap-2">
                        <span className="mastery-dot" data-status={c.recommendedStatus} />
                        <span className="text-[14px] font-medium text-[var(--color-ink)]">
                          {c.title}
                        </span>
                        <span className="badge-mastery" data-status={c.recommendedStatus}>
                          {c.recommendedStatus}
                        </span>
                      </div>
                      <span className="tabular-nums font-mono text-[12px] text-[var(--color-body)]">
                        {c.questionsAnswered > 0
                          ? `${c.correctCount}/${c.questionsAnswered} · ${c.estimatedMastery}%`
                          : isZh
                            ? "未抽测"
                            : "Not sampled"}
                      </span>
                    </div>
                    <div className="mastery-bar-track">
                      <div
                        className="mastery-bar-fill"
                        style={{ width: `${Math.min(100, c.estimatedMastery)}%` }}
                      />
                    </div>
                  </div>
                ))}
              </div>
            </div>

            {completedReport.recommendedOrder.length > 0 && (
              <div className="feature-card flex flex-col gap-2">
                <div className="type-mono-eyebrow">
                  {isZh ? "建议优先学习顺序" : "RECOMMENDED STUDY PATH"}
                </div>
                <ol className="m-0 flex flex-col gap-1.5 pl-5 text-[13.5px] text-[var(--color-ink)]">
                  {completedReport.recommendedOrder.map((item) => (
                    <li key={item}>{item}</li>
                  ))}
                </ol>
              </div>
            )}
          </div>
        ) : activeQuestion ? (
          <div className="mx-auto flex w-full max-w-[740px] flex-col gap-4">
            {/* Live IRT Telemetry Strip */}
            <div className="feature-card !p-4">
              <div className="mb-2 flex flex-wrap items-center justify-between gap-2 text-[12px]">
                <span className="inline-flex items-center gap-1.5 font-mono text-[var(--color-body)]">
                  <Target size={13} className="text-[var(--color-link)]" />
                  <span>
                    {isZh ? "当前估计掌握度" : "Live Ability"}:{" "}
                    <strong className="tabular-nums text-[var(--color-ink)]">
                      {session.abilityScore}%
                    </strong>{" "}
                    (θ = {session.theta >= 0 ? "+" : ""}
                    {session.theta.toFixed(2)})
                  </span>
                </span>
                <span className="tabular-nums font-mono text-[var(--color-mute)]">
                  {isZh ? "置信收敛度" : "SE Convergence"}: {seConvergencePct}% (SE{" "}
                  {session.standardError.toFixed(2)} → {session.seThreshold})
                </span>
              </div>
              <div className="mastery-bar-track">
                <div className="mastery-bar-fill" style={{ width: `${seConvergencePct}%` }} />
              </div>
            </div>

            {/* Adaptive Question Card */}
            <div className="practice-card">
              <div className="mb-4 flex flex-wrap items-center justify-between gap-2 border-b border-[var(--color-hairline)] pb-3">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="badge-mastery" data-status="mastered">
                    Q{activeQuestion.orderIndex + 1} · {activeQuestion.questionType}
                  </span>
                  <span className="text-[13px] text-[var(--color-body)]">
                    {activeQuestion.conceptTitle}
                  </span>
                </div>
                {(() => {
                  const badge = difficultyBadge(activeQuestion.difficultyB, isZh);
                  return (
                    <span className="badge-mastery" data-status={badge.status}>
                      <Sparkles size={11} />
                      <span>
                        {badge.label} (b={activeQuestion.difficultyB >= 0 ? "+" : ""}
                        {activeQuestion.difficultyB.toFixed(2)})
                      </span>
                    </span>
                  );
                })()}
              </div>

              <div className="mb-5">
                <MarkdownRenderer content={activeQuestion.promptData.question} />
              </div>

              {error && (
                <div className="mb-4 rounded-[6px] bg-[var(--color-error-soft)] px-3 py-2 text-[13px] text-[var(--color-error-deep)]">
                  {error}
                </div>
              )}

              {(activeQuestion.questionType === "single_choice" ||
                activeQuestion.questionType === "multiple_choice") &&
                activeQuestion.promptData.options && (
                  <div className="mb-5 flex flex-col gap-2">
                    {activeQuestion.promptData.options.map((opt) => {
                      const isSelected = selectedOptions.includes(opt.id);
                      const expectedIds = gradedFeedback?.promptData.correctOptionIds ?? [];
                      let state = isSelected ? "selected" : "idle";
                      if (gradedFeedback) {
                        if (expectedIds.includes(opt.id)) state = "correct";
                        else if (isSelected) state = "wrong";
                      }
                      return (
                        <button
                          key={opt.id}
                          type="button"
                          disabled={Boolean(gradedFeedback) || submitting}
                          data-state={state}
                          onClick={() => {
                            if (activeQuestion.questionType === "single_choice") {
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

              {activeQuestion.questionType === "fill_blank" && (
                <div className="mb-5">
                  <input
                    type="text"
                    disabled={Boolean(gradedFeedback) || submitting}
                    value={textAnswer}
                    onChange={(e) => setTextAnswer(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === "Enter" && !gradedFeedback) void handleSubmitAnswer();
                    }}
                    placeholder={isZh ? "输入填空答案..." : "Type your answer..."}
                    className="input"
                  />
                </div>
              )}

              {activeQuestion.questionType === "short_answer" && (
                <div className="mb-5">
                  <textarea
                    disabled={Boolean(gradedFeedback) || submitting}
                    value={textAnswer}
                    onChange={(e) => setTextAnswer(e.target.value)}
                    placeholder={
                      isZh
                        ? "写出核心分析与推导，提交后将由 AI 批改并实时更新 IRT 能力估计..."
                        : "Write your concise explanation to calibrate your IRT ability estimate..."
                    }
                    className="textarea"
                  />
                </div>
              )}

              {!gradedFeedback ? (
                <div className="flex justify-end">
                  <button
                    type="button"
                    disabled={submitting}
                    onClick={() => void handleSubmitAnswer()}
                    className="btn btn-primary"
                  >
                    {submitting
                      ? isZh
                        ? "正在评估并动态选题..."
                        : "Grading & Adapting Next Item..."
                      : isZh
                        ? "提交并自适应下一题"
                        : "Submit Answer"}
                  </button>
                </div>
              ) : (
                <div className="mt-4 border-t border-[var(--color-hairline)] pt-4">
                  <div
                    className={`mb-2.5 flex items-center justify-between gap-2 text-[14px] font-medium ${
                      gradedFeedback.isCorrect
                        ? "text-[var(--color-link)]"
                        : "text-[var(--color-error-deep)]"
                    }`}
                  >
                    <span className="inline-flex items-center gap-2">
                      {gradedFeedback.isCorrect ? (
                        <CheckCircle2 size={16} />
                      ) : (
                        <XCircle size={16} />
                      )}
                      <span>
                        {gradedFeedback.isCorrect
                          ? isZh
                            ? "回答准确 · 难度将自适应上调"
                            : "Accurate · Difficulty adapting upward"
                          : isZh
                            ? "发现知识缺口 · 难度将自适应定位薄弱点"
                            : "Gap detected · Adapting to pinpoint baseline"}
                      </span>
                    </span>
                    <span className="tabular-nums font-mono text-[12px]">
                      θ → {gradedFeedback.thetaAfter >= 0 ? "+" : ""}
                      {gradedFeedback.thetaAfter.toFixed(2)} (SE {gradedFeedback.seAfter.toFixed(2)})
                    </span>
                  </div>

                  {gradedFeedback.promptData.explanation && (
                    <div className="mb-4 rounded-[8px] border border-[var(--color-hairline)] bg-[var(--color-canvas)] p-3 text-[13px] text-[var(--color-body)]">
                      <MarkdownRenderer content={gradedFeedback.promptData.explanation} compact />
                    </div>
                  )}

                  <div className="flex justify-end">
                    <button
                      type="button"
                      onClick={handleAdvanceNext}
                      className="btn btn-primary btn-sm"
                    >
                      <span>
                        {completedReport
                          ? isZh
                            ? "查看完整 CAT 诊断报告"
                            : "View CAT Diagnostic Report"
                          : isZh
                            ? "进入下一道自适应题"
                            : "Next Adaptive Question"}
                      </span>
                      <ArrowRight size={14} />
                    </button>
                  </div>
                </div>
              )}
            </div>
          </div>
        ) : (
          <div className="practice-card py-10 text-center text-[var(--color-mute)]">
            {isZh ? "该 CAT 会话已结束。" : "This CAT diagnostic session has ended."}
          </div>
        )}
      </div>
    </div>
  );
}
