import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { STORAGE_KEYS } from '../constants/storage';

// Each tab has its own copy of the modules but shares localStorage
const openTab = async () => {
  vi.resetModules();
  const progress = await import('./useProgress');
  return { ...progress.useProgress(), flush: progress.flushPendingSRS };
};
const read = (key: string) => JSON.parse(localStorage.getItem(key) ?? 'null');
const NOW = new Date(2026, 11, 24, 12).getTime();

describe('progress with several tabs open', () => {
  beforeEach(() => {
    localStorage.clear();
    vi.useFakeTimers({ now: NOW });
  });
  afterEach(() => {
    vi.clearAllTimers();
    vi.useRealTimers();
    localStorage.clear();
  });

  it('an old tab that saves or closes keeps reviews made in a newer tab', async () => {
    const oldTab = await openTab();
    const newTab = await openTab();
    newTab.recordReview('a-1', 'good');
    newTab.flush();

    oldTab.flush(); // closing or hiding the tab
    expect(read(STORAGE_KEYS.SRS_DATA)).toHaveProperty('a-1');

    oldTab.recordReview('b-1', 'good');
    oldTab.flush();
    expect(Object.keys(read(STORAGE_KEYS.SRS_DATA)).sort()).toEqual(['a-1', 'b-1']);
  });

  it('keeps the most recent review of the same card', async () => {
    const oldTab = await openTab();
    oldTab.recordReview('a-1', 'good');
    oldTab.flush();
    const newTab = await openTab();
    vi.setSystemTime(NOW + 1000);
    newTab.recordReview('a-1', 'good');
    newTab.flush();

    oldTab.flush();
    expect(read(STORAGE_KEYS.SRS_DATA)['a-1']).toEqual({ level: 2, lastReview: NOW + 1000 });
  });

  it('keeps words mastered in another tab, and un-mastering stays possible', async () => {
    const oldTab = await openTab();
    const newTab = await openTab();
    newTab.toggleMasteredKey('a-1');
    oldTab.toggleMasteredKey('b-1');
    expect(read(STORAGE_KEYS.MASTERED_WORDS).sort()).toEqual(['a-1', 'b-1']);

    oldTab.toggleMasteredKey('a-1');
    expect(read(STORAGE_KEYS.MASTERED_WORDS)).toEqual(['b-1']);
    newTab.toggleMasteredKey('c-1');
    expect(read(STORAGE_KEYS.MASTERED_WORDS).sort()).toEqual(['b-1', 'c-1']);
  });

  it('takes over changes from other tabs, but keeps its state when nothing is new', async () => {
    const oldTab = await openTab();
    const newTab = await openTab();
    newTab.recordReview('a-1', 'good');
    newTab.toggleMasteredKey('b-1');
    newTab.flush();

    window.dispatchEvent(new StorageEvent('storage', { key: STORAGE_KEYS.SRS_DATA }));
    expect(oldTab.srsData.value['a-1']?.level).toBe(1);
    expect(oldTab.masteredIds.value.has('b-1')).toBe(true);
    expect(oldTab.studyStreak.value.streak).toBe(1);

    const before = oldTab.srsData.value;
    window.dispatchEvent(new StorageEvent('storage', { key: STORAGE_KEYS.SRS_DATA }));
    expect(oldTab.srsData.value).toBe(before); // a new object would restart the study session
  });

  it('does not lose progress in memory when storage was emptied', async () => {
    const tab = await openTab();
    tab.toggleMasteredKey('a-1');
    tab.recordReview('b-1', 'good');
    localStorage.clear();
    window.dispatchEvent(new StorageEvent('storage', { key: null }));
    expect(tab.masteredIds.value.has('a-1')).toBe(true);
    expect(tab.srsData.value).toHaveProperty('b-1');
  });

  it('does not reset the streak when another tab already continued it', async () => {
    localStorage.setItem(
      STORAGE_KEYS.STUDY_STREAK,
      JSON.stringify({ lastDate: '2026-12-20', streak: 3 })
    );
    const oldTab = await openTab();
    localStorage.setItem(
      STORAGE_KEYS.STUDY_STREAK,
      JSON.stringify({ lastDate: '2026-12-23', streak: 6 })
    );
    oldTab.recordReview('a-1', 'good');
    expect(read(STORAGE_KEYS.STUDY_STREAK)).toEqual({ lastDate: '2026-12-24', streak: 7 });
  });
});
