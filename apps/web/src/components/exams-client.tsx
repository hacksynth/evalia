"use client";

import { ArrowRight, FileCheck2, Plus, Trash2 } from "lucide-react";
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

export function ExamsClient({
  subjects,
  initialExams,
  preselectedSubjectId,
}: {
  subjects: Array<{ id: string; title: string }>;
  initialExams: ExamListItem[];
  preselectedSubjectId?: string;
}) {
  const locale = useLocale();
  const isZh = locale === "zh-CN";
  const router = useRouter();

  const [examList, setExamList] = useState<ExamListItem[]>(initialExams);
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
      <div>
        <div className="type-mono-eyebrow mb-1">BLUEPRINT EXAMS & RUBRIC GRADING</div>
        <h1 className="type-heading-lg m-0">{isZh ? "模拟考试中心" : "Exam Center"}</h1>
        <p className="mt-1.5 text-[14px] text-[var(--color-body)]">
          {isZh
            ? "按科目全量或薄弱知识点蓝图组卷，交卷后自动执行客观即判与 Rubric AI 阅卷，并将错题回流至 FSRS。"
            : "Assemble blueprint mock exams, grade objective & subjective answers against rubrics, and sync mistakes straight back to FSRS."}
        </p>
      </div>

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
    </div>
  );
}
