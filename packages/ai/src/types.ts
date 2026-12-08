export type AiProviderType =
  | "openai"
  | "anthropic"
  | "google"
  | "openai_compatible"
  | "ollama";

export type AiModelRole = "reasoning" | "fast" | "embedding";

export interface ResolvedProviderConfig {
  providerType: AiProviderType;
  name: string;
  baseUrl?: string | null;
  apiKey?: string | null;
}

export interface ResolvedRoleModel extends ResolvedProviderConfig {
  role: AiModelRole;
  modelId: string;
  embeddingDimensions?: number | null;
}

export interface ProviderTestResult {
  ok: boolean;
  latencyMs: number;
  modelUsed: string;
  message: string;
}
