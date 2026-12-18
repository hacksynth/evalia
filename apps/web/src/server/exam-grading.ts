import {
  buildRubricGradingPrompt,
  diagnosticSynthesisSchema,
  generateJsonObject,
  languageInstruction,
  rubricGradingOutputSchema,
} from "@evalia/ai";
import {
  createInitialFsrsCard,
  gradeObjectiveQuestion,
  mapExamScoreToFsrsRating,
  schedulePracticeReview,
} from "@evalia/core";
import {
  conceptNodes,
  db,
  type DiagnosticReport,
  examQuestions,
  exams,
  practiceItems,
  practiceReviews,
  subjects,
} from "@evalia/db";
import { and, asc, eq } from "drizzle-orm";
import { getUserChatModel } from "@/server/ai-router";
import { recomputeSubjectMastery } from "@/server/mastery-service";

export class ExamGoneError extends Error {
  constructor() {
    super("Exam was deleted before it could be graded");
    this.name = "ExamGoneError";
  }
}

export interface GradeExamParams {
  examId: string;
  userId: string;
  onProgress?: (progress: number, message: string) => Promise<void> | void;
}

/**
 * Grades a submitted exam (objective + rubric AI), syncs mistakes into FSRS, recomputes mastery
 * and writes the diagnostic report. Answers must already be saved on exam_questions. Safe to run
 * again after a crash: questions graded by an earlier attempt are kept, not re-graded.
 */
