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
