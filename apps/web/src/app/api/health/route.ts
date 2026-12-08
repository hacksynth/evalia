import { checkDatabaseHealth } from "@evalia/db";
import { NextResponse } from "next/server";
import { getAuthMode, getEnabledOAuthProviders } from "@/server/auth";
import { getStorageRuntimeInfo } from "@/server/storage";

export const dynamic = "force-dynamic";

export async function GET() {
  const dbHealth = await checkDatabaseHealth();
  const status = dbHealth.ok ? 200 : 503;

  return NextResponse.json(
    {
      status: dbHealth.ok ? "ok" : "degraded",
      service: "evalia",
      version: "0.2.0",
      authMode: getAuthMode(),
      oauthProviders: getEnabledOAuthProviders(),
      storage: getStorageRuntimeInfo(),
      database: dbHealth,
      timestamp: new Date().toISOString(),
    },
    { status },
  );
}
