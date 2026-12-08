import { checkDatabaseHealth } from "@evalia/db";
import { NextResponse } from "next/server";
import { getAuthMode } from "@/server/auth";

export const dynamic = "force-dynamic";

export async function GET() {
  const dbHealth = await checkDatabaseHealth();
  const status = dbHealth.ok ? 200 : 503;

  return NextResponse.json(
    {
      status: dbHealth.ok ? "ok" : "degraded",
      service: "evalia",
      version: "0.1.0-alpha.1",
      authMode: getAuthMode(),
      database: dbHealth,
      timestamp: new Date().toISOString(),
    },
    { status },
  );
}
