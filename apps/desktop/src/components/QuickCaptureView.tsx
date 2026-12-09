import type {
  BackgroundJob,
  ImportSourceResponse,
  PdfParserMode,
  SubjectSummary,
} from "@evalia/sdk";
import {
  AlertTriangle,
  ArrowUpRight,
  CheckCircle2,
  FileText,
  FileUp,
  Globe,
  Loader2,
  Send,
  Settings2,
  X,
} from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import {
  getInstanceToken,
  hideQuickCaptureWindow,
  isTauriRuntime,
  openInstanceManagerWindow,
  openWorkspace,
  pickLocalFileForCapture,
  subscribeDesktopEvents,
  uploadNativeSourceFile,
} from "../lib/desktop-bridge.ts";
import { createDesktopSdkClient } from "../lib/desktop-client.ts";
import type { DesktopMessages } from "../lib/i18n.ts";
import type { DesktopStateSnapshot } from "../lib/types.ts";
import { LogoMark } from "./LogoMark.tsx";

interface QuickCaptureViewProps {
  state: DesktopStateSnapshot;
  t: DesktopMessages;
}

type CaptureMode = "url" | "text" | "file";

export function QuickCaptureView({ state, t }: QuickCaptureViewProps) {
  const activeInstance =
    state.instances.find((i) => i.id === state.activeInstanceId) ?? state.instances[0] ?? null;

  const [mode, setMode] = useState<CaptureMode>("url");
  const [subjects, setSubjects] = useState<SubjectSummary[]>([]);
  const [subjectId, setSubjectId] = useState("");
  const [loadingSubjects, setLoadingSubjects] = useState(false);
  const [authRequired, setAuthRequired] = useState(false);

  const [urlValue, setUrlValue] = useState("");
  const [textValue, setTextValue] = useState("");
  const [titleValue, setTitleValue] = useState("");
  const [parserMode, setParserMode] = useState<PdfParserMode>("auto");

  const [nativeFilePath, setNativeFilePath] = useState<string | null>(null);
  const [browserFile, setBrowserFile] = useState<File | null>(null);
  const [dragging, setDragging] = useState(false);

  const [submitting, setSubmitting] = useState(false);
  const [progress, setProgress] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<{
    subjectId: string;
    title: string;
    chunkCount: number;
  } | null>(null);

  const loadSubjects = useCallback(async () => {
    if (!activeInstance) return;
    setLoadingSubjects(true);
    setError(null);
    setAuthRequired(false);
    try {
      const token = await getInstanceToken(activeInstance.id);
      if (!token && activeInstance.authMode !== "local_single_user") {
        setAuthRequired(true);
        setSubjects([]);
        return;
      }
      const sdk = createDesktopSdkClient({
        baseUrl: activeInstance.serverUrl,
        token,
        appVersion: state.appVersion,
      });
      const list = await sdk.listSubjects();
      setSubjects(list);
      setSubjectId((prev) => (prev && list.some((s) => s.id === prev) ? prev : (list[0]?.id ?? "")));
    } catch (err) {
      const message = err instanceof Error ? err.message : "Failed to load subjects.";
      if (message.toLowerCase().includes("unauthorized") || message.includes("401")) {
        setAuthRequired(true);
      } else {
        setError(message);
      }
    } finally {
      setLoadingSubjects(false);
    }
  }, [activeInstance, state.appVersion]);

  useEffect(() => {
    void loadSubjects();
  }, [loadSubjects]);

  useEffect(() => {
    let cleanup: (() => void) | undefined;
    void subscribeDesktopEvents({
      onNativeFileDrop: (paths) => {
        if (paths[0]) {
          setMode("file");
          setNativeFilePath(paths[0]);
          setBrowserFile(null);
          setError(null);
        }
      },
    }).then((unsub) => {
      cleanup = unsub;
    });
    return () => cleanup?.();
  }, []);

  async function handleChooseNativeFile() {
    if (isTauriRuntime()) {
      const picked = await pickLocalFileForCapture();
      if (picked) {
        setNativeFilePath(picked);
        setBrowserFile(null);
        setError(null);
      }
    }
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!activeInstance || !subjectId) return;

    setError(null);
    setSuccess(null);
    setSubmitting(true);

    try {
      const token = await getInstanceToken(activeInstance.id);
      const sdk = createDesktopSdkClient({
        baseUrl: activeInstance.serverUrl,
        token,
        appVersion: state.appVersion,
      });

      const title = titleValue.trim() || undefined;
      const wait = {
        onProgress: (job: BackgroundJob) =>
          setProgress(
            job.status === "queued"
              ? null
              : `${Math.round(job.progress)}%${job.progressMessage ? ` · ${job.progressMessage}` : ""}`,
          ),
      };

      let res: ImportSourceResponse;
      if (mode === "url") {
        res = await sdk.importSource(subjectId, { url: urlValue.trim(), title }, wait);
      } else if (mode === "text") {
        res = await sdk.importSource(subjectId, { text: textValue.trim(), title }, wait);
      } else if (nativeFilePath && isTauriRuntime()) {
        const queued = await uploadNativeSourceFile({
          instanceId: activeInstance.id,
          subjectId,
          filePath: nativeFilePath,
          title,
          parserMode,
          preferAsync: true,
        });
        res = await sdk.finishSourceImport(queued, wait);
      } else if (browserFile) {
        res = await sdk.importSource(
          subjectId,
          { file: browserFile, filename: browserFile.name, title, parserMode },
          wait,
        );
      } else {
        return;
      }

      setSuccess({
        subjectId,
        title: res.source.title,
        chunkCount: res.chunkCount,
      });
      if (mode === "url") setUrlValue("");
      else if (mode === "text") setTextValue("");
      else {
        setNativeFilePath(null);
        setBrowserFile(null);
      }
      setTitleValue("");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Import failed.");
    } finally {
      setSubmitting(false);
      setProgress(null);
    }
  }

  const fileLabel = nativeFilePath
    ? nativeFilePath.split(/[\\/]/).pop() || nativeFilePath
    : browserFile?.name || null;

  const canSubmit =
    Boolean(activeInstance && subjectId) &&
    !submitting &&
    ((mode === "url" && urlValue.trim().length > 0) ||
      (mode === "text" && textValue.trim().length > 0) ||
      (mode === "file" && Boolean(nativeFilePath || browserFile)));

  return (
    <div className="shell-layout" style={{ background: "var(--color-canvas)" }}>
      <header className="topbar" style={{ height: 48, padding: "0 14px" }}>
        <div style={{ display: "flex", alignItems: "center", gap: 8, minWidth: 0 }}>
          <LogoMark size={20} />
          <strong style={{ fontSize: 13.5 }}>{t.quickCapture.title}</strong>
          {activeInstance && (
            <span
              className="badge badge-neutral"
              style={{ maxWidth: 180, overflow: "hidden", textOverflow: "ellipsis" }}
            >
              {activeInstance.name}
            </span>
          )}
        </div>

        <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
          <span className="kbd">{state.preferences.quickCaptureShortcut}</span>
          <button
            type="button"
            className="btn btn-ghost btn-icon"
            title={t.common.close}
            onClick={() => void hideQuickCaptureWindow()}
          >
            <X size={15} />
          </button>
        </div>
      </header>

      <main style={{ padding: 16, display: "flex", flexDirection: "column", gap: 14, flex: 1 }}>
        {!activeInstance || authRequired ? (
          <div className="card" style={{ padding: 20, textAlign: "center" }}>
            <p style={{ margin: "0 0 12px", color: "var(--color-body)", fontSize: 13.5 }}>
              {t.quickCapture.notAuthenticated}
            </p>
            <button
              type="button"
              className="btn btn-primary btn-sm"
              onClick={() => void openInstanceManagerWindow()}
            >
              <Settings2 size={14} />
              <span>{t.quickCapture.openManager}</span>
            </button>
          </div>
        ) : (
          <form
            onSubmit={handleSubmit}
            style={{ display: "flex", flexDirection: "column", gap: 12, flex: 1 }}
          >
            <div style={{ display: "flex", alignItems: "flex-end", gap: 10 }}>
              <div style={{ flex: 1 }}>
                <label htmlFor="qc-subject" className="field-label">
                  {t.quickCapture.targetSubject}
                </label>
                <select
                  id="qc-subject"
                  className="select"
                  value={subjectId}
                  disabled={loadingSubjects || subjects.length === 0}
                  onChange={(e) => setSubjectId(e.target.value)}
                >
                  {subjects.length === 0 ? (
                    <option value="">
                      {loadingSubjects ? t.common.loading : t.quickCapture.noSubjects}
                    </option>
                  ) : (
                    subjects.map((sub) => (
                      <option key={sub.id} value={sub.id}>
                        {sub.title}
                      </option>
                    ))
                  )}
                </select>
              </div>

              <div className="segmented" role="tablist">
                <button
                  type="button"
                  role="tab"
                  aria-selected={mode === "url"}
                  className="segmented-btn"
                  data-active={mode === "url"}
                  onClick={() => setMode("url")}
                >
                  <Globe size={13} />
                  <span>{t.quickCapture.modeUrl}</span>
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={mode === "text"}
                  className="segmented-btn"
                  data-active={mode === "text"}
                  onClick={() => setMode("text")}
                >
                  <FileText size={13} />
                  <span>{t.quickCapture.modeText}</span>
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={mode === "file"}
                  className="segmented-btn"
                  data-active={mode === "file"}
                  onClick={() => setMode("file")}
                >
                  <FileUp size={13} />
                  <span>{t.quickCapture.modeFile}</span>
                </button>
              </div>
            </div>

            <div>
              <label htmlFor="qc-title" className="field-label">
                {t.quickCapture.titleLabel}
              </label>
              <input
                id="qc-title"
                type="text"
                className="input"
                value={titleValue}
                onChange={(e) => setTitleValue(e.target.value)}
                placeholder={t.quickCapture.titlePlaceholder}
              />
            </div>

            {mode === "url" && (
              <div>
                <label htmlFor="qc-url" className="field-label">
                  {t.quickCapture.urlLabel}
                </label>
                <input
                  id="qc-url"
                  type="url"
                  required
                  className="input"
                  value={urlValue}
                  onChange={(e) => setUrlValue(e.target.value)}
                  placeholder={t.quickCapture.urlPlaceholder}
                />
              </div>
            )}

            {mode === "text" && (
              <div style={{ flex: 1, display: "flex", flexDirection: "column" }}>
                <label htmlFor="qc-text" className="field-label">
                  {t.quickCapture.textLabel}
                </label>
                <textarea
                  id="qc-text"
                  required
                  className="textarea"
                  style={{ flex: 1, minHeight: 140 }}
                  value={textValue}
                  onChange={(e) => setTextValue(e.target.value)}
                  placeholder={t.quickCapture.textPlaceholder}
                />
              </div>
            )}

            {mode === "file" && (
              <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
                <section
                  aria-label={t.quickCapture.dropTitle}
                  className="dropzone"
                  data-dragging={dragging}
                  onDragOver={(e) => {
                    e.preventDefault();
                    setDragging(true);
                  }}
                  onDragLeave={() => setDragging(false)}
                  onDrop={(e) => {
                    e.preventDefault();
                    setDragging(false);
                    const file = e.dataTransfer.files[0];
                    if (file) {
                      setBrowserFile(file);
                      setNativeFilePath(null);
                    }
                  }}
                >
                  <FileUp size={22} style={{ color: "var(--color-mute)", marginBottom: 6 }} />
                  <div style={{ fontWeight: 500, fontSize: 13.5 }}>{t.quickCapture.dropTitle}</div>
                  <div style={{ fontSize: 12, color: "var(--color-mute)", marginTop: 3 }}>
                    {t.quickCapture.dropSubtitle}
                  </div>
                  <div style={{ marginTop: 12 }}>
                    {isTauriRuntime() ? (
                      <button
                        type="button"
                        className="btn btn-secondary btn-sm"
                        onClick={() => void handleChooseNativeFile()}
                      >
                        {t.quickCapture.chooseFile}
                      </button>
                    ) : (
                      <label htmlFor="qc-file-input" className="btn btn-secondary btn-sm">
                        {t.quickCapture.chooseFile}
                        <input
                          id="qc-file-input"
                          type="file"
                          accept=".pdf,.md,.markdown,.txt,.png,.jpg,.jpeg,.webp"
                          style={{ display: "none" }}
                          onChange={(e) => {
                            const file = e.target.files?.[0] ?? null;
                            setBrowserFile(file);
                          }}
                        />
                      </label>
                    )}
                  </div>
                </section>

                {fileLabel && (
                  <div className="alert alert-info">
                    <FileText size={15} style={{ flexShrink: 0, marginTop: 1 }} />
                    <span>
                      {t.quickCapture.selectedFile}: <strong className="mono">{fileLabel}</strong>
                    </span>
                  </div>
                )}

                <div>
                  <label htmlFor="qc-parser-mode" className="field-label">
                    {t.quickCapture.parserMode}
                  </label>
                  <select
                    id="qc-parser-mode"
                    className="select"
                    value={parserMode}
                    onChange={(e) => setParserMode(e.target.value as PdfParserMode)}
                  >
                    <option value="auto">{t.quickCapture.parserAuto}</option>
                    <option value="builtin-pdf">{t.quickCapture.parserBuiltin}</option>
                    <option value="vision-pdf">{t.quickCapture.parserVision}</option>
                  </select>
                </div>
              </div>
            )}

            {error && (
              <div className="alert alert-error">
                <AlertTriangle size={15} style={{ flexShrink: 0, marginTop: 2 }} />
                <span>{error}</span>
              </div>
            )}

            {success && (
              <div
                className="alert alert-success"
                style={{ justifyContent: "space-between", alignItems: "center" }}
              >
                <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                  <CheckCircle2 size={15} />
                  <span>{t.quickCapture.successMsg(success.title, success.chunkCount)}</span>
                </div>
                <button
                  type="button"
                  className="btn btn-secondary btn-sm"
                  onClick={async () => {
                    await openWorkspace(
                      activeInstance.id,
                      `/subjects/${encodeURIComponent(success.subjectId)}`,
                    );
                    await hideQuickCaptureWindow();
                  }}
                >
                  <ArrowUpRight size={13} />
                  <span>{t.quickCapture.openSubject}</span>
                </button>
              </div>
            )}

            <div style={{ display: "flex", justifyContent: "flex-end", gap: 8, marginTop: "auto" }}>
              <button type="submit" className="btn btn-primary" disabled={!canSubmit}>
                {submitting ? <Loader2 size={14} className="spin" /> : <Send size={14} />}
                <span>
                  {submitting
                    ? progress
                      ? `${t.quickCapture.submitting} ${progress}`
                      : t.quickCapture.submitting
                    : t.quickCapture.submit}
                </span>
              </button>
            </div>
          </form>
        )}
      </main>
    </div>
  );
}
