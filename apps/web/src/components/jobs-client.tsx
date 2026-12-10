"use client";

import { ChevronDown, ChevronRight, RefreshCw, RotateCcw, XCircle } from "lucide-react";
import Link from "next/link";
import { useLocale } from "next-intl";
import { useCallback, useEffect, useMemo, useState } from "react";
import type { JobView } from "@/server/jobs/describe";

type Filter = "all" | "active" | "failed" | "completed";

interface JobLog {
  id: string;
  level: string;
  message: string;
  createdAt: string;
}

const FILTER_STATUSES: Record<Filter, string> = {
  all: "",
  active: "queued,running",
  failed: "failed,cancelled",
  completed: "completed",
};

const TYPE_LABELS: Record<string, { zh: string; en: string }> = {
  parse_source: { zh: "解析资料", en: "Parse source" },
  embed_chunks: { zh: "生成向量", en: "Embed chunks" },
  generate_concept_tree: { zh: "生成知识树", en: "Generate concept tree" },
  generate_lesson: { zh: "生成课程", en: "Generate lesson" },
  generate_exam: { zh: "生成试卷", en: "Generate exam" },
  grade_exam: { zh: "批改试卷", en: "Grade exam" },
};

const STATUS_LABELS: Record<string, { zh: string; en: string; color: string; bg: string }> = {
  queued: { zh: "排队中", en: "Queued", color: "var(--color-mute)", bg: "var(--color-hairline-soft)" },
  running: { zh: "运行中", en: "Running", color: "var(--color-link-deep)", bg: "var(--color-link-soft)" },
  completed: { zh: "已完成", en: "Completed", color: "var(--color-cyan)", bg: "var(--color-cyan-soft)" },
  failed: { zh: "失败", en: "Failed", color: "var(--color-error-deep)", bg: "var(--color-error-soft)" },
  cancelled: { zh: "已取消", en: "Cancelled", color: "var(--color-warning-deep)", bg: "var(--color-warning-soft)" },
};

function formatTime(iso: string, locale: string): string {
  return new Date(iso).toLocaleString(locale, {
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  });
}

function formatDuration(job: JobView, isZh: boolean): string {
  const ms = new Date(job.updatedAt).getTime() - new Date(job.createdAt).getTime();
  if (ms < 0) return "";
  const s = Math.round(ms / 1000);
  if (s < 60) return isZh ? `${s} 秒` : `${s}s`;
  const m = Math.floor(s / 60);
  return isZh ? `${m} 分 ${s % 60} 秒` : `${m}m ${s % 60}s`;
}

function targetHref(job: JobView): string | null {
  if (!job.target) return null;
  if (job.target.kind === "exam") return `/exams/${job.target.id}`;
  return job.target.subjectId ? `/subjects/${job.target.subjectId}` : null;
}

