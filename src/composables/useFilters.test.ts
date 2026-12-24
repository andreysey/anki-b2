import { describe, it, expect, beforeEach } from 'vitest';
import type { Word } from '../types';
import { useVocabulary } from './useVocabulary';

const word = (id: string, german: string, extra: Partial<Word> = {}): Word => ({
  id,
  german,
  german_audio: german,
  english: id,
  ukrainian: id,
  level: 'B1+',
  thema: 1,
  ...extra
});

const DIE = '<span style="color: #ef4444; font-weight: bold;">die</span>';
const department = word('department', `${DIE} Abteilung, -en`, { levels: ['B1+', 'B2'] });
const hire = word('hire', 'jdn. ein|stellen', { level: 'B2', thema: 2, levels: ['B2'] });

describe('dictionary search and filters', () => {
  const vocab = useVocabulary();
  const found = () => vocab.dictionaryWords.value.map((w) => w.id);

  beforeEach(() => {
    vocab.vocabulary.value = [department, hire];
    vocab.masteredIds.value = new Set();
    vocab.search.value = '';
    vocab.levelFilter.value = 'all';
    vocab.themaFilter.value = 'all';
  });

  it.each([
    ['die Abteilung', ['department']],
    ['color', []], // markup is not searchable
    ['span', []],
    ['einstellen', ['hire']],
    ['ein|stellen', ['hire']]
  ])('search "%s"', (query, ids) => {
    vocab.search.value = query;
    expect(found()).toEqual(ids);
  });

  it('lists words of both levels under B2 too', () => {
    vocab.levelFilter.value = 'B2';
    expect(found()).toEqual(['department', 'hire']);
  });

  it('shows a picked word despite filters, as plain text in the search box', () => {
    vocab.levelFilter.value = 'B2';
    vocab.themaFilter.value = '2';
    vocab.showWord(department);
    expect(vocab.search.value).toBe('die Abteilung, -en');
    expect(found()).toEqual(['department']);
  });

  it('shows a picked word that is mastered until the search changes', () => {
    vocab.toggleMastered(department);
    vocab.showWord(department);
    expect(found()).toEqual(['department']);
    expect(vocab.filteredVocabulary.value).toEqual([]); // not studied again
    vocab.search.value = 'die Abteilung';
    expect(found()).toEqual([]);
  });
});
