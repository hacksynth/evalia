import { db, sourceChunks, sources, subjects } from "@evalia/db";
import { chunkParsedSections } from "@evalia/parsers";
import { and, eq } from "drizzle-orm";
import { parseSourceDocument, type PdfParserMode } from "@/server/parser-config";
import { cleanPgJson, cleanPgText, inBatches } from "@/server/pg-text";
import { embedTextsForUser } from "@/server/rag";
import { readUploadedFile } from "@/server/storage";

const CHUNK_INSERT_BATCH = 200;

export interface IngestSourceParams {
  sourceId: string;
  userId: string;
  /** Raw bytes when the caller already holds them; otherwise read from storage or pastedText. */
  buffer?: Buffer;
  pastedText?: string;
  requestedParserMode?: PdfParserMode;
  onProgress?: (progress: number, message: string) => Promise<void> | void;
}

export interface IngestSourceResult {
  source: typeof sources.$inferSelect;
  parserId: string;
  chunkCount: number;
  embeddedCount: number;
}

export class SourceGoneError extends Error {
  constructor() {
    super("Source was deleted before it could be parsed");
    this.name = "SourceGoneError";
  }
}

/**
 * Parses, chunks and embeds one source and marks it ready. Safe to run again for the same source
 * (a retried job): chunks from an earlier partial attempt are replaced.
 */
export async function ingestSource(params: IngestSourceParams): Promise<IngestSourceResult> {
  const [source] = await db
    .select()
    .from(sources)
    .where(and(eq(sources.id, params.sourceId), eq(sources.userId, params.userId)));
  if (!source) throw new SourceGoneError();

  const [subject] = await db.select().from(subjects).where(eq(subjects.id, source.subjectId));
  if (!subject) throw new SourceGoneError();

  if (source.parseStatus !== "processing") {
    await db
      .update(sources)
      .set({ parseStatus: "processing", parseError: null, updatedAt: new Date() })
      .where(eq(sources.id, source.id));
  }
  await params.onProgress?.(5, "loading");

  let buffer = params.buffer;
  if (!buffer && source.storageKey) {
    buffer = await readUploadedFile(source.storageKey);
  } else if (!buffer && params.pastedText !== undefined) {
    buffer = Buffer.from(params.pastedText, "utf8");
  }

  await params.onProgress?.(15, "parsing");
  const { parserId, document: parsedDoc } = await parseSourceDocument({
    userId: params.userId,
    sourceType: source.sourceType,
    requestedParserMode: params.requestedParserMode,
    buffer,
    url: source.sourceUrl ?? undefined,
    filename: source.originalFilename ?? source.title,
    mimeType: source.mimeType ?? undefined,
    language: subject.language,
  });

  const chunks = chunkParsedSections(parsedDoc.sections, {
    maxChars: 1400,
    overlapChars: 180,
  })
    .map((chunk) => ({
      ...chunk,
      content: cleanPgText(chunk.content),
      metadata: cleanPgJson(chunk.metadata),
    }))
    .filter((chunk) => chunk.content.trim().length > 0);

  await params.onProgress?.(55, `embedding ${chunks.length} chunks`);
  const { embeddings, fingerprint } = await embedTextsForUser(
    params.userId,
    chunks.map((c) => c.content),
  );

  await params.onProgress?.(85, "saving");
  await db.transaction(async (tx) => {
    await tx.delete(sourceChunks).where(eq(sourceChunks.sourceId, source.id));
    const rows = chunks.map((chunk, idx) => ({
      sourceId: source.id,
      subjectId: source.subjectId,
      chunkIndex: chunk.chunkIndex,
      content: chunk.content,
      tokenCount: chunk.tokenCount,
      metadata: chunk.metadata,
      embedding: embeddings[idx] ?? null,
    }));
    // A 600-page PDF yields thousands of chunks; batching keeps each INSERT small.
    for (const batch of inBatches(rows, CHUNK_INSERT_BATCH)) {
      await tx.insert(sourceChunks).values(batch);
    }
  });

  const [readySource] = await db
    .update(sources)
    .set({
      title: cleanPgText(parsedDoc.title ?? "").trim() || source.title,
      pageCount: parsedDoc.pageCount ?? null,
      parserId,
      parseStatus: "ready",
      parseError: null,
      updatedAt: new Date(),
    })
    .where(eq(sources.id, source.id))
    .returning();

  if (fingerprint && !subject.embeddingModelFingerprint) {
    await db
      .update(subjects)
      .set({ embeddingModelFingerprint: fingerprint, updatedAt: new Date() })
      .where(eq(subjects.id, subject.id));
  }

  return {
    source: readySource!,
    parserId,
    chunkCount: chunks.length,
    embeddedCount: embeddings.filter(Boolean).length,
  };
}

export async function markSourceFailed(sourceId: string, message: string): Promise<void> {
  await db
    .update(sources)
    .set({ parseStatus: "failed", parseError: cleanPgText(message), updatedAt: new Date() })
    .where(eq(sources.id, sourceId));
}
