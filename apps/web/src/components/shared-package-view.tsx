"use client";

import type { EvaliaTemplateBundle } from "@evalia/core";
import {
  ArrowLeft,
  BookOpen,
  CalendarClock,
  Copy,
  Download,
  Eye,
  Layers,
  Sparkles,
} from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useLocale } from "next-intl";
import { useState } from "react";
import { MarkdownRenderer } from "@/components/markdown-renderer";

interface SharedPackageViewProps {
  slug: string;
  isAuthenticated: boolean;
  meta: {
    shareType: "subject" | "deck";
    authorName: string;
    category: string;
    tags: string[];
    viewCount: number;
    cloneCount: number;
    updatedAt: string;
  };
  bundle: EvaliaTemplateBundle;
}

export function SharedPackageView({
  slug,
  isAuthenticated,
  meta,
  bundle,
}: SharedPackageViewProps) {
  const locale = useLocale();
  const isZh = locale === "zh-CN";
  const router = useRouter();

  const [selectedNodeId, setSelectedNodeId] = useState<string>(bundle.conceptNodes[0]?.id ?? "");
  const [activeTab, setActiveTab] = useState<"lessons" | "practice">(
    meta.shareType === "deck" ? "practice" : "lessons",
  );
  const [cloning, setCloning] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [copiedUrl, setCopiedUrl] = useState(false);

  const selectedNode =
    bundle.conceptNodes.find((n) => n.id === selectedNodeId) ?? bundle.conceptNodes[0] ?? null;

  const nodeItems = selectedNode
    ? bundle.practiceItems.filter((i) => i.conceptNodeId === selectedNode.id)
    : [];

  async function handleClone() {
    if (!isAuthenticated) {
      router.push(`/login`);
      return;
    }
    setError(null);
    setCloning(true);
    try {
      const res = await fetch(`/api/shares/public/${encodeURIComponent(slug)}/clone`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({}),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error ?? "Clone failed");
        return;
      }
      router.push(`/subjects/${data.subject.id}`);
    } finally {
      setCloning(false);
    }
  }

  function handleDownloadJson() {
    const blob = new Blob([JSON.stringify(bundle, null, 2)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `${slug}.evalia-template.json`;
    a.click();
    URL.revokeObjectURL(url);
  }

  async function handleCopyLink() {
    try {
      await navigator.clipboard.writeText(window.location.href);
      setCopiedUrl(true);
      setTimeout(() => setCopiedUrl(false), 2000);
    } catch {
      // ignore
    }
  }

  return (
    <div className="min-h-dvh bg-[var(--color-canvas)]">
      <header className="top-header">
        <div className="flex items-center gap-3 min-w-0">
          <Link
            href={isAuthenticated ? "/templates" : "/"}
            className="btn btn-secondary btn-sm no-underline shrink-0"
          >
            <ArrowLeft size={14} />
            <span>{isZh ? "社区模板库" : "Templates"}</span>
          </Link>
          <span className="type-mono-eyebrow hidden sm:inline">
            READ-ONLY {meta.shareType.toUpperCase()} SHARE
          </span>
        </div>

        <div className="flex items-center gap-2">
          <button type="button" onClick={() => void handleCopyLink()} className="btn btn-secondary btn-sm">
            <Copy size={13} />
            <span>{copiedUrl ? (isZh ? "已复制" : "Copied") : isZh ? "复制链接" : "Copy Link"}</span>
          </button>
          <button type="button" onClick={handleDownloadJson} className="btn btn-secondary btn-sm">
            <Download size={13} />
            <span className="hidden sm:inline">{isZh ? "下载模板 JSON" : "Download JSON"}</span>
          </button>
          <button
            type="button"
            disabled={cloning}
            onClick={() => void handleClone()}
            className="btn btn-primary btn-sm"
          >
            <Sparkles size={13} />
            <span>
              {cloning
                ? isZh
                  ? "导入中..."
                  : "Cloning..."
                : isAuthenticated
                  ? isZh
                    ? "一键导入我的工作台"
                    : "Clone to My Workspace"
                  : isZh
                    ? "登录后导入"
                    : "Sign in to Clone"}
            </span>
          </button>
        </div>
      </header>

      <main className="mx-auto flex w-full max-w-[1160px] flex-col gap-6 px-5 py-8">
        {/* Hero Metadata Card */}
        <section className="feature-card-elevated flex flex-col gap-4">
          <div className="flex flex-wrap items-center gap-2">
            <span className="badge-mastery" data-status="mastered">
              {meta.shareType === "deck" ? (isZh ? "题包分享" : "Deck") : isZh ? "完整科目" : "Subject"}
            </span>
            <span className="badge-mastery" data-status="practicing">
              {meta.category}
            </span>
            <span className="badge-mastery" data-status="unstarted">
              {bundle.language}
            </span>
            {meta.tags.map((tag) => (
              <span
                key={tag}
                className="rounded-[4px] border border-[var(--color-hairline)] bg-[var(--color-canvas)] px-2 py-0.5 font-mono text-[11px] text-[var(--color-body)]"
              >
                #{tag}
              </span>
            ))}
          </div>

          <div>
            <h1 className="type-heading-lg m-0">{bundle.title}</h1>
            {bundle.description && (
              <p className="mt-2 max-w-[74ch] text-[14.5px] text-[var(--color-body)]">
                {bundle.description}
              </p>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-4 border-t border-[var(--color-hairline)] pt-3 font-mono text-[12px] text-[var(--color-mute)]">
            <span>
              {isZh ? "作者" : "Author"}: <strong className="text-[var(--color-ink)]">{meta.authorName}</strong>
            </span>
            <span className="inline-flex items-center gap-1">
              <Layers size={13} /> {bundle.conceptNodes.length} {isZh ? "个概念节点" : "concepts"}
            </span>
            <span className="inline-flex items-center gap-1">
              <CalendarClock size={13} /> {bundle.practiceItems.length} {isZh ? "道练习题" : "practice items"}
            </span>
            <span className="inline-flex items-center gap-1">
              <Eye size={13} /> {meta.viewCount} {isZh ? "次浏览" : "views"} · {meta.cloneCount}{" "}
              {isZh ? "次克隆" : "clones"}
            </span>
          </div>

          {error && (
            <div className="rounded-[6px] bg-[var(--color-error-soft)] px-3 py-2 text-[13px] text-[var(--color-error-deep)]">
              {error}
            </div>
          )}
        </section>

        {/* Read-Only Preview Workspace */}
        <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
          {/* Concept Tree Navigation */}
          <aside className="feature-card !p-4 lg:col-span-4">
            <div className="type-mono-eyebrow mb-3">
              {isZh ? "知识概念树（只读预览）" : "KNOWLEDGE CONCEPT TREE"}
            </div>
            <div className="flex flex-col gap-1">
              {bundle.conceptNodes.map((node) => {
                const count = bundle.practiceItems.filter((i) => i.conceptNodeId === node.id).length;
                return (
                  <button
                    key={node.id}
                    type="button"
                    data-active={selectedNode?.id === node.id ? "true" : "false"}
                    onClick={() => setSelectedNodeId(node.id)}
                    style={{ paddingLeft: `${8 + node.depth * 14}px` }}
                    className="tree-row w-full justify-between text-left"
                  >
                    <span className="truncate">{node.title}</span>
                    {count > 0 && (
                      <span className="tabular-nums font-mono text-[11px] text-[var(--color-mute)]">
                        {count}
                      </span>
                    )}
                  </button>
                );
              })}
            </div>
          </aside>

          {/* Content Preview */}
          <section className="feature-card flex flex-col gap-4 lg:col-span-8">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--color-hairline)] pb-3">
              <div>
                <h2 className="type-heading-md m-0">{selectedNode?.title ?? bundle.title}</h2>
                {selectedNode?.summary && (
                  <p className="mt-1 mb-0 text-[13px] text-[var(--color-body)]">
                    {selectedNode.summary}
                  </p>
                )}
              </div>
              <div className="segmented-control">
                <button
                  type="button"
                  className="segmented-item"
                  data-state={activeTab === "lessons" ? "active" : "inactive"}
                  onClick={() => setActiveTab("lessons")}
                >
                  <BookOpen size={12} className="mr-1 inline" />
                  {isZh ? "精讲预览" : "Lesson"}
                </button>
                <button
                  type="button"
                  className="segmented-item"
                  data-state={activeTab === "practice" ? "active" : "inactive"}
                  onClick={() => setActiveTab("practice")}
                >
                  <CalendarClock size={12} className="mr-1 inline" />
                  {isZh ? `题库 (${nodeItems.length})` : `Cards (${nodeItems.length})`}
                </button>
              </div>
            </div>

            {activeTab === "lessons" ? (
              selectedNode?.lessonMarkdown ? (
                <MarkdownRenderer content={selectedNode.lessonMarkdown} />
              ) : (
                <div className="rounded-[8px] border border-dashed border-[var(--color-hairline-strong)] p-6 text-center text-[13px] text-[var(--color-mute)]">
                  {isZh
                    ? "该分享包未包含此节点的精讲正文，导入后可一键由 AI 生成精讲。"
                    : "No lesson markdown included for this node. Clone to your workspace to generate one with AI."}
                </div>
              )
            ) : nodeItems.length === 0 ? (
              <div className="rounded-[8px] border border-dashed border-[var(--color-hairline-strong)] p-6 text-center text-[13px] text-[var(--color-mute)]">
                {isZh ? "该节点下暂无预览题目。" : "No preview practice items under this concept."}
              </div>
            ) : (
              <div className="flex flex-col gap-3">
                {nodeItems.map((item, idx) => (
                  <div
                    key={idx}
                    className="rounded-[8px] border border-[var(--color-hairline)] bg-[var(--color-canvas)] p-4"
                  >
                    <div className="mb-2 flex items-center gap-2">
                      <span className="badge-mastery" data-status="mastered">
                        {item.itemType}
                      </span>
                    </div>
                    <MarkdownRenderer content={item.promptData.question} compact />
                    {item.promptData.options && item.promptData.options.length > 0 && (
                      <ul className="mt-2 mb-0 flex flex-col gap-1 pl-4 text-[13px] text-[var(--color-body)]">
                        {item.promptData.options.map((opt) => (
                          <li key={opt.id}>
                            <strong className="font-mono">{opt.id}.</strong> {opt.text}
                          </li>
                        ))}
                      </ul>
                    )}
                    <details className="mt-3 text-[13px] text-[var(--color-body)]">
                      <summary className="cursor-pointer font-medium text-[var(--color-link)]">
                        {isZh ? "查看参考答案与解析" : "Show reference answer & explanation"}
                      </summary>
                      <div className="mt-2 rounded-[6px] border border-[var(--color-hairline)] bg-[var(--color-canvas-elevated)] p-3">
                        {item.promptData.correctOptionIds && (
                          <div className="mb-1 font-mono text-[12px] text-[var(--color-ink)]">
                            {isZh ? "正确答案：" : "Correct: "}
                            {item.promptData.correctOptionIds.join(", ")}
                          </div>
                        )}
                        {item.promptData.answer && (
                          <MarkdownRenderer content={item.promptData.answer} compact />
                        )}
                        {item.promptData.explanation && (
                          <div className="mt-2 text-[12.5px] text-[var(--color-body)]">
                            <MarkdownRenderer content={item.promptData.explanation} compact />
                          </div>
                        )}
                      </div>
                    </details>
                  </div>
                ))}
              </div>
            )}
          </section>
        </div>
      </main>
    </div>
  );
}
