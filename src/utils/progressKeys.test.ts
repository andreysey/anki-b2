import { describe, it, expect, vi, beforeEach } from 'vitest';
import { mergeProgress, migrateProgressKeys } from './progressKeys';
import { getItemKey, normalizeItemKey } from './words';
import type { Word } from '../types';
import dataJson from '../../public/data.json';

const RED_DIE = '<span style="color: #ef4444; font-weight: bold;">die</span>';
const LEGACY = `${RED_DIE} Abteilung, -en-1`;
const CURRENT = 'die Abteilung, -en-1';

describe('card keys', () => {
  it('do not contain display markup', () => {
    const word = { german: `${RED_DIE} Abteilung, -en`, thema: 1 } as Word;
    expect(getItemKey(word)).toBe(CURRENT);
  });

  it('stay the same when article colours change', () => {
    const recoloured = {
      german: '<span style="color: #b91c1c">die</span> Abteilung, -en',
      thema: 1
    };
    expect(getItemKey(recoloured as Word)).toBe(CURRENT);
  });

  it('old keys convert to the current key; current keys stay as they are', () => {
    expect(normalizeItemKey(LEGACY)).toBe(CURRENT);
    expect(normalizeItemKey(CURRENT)).toBe(CURRENT);
    // Hyphens and numbers inside the word must not be mistaken for the thema
    expect(normalizeItemKey('<b>der</b> 3-D-Drucker, --12')).toBe('der 3-D-Drucker, --12');
  });

  it('every card in data.json converts from its old key to exactly its current key', () => {
    const words = dataJson as Word[];
    expect(words.length).toBeGreaterThan(3000);
    const current = new Set<string>();
    for (const word of words) {
      const key = getItemKey(word);
      expect(normalizeItemKey(`${word.german}-${word.thema}`)).toBe(key);
      current.add(key);
    }
    expect(current.size).toBe(words.length); // keys are unique
  });
});

describe('migrateProgressKeys', () => {
  it('renames old keys and reports the change', () => {
    const result = migrateProgressKeys([LEGACY], { [LEGACY]: { level: 2, lastReview: 100 } });
    expect(result).toEqual({
      masteredIds: [CURRENT],
      srsData: { [CURRENT]: { level: 2, lastReview: 100 } },
      changed: true
    });
  });

  it('leaves current data untouched', () => {
    const result = migrateProgressKeys([CURRENT], { [CURRENT]: { level: 1, lastReview: 5 } });
    expect(result.changed).toBe(false);
    expect(result.srsData).toEqual({ [CURRENT]: { level: 1, lastReview: 5 } });
  });

  it('keeps the most recent review when a card exists under both keys', () => {
    const newer = { level: 3, lastReview: 200 };
    const older = { level: 1, lastReview: 100 };
    expect(migrateProgressKeys([], { [LEGACY]: older, [CURRENT]: newer }).srsData).toEqual({
      [CURRENT]: newer
    });
    expect(migrateProgressKeys([], { [CURRENT]: older, [LEGACY]: newer }).srsData).toEqual({
      [CURRENT]: newer
    });
  });

  it('merges a word marked as mastered under both keys', () => {
    const result = migrateProgressKeys([LEGACY, CURRENT], {});
    expect(result).toMatchObject({ masteredIds: [CURRENT], changed: true });
  });
});

describe('mergeProgress (restoring a backup)', () => {
  const OTHER = 'der Antrag, ¨-e-2';

  it('keeps the more recent review of each card and adds cards missing here', () => {
    const current = {
      masteredIds: new Set<string>(['mine']),
      srsData: {
        [CURRENT]: { level: 4, lastReview: 500 }, // newer here
        [OTHER]: { level: 1, lastReview: 100 } // older here
      }
    };
    const result = mergeProgress(current, ['fromBackup'], {
      [CURRENT]: { level: 1, lastReview: 200 },
      [OTHER]: { level: 3, lastReview: 300 },
      'das Neue-3': { level: 2, lastReview: 50 }
    });

    expect(result.srsData).toEqual({
      [CURRENT]: { level: 4, lastReview: 500 },
      [OTHER]: { level: 3, lastReview: 300 },
      'das Neue-3': { level: 2, lastReview: 50 }
    });
    expect(result.masteredIds.sort()).toEqual(['fromBackup', 'mine']);
    expect(result.summary).toEqual({ added: 1, updated: 1, kept: 1, masteredAdded: 1 });
  });

  it('restoring the same backup twice changes nothing', () => {
    const backup = { [CURRENT]: { level: 2, lastReview: 10 } };
    const first = mergeProgress({ masteredIds: [], srsData: {} }, [CURRENT], backup);
    const second = mergeProgress(first, [CURRENT], backup);
    expect(second.srsData).toEqual(first.srsData);
    expect(second.summary).toEqual({ added: 0, updated: 0, kept: 1, masteredAdded: 0 });
  });

  it('converts old keys in the backup before merging', () => {
    const result = mergeProgress(
      { masteredIds: [], srsData: { [CURRENT]: { level: 1, lastReview: 1 } } },
      [],
      { [LEGACY]: { level: 3, lastReview: 2 } }
    );
    expect(result.srsData).toEqual({ [CURRENT]: { level: 3, lastReview: 2 } });
  });
});

