import {
  computeConceptMastery,
  type ExamScoreSample,
  type FsrsCardSnapshot,
  type MasteryStatus,
  rollupTreeMastery,
} from "@evalia/core";
import { conceptNodes, db, examQuestions, exams, practiceItems } from "@evalia/db";
import { and, eq } from "drizzle-orm";

/**
 * Recomputes leaf mastery scores using dual-layer FSRS retrievability + time-decayed exam scores,
 * rolls up scores across the Knowledge Concept Tree, and persists updated states.
 */
export async function recomputeSubjectMastery(
  subjectId: string,
  userId: string,
  now: Date = new Date(),
): Promise<Map<string, { score: number; status: MasteryStatus }>> {
  const nodes = await db
    .select()
    .from(conceptNodes)
    .where(eq(conceptNodes.subjectId, subjectId));

  if (nodes.length === 0) {
    return new Map();
  }

  const items = await db
    .select()
    .from(practiceItems)
    .where(
      and(
        eq(practiceItems.subjectId, subjectId),
        eq(practiceItems.userId, userId),
        eq(practiceItems.isSuspended, false),
      ),
    );

  const gradedExamRows = await db
    .select({
      conceptNodeId: examQuestions.conceptNodeId,
      earnedPoints: examQuestions.earnedPoints,
      points: examQuestions.points,
      submittedAt: exams.submittedAt,
    })
    .from(examQuestions)
    .innerJoin(exams, eq(examQuestions.examId, exams.id))
    .where(
      and(
        eq(exams.subjectId, subjectId),
        eq(exams.userId, userId),
        eq(exams.status, "graded"),
      ),
    );

  const cardsByNode = new Map<string, FsrsCardSnapshot[]>();
  for (const item of items) {
    const list = cardsByNode.get(item.conceptNodeId) ?? [];
    list.push({
      fsrsState: item.fsrsState,
      dueAt: item.dueAt,
      stability: item.stability,
      difficulty: item.difficulty,
      elapsedDays: item.elapsedDays,
      scheduledDays: item.scheduledDays,
      reps: item.reps,
      lapses: item.lapses,
      lastReviewAt: item.lastReviewAt,
    });
    cardsByNode.set(item.conceptNodeId, list);
  }

  const samplesByNode = new Map<string, ExamScoreSample[]>();
  for (const row of gradedExamRows) {
    if (row.earnedPoints === null || row.points <= 0 || !row.submittedAt) continue;
    const list = samplesByNode.get(row.conceptNodeId) ?? [];
    list.push({
      scoreRatio: row.earnedPoints / row.points,
      submittedAt: row.submittedAt,
    });
    samplesByNode.set(row.conceptNodeId, list);
  }

  const leafInputs = nodes.map((node) => {
    const cards = cardsByNode.get(node.id) ?? [];
    const examSamples = samplesByNode.get(node.id) ?? [];
    const computed = computeConceptMastery({
      hasStudiedLesson: node.lessonStatus === "ready" || Boolean(node.lessonMarkdown?.trim()),
      previousStatus: node.masteryStatus,
      cards,
      examSamples,
      now,
    });
    return {
      id: node.id,
      parentId: node.parentId,
      score: computed.score,
      status: computed.status,
      weight: Math.max(1, cards.length + examSamples.length),
    };
  });

  const rolled = rollupTreeMastery(leafInputs);

  await Promise.all(
    nodes.map((node) => {
      const next = rolled.get(node.id);
      if (!next) return Promise.resolve();
      return db
        .update(conceptNodes)
        .set({
          masteryScore: next.score,
          masteryStatus: next.status,
          masteryUpdatedAt: now,
          updatedAt: now,
        })
        .where(eq(conceptNodes.id, node.id));
    }),
  );

  return rolled;
}
