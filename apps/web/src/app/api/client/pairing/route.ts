import { NextResponse } from "next/server";
import { z } from "zod";
import { getCurrentUser } from "@/server/auth";
import { enforcePairingCreateRateLimit, issuePairingCode } from "@/server/client-auth";
import { applyClientCorsHeaders, handleClientCorsPreflight } from "@/server/client-cors";

export const dynamic = "force-dynamic";

const createPairingSchema = z
  .object({
    deviceLabel: z.string().trim().max(120).optional(),
  })
  .optional();

export async function OPTIONS(request: Request) {
  return handleClientCorsPreflight(request, "POST, OPTIONS");
}

/**
 * Generates a 5-minute single-use QR pairing payload and 6-character short code
 * for connecting desktop or mobile clients to the authenticated user's account.
 */
export async function POST(request: Request) {
  const user = await getCurrentUser();
  if (!user) {
    return applyClientCorsHeaders(
      request,
      NextResponse.json({ error: "Unauthorized" }, { status: 401 }),
      "POST, OPTIONS",
    );
  }

  const limited = enforcePairingCreateRateLimit(user.id);
  if (limited) {
    return applyClientCorsHeaders(request, limited, "POST, OPTIONS");
  }

  const rawBody = await request.json().catch(() => undefined);
  const parsed = createPairingSchema.safeParse(rawBody);
  if (!parsed.success) {
    return applyClientCorsHeaders(
      request,
      NextResponse.json({ error: "Invalid pairing request payload." }, { status: 400 }),
      "POST, OPTIONS",
    );
  }

  try {
    const pairing = await issuePairingCode({
      userId: user.id,
      request,
      deviceLabel: parsed.data?.deviceLabel,
    });

    return applyClientCorsHeaders(
      request,
      NextResponse.json(pairing, { status: 201 }),
      "POST, OPTIONS",
    );
  } catch (err) {
    return applyClientCorsHeaders(
      request,
      NextResponse.json(
        { error: err instanceof Error ? err.message : "Failed to create pairing code." },
        { status: 500 },
      ),
      "POST, OPTIONS",
    );
  }
}
