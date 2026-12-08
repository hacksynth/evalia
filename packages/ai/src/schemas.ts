import { z } from "zod";

export interface ConceptTreeNodeOutput {
  title: string;
  summary: string;
  learningObjectives: string[];
  children?: ConceptTreeNodeOutput[];
}

export const conceptTreeNodeSchema: z.ZodType<ConceptTreeNodeOutput> = z.lazy(() =>
  z.object({
    title: z.string().min(1),
    summary: z.string().min(1),
    learningObjectives: z.array(z.string()),
    children: z.array(conceptTreeNodeSchema).optional(),
  }),
);

export const conceptTreeOutputSchema = z.object({
  nodes: z.array(conceptTreeNodeSchema).min(1),
});

export const rubricCriterionSchema = z.object({
  id: z.string().min(1),
  criterion: z.string().min(1),
  weight: z.number().positive(),
  expectedKeyPoints: z.array(z.string()).min(1),
});

export const practiceItemOutputSchema = z.object({
  itemType: z.enum([
    "flashcard",
    "single_choice",
    "multiple_choice",
    "fill_blank",
    "short_answer",
  ]),
  question: z.string().min(1),
  options: z.array(z.object({ id: z.string(), text: z.string() })).optional(),
  correctOptionIds: z.array(z.string()).optional(),
  answer: z.string().optional(),
  acceptedAnswers: z.array(z.string()).optional(),
  explanation: z.string().min(1),
  rubric: z.array(rubricCriterionSchema).optional(),
});

export const practiceBatchOutputSchema = z.object({
  items: z.array(practiceItemOutputSchema).min(1),
});

export const rubricGradingOutputSchema = z.object({
  criteriaResults: z.array(
    z.object({
      criterionId: z.string(),
      verdict: z.enum(["hit", "partial", "miss"]),
      earnedPoints: z.number().min(0),
      maxPoints: z.number().positive(),
      comment: z.string(),
    }),
  ),
  totalScoreRatio: z.number().min(0).max(1),
  overallFeedback: z.string(),
  suggestedFsrsRating: z.union([z.literal(1), z.literal(2), z.literal(3), z.literal(4)]),
  improvedAnswerExample: z.string(),
});

export const examQuestionGeneratedSchema = z.object({
  conceptNodeId: z.string().min(1),
  questionType: z.enum(["single_choice", "multiple_choice", "fill_blank", "short_answer"]),
  points: z.number().positive(),
  question: z.string().min(1),
  options: z.array(z.object({ id: z.string(), text: z.string() })).optional(),
  correctOptionIds: z.array(z.string()).optional(),
  answer: z.string().optional(),
  acceptedAnswers: z.array(z.string()).optional(),
  explanation: z.string().min(1),
  rubric: z.array(rubricCriterionSchema).optional(),
});

export const examGenerationOutputSchema = z.object({
  questions: z.array(examQuestionGeneratedSchema).min(1),
});

export const diagnosticSynthesisSchema = z.object({
  summary: z.string().min(1),
  strengths: z.array(z.string()),
  weaknesses: z.array(z.string()),
  recommendedOrder: z.array(z.string()),
});

export const catQuestionOutputSchema = z.object({
  questionType: z.enum(["single_choice", "multiple_choice", "fill_blank", "short_answer"]),
  difficultyB: z.number().min(-2.5).max(2.5),
  question: z.string().min(1),
  options: z.array(z.object({ id: z.string(), text: z.string() })).optional(),
  correctOptionIds: z.array(z.string()).optional(),
  answer: z.string().optional(),
  acceptedAnswers: z.array(z.string()).optional(),
  explanation: z.string().min(1),
  rubric: z.array(rubricCriterionSchema).optional(),
});
