/**
 * Postgres rejects text and jsonb values that contain NUL (U+0000) and unpaired UTF-16
 * surrogates ("invalid byte sequence for encoding UTF8: 0x00"). PDF text extraction can
 * produce both, so everything parsed from a document is cleaned before it is stored.
 */

// biome-ignore lint/suspicious/noControlCharactersInRegex: NUL is exactly what we remove
const NUL = /\u0000/g;
const LONE_SURROGATE = /[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/g;

export function cleanPgText(value: string): string {
  return value.replace(NUL, "").replace(LONE_SURROGATE, "\uFFFD");
}

/** Recursively cleans every string (keys included) in a JSON-like value. */
export function cleanPgJson<T>(value: T): T {
  if (typeof value === "string") return cleanPgText(value) as T;
  if (Array.isArray(value)) return value.map((item) => cleanPgJson(item)) as T;
  if (value && typeof value === "object" && !(value instanceof Date)) {
    const out: Record<string, unknown> = {};
    for (const [key, item] of Object.entries(value as Record<string, unknown>)) {
      out[cleanPgText(key)] = cleanPgJson(item);
    }
    return out as T;
  }
  return value;
}

/** Splits rows into fixed-size batches so one INSERT never carries thousands of parameters. */
export function inBatches<T>(rows: T[], size: number): T[][] {
  if (size <= 0) throw new Error("batch size must be positive");
  const batches: T[][] = [];
  for (let i = 0; i < rows.length; i += size) batches.push(rows.slice(i, i + size));
  return batches;
}
