<script setup lang="ts">
import { computed, ref, watch, onUnmounted } from 'vue';
import type { Word } from '../types';
import { Input } from './ui/input';
import { Button } from './ui/button';
import { Search, X, List, GraduationCap, ChevronDown } from '@lucide/vue';
import { getThemaLabel } from '../utils/thema';
import { hasLevel } from '../utils/words';

const props = defineProps<{
  vocabulary: Word[];
  search: string;
  level: string;
  thema: string;
  isStudyMode: boolean;
  totalCount?: number;
  filteredCount?: number;
}>();

// Shortcut hint matches the OS: ⌘K on Apple devices, Ctrl+K elsewhere
const shortcutLabel =
  typeof navigator !== 'undefined' && /Mac|iPhone|iPad/.test(navigator.userAgent) ? '⌘K' : 'Ctrl+K';

const emit = defineEmits<{
  (e: 'update:search', value: string): void;
  (e: 'update:level', value: string): void;
  (e: 'update:thema', value: string): void;
  (e: 'update:isStudyMode', value: boolean): void;
}>();

const themes = computed(() => {
  const relevantVocab =
    props.level === 'all'
      ? props.vocabulary
      : props.vocabulary.filter((item) => hasLevel(item, props.level));

  return [...new Set(relevantVocab.map((item) => item.thema))].sort((a, b) => a - b);
});

const themeOptions = computed(() => {
  return [
    { label: 'All Themes', value: 'all' },
    ...themes.value.map((t) => ({
      label: getThemaLabel(t),
      value: t.toString()
    }))
  ];
});

const levelOptions = [
  { label: 'All Levels', value: 'all' },
  { label: 'B1+', value: 'B1+' },
  { label: 'B2', value: 'B2' }
];

// The field updates on every key; the (heavier) search over ~3600 words runs once typing pauses
const SEARCH_DEBOUNCE_MS = 150;
const searchInput = ref(props.search);
let searchTimer: ReturnType<typeof setTimeout> | null = null;

const cancelPendingSearch = () => {
  if (searchTimer !== null) clearTimeout(searchTimer);
  searchTimer = null;
};

const onSearchInput = (value: string) => {
  searchInput.value = value;
  cancelPendingSearch();
  if (!value.trim()) {
    emit('update:search', value); // clearing shows all words right away
    return;
  }
  searchTimer = setTimeout(() => {
    searchTimer = null;
    emit('update:search', value);
  }, SEARCH_DEBOUNCE_MS);
};

// Search set from elsewhere (command palette, "clear filters")
watch(
  () => props.search,
  (value) => {
    if (value !== searchInput.value) {
      cancelPendingSearch();
      searchInput.value = value;
    }
  }
);

onUnmounted(cancelPendingSearch);

const handleClearSearch = () => {
  cancelPendingSearch();
  searchInput.value = '';
  emit('update:search', '');
};

const toggleStudyModeLabel = computed(() => (props.isStudyMode ? 'Back to List' : 'Start Study'));
</script>

