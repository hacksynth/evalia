"use client";

import type {
  ExamTrendsResult,
  ForgettingForecastResult,
  ReviewHeatmapResult,
} from "@evalia/core";
import {
  Activity,
  ArrowUpRight,
  CalendarClock,
  FileCheck2,
  Flame,
  TrendingDown,
  TrendingUp,
} from "lucide-react";
import Link from "next/link";
import { useLocale } from "next-intl";
import { useState } from "react";

export interface AnalyticsPayload {
  selectedSubjectId: string | null;
  subjects: Array<{ id: string; title: string; language: "en" | "zh-CN" }>;
  summary: {
    totalCards: number;
    reviewedCards: number;
    dueToday: number;
    currentAvgRetrievability: number;
    retentionRate30d: number | null;
    currentStreakDays: number;
    longestStreakDays: number;
    totalReviews30d: number;
    gradedExamCount: number;
    averageExamScore: number | null;
    totalConcepts: number;
  };
  forgettingForecast: ForgettingForecastResult;
  reviewHeatmap: ReviewHeatmapResult;
  examTrends: ExamTrendsResult;
  masteryDistribution: {
    unstarted: number;
    learning: number;
    practicing: number;
    mastered: number;
    at_risk: number;
  };
}

const HEATMAP_CELL_COLORS = [
  "var(--color-hairline-soft)",
  "color-mix(in srgb, var(--color-link) 22%, var(--color-canvas-elevated))",
  "color-mix(in srgb, var(--color-link) 46%, var(--color-canvas-elevated))",
  "color-mix(in srgb, var(--color-link) 72%, var(--color-canvas-elevated))",
  "var(--color-link)",
] as const;

