import { describe, it, expect, beforeEach, vi } from 'vitest';
import { nextTick } from 'vue';
import type { Word } from '../types';
import { buildDailySession, NEW_CARDS_PER_DAY } from '../utils/srs';

const DAY = 24 * 60 * 60 * 1000;
const word = (id: string): Word => ({
  id,
  german: id,
  english: id,
  ukrainian: id,
  level: 'B2',
  thema: 1,
  german_audio: id
});
const deck = (n: number) => Array.from({ length: n }, (_, i) => word(`w${i}`));

describe('buildDailySession', () => {
  it('takes due reviews first, then new cards up to the quota, and skips cards not due', () => {
    const now = 10 * DAY;
    const cards = [word('due'), word('later'), word('new1'), word('new2'), word('new3')];
    const reviews = {
      due: { level: 1, lastReview: now - 2 * DAY },
      later: { level: 3, lastReview: now - DAY }
    };
    const session = buildDailySession(cards, reviews, now, 2);
    expect(session.cards.map((c) => c.id)).toEqual(['due', 'new1', 'new2']);
    expect(session).toMatchObject({ dueCount: 1, newCount: 2, newLeft: 1 });
  });
});

describe('daily study session', () => {
  beforeEach(() => {
    localStorage.clear();
    vi.resetModules();
  });

  const setup = async (cards = deck(25)) => {
    const { useVocabulary } = await import('./useVocabulary');
    const vocab = useVocabulary();
    vocab.vocabulary.value = cards;
    vocab.isStudyMode.value = true;
    await nextTick();
    return vocab;
  };

  it(`offers ${NEW_CARDS_PER_DAY} new cards a day, then is done`, async () => {
    const vocab = await setup();
    expect(vocab.studyList.value).toHaveLength(NEW_CARDS_PER_DAY);

    for (let i = 0; i < NEW_CARDS_PER_DAY; i++) vocab.updateSRS('good');
    expect(vocab.isSessionDone.value).toBe(true);
    expect(vocab.studyList.value).toHaveLength(NEW_CARDS_PER_DAY); // the session did not reshape
  });

  it('"again" keeps the card in the session; grading never skips one', async () => {
    const vocab = await setup(deck(3));
    const shown: string[] = [];
    for (const rating of ['again', 'good', 'good', 'good'] as const) {
      shown.push(vocab.studyList.value[vocab.currentStudyIndex.value]!.id!);
      vocab.updateSRS(rating);
    }
    expect(shown).toEqual(['w0', 'w0', 'w1', 'w2']);
    expect(vocab.isSessionDone.value).toBe(true);
  });

  it('"+10 more new" extends today with the next new cards', async () => {
    const vocab = await setup();
    for (let i = 0; i < NEW_CARDS_PER_DAY; i++) vocab.updateSRS('good');

    vocab.addNewCards();
    await nextTick();
    expect(vocab.isSessionDone.value).toBe(false);
    expect(vocab.currentStudyIndex.value).toBe(0);
    expect(vocab.studyList.value.map((w) => w.id)).toEqual(
      deck(25)
        .slice(10, 20)
        .map((w) => w.id)
    );
  });

  it('remembers new cards seen today after a reload', async () => {
    let vocab = await setup();
    for (let i = 0; i < 4; i++) vocab.updateSRS('good');
    (await import('./useProgress')).flushPendingSRS(); // what closing the page does

    vi.resetModules(); // reload: progress and today's count come from storage
    vocab = await setup();
    expect(vocab.studyList.value.map((w) => w.id)).toEqual(
      deck(25)
        .slice(4, 10)
        .map((w) => w.id)
    );
  });

  it('starts fresh on a new day', async () => {
    let vocab = await setup();
    for (let i = 0; i < NEW_CARDS_PER_DAY; i++) vocab.updateSRS('good');
    const saved = JSON.parse(localStorage.getItem('anki_daily_study_v1')!);
    localStorage.setItem('anki_daily_study_v1', JSON.stringify({ ...saved, date: '2000-01-01' }));

    vi.resetModules();
    vocab = await setup();
    expect(vocab.dailySession.value.newCount).toBe(NEW_CARDS_PER_DAY);
  });

  it('mastering a word removes it without skipping the next one', async () => {
    const vocab = await setup(deck(3));
    vocab.toggleMastered(vocab.studyList.value[0]!);
    await nextTick();
    expect(vocab.studyList.value[vocab.currentStudyIndex.value]!.id).toBe('w1');
  });

  it('"keep studying everything" switches to all cards', async () => {
    const vocab = await setup();
    vocab.setSessionMode('all');
    await nextTick();
    expect(vocab.studyList.value).toHaveLength(25);
  });

  const shown = (vocab: Awaited<ReturnType<typeof setup>>) =>
    vocab.studyList.value[vocab.currentStudyIndex.value]?.id;

  it('mastering a flipped card shows the next one from the front', async () => {
    const vocab = await setup(deck(3));
    vocab.isFlipped.value = true;
    vocab.toggleMastered(vocab.studyList.value[0]!);
    expect(shown(vocab)).toBe('w1');
    expect(vocab.isFlipped.value).toBe(false);
  });

  it('mastering the last card finishes the session', async () => {
    const vocab = await setup(deck(3));
    vocab.updateSRS('good');
    vocab.updateSRS('good');
    vocab.toggleMastered(vocab.studyList.value[2]!);
    expect(vocab.isSessionDone.value).toBe(true);
  });

  it('mastering another word keeps the current card and its side', async () => {
    const vocab = await setup(deck(4));
    vocab.nextCard();
    vocab.nextCard();
    vocab.isFlipped.value = true;
    vocab.toggleMastered(vocab.studyList.value[0]!);
    expect(shown(vocab)).toBe('w2');
    expect(vocab.isFlipped.value).toBe(true);
  });

  it.each(['daily', 'all'] as const)(
    'mastering a card never skips or repeats others (%s, shuffled and not)',
    async (mode) => {
      for (const shuffle of [false, true]) {
        localStorage.clear();
        vi.resetModules();
        const vocab = await setup(deck(9));
        vocab.setSessionMode(mode);
        await nextTick();
        if (shuffle) vocab.shuffleCards();
        const seen: string[] = [];
        for (let i = 0; i < 9; i++) {
          seen.push(shown(vocab)!);
          if (i % 3 === 1)
            vocab.toggleMastered(vocab.studyList.value[vocab.currentStudyIndex.value]!);
          else vocab.updateSRS('good');
        }
        expect(new Set(seen).size).toBe(9);
      }
    }
  );
});
