import { testProviderConnection } from "@evalia/ai";
import { aiProviderConfigs, db, decryptSecret } from "@evalia/db";
import { and, eq } from "drizzle-orm";
import { NextResponse } from "next/server";
import { z } from "zod";
import { getCurrentUser } from "@/server/auth";
import { enforceAiRateLimit } from "@/server/rate-limit";

const testRequestSchema = z.object({
  providerId: z.string().uuid(),
  modelId: z.string().trim().optional(),
});

export async function POST(request: Request) {
  const user = await getCurrentUser();
  if (!user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  const limited = enforceAiRateLimit(user.id);
  if (limited) return limited;

  const rawBody = await request.json().catch(() => null);
  const parsed = testRequestSchema.safeParse(rawBody);
  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid test request" }, { status: 400 });
  }

  const [provider] = await db
    .select()
    .from(aiProviderConfigs)
    .where(
      and(
        eq(aiProviderConfigs.id, parsed.data.providerId),
        eq(aiProviderConfigs.userId, user.id),
      ),
    );

  if (!provider) {
    return NextResponse.json({ error: "Provider not found" }, { status: 404 });
  }

  const apiKey = provider.apiKeyEncrypted ? decryptSecret(provider.apiKeyEncrypted) : null;
  const result = await testProviderConnection(
    {
      providerType: provider.providerType,
      name: provider.name,
      baseUrl: provider.baseUrl,
      apiKey,
    },
    parsed.data.modelId,
  );

  return NextResponse.json(result, { status: result.ok ? 200 : 502 });
}
