import { createAnthropic } from "@ai-sdk/anthropic";
import { createGoogleGenerativeAI } from "@ai-sdk/google";
import { createOpenAI } from "@ai-sdk/openai";
import { createOpenAICompatible } from "@ai-sdk/openai-compatible";
import {
  defaultSettingsMiddleware,
  type EmbeddingModel,
  generateText,
  type LanguageModel,
  wrapLanguageModel,
} from "ai";
import type {
  AiModelRole,
  AiProviderType,
  ProviderTestResult,
  ResolvedProviderConfig,
  ResolvedRoleModel,
} from "./types.ts";

const DEFAULT_OLLAMA_BASE_URL = "http://localhost:11434/v1";

export function createChatModel(config: ResolvedRoleModel): LanguageModel {
  switch (config.providerType) {
    case "openai": {
      const openai = createOpenAI({
        apiKey: config.apiKey ?? undefined,
        baseURL: config.baseUrl ?? undefined,
      });
      // Keep the Chat Completions API (the SDK default is now the Responses API),
      // so OpenAI-compatible proxies configured via baseUrl keep working.
      // Strict JSON schema mode rejects our schemas (optional fields such as a concept
      // node's `children` must all be listed in `required`), and Gemini's OpenAI
      // endpoint enforces it, so send json_schema non-strict and let zod validate.
      return wrapLanguageModel({
        model: openai.chat(config.modelId),
        middleware: defaultSettingsMiddleware({
          settings: { providerOptions: { openai: { strictJsonSchema: false } } },
        }),
      });
    }
    case "anthropic": {
      const anthropic = createAnthropic({
        apiKey: config.apiKey ?? undefined,
        baseURL: config.baseUrl ?? undefined,
      });
      return anthropic(config.modelId);
    }
    case "google": {
      const google = createGoogleGenerativeAI({
        apiKey: config.apiKey ?? undefined,
        baseURL: config.baseUrl ?? undefined,
      });
      return google(config.modelId);
    }
    case "ollama": {
      const ollama = createOpenAICompatible({
        name: "ollama",
        baseURL: config.baseUrl || DEFAULT_OLLAMA_BASE_URL,
        apiKey: config.apiKey || "ollama",
      });
      return ollama(config.modelId);
    }
    case "openai_compatible": {
      if (!config.baseUrl) {
        throw new Error(`Provider "${config.name}" requires baseUrl for openai_compatible mode`);
      }
      const compat = createOpenAICompatible({
        name: config.name,
        baseURL: config.baseUrl,
        apiKey: config.apiKey ?? undefined,
      });
      return compat(config.modelId);
    }
  }
}

export function createEmbeddingModel(config: ResolvedRoleModel): EmbeddingModel {
  switch (config.providerType) {
    case "openai": {
      const openai = createOpenAI({
        apiKey: config.apiKey ?? undefined,
        baseURL: config.baseUrl ?? undefined,
      });
      return openai.embedding(config.modelId);
    }
    case "google": {
      const google = createGoogleGenerativeAI({
        apiKey: config.apiKey ?? undefined,
        baseURL: config.baseUrl ?? undefined,
      });
      return google.textEmbeddingModel(config.modelId);
    }
    case "ollama": {
      const ollama = createOpenAICompatible({
        name: "ollama",
        baseURL: config.baseUrl || DEFAULT_OLLAMA_BASE_URL,
        apiKey: config.apiKey || "ollama",
      });
      return ollama.textEmbeddingModel(config.modelId);
    }
    case "openai_compatible": {
      if (!config.baseUrl) {
        throw new Error(`Provider "${config.name}" requires baseUrl for embeddings`);
      }
      const compat = createOpenAICompatible({
        name: config.name,
        baseURL: config.baseUrl,
        apiKey: config.apiKey ?? undefined,
      });
      return compat.textEmbeddingModel(config.modelId);
    }
    case "anthropic": {
      throw new Error("Anthropic does not provide native embedding models; route embedding to OpenAI, Google, Ollama, or an OpenAI-compatible provider.");
    }
  }
}

/**
 * Provider options that ask the embedding endpoint for vectors of exactly `dimensions`
 * length, so they fit the pgvector column (EMBEDDING_DIMENSIONS, default 1536).
 * Gemini embeddings default to 3072 and OpenAI text-embedding-3-large to 3072,
 * which would otherwise be discarded as a dimension mismatch.
 */
export function embeddingProviderOptions(
  config: ResolvedRoleModel,
  dimensions: number,
): Record<string, Record<string, number>> {
  switch (config.providerType) {
    case "google":
      return { google: { outputDimensionality: dimensions } };
    case "openai":
      return { openai: { dimensions } };
    case "ollama":
    case "openai_compatible": {
      const name = config.providerType === "ollama" ? "ollama" : config.name;
      return {
        [name]: { dimensions },
        openaiCompatible: { dimensions },
      };
    }
    default:
      return {};
  }
}

export function resolveEnvFallbackModel(role: AiModelRole): ResolvedRoleModel | null {
  const providerType = process.env.EVALIA_DEFAULT_PROVIDER as AiProviderType | undefined;
  if (!providerType) return null;

  const modelId =
    role === "reasoning"
      ? process.env.EVALIA_DEFAULT_REASONING_MODEL
      : role === "fast"
        ? process.env.EVALIA_DEFAULT_FAST_MODEL
        : process.env.EVALIA_DEFAULT_EMBEDDING_MODEL;

  if (!modelId) return null;

  return {
    role,
    providerType,
    name: `env:${providerType}`,
    apiKey: process.env.EVALIA_DEFAULT_API_KEY ?? null,
    baseUrl: process.env.EVALIA_DEFAULT_BASE_URL ?? null,
    modelId,
    embeddingDimensions:
      role === "embedding" ? Number(process.env.EMBEDDING_DIMENSIONS ?? 1536) : null,
  };
}

export function getSuggestedTestModel(providerType: AiProviderType): string {
  switch (providerType) {
    case "openai":
      return "gpt-4o-mini";
    case "anthropic":
      return "claude-3-5-haiku-latest";
    case "google":
      return "gemini-2.5-flash";
    case "ollama":
      return "qwen2.5:7b";
    case "openai_compatible":
      return "gpt-4o-mini";
  }
}

export async function testProviderConnection(
  config: ResolvedProviderConfig,
  modelId?: string,
): Promise<ProviderTestResult> {
  const resolvedModel = modelId?.trim() || getSuggestedTestModel(config.providerType);
  const start = Date.now();
  try {
    const model = createChatModel({
      ...config,
      role: "fast",
      modelId: resolvedModel,
    });
    const { text } = await generateText({
      model,
      prompt: "Reply with exactly: OK",
      maxOutputTokens: 16,
    });
    return {
      ok: true,
      latencyMs: Date.now() - start,
      modelUsed: resolvedModel,
      message: text.trim() || "Connected",
    };
  } catch (err) {
    return {
      ok: false,
      latencyMs: Date.now() - start,
      modelUsed: resolvedModel,
      message: err instanceof Error ? err.message : String(err),
    };
  }
}
