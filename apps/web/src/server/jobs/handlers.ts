import { AiModelNotConfiguredError } from "@/server/ai-router";
import { generateConceptTree, SubjectGoneError } from "@/server/concept-tree";
import { ExamGoneError, gradeExam, markExamGradingFailed } from "@/server/exam-grading";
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

const generateConceptTreeJob: JobHandler = {
  async run(job, ctx) {
    const subjectId = stringField(job.payload, "subjectId");
    if (!subjectId || !job.userId) {
      throw new NonRetryableJobError("generate_concept_tree job is missing subjectId or userId");
    }
    try {
      const { insertedCount, nodes } = await generateConceptTree({
        subjectId,
        userId: job.userId,
        replaceExisting: job.payload.replaceExisting === true,
        goalOverride: stringField(job.payload, "goalOverride"),
        onProgress: (progress, message) => ctx.progress(progress, message),
      });
      return { subjectId, insertedCount, nodeCount: nodes.length };
    } catch (err) {
      if (err instanceof SubjectGoneError || err instanceof AiModelNotConfiguredError) {
        throw new NonRetryableJobError(err.message);
      }
      throw err;
    }
  },
};

const gradeExamJob: JobHandler = {
  async run(job, ctx) {
    const examId = stringField(job.payload, "examId");
    if (!examId || !job.userId) {
      throw new NonRetryableJobError("grade_exam job is missing examId or userId");
    }
    try {
      const { exam, syncedMistakeCount } = await gradeExam({
        examId,
        userId: job.userId,
        onProgress: (progress, message) => ctx.progress(progress, message),
      });
      return { examId, percentageScore: exam.percentageScore, syncedMistakeCount };
    } catch (err) {
      if (err instanceof ExamGoneError) throw new NonRetryableJobError(err.message);
      throw err;
    }
  },
  async onFinalFailure(job) {
    const examId = stringField(job.payload, "examId");
    if (examId) await markExamGradingFailed(examId);
  },
};

/** Job types the worker can run. Other EvaliaJobType values still run synchronously in their routes. */
export const jobHandlers: Record<string, JobHandler> = {
  parse_source: parseSource,
  generate_concept_tree: generateConceptTreeJob,
  grade_exam: gradeExamJob,
};
