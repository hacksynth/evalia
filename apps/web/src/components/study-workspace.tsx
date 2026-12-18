"use client";

import type { SourceCitation } from "@evalia/db";
import {
  ArrowLeft,
  ArrowUpDown,
  BarChart3,
  BookOpen,
  CalendarClock,
  Check,
  Download,
  Edit3,
  FileCheck2,
  FileText,
  Globe,
  MessageSquare,
  PanelRightClose,
  PanelRightOpen,
  Plus,
  Send,
  Share2,
  Sparkles,
  Trash2,
  Upload,
  X,
} from "lucide-react";
import Link from "next/link";
import { useLocale } from "next-intl";
import { useCallback, useEffect, useMemo, useState } from "react";
import { MarkdownRenderer } from "@/components/markdown-renderer";
import { pollJob } from "@/lib/poll-job";
import { Select } from "@/components/select";

export interface StudyNode {
  id: string;
  subjectId: string;
  parentId: string | null;
  orderIndex: number;
  depth: number;
  title: string;
  summary: string | null;
  learningObjectives: string[];
  lessonMarkdown: string | null;
  lessonStatus: "empty" | "generating" | "ready";
  sourceCitations: SourceCitation[];
  masteryScore: number;
  masteryStatus: "unstarted" | "learning" | "practicing" | "mastered" | "at_risk";
}

export interface StudySource {
  id: string;
  sourceType: "pdf" | "markdown" | "txt" | "url" | "image";
  title: string;
  parserId?: string | null;
  parseStatus: "pending" | "processing" | "ready" | "failed";
  parseError: string | null;
  pageCount: number | null;
}

interface TutorMsg {
  id: string;
  role: "user" | "assistant" | "system";
  content: string;
  selectedExcerpt?: string | null;
  citations?: SourceCitation[];
}

interface StudyWorkspaceProps {
  subject: {
    id: string;
    title: string;
    description: string | null;
    goalPrompt: string | null;
    language: "en" | "zh-CN";
  };
  initialNodes: StudyNode[];
  initialSources: StudySource[];
  initialNodeId?: string;
}

function flattenOrderedTree(nodes: StudyNode[]): StudyNode[] {
  const byParent = new Map<string | null, StudyNode[]>();
  for (const n of nodes) {
    const arr = byParent.get(n.parentId) ?? [];
    arr.push(n);
    byParent.set(n.parentId, arr);
  }
  for (const arr of byParent.values()) {
    arr.sort((a, b) => a.orderIndex - b.orderIndex);
  }

  const out: StudyNode[] = [];
  function walk(parentId: string | null) {
    for (const child of byParent.get(parentId) ?? []) {
      out.push(child);
      walk(child.id);
    }
  }
  walk(null);
  return out.length === nodes.length ? out : nodes;
}

