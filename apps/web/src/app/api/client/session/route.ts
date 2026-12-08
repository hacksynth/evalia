import { NextResponse } from "next/server";
import { getAuthMode, getCurrentUser } from "@/server/auth";
import { CLIENT_PROTOCOL_VERSION } from "@/server/client-auth-helpers";
import { applyClientCorsHeaders, handleClientCorsPreflight } from "@/server/client-cors";

export const dynamic = "force-dynamic";

const APP_VERSION = process.env.EVALIA_APP_VERSION ?? "dev";

export async function OPTIONS(request: Request) {
  return handleClientCorsPreflight(request, "GET, OPTIONS");
}

/**
 * Validates the caller's Bearer token or browser session cookie and returns current user + instance metadata.
 */
export async function GET(request: Request) {
  const user = await getCurrentUser();
  if (!user) {
    return applyClientCorsHeaders(
      request,
      NextResponse.json({ error: "Unauthorized" }, { status: 401 }),
      "GET, OPTIONS",
    );
  }

  return applyClientCorsHeaders(
    request,
    NextResponse.json({
      authenticated: true,
      user,
      instance: {
        service: "evalia",
        version: APP_VERSION,
        protocolVersion: CLIENT_PROTOCOL_VERSION,
        authMode: getAuthMode(),
      },
    }),
    "GET, OPTIONS",
  );
}
