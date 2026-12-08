import { computeCardRetrievability, type FsrsCardSnapshot } from "./fsrs.ts";

export type MasteryStatus = "unstarted" | "learning" | "practicing" | "mastered" | "at_risk";

export interface ExamScoreSample {
  /** Normalized score ratio in [0, 1] */
  scoreRatio: number;
  submittedAt: Date;
}

export interface ConceptMasteryInput {
  hasStudiedLesson: boolean;
  previousStatus?: MasteryStatus;
  cards: FsrsCardSnapshot[];
  examSamples: ExamScoreSample[];
  now?: Date;
}

export interface ConceptMasteryResult {
  score: number; // 0..100
  status: MasteryStatus;
  practiceSignal: number; // 0..1
  examSignal: number | null; // 0..1
  averageRetrievability: number; // 0..1
  hasOverdueAtRiskCards: boolean;
}

const COVERAGE_SMOOTHING_K = 3;
const EXAM_HALF_LIFE_DAYS = 30;
const MAX_EXAM_WEIGHT = 0.45;

/**
 * Dual-layer forgetting-aware mastery engine as defined in ARCHITECTURE.md §3.2.
 */
export function computeConceptMastery(input: ConceptMasteryInput): ConceptMasteryResult {
  const now = input.now ?? new Date();
  const activeCards = input.cards;
  const reviewedCards = activeCards.filter((c) => c.reps > 0);

  if (!input.hasStudiedLesson && reviewedCards.length === 0 && input.examSamples.length === 0) {
    return {
      score: 0,
      status: "unstarted",
      practiceSignal: 0,
      examSignal: null,
      averageRetrievability: 0,
      hasOverdueAtRiskCards: false,
    };
  }

  // 1. Practice memory signal P(c, t) = avg(R_i(t)) * (1 - exp(-n / k))
  let avgR = 0;
  let hasOverdueAtRiskCards = false;
  if (reviewedCards.length > 0) {
    let sumR = 0;
    for (const card of reviewedCards) {
      const r = computeCardRetrievability(card, now);
      sumR += r;
      if (card.dueAt.getTime() < now.getTime() && r < 0.75) {
        hasOverdueAtRiskCards = true;
      }
    }
    avgR = sumR / reviewedCards.length;
  }
  const coverageFactor = 1 - Math.exp(-reviewedCards.length / COVERAGE_SMOOTHING_K);
  const practiceSignal = avgR * coverageFactor;

  // 2. Time-decayed exam verification signal E(c, t)
  let examSignal: number | null = null;
  let beta = 0;
  let latestExamRatio: number | null = null;

  if (input.examSamples.length > 0) {
    let weightedSum = 0;
    let weightTotal = 0;
    let latestTime = -Infinity;

    for (const sample of input.examSamples) {
      const ratio = Math.max(0, Math.min(1, sample.scoreRatio));
      const ageDays = Math.max(
        0,
        (now.getTime() - sample.submittedAt.getTime()) / (1000 * 60 * 60 * 24),
      );
      const w = Math.pow(0.5, ageDays / EXAM_HALF_LIFE_DAYS);
      weightedSum += w * ratio;
      weightTotal += w;
      if (sample.submittedAt.getTime() >= latestTime) {
        latestTime = sample.submittedAt.getTime();
        latestExamRatio = ratio;
      }
    }

    examSignal = weightTotal > 0 ? weightedSum / weightTotal : 0;
    // Smoothly approach MAX_EXAM_WEIGHT as more exam samples accumulate
    beta = MAX_EXAM_WEIGHT * (1 - Math.exp(-input.examSamples.length / 2));
  }

  // 3. Combined mastery score M(c, t)
  const combined =
    examSignal === null
      ? practiceSignal
      : (1 - beta) * practiceSignal + beta * examSignal;
  const score = Math.round(Math.max(0, Math.min(1, combined)) * 1000) / 10;

  // 4. Status classification
  const status = classifyMasteryStatus({
    score,
    previousStatus: input.previousStatus,
    hasOverdueAtRiskCards,
    latestExamRatio,
    hasAnyActivity:
      input.hasStudiedLesson || reviewedCards.length > 0 || input.examSamples.length > 0,
  });

  return {
    score,
    status,
    practiceSignal,
    examSignal,
    averageRetrievability: avgR,
    hasOverdueAtRiskCards,
  };
}

export function classifyMasteryStatus(params: {
  score: number;
  previousStatus?: MasteryStatus;
  hasOverdueAtRiskCards: boolean;
  latestExamRatio: number | null;
  hasAnyActivity: boolean;
}): MasteryStatus {
  if (!params.hasAnyActivity) return "unstarted";

  if (params.latestExamRatio !== null && params.latestExamRatio < 0.6) {
    return "at_risk";
  }

  const wasAdvanced =
    params.previousStatus === "practicing" ||
    params.previousStatus === "mastered" ||
    params.previousStatus === "at_risk";

  if (wasAdvanced && params.score < 55) {
    return "at_risk";
  }

  if (params.score >= 75 && !params.hasOverdueAtRiskCards) {
    return "mastered";
  }
  if (params.score >= 40) {
    return "practicing";
  }
  return "learning";
}

export interface TreeNodeMasteryInput {
  id: string;
  parentId: string | null;
  score: number;
  status: MasteryStatus;
  weight?: number;
}

/**
 * Rolls up leaf mastery scores to ancestor nodes across a concept tree.
 */
export function rollupTreeMastery(
  nodes: TreeNodeMasteryInput[],
): Map<string, { score: number; status: MasteryStatus }> {
  const childrenByParent = new Map<string | null, TreeNodeMasteryInput[]>();
  for (const node of nodes) {
    const list = childrenByParent.get(node.parentId) ?? [];
    list.push(node);
    childrenByParent.set(node.parentId, list);
  }

  const result = new Map<string, { score: number; status: MasteryStatus }>();

  function visit(node: TreeNodeMasteryInput): {
    score: number;
    status: MasteryStatus;
    weight: number;
  } {
    const children = childrenByParent.get(node.id) ?? [];
    if (children.length === 0) {
      const w = Math.max(1, node.weight ?? 1);
      result.set(node.id, { score: node.score, status: node.status });
      return { score: node.score, status: node.status, weight: w };
    }

    let weightedScore = 0;
    let totalWeight = 0;
    let anyAtRisk = false;
    let allUnstarted = true;

    for (const child of children) {
      const agg = visit(child);
      weightedScore += agg.score * agg.weight;
      totalWeight += agg.weight;
      if (agg.status === "at_risk") anyAtRisk = true;
      if (agg.status !== "unstarted") allUnstarted = false;
    }

    const score = totalWeight > 0 ? Math.round((weightedScore / totalWeight) * 10) / 10 : 0;
    let status: MasteryStatus;
    if (allUnstarted) {
      status = "unstarted";
    } else if (anyAtRisk && score < 65) {
      status = "at_risk";
    } else if (score >= 75) {
      status = "mastered";
    } else if (score >= 40) {
      status = "practicing";
    } else {
      status = "learning";
    }

    result.set(node.id, { score, status });
    return { score, status, weight: totalWeight };
  }

  for (const root of childrenByParent.get(null) ?? []) {
    visit(root);
  }

  return result;
}
