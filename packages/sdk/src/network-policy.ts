export type NetworkTransportPolicy = "https" | "local_lan_http" | "public_http";

export type InstanceUrlFailureReason =
  | "empty"
  | "invalid_url"
  | "unsupported_protocol"
  | "credentials_not_allowed"
  | "public_http_blocked";

export interface InstanceUrlValidationOptions {
  /**
   * Explicitly allow unencrypted HTTP on public domains/IPs.
   * Disabled by default per Evalia's security policy.
   */
  allowPublicHttp?: boolean;
}

export type InstanceUrlValidationResult =
  | {
      ok: true;
      normalizedUrl: string;
      origin: string;
      hostname: string;
      protocol: "https:" | "http:";
      policy: "https" | "local_lan_http" | "public_http";
      insecureLan: boolean;
      warning?: string;
    }
  | {
      ok: false;
      reason: InstanceUrlFailureReason;
      message: string;
      policy?: NetworkTransportPolicy;
    };

function parseIpv4Octets(hostname: string): [number, number, number, number] | null {
  const parts = hostname.split(".");
  if (parts.length !== 4) return null;
  const octets: number[] = [];
  for (const part of parts) {
    if (!/^\d{1,3}$/.test(part)) return null;
    // Reject ambiguous leading zeros like 010.0.0.1
    if (part.length > 1 && part.startsWith("0")) return null;
    const num = Number(part);
    if (!Number.isInteger(num) || num < 0 || num > 255) return null;
    octets.push(num);
  }
  return octets as [number, number, number, number];
}

function isPrivateOrLanIpv4(octets: [number, number, number, number]): boolean {
  const [a, b] = octets;
  // 127.0.0.0/8 loopback
  if (a === 127) return true;
  // 10.0.0.0/8 RFC1918
  if (a === 10) return true;
  // 172.16.0.0/12 RFC1918
  if (a === 172 && b >= 16 && b <= 31) return true;
  // 192.168.0.0/16 RFC1918
  if (a === 192 && b === 168) return true;
  // 100.64.0.0/10 Tailscale / CGNAT
  if (a === 100 && b >= 64 && b <= 127) return true;
  // 169.254.0.0/16 link-local
  if (a === 169 && b === 254) return true;
  return false;
}

function isLocalOrLanIpv6(rawHost: string): boolean {
  const host = rawHost.replace(/^\[|\]$/g, "").toLowerCase();
  if (!host.includes(":")) return false;
  // Loopback ::1 or 0:0:0:0:0:0:0:1
  if (host === "::1" || host === "0:0:0:0:0:0:0:1") return true;
  // IPv4-mapped IPv6 ::ffff:a.b.c.d or ::ffff:xxxx:yyyy
  if (host.startsWith("::ffff:")) {
    const suffix = host.slice(7);
    const ipv4 = parseIpv4Octets(suffix);
    if (ipv4) return isPrivateOrLanIpv4(ipv4);
    const hexParts = suffix.split(":");
    if (hexParts.length === 2) {
      const hi = Number.parseInt(hexParts[0]!, 16);
      const lo = Number.parseInt(hexParts[1]!, 16);
      if (Number.isFinite(hi) && Number.isFinite(lo)) {
        return isPrivateOrLanIpv4([(hi >> 8) & 0xff, hi & 0xff, (lo >> 8) & 0xff, lo & 0xff]);
      }
    }
  }
  const firstHextet = host.split(":")[0] ?? "";
  if (firstHextet.length > 0 && /^[0-9a-f]{1,4}$/.test(firstHextet)) {
    const val = Number.parseInt(firstHextet, 16);
    // Unique local addresses fc00::/7
    if ((val & 0xfe00) === 0xfc00) return true;
    // Link-local fe80::/10
    if ((val & 0xffc0) === 0xfe80) return true;
  }
  return false;
}

/**
 * Returns true if the given hostname or IP belongs to localhost, RFC1918 LAN,
 * Tailscale/CGNAT (100.64.0.0/10), IPv6 loopback/ULA, or LAN/Tailscale DNS suffixes.
 */
export function isLocalOrLanHost(rawHostname: string): boolean {
  const host = rawHostname.trim().toLowerCase().replace(/\.$/, "");
  if (!host) return false;

  if (host === "localhost" || host.endsWith(".localhost")) return true;
  if (
    host.endsWith(".local") ||
    host.endsWith(".lan") ||
    host.endsWith(".ts.net") ||
    host.endsWith(".home.arpa") ||
    host.endsWith(".internal")
  ) {
    return true;
  }

  const ipv4 = parseIpv4Octets(host);
  if (ipv4) return isPrivateOrLanIpv4(ipv4);

  if (isLocalOrLanIpv6(host)) return true;

  return false;
}

function inferDefaultScheme(rawInput: string): "http://" | "https://" {
  const withoutPath = rawInput.split("/")[0] ?? rawInput;
  // Bracketed IPv6 e.g. [::1]:3000
  if (withoutPath.startsWith("[")) {
    const endBracket = withoutPath.indexOf("]");
    const ipv6Host = endBracket > 0 ? withoutPath.slice(0, endBracket + 1) : withoutPath;
    return isLocalOrLanIpv6(ipv6Host) ? "http://" : "https://";
  }
  const hostOnly = withoutPath.split(":")[0]?.toLowerCase() ?? "";
  if (
    hostOnly === "localhost" ||
    hostOnly.endsWith(".localhost") ||
    hostOnly.endsWith(".local") ||
    hostOnly.endsWith(".lan") ||
    hostOnly.endsWith(".home.arpa")
  ) {
    return "http://";
  }
  const ipv4 = parseIpv4Octets(hostOnly);
  if (ipv4 && isPrivateOrLanIpv4(ipv4)) {
    return "http://";
  }
  return "https://";
}

