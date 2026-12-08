import type { MasteryStatus } from "./mastery.ts";

/**
 * 2PL Item Response Theory (IRT) Computerized Adaptive Testing (CAT) engine.
 *
 * Uses Bayesian Expected A Posteriori (EAP) estimation over a Gauss-like quadrature
 * grid on theta in [-3.5, 3.5] with a standard normal prior N(0, 1).
 * EAP guarantees finite, smooth ability estimates even when all responses are
 * correct or all are incorrect, and provides exact posterior SD as Standard Error.
 */

export interface CatResponseObservation {
  conceptNodeId: string;
  difficultyB: number; // IRT difficulty b in [-3, 3]
  discriminationA?: number; // IRT discrimination a > 0 (default 1.2)
  /** Score ratio in [0, 1]; 1 = correct, 0 = wrong, partial allowed for short answers */
  scoreRatio: number;
}

export interface CatConceptCandidate {
  id: string;
  title: string;
  currentMasteryScore?: number;
}

export interface CatEstimate {
  theta: number; // Estimated ability in [-3, 3]
  standardError: number; // Posterior SD (SE of measurement)
  abilityScore: number; // Rescaled 0..100
  fisherInformation: number; // Total test information at current theta
}

export interface CatStoppingConfig {
  minQuestions: number;
  maxQuestions: number;
  seThreshold: number;
}

export interface CatNextItemPlan {
  shouldStop: boolean;
  stopReason: "max_questions" | "se_converged" | "no_concepts" | null;
  targetConceptNodeId: string | null;
  targetDifficultyB: number;
  difficultyLabel: "foundational" | "intermediate" | "advanced" | "expert";
  expectedInformation: number;
}

export interface CatConceptEstimate {
  conceptNodeId: string;
  title: string;
  questionsAnswered: number;
  correctCount: number;
  averageScoreRatio: number;
  estimatedTheta: number;
  estimatedMastery: number; // 0..100
  recommendedStatus: MasteryStatus;
}

const DEFAULT_A = 1.2;
const QUADRATURE_MIN = -3.5;
const QUADRATURE_MAX = 3.5;
const QUADRATURE_STEPS = 71; // step = 0.1

const THETA_GRID: number[] = Array.from({ length: QUADRATURE_STEPS }, (_, idx) => {
  const step = (QUADRATURE_MAX - QUADRATURE_MIN) / (QUADRATURE_STEPS - 1);
  return Math.round((QUADRATURE_MIN + idx * step) * 1000) / 1000;
});

function standardNormalPdf(x: number): number {
  return Math.exp(-0.5 * x * x) / Math.sqrt(2 * Math.PI);
}

/**
 * 2PL probability of correct response given ability theta, discrimination a, difficulty b.
 */
export function irtProbability(
  theta: number,
  difficultyB: number,
  discriminationA = DEFAULT_A,
): number {
  const exponent = Math.max(-20, Math.min(20, discriminationA * (theta - difficultyB)));
  return 1 / (1 + Math.exp(-exponent));
}

/**
 * 2PL Fisher Information I(theta) = a^2 * P(theta) * (1 - P(theta)).
 */
export function irtFisherInformation(
  theta: number,
  difficultyB: number,
  discriminationA = DEFAULT_A,
): number {
  const p = irtProbability(theta, difficultyB, discriminationA);
  return discriminationA * discriminationA * p * (1 - p);
}

/**
 * Maps IRT ability theta in [-3, 3] to a human-readable 0..100 score.
 */
export function thetaToMasteryScore(theta: number): number {
  // Logistic rescaling centered at 0 -> 50, theta=+2 -> ~88, theta=-2 -> ~12
  const score = 100 / (1 + Math.exp(-theta));
  return Math.round(Math.max(0, Math.min(100, score)) * 10) / 10;
}

/**
 * Maps a numeric difficulty b in [-2.5, 2.5] to a prompt-friendly label.
 */
export function difficultyBToLabel(
  difficultyB: number,
): "foundational" | "intermediate" | "advanced" | "expert" {
  if (difficultyB <= -0.75) return "foundational";
  if (difficultyB <= 0.45) return "intermediate";
  if (difficultyB <= 1.35) return "advanced";
  return "expert";
}

/**
 * Converts a difficulty label into an IRT difficulty parameter b.
 */
export function labelToDifficultyB(
  label: "foundational" | "intermediate" | "advanced" | "expert",
): number {
  switch (label) {
    case "foundational":
      return -1.2;
    case "intermediate":
      return 0.0;
    case "advanced":
      return 1.0;
    case "expert":
      return 1.8;
  }
}

/**
 * Estimates learner ability (theta) and Standard Error via Bayesian EAP.
 * Supports dichotomous (0/1) as well as continuous partial credit scores in [0, 1].
 */
