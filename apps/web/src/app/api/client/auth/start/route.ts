import { NextResponse } from "next/server";
import { getAuth, getAuthMode, getEnabledOAuthProviders } from "@/server/auth";
import { getClientAuthSecret } from "@/server/client-auth";
import {
  HANDOFF_COOKIE_NAME,
  HANDOFF_COOKIE_TTL_SECONDS,
  isValidOAuthState,
  isValidPkceChallenge,
  signHandoffCookiePayload,
  validateClientRedirectUri,
} from "@/server/client-auth-helpers";
import { getEnabledSsoLoginButtons } from "@/server/oidc";

export const dynamic = "force-dynamic";

function isHttpsRequest(request: Request): boolean {
  const forwarded = request.headers.get("x-forwarded-proto")?.split(",")[0]?.trim();
  if (forwarded) return forwarded === "https";
  try {
    return new URL(request.url).protocol === "https:";
  } catch {
    return false;
  }
}

/**
 * Entry point opened in the user's system browser by desktop/mobile clients.
 * Validates PKCE parameters, sets an httpOnly signed handoff cookie, and
 * redirects into Better Auth's existing OAuth/OIDC flow with callbackURL=/api/client/auth/finish.
 */
export async function GET(request: Request) {
  if (getAuthMode() === "local_single_user") {
    return NextResponse.json(
      { error: "OAuth login is not used when instance is in local_single_user mode." },
      { status: 400 },
    );
  }

  const { searchParams } = new URL(request.url);
  const provider = searchParams.get("provider")?.trim() ?? "";
  const state = searchParams.get("state")?.trim() ?? "";
  const codeChallenge = searchParams.get("code_challenge")?.trim() ?? "";
  const codeChallengeMethod = searchParams.get("code_challenge_method")?.trim() ?? "S256";
  const redirectUri = validateClientRedirectUri(searchParams.get("redirect_uri"));

  if (!provider) {
    return NextResponse.json({ error: "Missing provider parameter." }, { status: 400 });
  }
  if (!isValidOAuthState(state)) {
    return NextResponse.json({ error: "Invalid state parameter." }, { status: 400 });
  }
  if (codeChallengeMethod !== "S256" || !isValidPkceChallenge(codeChallenge)) {
    return NextResponse.json(
      { error: "Invalid PKCE code_challenge (S256 required)." },
      { status: 400 },
    );
  }
  if (!redirectUri) {
    return NextResponse.json(
      { error: "Unsupported redirect_uri. Only evalia://auth/callback is allowed." },
      { status: 400 },
    );
  }

  const enabledOAuth = getEnabledOAuthProviders();
  const enabledSso = await getEnabledSsoLoginButtons();
  const allowedProviders = new Set<string>([
    ...enabledOAuth,
    ...enabledSso.map((p) => p.providerId),
  ]);

  if (!allowedProviders.has(provider)) {
    return NextResponse.json(
      { error: `Identity provider "${provider}" is not enabled on this instance.` },
      { status: 404 },
    );
  }

  try {
    const authInstance = await getAuth();
    const authResponse = await authInstance.api.signInSocial({
      headers: request.headers,
      body: {
        provider,
        callbackURL: "/api/client/auth/finish",
        errorCallbackURL: "/api/client/auth/finish?error=oauth_failed",
        disableRedirect: true,
      },
      asResponse: true,
    });

    if (!authResponse.ok) {
      const errBody = await authResponse.text().catch(() => "");
      return NextResponse.json(
        { error: errBody || `Failed to initiate ${provider} authorization.` },
        { status: authResponse.status >= 400 ? authResponse.status : 502 },
      );
    }

    const payload = (await authResponse.json().catch(() => null)) as { url?: string } | null;
    if (!payload?.url) {
      return NextResponse.json(
        { error: "Authorization provider did not return a redirect URL." },
        { status: 502 },
      );
    }

    const redirectResponse = NextResponse.redirect(payload.url, 302);

    // Forward Better Auth's state/PKCE cookies so /api/auth/callback/<provider> verifies cleanly
    const authCookies = authResponse.headers.getSetCookie();
    for (const cookie of authCookies) {
      redirectResponse.headers.append("Set-Cookie", cookie);
    }

    const signedHandoff = signHandoffCookiePayload(
      {
        provider,
        state,
        codeChallenge,
        redirectUri,
        issuedAt: Date.now(),
      },
      getClientAuthSecret(),
    );

    redirectResponse.cookies.set(HANDOFF_COOKIE_NAME, signedHandoff, {
      httpOnly: true,
      sameSite: "lax",
      secure: isHttpsRequest(request),
      path: "/api/client/auth",
      maxAge: HANDOFF_COOKIE_TTL_SECONDS,
    });

    return redirectResponse;
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Failed to start client OAuth flow." },
      { status: 500 },
    );
  }
}
