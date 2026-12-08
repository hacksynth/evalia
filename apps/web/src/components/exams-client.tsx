"use client";

import { Activity, ArrowRight, FileCheck2, Plus, Target, Trash2 } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useLocale } from "next-intl";
import { useState } from "react";

export interface ExamListItem {
  id: string;
  subjectId: string;
  subjectTitle: string;
  title: string;
  status: string;
  totalPoints: number;
  earnedPoints: number | null;
  percentageScore: number | null;
  createdAt: string;
}

export interface CatSessionListItem {
  id: string;
  subjectId: string;
  subjectTitle: string;
  title: string;
  status: "in_progress" | "completed" | "abandoned";
  theta: number;
  standardError: number;
  abilityScore: number;
  questionsAnswered: number;
  maxQuestions: number;
  createdAt: string;
}

export function ExamsClient({
  subjects,
  initialExams,
  initialCatSessions = [],
  preselectedSubjectId,
}: {
  subjects: Array<{ id: string; title: string }>;
  initialExams: ExamListItem[];
  initialCatSessions?: CatSessionListItem[];
  preselectedSubjectId?: string;
}) {
  const locale = useLocale();
  const isZh = locale === "zh-CN";
  const router = useRouter();

  const [examList, setExamList] = useState<ExamListItem[]>(initialExams);
  const [catList, setCatList] = useState<CatSessionListItem[]>(initialCatSessions);
  const [activeTab, setActiveTab] = useState<"blueprint" | "cat">("blueprint");
  const [subjectId, setSubjectId] = useState(
    preselectedSubjectId || subjects[0]?.id || "",
  );
  const [title, setTitle] = useState("");
  const [scope, setScope] = useState<"full_subject" | "weak_nodes">("full_subject");
  const [durationMinutes, setDurationMinutes] = useState(30);
  const [singleChoice, setSingleChoice] = useState(3);
  const [multipleChoice, setMultipleChoice] = useState(1);
  const [fillBlank, setFillBlank] = useState(1);
  const [shortAnswer, setShortAnswer] = useState(2);
  const [generating, setGenerating] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // CAT Diagnostic state
  const [catMinQ, setCatMinQ] = useState(5);
  const [catMaxQ, setCatMaxQ] = useState(12);
  const [catSeThreshold, setCatSeThreshold] = useState(0.38);
  const [startingCat, setStartingCat] = useState(false);
  const [catError, setCatError] = useState<string | null>(null);

  async function handleStartCat(e: React.FormEvent) {
    e.preventDefault();
    if (!subjectId) return;
    setCatError(null);
    setStartingCat(true);
    try {
      const res = await fetch("/api/cat", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          subjectId,
          minQuestions: catMinQ,
          maxQuestions: Math.max(catMinQ, catMaxQ),
          seThreshold: catSeThreshold,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setCatError(data.error ?? "Failed to start CAT diagnostic");
        return;
      }
      router.push(`/exams/cat/${data.session.id}`);
    } finally {
      setStartingCat(false);
    }
  }

  async function handleDeleteCat(id: string) {
    const res = await fetch(`/api/cat/${id}`, { method: "DELETE" });
    if (res.ok) {
      setCatList((prev) => prev.filter((x) => x.id !== id));
    }
  }

  async function handleGenerateExam(e: React.FormEvent) {
    e.preventDefault();
    if (!subjectId) return;
    setError(null);
    setGenerating(true);
    try {
      const res = await fetch("/api/exams", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          subjectId,
          title: title.trim() || undefined,
          scope,
          durationMinutes,
          questionDistribution: {
            single_choice: singleChoice,
            multiple_choice: multipleChoice,
            fill_blank: fillBlank,
            short_answer: shortAnswer,
          },
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error ?? "Failed to generate exam");
        return;
      }
      router.push(`/exams/${data.exam.id}`);
    } finally {
      setGenerating(false);
    }
  }

  async function handleDelete(id: string) {
    const res = await fetch(`/api/exams/${id}`, { method: "DELETE" });
    if (res.ok) {
      setExamList((prev) => prev.filter((x) => x.id !== id));
    }
  }

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <div className="type-mono-eyebrow mb-1">BLUEPRINT EXAMS &amp; ADAPTIVE CAT DIAGNOSTICS</div>
          <h1 className="type-heading-lg m-0">{isZh ? "考试与自适应诊断中心" : "Exams & Adaptive Diagnostics"}</h1>
          <p className="mt-1.5 text-[14px] text-[var(--color-body)]">
            {isZh
              ? "支持全科/薄弱项蓝图限时模考，以及基于 2PL IRT 算法的 CAT 自适应摸底诊断，考后自动校准知识树并回流 FSRS。"
              : "Run blueprint mock exams or IRT-powered Computerized Adaptive Testing (CAT) diagnostics that calibrate your Knowledge Tree and sync gaps to FSRS."}
          </p>
        </div>

        <div className="segmented-control">
          <button
            type="button"
            className="segmented-item"
            data-state={activeTab === "blueprint" ? "active" : "inactive"}
            onClick={() => setActiveTab("blueprint")}
          >
            {isZh ? "蓝图限时模考" : "Blueprint Mock Exam"}
          </button>
          <button
            type="button"
            className="segmented-item"
            data-state={activeTab === "cat" ? "active" : "inactive"}
            onClick={() => setActiveTab("cat")}
          >
            <Activity size={13} className="mr-1 inline" />
            {isZh ? "CAT 自适应摸底" : "Adaptive CAT"}
          </button>
        </div>
      </div>

      {activeTab === "cat" ? (
        <>
          <form onSubmit={handleStartCat} className="feature-card flex flex-col gap-4">
            <div className="type-mono-eyebrow">
              {isZh ? "IRT 自适应摸底测验（CAT）" : "COMPUTERIZED ADAPTIVE TESTING (2PL IRT)"}
            </div>
            <p className="m-0 text-[13px] text-[var(--color-body)]">
              {isZh
                ? "系统根据你的每一步作答实时估计能力值 θ 与标准误 SE，动态调整下一题难度并覆盖不同知识节点；收敛后自动给出各概念掌握度基线。"
                : "Dynamically adjusts item difficulty (b) after every response using Bayesian EAP ability estimation (θ, SE) to rapidly pinpoint strengths and gaps."}
            </p>
            {subjects.length === 0 ? (
              <p className="m-0 text-[13px] text-[var(--color-mute)]">
                {isZh
                  ? "请先创建科目并生成知识概念树后再开始 CAT 摸底。"
                  : "Create a subject with concept nodes before starting a CAT diagnostic."}
              </p>
            ) : (
              <>
                <div className="grid grid-cols-1 gap-3 md:grid-cols-4">
                  <div className="md:col-span-2">
                    <label className="mb-1 block text-[12px] font-medium text-[var(--color-body)]">
                      {isZh ? "目标科目" : "Target Subject"}
                    </label>
                    <select
                      value={subjectId}
                      onChange={(e) => setSubjectId(e.target.value)}
                      className="select"
                    >
                      {subjects.map((s) => (
                        <option key={s.id} value={s.id}>
                          {s.title}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="mb-1 block text-[12px] font-medium text-[var(--color-body)]">
                      {isZh ? "最少 / 最多题数" : "Min / Max Items"}
                    </label>
                    <div className="flex items-center gap-2">
                      <input
                        type="number"
                        min={3}
                        max={15}
                        value={catMinQ}
                        onChange={(e) => setCatMinQ(Number(e.target.value) || 5)}
                        className="input tabular-nums"
                      />
                      <span className="text-[var(--color-mute)]">/</span>
                      <input
                        type="number"
                        min={5}
                        max={25}
                        value={catMaxQ}
                        onChange={(e) => setCatMaxQ(Number(e.target.value) || 12)}
                        className="input tabular-nums"
                      />
                    </div>
                  </div>
                  <div>
                    <label className="mb-1 block text-[12px] font-medium text-[var(--color-body)]">
                      {isZh ? "收敛阈值 (SE)" : "Stop SE Threshold"}
                    </label>
                    <select
                      value={catSeThreshold}
                      onChange={(e) => setCatSeThreshold(Number(e.target.value))}
                      className="select font-mono"
                    >
                      <option value={0.45}>0.45 ({isZh ? "快速摸底" : "Fast"})</option>
                      <option value={0.38}>0.38 ({isZh ? "均衡推荐" : "Balanced"})</option>
                      <option value={0.3}>0.30 ({isZh ? "高精度" : "High Precision"})</option>
                    </select>
                  </div>
                </div>

                {catError && (
                  <div className="rounded-[6px] bg-[var(--color-error-soft)] px-3 py-2 text-[13px] text-[var(--color-error-deep)]">
                    {catError}
                  </div>
                )}

                <div className="flex justify-end">
                  <button type="submit" disabled={startingCat} className="btn btn-primary btn-sm">
                    <Target size={14} />
                    <span>
                      {startingCat
                        ? isZh
                          ? "正在生成首道自适应题..."
                          : "Starting Adaptive Diagnostic..."
                        : isZh
                          ? "开始 CAT 自适应摸底"
                          : "Start CAT Diagnostic"}
                    </span>
                  </button>
                </div>
              </>
            )}
          </form>

          <section className="feature-card flex flex-col gap-3">
            <div className="type-mono-eyebrow">{isZh ? "CAT 诊断记录" : "CAT DIAGNOSTIC HISTORY"}</div>
            {catList.length === 0 ? (
              <p className="m-0 text-[13px] text-[var(--color-mute)]">
                {isZh ? "尚未进行过 CAT 自适应摸底。" : "No CAT diagnostic sessions yet."}
              </p>
            ) : (
              <div className="flex flex-col gap-2">
                {catList.map((s) => (
                  <div
                    key={s.id}
                    className="flex flex-wrap items-center justify-between gap-3 rounded-[8px] border border-[var(--color-hairline)] p-3.5"
                  >
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <Activity size={15} className="text-[var(--color-link)]" />
                        <span className="font-medium text-[var(--color-ink)]">{s.title}</span>
                        <span
                          className="badge-mastery"
                          data-status={
                            s.status === "completed"
                              ? s.abilityScore >= 70
                                ? "mastered"
                                : s.abilityScore < 45
                                  ? "at_risk"
                                  : "practicing"
                              : "learning"
                          }
                        >
                          {s.status}
                        </span>
                      </div>
                      <div className="mt-1 flex flex-wrap items-center gap-3 font-mono text-[12px] text-[var(--color-mute)]">
                        <span>{s.subjectTitle}</span>
                        <span className="tabular-nums text-[var(--color-ink)]">
                          {s.abilityScore}% (θ={s.theta >= 0 ? "+" : ""}
                          {s.theta.toFixed(2)}, SE={s.standardError.toFixed(2)})
                        </span>
                        <span className="tabular-nums">
                          {s.questionsAnswered}/{s.maxQuestions} {isZh ? "题" : "items"}
                        </span>
                      </div>
                    </div>
                    <div className="flex items-center gap-2">
                      <Link
                        href={`/exams/cat/${s.id}`}
                        className="btn btn-secondary btn-sm no-underline"
                      >
                        <span>
                          {s.status === "completed"
                            ? isZh
                              ? "诊断报告"
                              : "Report"
                            : isZh
                              ? "继续摸底"
                              : "Resume"}
                        </span>
                        <ArrowRight size={13} />
                      </Link>
                      <button
                        type="button"
                        onClick={() => void handleDeleteCat(s.id)}
                        className="btn btn-danger btn-sm !px-2"
                        aria-label="Delete CAT session"
                      >
                        <Trash2 size={13} />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </section>
        </>
      ) : (
        <>
          {/* Exam Blueprint Builder */}
      <form onSubmit={handleGenerateExam} className="feature-card flex flex-col gap-4">
        <div className="type-mono-eyebrow">
          {isZh ? "AI 蓝图组卷" : "NEW EXAM BLUEPRINT"}
        </div>

        {subjects.length === 0 ? (
          <p className="m-0 text-[13px] text-[var(--color-mute)]">
            {isZh
              ? "请先创建科目并生成知识概念树后再组卷。"
              : "Create a subject with concept nodes before generating an exam."}
          </p>
        ) : (
          <>
            <div className="grid grid-cols-1 gap-3 md:grid-cols-3">
              <div>
                <label className="mb-1 block text-[12px] font-medium text-[var(--color-body)]">
                  {isZh ? "目标科目" : "Subject"}
                </label>
                <select
                  value={subjectId}
                  onChange={(e) => setSubjectId(e.target.value)}
                  className="select"
                >
                  {subjects.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.title}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="mb-1 block text-[12px] font-medium text-[var(--color-body)]">
                  {isZh ? "考查范围" : "Scope"}
                </label>
                <select
                  value={scope}
                  onChange={(e) => setScope(e.target.value as "full_subject" | "weak_nodes")}
                  className="select"
                >
                  <option value="full_subject">
                    {isZh ? "全科综合覆盖" : "Full Subject Coverage"}
                  </option>
                  <option value="weak_nodes">
                    {isZh ? "薄弱与预警知识点定向突破" : "Weak & At-Risk Concepts Only"}
                  </option>
                </select>
              </div>
              <div>
                <label className="mb-1 block text-[12px] font-medium text-[var(--color-body)]">
                  {isZh ? "考试时长（分钟）" : "Duration (minutes)"}
                </label>
                <input
                  type="number"
                  min={5}
                  max={180}
                  value={durationMinutes}
                  onChange={(e) => setDurationMinutes(Number(e.target.value) || 30)}
                  className="input tabular-nums"
                />
              </div>
            </div>

            <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
              <div>
                <label className="mb-1 block text-[12px] text-[var(--color-body)]">
                  {isZh ? "单选题" : "Single Choice"}
                </label>
                <input
                  type="number"
                  min={0}
                  max={20}
                  value={singleChoice}
                  onChange={(e) => setSingleChoice(Number(e.target.value) || 0)}
                  className="input tabular-nums"
                />
              </div>
              <div>
                <label className="mb-1 block text-[12px] text-[var(--color-body)]">
                  {isZh ? "多选题" : "Multiple Choice"}
                </label>
                <input
                  type="number"
                  min={0}
                  max={15}
                  value={multipleChoice}
                  onChange={(e) => setMultipleChoice(Number(e.target.value) || 0)}
                  className="input tabular-nums"
                />
              </div>
              <div>
                <label className="mb-1 block text-[12px] text-[var(--color-body)]">
                  {isZh ? "填空题" : "Fill Blank"}
                </label>
                <input
                  type="number"
                  min={0}
                  max={15}
                  value={fillBlank}
                  onChange={(e) => setFillBlank(Number(e.target.value) || 0)}
                  className="input tabular-nums"
                />
              </div>
              <div>
                <label className="mb-1 block text-[12px] text-[var(--color-body)]">
                  {isZh ? "简答/论述（Rubric）" : "Short Answer (Rubric)"}
                </label>
                <input
                  type="number"
                  min={0}
                  max={10}
                  value={shortAnswer}
                  onChange={(e) => setShortAnswer(Number(e.target.value) || 0)}
                  className="input tabular-nums"
                />
              </div>
            </div>

            <div>
              <label className="mb-1 block text-[12px] text-[var(--color-body)]">
                {isZh ? "试卷名称（可选）" : "Exam Title (optional)"}
              </label>
              <input
                type="text"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder={isZh ? "留空将自动命名" : "Leave blank to auto-name"}
                className="input"
              />
            </div>

            {error && (
              <div className="rounded-[6px] bg-[var(--color-error-soft)] px-3 py-2 text-[13px] text-[var(--color-error-deep)]">
                {error}
              </div>
            )}

            <div className="flex justify-end">
              <button type="submit" disabled={generating} className="btn btn-primary btn-sm">
                <Plus size={14} />
                <span>
                  {generating
                    ? isZh
                      ? "AI 正在按蓝图组卷..."
                      : "Generating Exam Paper..."
                    : isZh
                      ? "生成模拟试卷"
                      : "Generate Exam"}
                </span>
              </button>
            </div>
          </>
        )}
      </form>

      {/* Exam History */}
      <section className="feature-card flex flex-col gap-3">
        <div className="type-mono-eyebrow">{isZh ? "历史试卷" : "EXAM HISTORY"}</div>
        {examList.length === 0 ? (
          <p className="m-0 text-[13px] text-[var(--color-mute)]">
            {isZh ? "尚未生成任何模拟考试。" : "No exams generated yet."}
          </p>
        ) : (
          <div className="flex flex-col gap-2">
            {examList.map((exam) => (
              <div
                key={exam.id}
                className="flex flex-wrap items-center justify-between gap-3 rounded-[8px] border border-[var(--color-hairline)] p-3.5"
              >
                <div className="min-w-0">
                  <div className="flex items-center gap-2">
                    <FileCheck2 size={15} />
                    <span className="font-medium text-[var(--color-ink)]">{exam.title}</span>
                    <span
                      className="badge-mastery"
                      data-status={
                        exam.status === "graded"
                          ? (exam.percentageScore ?? 0) >= 75
                            ? "mastered"
                            : "at_risk"
                          : "learning"
                      }
                    >
                      {exam.status}
                    </span>
                  </div>
                  <div className="mt-1 flex items-center gap-3 font-mono text-[12px] text-[var(--color-mute)]">
                    <span>{exam.subjectTitle}</span>
                    {exam.percentageScore !== null && (
                      <span className="tabular-nums text-[var(--color-ink)]">
                        {exam.earnedPoints}/{exam.totalPoints} ({exam.percentageScore}%)
                      </span>
                    )}
                  </div>
                </div>

                <div className="flex items-center gap-2">
                  <Link
                    href={`/exams/${exam.id}`}
                    className="btn btn-secondary btn-sm no-underline"
                  >
                    <span>
                      {exam.status === "graded"
                        ? isZh
                          ? "诊断报告"
                          : "Diagnostic Report"
                        : isZh
                          ? "进入考场"
                          : "Open Exam"}
                    </span>
                    <ArrowRight size={13} />
                  </Link>
                  <button
                    type="button"
                    onClick={() => handleDelete(exam.id)}
                    className="btn btn-danger btn-sm !px-2"
                    aria-label="Delete exam"
                  >
                    <Trash2 size={13} />
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </section>
        </>
      )}
    </div>
  );
}