export function estimateCatAbility(
  observations: CatResponseObservation[],
  priorMean = 0,
  priorSd = 1,
): CatEstimate {
  if (observations.length === 0) {
    return {
      theta: priorMean,
      standardError: priorSd,
      abilityScore: thetaToMasteryScore(priorMean),
      fisherInformation: 0,
    };
  }

  const logWeights: number[] = [];
  let maxLogWeight = -Infinity;

  for (const t of THETA_GRID) {
    const z = (t - priorMean) / priorSd;
    let logW = Math.log(Math.max(1e-300, standardNormalPdf(z) / priorSd));

    for (const obs of observations) {
      const a = obs.discriminationA ?? DEFAULT_A;
      const p = Math.max(1e-6, Math.min(1 - 1e-6, irtProbability(t, obs.difficultyB, a)));
      const s = Math.max(0, Math.min(1, obs.scoreRatio));
      // Continuous Bernoulli log-likelihood generalizes dichotomous 2PL cleanly
      logW += s * Math.log(p) + (1 - s) * Math.log(1 - p);
    }

    logWeights.push(logW);
    if (logW > maxLogWeight) maxLogWeight = logW;
  }

  const weights = logWeights.map((lw) => Math.exp(lw - maxLogWeight));
  const totalWeight = weights.reduce((sum, w) => sum + w, 0);

  if (totalWeight <= 0 || !Number.isFinite(totalWeight)) {
    return {
      theta: priorMean,
      standardError: priorSd,
      abilityScore: thetaToMasteryScore(priorMean),
      fisherInformation: 0,
    };
  }

  let mean = 0;
  for (let i = 0; i < THETA_GRID.length; i++) {
    mean += THETA_GRID[i]! * (weights[i]! / totalWeight);
  }

  let variance = 0;
  for (let i = 0; i < THETA_GRID.length; i++) {
    const diff = THETA_GRID[i]! - mean;
    variance += diff * diff * (weights[i]! / totalWeight);
  }

  const clampedTheta = Math.round(Math.max(-3, Math.min(3, mean)) * 1000) / 1000;
  const se = Math.round(Math.sqrt(Math.max(0.01, variance)) * 1000) / 1000;
  const fisherInformation =
    Math.round(
      observations.reduce(
        (sum, obs) =>
          sum + irtFisherInformation(clampedTheta, obs.difficultyB, obs.discriminationA ?? DEFAULT_A),
        0,
      ) * 1000,
    ) / 1000;

  return {
    theta: clampedTheta,
    standardError: se,
    abilityScore: thetaToMasteryScore(clampedTheta),
    fisherInformation,
  };
}

/**
 * Selects the next concept node and optimal IRT difficulty b for maximum information
 * while balancing coverage across all concepts in the subject.
 */
export function planNextCatItem(params: {
  concepts: CatConceptCandidate[];
  observations: CatResponseObservation[];
  config: CatStoppingConfig;
}): CatNextItemPlan {
  const { concepts, observations, config } = params;
  const estimate = estimateCatAbility(observations);

  if (concepts.length === 0) {
    return {
      shouldStop: true,
      stopReason: "no_concepts",
      targetConceptNodeId: null,
      targetDifficultyB: 0,
      difficultyLabel: "intermediate",
      expectedInformation: 0,
    };
  }

  if (observations.length >= config.maxQuestions) {
    return {
      shouldStop: true,
      stopReason: "max_questions",
      targetConceptNodeId: null,
      targetDifficultyB: estimate.theta,
      difficultyLabel: difficultyBToLabel(estimate.theta),
      expectedInformation: 0,
    };
  }

  if (observations.length >= config.minQuestions && estimate.standardError <= config.seThreshold) {
    return {
      shouldStop: true,
      stopReason: "se_converged",
      targetConceptNodeId: null,
      targetDifficultyB: estimate.theta,
      difficultyLabel: difficultyBToLabel(estimate.theta),
      expectedInformation: 0,
    };
  }

  // Count how many times each concept has been tested and compute concept-local theta
  const obsByConcept = new Map<string, CatResponseObservation[]>();
  for (const obs of observations) {
    const list = obsByConcept.get(obs.conceptNodeId) ?? [];
    list.push(obs);
    obsByConcept.set(obs.conceptNodeId, list);
  }

  // Prioritize untested concepts first; once all tested, prioritize highest-uncertainty / borderline concepts
  const lastConceptId = observations[observations.length - 1]?.conceptNodeId ?? null;

  let bestConcept = concepts[0]!;
  let bestPriority = -Infinity;
  let bestTargetB = 0;

  for (const concept of concepts) {
    const cObs = obsByConcept.get(concept.id) ?? [];
    const count = cObs.length;
    const conceptEst =
      count > 0 ? estimateCatAbility(cObs, estimate.theta, 0.9) : { theta: estimate.theta, standardError: 1.0 };

    // Blend global theta with concept-local theta for target difficulty
    const rawTargetB = count === 0 ? estimate.theta : 0.4 * estimate.theta + 0.6 * conceptEst.theta;
    // Slight perturbation if repeating difficulty to avoid identical difficulty items
    const clampedB = Math.round(Math.max(-2.0, Math.min(2.0, rawTargetB)) * 100) / 100;

    // Priority favors:
    // 1) fewer questions asked on this concept (broad diagnostic coverage)
    // 2) higher concept SE (uncertainty)
    // 3) avoiding consecutive repeats of the exact same concept when alternatives exist
    const coverageBonus = 1 / (count + 0.5);
    const repeatPenalty = concepts.length > 1 && concept.id === lastConceptId ? -0.45 : 0;
    const priority = coverageBonus * 2 + conceptEst.standardError + repeatPenalty;

    if (priority > bestPriority) {
      bestPriority = priority;
      bestConcept = concept;
      bestTargetB = clampedB;
    }
  }

  const expectedInformation =
    Math.round(irtFisherInformation(estimate.theta, bestTargetB, DEFAULT_A) * 1000) / 1000;

  return {
    shouldStop: false,
    stopReason: null,
    targetConceptNodeId: bestConcept.id,
    targetDifficultyB: bestTargetB,
    difficultyLabel: difficultyBToLabel(bestTargetB),
    expectedInformation,
  };
}

