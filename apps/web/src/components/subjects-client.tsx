"use client";

import {
  ArrowRight,
  BookOpen,
  CalendarClock,
  FileText,
  Plus,
  Trash2,
  Upload,
} from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useLocale } from "next-intl";
import { useState } from "react";
import { Select } from "@/components/select";

export interface SubjectListItem {
  id: string;
  title: string;
  description: string | null;
  goalPrompt: string | null;
  language: "en" | "zh-CN";
  nodeCount: number;
  sourceCount: number;
  dueCount: number;
  atRiskCount: number;
  averageMastery: number;
}

export function SubjectsClient({
  initialSubjects,
}: {
  initialSubjects: SubjectListItem[];
}) {
  const locale = useLocale();
  const isZh = locale === "zh-CN";
  const router = useRouter();

  const [items, setItems] = useState<SubjectListItem[]>(initialSubjects);
  const [showCreate, setShowCreate] = useState(initialSubjects.length === 0);
  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [goalPrompt, setGoalPrompt] = useState("");
  const [language, setLanguage] = useState<"en" | "zh-CN">(isZh ? "zh-CN" : "en");
  const [creating, setCreating] = useState(false);
  const [restoring, setRestoring] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function handleCreate(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setCreating(true);
    try {
      const res = await fetch("/api/subjects", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ title, description, goalPrompt, language }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error ?? "Failed to create subject");
        return;
      }
      router.push(`/subjects/${data.subject.id}`);
    } finally {
      setCreating(false);
    }
  }

  async function handleDelete(id: string) {
    const res = await fetch(`/api/subjects/${id}`, { method: "DELETE" });
    if (res.ok) {
      setItems((prev) => prev.filter((s) => s.id !== id));
    }
  }

  async function handleRestoreBackup(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    setError(null);
    setRestoring(true);
    try {
      const formData = new FormData();
      formData.append("file", file);
      const res = await fetch("/api/subjects/restore", {
        method: "POST",
        body: formData,
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error ?? "Failed to restore subject backup");
        return;
      }
      router.push(`/subjects/${data.subject.id}`);
    } finally {
      setRestoring(false);
      e.target.value = "";
    }
  }

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <div className="type-mono-eyebrow mb-1">KNOWLEDGE WORKSPACES</div>
          <h1 className="type-heading-lg m-0">{isZh ? "科目空间" : "Subjects"}</h1>
          <p className="mt-1.5 text-[14px] text-[var(--color-body)]">
            {isZh
              ? "以科目为容器管理源资料、知识概念树、间隔练习与模拟考试。"
              : "Organize sources, Knowledge Concept Trees, spaced practice, and exams by subject."}
          </p>
        </div>
        <div className="flex items-center gap-2">
          <label className="btn btn-secondary btn-sm cursor-pointer">
            <Upload size={14} />
            <span>
              {restoring
                ? isZh
                  ? "恢复中..."
                  : "Restoring..."
                : isZh
                  ? "导入整科备份 (.json)"
                  : "Restore Backup (.json)"}
            </span>
            <input
              type="file"
              accept=".json,application/json"
              disabled={restoring}
              onChange={handleRestoreBackup}
              className="hidden"
            />
          </label>
          <button
            type="button"
            onClick={() => setShowCreate((v) => !v)}
            className="btn btn-primary btn-sm"
          >
            <Plus size={14} />
            <span>{isZh ? "新建科目" : "New Subject"}</span>
          </button>
        </div>
      </div>

      {!showCreate && error && (
        <div className="rounded-[6px] bg-[var(--color-error-soft)] px-4 py-2.5 text-[13px] text-[var(--color-error-deep)]">
          {error}
        </div>
      )}

      {showCreate && (
        <form onSubmit={handleCreate} className="feature-card flex flex-col gap-4">
          <div className="type-mono-eyebrow">
            {isZh ? "创建新科目（支持资料上传与目标生成）" : "CREATE SUBJECT (MATERIALS OR GOAL)"}
          </div>
          <div className="grid grid-cols-1 gap-3 md:grid-cols-3">
            <div className="md:col-span-2">
              <label className="mb-1 block text-[12px] font-medium text-[var(--color-body)]">
                {isZh ? "科目名称" : "Subject Title"}
              </label>
              <input
                type="text"
                required
                placeholder={
                  isZh
                    ? "例如：线性代数 / AWS SAA 认证 / Transformer 论文精读"
                    : "e.g. Linear Algebra / AWS SAA / Distributed Systems"
                }
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                className="input"
              />
            </div>
            <div>
              <label className="mb-1 block text-[12px] font-medium text-[var(--color-body)]">
                {isZh ? "AI 内容语言" : "AI Output Language"}
              </label>
              <Select<"en" | "zh-CN">
                value={language}
                onChange={setLanguage}
                options={[
                  { value: "zh-CN", label: "简体中文" },
                  { value: "en", label: "English" },
                ]}
              />
            </div>
          </div>

          <div>
            <label className="mb-1 block text-[12px] font-medium text-[var(--color-body)]">
              {isZh ? "学习或备考目标（可选，用于 AI 直接生成知识大纲）" : "Learning / Exam Goal (optional, drives AI concept tree generation)"}
            </label>
            <textarea
              value={goalPrompt}
              onChange={(e) => setGoalPrompt(e.target.value)}
              placeholder={
                isZh
                  ? "例如：30 天内系统掌握特征值分解、奇异值分解与矩阵微积分，并达到研究生考试难度"
                  : "e.g. Master eigenvalues, SVD, and matrix calculus for graduate-level exams within 4 weeks"
              }
              className="textarea !min-h-[84px]"
            />
          </div>

          <div>
            <label className="mb-1 block text-[12px] font-medium text-[var(--color-body)]">
              {isZh ? "简介（可选）" : "Description (optional)"}
            </label>
            <input
              type="text"
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              className="input"
            />
          </div>

          {error && (
            <div className="rounded-[6px] bg-[var(--color-error-soft)] px-3 py-2 text-[13px] text-[var(--color-error-deep)]">
              {error}
            </div>
          )}

          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setShowCreate(false)}
              className="btn btn-secondary btn-sm"
            >
              {isZh ? "取消" : "Cancel"}
            </button>
            <button type="submit" disabled={creating} className="btn btn-primary btn-sm">
              <span>{creating ? (isZh ? "创建中..." : "Creating...") : isZh ? "创建并进入" : "Create & Open"}</span>
              <ArrowRight size={14} />
            </button>
          </div>
        </form>
      )}

      {items.length === 0 ? (
        <div className="feature-card text-center py-10">
          <p className="m-0 text-[14px] text-[var(--color-mute)]">
            {isZh
              ? "还没有任何科目。点击上方「新建科目」开始构建你的第一棵知识概念树。"
              : "No subjects yet. Create your first subject above to start learning."}
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-3">
          {items.map((subject) => (
            <div key={subject.id} className="feature-card flex flex-col justify-between gap-4">
              <div>
                <div className="mb-2 flex items-start justify-between gap-2">
                  <Link
                    href={`/subjects/${subject.id}`}
                    className="text-[16px] font-semibold tracking-tight text-[var(--color-ink)] no-underline hover:underline"
                  >
                    {subject.title}
                  </Link>
                  <button
                    type="button"
                    onClick={() => handleDelete(subject.id)}
                    className="btn btn-ghost !h-7 !w-7 !p-0 text-[var(--color-mute)]"
                    aria-label="Delete subject"
                  >
                    <Trash2 size={14} />
                  </button>
                </div>

                {subject.description && (
                  <p className="mb-3 mt-0 line-clamp-2 text-[13px] text-[var(--color-body)]">
                    {subject.description}
                  </p>
                )}

                <div className="mb-2 flex items-center justify-between text-[12px]">
                  <span className="type-mono-eyebrow">MASTERY</span>
                  <span className="tabular-nums font-mono font-medium text-[var(--color-ink)]">
                    {subject.averageMastery}%
                  </span>
                </div>
                <div className="mastery-bar-track mb-3">
                  <div
                    className="mastery-bar-fill"
                    style={{ width: `${Math.min(100, subject.averageMastery)}%` }}
                  />
                </div>

                <div className="flex flex-wrap items-center gap-3 font-mono text-[11px] text-[var(--color-mute)]">
                  <span className="inline-flex items-center gap-1">
                    <BookOpen size={12} /> {subject.nodeCount} {isZh ? "节点" : "nodes"}
                  </span>
                  <span className="inline-flex items-center gap-1">
                    <FileText size={12} /> {subject.sourceCount} {isZh ? "资料" : "sources"}
                  </span>
                  <span className="inline-flex items-center gap-1">
                    <CalendarClock size={12} /> {subject.dueCount} {isZh ? "待练" : "due"}
                  </span>
                  {subject.atRiskCount > 0 && (
                    <span className="badge-mastery" data-status="at_risk">
                      {subject.atRiskCount} {isZh ? "预警" : "at risk"}
                    </span>
                  )}
                </div>
              </div>

              <div className="flex items-center gap-2 border-t border-[var(--color-hairline)] pt-3">
                <Link
                  href={`/subjects/${subject.id}`}
                  className="btn btn-primary btn-sm flex-1 no-underline"
                >
                  {isZh ? "进入学习" : "Study"}
                </Link>
                <Link
                  href={`/practice?subjectId=${subject.id}`}
                  className="btn btn-secondary btn-sm no-underline"
                >
                  {isZh ? "练" : "Practice"}
                </Link>
                <Link
                  href={`/exams?subjectId=${subject.id}`}
                  className="btn btn-secondary btn-sm no-underline"
                >
                  {isZh ? "考" : "Exam"}
                </Link>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