/**
 * Normalizes and validates an Evalia server instance URL according to the multi-client
 * network security policy:
 * - Public instances MUST use HTTPS.
 * - Localhost, RFC1918 private networks, Tailscale/CGNAT (100.64.0.0/10), and LAN domains
 *   may use HTTP with an explicit `insecureLan: true` flag for UI warnings.
 */
export function validateInstanceUrl(
  rawInput: string,
  options: InstanceUrlValidationOptions = {},
): InstanceUrlValidationResult {
  const trimmed = rawInput.trim();
  if (!trimmed) {
    return {
      ok: false,
      reason: "empty",
      message: "Please enter an Evalia server URL.",
    };
  }

  const hasScheme = /^[a-zA-Z][a-zA-Z0-9+.-]*:\/\//.test(trimmed);
  const candidate = hasScheme ? trimmed : `${inferDefaultScheme(trimmed)}${trimmed}`;

  let parsed: URL;
  try {
    parsed = new URL(candidate);
  } catch {
    return {
      ok: false,
      reason: "invalid_url",
      message: "Invalid server URL format.",
    };
  }

  if (parsed.protocol !== "https:" && parsed.protocol !== "http:") {
    return {
      ok: false,
      reason: "unsupported_protocol",
      message: "Only HTTPS (or local/LAN HTTP) server URLs are supported.",
    };
  }

  if (parsed.username || parsed.password) {
    return {
      ok: false,
      reason: "credentials_not_allowed",
      message: "Embedded credentials in server URLs are not allowed.",
    };
  }

  if (!parsed.hostname) {
    return {
      ok: false,
      reason: "invalid_url",
      message: "Server URL is missing a hostname.",
    };
  }

  // Strip query/hash and trailing slashes; preserve subpath base if hosted under a prefix
  const cleanPath = parsed.pathname.replace(/\/+$/, "");
  const normalizedUrl = `${parsed.origin}${cleanPath}`;

  if (parsed.protocol === "https:") {
    return {
      ok: true,
      normalizedUrl,
      origin: parsed.origin,
      hostname: parsed.hostname,
      protocol: "https:",
      policy: "https",
      insecureLan: false,
    };
  }

  // Protocol is http:
  if (isLocalOrLanHost(parsed.hostname)) {
    return {
      ok: true,
      normalizedUrl,
      origin: parsed.origin,
      hostname: parsed.hostname,
      protocol: "http:",
      policy: "local_lan_http",
      insecureLan: true,
      warning:
        "Connected over unencrypted LAN/local HTTP. Use HTTPS or a VPN tunnel outside trusted private networks.",
    };
  }

  if (options.allowPublicHttp) {
    return {
      ok: true,
      normalizedUrl,
      origin: parsed.origin,
      hostname: parsed.hostname,
      protocol: "http:",
      policy: "public_http",
      insecureLan: true,
      warning: "Connected over unencrypted public HTTP.",
    };
  }

  return {
    ok: false,
    reason: "public_http_blocked",
    policy: "public_http",
    message:
      "Public Evalia servers must use HTTPS. Plain HTTP is only allowed for localhost, RFC1918 LAN, or Tailscale addresses.",
  };
}

export interface ParsedPairingUri {
  serverUrl: string;
  code: string;
  validation: InstanceUrlValidationResult;
}

/**
 * Parses an `evalia://pair?server=<url>&code=<code>` deep-link / QR payload.
 */
export function parsePairingUri(
  rawUri: string,
  options: InstanceUrlValidationOptions = {},
): ParsedPairingUri | null {
  try {
    const parsed = new URL(rawUri.trim());
    if (parsed.protocol !== "evalia:" || parsed.hostname !== "pair") {
      return null;
    }
    const server = parsed.searchParams.get("server")?.trim();
    const rawCode = parsed.searchParams.get("code")?.trim();
    if (!server || !rawCode) return null;

    const code = rawCode.replace(/[\s-]+/g, "").toUpperCase();
    if (code.length < 4 || code.length > 32) return null;

    const validation = validateInstanceUrl(server, options);
    return {
      serverUrl: validation.ok ? validation.normalizedUrl : server,
      code,
      validation,
    };
  } catch {
    return null;
  }
}

export interface ParsedOAuthCallbackUri {
  code?: string;
  state?: string;
  error?: string;
}

/**
 * Parses an `evalia://auth/callback?code=...&state=...` deep-link returned by the browser.
 */
export function parseOAuthCallbackUri(rawUri: string): ParsedOAuthCallbackUri | null {
  try {
    const parsed = new URL(rawUri.trim());
    if (
      parsed.protocol !== "evalia:" ||
      parsed.hostname !== "auth" ||
      parsed.pathname !== "/callback"
    ) {
      return null;
    }
    return {
      code: parsed.searchParams.get("code") ?? undefined,
      state: parsed.searchParams.get("state") ?? undefined,
      error: parsed.searchParams.get("error") ?? undefined,
    };
  } catch {
    return null;
  }
}
