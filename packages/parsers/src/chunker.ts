import type { ParsedSection, TextChunk } from "./types.ts";

export interface ChunkerOptions {
  maxChars?: number;
  overlapChars?: number;
}

export function estimateTokenCount(text: string): number {
  // Heuristic across CJK (~1.2 chars/token) and Latin (~4 chars/token)
  const cjkMatches = text.match(/[\u4e00-\u9fff\u3040-\u30ff]/g);
  const cjkCount = cjkMatches ? cjkMatches.length : 0;
  const nonCjkCount = Math.max(0, text.length - cjkCount);
  return Math.max(1, Math.ceil(cjkCount * 0.85 + nonCjkCount / 4));
}

export function chunkParsedSections(
  sections: ParsedSection[],
  options: ChunkerOptions = {},
): TextChunk[] {
  const maxChars = options.maxChars ?? 1400;
  const overlapChars = options.overlapChars ?? 180;
  const chunks: TextChunk[] = [];
  let chunkIndex = 0;

  for (const section of sections) {
    const clean = section.content.trim();
    if (!clean) continue;

    if (clean.length <= maxChars) {
      chunks.push({
        chunkIndex: chunkIndex++,
        content: clean,
        tokenCount: estimateTokenCount(clean),
        metadata: {
          pageNumber: section.pageNumber,
          headingPath: section.headingPath,
          charStart: section.charStart ?? 0,
          charEnd: section.charEnd ?? clean.length,
        },
      });
      continue;
    }

    let cursor = 0;
    while (cursor < clean.length) {
      let end = Math.min(clean.length, cursor + maxChars);
      if (end < clean.length) {
        const lastBreak = Math.max(
          clean.lastIndexOf("\n\n", end),
          clean.lastIndexOf("\n", end),
          clean.lastIndexOf("。", end),
          clean.lastIndexOf(". ", end),
        );
        if (lastBreak > cursor + Math.floor(maxChars * 0.5)) {
          end = lastBreak + 1;
        }
      }

      const slice = clean.slice(cursor, end).trim();
      if (slice) {
        chunks.push({
          chunkIndex: chunkIndex++,
          content: slice,
          tokenCount: estimateTokenCount(slice),
          metadata: {
            pageNumber: section.pageNumber,
            headingPath: section.headingPath,
            charStart: (section.charStart ?? 0) + cursor,
            charEnd: (section.charStart ?? 0) + end,
          },
        });
      }

      if (end >= clean.length) break;
      cursor = Math.max(cursor + 1, end - overlapChars);
    }
  }

  return chunks;
}