<template>
  <div
    class="p-3.5 sm:p-4 rounded-2xl bg-white/95 dark:bg-slate-900/90 border border-slate-200/90 dark:border-white/10 shadow-xs flex flex-col gap-3"
  >
    <div class="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-3.5 items-center">
      <!-- Spotlight Search Section with Clear Button -->
      <div class="search-wrapper w-full relative rounded-xl transition-all">
        <div
          class="absolute inset-y-0 left-0 pl-3 flex items-center pointer-events-none text-slate-400"
        >
          <Search class="h-4 w-4" />
        </div>
        <Input
          id="filter-search-input"
          aria-label="Search vocabulary"
          :model-value="searchInput"
          placeholder="Search vocabulary..."
          class="w-full pl-9 pr-16 text-xs sm:text-sm h-9 bg-slate-50/90 dark:bg-black/40 border-slate-200 dark:border-white/10 rounded-xl"
          @update:model-value="(val) => onSearchInput(String(val ?? ''))"
        />
        <div class="absolute inset-y-0 right-0 pr-2.5 flex items-center gap-1">
          <button
            v-if="searchInput"
            type="button"
            aria-label="Clear search input"
            title="Clear search"
            class="flex items-center p-1.5 -m-1 rounded-full text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 cursor-pointer transition-colors"
            @click="handleClearSearch"
          >
            <X class="h-4 w-4" />
          </button>
          <kbd
            v-else
            class="hidden pointer-fine:inline-flex items-center text-[10px] font-mono px-1.5 py-0.5 rounded bg-slate-200/80 dark:bg-white/10 text-slate-500 dark:text-slate-400 border border-slate-300/60 dark:border-white/10"
          >
            {{ shortcutLabel }}
          </kbd>
        </div>
      </div>

      <!-- Level Filter -->
      <div class="w-full relative">
        <select
          aria-label="Filter vocabulary by level"
          :value="level"
          class="w-full text-xs sm:text-sm h-9 px-3 bg-slate-50/90 dark:bg-black/40 border border-slate-200 dark:border-white/10 rounded-xl text-slate-800 dark:text-slate-100 outline-none focus:border-primary cursor-pointer appearance-none"
          @change="emit('update:level', ($event.target as HTMLSelectElement).value)"
        >
          <option
            v-for="opt in levelOptions"
            :key="opt.value"
            :value="opt.value"
            class="bg-white dark:bg-slate-900 text-slate-900 dark:text-white"
          >
            {{ opt.label }}
          </option>
        </select>
        <div
          class="absolute inset-y-0 right-0 pr-3 flex items-center pointer-events-none text-slate-400"
        >
          <ChevronDown class="h-4 w-4" />
        </div>
      </div>

      <!-- Theme Filter -->
      <div class="w-full relative">
        <select
          aria-label="Filter vocabulary by theme"
          :value="thema"
          class="w-full text-xs sm:text-sm h-9 px-3 bg-slate-50/90 dark:bg-black/40 border border-slate-200 dark:border-white/10 rounded-xl text-slate-800 dark:text-slate-100 outline-none focus:border-primary cursor-pointer appearance-none truncate"
          @change="emit('update:thema', ($event.target as HTMLSelectElement).value)"
        >
          <option
            v-for="opt in themeOptions"
            :key="opt.value"
            :value="opt.value"
            class="bg-white dark:bg-slate-900 text-slate-900 dark:text-white"
          >
            {{ opt.label }}
          </option>
        </select>
        <div
          class="absolute inset-y-0 right-0 pr-3 flex items-center pointer-events-none text-slate-400"
        >
          <ChevronDown class="h-4 w-4" />
        </div>
      </div>

      <!-- Mode Toggle Section -->
      <div class="w-full">
        <Button
          variant="default"
          class="w-full rounded-xl shadow-xs font-semibold text-xs sm:text-sm h-9"
          @click="emit('update:isStudyMode', !isStudyMode)"
        >
          <component :is="isStudyMode ? List : GraduationCap" class="h-4 w-4" />
          <span>{{ toggleStudyModeLabel }}</span>
        </Button>
      </div>
    </div>

    <!-- Live Results Counter Badge -->
    <div
      v-if="typeof filteredCount === 'number' && typeof totalCount === 'number'"
      class="flex items-center justify-between text-[11px] text-slate-500 dark:text-slate-400 px-1 pt-1 border-t border-slate-100 dark:border-white/5"
    >
      <div class="flex items-center gap-1.5 font-medium">
        <span class="w-1.5 h-1.5 rounded-full bg-primary-500"></span>
        <span>
          Showing
          <strong class="text-slate-800 dark:text-slate-200">{{ filteredCount }}</strong> of
          {{ totalCount }} words
        </span>
      </div>
      <div
        v-if="search || level !== 'all' || thema !== 'all'"
        class="text-[10px] text-slate-400 font-mono"
      >
        Filtered
      </div>
    </div>
  </div>
</template>
