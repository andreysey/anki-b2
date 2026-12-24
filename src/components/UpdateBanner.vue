<script setup lang="ts">
// Not a toast: this message must not depend on a lazily loaded chunk that may be gone from the
// server after a release.
import { RefreshCw, X } from '@lucide/vue';
import { useAppUpdate } from '../composables/useAppUpdate';

const { isUpdateReady, reload, dismiss } = useAppUpdate();
</script>

<template>
  <div role="status">
    <div
      v-if="isUpdateReady"
      id="update-banner"
      class="fixed top-3 inset-x-3 mx-auto w-fit max-w-[calc(100%-1.5rem)] z-50 flex items-center gap-2 pl-4 pr-2 py-2 rounded-xl bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 border border-slate-200 dark:border-slate-700 shadow-xl text-xs font-semibold"
      data-testid="update-banner"
    >
      <span>New version available</span>
      <button
        type="button"
        class="flex items-center gap-1.5 px-3 py-1.5 pointer-coarse:py-2.5 rounded-lg bg-slate-900 text-white dark:bg-white dark:text-slate-900 cursor-pointer"
        @click="reload"
      >
        <RefreshCw class="h-3.5 w-3.5" />
        Reload
      </button>
      <button
        type="button"
        aria-label="Dismiss update message"
        class="flex items-center justify-center h-7 w-7 pointer-coarse:h-9 pointer-coarse:w-9 rounded-lg text-slate-500 dark:text-slate-400 cursor-pointer"
        @click="dismiss"
      >
        <X class="h-4 w-4" />
      </button>
    </div>
  </div>
</template>

<style>
/* Toasts also appear at the top: move them below this message instead of covering it */
:root:has(#update-banner) [data-sonner-toaster][data-y-position='top'] {
  top: 5rem !important;
}
</style>
