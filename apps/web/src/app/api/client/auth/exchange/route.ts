import { NextResponse } from "next/server";
import { z } from "zod";
import { enforceOAuthExchangeRateLimit, redeemOAuthHandoffCode } from "@/server/client-auth";
import { applyClientCorsHeaders, handleClientCorsPreflight } from "@/server/client-cors";

export const dynamic = "force-dynamic";

const exchangeSchema = z.object({
  code: z.string().trim().min(16).max(256),
  codeVerifier: z.string().trim().min(43).max(128),
  deviceName: z.string().trim().max(120).optional(),
});

export async function OPTIONS(request: Request) {
  return handleClientCorsPreflight(request, "POST, OPTIONS");
}

/**
 * Exchanges a single-use OAuth handoff code + PKCE verifier for a Better Auth bearer session token.
 */
export async function POST(request: Request) {
  const limited = enforceOAuthExchangeRateLimit(request);
  if (limited) {
    return applyClientCorsHeaders(request, limited, "POST, OPTIONS");
  }

  const body = await request.json().catch(() => null);
  const parsed = exchangeSchema.safeParse(body);
  if (!parsed.success) {
    return applyClientCorsHeaders(
      request,
      NextResponse.json(
        { error: "Invalid authorization exchange payload.", details: parsed.error.flatten() },
        { status: 400 },
      ),
      "POST, OPTIONS",
    );
  }

  const result = await redeemOAuthHandoffCode({
    code: parsed.data.code,
    codeVerifier: parsed.data.codeVerifier,
    deviceName: parsed.data.deviceName,
    request,
  });

  if (!result.ok) {
    return applyClientCorsHeaders(
      request,
      NextResponse.json({ error: result.error }, { status: result.status }),
      "POST, OPTIONS",
    );
  }

  return applyClientCorsHeaders(request, NextResponse.json(result.session), "POST, OPTIONS");
}
