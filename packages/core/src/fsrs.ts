import {
  type Card,
  createEmptyCard,
  fsrs,
  type Grade,
  Rating,
  State,
} from "ts-fsrs";

export type EvaliaRating = 1 | 2 | 3 | 4;

export interface FsrsCardSnapshot {
  fsrsState: number;
  dueAt: Date;
  stability: number;
  difficulty: number;
  elapsedDays: number;
  scheduledDays: number;
  reps: number;
  lapses: number;
  lastReviewAt: Date | null;
}

export interface FsrsIntervalPreview {
  rating: EvaliaRating;
  label: "again" | "hard" | "good" | "easy";
  dueAt: Date;
  scheduledDays: number;
}

const scheduler = fsrs({
  request_retention: 0.9,
  enable_fuzz: false,
});

const RATING_MAP: Record<EvaliaRating, Grade> = {
  1: Rating.Again,
  2: Rating.Hard,
  3: Rating.Good,
  4: Rating.Easy,
};

export function createInitialFsrsCard(now: Date = new Date()): FsrsCardSnapshot {
  const empty = createEmptyCard(now);
  return toSnapshot(empty);
}

export function toTsFsrsCard(snapshot: FsrsCardSnapshot): Card {
  return {
    due: snapshot.dueAt,
    stability: snapshot.stability,
    difficulty: snapshot.difficulty,
    elapsed_days: snapshot.elapsedDays,
    scheduled_days: snapshot.scheduledDays,
    learning_steps: 0,
    reps: snapshot.reps,
    lapses: snapshot.lapses,
    state: snapshot.fsrsState as State,
    last_review: snapshot.lastReviewAt ?? undefined,
  };
}

export function toSnapshot(card: Card): FsrsCardSnapshot {
  return {
    fsrsState: Number(card.state),
    dueAt: card.due,
    stability: card.stability,
    difficulty: card.difficulty,
    elapsedDays: card.elapsed_days,
    scheduledDays: card.scheduled_days,
    reps: card.reps,
    lapses: card.lapses,
    lastReviewAt: card.last_review ?? null,
  };
}

export function schedulePracticeReview(
  current: FsrsCardSnapshot,
  rating: EvaliaRating,
  now: Date = new Date(),
): FsrsCardSnapshot {
  const result = scheduler.next(toTsFsrsCard(current), now, RATING_MAP[rating]);
  return toSnapshot(result.card);
}

export function previewFsrsIntervals(
  current: FsrsCardSnapshot,
  now: Date = new Date(),
): FsrsIntervalPreview[] {
  const card = toTsFsrsCard(current);
  const outcomes = scheduler.repeat(card, now);
  const entries: Array<[EvaliaRating, "again" | "hard" | "good" | "easy", Grade]> = [
    [1, "again", Rating.Again],
    [2, "hard", Rating.Hard],
    [3, "good", Rating.Good],
    [4, "easy", Rating.Easy],
  ];

  return entries.map(([rating, label, grade]) => {
    const nextCard = outcomes[grade].card;
    return {
      rating,
      label,
      dueAt: nextCard.due,
      scheduledDays: nextCard.scheduled_days,
    };
  });
}

/**
 * Standard FSRS forgetting curve retrievability R(t) in [0, 1].
 */
export function computeCardRetrievability(
  snapshot: FsrsCardSnapshot,
  now: Date = new Date(),
): number {
  if (snapshot.reps === 0 || snapshot.stability <= 0 || !snapshot.lastReviewAt) {
    return 0;
  }
  const elapsedDays = Math.max(
    0,
    (now.getTime() - snapshot.lastReviewAt.getTime()) / (1000 * 60 * 60 * 24),
  );
  // FSRS v4.5/v5 standard power-law decay: R(t) = (1 + (19/81) * t / S)^(-0.5)
  const factor = 19 / 81;
  const decay = -0.5;
  const r = Math.pow(1 + (factor * elapsedDays) / snapshot.stability, decay);
  return Math.max(0, Math.min(1, r));
}

/**
 * Maps an exam question percentage score (0..1) into an FSRS rating when syncing mistakes.
 */
export function mapExamScoreToFsrsRating(scoreRatio: number): EvaliaRating | null {
  if (scoreRatio < 0.4) return 1; // Again
  if (scoreRatio < 0.7) return 2; // Hard
  return null; // Passed threshold; no forced penalty sync needed
}
