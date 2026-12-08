import { extractText, getDocumentProxy, renderPageAsImage } from "unpdf";
import { MarkdownParser } from "./builtin.ts";
import { assertSafeExternalUrl } from "./ssrf.ts";
import type { DocumentParser, ParsedDocument, ParsedSection, ParserInput } from "./types.ts";

// =============================================================================
// 1. Multimodal Vision LLM Parser (Scanned PDFs, Complex Formulas & Images)
// =============================================================================

export interface VisionTranscribeInput {
  buffer: Buffer;
  mimeType: string;
  pageNumber?: number;
  totalPages?: number;
  filename?: string;
  existingText?: string;
  language?: string;
}

export type VisionTranscriber = (input: VisionTranscribeInput) => Promise<string>;

export interface MultimodalVisionPdfParserOptions {
  transcribe: VisionTranscriber;
  maxPages?: number;
  onlyLowTextPages?: boolean;
  minCharsForTextPage?: number;
  renderScale?: number;
}

function detectImageMime(filename?: string, explicitMime?: string): string | null {
  if (explicitMime?.startsWith("image/")) {
    return explicitMime.split(";")[0]!.trim().toLowerCase();
  }
  const lower = (filename ?? "").toLowerCase();
  if (lower.endsWith(".png")) return "image/png";
  if (lower.endsWith(".jpg") || lower.endsWith(".jpeg")) return "image/jpeg";
  if (lower.endsWith(".webp")) return "image/webp";
  return null;
}

export class MultimodalVisionPdfParser implements DocumentParser {
  readonly id = "vision-pdf";
  readonly supportedMimeTypes = [
    "application/pdf",
    "image/png",
    "image/jpeg",
    "image/webp",
  ];

  private readonly transcribe: VisionTranscriber;
  private readonly maxPages: number;
  private readonly onlyLowTextPages: boolean;
  private readonly minCharsForTextPage: number;
  private readonly renderScale: number;

  constructor(options: MultimodalVisionPdfParserOptions) {
    this.transcribe = options.transcribe;
    this.maxPages = Math.max(1, Math.min(50, options.maxPages ?? 20));
    this.onlyLowTextPages = options.onlyLowTextPages ?? false;
    this.minCharsForTextPage = options.minCharsForTextPage ?? 120;
    this.renderScale = options.renderScale ?? 1.5;
  }