export function AnalyticsDashboard({
  initialData,
}: {
  initialData: AnalyticsPayload;
}) {
  const locale = useLocale();
  const isZh = locale === "zh-CN";

  const [data, setData] = useState<AnalyticsPayload>(initialData);
  const [loading, setLoading] = useState(false);
  const [hoveredForecastIdx, setHoveredForecastIdx] = useState<number | null>(null);
  const [hoveredHeatCell, setHoveredHeatCell] = useState<{
    date: string;
    reviewCount: number;
    retentionRate: number | null;
  } | null>(null);

  async function handleSubjectFilter(subjectId: string) {
    setLoading(true);
    try {
      const qs = subjectId ? `?subjectId=${encodeURIComponent(subjectId)}` : "";
      const res = await fetch(`/api/analytics${qs}`);
      if (res.ok) {
        const next = (await res.json()) as AnalyticsPayload;
        setData(next);
        setHoveredForecastIdx(null);
      }
    } finally {
      setLoading(false);
    }
  }

  const { summary, forgettingForecast, reviewHeatmap, examTrends, masteryDistribution } = data;

  // Build Forgetting Curve SVG geometry
  const fcWidth = 680;
  const fcHeight = 220;
  const fcPad = { top: 18, right: 20, bottom: 28, left: 42 };
  const fcPlotW = fcWidth - fcPad.left - fcPad.right;
  const fcPlotH = fcHeight - fcPad.top - fcPad.bottom;
  const fcPoints = forgettingForecast.points;
  const maxForecastDue = Math.max(1, ...fcPoints.map((p) => p.dueCards));

  const fcX = (idx: number) =>
    fcPad.left + (fcPoints.length > 1 ? (idx / (fcPoints.length - 1)) * fcPlotW : 0);
  const fcY = (pct: number) => fcPad.top + fcPlotH - (Math.max(0, Math.min(100, pct)) / 100) * fcPlotH;

  const fcLinePath = fcPoints
    .map((pt, idx) => `${idx === 0 ? "M" : "L"} ${fcX(idx).toFixed(1)} ${fcY(pt.avgRetrievability).toFixed(1)}`)
    .join(" ");
  const fcAreaPath =
    fcPoints.length > 0
      ? `${fcLinePath} L ${fcX(fcPoints.length - 1).toFixed(1)} ${(fcPad.top + fcPlotH).toFixed(1)} L ${fcX(0).toFixed(1)} ${(fcPad.top + fcPlotH).toFixed(1)} Z`
      : "";

  const activeForecastPoint =
    hoveredForecastIdx !== null ? fcPoints[hoveredForecastIdx] : fcPoints[0];

  // Build 12-week heatmap columns (each column = 7 days)
  const heatmapWeeks: Array<typeof reviewHeatmap.pastDays> = [];
  for (let i = 0; i < reviewHeatmap.pastDays.length; i += 7) {
    heatmapWeeks.push(reviewHeatmap.pastDays.slice(i, i + 7));
  }

  // Upcoming 14-day max due
  const maxUpcomingDue = Math.max(1, ...reviewHeatmap.upcomingDays.map((d) => d.dueCount));

  // Exam Trend SVG geometry
  const exWidth = 680;
  const exHeight = 200;
  const exPad = { top: 18, right: 20, bottom: 28, left: 42 };
  const exPlotW = exWidth - exPad.left - exPad.right;
  const exPlotH = exHeight - exPad.top - exPad.bottom;
  const exPoints = examTrends.points;
  const exX = (idx: number) =>
    exPad.left + (exPoints.length > 1 ? (idx / (exPoints.length - 1)) * exPlotW : exPlotW / 2);
  const exY = (pct: number) => exPad.top + exPlotH - (Math.max(0, Math.min(100, pct)) / 100) * exPlotH;

  const exLinePath = exPoints
    .map((pt, idx) => `${idx === 0 ? "M" : "L"} ${exX(idx).toFixed(1)} ${exY(pt.percentageScore).toFixed(1)}`)
    .join(" ");
  const exAvgPath = exPoints
    .map((pt, idx) => `${idx === 0 ? "M" : "L"} ${exX(idx).toFixed(1)} ${exY(pt.movingAverage).toFixed(1)}`)
    .join(" ");

  const stabilityLabels: Record<string, string> = {
    new: isZh ? "新卡" : "New",
    lt_1d: "< 1d",
    "1_7d": "1–7d",
    "7_30d": "7–30d",
    gt_30d: "30d+",
  };

  const masteryStatuses = [
    { key: "mastered" as const, label: isZh ? "已掌握" : "Mastered", color: "var(--status-mastered)" },
    { key: "practicing" as const, label: isZh ? "巩固中" : "Practicing", color: "var(--status-practicing)" },
    { key: "learning" as const, label: isZh ? "学习中" : "Learning", color: "var(--status-learning)" },
    { key: "at_risk" as const, label: isZh ? "遗忘预警" : "At Risk", color: "var(--status-at-risk)" },
    { key: "unstarted" as const, label: isZh ? "未开始" : "Unstarted", color: "var(--status-unstarted)" },
  ];

  const totalMasteryCount = Math.max(1, summary.totalConcepts);

  return (
    <div className="flex flex-col gap-6">
      {/* Header + Subject Filter */}
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <div className="type-mono-eyebrow mb-1">MEMORY TELEMETRY / FSRS + EXAMS</div>
          <h1 className="type-heading-lg m-0">
            {isZh ? "学习统计与遗忘预测" : "Learning Analytics"}
          </h1>
          <p className="mt-1.5 text-[14px] text-[var(--color-body)]">
            {isZh
              ? "基于 FSRS 记忆稳定性的 30 天遗忘曲线预测、复习负载热力图与历史模考得分趋势。"
              : "30-day FSRS forgetting curve projection, review workload heatmap, and historical exam score trends."}
          </p>
        </div>

        <div className="flex items-center gap-2">
          <select
            value={data.selectedSubjectId ?? ""}
            disabled={loading}
            onChange={(e) => handleSubjectFilter(e.target.value)}
            className="select !w-[220px]"
            aria-label={isZh ? "按科目筛选" : "Filter by subject"}
          >
            <option value="">{isZh ? "全部科目（全局统计）" : "All Subjects"}</option>
            {data.subjects.map((s) => (
              <option key={s.id} value={s.id}>
                {s.title}
              </option>
            ))}
          </select>
        </div>
      </div>

      {/* KPI Strip */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <div className="feature-card flex flex-col gap-2 !p-5">
          <div className="flex items-center justify-between">
            <span className="type-mono-eyebrow">{isZh ? "当前平均可提取率" : "AVG RETRIEVABILITY"}</span>
            <Activity size={15} className="text-[var(--color-link)]" />
          </div>
          <div className="tabular-nums font-mono text-[28px] font-semibold leading-none text-[var(--color-ink)]">
            {summary.reviewedCards > 0 ? `${summary.currentAvgRetrievability}%` : "—"}
          </div>
          <div className="font-mono text-[11px] text-[var(--color-mute)]">
            {isZh
              ? `7日预测 ${forgettingForecast.projectedDay7Retrievability}% · 30日 ${forgettingForecast.projectedDay30Retrievability}%`
              : `7d proj ${forgettingForecast.projectedDay7Retrievability}% · 30d ${forgettingForecast.projectedDay30Retrievability}%`}
          </div>
        </div>

        <div className="feature-card flex flex-col gap-2 !p-5">
          <div className="flex items-center justify-between">
            <span className="type-mono-eyebrow">{isZh ? "30日记忆留存率" : "30D RETENTION"}</span>
            <Flame size={15} className="text-[var(--color-warning-deep)]" />
          </div>
          <div className="tabular-nums font-mono text-[28px] font-semibold leading-none text-[var(--color-ink)]">
            {summary.retentionRate30d !== null ? `${summary.retentionRate30d}%` : "—"}
          </div>
          <div className="font-mono text-[11px] text-[var(--color-mute)]">
            {isZh
              ? `连续学习 ${summary.currentStreakDays} 天 · 最长 ${summary.longestStreakDays} 天`
              : `${summary.currentStreakDays}d streak · best ${summary.longestStreakDays}d`}
          </div>
        </div>

        <div className="feature-card flex flex-col gap-2 !p-5">
          <div className="flex items-center justify-between">
            <span className="type-mono-eyebrow">{isZh ? "今日待复习 / 题库" : "DUE TODAY / CARDS"}</span>
            <CalendarClock size={15} className="text-[var(--color-violet)]" />
          </div>
          <div className="tabular-nums font-mono text-[28px] font-semibold leading-none text-[var(--color-ink)]">
            {summary.dueToday}
            <span className="ml-1.5 text-[14px] font-normal text-[var(--color-mute)]">
              / {summary.totalCards}
            </span>
          </div>
          <div className="font-mono text-[11px] text-[var(--color-mute)]">
            {isZh
              ? `近30日共完成 ${summary.totalReviews30d} 次复习`
              : `${summary.totalReviews30d} reviews in last 30d`}
          </div>
        </div>

        <div className="feature-card flex flex-col gap-2 !p-5">
          <div className="flex items-center justify-between">
            <span className="type-mono-eyebrow">{isZh ? "历史模考均分" : "AVG EXAM SCORE"}</span>
            <FileCheck2 size={15} className="text-[var(--color-ink)]" />
          </div>
          <div className="flex items-baseline gap-2">
            <span className="tabular-nums font-mono text-[28px] font-semibold leading-none text-[var(--color-ink)]">
              {summary.averageExamScore !== null ? `${summary.averageExamScore}%` : "—"}
            </span>
            {examTrends.scoreDelta !== null && (
              <span
                className={`inline-flex items-center gap-0.5 font-mono text-[11px] ${
                  examTrends.scoreDelta >= 0
                    ? "text-[var(--color-link)]"
                    : "text-[var(--color-error-deep)]"
                }`}
              >
                {examTrends.scoreDelta >= 0 ? <TrendingUp size={12} /> : <TrendingDown size={12} />}
                {examTrends.scoreDelta >= 0 ? "+" : ""}
                {examTrends.scoreDelta}%
              </span>
            )}
          </div>
          <div className="font-mono text-[11px] text-[var(--color-mute)]">
            {isZh
              ? `已阅卷 ${summary.gradedExamCount} 场 · 最高 ${examTrends.bestScore ?? "—"}%`
              : `${summary.gradedExamCount} graded exams · best ${examTrends.bestScore ?? "—"}%`}
          </div>
        </div>
      </div>

      {/* 1. Forgetting Curve Forecast (30-Day Projection) */}
      <section className="feature-card flex flex-col gap-4">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <div className="type-mono-eyebrow mb-1">FORGETTING CURVE PROJECTION (NEXT 30 DAYS)</div>
            <h2 className="type-heading-md m-0">
              {isZh ? "遗忘曲线预测与稳定性分布" : "Forgetting Curve Forecast"}
            </h2>
            <p className="mt-1 text-[13px] text-[var(--color-body)]">
              {isZh
                ? "假设暂不复习，系统基于每张卡片当前 FSRS Stability 推演未来 30 天的平均记忆留存率与每日到期卡片。"
                : "Projected average retrievability R(t) across reviewed cards if left unreviewed, overlaid with daily scheduled due cards."}
            </p>
          </div>
          {activeForecastPoint && (
            <div className="rounded-[6px] border border-[var(--color-hairline)] bg-[var(--color-canvas)] px-3 py-2 font-mono text-[12px]">
              <div className="text-[var(--color-mute)]">
                {activeForecastPoint.date} (D+{activeForecastPoint.dayOffset})
              </div>
              <div className="mt-0.5 flex items-center gap-3 text-[var(--color-ink)]">
                <span>R: <strong>{activeForecastPoint.avgRetrievability}%</strong></span>
                <span>{isZh ? "到期" : "Due"}: <strong>{activeForecastPoint.dueCards}</strong></span>
                <span>{isZh ? "预警" : "At-Risk"}: <strong>{activeForecastPoint.atRiskCards}</strong></span>
              </div>
            </div>
          )}
        </div>

        {summary.reviewedCards === 0 ? (
          <div className="rounded-[8px] border border-dashed border-[var(--color-hairline)] py-10 text-center text-[13px] text-[var(--color-mute)]">
            {isZh
              ? "完成至少 1 次 FSRS 间隔练习后，此处将呈现你的个性化遗忘曲线预测。"
              : "Complete at least one FSRS practice review to generate your forgetting curve forecast."}
          </div>
        ) : (
          <div className="w-full overflow-x-auto">
            <svg
              viewBox={`0 0 ${fcWidth} ${fcHeight}`}
              className="h-[220px] w-full min-w-[540px]"
              role="img"
              aria-label="30-day forgetting curve forecast"
            >
              <defs>
                <linearGradient id="evalia-fc-fill" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0%" stopColor="var(--color-link)" stopOpacity="0.22" />
                  <stop offset="100%" stopColor="var(--color-link)" stopOpacity="0.01" />
                </linearGradient>
              </defs>

              {/* Horizontal gridlines */}
              {[0, 25, 50, 75, 90, 100].map((tick) => {
                const y = fcY(tick);
                const isTarget = tick === 90;
                return (
                  <g key={tick}>
                    <line
                      x1={fcPad.left}
                      y1={y}
                      x2={fcWidth - fcPad.right}
                      y2={y}
                      stroke={isTarget ? "var(--color-link)" : "var(--color-hairline)"}
                      strokeDasharray={isTarget ? "4 3" : undefined}
                      strokeOpacity={isTarget ? 0.6 : 1}
                    />
                    <text
                      x={fcPad.left - 8}
                      y={y + 3}
                      textAnchor="end"
                      fill={isTarget ? "var(--color-link)" : "var(--color-mute)"}
                      fontSize="10"
                      fontFamily="var(--font-mono)"
                    >
                      {tick}%
                    </text>
                  </g>
                );
              })}

              {/* Daily due card bars along bottom */}
              {fcPoints.map((pt, idx) => {
                if (pt.dueCards === 0) return null;
                const barH = (pt.dueCards / maxForecastDue) * (fcPlotH * 0.35);
                const x = fcX(idx);
                return (
                  <rect
                    key={pt.date}
                    x={x - 4}
                    y={fcPad.top + fcPlotH - barH}
                    width={8}
                    height={barH}
                    rx={2}
                    fill="var(--color-violet)"
                    opacity={hoveredForecastIdx === idx ? 0.85 : 0.32}
                  />
                );
              })}

              {/* Area & curve */}
              <path d={fcAreaPath} fill="url(#evalia-fc-fill)" />
              <path
                d={fcLinePath}
                fill="none"
                stroke="var(--color-link)"
                strokeWidth="2"
              />

              {/* X-axis day ticks */}
              {[0, 5, 10, 15, 20, 25, 30].map((day) => {
                const pt = fcPoints[day];
                if (!pt) return null;
                return (
                  <text
                    key={day}
                    x={fcX(day)}
                    y={fcHeight - 8}
                    textAnchor="middle"
                    fill="var(--color-mute)"
                    fontSize="10"
                    fontFamily="var(--font-mono)"
                  >
                    D+{day}
                  </text>
                );
              })}

              {/* Interactive hover bands */}
              {fcPoints.map((pt, idx) => (
                <g key={pt.date}>
                  {hoveredForecastIdx === idx && (
                    <>
                      <line
                        x1={fcX(idx)}
                        y1={fcPad.top}
                        x2={fcX(idx)}
                        y2={fcPad.top + fcPlotH}
                        stroke="var(--color-hairline-strong)"
                        strokeDasharray="2 2"
                      />
                      <circle
                        cx={fcX(idx)}
                        cy={fcY(pt.avgRetrievability)}
                        r={4}
                        fill="var(--color-link)"
                        stroke="var(--color-canvas-elevated)"
                        strokeWidth="2"
                      />
                    </>
                  )}
                  <rect
                    x={fcX(idx) - fcPlotW / (fcPoints.length * 2)}
                    y={fcPad.top}
                    width={fcPlotW / Math.max(1, fcPoints.length - 1)}
                    height={fcPlotH}
                    fill="transparent"
                    onMouseEnter={() => setHoveredForecastIdx(idx)}
                  />
                </g>
              ))}
            </svg>
          </div>
        )}

        {/* Stability distribution chips */}
        <div className="flex flex-wrap items-center gap-2 border-t border-[var(--color-hairline)] pt-3">
          <span className="type-mono-eyebrow mr-1">
            {isZh ? "记忆稳定性分布" : "STABILITY BUCKETS"}
          </span>
          {forgettingForecast.stabilityBuckets.map((b) => (
            <span
              key={b.bucket}
              className="inline-flex items-center gap-1.5 rounded-[6px] border border-[var(--color-hairline)] bg-[var(--color-canvas)] px-2.5 py-1 font-mono text-[11px] text-[var(--color-body)]"
            >
              <span>{stabilityLabels[b.bucket]}</span>
              <strong className="tabular-nums text-[var(--color-ink)]">{b.count}</strong>
            </span>
          ))}
        </div>
      </section>

      {/* 2. Review Activity Heatmap + 14-Day Upcoming Load */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
        <section className="feature-card flex flex-col gap-4 lg:col-span-7">
          <div className="flex items-start justify-between gap-2">
            <div>
              <div className="type-mono-eyebrow mb-1">ACTIVITY HEATMAP (12 WEEKS)</div>
              <h2 className="type-heading-md m-0">
                {isZh ? "复习活跃度热力图" : "Review Activity Heatmap"}
              </h2>
            </div>
            {hoveredHeatCell && (
              <div className="font-mono text-[11px] text-[var(--color-body)]">
                {hoveredHeatCell.date}: <strong>{hoveredHeatCell.reviewCount}</strong>{" "}
                {isZh ? "次" : "reviews"}
                {hoveredHeatCell.retentionRate !== null
                  ? ` (${hoveredHeatCell.retentionRate}%)`
                  : ""}
              </div>
            )}
          </div>

          <div className="overflow-x-auto pb-1">
            <div className="inline-flex gap-1.5">
              {heatmapWeeks.map((week, wIdx) => (
                <div key={wIdx} className="flex flex-col gap-1.5">
                  {week.map((cell) => (
                    <button
                      key={cell.date}
                      type="button"
                      onMouseEnter={() =>
                        setHoveredHeatCell({
                          date: cell.date,
                          reviewCount: cell.reviewCount,
                          retentionRate: cell.retentionRate,
                        })
                      }
                      onFocus={() =>
                        setHoveredHeatCell({
                          date: cell.date,
                          reviewCount: cell.reviewCount,
                          retentionRate: cell.retentionRate,
                        })
                      }
                      title={`${cell.date}: ${cell.reviewCount} reviews`}
                      className="h-4 w-4 rounded-[3px] border border-[var(--color-hairline)] p-0 transition-transform hover:scale-110"
                      style={{ background: HEATMAP_CELL_COLORS[cell.intensity] }}
                      aria-label={`${cell.date}: ${cell.reviewCount} reviews`}
                    />
                  ))}
                </div>
              ))}
            </div>
          </div>

          <div className="flex items-center justify-between text-[11px] text-[var(--color-mute)]">
            <span className="font-mono">
              {isZh
                ? `近30日日均 ${reviewHeatmap.avgDailyReviews30d} 次复习`
                : `Avg ${reviewHeatmap.avgDailyReviews30d} reviews/day (30d)`}
            </span>
            <div className="flex items-center gap-1 font-mono">
              <span>{isZh ? "少" : "Less"}</span>
              {HEATMAP_CELL_COLORS.map((color, idx) => (
                <span
                  key={idx}
                  className="inline-block h-3 w-3 rounded-[2px] border border-[var(--color-hairline)]"
                  style={{ background: color }}
                />
              ))}
              <span>{isZh ? "多" : "More"}</span>
            </div>
          </div>
        </section>

        <section className="feature-card flex flex-col justify-between gap-4 lg:col-span-5">
          <div>
            <div className="type-mono-eyebrow mb-1">UPCOMING WORKLOAD (14 DAYS)</div>
            <h2 className="type-heading-md m-0">
              {isZh ? "未来 14 天复习负载" : "14-Day Review Load"}
            </h2>
          </div>

          <div className="flex h-[156px] items-end gap-1.5 pt-4">
            {reviewHeatmap.upcomingDays.map((day) => {
              const heightPct = day.dueCount > 0 ? Math.max(10, (day.dueCount / maxUpcomingDue) * 100) : 4;
              return (
                <div
                  key={day.date}
                  className="flex flex-1 flex-col items-center gap-1.5"
                  title={`${day.date}: ${day.dueCount} due`}
                >
                  <span className="tabular-nums font-mono text-[10px] text-[var(--color-mute)]">
                    {day.dueCount > 0 ? day.dueCount : ""}
                  </span>
                  <div className="flex h-[112px] w-full items-end">
                    <div
                      className="w-full rounded-t-[4px] transition-all"
                      style={{
                        height: `${heightPct}%`,
                        background:
                          day.dayOffset === 0
                            ? "var(--color-primary)"
                            : day.dueCount > 0
                              ? "var(--color-link)"
                              : "var(--color-hairline-soft)",
                        opacity: day.dayOffset === 0 ? 1 : day.dueCount > 0 ? 0.78 : 1,
                      }}
                    />
                  </div>
                  <span className="font-mono text-[9px] text-[var(--color-mute)]">
                    {day.dayOffset === 0 ? (isZh ? "今" : "T") : `+${day.dayOffset}`}
                  </span>
                </div>
              );
            })}
          </div>
        </section>
      </div>

      {/* 3. Historical Exam Trends */}
      <section className="feature-card flex flex-col gap-4">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <div className="type-mono-eyebrow mb-1">EXAM PERFORMANCE TRAJECTORY</div>
            <h2 className="type-heading-md m-0">
              {isZh ? "历史模考得分趋势" : "Historical Exam Trends"}
            </h2>
            <p className="mt-1 text-[13px] text-[var(--color-body)]">
              {isZh
                ? "追踪历次模拟考试得分率（实线）与 3 场移动均值（虚线），检验真实迁移掌握度。"
                : "Track mock exam scores (solid line) alongside a 3-exam moving average (dashed) and 70% mastery threshold."}
            </p>
          </div>
          <Link href="/exams" className="btn btn-secondary btn-sm no-underline">
            <span>{isZh ? "进入考试中心" : "Open Exam Center"}</span>
            <ArrowUpRight size={13} />
          </Link>
        </div>

        {exPoints.length === 0 ? (
          <div className="rounded-[8px] border border-dashed border-[var(--color-hairline)] py-10 text-center text-[13px] text-[var(--color-mute)]">
            {isZh
              ? "尚无已阅卷的模拟考试记录。完成首场模考后即可查看得分趋势与知识树归因。"
              : "No graded exams yet. Complete your first mock exam to see score trajectories."}
          </div>
        ) : (
          <>
            <div className="w-full overflow-x-auto">
              <svg
                viewBox={`0 0 ${exWidth} ${exHeight}`}
                className="h-[200px] w-full min-w-[540px]"
                role="img"
                aria-label="Historical exam score trends"
              >
                {[0, 25, 50, 70, 100].map((tick) => {
                  const y = exY(tick);
                  const isPass = tick === 70;
                  return (
                    <g key={tick}>
                      <line
                        x1={exPad.left}
                        y1={y}
                        x2={exWidth - exPad.right}
                        y2={y}
                        stroke={isPass ? "var(--color-warning)" : "var(--color-hairline)"}
                        strokeDasharray={isPass ? "4 3" : undefined}
                      />
                      <text
                        x={exPad.left - 8}
                        y={y + 3}
                        textAnchor="end"
                        fill={isPass ? "var(--color-warning-deep)" : "var(--color-mute)"}
                        fontSize="10"
                        fontFamily="var(--font-mono)"
                      >
                        {tick}%
                      </text>
                    </g>
                  );
                })}

                {exPoints.length > 1 && (
                  <>
                    <path
                      d={exAvgPath}
                      fill="none"
                      stroke="var(--color-mute)"
                      strokeWidth="1.5"
                      strokeDasharray="4 4"
                    />
                    <path
                      d={exLinePath}
                      fill="none"
                      stroke="var(--color-ink)"
                      strokeWidth="2"
                    />
                  </>
                )}

                {exPoints.map((pt, idx) => (
                  <g key={pt.examId}>
                    <circle
                      cx={exX(idx)}
                      cy={exY(pt.percentageScore)}
                      r={4.5}
                      fill={
                        pt.percentageScore >= 70
                          ? "var(--color-link)"
                          : "var(--color-error)"
                      }
                      stroke="var(--color-canvas-elevated)"
                      strokeWidth="2"
                    />
                    <text
                      x={exX(idx)}
                      y={exHeight - 8}
                      textAnchor="middle"
                      fill="var(--color-mute)"
                      fontSize="10"
                      fontFamily="var(--font-mono)"
                    >
                      {pt.dateLabel}
                    </text>
                  </g>
                ))}
              </svg>
            </div>

            <div className="grid grid-cols-1 gap-2 border-t border-[var(--color-hairline)] pt-3 md:grid-cols-2">
              {[...exPoints].reverse().slice(0, 6).map((pt) => (
                <Link
                  key={pt.examId}
                  href={`/exams/${pt.examId}`}
                  className="flex items-center justify-between rounded-[6px] border border-[var(--color-hairline)] px-3 py-2 text-[13px] text-[var(--color-ink)] no-underline hover:bg-[var(--color-hairline-soft)]"
                >
                  <div className="min-w-0">
                    <div className="truncate font-medium">{pt.title}</div>
                    <div className="font-mono text-[11px] text-[var(--color-mute)]">
                      {pt.subjectTitle} · {pt.dateLabel}
                    </div>
                  </div>
                  <span
                    className="badge-mastery shrink-0 tabular-nums"
                    data-status={pt.percentageScore >= 70 ? "mastered" : "at_risk"}
                  >
                    {pt.percentageScore}%
                  </span>
                </Link>
              ))}
            </div>
          </>
        )}
      </section>

      {/* 4. Knowledge Concept Mastery Distribution */}
      <section className="feature-card flex flex-col gap-3">
        <div className="flex items-center justify-between">
          <div>
            <div className="type-mono-eyebrow mb-1">CONCEPT TREE COVERAGE</div>
            <h2 className="type-heading-md m-0">
              {isZh ? "知识概念掌握度分布" : "Concept Mastery Distribution"}
            </h2>
          </div>
          <span className="tabular-nums font-mono text-[12px] text-[var(--color-mute)]">
            {summary.totalConcepts} {isZh ? "个概念节点" : "concepts"}
          </span>
        </div>

        <div className="flex h-3 w-full overflow-hidden rounded-full bg-[var(--color-hairline-soft)]">
          {masteryStatuses.map((s) => {
            const count = masteryDistribution[s.key];
            if (count === 0) return null;
            const pct = (count / totalMasteryCount) * 100;
            return (
              <div
                key={s.key}
                style={{ width: `${pct}%`, background: s.color }}
                title={`${s.label}: ${count}`}
              />
            );
          })}
        </div>

        <div className="flex flex-wrap items-center gap-3 pt-1">
          {masteryStatuses.map((s) => (
            <span key={s.key} className="badge-mastery" data-status={s.key}>
              <span className="mastery-dot" data-status={s.key} />
              <span>{s.label}</span>
              <strong className="tabular-nums">{masteryDistribution[s.key]}</strong>
            </span>
          ))}
        </div>
      </section>
    </div>
  );
}
