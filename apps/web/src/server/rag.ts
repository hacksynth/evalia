import { embed, embedMany, embeddingProviderOptions } from "@evalia/ai";
import { type ChunkMetadata, db, type SourceCitation, sourceChunks, sources } from "@evalia/db";
import { eq, sql } from "drizzle-orm";
import { getUserEmbeddingModel } from "./ai-router";

export interface RetrievedChunk {
  chunkId: string;
  sourceId: string;
  sourceTitle: string;
  content: string;
  metadata: ChunkMetadata;
  score: number;
}

const EXPECTED_EMBEDDING_DIM = Number(process.env.EMBEDDING_DIMENSIONS ?? 1536);

export async function embedTextsForUser(
  userId: string,
  texts: string[],
): Promise<{ embeddings: Array<number[] | null>; fingerprint: string | null }> {
  if (texts.length === 0) return { embeddings: [], fingerprint: null };

  const emb = await getUserEmbeddingModel(userId);
  if (!emb) {
    return { embeddings: texts.map(() => null), fingerprint: null };
  }

  try {
    const { embeddings } = await embedMany({
      model: emb.model,
      values: texts,
      providerOptions: embeddingProviderOptions(emb.resolved, EXPECTED_EMBEDDING_DIM),
    });

    const normalized = embeddings.map((vec) =>
      vec.length === EXPECTED_EMBEDDING_DIM ? vec : null,
    );
    return {
      embeddings: normalized,
      fingerprint: `${emb.resolved.providerType}:${emb.resolved.modelId}:${embeddings[0]?.length ?? EXPECTED_EMBEDDING_DIM}`,
    };
  } catch {
    return { embeddings: texts.map(() => null), fingerprint: null };
  }
}

/**
 * Hybrid RAG retrieval: combines pgvector cosine similarity + Postgres FTS via RRF.
 * Gracefully falls back to FTS / top chunks if no embedding model is configured.
 */
export async function retrieveSubjectChunks(params: {
  userId: string;
  subjectId: string;
  query: string;
  limit?: number;
}): Promise<RetrievedChunk[]> {
  const limit = params.limit ?? 6;
  const candidateLimit = Math.max(12, limit * 3);
  const rrfK = 60;
  const scoreMap = new Map<string, { item: RetrievedChunk; rrf: number }>();

  // 1. Vector search (if embedding model is available)
  const emb = await getUserEmbeddingModel(params.userId);
  if (emb && params.query.trim()) {
    try {
      const { embedding } = await embed({
        model: emb.model,
        value: params.query.slice(0, 2000),
        providerOptions: embeddingProviderOptions(emb.resolved, EXPECTED_EMBEDDING_DIM),
      });

      if (embedding.length === EXPECTED_EMBEDDING_DIM) {
        const vectorLiteral = `[${embedding.join(",")}]`;
        const vectorRows = await db.execute(sql`
          SELECT
            sc.id AS chunk_id,
            sc.source_id,
            s.title AS source_title,
            sc.content,
            sc.metadata
          FROM source_chunks sc
          INNER JOIN sources s ON s.id = sc.source_id
          WHERE sc.subject_id = ${params.subjectId}::uuid
            AND sc.embedding IS NOT NULL
          ORDER BY sc.embedding <=> ${vectorLiteral}::vector
          LIMIT ${candidateLimit}
        `);

        vectorRows.rows.forEach((raw, idx) => {
          const row = raw as {
            chunk_id: string;
            source_id: string;
            source_title: string;
            content: string;
            metadata: ChunkMetadata;
          };
          const item: RetrievedChunk = {
            chunkId: row.chunk_id,
            sourceId: row.source_id,
            sourceTitle: row.source_title,
            content: row.content,
            metadata: row.metadata ?? {},
            score: 0,
          };
          scoreMap.set(row.chunk_id, { item, rrf: 1 / (rrfK + idx + 1) });
        });
      }
    } catch {
      // Fall through to FTS retrieval
    }
  }

  // 2. PostgreSQL full-text search (tsvector)
  if (params.query.trim()) {
    const ftsRows = await db.execute(sql`
      SELECT
        sc.id AS chunk_id,
        sc.source_id,
        s.title AS source_title,
        sc.content,
        sc.metadata
      FROM source_chunks sc
      INNER JOIN sources s ON s.id = sc.source_id
      WHERE sc.subject_id = ${params.subjectId}::uuid
        AND sc.content_tsv @@ plainto_tsquery('simple', ${params.query.slice(0, 500)})
      ORDER BY ts_rank(sc.content_tsv, plainto_tsquery('simple', ${params.query.slice(0, 500)})) DESC
      LIMIT ${candidateLimit}
    `);

    ftsRows.rows.forEach((raw, idx) => {
      const row = raw as {
        chunk_id: string;
        source_id: string;
        source_title: string;
        content: string;
        metadata: ChunkMetadata;
      };
      const add = 1 / (rrfK + idx + 1);
      const existing = scoreMap.get(row.chunk_id);
      if (existing) {
        existing.rrf += add;
      } else {
        scoreMap.set(row.chunk_id, {
          item: {
            chunkId: row.chunk_id,
            sourceId: row.source_id,
            sourceTitle: row.source_title,
            content: row.content,
            metadata: row.metadata ?? {},
            score: 0,
          },
          rrf: add,
        });
      }
    });
  }

  // 3. Fallback: if neither vector nor FTS matched (e.g., CJK query without tokenizer or small doc), take leading chunks
  if (scoreMap.size === 0) {
    const fallback = await db
      .select({
        chunkId: sourceChunks.id,
        sourceId: sourceChunks.sourceId,
        sourceTitle: sources.title,
        content: sourceChunks.content,
        metadata: sourceChunks.metadata,
      })
      .from(sourceChunks)
      .innerJoin(sources, eq(sourceChunks.sourceId, sources.id))
      .where(eq(sourceChunks.subjectId, params.subjectId))
      .limit(limit);

    return fallback.map((row, idx) => ({
      chunkId: row.chunkId,
      sourceId: row.sourceId,
      sourceTitle: row.sourceTitle,
      content: row.content,
      metadata: row.metadata ?? {},
      score: 1 / (idx + 1),
    }));
  }

  return [...scoreMap.values()]
    .sort((a, b) => b.rrf - a.rrf)
    .slice(0, limit)
    .map(({ item, rrf }) => ({ ...item, score: rrf }));
}

export function chunksToCitations(chunks: RetrievedChunk[]): SourceCitation[] {
  return chunks.map((c) => ({
    chunkId: c.chunkId,
    sourceId: c.sourceId,
    sourceTitle: c.sourceTitle,
    pageNumber: c.metadata.pageNumber,
    headingPath: c.metadata.headingPath,
    excerpt: c.content.slice(0, 320),
  }));
}