  async parse(input: ParserInput): Promise<ParsedDocument> {
    if (!input.buffer) {
      throw new Error("MultimodalVisionPdfParser requires an input buffer");
    }

    const language =
      typeof input.options?.language === "string" ? input.options.language : undefined;
    const explicitMime =
      typeof input.options?.mimeType === "string" ? input.options.mimeType : undefined;
    const imageMime = detectImageMime(input.filename, explicitMime);

    // Direct image upload (screenshot / scanned page / handwritten formula)
    if (imageMime) {
      const transcribed = (
        await this.transcribe({
          buffer: input.buffer,
          mimeType: imageMime,
          pageNumber: 1,
          totalPages: 1,
          filename: input.filename,
          language,
        })
      ).trim();

      return {
        title: input.filename,
        pageCount: 1,
        sections: transcribed ? [{ content: transcribed, pageNumber: 1 }] : [],
      };
    }

    // PDF document: inspect embedded text & page count first
    let totalPages = 1;
    let extractedPages: string[] = [];
    let pdfProxy: Awaited<ReturnType<typeof getDocumentProxy>> | null = null;

    try {
      pdfProxy = await getDocumentProxy(new Uint8Array(input.buffer));
      const extracted = await extractText(pdfProxy, { mergePages: false });
      totalPages = extracted.totalPages || 1;
      extractedPages = Array.isArray(extracted.text) ? extracted.text : [String(extracted.text)];
    } catch {
      // If unpdf cannot open a malformed/encrypted PDF, try direct multimodal PDF transcription
      const wholeDocText = (
        await this.transcribe({
          buffer: input.buffer,
          mimeType: "application/pdf",
          filename: input.filename,
          language,
        })
      ).trim();
      return {
        title: input.filename,
        pageCount: 1,
        sections: wholeDocText ? [{ content: wholeDocText, pageNumber: 1 }] : [],
      };
    }

    const pagesToProcess = Math.min(totalPages, this.maxPages);
    const sections: ParsedSection[] = [];
    let canvasRenderingAvailable = true;

    for (let pageNumber = 1; pageNumber <= pagesToProcess; pageNumber++) {
      const baselineText = (extractedPages[pageNumber - 1] ?? "").trim();
      if (this.onlyLowTextPages && baselineText.length >= this.minCharsForTextPage) {
        sections.push({
          content: baselineText,
          pageNumber,
        });
        continue;
      }

      if (canvasRenderingAvailable && pdfProxy) {
        try {
          const rendered = await renderPageAsImage(pdfProxy, pageNumber, {
            scale: this.renderScale,
            // Optional peer: install @napi-rs/canvas to enable page rendering for vision OCR.
            canvasImport: async () => {
              const modName = "@napi-rs/canvas";
              return (await import(/* webpackIgnore: true */ modName)) as never;
            },
          });
          const pngBuffer = Buffer.from(rendered);
          const md = (
            await this.transcribe({
              buffer: pngBuffer,
              mimeType: "image/png",
              pageNumber,
              totalPages,
              filename: input.filename,
              existingText: baselineText || undefined,
              language,
            })
          ).trim();

          if (md) {
            sections.push({ content: md, pageNumber });
            continue;
          }
        } catch {
          canvasRenderingAvailable = false;
        }
      }

      // If canvas rendering isn't available in this environment, send the whole PDF directly once
      if (!canvasRenderingAvailable) {
        const directMarkdown = (
          await this.transcribe({
            buffer: input.buffer,
            mimeType: "application/pdf",
            pageNumber: 1,
            totalPages,
            filename: input.filename,
            existingText: extractedPages.join("\n\n").slice(0, 6000) || undefined,
            language,
          })
        ).trim();

        if (directMarkdown) {
          const splitByPageMarker = directMarkdown
            .split(/(?:^|\n)---\s*Page\s+(\d+)\s*---(?:\n|$)/i)
            .filter(Boolean);

          if (splitByPageMarker.length > 2) {
            for (let i = 0; i < splitByPageMarker.length; i += 2) {
              const maybePage = Number(splitByPageMarker[i]);
              const body = (splitByPageMarker[i + 1] ?? splitByPageMarker[i] ?? "").trim();
              if (body) {
                sections.push({
                  content: body,
                  pageNumber: Number.isFinite(maybePage) && maybePage > 0 ? maybePage : 1,
                });
              }
            }
          } else {
            const mdParsed = await new MarkdownParser().parse({
              text: directMarkdown,
              filename: input.filename,
            });
            sections.push(
              ...mdParsed.sections.map((s, idx) => ({
                ...s,
                pageNumber: s.pageNumber ?? Math.min(totalPages, idx + 1),
              })),
            );
          }
        } else if (baselineText) {
          sections.push({ content: baselineText, pageNumber });
        }
        break;
      }
    }

    // Append remaining pages' text if document exceeded maxPages
    for (let pageNumber = pagesToProcess + 1; pageNumber <= totalPages; pageNumber++) {
      const restText = (extractedPages[pageNumber - 1] ?? "").trim();
      if (restText) {
        sections.push({ content: restText, pageNumber });
      }
    }

    return {
      title: input.filename,
      pageCount: totalPages,
      sections,
    };
  }
}

// =============================================================================
// 2. External HTTP Document Parser Plugin (Docling / MinerU / Generic HTTP)
// =============================================================================

export type ExternalHttpParserPreset = "docling" | "mineru" | "generic";

export interface ExternalHttpParserConfig {
  id?: string;
  preset: ExternalHttpParserPreset;
  endpoint: string;
  apiKey?: string | null;
  timeoutMs?: number;
  allowPrivateNetwork?: boolean;
  extraHeaders?: Record<string, string>;
}

function buildPresetUrl(endpoint: string, preset: ExternalHttpParserPreset): string {
  const clean = endpoint.trim().replace(/\/+$/, "");
  if (preset === "docling") {
    if (clean.endsWith("/convert/file") || clean.endsWith("/convert/source")) {
      return clean;
    }
    return `${clean}/v1/convert/file`;
  }
  if (preset === "mineru") {
    if (clean.endsWith("/file_parse") || clean.endsWith("/parse")) {
      return clean;
    }
    return `${clean}/file_parse`;
  }
  return clean;
}

