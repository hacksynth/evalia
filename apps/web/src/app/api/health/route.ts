import { checkDatabaseHealth } from "@evalia/db";
import { NextResponse } from "next/server";
import { getAuthMode, getCurrentUser, getEnabledOAuthProviders } from "@/server/auth";
import { applyClientCorsHeaders, handleClientCorsPreflight } from "@/server/client-cors";
import { getEnabledSsoLoginButtons } from "@/server/oidc";
import { getStorageRuntimeInfo } from "@/server/storage";

export const dynamic = "force-dynamic";

const APP_VERSION = process.env.EVALIA_APP_VERSION ?? "dev";

/**
 * Public liveness/readiness probe. Anonymous callers only get status + version;
 * deployment details (auth providers, storage, DB diagnostics) are admin-only.
 */
export async function OPTIONS(request: Request) {
  return handleClientCorsPreflight(request, "GET, OPTIONS");
}

export async function GET(request: Request) {
  const dbHealth = await checkDatabaseHealth();
  const status = dbHealth.ok ? 200 : 503;
  const base = {
    status: dbHealth.ok ? "ok" : "degraded",
    service: "evalia",
    version: APP_VERSION,
    timestamp: new Date().toISOString(),
  };

  const user = dbHealth.ok && getAuthMode() === "standard" ? await getCurrentUser() : null;
  if (user?.role !== "admin") {
    return applyClientCorsHeaders(request, NextResponse.json(base, { status }), "GET, OPTIONS");
  }

  const ssoProviders = await getEnabledSsoLoginButtons();
  return applyClientCorsHeaders(
    request,
    NextResponse.json(
      {
        ...base,
        authMode: getAuthMode(),
        oauthProviders: getEnabledOAuthProviders(),
        ssoProviders: ssoProviders.map((p) => p.providerId),
        storage: getStorageRuntimeInfo(),
        database: dbHealth,
      },
      { status },
    ),
    "GET, OPTIONS",
  );
}
