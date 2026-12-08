import { NextResponse } from "next/server";
import { getAuth, getAuthMode, getCurrentUser } from "@/server/auth";
import {
  CLIENT_PROTOCOL_VERSION,
  signBetterAuthSessionCookieValue,
} from "@/server/client-auth-helpers";
import { applyClientCorsHeaders, handleClientCorsPreflight } from "@/server/client-cors";

export const dynamic = "force-dynamic";

const APP_VERSION = process.env.EVALIA_APP_VERSION ?? "dev";

export async function OPTIONS(request: Request) {
  return handleClientCorsPreflight(request, "GET, POST, OPTIONS");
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
      "GET, POST, OPTIONS",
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
    "GET, POST, OPTIONS",
  );
}

/**
 * Hydrates an HttpOnly Better Auth session cookie from a valid Bearer token.
 * Used by the Tauri desktop remote WebView after QR/short-code pairing or system-browser OAuth
 * so SSR pages render authenticated without asking the user to sign in twice.
 */
export async function POST(request: Request) {
  if (getAuthMode() === "local_single_user") {
    const user = await getCurrentUser();
    return applyClientCorsHeaders(
      request,
      NextResponse.json({ hydrated: true, user }),
      "GET, POST, OPTIONS",
    );
  }

  const authHeader = request.headers.get("authorization") ?? "";
  if (!authHeader.toLowerCase().startsWith("bearer ")) {
    return applyClientCorsHeaders(
      request,
      NextResponse.json({ error: "Bearer token required." }, { status: 401 }),
      "GET, POST, OPTIONS",
    );
  }

  try {
    const authInstance = await getAuth();
    const session = await authInstance.api.getSession({
      headers: request.headers,
    });
    if (!session?.session?.token || !session.user) {
      return applyClientCorsHeaders(
        request,
        NextResponse.json({ error: "Invalid or expired session token." }, { status: 401 }),
        "GET, POST, OPTIONS",
      );
    }

    const user = await getCurrentUser();
    const ctx = await authInstance.$context;
    const cookieSpec = ctx.authCookies.sessionToken;
    const signedValue = signBetterAuthSessionCookieValue(session.session.token, ctx.secret);

    const remainingSeconds = Math.max(
      60,
      Math.floor((new Date(session.session.expiresAt).getTime() - Date.now()) / 1000),
    );
    const forwardedProto = request.headers.get("x-forwarded-proto")?.split(",")[0]?.trim();
    const isHttps =
      forwardedProto === "https" ||
      (() => {
        try {
          return new URL(request.url).protocol === "https:";
        } catch {
          return false;
        }
      })();

    const response = NextResponse.json({
      hydrated: true,
      user,
    });

    response.cookies.set(cookieSpec.name, signedValue, {
      httpOnly: true,
      sameSite: "lax",
      path: cookieSpec.attributes.path ?? "/",
      secure: Boolean(cookieSpec.attributes.secure || isHttps),
      maxAge: remainingSeconds,
    });

    return applyClientCorsHeaders(request, response, "GET, POST, OPTIONS");
  } catch {
    return applyClientCorsHeaders(
      request,
      NextResponse.json({ error: "Failed to hydrate session cookie." }, { status: 500 }),
      "GET, POST, OPTIONS",
    );
  }
}
