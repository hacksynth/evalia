import { NextResponse } from "next/server";
import { z } from "zod";
import { enforcePairingRedeemRateLimit, redeemPairingCode } from "@/server/client-auth";
import { applyClientCorsHeaders, handleClientCorsPreflight } from "@/server/client-cors";

export const dynamic = "force-dynamic";

const redeemPairingSchema = z.object({
  code: z.string().trim().min(4).max(32),
  deviceName: z.string().trim().max(120).optional(),
});

export async function OPTIONS(request: Request) {
  return handleClientCorsPreflight(request, "POST, OPTIONS");
}

/**
 * Redeems a 6-character QR/short pairing code (strictly rate-limited) for a bearer session.
 */
export async function POST(request: Request) {
  const limited = enforcePairingRedeemRateLimit(request);
  if (limited) {
    return applyClientCorsHeaders(request, limited, "POST, OPTIONS");
  }

  const body = await request.json().catch(() => null);
  const parsed = redeemPairingSchema.safeParse(body);
  if (!parsed.success) {
    return applyClientCorsHeaders(
      request,
      NextResponse.json(
        { error: "Invalid pairing code payload.", details: parsed.error.flatten() },
        { status: 400 },
      ),
      "POST, OPTIONS",
    );
  }

  const result = await redeemPairingCode({
    code: parsed.data.code,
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
