<script setup lang="ts">
import type { Rating } from '../utils/srs';

defineProps<{
  /** Days until the card comes back for each grade; 0 = again today */
  intervals?: Record<Rating, number>;
}>();

const emit = defineEmits<{
  (e: 'grade', rating: Rating): void;
}>();

interface Grade {
  rating: Rating;
  label: string;
  title: string;
  key: number;
  /** Swipe direction that also gives this grade on touch screens */
  swipe?: '←' | '→';
  tone: string;
}

const GRADES: Grade[] = [
  {
    rating: 'again',
    label: 'AGAIN',
    title: 'Again: not remembered, repeat it after a few cards (Shortcut: Key 1 or Swipe Left)',
    key: 1,
    swipe: '←',
    tone: 'bg-red-50 hover:bg-red-100/80 dark:bg-red-500/15 dark:hover:bg-red-500/25 border-red-200 dark:border-red-500/30 text-red-700 dark:text-red-400'
  },
  {
    rating: 'hard',
    label: 'HARD',
    title: 'Hard: remembered with effort, comes back sooner (Shortcut: Key 2)',
    key: 2,
    tone: 'bg-amber-50 hover:bg-amber-100/80 dark:bg-amber-500/15 dark:hover:bg-amber-500/25 border-amber-200 dark:border-amber-500/30 text-amber-700 dark:text-amber-400'
  },
  {
    rating: 'good',
    label: 'GOOD',
    title: 'Good: remembered (Shortcut: Key 3 or Swipe Right)',
    key: 3,
    swipe: '→',
    tone: 'bg-emerald-50 hover:bg-emerald-100/80 dark:bg-emerald-500/15 dark:hover:bg-emerald-500/25 border-emerald-200 dark:border-emerald-500/30 text-emerald-700 dark:text-emerald-400'
  },
  {
    rating: 'easy',
    label: 'EASY',
    title: 'Easy: remembered at once, comes back much later (Shortcut: Key 4)',
    key: 4,
    tone: 'bg-blue-50 hover:bg-blue-100/80 dark:bg-blue-500/15 dark:hover:bg-blue-500/25 border-blue-200 dark:border-blue-500/30 text-blue-700 dark:text-blue-400'
  }
];

const formatInterval = (days: number): string =>
  days === 0
    ? 'today'
    : days === 1
      ? '1 day'
      : days < 60
        ? `${days} days`
        : `${Math.round(days / 30)} months`;
</script>

<template>
  <!-- macOS Floating Action Island (SRS Grading HUD) -->
  <div
    class="macos-floating-hud p-2 sm:p-2.5 w-full grid grid-cols-2 sm:grid-cols-4 gap-2 sm:gap-2.5 animate-in fade-in slide-in-from-bottom-2 duration-300 shadow-lg shadow-slate-200/40 dark:shadow-2xl"
  >
    <button
      v-for="grade in GRADES"
      :key="grade.rating"
      :title="grade.title"
      :class="[
        'flex flex-col items-center justify-center py-2 px-1.5 sm:px-2 rounded-xl active:scale-95 border font-bold transition-all cursor-pointer group',
        grade.tone
      ]"
      @click="emit('grade', grade.rating)"
    >
      <!-- Key number for keyboards, swipe hint for touch screens -->
      <span class="text-xs tracking-wide"
        >{{ grade.label }}<span class="pointer-coarse:hidden"> ({{ grade.key }})</span></span
      >
      <span v-if="intervals" class="text-[11px] font-medium mt-0.5">{{
        formatInterval(intervals[grade.rating])
      }}</span>
      <span
        v-if="grade.swipe"
        class="hidden pointer-coarse:inline text-[9.5px] font-mono mt-0.5"
        aria-hidden="true"
        >Swipe {{ grade.swipe }}</span
      >
    </button>
  </div>
</template>
