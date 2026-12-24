<script setup lang="ts">
import { ref } from 'vue';
import type { Word } from '../types';
import { Button } from './ui/button';
import { Volume2 } from '@lucide/vue';
import { sanitizeHtml } from '../utils/sanitize';
import VocabularyCardHeader from './VocabularyCardHeader.vue';
import AIAssistant from './AIAssistant.vue';

defineProps<{
  word: Word;
  showGerman: boolean;
  showExample?: boolean;
  showAi?: boolean;
  scrollPanelHeight?: string;
}>();

const emit = defineEmits<{
  (e: 'toggle-mastered', word: Word): void;
  (e: 'play-audio', text: string, lang?: string): void;
  (e: 'ai-active', isActive: boolean): void;
}>();

const isAiContentActive = ref(false);

const handleAiActive = (active: boolean) => {
  isAiContentActive.value = active;
  emit('ai-active', active);
};
</script>

<template>
  <div
    class="@container w-full h-full bg-white/95 dark:bg-slate-900/90 border border-slate-200/90 dark:border-white/10 rounded-[26px] overflow-hidden shadow-lg shadow-slate-200/50 dark:shadow-2xl flex flex-col p-4 @xs:p-5 @sm:p-6 transition-all duration-300"
  >
    <!-- Card Header -->
    <VocabularyCardHeader :word="word" @toggle-mastered="emit('toggle-mastered', $event)" />

    <!-- Card Body & Content -->
    <div class="flex-1 flex flex-col justify-center overflow-hidden pt-2">
      <div
        :class="[
          'custom-scrollbar overflow-y-auto px-1 transition-all duration-300',
          isAiContentActive ? 'h-107.5 sm:h-125' : scrollPanelHeight || 'h-62.5 sm:h-70'
        ]"
      >
        <!-- The wide back face puts audio beside the word, so the AI Coach fits without scrolling -->
        <!-- German Primary View -->
        <template v-if="showGerman">
          <div
            class="flex flex-col items-center justify-center gap-4 py-4 @sm:py-6 my-auto"
            :class="showExample && '@2xl:flex-row @2xl:py-3'"
          >
            <h2
              class="text-2xl @xs:text-3xl font-extrabold text-center tracking-tight text-slate-900 dark:text-white leading-snug select-text text-balance"
              v-html="sanitizeHtml(word.german)"
            ></h2>
            <Button
              variant="default"
              size="icon"
              aria-label="Play German pronunciation"
              title="Play pronunciation"
              class="relative z-10 rounded-full w-12 h-12 shadow-md hover:shadow-lg hover:shadow-primary/30 hover:scale-110 active:scale-95 transition-all duration-200 cursor-pointer ring-4 ring-primary/10 hover:ring-primary/25"
              @click.stop="emit('play-audio', word.german_audio || word.german)"
            >
              <Volume2 class="h-5 w-5" />
            </Button>
          </div>
        </template>

        <!-- Translation Primary View (EN with audio first, UA below) -->
        <template v-else>
          <div
            class="flex flex-col items-center justify-center gap-3 py-4 @sm:py-6 my-auto"
            :class="showExample && '@2xl:py-3'"
          >
            <div
              class="flex flex-col items-center gap-2"
              :class="showExample && '@2xl:flex-row @2xl:gap-3'"
            >
              <h2
                class="text-2xl @xs:text-3xl font-extrabold text-center tracking-tight text-slate-900 dark:text-white leading-snug select-text text-balance"
              >
                {{ word.english }}
              </h2>
              <Button
                variant="ghost"
                size="icon-sm"
                aria-label="Play English pronunciation"
                title="Play English pronunciation"
                class="rounded-full w-8 h-8 text-primary hover:text-primary bg-primary/10 hover:bg-primary/20 hover:scale-105 border border-primary/20 active:scale-95 transition-all cursor-pointer"
                @click.stop="emit('play-audio', word.english, 'en-US')"
              >
                <Volume2 class="h-4 w-4" />
              </Button>
            </div>
            <div
              class="text-base @xs:text-lg font-semibold text-slate-600 dark:text-slate-300 tracking-tight text-center select-text text-balance"
            >
              {{ word.ukrainian }}
            </div>
          </div>
        </template>

        <!-- Context Example Sentence -->
        <template v-if="showExample && word.example">
          <div
            class="my-3 p-3 @xs:p-3.5 rounded-2xl bg-slate-50 dark:bg-white/5 border border-slate-200/80 dark:border-white/10 shadow-2xs flex items-center justify-between gap-3"
          >
            <div
              class="text-xs @xs:text-sm italic text-slate-700 dark:text-slate-300 leading-relaxed [&_strong]:text-primary-600 [&_strong]:dark:text-primary-400 [&_strong]:font-bold [&_b]:text-primary-600 [&_b]:dark:text-primary-400 select-text text-pretty"
              v-html="sanitizeHtml(word.example)"
            ></div>
            <Button
              variant="ghost"
              size="icon-sm"
              class="shrink-0 hover:bg-slate-200/60 dark:hover:bg-white/10 text-slate-600 dark:text-slate-300 rounded-full w-8 h-8"
              aria-label="Play example sentence pronunciation"
              title="Play example sentence"
              @click.stop="emit('play-audio', word.example)"
            >
              <Volume2 class="h-3.5 w-3.5" />
            </Button>
          </div>
        </template>

        <!-- AI Assistant -->
        <AIAssistant v-if="showAi" :word="word" @ai-active="handleAiActive" />
      </div>
    </div>
  </div>
</template>
