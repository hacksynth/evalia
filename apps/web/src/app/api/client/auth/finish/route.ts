import { cookies } from "next/headers";
import { NextResponse } from "next/server";
import { getCurrentUser } from "@/server/auth";
import { getClientAuthSecret, issueOAuthHandoffCode } from "@/server/client-auth";
import {
  buildOAuthCallbackUrl,
  HANDOFF_COOKIE_NAME,
  verifyHandoffCookiePayload,
} from "@/server/client-auth-helpers";

export const dynamic = "force-dynamic";

function clearHandoffCookie(response: NextResponse): NextResponse {
  response.cookies.set(HANDOFF_COOKIE_NAME, "", {
    httpOnly: true,
    sameSite: "lax",
    path: "/api/client/auth",
    maxAge: 0,
  });
  return response;
}

/**
 * Final browser hop after Better Auth completes IdP callback.
 * Issues a 60-second single-use PKCE-bound handoff code and 302 redirects to evalia://auth/callback.
 */
export async function GET(request: Request) {
  const cookieStore = await cookies();
  const rawCookie = cookieStore.get(HANDOFF_COOKIE_NAME)?.value;
  const handoff = verifyHandoffCookiePayload(rawCookie, getClientAuthSecret());

  if (!handoff) {
    return clearHandoffCookie(
      NextResponse.json(
        { error: "Missing or expired client authentication session. Please retry from the app." },
        { status: 400 },
      ),
    );
  }

  const { searchParams } = new URL(request.url);
  const callbackError = searchParams.get("error")?.trim();
  if (callbackError) {
    const errorRedirect = buildOAuthCallbackUrl(handoff.redirectUri, {
      error: callbackError,
      state: handoff.state,
    });
    return clearHandoffCookie(NextResponse.redirect(errorRedirect, 302));
  }

  const user = await getCurrentUser();
  if (!user) {
    const errorRedirect = buildOAuthCallbackUrl(handoff.redirectUri, {
      error: "unauthorized",
      state: handoff.state,
    });
    return clearHandoffCookie(NextResponse.redirect(errorRedirect, 302));
  }

  const { code } = await issueOAuthHandoffCode({
    userId: user.id,
    codeChallenge: handoff.codeChallenge,
  });

  const successRedirect = buildOAuthCallbackUrl(handoff.redirectUri, {
    code,
    state: handoff.state,
  });

  return clearHandoffCookie(NextResponse.redirect(successRedirect, 302));
}