export async function gradeExam({ examId, userId, onProgress }: GradeExamParams) {
  const [row] = await db
    .select({ exam: exams, subject: subjects })
    .from(exams)
    .innerJoin(subjects, eq(exams.subjectId, subjects.id))
    .where(and(eq(exams.id, examId), eq(exams.userId, userId)));
  if (!row) throw new ExamGoneError();
  const { exam, subject } = row;
  if (exam.status === "graded") {
    return { exam, syncedMistakeCount: 0 };
  }

  const now = exam.submittedAt ?? new Date();
  await onProgress?.(5, "loading");

  // Snapshot mastery before grading for before->after delta report
  const beforeNodes = await db
    .select()
    .from(conceptNodes)
    .where(eq(conceptNodes.subjectId, subject.id));
  const masteryBeforeMap = new Map(beforeNodes.map((n) => [n.id, n.masteryScore]));
  const nodeTitleMap = new Map(beforeNodes.map((n) => [n.id, n.title]));

  const questions = await db
    .select()
    .from(examQuestions)
    .where(eq(examQuestions.examId, examId))
    .orderBy(asc(examQuestions.orderIndex));

  let reasoningModel: Awaited<ReturnType<typeof getUserChatModel>>["model"] | null = null;
  try {
    reasoningModel = (await getUserChatModel(userId, "reasoning")).model;
  } catch {
    reasoningModel = null;
  }

  let totalEarned = 0;
  let totalPoints = 0;
  let syncedMistakeCount = 0;

  let gradedCount = 0;
  for (const q of questions) {
    totalPoints += q.points;
    // A retried job resumes where the last attempt stopped; graded questions keep their result.
    if (q.gradingStatus === "graded") {
      totalEarned += q.earnedPoints ?? 0;
      if (q.syncedPracticeItemId) syncedMistakeCount++;
      gradedCount++;
      continue;
    }
    const answerValue = q.userAnswer;

    let earnedPoints = 0;
    let scoreRatio = 0;
    let gradingDetail: Record<string, unknown> = {};

    if (
      q.questionType === "single_choice" ||
      q.questionType === "multiple_choice" ||
      q.questionType === "fill_blank"
    ) {
      const normalizedAnswer =
        Array.isArray(answerValue)
          ? answerValue.map(String)
          : typeof answerValue === "string"
            ? answerValue
            : "";

      const graded = gradeObjectiveQuestion({
        questionType: q.questionType,
        points: q.points,
        correctOptionIds: q.promptData.correctOptionIds,
        acceptedAnswers: q.promptData.acceptedAnswers,
        userAnswer: normalizedAnswer,
      });

      earnedPoints = graded.earnedPoints;
      scoreRatio = graded.scoreRatio;
      gradingDetail = {
        type: "objective",
        isCorrect: graded.isCorrect,
        explanation: q.promptData.explanation,
      };
    } else {
      // Subjective short_answer graded via Rubric AI
      const textAnswer = typeof answerValue === "string" ? answerValue.trim() : "";
      if (!textAnswer) {
        earnedPoints = 0;
        scoreRatio = 0;
        gradingDetail = {
          type: "rubric",
          overallFeedback:
            subject.language === "zh-CN" ? "未作答。" : "No answer submitted.",
          criteriaResults: [],
        };
      } else if (reasoningModel) {
        const rubric =
          q.rubric && q.rubric.length > 0
            ? q.rubric
            : [
                {
                  id: "core",
                  criterion: "Conceptual accuracy and completeness",
                  weight: q.points,
                  expectedKeyPoints: [q.promptData.answer ?? q.promptData.explanation],
                },
              ];
        try {
          const { system, prompt } = buildRubricGradingPrompt({
            conceptTitle: nodeTitleMap.get(q.conceptNodeId) ?? subject.title,
            question: q.promptData.question,
            referenceAnswer: q.promptData.answer,
            rubric,
            userAnswer: textAnswer,
            locale: subject.language,
          });
          const { object } = await generateJsonObject({
            model: reasoningModel,
            schema: rubricGradingOutputSchema,
            system,
            prompt,
          });
          scoreRatio = object.totalScoreRatio;
          earnedPoints = Math.round(q.points * scoreRatio * 10) / 10;
          gradingDetail = { type: "rubric", ...object };
        } catch (err) {
          gradingDetail = {
            type: "rubric_error",
            error: err instanceof Error ? err.message : "AI grading failed",
          };
        }
      } else {
        gradingDetail = {
          type: "rubric_unconfigured",
          overallFeedback: "Reasoning model not configured for subjective grading.",
        };
      }
    }

    totalEarned += earnedPoints;

    // Automatic FSRS feedback loop for mistakes (scoreRatio < 0.7)
    let syncedPracticeItemId: string | null = q.syncedPracticeItemId;
    const penaltyRating = mapExamScoreToFsrsRating(scoreRatio);

    if (penaltyRating !== null) {
      if (q.sourcePracticeItemId) {
        const [existingItem] = await db
          .select()
          .from(practiceItems)
          .where(
            and(
              eq(practiceItems.id, q.sourcePracticeItemId),
              eq(practiceItems.userId, userId),
            ),
          );
        if (existingItem) {
          const fsrsBefore = {
            fsrsState: existingItem.fsrsState,
            dueAt: existingItem.dueAt,
            stability: existingItem.stability,
            difficulty: existingItem.difficulty,
            elapsedDays: existingItem.elapsedDays,
            scheduledDays: existingItem.scheduledDays,
            reps: existingItem.reps,
            lapses: existingItem.lapses,
            lastReviewAt: existingItem.lastReviewAt,
          };
          const fsrsAfter = schedulePracticeReview(fsrsBefore, penaltyRating, now);
          await db.insert(practiceReviews).values({
            practiceItemId: existingItem.id,
            userId: userId,
            reviewedAt: now,
            reviewMode: "exam_sync",
            renderedPrompt: q.promptData,
            userAnswer: answerValue ?? null,
            isCorrect: false,
            aiScore: scoreRatio,
            aiFeedback: gradingDetail,
            rating: penaltyRating,
            fsrsBefore,
            fsrsAfter,
          });
          await db
            .update(practiceItems)
            .set({ ...fsrsAfter, dueAt: now, updatedAt: now })
            .where(eq(practiceItems.id, existingItem.id));
          syncedPracticeItemId = existingItem.id;
          syncedMistakeCount++;
        }
      } else {
        // Convert newly missed exam question into an immediate due FSRS practice item
        const [createdItem] = await db
          .insert(practiceItems)
          .values({
            subjectId: subject.id,
            conceptNodeId: q.conceptNodeId,
            userId: userId,
            itemType: q.questionType,
            promptData: q.promptData,
            rubric: q.rubric ?? null,
            allowVariants: true,
            origin: "exam_mistake",
            ...createInitialFsrsCard(now),
          })
          .returning();
        syncedPracticeItemId = createdItem?.id ?? null;
        if (syncedPracticeItemId) syncedMistakeCount++;
      }
    }

    await db
      .update(examQuestions)
      .set({
        userAnswer: answerValue ?? null,
        earnedPoints,
        gradingStatus: "graded",
        gradingDetail,
        syncedPracticeItemId,
      })
      .where(eq(examQuestions.id, q.id));

    gradedCount++;
    await onProgress?.(
      10 + Math.round((gradedCount / Math.max(1, questions.length)) * 75),
      `graded ${gradedCount}/${questions.length}`,
    );
  }

  const percentageScore =
    totalPoints > 0 ? Math.round((totalEarned / totalPoints) * 1000) / 10 : 0;

  // Mark graded first so recomputeSubjectMastery picks up this exam's scores!
  await db
    .update(exams)
    .set({
      status: "graded",
      earnedPoints: Math.round(totalEarned * 10) / 10,
      totalPoints,
      percentageScore,
      feedbackSyncedAt: now,
      updatedAt: now,
    })
    .where(eq(exams.id, examId));

  const afterMasteryMap = await recomputeSubjectMastery(subject.id, userId, now);

  // Build per-concept breakdown
  const gradedQuestions = await db
    .select()
    .from(examQuestions)
    .where(eq(examQuestions.examId, examId));

  const conceptStats = new Map<
    string,
    { earnedPoints: number; totalPoints: number }
  >();
  for (const gq of gradedQuestions) {
    const stat = conceptStats.get(gq.conceptNodeId) ?? { earnedPoints: 0, totalPoints: 0 };
    stat.earnedPoints += gq.earnedPoints ?? 0;
    stat.totalPoints += gq.points;
    conceptStats.set(gq.conceptNodeId, stat);
  }

  const conceptBreakdown = [...conceptStats.entries()]
    .map(([conceptNodeId, stat]) => ({
      conceptNodeId,
      title: nodeTitleMap.get(conceptNodeId) ?? "Concept",
      earnedPoints: Math.round(stat.earnedPoints * 10) / 10,
      totalPoints: stat.totalPoints,
      percentage:
        stat.totalPoints > 0
          ? Math.round((stat.earnedPoints / stat.totalPoints) * 1000) / 10
          : 0,
      masteryBefore: masteryBeforeMap.get(conceptNodeId) ?? 0,
      masteryAfter: afterMasteryMap.get(conceptNodeId)?.score ?? 0,
    }))
    .sort((a, b) => a.percentage - b.percentage);

  // Synthesize qualitative diagnostic summary
  let diagnosticReport: DiagnosticReport = {
    summary:
      subject.language === "zh-CN"
        ? `本次考试总得分 ${Math.round(totalEarned * 10) / 10} / ${totalPoints}（${percentageScore}%），已自动将 ${syncedMistakeCount} 道薄弱错题同步回 FSRS 间隔复习队列。`
        : `Scored ${Math.round(totalEarned * 10) / 10} / ${totalPoints} (${percentageScore}%). Synced ${syncedMistakeCount} weak items into your FSRS review queue.`,
    strengths: conceptBreakdown.filter((c) => c.percentage >= 80).map((c) => c.title),
    weaknesses: conceptBreakdown.filter((c) => c.percentage < 70).map((c) => c.title),
    recommendedOrder: conceptBreakdown.map((c) => c.title),
    conceptBreakdown,
  };

  if (reasoningModel && conceptBreakdown.length > 0) {
    try {
      const { object } = await generateJsonObject({
        model: reasoningModel,
        schema: diagnosticSynthesisSchema,
        system: `Synthesize a crisp, actionable post-exam diagnostic report from the concept breakdown. ${languageInstruction(subject.language)}`,
        prompt: `Exam: ${exam.title}\nScore: ${percentageScore}%\nConcept Breakdown:\n${JSON.stringify(conceptBreakdown, null, 2)}`,
      });
      diagnosticReport = {
        ...object,
        conceptBreakdown,
      };
    } catch {
      // Keep deterministic diagnostic report
    }
  }

  const [finalExam] = await db
    .update(exams)
    .set({
      diagnosticReport,
      updatedAt: new Date(),
    })
    .where(eq(exams.id, examId))
    .returning();

  return { exam: finalExam!, syncedMistakeCount };
}

/** Puts an exam whose grading failed for good back in progress so the user can submit again. */
export async function markExamGradingFailed(examId: string): Promise<void> {
  await db
    .update(exams)
    .set({ status: "in_progress", updatedAt: new Date() })
    .where(and(eq(exams.id, examId), eq(exams.status, "grading")));
}