/**
 * Computes per-concept ability and recommended baseline mastery status after a CAT session.
 */
export function buildCatConceptBreakdown(
  concepts: CatConceptCandidate[],
  observations: CatResponseObservation[],
): CatConceptEstimate[] {
  const globalEstimate = estimateCatAbility(observations);
  const obsByConcept = new Map<string, CatResponseObservation[]>();

  for (const obs of observations) {
    const list = obsByConcept.get(obs.conceptNodeId) ?? [];
    list.push(obs);
    obsByConcept.set(obs.conceptNodeId, list);
  }

  return concepts.map((concept) => {
    const cObs = obsByConcept.get(concept.id) ?? [];
    if (cObs.length === 0) {
      return {
        conceptNodeId: concept.id,
        title: concept.title,
        questionsAnswered: 0,
        correctCount: 0,
        averageScoreRatio: 0,
        estimatedTheta: globalEstimate.theta,
        estimatedMastery: concept.currentMasteryScore ?? 0,
        recommendedStatus: "unstarted",
      };
    }

    // Empirical Bayes shrinkage toward global theta with moderate prior SD
    const local = estimateCatAbility(cObs, globalEstimate.theta * 0.5, 1.0);
    const avgRatio = cObs.reduce((s, o) => s + o.scoreRatio, 0) / cObs.length;
    const correctCount = cObs.filter((o) => o.scoreRatio >= 0.7).length;

    // Combine IRT ability score with observed concept accuracy for intuitive mastery calibration
    const blendedMastery =
      Math.round((0.65 * local.abilityScore + 0.35 * (avgRatio * 100)) * 10) / 10;

    let recommendedStatus: MasteryStatus;
    if (blendedMastery >= 75 && avgRatio >= 0.7) {
      recommendedStatus = "mastered";
    } else if (blendedMastery >= 45 && avgRatio >= 0.5) {
      recommendedStatus = "practicing";
    } else if (avgRatio < 0.4) {
      recommendedStatus = "at_risk";
    } else {
      recommendedStatus = "learning";
    }

    return {
      conceptNodeId: concept.id,
      title: concept.title,
      questionsAnswered: cObs.length,
      correctCount,
      averageScoreRatio: Math.round(avgRatio * 1000) / 1000,
      estimatedTheta: local.theta,
      estimatedMastery: blendedMastery,
      recommendedStatus,
    };
  });
}

/**
 * Estimates an IRT difficulty b for an existing practice_item using its FSRS difficulty (1..10)
 * and lapse history so existing question banks can be reused seamlessly in CAT mode.
 */
export function estimateItemDifficultyB(params: {
  fsrsDifficulty: number;
  reps: number;
  lapses: number;
  itemType: string;
}): number {
  if (params.reps > 0 && params.fsrsDifficulty > 0) {
    // Map FSRS difficulty 1..10 -> IRT b in [-1.8, 1.8]
    const base = ((params.fsrsDifficulty - 5.5) / 4.5) * 1.6;
    const lapseBoost = Math.min(0.5, (params.lapses / Math.max(1, params.reps)) * 0.6);
    return Math.round(Math.max(-2.0, Math.min(2.0, base + lapseBoost)) * 100) / 100;
  }

  switch (params.itemType) {
    case "single_choice":
      return -0.3;
    case "fill_blank":
      return 0.2;
    case "multiple_choice":
      return 0.5;
    case "short_answer":
      return 0.9;
    default:
      return 0;
  }
}
