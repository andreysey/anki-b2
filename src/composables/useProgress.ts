// Learning progress: mastered words, SRS state, daily streak — and its persistence
// (shared module-level state).
import { ref, computed, toRaw } from 'vue';
import type { SRSState } from '../types';
import { safeStorage } from '../utils/storage';
import { STORAGE_KEYS } from '../constants/storage';
import { requestPersistentStorage } from '../utils/dataSafety';
import { getCardDueDate, reviewCard, toLocalDateString, type Rating } from '../utils/srs';
import { getItemKey } from '../utils/words';
import { mergeProgress, migrateProgressKeys } from '../utils/progressKeys';
import { useVocabularyData } from './useVocabularyData';

export interface StudyStreakData {
  lastDate: string; // 'YYYY-MM-DD'
  streak: number;
}

const SRS_SAVE_DEBOUNCE_MS = 500;

const stored = migrateProgressKeys(
  safeStorage.getItem<unknown>(STORAGE_KEYS.MASTERED_WORDS, []),
  safeStorage.getItem<unknown>(STORAGE_KEYS.SRS_DATA, {})
);
const masteredIds = ref<Set<string>>(new Set<string>(stored.masteredIds));
const srsData = ref<Record<string, SRSState>>(stored.srsData);
if (stored.changed) {
  // Progress saved by an older version (or partly unreadable): store the cleaned version
  safeStorage.setItem(STORAGE_KEYS.MASTERED_WORDS, stored.masteredIds);
  safeStorage.setItem(STORAGE_KEYS.SRS_DATA, stored.srsData);
}
const loadStreak = (): StudyStreakData =>
  safeStorage.getItem<StudyStreakData>(
    STORAGE_KEYS.STUDY_STREAK,
    { lastDate: '', streak: 0 },
    (v) =>
      !!v &&
      typeof v === 'object' &&
      typeof (v as StudyStreakData).lastDate === 'string' &&
      Number.isFinite((v as StudyStreakData).streak)
  );
const studyStreak = ref<StudyStreakData>(loadStreak());
const sessionReviewedCount = ref(0);

// "Now" for due-card counting. A computed calling Date.now() never re-runs as time passes,
// so the app ticks this clock (every minute and when the tab becomes visible).
const dueClock = ref(Date.now());
export const tickDueClock = (): void => {
  dueClock.value = Date.now();
};

// ── Several tabs ─────────────────────────────────────────────────────────────
// Every tab has its own copy of the progress, and a tab left open for days has an old one. So
// never write that copy as it is: merge it with what other tabs saved, and take over their changes.

/** Our reviews plus those saved by other tabs; for each card the more recent review wins. */
const mergeWithStoredSRS = () =>
  mergeProgress(
    { masteredIds: [], srsData: toRaw(srsData.value) },
    [],
    safeStorage.getItem<unknown>(STORAGE_KEYS.SRS_DATA, {})
  );

const writeSRS = () => safeStorage.setItem(STORAGE_KEYS.SRS_DATA, mergeWithStoredSRS().srsData);

/** Mastered words can also be un-mastered, so the saved list replaces ours instead of merging. */
const syncMastered = () => {
  const saved = safeStorage.getItem<unknown>(STORAGE_KEYS.MASTERED_WORDS, null);
  if (!Array.isArray(saved)) return; // nothing saved (yet): keep ours
  const { masteredIds: ids } = migrateProgressKeys(saved, {});
  const current = masteredIds.value;
  if (ids.length !== current.size || ids.some((id) => !current.has(id))) {
    masteredIds.value = new Set<string>(ids);
  }
};

const syncStreak = () => {
  const saved = loadStreak();
  if (saved.lastDate > studyStreak.value.lastDate) studyStreak.value = saved;
};

/** Takes over progress saved by other tabs. Leaves the state alone when there is nothing new. */
const syncFromStorage = () => {
  const { srsData: merged, summary } = mergeWithStoredSRS();
  // A new object rebuilds the study session, so cards reviewed in another tab don't come again
  if (summary.added || summary.updated) srsData.value = merged;
  syncMastered();
  syncStreak();
};