export async function parseExternalParserResponse(params: {
  bodyText: string;
  contentType: string;
  preset: ExternalHttpParserPreset;
  fallbackTitle?: string;
}): Promise<ParsedDocument> {
  const { bodyText, contentType, fallbackTitle } = params;
  const trimmed = bodyText.trim();
  if (!trimmed) {
    return { title: fallbackTitle, sections: [] };
  }

  const isJson =
    contentType.includes("application/json") ||
    trimmed.startsWith("{") ||
    trimmed.startsWith("[");

  if (!isJson) {
    return new MarkdownParser().parse({ text: trimmed, filename: fallbackTitle });
  }

  let data: Record<string, unknown>;
  try {
    data = JSON.parse(trimmed) as Record<string, unknown>;
  } catch {
    return new MarkdownParser().parse({ text: trimmed, filename: fallbackTitle });
  }

  // Direct sections array (generic HTTP plugin contract)
  if (Array.isArray(data.sections)) {
    const sections: ParsedSection[] = data.sections
      .filter((s): s is Record<string, unknown> => Boolean(s && typeof s === "object"))
      .map((s) => ({
        content: String(s.content ?? s.text ?? "").trim(),
        pageNumber: typeof s.pageNumber === "number" ? s.pageNumber : undefined,
        headingPath: Array.isArray(s.headingPath) ? s.headingPath.map(String) : undefined,
      }))
      .filter((s) => s.content.length > 0);
    return {
      title: typeof data.title === "string" ? data.title : fallbackTitle,
      pageCount: typeof data.pageCount === "number" ? data.pageCount : undefined,
      sections,
    };
  }

  // Page array contract
  if (Array.isArray(data.pages)) {
    const sections: ParsedSection[] = data.pages
      .map((p, idx) => {
        if (typeof p === "string") {
          return { content: p.trim(), pageNumber: idx + 1 };
        }
        if (p && typeof p === "object") {
          const obj = p as Record<string, unknown>;
          return {
            content: String(obj.markdown ?? obj.md_content ?? obj.content ?? obj.text ?? "").trim(),
            pageNumber:
              typeof obj.pageNumber === "number"
                ? obj.pageNumber
                : typeof obj.page_no === "number"
                  ? obj.page_no
                  : idx + 1,
          };
        }
        return { content: "", pageNumber: idx + 1 };
      })
      .filter((s) => s.content.length > 0);

    return {
      title: typeof data.title === "string" ? data.title : fallbackTitle,
      pageCount: sections.length || undefined,
      sections,
    };
  }

  // Docling Serve response shape: { document: { filename, md_content, text_content } }
  const docObj =
    data.document && typeof data.document === "object"
      ? (data.document as Record<string, unknown>)
      : null;
  if (docObj) {
    const mdContent =
      typeof docObj.md_content === "string"
        ? docObj.md_content
        : typeof docObj.text_content === "string"
          ? docObj.text_content
          : "";
    if (mdContent.trim()) {
      const parsed = await new MarkdownParser().parse({
        text: mdContent,
        filename: typeof docObj.filename === "string" ? docObj.filename : fallbackTitle,
      });
      return {
        ...parsed,
        pageCount:
          typeof docObj.num_pages === "number"
            ? docObj.num_pages
            : parsed.pageCount,
      };
    }
  }

  // MinerU HTTP response shape: { results: { [docName]: { md_content, content_list } } }
  if (data.results && typeof data.results === "object" && !Array.isArray(data.results)) {
    const firstResult = Object.values(data.results as Record<string, unknown>).find(
      (v): v is Record<string, unknown> => Boolean(v && typeof v === "object"),
    );
    if (firstResult) {
      if (Array.isArray(firstResult.content_list) && firstResult.content_list.length > 0) {
        const byPage = new Map<number, string[]>();
        for (const item of firstResult.content_list) {
          if (!item || typeof item !== "object") continue;
          const rec = item as Record<string, unknown>;
          const pageIdx = typeof rec.page_idx === "number" ? rec.page_idx + 1 : 1;
          const text = String(rec.text ?? rec.latex ?? rec.table_body ?? "").trim();
          if (text) {
            const list = byPage.get(pageIdx) ?? [];
            list.push(text);
            byPage.set(pageIdx, list);
          }
        }
        if (byPage.size > 0) {
          const sections: ParsedSection[] = [...byPage.entries()]
            .sort(([a], [b]) => a - b)
            .map(([pageNumber, parts]) => ({
              pageNumber,
              content: parts.join("\n\n"),
            }));
          return {
            title: fallbackTitle,
            pageCount: sections[sections.length - 1]?.pageNumber,
            sections,
          };
        }
      }

      if (typeof firstResult.md_content === "string" && firstResult.md_content.trim()) {
        return new MarkdownParser().parse({
          text: firstResult.md_content,
          filename: fallbackTitle,
        });
      }
    }
  }

  // Top-level markdown / md_content / text fallback
  const topMarkdown =
    (typeof data.markdown === "string" && data.markdown) ||
    (typeof data.md_content === "string" && data.md_content) ||
    (typeof data.text === "string" && data.text) ||
    "";

  if (topMarkdown.trim()) {
    return new MarkdownParser().parse({
      text: topMarkdown,
      filename: typeof data.title === "string" ? data.title : fallbackTitle,
    });
  }

  return { title: fallbackTitle, sections: [] };
}

