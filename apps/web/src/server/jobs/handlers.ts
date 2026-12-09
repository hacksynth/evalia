import type { PdfParserMode } from "@/server/parser-config";
import { ingestSource, markSourceFailed, SourceGoneError } from "@/server/source-ingest";
import { type JobHandler, NonRetryableJobError } from "./worker-loop";

function stringField(payload: Record<string, unknown>, key: string): string | undefined {
  const value = payload[key];
  return typeof value === "string" ? value : undefined;
}

const parseSource: JobHandler = {
  async run(job, ctx) {
    const sourceId = stringField(job.payload, "sourceId");
    if (!sourceId || !job.userId) {
      throw new NonRetryableJobError("parse_source job is missing sourceId or userId");
    }
    try {
      const result = await ingestSource({
        sourceId,
        userId: job.userId,
        pastedText: stringField(job.payload, "text"),
        requestedParserMode: stringField(job.payload, "parserMode") as PdfParserMode | undefined,
        onProgress: (progress, message) => ctx.progress(progress, message),
      });
      return {
        sourceId,
        parserId: result.parserId,
        chunkCount: result.chunkCount,
        embeddedCount: result.embeddedCount,
      };
    } catch (err) {
      if (err instanceof SourceGoneError) throw new NonRetryableJobError(err.message);
      throw err;
    }
  },
  async onFinalFailure(job, errorMessage) {
    const sourceId = stringField(job.payload, "sourceId");
    if (sourceId) await markSourceFailed(sourceId, errorMessage);
  },
};

/** Job types the worker can run. Other EvaliaJobType values still run synchronously in their routes. */
export const jobHandlers: Record<string, JobHandler> = {
  parse_source: parseSource,
};
