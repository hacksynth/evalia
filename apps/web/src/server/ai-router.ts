import {
  type AiModelRole,
  createChatModel,
  createEmbeddingModel,
  type EmbeddingModel,
  type LanguageModel,
  type ResolvedRoleModel,
  resolveEnvFallbackModel,
} from "@evalia/ai";
import { aiProviderConfigs, aiRoleRoutes, db, decryptSecret } from "@evalia/db";
import { and, eq } from "drizzle-orm";

export class AiModelNotConfiguredError extends Error {
  constructor(role: AiModelRole) {
    super(
      `No AI model is configured for role "${role}". Please configure a provider and model route in Settings.`,
    );
    this.name = "AiModelNotConfiguredError";
  }
}

export async function resolveUserRoleModel(
  userId: string,
  role: AiModelRole,
): Promise<ResolvedRoleModel | null> {
  const rows = await db
    .select({
      role: aiRoleRoutes.role,
      modelId: aiRoleRoutes.modelId,
      embeddingDimensions: aiRoleRoutes.embeddingDimensions,
      providerType: aiProviderConfigs.providerType,
      name: aiProviderConfigs.name,
      baseUrl: aiProviderConfigs.baseUrl,
      apiKeyEncrypted: aiProviderConfigs.apiKeyEncrypted,
      isEnabled: aiProviderConfigs.isEnabled,
    })
    .from(aiRoleRoutes)
    .innerJoin(aiProviderConfigs, eq(aiRoleRoutes.providerConfigId, aiProviderConfigs.id))
    .where(and(eq(aiRoleRoutes.userId, userId), eq(aiProviderConfigs.isEnabled, true)));

  const exact = rows.find((r) => r.role === role);
  const chosen =
    exact ??
    (role === "fast"
      ? rows.find((r) => r.role === "reasoning")
      : role === "reasoning"
        ? rows.find((r) => r.role === "fast")
        : undefined);

  if (chosen) {
    return {
      role,
      providerType: chosen.providerType,
      name: chosen.name,
      baseUrl: chosen.baseUrl,
      apiKey: chosen.apiKeyEncrypted ? decryptSecret(chosen.apiKeyEncrypted) : null,
      modelId: chosen.modelId,
      embeddingDimensions: chosen.embeddingDimensions,
    };
  }

  return resolveEnvFallbackModel(role);
}

export async function getUserChatModel(
  userId: string,
  role: "reasoning" | "fast",
): Promise<{ model: LanguageModel; resolved: ResolvedRoleModel }> {
  const resolved = await resolveUserRoleModel(userId, role);
  if (!resolved) {
    throw new AiModelNotConfiguredError(role);
  }
  return {
    model: createChatModel(resolved),
    resolved,
  };
}

export async function getUserEmbeddingModel(
  userId: string,
): Promise<{ model: EmbeddingModel<string>; resolved: ResolvedRoleModel } | null> {
  const resolved = await resolveUserRoleModel(userId, "embedding");
  if (!resolved) return null;
  try {
    return {
      model: createEmbeddingModel(resolved),
      resolved,
    };
  } catch {
    return null;
  }
}