// ── Persistence ──────────────────────────────────────────────────────────────
let saveSRSTimeout: ReturnType<typeof setTimeout> | null = null;

export const flushPendingSRS = (): void => {
  if (saveSRSTimeout !== null) {
    clearTimeout(saveSRSTimeout);
    saveSRSTimeout = null;
  }
  writeSRS();
};

/** Debounced save while grading quickly; `immediate` writes right away. */
export const saveSRS = (immediate = false): void => {
  if (immediate) {
    flushPendingSRS();
    return;
  }
  if (saveSRSTimeout !== null) clearTimeout(saveSRSTimeout);
  saveSRSTimeout = setTimeout(() => {
    saveSRSTimeout = null;
    writeSRS();
  }, SRS_SAVE_DEBOUNCE_MS);
};

// Never lose a pending debounced save when the tab closes or goes to the background
if (typeof window !== 'undefined') {
  window.addEventListener('beforeunload', flushPendingSRS);
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') flushPendingSRS();
    else syncFromStorage(); // phones may freeze background tabs, which then miss storage events
  });
  // Fires only in the other tabs, not in the one that saved
  window.addEventListener('storage', syncFromStorage);
}

const saveMastered = () =>
  safeStorage.setItem(STORAGE_KEYS.MASTERED_WORDS, Array.from(masteredIds.value));

// ── Streak ───────────────────────────────────────────────────────────────────

const recordStudyActivity = () => {
  const now = new Date();
  const today = toLocalDateString(now);
  syncStreak();
  const current = studyStreak.value;
  if (current.lastDate === today) return; // Already recorded activity today

  const yesterday = new Date(now);
  yesterday.setDate(now.getDate() - 1);
  const streak = current.lastDate === toLocalDateString(yesterday) ? (current.streak || 0) + 1 : 1;

  studyStreak.value = { lastDate: today, streak };
  safeStorage.setItem(STORAGE_KEYS.STUDY_STREAK, studyStreak.value);
  // First study of the day: make sure the browser won't wipe the progress
  void requestPersistentStorage();
};

// ── Updates ──────────────────────────────────────────────────────────────────
const recordReview = (key: string, rating: Rating) => {
  srsData.value[key] = reviewCard(srsData.value[key], rating, Date.now());
  saveSRS();
  sessionReviewedCount.value++;
  recordStudyActivity();
};

const toggleMasteredKey = (key: string) => {
  const wasMastered = masteredIds.value.has(key); // what the user sees, before syncing
  syncMastered();
  if (wasMastered) masteredIds.value.delete(key);
  else masteredIds.value.add(key);
  saveMastered();
};

/** Merges a backup into the current progress; for each card the more recent review wins. */
const restoreProgress = (newMasteredIds: string[], newSrsData: Record<string, SRSState>) => {
  syncFromStorage();
  const merged = mergeProgress(
    { masteredIds: masteredIds.value, srsData: srsData.value },
    newMasteredIds,
    newSrsData
  );
  masteredIds.value = new Set<string>(merged.masteredIds);
  srsData.value = merged.srsData;
  saveMastered();
  saveSRS(true);
};

const dueCardsCount = computed(() => {
  const now = dueClock.value;
  const { vocabulary } = useVocabularyData();
  return vocabulary.value.reduce((count, item) => {
    const key = getItemKey(item);
    if (masteredIds.value.has(key)) return count;
    return getCardDueDate(srsData.value[key]) <= now ? count + 1 : count;
  }, 0);
});

export function useProgress() {
  return {
    masteredIds,
    srsData,
    studyStreak,
    sessionReviewedCount,
    dueCardsCount,
    recordReview,
    recordStudyActivity,
    toggleMasteredKey,
    restoreProgress,
    saveSRS,
    flushPendingSRS
  };
}
