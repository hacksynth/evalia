import { NextResponse } from "next/server";
import { getAuthMode, getEnabledOAuthProviders, isSignupAllowed } from "@/server/auth";
import { CLIENT_PROTOCOL_VERSION } from "@/server/client-auth-helpers";
import { applyClientCorsHeaders, handleClientCorsPreflight } from "@/server/client-cors";
import { getEnabledSsoLoginButtons } from "@/server/oidc";

export const dynamic = "force-dynamic";

const APP_VERSION = process.env.EVALIA_APP_VERSION ?? "dev";

export async function OPTIONS(request: Request) {
  return handleClientCorsPreflight(request, "GET, OPTIONS");
}

/**
 * Public client bootstrap discovery endpoint.
 * Exposes only authentication metadata equivalent to /login — never DB/storage diagnostics.
 */
export async function GET(request: Request) {
  const [signupAllowed, ssoProviders] = await Promise.all([
    isSignupAllowed(),
    getEnabledSsoLoginButtons(),
  ]);

  return applyClientCorsHeaders(
    request,
    NextResponse.json({
      service: "evalia",
      version: APP_VERSION,
      protocolVersion: CLIENT_PROTOCOL_VERSION,
      authMode: getAuthMode(),
      signupAllowed,
      oauthProviders: getEnabledOAuthProviders(),
      ssoProviders,
      pairingEnabled: true,
    }),
    "GET, OPTIONS",
  );
}
