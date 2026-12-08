import { aiProviderConfigs, aiRoleRoutes, db } from "@evalia/db";
import { and, eq } from "drizzle-orm";
import { NextResponse } from "next/server";
import { z } from "zod";
import { getCurrentUser } from "@/server/auth";

const routeItemSchema = z.object({
  role: z.enum(["reasoning", "fast", "embedding"]),
  providerConfigId: z.string().uuid(),
  modelId: z.string().trim().min(1).max(160),
  embeddingDimensions: z.number().int().positive().max(4096).nullable().optional(),
});

const saveRoutesSchema = z.object({
  routes: z.array(routeItemSchema),
});

export async function GET() {
  const user = await getCurrentUser();
  if (!user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const routes = await db
    .select()
    .from(aiRoleRoutes)
    .where(eq(aiRoleRoutes.userId, user.id));

  return NextResponse.json({ routes });
}

export async function PUT(request: Request) {
  const user = await getCurrentUser();
  if (!user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const rawBody = await request.json().catch(() => null);
  const parsed = saveRoutesSchema.safeParse(rawBody);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Invalid role routing payload", details: parsed.error.flatten() },
      { status: 400 },
    );
  }

  // Verify every referenced provider belongs to this user
  const userProviders = await db
    .select({ id: aiProviderConfigs.id })
    .from(aiProviderConfigs)
    .where(eq(aiProviderConfigs.userId, user.id));
  const ownedIds = new Set(userProviders.map((p) => p.id));

  for (const item of parsed.data.routes) {
    if (!ownedIds.has(item.providerConfigId)) {
      return NextResponse.json(
        { error: `Provider ${item.providerConfigId} not found` },
        { status: 400 },
      );
    }
  }

  for (const item of parsed.data.routes) {
    await db
      .insert(aiRoleRoutes)
      .values({
        userId: user.id,
        role: item.role,
        providerConfigId: item.providerConfigId,
        modelId: item.modelId,
        embeddingDimensions: item.role === "embedding" ? (item.embeddingDimensions ?? 1536) : null,
      })
      .onConflictDoUpdate({
        target: [aiRoleRoutes.userId, aiRoleRoutes.role],
        set: {
          providerConfigId: item.providerConfigId,
          modelId: item.modelId,
          embeddingDimensions:
            item.role === "embedding" ? (item.embeddingDimensions ?? 1536) : null,
          updatedAt: new Date(),
        },
      });
  }

  // Remove roles omitted by caller if desired, or return current state
  const updated = await db
    .select()
    .from(aiRoleRoutes)
    .where(and(eq(aiRoleRoutes.userId, user.id)));

  return NextResponse.json({ ok: true, routes: updated });
}
