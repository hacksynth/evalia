import { checkDatabaseHealth } from "@evalia/db";
import { NextResponse } from "next/server";
import { getAuthMode, getEnabledOAuthProviders } from "@/server/auth";
import { getEnabledSsoLoginButtons } from "@/server/oidc";
import { getStorageRuntimeInfo } from "@/server/storage";

export const dynamic = "force-dynamic";

export async function GET() {
  const dbHealth = await checkDatabaseHealth();
  const status = dbHealth.ok ? 200 : 503;
  const ssoProviders = await getEnabledSsoLoginButtons();

  return NextResponse.json(
    {
      status: dbHealth.ok ? "ok" : "degraded",
      service: "evalia",
      version: "0.3.0",
      authMode: getAuthMode(),
      oauthProviders: getEnabledOAuthProviders(),
      ssoProviders: ssoProviders.map((p) => p.providerId),
      storage: getStorageRuntimeInfo(),
      database: dbHealth,
      timestamp: new Date().toISOString(),
    },
    { status },
  );
}