export function StudyWorkspace({
  subject,
  initialNodes,
  initialSources,
  initialNodeId,
}: StudyWorkspaceProps) {
  const locale = useLocale();
  const isZh = locale === "zh-CN";

  const [nodes, setNodes] = useState<StudyNode[]>(initialNodes);
  const [sources, setSources] = useState<StudySource[]>(initialSources);
  const orderedNodes = useMemo(() => flattenOrderedTree(nodes), [nodes]);

  const [selectedNodeId, setSelectedNodeId] = useState<string | null>(
    initialNodeId && initialNodes.some((n) => n.id === initialNodeId)
      ? initialNodeId
      : (orderedNodes[0]?.id ?? null),
  );
  const selectedNode = useMemo(
    () => nodes.find((n) => n.id === selectedNodeId) ?? null,
    [nodes, selectedNodeId],
  );

  const [leftTab, setLeftTab] = useState<"tree" | "sources">("tree");
  const [tutorOpen, setTutorOpen] = useState(true);

  // Concept Tree operations
  const [newNodeTitle, setNewNodeTitle] = useState("");
  const [generatingTree, setGeneratingTree] = useState(false);
  const [confirmingTreeReplace, setConfirmingTreeReplace] = useState(false);

  // Source ingestion
  const [urlInput, setUrlInput] = useState("");
  const [parserMode, setParserMode] = useState<
    "auto" | "builtin-pdf" | "vision-pdf" | "external-http"
  >("auto");
  const [uploadingSource, setUploadingSource] = useState(false);

  // Data Interop modal (Anki / Markdown / JSON / Full Subject Backup)
  const [interopOpen, setInteropOpen] = useState(false);
  const [importingBank, setImportingBank] = useState(false);
  const [importIntoSelectedNode, setImportIntoSelectedNode] = useState(false);

  // Lesson operations
  const [generatingLessonNodeId, setGeneratingLessonNodeId] = useState<string | null>(null);
  const [streamingLesson, setStreamingLesson] = useState<{ nodeId: string; text: string } | null>(
    null,
  );
  const [editingLesson, setEditingLesson] = useState(false);
  const [lessonDraft, setLessonDraft] = useState("");
  const [savingLesson, setSavingLesson] = useState(false);
  const [generatingPractice, setGeneratingPractice] = useState(false);

  // Streaming output belongs to the node that started it, so switching nodes mid-generation
  // never hides the lesson already stored on the newly selected node.
  const activeStreamingLesson =
    streamingLesson && streamingLesson.nodeId === selectedNodeId ? streamingLesson : null;
  const generatingLesson = generatingLessonNodeId !== null;
  const generatingSelectedLesson = generatingLessonNodeId === selectedNodeId;

  // Highlight selection for Tutor
  const [quotedExcerpt, setQuotedExcerpt] = useState<string>("");

  // AI Tutor
  const [tutorMode, setTutorMode] = useState<"socratic" | "feynman" | "qa">("socratic");
  const [tutorMessages, setTutorMessages] = useState<TutorMsg[]>([]);
  const [tutorInput, setTutorInput] = useState("");
  const [sendingTutor, setSendingTutor] = useState(false);
  const [convertingMsgId, setConvertingMsgId] = useState<string | null>(null);
  const [sharingSubject, setSharingSubject] = useState(false);

  async function handleQuickShareSubject() {
    if (sharingSubject) return;
    setSharingSubject(true);
    try {
      const res = await fetch("/api/shares", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          subjectId: subject.id,
          shareType: "subject",
          includeLessons: true,
          includePractice: true,
          isPublic: true,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        notify(data.error ?? "Failed to create share link", "error");
        return;
      }
      const shareUrl = `${window.location.origin}/share/${data.share.slug}`;
      try {
        await navigator.clipboard.writeText(shareUrl);
      } catch {
        // clipboard may be blocked in non-HTTPS contexts
      }
      notify(
        isZh
          ? `已生成只读分享链接并复制：${shareUrl}`
          : `Read-only share link copied: ${shareUrl}`,
      );
    } finally {
      setSharingSubject(false);
    }
  }

  const [feedbackBanner, setFeedbackBanner] = useState<{
    type: "info" | "error";
    text: string;
  } | null>(null);

  const notify = (text: string, type: "info" | "error" = "info") => {
    setFeedbackBanner({ type, text });
    if (type === "info") {
      setTimeout(() => setFeedbackBanner((prev) => (prev?.text === text ? null : prev)), 4000);
    }
  };

  /** Re-reads the subject so sources and nodes reflect work a background job finished. */
  async function refreshSubject() {
    const res = await fetch(`/api/subjects/${subject.id}`, { cache: "no-store" });
    if (!res.ok) return null;
    return (await res.json()) as { sources?: StudySource[]; nodes?: typeof nodes };
  }

  /** Polls a background parse job and swaps the finished source into the list. */
  async function followSourceJob(jobId: string, sourceId: string, title: string) {
    const job = await pollJob(jobId, {
      onUpdate: (update) =>
        setSources((prev) =>
          prev.map((src) =>
            src.id === sourceId && src.parseStatus !== "ready" && src.parseStatus !== "failed"
              ? { ...src, parseStatus: update.status === "queued" ? "pending" : "processing" }
              : src,
          ),
        ),
    });
    const fresh = (await refreshSubject())?.sources?.find((src) => src.id === sourceId);
    if (fresh) {
      setSources((prev) => prev.map((src) => (src.id === sourceId ? fresh : src)));
    }
    if (job?.status === "completed") {
      notify(
        isZh
          ? `已解析 ${fresh?.title ?? title}（${job.result?.chunkCount ?? 0} 切片，${job.result?.embeddedCount ?? 0} 向量化）`
          : `Parsed ${fresh?.title ?? title} (${job.result?.chunkCount ?? 0} chunks, ${job.result?.embeddedCount ?? 0} embedded)`,
      );
    } else if (job?.status === "failed") {
      notify(job.errorMessage ?? (isZh ? "解析失败" : "Parsing failed"), "error");
    }
  }

  function handleGenerateTree() {
    if (nodes.length > 0) {
      setConfirmingTreeReplace(true);
      return;
    }
    void runGenerateTree();
  }

  async function runGenerateTree() {
    setConfirmingTreeReplace(false);
    setGeneratingTree(true);
    setFeedbackBanner(null);
    try {
      // Regenerating always replaces the tree: appending a second AI tree only duplicates nodes.
      const res = await fetch(`/api/subjects/${subject.id}/tree/generate`, {
        method: "POST",
        headers: { "Content-Type": "application/json", Prefer: "respond-async" },
        body: JSON.stringify({ replaceExisting: true }),
      });
      let data = await res.json();
      if (!res.ok) {
        notify(data.error ?? "Tree generation failed", "error");
        return;
      }
      if (res.status === 202 && data.job?.id) {
        notify(isZh ? "正在后台生成知识树…" : "Generating the concept tree in the background…");
        const job = await pollJob(data.job.id);
        if (job?.status !== "completed") {
          notify(job?.errorMessage ?? (isZh ? "知识树生成失败" : "Tree generation failed"), "error");
          return;
        }
        const fresh = await refreshSubject();
        data = { insertedCount: job.result?.insertedCount ?? 0, nodes: fresh?.nodes ?? nodes };
      }
      setNodes(data.nodes);
      if (
        data.nodes.length > 0 &&
        !data.nodes.some((n: StudyNode) => n.id === selectedNodeId)
      ) {
        setSelectedNodeId(data.nodes[0].id);
      }
      notify(
        isZh
          ? `已生成 ${data.insertedCount} 个知识概念节点`
          : `Generated ${data.insertedCount} concept nodes`,
      );
    } finally {
      setGeneratingTree(false);
    }
  }

  async function handleAddNode(e: React.FormEvent) {
    e.preventDefault();
    if (!newNodeTitle.trim()) return;
    const res = await fetch(`/api/subjects/${subject.id}/nodes`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ title: newNodeTitle.trim(), parentId: null }),
    });
    const data = await res.json();
    if (res.ok && data.node) {
      setNodes((prev) => [...prev, data.node]);
      setSelectedNodeId(data.node.id);
      setNewNodeTitle("");
    }
  }

  async function handleUploadFile(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    setUploadingSource(true);
    setFeedbackBanner(null);
    try {
      const formData = new FormData();
      formData.append("file", file);
      formData.append("parserMode", parserMode);
      const res = await fetch(`/api/subjects/${subject.id}/sources`, {
        method: "POST",
        headers: { Prefer: "respond-async" },
        body: formData,
      });
      const data = await res.json();
      if (!res.ok) {
        notify(data.error ?? "File ingestion failed", "error");
        return;
      }
      setSources((prev) => [data.source, ...prev]);
      if (res.status === 202 && data.job?.id) {
        notify(
          isZh
            ? `${data.source.title} 已上传，正在后台解析`
            : `${data.source.title} uploaded, parsing in the background`,
        );
        void followSourceJob(data.job.id, data.source.id, data.source.title);
        return;
      }
      notify(
        isZh
          ? `已使用 ${data.parserId ?? "parser"} 解析 ${data.source.title}（${data.chunkCount} 切片，${data.embeddedCount} 向量化）`
          : `Parsed ${data.source.title} via ${data.parserId ?? "parser"} (${data.chunkCount} chunks, ${data.embeddedCount} embedded)`,
      );
    } finally {
      setUploadingSource(false);
      e.target.value = "";
    }
  }

  async function handleImportQuestionBank(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    setImportingBank(true);
    setFeedbackBanner(null);
    try {
      const formData = new FormData();
      formData.append("file", file);
      if (importIntoSelectedNode && selectedNodeId) {
        formData.append("conceptNodeId", selectedNodeId);
      }
      const res = await fetch(`/api/subjects/${subject.id}/import`, {
        method: "POST",
        body: formData,
      });
      const data = await res.json();
      if (!res.ok) {
        notify(data.error ?? "Import failed", "error");
        return;
      }
      if (Array.isArray(data.nodes)) {
        setNodes(data.nodes);
        if (!selectedNodeId && data.nodes.length > 0) {
          setSelectedNodeId(data.nodes[0].id);
        }
      }
      setInteropOpen(false);
      notify(
        isZh
          ? `已从 ${String(data.format ?? "").toUpperCase()} 导入 ${data.importedItems} 道练习卡（新建 ${data.createdNodes} 个知识节点）`
          : `Imported ${data.importedItems} cards from ${String(data.format ?? "").toUpperCase()} (${data.createdNodes} new nodes)`,
      );
    } finally {
      setImportingBank(false);
      e.target.value = "";
    }
  }

  async function handleAddUrl(e: React.FormEvent) {
    e.preventDefault();
    if (!urlInput.trim()) return;
    setUploadingSource(true);
    setFeedbackBanner(null);
    try {
      const res = await fetch(`/api/subjects/${subject.id}/sources`, {
        method: "POST",
        headers: { "Content-Type": "application/json", Prefer: "respond-async" },
        body: JSON.stringify({ url: urlInput.trim() }),
      });
      const data = await res.json();
      if (!res.ok) {
        notify(data.error ?? "URL ingestion failed", "error");
        return;
      }
      setSources((prev) => [data.source, ...prev]);
      setUrlInput("");
      if (res.status === 202 && data.job?.id) {
        notify(
          isZh ? `正在后台抓取 ${data.source.title}` : `Fetching ${data.source.title} in the background`,
        );
        void followSourceJob(data.job.id, data.source.id, data.source.title);
        return;
      }
      notify(
        isZh
          ? `已抓取网页 ${data.source.title}（${data.chunkCount} 切片）`
          : `Ingested URL ${data.source.title} (${data.chunkCount} chunks)`,
      );
    } finally {
      setUploadingSource(false);
    }
  }

  async function handleDeleteSource(sourceId: string) {
    const res = await fetch(
      `/api/subjects/${subject.id}/sources?sourceId=${encodeURIComponent(sourceId)}`,
      { method: "DELETE" },
    );
    if (res.ok) {
      setSources((prev) => prev.filter((s) => s.id !== sourceId));
    }
  }

  async function handleGenerateLesson() {
    if (!selectedNode) return;
    const nodeId = selectedNode.id;
    setGeneratingLessonNodeId(nodeId);
    setStreamingLesson({ nodeId, text: "" });
    setFeedbackBanner(null);
    try {
      const res = await fetch(`/api/nodes/${nodeId}/lesson/generate`, {
        method: "POST",
        headers: { Accept: "application/x-ndjson" },
      });
      const contentType = res.headers.get("content-type") ?? "";
      if (!res.ok || !res.body || !contentType.includes("application/x-ndjson")) {
        const data = await res.json().catch(() => ({}));
        if (!res.ok) {
          notify(data.error ?? "Lesson generation failed", "error");
          return;
        }
        if (data.node) {
          setNodes((prev) => prev.map((n) => (n.id === data.node.id ? data.node : n)));
          notify(isZh ? "结构化精讲已生成" : "Structured lesson generated");
        }
        return;
      }

      const reader = res.body.getReader();
      const decoder = new TextDecoder();
      let buffer = "";
      let text = "";
      let finished = false;
      const handleLine = (line: string) => {
        if (!line.trim()) return;
        const event = JSON.parse(line) as
          | { type: "delta"; text: string }
          | { type: "done"; node: StudyNode }
          | { type: "error"; error: string };
        if (event.type === "delta") {
          text += event.text;
          setStreamingLesson({ nodeId, text });
        } else if (event.type === "done") {
          finished = true;
          setNodes((prev) => prev.map((n) => (n.id === event.node.id ? event.node : n)));
          notify(isZh ? "结构化精讲已生成" : "Structured lesson generated");
        } else {
          finished = true;
          notify(event.error || (isZh ? "精讲生成失败" : "Lesson generation failed"), "error");
        }
      };
      while (true) {
        const { value, done } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });
        let newline = buffer.indexOf("\n");
        while (newline >= 0) {
          handleLine(buffer.slice(0, newline));
          buffer = buffer.slice(newline + 1);
          newline = buffer.indexOf("\n");
        }
      }
      buffer += decoder.decode();
      handleLine(buffer);
      if (!finished) {
        notify(
          isZh ? "精讲生成中断，请重试" : "Lesson stream ended unexpectedly, please retry",
          "error",
        );
      }
    } catch (err) {
      notify(err instanceof Error ? err.message : "Lesson generation failed", "error");
    } finally {
      setGeneratingLessonNodeId((current) => (current === nodeId ? null : current));
      setStreamingLesson((current) => (current?.nodeId === nodeId ? null : current));
    }
  }

  async function handleSaveLesson() {
    if (!selectedNode) return;
    setSavingLesson(true);
    try {
      const res = await fetch(`/api/nodes/${selectedNode.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ lessonMarkdown: lessonDraft }),
      });
      const data = await res.json();
      if (res.ok && data.node) {
        setNodes((prev) => prev.map((n) => (n.id === data.node.id ? data.node : n)));
        setEditingLesson(false);
        notify(isZh ? "讲义已保存" : "Lesson saved");
      }
    } finally {
      setSavingLesson(false);
    }
  }

  async function handleGeneratePractice() {
    if (!selectedNode) return;
    setGeneratingPractice(true);
    setFeedbackBanner(null);
    try {
      const res = await fetch(`/api/nodes/${selectedNode.id}/practice/generate`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          count: 4,
          itemTypes: ["flashcard", "single_choice", "fill_blank", "short_answer"],
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        notify(data.error ?? "Practice generation failed", "error");
        return;
      }
      notify(
        isZh
          ? `已为「${selectedNode.title}」生成 ${data.items.length} 道 FSRS 练习题`
          : `Generated ${data.items.length} FSRS practice items for "${selectedNode.title}"`,
      );
    } finally {
      setGeneratingPractice(false);
    }
  }

  function handleLessonMouseUp() {
    const sel = window.getSelection()?.toString().trim();
    if (sel && sel.length >= 6 && sel.length <= 800) {
      setQuotedExcerpt(sel);
      setTutorOpen(true);
    }
  }

  async function handleSendTutor(e: React.FormEvent) {
    e.preventDefault();
    if (!selectedNode || !tutorInput.trim()) return;
    setSendingTutor(true);
    setFeedbackBanner(null);
    try {
      const res = await fetch(`/api/nodes/${selectedNode.id}/tutor`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          message: tutorInput.trim(),
          mode: tutorMode,
          selectedExcerpt: quotedExcerpt || undefined,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        notify(data.error ?? "Tutor failed", "error");
        return;
      }
      setTutorMessages((prev) => [...prev, data.userMessage, data.assistantMessage]);
      setTutorInput("");
      setQuotedExcerpt("");
    } finally {
      setSendingTutor(false);
    }
  }

  async function handleConvertToCard(msg: TutorMsg) {
    if (!selectedNode) return;
    setConvertingMsgId(msg.id);
    try {
      const res = await fetch(`/api/nodes/${selectedNode.id}/tutor/convert-card`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          excerpt: msg.content.slice(0, 2000),
          preferredType: "short_answer",
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        notify(data.error ?? "Conversion failed", "error");
        return;
      }
      notify(
        isZh
          ? "已将此要点转为 FSRS 练习卡并加入复习队列"
          : "Converted insight into an FSRS practice card",
      );
    } finally {
      setConvertingMsgId(null);
    }
  }

  return (
    <div className="flex min-h-dvh flex-col bg-[var(--color-canvas)]">
      {/* Top Workspace Header */}
      <header className="top-header">
        <div className="flex min-w-0 items-center gap-2.5">
          <Link href="/subjects" className="btn btn-secondary btn-sm no-underline">
            <ArrowLeft size={14} />
            <span>{isZh ? "科目" : "Subjects"}</span>
          </Link>
          <span className="truncate text-[14px] font-semibold text-[var(--color-ink)]">
            {subject.title}
          </span>
        </div>

        <div className="flex items-center gap-2">
          <Link
            href={`/practice?subjectId=${subject.id}`}
            className="btn btn-secondary btn-sm no-underline"
          >
            <CalendarClock size={14} />
            <span>{isZh ? "间隔练习" : "Practice"}</span>
          </Link>
          <Link
            href={`/exams?subjectId=${subject.id}`}
            className="btn btn-secondary btn-sm no-underline"
          >
            <FileCheck2 size={14} />
            <span>{isZh ? "模拟考试" : "Exams"}</span>
          </Link>
          <button
            type="button"
            disabled={sharingSubject || nodes.length === 0}
            onClick={() => void handleQuickShareSubject()}
            className="btn btn-secondary btn-sm"
            title={isZh ? "生成只读分享链接" : "Create read-only share link"}
          >
            <Share2 size={14} />
            <span className="hidden sm:inline">
              {sharingSubject ? (isZh ? "分享中..." : "Sharing...") : isZh ? "分享" : "Share"}
            </span>
          </button>
          <Link
            href={`/analytics?subjectId=${subject.id}`}
            className="btn btn-secondary btn-sm no-underline"
          >
            <BarChart3 size={14} />
            <span>{isZh ? "统计" : "Analytics"}</span>
          </Link>
          <button
            type="button"
            onClick={() => setInteropOpen((v) => !v)}
            className="btn btn-secondary btn-sm"
          >
            <ArrowUpDown size={14} />
            <span>{isZh ? "导入/导出" : "Import/Export"}</span>
          </button>
          <button
            type="button"
            onClick={() => setTutorOpen((v) => !v)}
            className="btn btn-secondary btn-sm"
            title="Toggle AI Tutor (])"
          >
            {tutorOpen ? <PanelRightClose size={14} /> : <PanelRightOpen size={14} />}
            <span>{isZh ? "AI 导师" : "Tutor"}</span>
          </button>
        </div>
      </header>

      {feedbackBanner && (
        <div
          className={`flex items-center justify-between border-b px-4 py-2 text-[13px] ${
            feedbackBanner.type === "error"
              ? "border-[var(--color-error)] bg-[var(--color-error-soft)] text-[var(--color-error-deep)]"
              : "border-[var(--color-link)] bg-[var(--color-link-soft)] text-[var(--color-link-deep)]"
          }`}
        >
          <span>{feedbackBanner.text}</span>
          <button
            type="button"
            onClick={() => setFeedbackBanner(null)}
            className="btn btn-ghost !h-6 !w-6 !p-0"
          >
            <X size={13} />
          </button>
        </div>
      )}

      {interopOpen && (
        <div className="border-b border-[var(--color-hairline)] bg-[var(--color-canvas-elevated)] px-5 py-4">
          <div className="mx-auto flex max-w-[1160px] flex-col gap-3">
            <div className="flex items-center justify-between">
              <div>
                <div className="type-mono-eyebrow">DATA INTEROPERABILITY & BACKUP</div>
                <div className="text-[14px] font-semibold text-[var(--color-ink)]">
                  {isZh
                    ? "题库导入导出（Anki .apkg / Markdown / JSON）与整科备份迁移"
                    : "Export / Import (Anki .apkg, Markdown, JSON) & Full Subject Backup"}
                </div>
              </div>
              <button
                type="button"
                onClick={() => setInteropOpen(false)}
                className="btn btn-ghost !h-7 !w-7 !p-0"
                aria-label="Close"
              >
                <X size={14} />
              </button>
            </div>

            <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
              <div className="rounded-[8px] border border-[var(--color-hairline)] bg-[var(--color-canvas)] p-3.5">
                <div className="type-mono-eyebrow mb-2">{isZh ? "导出数据" : "EXPORT"}</div>
                <div className="flex flex-wrap gap-2">
                  <a
                    href={`/api/subjects/${subject.id}/export?format=apkg`}
                    className="btn btn-secondary btn-sm no-underline"
                  >
                    <Download size={13} />
                    <span>Anki (.apkg)</span>
                  </a>
                  <a
                    href={`/api/subjects/${subject.id}/export?format=markdown`}
                    className="btn btn-secondary btn-sm no-underline"
                  >
                    <Download size={13} />
                    <span>Markdown (.md)</span>
                  </a>
                  <a
                    href={`/api/subjects/${subject.id}/export?format=qbank-json`}
                    className="btn btn-secondary btn-sm no-underline"
                  >
                    <Download size={13} />
                    <span>{isZh ? "题库 JSON" : "QBank (.json)"}</span>
                  </a>
                  <a
                    href={`/api/subjects/${subject.id}/export?format=backup-json`}
                    className="btn btn-primary btn-sm no-underline"
                  >
                    <Download size={13} />
                    <span>{isZh ? "整科完整备份 (.json)" : "Full Backup (.json)"}</span>
                  </a>
                </div>
              </div>

              <div className="rounded-[8px] border border-[var(--color-hairline)] bg-[var(--color-canvas)] p-3.5">
                <div className="type-mono-eyebrow mb-2">
                  {isZh ? "导入题库（.apkg / .md / .json / .txt）" : "IMPORT DECK OR QUESTION BANK"}
                </div>
                <div className="flex flex-wrap items-center gap-3">
                  <label className="btn btn-primary btn-sm cursor-pointer">
                    <Upload size={13} />
                    <span>
                      {importingBank
                        ? isZh
                          ? "导入中..."
                          : "Importing..."
                        : isZh
                          ? "选择文件导入"
                          : "Choose File to Import"}
                    </span>
                    <input
                      type="file"
                      accept=".apkg,.json,.md,.markdown,.txt"
                      disabled={importingBank}
                      onChange={handleImportQuestionBank}
                      className="hidden"
                    />
                  </label>
                  {selectedNode && (
                    <label className="flex items-center gap-1.5 text-[12px] text-[var(--color-body)]">
                      <input
                        type="checkbox"
                        checked={importIntoSelectedNode}
                        onChange={(e) => setImportIntoSelectedNode(e.target.checked)}
                        className="accent-[var(--color-primary)]"
                      />
                      <span>
                        {isZh
                          ? `全部导入到当前节点「${selectedNode.title}」`
                          : `Import all into "${selectedNode.title}"`}
                      </span>
                    </label>
                  )}
                </div>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Tri-Pane Study Shell */}
      <div className="shell-study">
        {/* Left Pane: Concept Tree & Sources */}
        <aside className="concept-tree-pane">
          <div className="border-b border-[var(--color-hairline)] p-2.5">
            <div className="segmented-control w-full">
              <button
                type="button"
                className="segmented-item flex-1"
                data-state={leftTab === "tree" ? "active" : "inactive"}
                onClick={() => setLeftTab("tree")}
              >
                {isZh ? `概念树 (${nodes.length})` : `Tree (${nodes.length})`}
              </button>
              <button
                type="button"
                className="segmented-item flex-1"
                data-state={leftTab === "sources" ? "active" : "inactive"}
                onClick={() => setLeftTab("sources")}
              >
                {isZh ? `资料 (${sources.length})` : `Sources (${sources.length})`}
              </button>
            </div>
          </div>

          {leftTab === "tree" ? (
            <div className="flex flex-1 flex-col overflow-hidden p-2">
              <div className="mb-2 flex items-center gap-1.5">
                <button
                  type="button"
                  disabled={generatingTree}
                  onClick={handleGenerateTree}
                  className="btn btn-primary btn-sm flex-1"
                >
                  <Sparkles size={13} />
                  <span>
                    {generatingTree
                      ? isZh
                        ? "生成中..."
                        : "Generating..."
                      : nodes.length > 0
                        ? isZh
                          ? "AI 重新生成知识树"
                          : "AI Rebuild Tree"
                        : isZh
                          ? "AI 生成知识树"
                          : "AI Build Tree"}
                  </span>
                </button>
              </div>
              {confirmingTreeReplace && !generatingTree ? (
                <div
                  role="alertdialog"
                  aria-label={isZh ? "确认重新生成知识树" : "Confirm tree rebuild"}
                  className="mb-2 rounded-[6px] border border-[var(--color-hairline)] bg-[var(--color-canvas-elevated)] p-2.5"
                >
                  <p className="m-0 mb-2 text-[12.5px] text-[var(--color-body)]">
                    {isZh
                      ? `将删除现有 ${nodes.length} 个节点（含精讲、练习关联和掌握度），再用 AI 重新生成。`
                      : `This deletes all ${nodes.length} nodes (lessons, practice links and mastery included) and builds a new tree.`}
                  </p>
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => void runGenerateTree()}
                      className="btn btn-danger btn-sm flex-1"
                    >
                      {isZh ? "替换" : "Replace"}
                    </button>
                    <button
                      type="button"
                      onClick={() => setConfirmingTreeReplace(false)}
                      className="btn btn-secondary btn-sm flex-1"
                    >
                      {isZh ? "取消" : "Cancel"}
                    </button>
                  </div>
                </div>
              ) : null}

              <div className="flex-1 overflow-y-auto pr-0.5">
                {orderedNodes.length === 0 ? (
                  <p className="p-3 text-[12.5px] text-[var(--color-mute)]">
                    {isZh
                      ? "点击上方「AI 生成知识树」（可先在资料 Tab 上传 PDF/MD/URL），或在下方手动添加节点。"
                      : "Click AI Build Tree (or upload sources first), or add a concept node below."}
                  </p>
                ) : (
                  <div className="flex flex-col gap-0.5">
                    {orderedNodes.map((node) => (
                      <div
                        key={node.id}
                        role="button"
                        tabIndex={0}
                        onClick={() => setSelectedNodeId(node.id)}
                        onKeyDown={(e) => {
                          if (e.key === "Enter" || e.key === " ") setSelectedNodeId(node.id);
                        }}
                        className="tree-row"
                        data-active={selectedNodeId === node.id ? "true" : "false"}
                        style={{ paddingLeft: `${8 + node.depth * 14}px` }}
                      >
                        <span className="mastery-dot" data-status={node.masteryStatus} />
                        <span className="flex-1 truncate" title={node.title}>
                          {node.title}
                        </span>
                        <span className="tabular-nums font-mono text-[11px] text-[var(--color-mute)]">
                          {Math.round(node.masteryScore)}%
                        </span>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              <form
                onSubmit={handleAddNode}
                className="mt-2 flex gap-1.5 border-t border-[var(--color-hairline)] pt-2"
              >
                <input
                  type="text"
                  placeholder={isZh ? "手动添加概念..." : "Add concept..."}
                  value={newNodeTitle}
                  onChange={(e) => setNewNodeTitle(e.target.value)}
                  className="input !h-[30px] text-[12px]"
                />
                <button type="submit" className="btn btn-secondary btn-sm !px-2">
                  <Plus size={14} />
                </button>
              </form>
            </div>
          ) : (
            <div className="flex flex-1 flex-col gap-3 overflow-y-auto p-3">
              <div>
                <label className="mb-1 block font-mono text-[10px] uppercase tracking-wider text-[var(--color-mute)]">
                  {isZh ? "PDF / 图片解析引擎" : "PDF / IMAGE PARSER"}
                </label>
                <Select<"auto" | "builtin-pdf" | "vision-pdf" | "external-http">
                  value={parserMode}
                  onChange={setParserMode}
                  className="select-sm"
                  options={[
                    {
                      value: "auto",
                      label: isZh ? "自动（文本优先 / 扫描回退）" : "Auto (Text + Fallback)",
                    },
                    {
                      value: "builtin-pdf",
                      label: isZh ? "内置文本 PDF (unpdf)" : "Standard Text PDF",
                    },
                    {
                      value: "vision-pdf",
                      label: isZh ? "视觉 LLM (扫描件 + LaTeX)" : "Vision LLM (OCR + LaTeX)",
                    },
                    {
                      value: "external-http",
                      label: isZh ? "外部插件 (Docling / MinerU)" : "External (Docling / MinerU)",
                    },
                  ]}
                />
              </div>

              <label className="btn btn-primary btn-sm w-full cursor-pointer">
                <Upload size={13} />
                <span>
                  {uploadingSource
                    ? isZh
                      ? "解析中..."
                      : "Parsing..."
                    : isZh
                      ? "上传 PDF / 图片 / MD / TXT"
                      : "Upload PDF / Image / MD / TXT"}
                </span>
                <input
                  type="file"
                  accept=".pdf,.md,.mdx,.txt,.png,.jpg,.jpeg,.webp,application/pdf,text/markdown,text/plain,image/png,image/jpeg,image/webp"
                  onChange={handleUploadFile}
                  disabled={uploadingSource}
                  className="hidden"
                />
              </label>

              <form onSubmit={handleAddUrl} className="flex gap-1.5">
                <input
                  type="url"
                  placeholder="https://..."
                  value={urlInput}
                  onChange={(e) => setUrlInput(e.target.value)}
                  className="input !h-[32px] text-[12px]"
                />
                <button
                  type="submit"
                  disabled={uploadingSource}
                  className="btn btn-secondary btn-sm !px-2.5"
                >
                  <Globe size={13} />
                </button>
              </form>

              <div className="flex flex-col gap-2">
                {sources.length === 0 ? (
                  <p className="text-[12px] text-[var(--color-mute)]">
                    {isZh
                      ? "尚未导入资料。上传文档后，精讲与 AI 导师将自动绑定原文页码溯源。"
                      : "No sources yet. Uploaded files power grounded citations across lessons and tutoring."}
                  </p>
                ) : (
                  sources.map((src) => (
                    <div
                      key={src.id}
                      className="flex items-start justify-between gap-2 rounded-[6px] border border-[var(--color-hairline)] bg-[var(--color-canvas-elevated)] p-2.5"
                    >
                      <div className="min-w-0">
                        <div className="flex items-center gap-1.5 text-[12.5px] font-medium text-[var(--color-ink)]">
                          <FileText size={12} className="shrink-0" />
                          <span className="truncate">{src.title}</span>
                        </div>
                        <div className="mt-1 flex flex-wrap items-center gap-2 font-mono text-[11px] text-[var(--color-mute)]">
                          <span>{src.sourceType}</span>
                          {src.parserId ? <span>{src.parserId}</span> : null}
                          {src.pageCount ? <span>{src.pageCount}p</span> : null}
                          <span>{src.parseStatus}</span>
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() => handleDeleteSource(src.id)}
                        className="btn btn-ghost !h-6 !w-6 !p-0 text-[var(--color-mute)]"
                      >
                        <Trash2 size={12} />
                      </button>
                    </div>
                  ))
                )}
              </div>
            </div>
          )}
        </aside>

        {/* Center Pane: Lesson Canvas */}
        <main className="shell-study-canvas" onMouseUp={handleLessonMouseUp}>
          {!selectedNode ? (
            <div className="feature-card mt-12 w-full max-w-[540px] text-center">
              <div className="type-mono-eyebrow mb-2">GET STARTED</div>
              <h2 className="type-heading-md m-0">
                {isZh ? "构建本科目知识概念树" : "Build your Knowledge Concept Tree"}
              </h2>
              <p className="mt-2 text-[14px] text-[var(--color-body)]">
                {isZh
                  ? "先在左侧「资料」上传教材/笔记/网页，或直接点击「AI 生成知识树」开启学、练、考闭环。"
                  : "Upload PDF/Markdown/URL sources on the left, or click AI Build Tree to generate your study map."}
              </p>
              <button
                type="button"
                disabled={generatingTree}
                onClick={handleGenerateTree}
                className="btn btn-primary mt-4"
              >
                <Sparkles size={15} />
                <span>{isZh ? "AI 生成知识概念树" : "Generate Concept Tree"}</span>
              </button>
            </div>
          ) : (
            <div className="w-full max-w-[68ch]">
              <div className="mb-5 flex flex-wrap items-start justify-between gap-3 border-b border-[var(--color-hairline)] pb-4">
                <div>
                  <div className="mb-1.5 flex items-center gap-2">
                    <span className="badge-mastery" data-status={selectedNode.masteryStatus}>
                      <span className="mastery-dot" data-status={selectedNode.masteryStatus} />
                      <span>{Math.round(selectedNode.masteryScore)}%</span>
                    </span>
                    <span className="type-mono-eyebrow">CONCEPT NODE</span>
                  </div>
                  <h1 className="type-heading-lg m-0 !text-[26px] !leading-[34px]">
                    {selectedNode.title}
                  </h1>
                  {selectedNode.summary && (
                    <p className="mt-1.5 mb-0 text-[13.5px] text-[var(--color-body)]">
                      {selectedNode.summary}
                    </p>
                  )}
                </div>

                <div className="flex flex-wrap items-center gap-1.5">
                  <button
                    type="button"
                    disabled={generatingLesson}
                    onClick={handleGenerateLesson}
                    className="btn btn-primary btn-sm"
                  >
                    <Sparkles size={13} />
                    <span>
                      {generatingSelectedLesson
                        ? isZh
                          ? "生成中..."
                          : "Generating..."
                        : selectedNode.lessonMarkdown
                          ? isZh
                            ? "重新精讲"
                            : "Regenerate"
                          : isZh
                            ? "AI 生成精讲"
                            : "Generate Lesson"}
                    </span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      if (!editingLesson) {
                        setLessonDraft(selectedNode.lessonMarkdown ?? "");
                      }
                      setEditingLesson((v) => !v);
                    }}
                    className="btn btn-secondary btn-sm"
                  >
                    <Edit3 size={13} />
                    <span>{editingLesson ? (isZh ? "预览" : "Preview") : isZh ? "编辑" : "Edit"}</span>
                  </button>
                  <button
                    type="button"
                    disabled={generatingPractice}
                    onClick={handleGeneratePractice}
                    className="btn btn-secondary btn-sm"
                  >
                    <BookOpen size={13} />
                    <span>
                      {generatingPractice
                        ? isZh
                          ? "出题中..."
                          : "Generating..."
                        : isZh
                          ? "生成练习题"
                          : "Gen Practice"}
                    </span>
                  </button>
                  <Link
                    href={`/practice?conceptNodeId=${selectedNode.id}&includeUpcoming=true`}
                    className="btn btn-secondary btn-sm no-underline"
                  >
                    <CalendarClock size={13} />
                    <span>{isZh ? "练本节" : "Practice"}</span>
                  </Link>
                </div>
              </div>

              {editingLesson ? (
                <div className="flex flex-col gap-3">
                  <textarea
                    value={lessonDraft}
                    onChange={(e) => setLessonDraft(e.target.value)}
                    className="textarea min-h-[420px] font-mono text-[13px]"
                    placeholder={
                      isZh
                        ? "支持 Markdown 与 LaTeX 数学公式（$...$ / $$...$$）"
                        : "Markdown + LaTeX math ($...$ / $$...$$)"
                    }
                  />
                  <div className="flex justify-end gap-2">
                    <button
                      type="button"
                      onClick={() => setEditingLesson(false)}
                      className="btn btn-secondary btn-sm"
                    >
                      {isZh ? "取消" : "Cancel"}
                    </button>
                    <button
                      type="button"
                      disabled={savingLesson}
                      onClick={handleSaveLesson}
                      className="btn btn-primary btn-sm"
                    >
                      <Check size={14} />
                      <span>{savingLesson ? (isZh ? "保存中..." : "Saving...") : isZh ? "保存讲义" : "Save"}</span>
                    </button>
                  </div>
                </div>
              ) : activeStreamingLesson?.text ? (
                <div aria-live="polite">
                  <MarkdownRenderer content={activeStreamingLesson.text} />
                </div>
              ) : selectedNode.lessonMarkdown ? (
                <>
                  {activeStreamingLesson ? (
                    <div
                      aria-live="polite"
                      className="mb-4 rounded-[6px] border border-[var(--color-hairline)] bg-[var(--color-canvas-elevated)] px-3.5 py-2.5 text-[12px] text-[var(--color-mute)]"
                    >
                      {isZh
                        ? "正在检索资料并重新生成精讲，生成后将自动替换当前内容..."
                        : "Retrieving sources and regenerating the lesson; the current lesson stays visible until new content arrives..."}
                    </div>
                  ) : null}
                  <MarkdownRenderer
                    content={selectedNode.lessonMarkdown}
                    citations={selectedNode.sourceCitations}
                  />
                  <div className="mt-6 rounded-[6px] border border-[var(--color-hairline)] bg-[var(--color-canvas-elevated)] px-3.5 py-2.5 text-[12px] text-[var(--color-mute)]">
                    {isZh
                      ? "提示：在上方讲义中直接划词选中任意段落，即可自动引用到右侧 AI 导师追问。"
                      : "Tip: Highlight any text in the lesson to quote it directly into the Context AI Tutor."}
                  </div>
                </>
              ) : activeStreamingLesson ? (
                <div aria-live="polite">
                  <p className="m-0 text-[14px] text-[var(--color-mute)]">
                    {isZh ? "正在检索资料并生成精讲..." : "Retrieving sources and drafting the lesson..."}
                  </p>
                </div>
              ) : (
                <div className="feature-card text-center py-10">
                  <p className="m-0 text-[14px] text-[var(--color-body)]">
                    {isZh
                      ? "当前概念节点暂无精讲内容。点击右上角「AI 生成精讲」自动结合已导入源资料生成结构化讲义。"
                      : "No lesson content yet. Click Generate Lesson above to synthesize a grounded study guide."}
                  </p>
                </div>
              )}
            </div>
          )}
        </main>

        {/* Right Pane: Context AI Tutor Drawer */}
        {tutorOpen && (
          <aside className="tutor-drawer">
            <div className="flex items-center justify-between border-b border-[var(--color-hairline)] px-3.5 py-2.5">
              <div className="flex items-center gap-1.5 text-[13px] font-medium text-[var(--color-ink)]">
                <MessageSquare size={14} />
                <span>{isZh ? "上下文 AI 导师" : "Context Tutor"}</span>
              </div>
              <div className="segmented-control">
                {(["socratic", "feynman", "qa"] as const).map((m) => (
                  <button
                    key={m}
                    type="button"
                    className="segmented-item !h-[24px] !px-2 !text-[11px]"
                    data-state={tutorMode === m ? "active" : "inactive"}
                    onClick={() => setTutorMode(m)}
                  >
                    {m === "socratic"
                      ? isZh
                        ? "引导"
                        : "Socratic"
                      : m === "feynman"
                        ? isZh
                          ? "费曼"
                          : "Feynman"
                        : "Q&A"}
                  </button>
                ))}
              </div>
            </div>

            <div className="flex flex-1 flex-col gap-4 overflow-y-auto p-3.5">
              {tutorMessages.length === 0 ? (
                <div className="text-[13px] leading-relaxed text-[var(--color-mute)]">
                  {tutorMode === "feynman"
                    ? isZh
                      ? "费曼复述模式：尝试用你自己的话向导师解释当前概念，AI 将检查你的逻辑漏洞与隐含假设。"
                      : "Feynman mode: Explain this concept in your own words. The tutor will probe gaps and misconceptions."
                    : isZh
                      ? "围绕当前知识节点随时提问，或划词追问讲义中的难点。任意回答均可一键转为 FSRS 练习卡。"
                      : "Ask questions about the active concept or highlight text in the lesson. Any insight converts into an FSRS card in 1 click."}
                </div>
              ) : (
                tutorMessages.map((msg) =>
                  msg.role === "user" ? (
                    <div key={msg.id} className="tutor-msg-user">
                      {msg.selectedExcerpt && (
                        <div className="mb-2 border-l-2 border-[var(--color-ink)] bg-[var(--color-canvas-elevated)] px-2 py-1 text-[12px] text-[var(--color-body)]">
                          “{msg.selectedExcerpt}”
                        </div>
                      )}
                      <div>{msg.content}</div>
                    </div>
                  ) : (
                    <div key={msg.id} className="tutor-msg-assistant">
                      <MarkdownRenderer
                        content={msg.content}
                        citations={msg.citations}
                        compact
                      />
                      <div className="mt-2">
                        <button
                          type="button"
                          disabled={convertingMsgId === msg.id}
                          onClick={() => handleConvertToCard(msg)}
                          className="btn btn-secondary btn-sm !h-[26px] !text-[11.5px]"
                        >
                          <Plus size={12} />
                          <span>
                            {convertingMsgId === msg.id
                              ? isZh
                                ? "转换中..."
                                : "Converting..."
                              : isZh
                                ? "一键转为 FSRS 练习卡"
                                : "Convert to FSRS Card"}
                          </span>
                        </button>
                      </div>
                    </div>
                  ),
                )
              )}
            </div>

            <form
              onSubmit={handleSendTutor}
              className="border-t border-[var(--color-hairline)] bg-[var(--color-canvas)] p-3"
            >
              {quotedExcerpt && (
                <div className="mb-2 flex items-start justify-between gap-2 rounded-[6px] border border-[var(--color-hairline)] bg-[var(--color-canvas-elevated)] px-2.5 py-1.5 text-[11.5px] text-[var(--color-body)]">
                  <span className="line-clamp-2">“{quotedExcerpt}”</span>
                  <button
                    type="button"
                    onClick={() => setQuotedExcerpt("")}
                    className="btn btn-ghost !h-5 !w-5 !p-0"
                  >
                    <X size={11} />
                  </button>
                </div>
              )}
              <div className="flex gap-1.5">
                <input
                  type="text"
                  disabled={!selectedNode || sendingTutor}
                  value={tutorInput}
                  onChange={(e) => setTutorInput(e.target.value)}
                  placeholder={
                    tutorMode === "feynman"
                      ? isZh
                        ? "用自己的话复述这个概念..."
                        : "Explain this concept in your own words..."
                      : isZh
                        ? "输入问题或追问..."
                        : "Ask a question..."
                  }
                  className="input text-[13px]"
                />
                <button
                  type="submit"
                  disabled={!selectedNode || sendingTutor || !tutorInput.trim()}
                  className="btn btn-primary !px-3"
                >
                  <Send size={14} />
                </button>
              </div>
            </form>
          </aside>
        )}
      </div>
    </div>
  );
}
