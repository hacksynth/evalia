import {
  type ParsedOAuthCallbackUri,
  type ParsedPairingUri,
  parseOAuthCallbackUri,
  parsePairingUri,
  validateInstanceUrl,
} from "@evalia/sdk";

export type DesktopDeepLinkAction =
  | { kind: "oauth_callback"; callback: ParsedOAuthCallbackUri }
  | { kind: "pair"; pairing: ParsedPairingUri }
  | { kind: "open"; subjectId?: string; nodeId?: string; path?: string }
  | { kind: "unknown"; rawUri: string };

/**
 * Parses any `evalia://` desktop deep-link URI into a structured action:
 * - `evalia://auth/callback?code=...&state=...`
 * - `evalia://pair?server=<url>&code=<code>`
 * - `evalia://open?subject=<id>&node=<id>`
 */
export function parseDesktopDeepLink(rawUri: string): DesktopDeepLinkAction {
  const trimmed = rawUri.trim();
  const oauth = parseOAuthCallbackUri(trimmed);
  if (oauth) {
    return { kind: "oauth_callback", callback: oauth };
  }

  const pairing = parsePairingUri(trimmed);
  if (pairing) {
    return { kind: "pair", pairing };
  }

  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol === "evalia:" && parsed.hostname === "open") {
      const subjectId = parsed.searchParams.get("subject")?.trim() || undefined;
      const nodeId = parsed.searchParams.get("node")?.trim() || undefined;
      const rawPath = parsed.searchParams.get("path")?.trim() || undefined;
      const safePath = rawPath?.startsWith("/") && !rawPath.startsWith("//") ? rawPath : undefined;
      return {
        kind: "open",
        subjectId,
        nodeId,
        path: safePath,
      };
    }
  } catch {
    // fall through
  }

  return { kind: "unknown", rawUri: trimmed };
}

/**
 * Resolves a deep-link `open` target into a relative path on the Evalia web instance.
 */
export function resolveOpenTargetPath(target: {
  subjectId?: string;
  nodeId?: string;
  path?: string;
}): string {
  if (target.subjectId) {
    const base = `/subjects/${encodeURIComponent(target.subjectId)}`;
    if (target.nodeId) {
      return `${base}?node=${encodeURIComponent(target.nodeId)}`;
    }
    return base;
  }
  if (target.path?.startsWith("/") && !target.path.startsWith("//")) {
    return target.path;
  }
  return "/";
}

/**
 * Normalizes a manual 6-char pairing code OR extracts `{ serverUrl, code }` if the user
 * pasted an entire `evalia://pair?server=...&code=...` URI into the pairing field.
 */
export function parsePairingInput(
  rawInput: string,
  fallbackServerUrl?: string,
): { ok: true; serverUrl: string; code: string; insecureLan: boolean; warning?: string } | { ok: false; error: string } {
  const trimmed = rawInput.trim();
  if (!trimmed) {
    return { ok: false, error: "Please enter a 6-character pairing code or evalia://pair URI." };
  }

  if (trimmed.toLowerCase().startsWith("evalia://")) {
    const parsed = parsePairingUri(trimmed);
    if (!parsed) {
      return { ok: false, error: "Invalid evalia://pair URI format." };
    }
    if (!parsed.validation.ok) {
      return { ok: false, error: parsed.validation.message };
    }
    return {
      ok: true,
      serverUrl: parsed.validation.normalizedUrl,
      code: parsed.code,
      insecureLan: parsed.validation.insecureLan,
      warning: parsed.validation.warning,
    };
  }

  const normalizedCode = trimmed.replace(/[\s-]+/g, "").toUpperCase();
  if (!/^[A-Z0-9]{4,32}$/.test(normalizedCode)) {
    return { ok: false, error: "Pairing code should contain 6 letters/digits (e.g. K7M-3P9)." };
  }

  if (!fallbackServerUrl?.trim()) {
    return { ok: false, error: "Please enter the Evalia server URL first." };
  }

  const validation = validateInstanceUrl(fallbackServerUrl);
  if (!validation.ok) {
    return { ok: false, error: validation.message };
  }

  return {
    ok: true,
    serverUrl: validation.normalizedUrl,
    code: normalizedCode,
    insecureLan: validation.insecureLan,
    warning: validation.warning,
  };
}

/**
 * Derives a clean default display name for an Evalia server URL (e.g. "learn.example.com" or "localhost:3000").
 */
export function suggestInstanceName(serverUrl: string): string {
  try {
    const parsed = new URL(serverUrl);
    return parsed.host || serverUrl;
  } catch {
    return serverUrl.replace(/^https?:\/\//, "").split("/")[0] || "Evalia";
  }
}

/**
 * Formats a short desktop window route from `window.location.hash` or `?view=`.
 */
export type DesktopShellView = "instances" | "quick-capture" | "offline";

export function resolveShellView(search: string, hash: string): DesktopShellView {
  const params = new URLSearchParams(search);
  const viewParam = params.get("view")?.trim().toLowerCase();
  const cleanHash = hash.replace(/^#\/?/, "").split("?")[0]?.trim().toLowerCase();
  const candidate = viewParam || cleanHash;
  if (candidate === "quick-capture" || candidate === "capture") return "quick-capture";
  if (candidate === "offline") return "offline";
  return "instances";
}