describe('unreadable saved progress', () => {
  it.each([
    ['null', null, null],
    ['wrong types', { a: 1 }, ['not', 'an', 'object']],
    ['a string', 'oops', 'oops']
  ])('%s becomes empty progress instead of an error', (_name, mastered, srs) => {
    expect(migrateProgressKeys(mastered, srs)).toEqual({
      masteredIds: [],
      srsData: {},
      changed: true
    });
  });

  it('drops broken entries and keeps the valid ones', () => {
    const valid = { level: 2, lastReview: 10 };
    const result = migrateProgressKeys([CURRENT, 42, '', null], {
      [CURRENT]: valid,
      broken: null,
      nan: { level: Number.NaN, lastReview: 1 },
      text: { level: '3', lastReview: 1 },
      ['__proto__']: valid
    });
    expect(result).toEqual({
      masteredIds: [CURRENT],
      srsData: { [CURRENT]: valid },
      changed: true
    });
    expect(Object.getPrototypeOf(result.srsData)).toBe(Object.prototype);
  });

  it('keeps valid FSRS values and drops broken ones, but not the card', () => {
    const base = { level: 2, lastReview: 10 };
    const good = { ...base, stability: 4.2, difficulty: 5.1 };
    expect(migrateProgressKeys([], { [CURRENT]: good })).toMatchObject({
      srsData: { [CURRENT]: good },
      changed: false
    });
    for (const bad of [
      { stability: -1 },
      { stability: 'x' },
      { difficulty: 99 },
      { difficulty: null }
    ]) {
      const result = migrateProgressKeys([], { [CURRENT]: { ...good, ...bad } });
      expect(result).toMatchObject({ srsData: { [CURRENT]: base }, changed: true });
      expect(result.srsData[CURRENT]).toEqual(base);
    }
  });

  it('clamps out-of-range levels', () => {
    expect(migrateProgressKeys([], { [CURRENT]: { level: 99, lastReview: -5 } }).srsData).toEqual({
      [CURRENT]: { level: 5, lastReview: 0 }
    });
  });
});

describe('saved progress from an older version', () => {
  beforeEach(() => {
    localStorage.clear();
    vi.resetModules();
  });

  it('is moved to the current keys when the app starts', async () => {
    localStorage.setItem('anki_srs_v2', JSON.stringify({ [LEGACY]: { level: 4, lastReview: 1 } }));
    localStorage.setItem('anki_mastered_words', JSON.stringify([LEGACY]));

    const { useProgress } = await import('../composables/useProgress');
    const { srsData, masteredIds } = useProgress();

    expect(srsData.value).toEqual({ [CURRENT]: { level: 4, lastReview: 1 } });
    expect([...masteredIds.value]).toEqual([CURRENT]);
    expect(JSON.parse(localStorage.getItem('anki_srs_v2')!)).toEqual(srsData.value);
    expect(JSON.parse(localStorage.getItem('anki_mastered_words')!)).toEqual([CURRENT]);
  });

  it.each([
    ['progress is null', 'anki_srs_v2', 'null'],
    ['mastered words are an object', 'anki_mastered_words', '{"a":1}'],
    ['a card entry is null', 'anki_srs_v2', '{"x":null}'],
    ['the streak is null', 'anki_study_streak_v1', 'null']
  ])('does not crash the app when %s', async (_name, key, value) => {
    localStorage.setItem(key, value);
    const { useProgress } = await import('../composables/useProgress');
    const progress = useProgress();

    progress.recordReview(CURRENT, 'good');
    expect(progress.srsData.value[CURRENT]?.level).toBe(1);
    expect(progress.dueCardsCount.value).toBe(0);
    expect(progress.studyStreak.value.streak).toBe(1);
  });

  it('is migrated when restored from an old backup', async () => {
    const { useProgress } = await import('../composables/useProgress');
    const { restoreProgress, srsData, masteredIds } = useProgress();

    restoreProgress([LEGACY], { [LEGACY]: { level: 2, lastReview: 9 } });

    expect(srsData.value).toEqual({ [CURRENT]: { level: 2, lastReview: 9 } });
    expect([...masteredIds.value]).toEqual([CURRENT]);
  });
});
