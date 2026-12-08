export type ObjectiveQuestionType = "single_choice" | "multiple_choice" | "fill_blank";

export interface ObjectiveGradeInput {
  questionType: ObjectiveQuestionType;
  points: number;
  correctOptionIds?: string[];
  acceptedAnswers?: string[];
  userAnswer: string | string[];
}

export interface ObjectiveGradeResult {
  isCorrect: boolean;
  earnedPoints: number;
  scoreRatio: number;
}

function normalizeText(value: string): string {
  return value.trim().toLowerCase().replace(/\s+/g, " ");
}

export function gradeObjectiveQuestion(input: ObjectiveGradeInput): ObjectiveGradeResult {
  const points = Math.max(0, input.points);

  if (input.questionType === "single_choice") {
    const expected = input.correctOptionIds?.[0] ?? "";
    const actual = Array.isArray(input.userAnswer) ? (input.userAnswer[0] ?? "") : input.userAnswer;
    const isCorrect = expected !== "" && actual === expected;
    return {
      isCorrect,
      earnedPoints: isCorrect ? points : 0,
      scoreRatio: isCorrect ? 1 : 0,
    };
  }

  if (input.questionType === "multiple_choice") {
    const expectedSet = new Set(input.correctOptionIds ?? []);
    const actualList = Array.isArray(input.userAnswer) ? input.userAnswer : [input.userAnswer];
    const actualSet = new Set(actualList.filter(Boolean));
    const isCorrect =
      expectedSet.size > 0 &&
      expectedSet.size === actualSet.size &&
      [...expectedSet].every((id) => actualSet.has(id));
    return {
      isCorrect,
      earnedPoints: isCorrect ? points : 0,
      scoreRatio: isCorrect ? 1 : 0,
    };
  }

  // fill_blank
  const accepted = (input.acceptedAnswers ?? []).map(normalizeText).filter(Boolean);
  const actual = normalizeText(
    Array.isArray(input.userAnswer) ? input.userAnswer.join(" ") : input.userAnswer,
  );
  const isCorrect = actual !== "" && accepted.includes(actual);
  return {
    isCorrect,
    earnedPoints: isCorrect ? points : 0,
    scoreRatio: isCorrect ? 1 : 0,
  };
}
