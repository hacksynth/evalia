import { generateObject, generateText, type LanguageModel } from "ai";
import { z } from "zod";

/**
 * Explicit JSON-only instructions appended to every structured-generation system prompt.
 *
 * `generateObject` normally relies on the provider honoring `response_format: json_schema`.
 * OpenAI-compatible gateways (e.g. DeepSeek proxies) frequently ignore that field and return
 * plain Markdown unless the prompt itself demands JSON, so we always state the contract in
 * text and include the JSON Schema when we can derive it from the zod schema.
 */
export function jsonOutputInstruction(schema: z.ZodType): string {
  const schemaHint = describeSchema(schema);
  const lines = [
    "OUTPUT FORMAT: Respond with ONLY a single valid JSON value (no Markdown, no code fences, no commentary before or after the JSON).",
    "Every required property listed below must be present; do not omit fields or wrap the result in extra keys unless the schema defines them.",
  ];
  if (schemaHint) {
    lines.push(`It must validate against this JSON Schema:\n${schemaHint}`);
  }
  return lines.join("\n");
}

function describeSchema(schema: z.ZodType): string | null {
  const toJSONSchema = (z as unknown as {
    toJSONSchema?: (input: unknown, options?: Record<string, unknown>) => unknown;
  }).toJSONSchema;
  if (typeof toJSONSchema !== "function") return null;
  try {
    const jsonSchema = toJSONSchema(schema, { io: "input" });
    const text = JSON.stringify(jsonSchema);
    // Keep prompts bounded; recursive/verbose schemas still work via the field rules callers
    // already put in their system prompts.
    return text.length <= 8000 ? text : null;
  } catch {
    return null;
  }
}

/**
 * Finds the first complete JSON value embedded in arbitrary model text: handles fenced
 * ```json blocks, leading/trailing prose and braces inside JSON strings.
 */
export function extractJsonValue(text: string): unknown {
  const candidates: string[] = [];
  for (const match of text.matchAll(/```(?:json)?\s*([\s\S]*?)```/gi)) {
    const body = match[1]?.trim();
    if (body) candidates.push(body);
  }
  candidates.push(text.trim());

  for (const candidate of candidates) {
    if (!candidate) continue;
    try {
      return JSON.parse(candidate);
    } catch {
      // Fall through to the balanced-brace scan below.
    }
    for (let start = 0; start < candidate.length; start++) {
      const first = candidate[start];
      if (first !== "{" && first !== "[") continue;
      const end = findBalancedEnd(candidate, start);
      if (end === -1) continue;
      try {
        return JSON.parse(candidate.slice(start, end + 1));
      } catch {
        // Try the next opening bracket.
      }
    }
  }
  return undefined;
}

function findBalancedEnd(text: string, start: number): number {
  const stack: string[] = [];
  let inString = false;
  let escaped = false;
  for (let i = start; i < text.length; i++) {
    const ch = text[i]!;
    if (inString) {
      if (escaped) escaped = false;
      else if (ch === "\\") escaped = true;
      else if (ch === '"') inString = false;
      continue;
    }
    if (ch === '"') {
      inString = true;
    } else if (ch === "{" || ch === "[") {
      stack.push(ch === "{" ? "}" : "]");
    } else if (ch === "}" || ch === "]") {
      if (stack.pop() !== ch) return -1;
      if (stack.length === 0) return i;
    }
  }
  return -1;
}

function parseWithSchema<T>(schema: z.ZodType<T>, text: string): T | null {
  const value = extractJsonValue(text);
  if (value === undefined) return null;
  const parsed = schema.safeParse(value);
  return parsed.success ? parsed.data : null;
}

/** Returns the raw text the model produced when `generateObject` could not parse JSON. */
function responseTextOf(err: unknown): string | null {
  if (!err || typeof err !== "object") return null;
  const record = err as { text?: unknown; cause?: unknown };
  if (typeof record.text === "string" && record.text.trim()) return record.text;
  if (record.cause && typeof record.cause === "object") {
    const causeText = (record.cause as { text?: unknown }).text;
    if (typeof causeText === "string" && causeText.trim()) return causeText;
  }
  return null;
}

function snippetOf(text: string, max = 160): string {
  const normalized = text.replace(/\s+/g, " ").trim();
  return normalized.length > max ? `${normalized.slice(0, max)}…` : normalized;
}

async function repairWithText<T>(params: {
  model: LanguageModel;
  schema: z.ZodType<T>;
  rawText: string;
  parseError: string;
}): Promise<T | null> {
  const schemaHint = describeSchema(params.schema);
  const truncated =
    params.rawText.length > 12000
      ? `${params.rawText.slice(0, 12000)}\n...[truncated]`
      : params.rawText;
  const prompt = [
    "Your previous response was not valid JSON for the required schema.",
    "Convert it into a single valid JSON value that satisfies the schema below.",
    "Return ONLY the JSON value — no Markdown fences, no headings, no commentary.",
    schemaHint ? `JSON Schema:\n${schemaHint}` : null,
    `Previous response:\n${truncated}`,
    `JSON/validation error:\n${params.parseError.slice(0, 500)}`,
  ]
    .filter(Boolean)
    .join("\n\n");

  try {
    const { text } = await generateText({ model: params.model, prompt });
    return parseWithSchema(params.schema, text);
  } catch {
    return null;
  }
}

export interface GenerateJsonObjectOptions<Schema extends z.ZodType> {
  model: LanguageModel;
  schema: Schema;
  system?: string;
  prompt: string;
  maxOutputTokens?: number;
}

/**
 * `generateObject` with two provider-independent safety nets:
 * 1. the system prompt always states the JSON-only contract (plus the JSON Schema);
 * 2. if the provider still ignores structured output and returns Markdown/prose, we extract
 *    an embedded JSON object or make one repair call before failing with a useful preview.
 */
export async function generateJsonObject<Schema extends z.ZodType>(
  options: GenerateJsonObjectOptions<Schema>,
): Promise<{ object: z.infer<Schema> }> {
  const instruction = jsonOutputInstruction(options.schema);
  const system = options.system ? `${options.system}\n\n${instruction}` : instruction;

  try {
    const { object } = await generateObject({
      model: options.model,
      schema: options.schema,
      system,
      prompt: options.prompt,
      ...(options.maxOutputTokens !== undefined
        ? { maxOutputTokens: options.maxOutputTokens }
        : {}),
    } as Parameters<typeof generateObject>[0]);
    return { object: object as z.infer<Schema> };
  } catch (err) {
    const rawText = responseTextOf(err);
    if (!rawText) throw err;

    const extracted = parseWithSchema(options.schema, rawText);
    if (extracted !== null) return { object: extracted as z.infer<Schema> };

    const parseError = err instanceof Error ? err.message : String(err);
    const repaired = await repairWithText({
      model: options.model,
      schema: options.schema,
      rawText,
      parseError,
    });
    if (repaired !== null) return { object: repaired as z.infer<Schema> };

    throw new Error(
      `Model returned non-JSON output for the requested schema (started with: "${snippetOf(rawText)}"); JSON repair attempt also failed.`,
    );
  }
}
