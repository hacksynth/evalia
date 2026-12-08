import {
  aiProviderConfigs,
  db,
  decryptSecret,
  encryptSecret,
  maskApiKey,
} from "@evalia/db";
import { and, desc, eq } from "drizzle-orm";
import { NextResponse } from "next/server";
import { z } from "zod";
import { getCurrentUser } from "@/server/auth";

const createProviderSchema = z.object({
  name: z.string().trim().min(1).max(80),
  providerType: z.enum(["openai", "anthropic", "google", "openai_compatible", "ollama"]),
  baseUrl: z.string().trim().url().optional().or(z.literal("")),
  apiKey: z.string().trim().optional(),
});

export async function GET() {
  const user = await getCurrentUser();
  if (!user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const rows = await db
    .select()
    .from(aiProviderConfigs)
    .where(eq(aiProviderConfigs.userId, user.id))
    .orderBy(desc(aiProviderConfigs.createdAt));

  const providers = rows.map((row) => {
    let masked = "";
    if (row.apiKeyEncrypted) {
      try {
        masked = maskApiKey(decryptSecret(row.apiKeyEncrypted));
      } catch {
        masked = "••••••••";
      }
    }
    return {
      id: row.id,
      name: row.name,
      providerType: row.providerType,
      baseUrl: row.baseUrl,
      hasApiKey: Boolean(row.apiKeyEncrypted),
      maskedApiKey: masked,
      isEnabled: row.isEnabled,
      createdAt: row.createdAt,
    };
  });

  return NextResponse.json({ providers });
}

export async function POST(request: Request) {
  const user = await getCurrentUser();
  if (!user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const rawBody = await request.json().catch(() => null);
  const parsed = createProviderSchema.safeParse(rawBody);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Invalid provider configuration", details: parsed.error.flatten() },
      { status: 400 },
    );
  }

  const { name, providerType, baseUrl, apiKey } = parsed.data;
  if (providerType === "openai_compatible" && !baseUrl) {
    return NextResponse.json(
      { error: "baseUrl is required for openai_compatible providers" },
      { status: 400 },
    );
  }

  const [created] = await db
    .insert(aiProviderConfigs)
    .values({
      userId: user.id,
      name,
      providerType,
      baseUrl: baseUrl || null,
      apiKeyEncrypted: apiKey ? encryptSecret(apiKey) : null,
      isEnabled: true,
    })
    .returning();

  return NextResponse.json(
    {
      provider: {
        id: created!.id,
        name: created!.name,
        providerType: created!.providerType,
        baseUrl: created!.baseUrl,
        hasApiKey: Boolean(created!.apiKeyEncrypted),
        maskedApiKey: apiKey ? maskApiKey(apiKey) : "",
        isEnabled: created!.isEnabled,
      },
    },
    { status: 201 },
  );
}

export async function DELETE(request: Request) {
  const user = await getCurrentUser();
  if (!user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const { searchParams } = new URL(request.url);
  const id = searchParams.get("id");
  if (!id) {
    return NextResponse.json({ error: "Missing provider id" }, { status: 400 });
  }

  await db
    .delete(aiProviderConfigs)
    .where(and(eq(aiProviderConfigs.id, id), eq(aiProviderConfigs.userId, user.id)));

  return NextResponse.json({ ok: true });
}
