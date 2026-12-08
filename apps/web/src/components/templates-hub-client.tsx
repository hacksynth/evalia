"use client";

import {
  ArrowRight,
  CalendarClock,
  Copy,
  ExternalLink,
  Globe,
  Layers,
  Link2,
  RefreshCw,
  Share2,
  Sparkles,
  Trash2,
  Upload,
} from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useLocale } from "next-intl";
import { useState } from "react";

export interface CommunityTemplateSummary {
  id: string;
  source: "builtin" | "shared";
  slug: string | null;
  shareType: "subject" | "deck";
  title: string;
  description: string;
  category: string;
  tags: string[];
  language: "en" | "zh-CN";
  difficulty: "beginner" | "intermediate" | "advanced";
  estimatedHours: number;
  authorName: string;
  nodeCount: number;
  itemCount: number;
  viewCount: number;
  cloneCount: number;
}

export interface MyShareSummary {
  id: string;
  slug: string;
  subjectId: string | null;
  shareType: "subject" | "deck";
  title: string;
  language: "en" | "zh-CN";
  isPublic: boolean;
  isActive: boolean;
  viewCount: number;
  cloneCount: number;
  updatedAt: string;
}

export function TemplatesHubClient({
  initialTemplates,
  initialMyShares,
  mySubjects,
}: {
  initialTemplates: CommunityTemplateSummary[];
  initialMyShares: MyShareSummary[];
  mySubjects: Array<{ id: string; title: string }>;
}) {
  const locale = useLocale();
  const isZh = locale === "zh-CN";
  const router = useRouter();

  const [langFilter, setLangFilter] = useState<"all" | "zh-CN" | "en">("all");
  const [typeFilter, setTypeFilter] = useState<"all" | "subject" | "deck">("all");
  const [search, setSearch] = useState("");
  const [importingId, setImportingId] = useState<string | null>(null);
  const [remoteUrl, setRemoteUrl] = useState("");
  const [importingUrl, setImportingUrl] = useState(false);
  const [importingFile, setImportingFile] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Publish new read-only share state
  const [myShares, setMyShares] = useState<MyShareSummary[]>(initialMyShares);
  const [shareSubjectId, setShareSubjectId] = useState(mySubjects[0]?.id ?? "");
  const [shareType, setShareType] = useState<"subject" | "deck">("subject");
  const [shareCategory, setShareCategory] = useState("General");
  const [shareTags, setShareTags] = useState("");
  const [shareIsPublic, setShareIsPublic] = useState(true);
  const [creatingShare, setCreatingShare] = useState(false);
  const [copiedSlug, setCopiedSlug] = useState<string | null>(null);

  const filteredTemplates = initialTemplates.filter((tpl) => {
    if (langFilter !== "all" && tpl.language !== langFilter) return false;
    if (typeFilter !== "all" && tpl.shareType !== typeFilter) return false;
    if (search.trim()) {
      const q = search.trim().toLowerCase();
      const hay = `${tpl.title} ${tpl.description} ${tpl.category} ${tpl.tags.join(" ")}`.toLowerCase();
      if (!hay.includes(q)) return false;
    }
    return true;
  });

  async function handleImportTemplate(tpl: CommunityTemplateSummary) {
    setError(null);
    setImportingId(tpl.id);
    try {
      const payload =
        tpl.source === "builtin"
          ? { builtinTemplateId: tpl.id }
          : { shareSlug: tpl.slug };
      const res = await fetch("/api/templates/import", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error ?? "Failed to import template");
        return;
      }
      router.push(`/subjects/${data.subject.id}`);
    } finally {
      setImportingId(null);
    }
  }

  async function handleImportFromUrl(e: React.FormEvent) {
    e.preventDefault();
    if (!remoteUrl.trim()) return;
    setError(null);
    setImportingUrl(true);
    try {
      const res = await fetch("/api/templates/import", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ templateUrl: remoteUrl.trim() }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error ?? "Failed to import from remote URL");
        return;
      }
      router.push(`/subjects/${data.subject.id}`);
    } finally {
      setImportingUrl(false);
    }
  }

  async function handleImportFile(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    setError(null);
    setImportingFile(true);
    try {
      const formData = new FormData();
      formData.append("file", file);
      const res = await fetch("/api/templates/import", {
        method: "POST",
        body: formData,
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error ?? "Failed to import template JSON");
        return;
      }
      router.push(`/subjects/${data.subject.id}`);
    } finally {
      setImportingFile(false);
      e.target.value = "";
    }
  }

  async function handleCreateShare(e: React.FormEvent) {
    e.preventDefault();
    if (!shareSubjectId) return;
    setError(null);
    setCreatingShare(true);
    try {
      const res = await fetch("/api/shares", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          subjectId: shareSubjectId,
          shareType,
          category: shareCategory.trim() || "General",
          tags: shareTags
            .split(/[,，\s]+/)
            .map((t) => t.trim())
            .filter(Boolean),
          includeLessons: shareType === "subject",
          includePractice: true,
          isPublic: shareIsPublic,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error ?? "Failed to publish share link");
        return;
      }
      setMyShares((prev) => [
        {
          id: data.share.id,
          slug: data.share.slug,
          subjectId: data.share.subjectId,
          shareType: data.share.shareType,
          title: data.share.title,
          language: data.share.language,
          isPublic: data.share.isPublic,
          isActive: data.share.isActive,
          viewCount: data.share.viewCount ?? 0,
          cloneCount: data.share.cloneCount ?? 0,
          updatedAt: data.share.updatedAt ?? new Date().toISOString(),
        },
        ...prev,
      ]);
      setShareTags("");
    } finally {
      setCreatingShare(false);
    }
  }

  async function handleRefreshShare(id: string) {
    await fetch(`/api/shares/${id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ refreshSnapshot: true }),
    });
    router.refresh();
  }

  async function handleDeleteShare(id: string) {
    const res = await fetch(`/api/shares/${id}`, { method: "DELETE" });
    if (res.ok) {
      setMyShares((prev) => prev.filter((s) => s.id !== id));
    }
  }

  async function handleCopyShareUrl(slug: string) {
    const url = `${window.location.origin}/share/${slug}`;
    try {
      await navigator.clipboard.writeText(url);
      setCopiedSlug(slug);
      setTimeout(() => setCopiedSlug(null), 2000);
    } catch {
      // ignore
    }
  }

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <div className="type-mono-eyebrow mb-1">COMMUNITY TEMPLATES &amp; READ-ONLY SHARING</div>
          <h1 className="type-heading-lg m-0">{isZh ? "社区模板与共享中心" : "Templates & Sharing"}</h1>
          <p className="mt-1.5 text-[14px] text-[var(--color-body)]">
            {isZh
              ? "一键导入内置精选课程模板、通过 URL/JSON 导入社区题包，或将你的科目/题包生成脱敏只读链接分享给他人。"
              : "Import curated community subjects & decks in one click, pull templates from JSON/URL, or publish privacy-safe read-only share links."}
          </p>
        </div>

        <label className="btn btn-secondary btn-sm cursor-pointer">
          <Upload size={14} />
          <span>
            {importingFile
              ? isZh
                ? "导入中..."
                : "Importing..."
              : isZh
                ? "导入模板文件 (.json)"
                : "Import Template (.json)"}
          </span>
          <input
            type="file"
            accept=".json,application/json"
            disabled={importingFile}
            onChange={handleImportFile}
            className="hidden"
          />
        </label>
      </div>

      {error && (
        <div className="rounded-[6px] bg-[var(--color-error-soft)] px-4 py-2.5 text-[13px] text-[var(--color-error-deep)]">
          {error}
        </div>
      )}

      {/* Import from Remote Community URL */}
      <form onSubmit={handleImportFromUrl} className="feature-card flex flex-col gap-3">
        <div className="type-mono-eyebrow">
          {isZh ? "通过远程 URL 导入社区模板（支持 SSRF 安全校验）" : "IMPORT COMMUNITY TEMPLATE FROM URL"}
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <input
            type="url"
            value={remoteUrl}
            onChange={(e) => setRemoteUrl(e.target.value)}
            placeholder="https://raw.githubusercontent.com/.../linear-algebra.evalia-template.json"
            className="input flex-1 min-w-[240px]"
          />
          <button
            type="submit"
            disabled={importingUrl || !remoteUrl.trim()}
            className="btn btn-primary btn-sm"
          >
            <Globe size={14} />
            <span>{importingUrl ? (isZh ? "拉取导入中..." : "Importing...") : isZh ? "拉取并导入" : "Fetch & Import"}</span>
          </button>
        </div>
      </form>

      {/* Filters & Community Template Gallery */}
      <section className="flex flex-col gap-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder={isZh ? "搜索模板标题、标签或领域..." : "Search templates, categories, or tags..."}
            className="input max-w-[320px]"
          />

          <div className="flex flex-wrap items-center gap-2">
            <div className="segmented-control">
              {(["all", "zh-CN", "en"] as const).map((lang) => (
                <button
                  key={lang}
                  type="button"
                  className="segmented-item"
                  data-state={langFilter === lang ? "active" : "inactive"}
                  onClick={() => setLangFilter(lang)}
                >
                  {lang === "all" ? (isZh ? "全部语言" : "All") : lang === "zh-CN" ? "中文" : "EN"}
                </button>
              ))}
            </div>

            <div className="segmented-control">
              {(["all", "subject", "deck"] as const).map((kind) => (
                <button
                  key={kind}
                  type="button"
                  className="segmented-item"
                  data-state={typeFilter === kind ? "active" : "inactive"}
                  onClick={() => setTypeFilter(kind)}
                >
                  {kind === "all"
                    ? isZh
                      ? "全部类型"
                      : "All"
                    : kind === "subject"
                      ? isZh
                        ? "完整科目"
                        : "Subjects"
                      : isZh
                        ? "题包"
                        : "Decks"}
                </button>
              ))}
            </div>
          </div>
        </div>

        <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
          {filteredTemplates.map((tpl) => (
            <div key={tpl.id} className="feature-card flex flex-col justify-between gap-4">
              <div>
                <div className="mb-2 flex flex-wrap items-center gap-1.5">
                  <span
                    className="badge-mastery"
                    data-status={tpl.shareType === "subject" ? "mastered" : "practicing"}
                  >
                    {tpl.shareType === "subject"
                      ? isZh
                        ? "科目模板"
                        : "Subject"
                      : isZh
                        ? "题包"
                        : "Deck"}
                  </span>
                  <span className="badge-mastery" data-status="unstarted">
                    {tpl.category}
                  </span>
                  <span className="badge-mastery" data-status="learning">
                    {tpl.language}
                  </span>
                </div>

                <h3 className="m-0 text-[16px] font-semibold tracking-tight text-[var(--color-ink)]">
                  {tpl.title}
                </h3>
                <p className="mt-1.5 mb-3 line-clamp-2 text-[13px] text-[var(--color-body)]">
                  {tpl.description}
                </p>

                <div className="mb-2 flex flex-wrap gap-1.5">
                  {tpl.tags.slice(0, 5).map((tag) => (
                    <span
                      key={tag}
                      className="rounded-[4px] border border-[var(--color-hairline)] bg-[var(--color-canvas)] px-1.5 py-0.5 font-mono text-[11px] text-[var(--color-mute)]"
                    >
                      #{tag}
                    </span>
                  ))}
                </div>

                <div className="flex flex-wrap items-center gap-3 font-mono text-[11px] text-[var(--color-mute)]">
                  <span>{tpl.authorName}</span>
                  <span className="inline-flex items-center gap-1">
                    <Layers size={12} /> {tpl.nodeCount} {isZh ? "节点" : "nodes"}
                  </span>
                  <span className="inline-flex items-center gap-1">
                    <CalendarClock size={12} /> {tpl.itemCount} {isZh ? "题" : "cards"}
                  </span>
                </div>
              </div>

              <div className="flex items-center justify-between gap-2 border-t border-[var(--color-hairline)] pt-3">
                {tpl.slug ? (
                  <Link
                    href={`/share/${tpl.slug}`}
                    className="btn btn-secondary btn-sm no-underline"
                  >
                    <ExternalLink size={13} />
                    <span>{isZh ? "只读预览" : "Preview"}</span>
                  </Link>
                ) : (
                  <span className="font-mono text-[11px] text-[var(--color-mute)]">
                    evalia.template.v1
                  </span>
                )}
                <button
                  type="button"
                  disabled={importingId === tpl.id}
                  onClick={() => void handleImportTemplate(tpl)}
                  className="btn btn-primary btn-sm"
                >
                  <Sparkles size={13} />
                  <span>
                    {importingId === tpl.id
                      ? isZh
                        ? "导入中..."
                        : "Importing..."
                      : isZh
                        ? "一键导入科目"
                        : "Import Template"}
                  </span>
                  <ArrowRight size={13} />
                </button>
              </div>
            </div>
          ))}
        </div>
      </section>

      {/* Publish & Manage My Read-Only Shares */}
      <section className="feature-card flex flex-col gap-4">
        <div>
          <div className="type-mono-eyebrow mb-1">MY READ-ONLY SHARE LINKS</div>
          <h2 className="type-heading-md m-0">
            {isZh ? "发布科目 / 题包只读分享" : "Publish Read-Only Subject or Deck Share"}
          </h2>
          <p className="mt-1 text-[13px] text-[var(--color-body)]">
            {isZh
              ? "分享快照自动剔除你的个人 FSRS 复习记录、错题历史与私有上传文件，接收方无需登录即可预览并一键克隆。"
              : "Snapshots automatically strip personal FSRS history, exam attempts, and private source files. Anyone with the link can browse read-only and clone."}
          </p>
        </div>

        {mySubjects.length > 0 && (
          <form onSubmit={handleCreateShare} className="grid grid-cols-1 gap-3 md:grid-cols-12">
            <div className="md:col-span-4">
              <label className="mb-1 block text-[12px] font-medium text-[var(--color-body)]">
                {isZh ? "选择科目" : "Subject"}
              </label>
              <select
                value={shareSubjectId}
                onChange={(e) => setShareSubjectId(e.target.value)}
                className="select"
              >
                {mySubjects.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.title}
                  </option>
                ))}
              </select>
            </div>

            <div className="md:col-span-2">
              <label className="mb-1 block text-[12px] font-medium text-[var(--color-body)]">
                {isZh ? "分享类型" : "Share Type"}
              </label>
              <select
                value={shareType}
                onChange={(e) => setShareType(e.target.value as "subject" | "deck")}
                className="select"
              >
                <option value="subject">{isZh ? "完整科目" : "Full Subject"}</option>
                <option value="deck">{isZh ? "纯题包 (Deck)" : "Practice Deck"}</option>
              </select>
            </div>

            <div className="md:col-span-3">
              <label className="mb-1 block text-[12px] font-medium text-[var(--color-body)]">
                {isZh ? "分类" : "Category"}
              </label>
              <input
                type="text"
                value={shareCategory}
                onChange={(e) => setShareCategory(e.target.value)}
                className="input"
              />
            </div>

            <div className="md:col-span-3">
              <label className="mb-1 block text-[12px] font-medium text-[var(--color-body)]">
                {isZh ? "标签（逗号分隔）" : "Tags (comma-separated)"}
              </label>
              <input
                type="text"
                value={shareTags}
                onChange={(e) => setShareTags(e.target.value)}
                placeholder="AI, Math, Exam"
                className="input"
              />
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3 md:col-span-12">
              <label className="flex items-center gap-2 text-[13px] text-[var(--color-body)]">
                <input
                  type="checkbox"
                  checked={shareIsPublic}
                  onChange={(e) => setShareIsPublic(e.target.checked)}
                  className="h-4 w-4 accent-[var(--color-primary)]"
                />
                <span>
                  {isZh
                    ? "公开列出在本实例社区模板库中（取消勾选则仅持链接可访问）"
                    : "List publicly in this instance's Community Templates hub (uncheck for link-only)"}
                </span>
              </label>

              <button type="submit" disabled={creatingShare} className="btn btn-primary btn-sm">
                <Share2 size={13} />
                <span>
                  {creatingShare
                    ? isZh
                      ? "生成快照中..."
                      : "Publishing..."
                    : isZh
                      ? "生成只读分享链接"
                      : "Create Share Link"}
                </span>
              </button>
            </div>
          </form>
        )}

        {myShares.length > 0 && (
          <div className="flex flex-col gap-2 border-t border-[var(--color-hairline)] pt-4">
            {myShares.map((s) => (
              <div
                key={s.id}
                className="flex flex-wrap items-center justify-between gap-3 rounded-[8px] border border-[var(--color-hairline)] bg-[var(--color-canvas)] p-3"
              >
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <Link2 size={14} className="text-[var(--color-link)]" />
                    <Link
                      href={`/share/${s.slug}`}
                      className="font-medium text-[var(--color-ink)] no-underline hover:underline"
                    >
                      {s.title}
                    </Link>
                    <span className="badge-mastery" data-status={s.isPublic ? "mastered" : "unstarted"}>
                      {s.isPublic ? (isZh ? "公开" : "Public") : isZh ? "仅链接" : "Unlisted"}
                    </span>
                  </div>
                  <div className="mt-1 font-mono text-[11px] text-[var(--color-mute)]">
                    /share/{s.slug} · {s.viewCount} views · {s.cloneCount} clones
                  </div>
                </div>

                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => void handleCopyShareUrl(s.slug)}
                    className="btn btn-secondary btn-sm"
                  >
                    <Copy size={12} />
                    <span>{copiedSlug === s.slug ? (isZh ? "已复制" : "Copied") : isZh ? "复制" : "Copy"}</span>
                  </button>
                  {s.subjectId && (
                    <button
                      type="button"
                      onClick={() => void handleRefreshShare(s.id)}
                      className="btn btn-secondary btn-sm"
                      title={isZh ? "从当前科目刷新快照" : "Refresh snapshot from subject"}
                    >
                      <RefreshCw size={12} />
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => void handleDeleteShare(s.id)}
                    className="btn btn-danger btn-sm !px-2"
                    aria-label="Revoke share link"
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
