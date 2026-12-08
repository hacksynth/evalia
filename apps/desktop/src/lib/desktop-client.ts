import { EvaliaClient } from "@evalia/sdk";
import { isTauriRuntime, proxyHttpRequest } from "./desktop-bridge.ts";

/**
 * Creates a fetch implementation backed by Tauri's native Rust HTTP client (`reqwest`).
 * Routing non-CORS endpoints (like `/api/subjects` and Quick Capture uploads) through Rust
 * avoids needing wildcard CORS on the self-hosted Evalia server.
 */
function createTauriProxyFetch(): typeof globalThis.fetch {
  return async (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
    const url =
      typeof input === "string"
        ? input
        : input instanceof URL
          ? input.toString()
          : input.url;

    // Multipart FormData uploads are handled by native upload or fallback fetch
    if (init?.body instanceof FormData) {
      return globalThis.fetch(input, init);
    }

    const headersRecord: Record<string, string> = {};
    const headerSource = new Headers(init?.headers);
    headerSource.forEach((value, key) => {
      headersRecord[key] = value;
    });

    const bodyText = typeof init?.body === "string" ? init.body : undefined;
    const response = await proxyHttpRequest({
      method: init?.method ?? "GET",
      url,
      headers: headersRecord,
      bodyText,
      timeoutMs: 30_000,
    });

    const responseHeaders = new Headers();
    for (const [k, v] of Object.entries(response.headers)) {
      responseHeaders.set(k, v);
    }

    return new Response(response.status === 204 ? null : response.bodyText, {
      status: response.status,
      statusText: response.statusText,
      headers: responseHeaders,
    });
  };
}

export function createDesktopSdkClient(options: {
  baseUrl: string;
  token?: string | null;
  appVersion?: string;
}): EvaliaClient {
  return new EvaliaClient({
    baseUrl: options.baseUrl,
    token: options.token,
    clientName: `evalia-desktop/${options.appVersion ?? "0.4.0"}`,
    fetch: isTauriRuntime() ? createTauriProxyFetch() : globalThis.fetch.bind(globalThis),
  });
}
