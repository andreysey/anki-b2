import { describe, it, expect } from 'vitest';
import type { SRSState } from '../types';
import {
  reviewCard,
  previewIntervals,
  getCardDueDate,
  compareStudyCards,
  LEVEL_DAYS,
  type Rating
} from './srs';
import { createMockWord } from '../test-utils/fixtures';

const NOW = Date.UTC(2026, 9, 30, 12);
const DAY = 24 * 60 * 60 * 1000;
const startOfDay = (time: number) => new Date(time).setHours(0, 0, 0, 0);

/** Grades a card each time it comes due; returns the intervals in days (0 = again today). */
const study = (ratings: Rating[], start?: SRSState) => {
  let card = start;
  let now = NOW;
  return ratings.map((rating) => {
    if (card) now = Math.max(now, getCardDueDate(card));
    const days = previewIntervals(card, now)[rating];
    card = reviewCard(card, rating, now);
    return days;
  });
};

describe('scheduling', () => {
  it.each([
    ['remembered words come back less and less often', 'good good good good', [2, 11, 46, 163]],
    ['easy words spread out faster', 'easy easy', [8, 66]],
    ['hard on a new word: again today, then slower than good', 'hard good good', [0, 1, 5]],
    [
      'a forgotten word starts over with short steps',
      'good good again good good',
      [2, 11, 0, 2, 5]
    ],
    ['never more than half a year', 'easy easy easy easy', [8, 66, 180, 180]]
  ] as [string, string, number[]][])('%s', (_name, ratings, expected) => {
    expect(study(ratings.split(' ') as Rating[])).toEqual(expected);
  });

  it('gives harder words shorter intervals than others with the same last grade', () => {
    const struggled = study(['good', 'hard', 'hard', 'good']).at(-1)!;
    expect(struggled).toBeLessThan(study(['good', 'good', 'good', 'good']).at(-1)!);
  });

  it('orders the grades', () => {
    for (const card of [
      undefined,
      { level: 1, lastReview: NOW - DAY },
      { level: 4, lastReview: NOW - 14 * DAY }
    ]) {
      const { again, hard, good, easy } = previewIntervals(card, NOW);
      expect(again).toBe(0);
      expect(hard).toBeLessThan(good);
      expect(good).toBeLessThan(easy);
    }
  });

  it('reviewing early or twice a day barely changes the interval', () => {
    const card = { level: 4, lastReview: NOW - 60_000, stability: 20, difficulty: 5 };
    expect(previewIntervals(card, NOW).good).toBeLessThanOrEqual(22);
  });

  it('counts an evening and the next morning as different days', () => {
    const evening = new Date(2026, 9, 30, 22).getTime();
    const card = reviewCard(undefined, 'good', evening);
    const nextMorning = previewIntervals(card, new Date(2026, 9, 31, 7).getTime()).good;
    expect(nextMorning).toBeGreaterThan(previewIntervals(card, evening + 60_000).good);
  });

  it('keeps level 0 for cards that come again today, else groups by interval', () => {
    expect(reviewCard(undefined, 'again', NOW).level).toBe(0);
    expect(reviewCard(undefined, 'hard', NOW).level).toBe(0);
    expect(reviewCard(undefined, 'good', NOW)).toMatchObject({ level: 1, lastReview: NOW });
    expect(reviewCard(undefined, 'easy', NOW).level).toBe(3); // 8 days
    expect(reviewCard({ level: 3, lastReview: NOW - 7 * DAY }, 'hard', NOW).level).toBe(4);
  });
});

describe('cards graded before FSRS', () => {
  it.each([1, 2, 3, 4, 5])('level %s keeps its due date and grows from there', (level) => {
    const old = { level, lastReview: NOW - LEVEL_DAYS[level]! * DAY };
    expect(getCardDueDate(old)).toBe(startOfDay(NOW));
    expect(previewIntervals(old, NOW).good).toBeGreaterThan(LEVEL_DAYS[level]!);
  });

  it('level 0 starts like a new card', () => {
    const old = { level: 0, lastReview: NOW - DAY };
    expect(previewIntervals(old, NOW)).toEqual(previewIntervals(undefined, NOW));
  });
});

describe('getCardDueDate', () => {
  it('is due from the morning on, also when graded in the evening', () => {
    const card = reviewCard(undefined, 'good', new Date(2026, 11, 24, 21).getTime()); // 2 days
    expect(getCardDueDate(card)).toBe(new Date(2026, 11, 26).getTime());
  });

  it('keeps to midnight across the clock changes', () => {
    for (const month of [2, 9]) {
      const card = { level: 5, lastReview: new Date(2026, month, 10, 21).getTime() };
      expect(getCardDueDate(card)).toBe(new Date(2026, month, 40).getTime());
    }
  });

  it('treats new, not yet known or corrupt cards as due now', () => {
    expect(getCardDueDate(undefined)).toBe(0);
    expect(getCardDueDate({ level: 0, lastReview: NOW, stability: 9, difficulty: 5 })).toBe(0);
    expect(getCardDueDate({ level: Number.NaN, lastReview: NOW })).toBe(0);
  });

  it('uses the FSRS interval, or the level for older cards (clamped)', () => {
    const card = { level: 2, lastReview: NOW, stability: 4.6, difficulty: 5 };
    expect(getCardDueDate(card)).toBe(startOfDay(NOW + 5 * DAY));
    expect(getCardDueDate({ level: 9, lastReview: NOW })).toBe(startOfDay(NOW + 30 * DAY));
  });
});

describe('compareStudyCards', () => {
  const a = createMockWord({ id: 'a' });
  const b = createMockWord({ id: 'b' });

  it('puts due cards before not-yet-due cards', () => {
    const srs = { a: { level: 3, lastReview: NOW }, b: { level: 1, lastReview: NOW - 2 * DAY } };
    expect(compareStudyCards(a, b, srs, NOW)).toBeGreaterThan(0); // b is due, a is not
  });

  it('among due cards, lower levels come first', () => {
    const srs = {
      a: { level: 2, lastReview: NOW - 10 * DAY },
      b: { level: 1, lastReview: NOW - 2 * DAY }
    };
    expect(compareStudyCards(a, b, srs, NOW)).toBeGreaterThan(0);
  });
});
