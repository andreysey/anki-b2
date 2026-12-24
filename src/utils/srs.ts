// Spaced-repetition scheduling with FSRS-6, the algorithm Anki offers. Pure functions, no Vue or
// storage, so the algorithm can be tested (or replaced) in one place.
import { FSRS6Model, FSRS6_DEFAULT_WEIGHTS } from 'ts-fsrs/models/fsrs-6';
import type { Word, SRSState } from '../types';
import { getItemKey } from './words';

export type Rating = 'again' | 'hard' | 'good' | 'easy';

const DAY_MS = 24 * 60 * 60 * 1000;

/**
 * Shortest interval of each level in days. Levels only group cards (dashboard, study order);
 * for cards last graded before FSRS they are also the interval itself.
 */
export const LEVEL_DAYS = [0, 1, 3, 7, 14, 30] as const;
const MAX_LEVEL = 5;
/** FSRS soon plans years ahead; half a year keeps every word in sight before an exam. */
export const MAX_INTERVAL_DAYS = 180;

const model = FSRS6Model.create({
  config: { weights: [...FSRS6_DEFAULT_WEIGHTS], enableShortTerm: true, numRelearningSteps: 0 }
});
/** Interval at which this share of cards should still be remembered */
const TARGET_RETENTION = 0.9;
const GRADES: Readonly<Record<Rating, 1 | 2 | 3 | 4>> = { again: 1, hard: 2, good: 3, easy: 4 };

interface Memory {
  /** Days until the chance of remembering drops to 90% */
  stability: number;
  /** 1 (easy) to 10 (hard) */
  difficulty: number;
}

const LEGACY_DIFFICULTY = 5;

/** What FSRS knows about a card; null for a new one. */
const memoryOf = (srs: SRSState | undefined): Memory | null => {
  if (!srs) return null;
  if (srs.stability && srs.difficulty) {
    return { stability: srs.stability, difficulty: srs.difficulty };
  }
  // Graded before FSRS: its old interval is the best estimate of how well it is known
  const days = LEVEL_DAYS[Math.min(MAX_LEVEL, Math.floor(srs.level))];
  return days ? { stability: days, difficulty: LEGACY_DIFFICULTY } : null;
};

const intervalDays = (memory: Memory): number =>
  Math.min(MAX_INTERVAL_DAYS, model.nextInterval(memory, TARGET_RETENTION));

const levelOf = (days: number): number => LEVEL_DAYS.filter((min) => days >= min).length - 1;

/** Days between two moments by the calendar: an evening and the next morning are one day apart. */
const calendarDaysBetween = (from: number, to: number): number => {
  const midnight = (time: number) => new Date(time).setHours(0, 0, 0, 0);
  return Math.max(0, Math.round((midnight(to) - midnight(from)) / DAY_MS));
};

/** Start of the day `days` after `time`; by the calendar, so clock changes don't matter. */
const startOfDayAfter = (time: number, days: number): number => {
  const date = new Date(time);
  date.setDate(date.getDate() + days);
  return date.setHours(0, 0, 0, 0);
};

/** Cards are due from the start of a day, whatever time they were last graded. */
export const getCardDueDate = (srs?: SRSState): number => {
  if (
    !srs ||
    !Number.isFinite(srs.level) ||
    srs.level <= 0 ||
    !Number.isFinite(srs.lastReview) ||
    srs.lastReview <= 0
  ) {
    return 0; // New cards and those not known yet are due immediately
  }
  const memory = memoryOf(srs);
  return memory ? startOfDayAfter(srs.lastReview, intervalDays(memory)) : 0;
};

const round = (n: number) => Math.round(n * 10_000) / 10_000;

/** New state after reviewing a card. */
export const reviewCard = (
  current: SRSState | undefined,
  rating: Rating,
  now: number
): SRSState => {
  const memory = model.step({
    memoryState: memoryOf(current),
    rating: GRADES[rating],
    elapsedDays: current ? calendarDaysBetween(current.lastReview, now) : 0
  });
  // Level 0: not known yet, comes again today ("hard" only while the card is being learned)
  const isLearning = rating === 'again' || (rating === 'hard' && !current?.level);
  return {
    level: isLearning ? 0 : levelOf(intervalDays(memory)),
    lastReview: now,
    stability: round(memory.stability),
    difficulty: round(memory.difficulty)
  };
};

/** Days until the card comes back for each grade; 0 = again today. */
export const previewIntervals = (
  current: SRSState | undefined,
  now: number
): Record<Rating, number> => {
  const days = (rating: Rating) => {
    const next = reviewCard(current, rating, now);
    return next.level ? calendarDaysBetween(now, getCardDueDate(next)) : 0;
  };
  return { again: days('again'), hard: days('hard'), good: days('good'), easy: days('easy') };
};

/**
 * After how many other cards a card just graded comes again in the same session; 0 = not today.
 * "Hard" on a card not known yet (level 0) means it needs another try today.
 */
export const repeatAfter = (rating: Rating, newLevel: number): number => {
  if (rating === 'again') return 4;
  if (rating === 'hard' && newLevel === 0) return 8;
  return 0;
};

/** Due cards first (lowest level first), then by earliest due date. */
export const compareStudyCards = (
  a: Word,
  b: Word,
  srsDataMap: Record<string, SRSState>,
  now: number
): number => {
  const srsA = srsDataMap[getItemKey(a)];
  const srsB = srsDataMap[getItemKey(b)];
  const dueA = getCardDueDate(srsA);
  const dueB = getCardDueDate(srsB);
  const isDueA = dueA <= now;
  const isDueB = dueB <= now;

  if (isDueA !== isDueB) return isDueA ? -1 : 1;
  if (isDueA) {
    const levelDiff = (srsA?.level ?? 0) - (srsB?.level ?? 0);
    if (levelDiff) return levelDiff;
  }
  return dueA - dueB;
};

/** New cards introduced per day in the daily session. */
export const NEW_CARDS_PER_DAY = 10;

/**
 * Today's session from cards already in study order: every card that was reviewed before and is
 * due now, then up to `newQuota` cards never reviewed.
 */
export const buildDailySession = (
  sortedCards: Word[],
  reviews: Record<string, SRSState>,
  now: number,
  newQuota: number
): { cards: Word[]; dueCount: number; newCount: number; newLeft: number } => {
  const due: Word[] = [];
  const fresh: Word[] = [];
  let neverReviewed = 0;
  for (const card of sortedCards) {
    const review = reviews[getItemKey(card)];
    if (!review) {
      neverReviewed++;
      if (fresh.length < newQuota) fresh.push(card);
    } else if (getCardDueDate(review) <= now) {
      due.push(card);
    }
  }
  return {
    cards: [...due, ...fresh],
    dueCount: due.length,
    newCount: fresh.length,
    /** New cards not in this session, available for "+10 more new" */
    newLeft: neverReviewed - fresh.length
  };
};

/** "2026-10-31" in local time. */
export const toLocalDateString = (d: Date): string =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
