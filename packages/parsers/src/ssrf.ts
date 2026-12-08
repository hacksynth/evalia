import { lookup as dnsLookup, type LookupAddress } from "node:dns";
import { lookup } from "node:dns/promises";
import { BlockList, isIP } from "node:net";
import { Agent, fetch as undiciFetch } from "undici";

/**
 * Non-public address ranges that server-side fetches must never reach:
 * loopback, RFC 1918, CGNAT, link-local (cloud metadata), documentation,
 * benchmarking, multicast, reserved, NAT64, 6to4 and IPv4-compatible IPv6.
 */
const blockedRanges = new BlockList();
const IPV4_BLOCKED: Array<[string, number]> = [
  ["0.0.0.0", 8],
  ["10.0.0.0", 8],
  ["100.64.0.0", 10],
  ["127.0.0.0", 8],
  ["169.254.0.0", 16],
  ["172.16.0.0", 12],
  ["192.0.0.0", 24],
  ["192.0.2.0", 24],
  ["192.88.99.0", 24],
  ["192.168.0.0", 16],
  ["198.18.0.0", 15],
  ["198.51.100.0", 24],
  ["203.0.113.0", 24],
  ["224.0.0.0", 4],
  ["240.0.0.0", 4],
];
const IPV6_BLOCKED: Array<[string, number]> = [
  ["::", 96], // unspecified, loopback and deprecated IPv4-compatible addresses
  ["::ffff:0:0:0", 96], // IPv4-translated (RFC 2765)
  ["64:ff9b::", 96], // NAT64
  ["64:ff9b:1::", 48], // local-use NAT64
  ["100::", 64], // discard-only
  ["2001::", 32], // Teredo (can embed private IPv4)
  ["2001:db8::", 32], // documentation
  ["2002::", 16], // 6to4 (can embed private IPv4)
  ["fc00::", 7], // unique local
  ["fe80::", 10], // link-local
  ["fec0::", 10], // deprecated site-local
  ["ff00::", 8], // multicast
];
for (const [net, prefix] of IPV4_BLOCKED) blockedRanges.addSubnet(net, prefix, "ipv4");
for (const [net, prefix] of IPV6_BLOCKED) blockedRanges.addSubnet(net, prefix, "ipv6");

/** Extracts the embedded IPv4 address from an IPv4-mapped IPv6 address (any textual form). */
function mappedIpv4(ipv6: string): string | null {
  let canonical: string;
  try {
    canonical = new URL(`http://[${ipv6}]/`).hostname.slice(1, -1);
  } catch {
    return null;
  }
  const hex = /^::ffff:([0-9a-f]{1,4}):([0-9a-f]{1,4})$/.exec(canonical);
  if (!hex) return null;
  const hi = Number.parseInt(hex[1] ?? "0", 16);
  const lo = Number.parseInt(hex[2] ?? "0", 16);
  return `${hi >> 8}.${hi & 0xff}.${lo >> 8}.${lo & 0xff}`;
}

export function isPrivateIpAddress(ip: string): boolean {
  const version = isIP(ip);
  if (version === 4) return blockedRanges.check(ip, "ipv4");
  if (version === 6) {
    const embedded = mappedIpv4(ip);
    if (embedded) return blockedRanges.check(embedded, "ipv4");
    return blockedRanges.check(ip, "ipv6");
  }
  return true;
}

function assertSafeHostname(parsed: URL): string {
  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
    throw new Error(`Unsupported URL protocol: ${parsed.protocol}`);
  }
  if (parsed.username || parsed.password) {
    throw new Error("URLs with embedded credentials are not allowed");
  }
  const hostname = parsed.hostname.toLowerCase().replace(/^\[|\]$/g, "").replace(/\.$/, "");
  if (
    hostname === "localhost" ||
    hostname.endsWith(".localhost") ||
    hostname.endsWith(".local") ||
    hostname.endsWith(".internal")
  ) {
    throw new Error("Access to local/internal hostnames is blocked");
  }
  return hostname;
}

export async function assertSafeExternalUrl(rawUrl: string): Promise<URL> {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl);
  } catch {
    throw new Error("Invalid URL format");
  }

  const hostname = assertSafeHostname(parsed);

  if (isIP(hostname) !== 0) {
    if (isPrivateIpAddress(hostname)) {
      throw new Error("Access to private or loopback IP addresses is blocked");
    }
    return parsed;
  }

  const records = await lookup(hostname, { all: true });
  if (records.length === 0) {
    throw new Error(`Could not resolve hostname: ${hostname}`);
  }
  for (const record of records) {
    if (isPrivateIpAddress(record.address)) {
      throw new Error(`Resolved private IP address (${record.address}) is blocked`);
    }
  }
  return parsed;
}

type LookupCallback = (
  err: NodeJS.ErrnoException | null,
  address: string | LookupAddress[],
  family?: number,
) => void;

