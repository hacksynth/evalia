export interface RawShareIntentFile {
  path?: string | null;
  fileName?: string | null;
  mimeType?: string | null;
  size?: number | null;
}

export interface RawShareIntentPayload {
  text?: string | null;
  webUrl?: string | null;
  type?: string | null;
  files?: RawShareIntentFile[] | null;
}

export type CapturedSharePayload =
  | {
      kind: "url";
      url: string;
      title?: string;
    }
  | {
      kind: "text";
      text: string;
      title?: string;
    }
  | {
      kind: "file";
      uri: string;
      name: string;
      mimeType: string;
      isImage: boolean;
    };

const URL_ONLY_REGEX = /^https?:\/\/[^\s]+$/i;
const URL_EXTRACT_REGEX = /(https?:\/\/[^\s]+)/i;

function inferMimeTypeFromName(name: string): string {
  const lower = name.toLowerCase();
  if (lower.endsWith(".pdf")) return "application/pdf";
  if (lower.endsWith(".md") || lower.endsWith(".markdown")) return "text/markdown";
  if (lower.endsWith(".txt")) return "text/plain";
  if (lower.endsWith(".png")) return "image/png";
  if (lower.endsWith(".jpg") || lower.endsWith(".jpeg")) return "image/jpeg";
  if (lower.endsWith(".webp")) return "image/webp";
  return "application/octet-stream";
}

function extractFilenameFromUri(uri: string, fallback: string): string {
  const clean = uri.split("?")[0] ?? uri;
  const segments = clean.split("/");
  const last = segments[segments.length - 1]?.trim();
  return last && last.length > 0 ? decodeURIComponent(last) : fallback;
}

/**
 * Normalizes iOS Share Extension / Android Share Intent payloads into a unified
 * capture payload ready for Evalia's Capture screen.
 */
export function normalizeIncomingShare(
  raw: RawShareIntentPayload | null | undefined,
): CapturedSharePayload | null {
  if (!raw) return null;

  // 1. Prefer shared files (PDF, image, Markdown, TXT)
  const firstFile = raw.files?.find((file) => Boolean(file?.path));
  if (firstFile?.path) {
    const rawPath = firstFile.path.trim();
    const uri =
      rawPath.startsWith("file://") ||
      rawPath.startsWith("content://") ||
      rawPath.startsWith("ph://")
        ? rawPath
        : `file://${rawPath}`;
    const name = firstFile.fileName?.trim() || extractFilenameFromUri(uri, "shared-file");
    const mimeType = firstFile.mimeType?.trim() || inferMimeTypeFromName(name);
    const isImage = mimeType.startsWith("image/");
    return {
      kind: "file",
      uri,
      name,
      mimeType,
      isImage,
    };
  }

  // 2. Explicit webUrl from iOS/Android share sheet
  const webUrl = raw.webUrl?.trim();
  if (webUrl && URL_ONLY_REGEX.test(webUrl)) {
    const textHint = raw.text?.trim();
    const title =
      textHint && textHint !== webUrl && !URL_ONLY_REGEX.test(textHint)
        ? textHint.slice(0, 120)
        : undefined;
    return { kind: "url", url: webUrl, title };
  }

  // 3. Shared text — detect whether it's a single URL or notes/excerpt
  const text = raw.text?.trim();
  if (text) {
    if (URL_ONLY_REGEX.test(text)) {
      return { kind: "url", url: text };
    }
    const embeddedUrlMatch = text.match(URL_EXTRACT_REGEX);
    if (embeddedUrlMatch && text.length < 240 && text.split("\n").length <= 2) {
      const extractedUrl = embeddedUrlMatch[1]!;
      const remainder = text.replace(extractedUrl, "").trim().replace(/^[-–—:|]+|[-–—:|]+$/g, "").trim();
      return {
        kind: "url",
        url: extractedUrl,
        title: remainder.length > 0 ? remainder.slice(0, 120) : undefined,
      };
    }
    return {
      kind: "text",
      text,
    };
  }

  return null;
}
