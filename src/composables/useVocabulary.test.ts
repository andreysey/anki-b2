import { describe, it, expect, beforeEach, vi } from 'vitest';
import { useVocabulary, getCardDueDate, LEVEL_DAYS, tickDueClock } from './useVocabulary';
import type { Word } from '../types';

const mockWords: Word[] = [
  {
    id: '1',
    german: 'anrufen',
    english: 'to call',
    ukrainian: 'дзвонити',
    level: 'B2',
    thema: 99,
    example: 'Ich rufe an.',
    german_audio: 'anrufen.mp3'
  },
  {
    id: '2',
    german: 'schlafen',
    english: 'to sleep',
    ukrainian: 'спати',
    level: 'B1+',
    thema: 1,
    example: 'Er schläft.',
    german_audio: 'schlafen.mp3'
  }
];

describe('useVocabulary composable', () => {
  beforeEach(() => {
    localStorage.clear();
    vi.restoreAllMocks();
    const vocab = useVocabulary();
    vocab.vocabulary.value = [];
    vocab.masteredIds.value.clear();
    vocab.srsData.value = {};
    vocab.search.value = '';
    vocab.levelFilter.value = 'all';
    vocab.themaFilter.value = 'all';
    vocab.currentStudyIndex.value = 0;
    vocab.isShuffled.value = false;
    vocab.setSessionMode('daily');
    vocab.isAutoplay.value = false;
    vocab.displayLimit.value = 24;
    vocab.sessionReviewedCount.value = 0;
  });

  it('initializes vocabulary via init fetch', async () => {
    globalThis.fetch = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => mockWords
    } as Response);

    const vocab = useVocabulary();
    await vocab.init();
    expect(vocab.vocabulary.value.length).toBe(2);
    expect(vocab.filteredVocabulary.value.length).toBe(2);
    expect(vocab.isLoading.value).toBe(false);
    expect(vocab.error.value).toBeNull();
  });

  it('filters vocabulary by search query with umlaut tolerance', async () => {
    const vocab = useVocabulary();
    vocab.vocabulary.value = [
      ...mockWords,
      {
        id: '3',
        german: 'übernehmen',
        german_audio: 'uebernehmen.mp3',
        english: 'to take over',
        ukrainian: 'переймати',
        level: 'B2',
        thema: 99
      }
    ];

    vocab.search.value = 'schlafen';
    expect(vocab.filteredVocabulary.value.length).toBe(1);
    expect(vocab.filteredVocabulary.value[0].german).toBe('schlafen');

    vocab.search.value = 'дзвонити';
    expect(vocab.filteredVocabulary.value.length).toBe(1);
    expect(vocab.filteredVocabulary.value[0].german).toBe('anrufen');

    // Umlaut normalization test
    vocab.search.value = 'ubernehmen';
    expect(vocab.filteredVocabulary.value.length).toBe(1);
    expect(vocab.filteredVocabulary.value[0].german).toBe('übernehmen');

    vocab.search.value = 'uebernehmen';
    expect(vocab.filteredVocabulary.value.length).toBe(1);
    expect(vocab.filteredVocabulary.value[0].german).toBe('übernehmen');
  });

  it('filters vocabulary by CEFR level filter', async () => {
    const vocab = useVocabulary();
    vocab.vocabulary.value = mockWords;

    vocab.levelFilter.value = 'B1+';
    expect(vocab.filteredVocabulary.value.length).toBe(1);
    expect(vocab.filteredVocabulary.value[0].level).toBe('B1+');
  });

  it('toggles mastered status and excludes mastered words from filtered list', () => {
    const vocab = useVocabulary();
    vocab.vocabulary.value = mockWords;

    expect(vocab.filteredVocabulary.value.length).toBe(2);
    vocab.toggleMastered(mockWords[0]);

    expect(vocab.masteredIds.value.has('1')).toBe(true);
    expect(vocab.filteredVocabulary.value.length).toBe(1);
    expect(vocab.filteredVocabulary.value[0].id).toBe('2');
  });

  it('updates SRS rating levels and session reviewed count', () => {
    const vocab = useVocabulary();
    vocab.vocabulary.value = mockWords;

    expect(vocab.sessionReviewedCount.value).toBe(0);
    vocab.updateSRS('good');
    expect(vocab.currentStudyIndex.value).toBe(1);
    expect(vocab.sessionReviewedCount.value).toBe(1);

    vocab.flushPendingSRS();
    const savedSRS = JSON.parse(localStorage.getItem('anki_srs_v2') || '{}');
    expect(savedSRS['1'].level).toBe(1);
  });

  it('records study streak accurately', () => {
    const vocab = useVocabulary();
    vocab.vocabulary.value = mockWords;

    vocab.recordStudyActivity();
    expect(vocab.studyStreak.value.streak).toBeGreaterThanOrEqual(1);
  });

  it('calculates SRS card due date accurately for cards graded before FSRS', () => {
    const now = Date.now();
    expect(getCardDueDate(undefined)).toBe(0);
    expect(getCardDueDate({ level: 0, lastReview: now })).toBe(0);
    const startOfDayIn = (days: number) => {
      const date = new Date(now);
      return new Date(date.getFullYear(), date.getMonth(), date.getDate() + days).getTime();
    };
    expect(getCardDueDate({ level: 1, lastReview: now })).toBe(startOfDayIn(LEVEL_DAYS[1]));
    expect(getCardDueDate({ level: 3, lastReview: now })).toBe(startOfDayIn(LEVEL_DAYS[3]));
    expect(getCardDueDate({ level: NaN, lastReview: now })).toBe(0);
    expect(getCardDueDate({ level: 2, lastReview: NaN })).toBe(0);
    expect(getCardDueDate({ level: Infinity, lastReview: now })).toBe(0);
  });

  it('prioritizes overdue cards over future cards in sortedStudyVocabulary', () => {
    const vocab = useVocabulary();
    vocab.vocabulary.value = mockWords;

    const now = Date.now();
    // Card 1: Level 2, reviewed 4 days ago (OVERDUE by 1 day)
    // Card 2: Level 1, reviewed just now (NOT DUE until tomorrow)
    vocab.srsData.value = {
      '1': { level: 2, lastReview: now - 4 * 24 * 60 * 60 * 1000 },
      '2': { level: 1, lastReview: now }
    };

    // Today's session holds only due cards; "all cards" keeps the rest after them
    expect(vocab.studyList.value.map((w) => w.id)).toEqual(['1']);
    vocab.setSessionMode('all');
    expect(vocab.studyList.value.map((w) => w.id)).toEqual(['1', '2']);
  });

  it('handles init fetch error gracefully', async () => {
    const consoleSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
    globalThis.fetch = vi.fn().mockRejectedValue(new Error('Network error'));

    const vocab = useVocabulary();
    await vocab.init();
    expect(vocab.vocabulary.value.length).toBe(0);
    expect(vocab.error.value).toBe('Network error');
    expect(consoleSpy).toHaveBeenCalled();
  });

  it('toggles mastered status on and off', () => {
    const vocab = useVocabulary();
    vocab.vocabulary.value = mockWords;

    vocab.toggleMastered(mockWords[0]);
    expect(vocab.masteredIds.value.has('1')).toBe(true);

    vocab.toggleMastered(mockWords[0]);
    expect(vocab.masteredIds.value.has('1')).toBe(false);
  });

  it('handles SRS transitions for again, hard, easy', () => {
    const vocab = useVocabulary();
    vocab.vocabulary.value = mockWords;

    // Test 'again' rating
    vocab.isFlipped.value = true;
    vocab.updateSRS('again');
    expect(vocab.isFlipped.value).toBe(false);
    vocab.flushPendingSRS();
    let savedSRS = JSON.parse(localStorage.getItem('anki_srs_v2') || '{}');
    expect(savedSRS['1'].level).toBe(0);

    // Test 'hard' rating
    vocab.updateSRS('hard');
    vocab.flushPendingSRS();
    savedSRS = JSON.parse(localStorage.getItem('anki_srs_v2') || '{}');
    expect(savedSRS['1'].level).toBe(0);

    // Test 'easy' rating
    vocab.updateSRS('easy');
    vocab.flushPendingSRS();
    savedSRS = JSON.parse(localStorage.getItem('anki_srs_v2') || '{}');
    expect(savedSRS['1'].level).toBe(1); // same day as "again": a short interval first
  });

  it('increments displayLimit when loadMore is called', () => {
    const vocab = useVocabulary();
    expect(vocab.displayLimit.value).toBe(24);
    vocab.loadMore();
    expect(vocab.displayLimit.value).toBe(48);
  });

  it('shuffles cards and resets shuffle on toggle', () => {
    const vocab = useVocabulary();
    vocab.vocabulary.value = mockWords;

    expect(vocab.isShuffled.value).toBe(false);
    vocab.shuffleCards();
    expect(vocab.isShuffled.value).toBe(true);
    expect(vocab.studyList.value.length).toBe(2);

    vocab.shuffleCards();
    expect(vocab.isShuffled.value).toBe(false);
  });

  it('navigates nextCard and prevCard correctly', () => {
    const vocab = useVocabulary();
    vocab.vocabulary.value = mockWords;

    expect(vocab.currentStudyIndex.value).toBe(0);
    vocab.nextCard();
    expect(vocab.currentStudyIndex.value).toBe(1);
    vocab.prevCard();
    expect(vocab.currentStudyIndex.value).toBe(0);
  });

  it('persists isAutoplay state to localStorage', async () => {
    const vocab = useVocabulary();
    expect(vocab.isAutoplay.value).toBe(false);
    vocab.isAutoplay.value = true;
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(localStorage.getItem('anki_autoplay')).toBe('true');
  });

  it('debounces saveSRS and flushes immediately with flushPendingSRS', () => {
    const vocab = useVocabulary();
    vocab.vocabulary.value = mockWords;

    vocab.updateSRS('good');
    expect(localStorage.getItem('anki_srs_v2')).toBeNull();

    vocab.flushPendingSRS();
    expect(localStorage.getItem('anki_srs_v2')).not.toBeNull();
  });

  it('updates the due-card count as time passes once the clock ticks', () => {
    vi.useFakeTimers();
    const start = Date.UTC(2026, 9, 30, 9);
    vi.setSystemTime(start);
    try {
      const vocab = useVocabulary();
      vocab.vocabulary.value = mockWords;
      vocab.masteredIds.value = new Set<string>();
      // Both cards reviewed now at level 1 → due in one day
      vocab.srsData.value = {
        '1': { level: 1, lastReview: start },
        '2': { level: 1, lastReview: start }
      };
      tickDueClock();
      expect(vocab.dueCardsCount.value).toBe(0);

      vi.setSystemTime(start + LEVEL_DAYS[1] * 86_400_000 + 1000);
      // Without a tick the cached computed would still say 0
      expect(vocab.dueCardsCount.value).toBe(0);
      tickDueClock();
      expect(vocab.dueCardsCount.value).toBe(2);
    } finally {
      vi.useRealTimers();
    }
  });

  it('studying shows every card once, in order, without skipping (grades do not reshuffle)', () => {
    const vocab = useVocabulary();
    vocab.vocabulary.value = ['A', 'B', 'C', 'D', 'E'].map((german) => ({
      ...mockWords[0]!,
      id: german,
      german
    }));
    vocab.isStudyMode.value = true;

    const shown: string[] = [];
    for (let i = 0; i < 5; i++) {
      shown.push(vocab.studyList.value[vocab.currentStudyIndex.value]!.german);
      vocab.updateSRS(i === 2 ? 'easy' : 'good');
    }
    expect(shown).toEqual(['A', 'B', 'C', 'D', 'E']);
  });
});