/**
 * DNS lookup used at socket-connect time. Re-validates every resolved address,
 * so a hostname cannot pass the pre-flight check and then rebind to a private IP.
 */
function guardedLookup(
  hostname: string,
  options: { family?: number | string; all?: boolean },
  callback: LookupCallback,
): void {
  dnsLookup(hostname, { all: true, family: options.family === 6 ? 6 : options.family === 4 ? 4 : 0 }, (err, addresses) => {
    if (err) {
      callback(err, "");
      return;
    }
    const list = addresses as LookupAddress[];
    const blocked = list.find((a) => isPrivateIpAddress(a.address));
    if (blocked || list.length === 0) {
      const error = new Error(
        blocked
          ? `Resolved private IP address (${blocked.address}) is blocked`
          : `Could not resolve hostname: ${hostname}`,
      ) as NodeJS.ErrnoException;
      error.code = "EEVALIA_SSRF_BLOCKED";
      callback(error, "");
      return;
    }
    if (options.all) {
      callback(null, list);
    } else {
      const first = list[0] as LookupAddress;
      callback(null, first.address, first.family);
    }
  });
}

let guardedAgent: Agent | null = null;
function getGuardedAgent(): Agent {
  guardedAgent ??= new Agent({ connect: { lookup: guardedLookup as never } });
  return guardedAgent;
}

export class ResponseSizeLimitError extends Error {
  readonly maxBytes: number;

  constructor(maxBytes: number) {
    const label =
      maxBytes >= 1024 * 1024
        ? `${Math.round(maxBytes / 1024 / 1024)}MB`
        : `${maxBytes} bytes`;
    super(`Response exceeds ${label} size limit`);
    this.name = "ResponseSizeLimitError";
    this.maxBytes = maxBytes;
  }
}

export interface SafeFetchOptions {
  method?: string;
  headers?: Record<string, string>;
  timeoutMs?: number;
  maxRedirects?: number;
}

export interface SafeFetchResult {
  ok: boolean;
  status: number;
  url: URL;
  headers: Headers;
  /** Reads the body as UTF-8 text, aborting as soon as it exceeds maxBytes (default 10MB). */
  text: (maxBytes?: number) => Promise<string>;
  /** Cancels and releases the underlying response body stream when not reading it. */
  cancel: () => Promise<void>;
}

/**
 * Fetches a user-supplied URL with SSRF protection on every hop:
 * redirects are followed manually and each target is re-validated, and the
 * socket-level DNS lookup rejects private addresses (DNS rebinding).
 */
export async function safeExternalFetch(
  rawUrl: string,
  options: SafeFetchOptions = {},
): Promise<SafeFetchResult> {
  const maxRedirects = options.maxRedirects ?? 5;
  const signal = AbortSignal.timeout(options.timeoutMs ?? 15_000);
  let current = await assertSafeExternalUrl(rawUrl);

  for (let hop = 0; hop <= maxRedirects; hop++) {
    const response = await undiciFetch(current.toString(), {
      method: options.method ?? "GET",
      headers: options.headers,
      redirect: "manual",
      signal,
      dispatcher: getGuardedAgent(),
    });

    if (response.status >= 300 && response.status < 400 && response.headers.get("location")) {
      await response.body?.cancel().catch(() => undefined);
      const next = new URL(response.headers.get("location") as string, current);
      current = await assertSafeExternalUrl(next.toString());
      continue;
    }

    return {
      ok: response.ok,
      status: response.status,
      url: current,
      headers: response.headers as unknown as Headers,
      text: (maxBytes = DEFAULT_MAX_BYTES) => readBodyWithLimit(response, maxBytes),
      cancel: async () => {
        await response.body?.cancel().catch(() => undefined);
      },
    };
  }

  throw new Error(`Too many redirects (more than ${maxRedirects})`);
}

const DEFAULT_MAX_BYTES = 10 * 1024 * 1024;

export async function readBodyWithLimit(
  response: {
    headers: { get(name: string): string | null };
    body: {
      getReader(): ReadableStreamDefaultReader<Uint8Array>;
      cancel?: () => Promise<unknown>;
    } | null;
  },
  maxBytes: number,
): Promise<string> {
  const declared = Number(response.headers.get("content-length") ?? "0");
  if (declared > maxBytes) {
    await response.body?.cancel?.().catch(() => undefined);
    throw new ResponseSizeLimitError(maxBytes);
  }
  if (!response.body) return "";

  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let received = 0;
  let text = "";
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    received += value.byteLength;
    if (received > maxBytes) {
      await reader.cancel().catch(() => undefined);
      throw new ResponseSizeLimitError(maxBytes);
    }
    text += decoder.decode(value, { stream: true });
  }
  return text + decoder.decode();
}
