export interface Word {
  level: string;
  /** Every level the word belongs to; `level` is the first one it appears in */
  levels?: string[];
  thema: number;
  german: string;
  german_audio: string;
  english: string;
  ukrainian: string;
  example?: string;
  id?: string;
  _searchIndex?: string; // Normalized search text, built on the first search (words.ts)
}

export interface SRSState {
  /** 0 = not known yet, due now; 1–5 group cards by interval (see LEVEL_DAYS in srs.ts) */
  level: number;
  lastReview: number;
  /** FSRS memory state; missing for cards last graded before FSRS */
  stability?: number;
  difficulty?: number;
}

export type StudyDirection = 'DE_TO_UA' | 'UA_TO_DE';

export interface SelectOption<T> {
  label: string;
  value: T;
}