export class ExternalHttpParser implements DocumentParser {
  readonly id: string;
  readonly supportedMimeTypes = [
    "application/pdf",
    "image/png",
    "image/jpeg",
    "image/webp",
    "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
    "text/html",
  ];

  private readonly config: ExternalHttpParserConfig;

  constructor(config: ExternalHttpParserConfig) {
    if (!config.endpoint?.trim()) {
      throw new Error("ExternalHttpParser requires an endpoint URL");
    }
    this.config = config;
    this.id = config.id ?? `external-${config.preset}`;
  }

  private async validateTargetUrl(rawUrl: string): Promise<URL> {
    if (!this.config.allowPrivateNetwork) {
      return assertSafeExternalUrl(rawUrl);
    }
    const parsed = new URL(rawUrl);
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
      throw new Error("External parser endpoint must use http or https");
    }
    return parsed;
  }

  async parse(input: ParserInput): Promise<ParsedDocument> {
    if (!input.buffer) {
      throw new Error("ExternalHttpParser requires an input buffer");
    }

    const targetUrl = await this.validateTargetUrl(
      buildPresetUrl(this.config.endpoint, this.config.preset),
    );

    const filename = input.filename || "document.pdf";
    const mimeType =
      (typeof input.options?.mimeType === "string" && input.options.mimeType) ||
      (filename.toLowerCase().endsWith(".pdf") ? "application/pdf" : "application/octet-stream");

    const form = new FormData();
    const blob = new Blob([new Uint8Array(input.buffer)], { type: mimeType });

    if (this.config.preset === "docling") {
      form.append("files", blob, filename);
      form.append("to_formats", "md");
    } else if (this.config.preset === "mineru") {
      form.append("files", blob, filename);
      form.append("return_md", "true");
      form.append("return_content_list", "true");
    } else {
      form.append("file", blob, filename);
    }

    const headers: Record<string, string> = {
      Accept: "application/json, text/markdown, text/plain",
      ...(this.config.extraHeaders ?? {}),
    };
    if (this.config.apiKey?.trim()) {
      headers.Authorization = `Bearer ${this.config.apiKey.trim()}`;
    }

    const response = await fetch(targetUrl.toString(), {
      method: "POST",
      headers,
      body: form,
      redirect: "error",
      signal: AbortSignal.timeout(this.config.timeoutMs ?? 120_000),
    });

    const bodyText = await response.text();
    if (!response.ok) {
      throw new Error(
        `External ${this.config.preset} parser failed (${response.status}): ${bodyText.slice(0, 300)}`,
      );
    }

    return parseExternalParserResponse({
      bodyText,
      contentType: response.headers.get("content-type") ?? "",
      preset: this.config.preset,
      fallbackTitle: input.filename,
    });
  }

  async testConnection(): Promise<{ ok: boolean; status: number; message: string; latencyMs: number }> {
    const start = Date.now();
    try {
      const base = this.config.endpoint.trim().replace(/\/+$/, "");
      const probePath =
        this.config.preset === "docling"
          ? `${base}/health`
          : this.config.preset === "mineru"
            ? `${base}/docs`
            : base;
      const targetUrl = await this.validateTargetUrl(probePath);
      const headers: Record<string, string> = {};
      if (this.config.apiKey?.trim()) {
        headers.Authorization = `Bearer ${this.config.apiKey.trim()}`;
      }
      const res = await fetch(targetUrl.toString(), {
        method: "GET",
        headers,
        redirect: "manual",
        signal: AbortSignal.timeout(8_000),
      });
      return {
        ok: res.status < 500,
        status: res.status,
        message: `HTTP ${res.status} from ${targetUrl.toString()}`,
        latencyMs: Date.now() - start,
      };
    } catch (err) {
      return {
        ok: false,
        status: 0,
        message: err instanceof Error ? err.message : String(err),
        latencyMs: Date.now() - start,
      };
    }
  }
}
