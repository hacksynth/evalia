import { db, exams, sources, subjects } from "@evalia/db";
import { and, eq, inArray } from "drizzle-orm";

type JobRow = {
  id: string;
  jobType: string;
  payload: unknown;
  status: string;
  progress: number;
  progressMessage: string | null;
  attempts: number;
  maxAttempts: number;
  runAfter: Date;
  lockedBy: string | null;
  result: unknown;
  errorMessage: string | null;
  createdAt: Date;
  updatedAt: Date;
};

export interface JobView {
  id: string;
  jobType: string;
  status: string;
  progress: number;
  progressMessage: string | null;
  attempts: number;
  maxAttempts: number;
  runAfter: string;
  lockedBy: string | null;
  result: unknown;
  errorMessage: string | null;
  createdAt: string;
  updatedAt: string;
  /** What the job works on, for display (source title, subject title, exam title). */
  target: { kind: "source" | "subject" | "exam"; id: string; title: string; subjectId?: string } | null;
}

function field(payload: unknown, key: string): string | undefined {
  if (!payload || typeof payload !== "object") return undefined;
  const value = (payload as Record<string, unknown>)[key];
  return typeof value === "string" ? value : undefined;
}

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const ids = (values: Array<string | undefined>) =>
  [...new Set(values.filter((v): v is string => !!v && UUID_RE.test(v)))];

/** Serializes jobs and resolves the titles of what each one works on (only the user's own rows). */
export async function describeJobs(rows: JobRow[], userId: string): Promise<JobView[]> {
  const sourceIds = ids(rows.map((r) => field(r.payload, "sourceId")));
  const subjectIds = ids(rows.map((r) => field(r.payload, "subjectId")));
  const examIds = ids(rows.map((r) => field(r.payload, "examId")));

  const [sourceRows, subjectRows, examRows] = await Promise.all([
    sourceIds.length
      ? db
          .select({ id: sources.id, title: sources.title, subjectId: sources.subjectId })
          .from(sources)
          .where(and(inArray(sources.id, sourceIds), eq(sources.userId, userId)))
      : [],
    subjectIds.length
      ? db
          .select({ id: subjects.id, title: subjects.title })
          .from(subjects)
          .where(and(inArray(subjects.id, subjectIds), eq(subjects.userId, userId)))
      : [],
    examIds.length
      ? db
          .select({ id: exams.id, title: exams.title, subjectId: exams.subjectId })
          .from(exams)
          .where(and(inArray(exams.id, examIds), eq(exams.userId, userId)))
      : [],
  ]);
  const sourceMap = new Map(sourceRows.map((r) => [r.id, r]));
  const subjectMap = new Map(subjectRows.map((r) => [r.id, r]));
  const examMap = new Map(examRows.map((r) => [r.id, r]));

  return rows.map((row) => {
    const sourceId = field(row.payload, "sourceId");
    const subjectId = field(row.payload, "subjectId");
    const examId = field(row.payload, "examId");
    let target: JobView["target"] = null;
    const source = sourceId ? sourceMap.get(sourceId) : undefined;
    const subject = subjectId ? subjectMap.get(subjectId) : undefined;
    const exam = examId ? examMap.get(examId) : undefined;
    if (source) target = { kind: "source", id: source.id, title: source.title, subjectId: source.subjectId };
    else if (exam) target = { kind: "exam", id: exam.id, title: exam.title, subjectId: exam.subjectId };
    else if (subject) target = { kind: "subject", id: subject.id, title: subject.title, subjectId: subject.id };

    return {
      id: row.id,
      jobType: row.jobType,
      status: row.status,
      progress: row.progress,
      progressMessage: row.progressMessage,
      attempts: row.attempts,
      maxAttempts: row.maxAttempts,
      runAfter: row.runAfter.toISOString(),
      lockedBy: row.lockedBy,
      result: row.result,
      errorMessage: row.errorMessage,
      createdAt: row.createdAt.toISOString(),
      updatedAt: row.updatedAt.toISOString(),
      target,
    };
  });
}
