const DESKTOP_SHELL_ORIGINS = new Set<string>([
  "tauri://localhost",
  "http://tauri.localhost",
  "https://tauri.localhost",
]);

const DEV_SHELL_ORIGINS = new Set<string>([
  "http://localhost:1420",
  "http://127.0.0.1:1420",
]);

/**
 * Checks whether an Origin header belongs to a trusted Evalia desktop local shell.
 * Never opens wildcard CORS; only Tauri local shell origins are allowed.
 */
export function isAllowedClientCorsOrigin(
  origin: string | null | undefined,
  nodeEnv: string | undefined = process.env.NODE_ENV,
): origin is string {
  if (!origin) return false;
  if (DESKTOP_SHELL_ORIGINS.has(origin)) return true;
  if (nodeEnv !== "production" && DEV_SHELL_ORIGINS.has(origin)) return true;
  return false;
}

export function getTrustedDesktopOrigins(
  nodeEnv: string | undefined = process.env.NODE_ENV,
): string[] {
  const origins = Array.from(DESKTOP_SHELL_ORIGINS);
  if (nodeEnv !== "production") {
    origins.push(...DEV_SHELL_ORIGINS);
  }
  return origins;
}

export function getClientCorsHeaders(
  request: Request,
  methods = "GET, POST, OPTIONS",
): Record<string, string> {
  const origin = request.headers.get("origin");
  if (!isAllowedClientCorsOrigin(origin)) {
    return { Vary: "Origin" };
  }

  return {
    "Access-Control-Allow-Origin": origin,
    "Access-Control-Allow-Methods": methods,
    "Access-Control-Allow-Headers": "Authorization, Content-Type, X-Evalia-Client",
    "Access-Control-Expose-Headers": "set-auth-token",
    "Access-Control-Max-Age": "600",
    Vary: "Origin",
  };
}

export function applyClientCorsHeaders<T extends Response>(
  request: Request,
  response: T,
  methods = "GET, POST, OPTIONS",
): T {
  const corsHeaders = getClientCorsHeaders(request, methods);
  for (const [key, value] of Object.entries(corsHeaders)) {
    if (key.toLowerCase() === "vary") {
      const existing = response.headers.get("vary");
      if (!existing) {
        response.headers.set("Vary", value);
      } else if (
        !existing
          .split(",")
          .map((v) => v.trim().toLowerCase())
          .includes(value.toLowerCase())
      ) {
        response.headers.set("Vary", `${existing}, ${value}`);
      }
    } else if (key.toLowerCase() === "access-control-expose-headers") {
      const existing = response.headers.get("access-control-expose-headers");
      if (!existing) {
        response.headers.set(key, value);
      } else {
        const merged = new Set(
          [...existing.split(","), ...value.split(",")].map((v) => v.trim()).filter(Boolean),
        );
        response.headers.set(key, Array.from(merged).join(", "));
      }
    } else {
      response.headers.set(key, value);
    }
  }
  return response;
}

export function handleClientCorsPreflight(
  request: Request,
  methods = "GET, POST, OPTIONS",
): Response {
  const origin = request.headers.get("origin");
  if (!isAllowedClientCorsOrigin(origin)) {
    return new Response(null, { status: 403, headers: { Vary: "Origin" } });
  }
  return new Response(null, {
    status: 204,
    headers: getClientCorsHeaders(request, methods),
  });
}