export function JobsClient({ initialJobs }: { initialJobs: JobView[] }) {
  const locale = useLocale();
  const isZh = locale === "zh-CN";
  const [filter, setFilter] = useState<Filter>("all");
  const [jobs, setJobs] = useState<JobView[]>(initialJobs);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [expanded, setExpanded] = useState<string | null>(null);
  const [logs, setLogs] = useState<Record<string, JobLog[]>>({});
  const [busyJob, setBusyJob] = useState<string | null>(null);

  const hasActive = useMemo(
    () => jobs.some((job) => job.status === "queued" || job.status === "running"),
    [jobs],
  );

  const loadJobs = useCallback(async () => {
    setLoading(true);
    try {
      const status = FILTER_STATUSES[filter];
      const res = await fetch(`/api/jobs?limit=100${status ? `&status=${status}` : ""}`, {
        cache: "no-store",
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const data = (await res.json()) as { jobs: JobView[] };
      setJobs(data.jobs);
      setError(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setLoading(false);
    }
  }, [filter]);

  const loadLogs = useCallback(async (jobId: string) => {
    const res = await fetch(`/api/jobs/${jobId}/logs`, { cache: "no-store" });
    if (!res.ok) return;
    const data = (await res.json()) as { logs: JobLog[] };
    setLogs((prev) => ({ ...prev, [jobId]: data.logs }));
  }, []);

  useEffect(() => {
    void loadJobs();
  }, [loadJobs]);

  // Poll while anything is queued or running, and keep the open timeline fresh.
  useEffect(() => {
    if (!hasActive) return;
    const timer = setInterval(() => {
      void loadJobs();
      if (expanded) void loadLogs(expanded);
    }, 3000);
    return () => clearInterval(timer);
  }, [hasActive, expanded, loadJobs, loadLogs]);

  async function toggle(jobId: string) {
    if (expanded === jobId) {
      setExpanded(null);
      return;
    }
    setExpanded(jobId);
    await loadLogs(jobId);
  }

  async function act(jobId: string, action: "retry" | "cancel") {
    setBusyJob(jobId);
    try {
      const res = await fetch(`/api/jobs/${jobId}/${action}`, { method: "POST" });
      if (!res.ok) {
        const data = (await res.json().catch(() => ({}))) as { error?: string };
        setError(data.error ?? `HTTP ${res.status}`);
      }
      await loadJobs();
      if (expanded === jobId) await loadLogs(jobId);
    } finally {
      setBusyJob(null);
    }
  }

  const filters: Array<{ key: Filter; label: string }> = [
    { key: "all", label: isZh ? "全部" : "All" },
    { key: "active", label: isZh ? "进行中" : "Active" },
    { key: "failed", label: isZh ? "失败" : "Failed" },
    { key: "completed", label: isZh ? "已完成" : "Completed" },
  ];

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <div className="type-mono-eyebrow mb-1">BACKGROUND JOBS</div>
          <h1 className="type-heading-lg m-0">{isZh ? "任务队列" : "Job Queue"}</h1>
          <p className="mt-1.5 text-[14px] text-[var(--color-body)]">
            {isZh
              ? "资料解析、知识树生成、试卷批改等后台任务的状态和日志。"
              : "Status and logs of background work: source parsing, concept trees, exam grading."}
          </p>
        </div>
        <div className="flex items-center gap-2">
          <div className="segmented-control">
            {filters.map((f) => (
              <button
                key={f.key}
                type="button"
                className="segmented-item"
                data-state={filter === f.key ? "active" : "inactive"}
                onClick={() => setFilter(f.key)}
              >
                {f.label}
              </button>
            ))}
          </div>
          <button
            type="button"
            className="btn btn-icon-circular"
            onClick={() => void loadJobs()}
            aria-label={isZh ? "刷新" : "Refresh"}
            title={isZh ? "刷新" : "Refresh"}
          >
            <RefreshCw size={14} className={loading ? "animate-spin" : undefined} />
          </button>
        </div>
      </div>

      {error && (
        <div className="rounded-[6px] bg-[var(--color-error-soft)] px-3 py-2 text-[13px] text-[var(--color-error-deep)]">
          {error}
        </div>
      )}

      <section className="feature-card flex flex-col p-0">
        {jobs.length === 0 ? (
          <p className="m-0 p-4 text-[13px] text-[var(--color-mute)]">
            {isZh ? "暂无任务。" : "No jobs yet."}
          </p>
        ) : (
          jobs.map((job) => {
            const status = STATUS_LABELS[job.status] ?? STATUS_LABELS.queued!;
            const type = TYPE_LABELS[job.jobType];
            const isOpen = expanded === job.id;
            const href = targetHref(job);
            const jobLogs = logs[job.id];
            return (
              <div key={job.id} className="border-b border-[var(--color-hairline)] last:border-b-0">
                <button
                  type="button"
                  onClick={() => void toggle(job.id)}
                  className="flex w-full items-start gap-3 bg-transparent px-4 py-3 text-left"
                >
                  <span className="mt-0.5 text-[var(--color-mute)]">
                    {isOpen ? <ChevronDown size={14} /> : <ChevronRight size={14} />}
                  </span>
                  <div className="flex min-w-0 flex-1 flex-col gap-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-[14px] font-medium text-[var(--color-ink)]">
                        {type ? (isZh ? type.zh : type.en) : job.jobType}
                      </span>
                      <span
                        className="rounded-full px-2 py-0.5 text-[11px] font-medium"
                        style={{ color: status.color, background: status.bg }}
                      >
                        {isZh ? status.zh : status.en}
                      </span>
                      <span className="tabular-nums text-[12px] text-[var(--color-mute)]">
                        {isZh ? "尝试" : "attempt"} {job.attempts}/{job.maxAttempts}
                      </span>
                    </div>
                    {job.target && (
                      <div className="truncate text-[13px] text-[var(--color-body)]">{job.target.title}</div>
                    )}
                    {(job.status === "running" || job.status === "queued") && (
                      <div className="flex items-center gap-2">
                        <div className="mastery-bar-track h-1.5 flex-1">
                          <div className="mastery-bar-fill h-full" style={{ width: `${job.progress}%` }} />
                        </div>
                        <span className="tabular-nums text-[12px] text-[var(--color-mute)]">
                          {job.progress}% {job.progressMessage ?? ""}
                        </span>
                      </div>
                    )}
                    {job.errorMessage && job.status !== "completed" && (
                      <div className="line-clamp-2 text-[12px] text-[var(--color-error-deep)]">
                        {job.errorMessage}
                      </div>
                    )}
                  </div>
                  <div className="shrink-0 text-right text-[12px] text-[var(--color-mute)]">
                    <div className="tabular-nums">{formatTime(job.createdAt, locale)}</div>
                    {(job.status === "completed" || job.status === "failed") && (
                      <div className="tabular-nums">{formatDuration(job, isZh)}</div>
                    )}
                  </div>
                </button>

                {isOpen && (
                  <div className="flex flex-col gap-3 px-4 pb-4 pl-11">
                    <div className="flex flex-wrap items-center gap-2 text-[12px] text-[var(--color-mute)]">
                      <span className="font-mono">{job.id}</span>
                      {href && (
                        <Link href={href} className="text-[var(--color-link)]">
                          {isZh ? "打开" : "Open"}
                        </Link>
                      )}
                      {(job.status === "failed" || job.status === "cancelled") && (
                        <button
                          type="button"
                          className="btn btn-secondary btn-sm"
                          disabled={busyJob === job.id}
                          onClick={() => void act(job.id, "retry")}
                        >
                          <RotateCcw size={12} className="mr-1 inline" />
                          {isZh ? "重试" : "Retry"}
                        </button>
                      )}
                      {job.status === "queued" && (
                        <button
                          type="button"
                          className="btn btn-danger btn-sm"
                          disabled={busyJob === job.id}
                          onClick={() => void act(job.id, "cancel")}
                        >
                          <XCircle size={12} className="mr-1 inline" />
                          {isZh ? "取消" : "Cancel"}
                        </button>
                      )}
                    </div>
                    <div className="type-mono-eyebrow">{isZh ? "日志" : "LOG"}</div>
                    <div className="max-h-[320px] overflow-auto rounded-[6px] border border-[var(--color-hairline)] bg-[var(--color-canvas)] p-2 font-mono text-[12px] leading-relaxed">
                      {!jobLogs ? (
                        <span className="text-[var(--color-mute)]">{isZh ? "加载中…" : "Loading…"}</span>
                      ) : jobLogs.length === 0 ? (
                        <span className="text-[var(--color-mute)]">
                          {isZh ? "暂无日志（此任务早于日志功能）。" : "No log lines (job predates logging)."}
                        </span>
                      ) : (
                        jobLogs.map((log) => (
                          <div
                            key={log.id}
                            className="whitespace-pre-wrap break-words"
                            style={{
                              color:
                                log.level === "error"
                                  ? "var(--color-error-deep)"
                                  : log.level === "warn"
                                    ? "var(--color-warning-deep)"
                                    : "var(--color-body)",
                            }}
                          >
                            <span className="text-[var(--color-faint)]">{formatTime(log.createdAt, locale)} </span>
                            {log.message}
                          </div>
                        ))
                      )}
                    </div>
                    {job.status === "completed" && job.result != null && (
                      <>
                        <div className="type-mono-eyebrow">{isZh ? "结果" : "RESULT"}</div>
                        <pre className="m-0 overflow-auto rounded-[6px] border border-[var(--color-hairline)] bg-[var(--color-canvas)] p-2 text-[12px]">
                          {JSON.stringify(job.result, null, 2)}
                        </pre>
                      </>
                    )}
                  </div>
                )}
              </div>
            );
          })
        )}
      </section>
    </div>
  );
}
