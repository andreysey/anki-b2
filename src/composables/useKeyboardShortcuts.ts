import type { Ref } from 'vue';
import { isInDialog, isKeyboardFocusedControl } from '../utils/keyboard';

export interface KeyboardShortcutHandlers {
  isStudyMode: Ref<boolean>;
  isFlipped: Ref<boolean>;
  onFlip: () => void;
  onNext: () => void;
  onPrev: () => void;
  onToggleMastered: () => void;
  onGrade: (rating: 'again' | 'hard' | 'good' | 'easy') => void;
}

export function useKeyboardShortcuts(handlers: KeyboardShortcutHandlers) {
  const handleKeyDown = (e: KeyboardEvent) => {
    if (!handlers.isStudyMode.value) return;
    // Already handled, e.g. by the focused card (Space/Enter flip it): don't flip it back
    if (e.defaultPrevented) return;

    if (
      e.target instanceof HTMLInputElement ||
      e.target instanceof HTMLTextAreaElement ||
      e.target instanceof HTMLSelectElement ||
      (e.target as HTMLElement | null)?.isContentEditable
    ) {
      return;
    }

    // Don't grade or flip the card behind an open dialog
    if (isInDialog(e.target)) return;

    if (e.code === 'Space') {
      if (isKeyboardFocusedControl(e.target)) return; // presses that button
      e.preventDefault();
      handlers.onFlip();
    } else if (e.code === 'ArrowRight') {
      handlers.onNext();
    } else if (e.code === 'ArrowLeft') {
      handlers.onPrev();
    } else if (e.code === 'KeyM') {
      handlers.onToggleMastered();
    } else if (handlers.isFlipped.value) {
      if (e.key === '1') handlers.onGrade('again');
      else if (e.key === '2') handlers.onGrade('hard');
      else if (e.key === '3') handlers.onGrade('good');
      else if (e.key === '4') handlers.onGrade('easy');
    }
  };

  const register = () => {
    if (typeof window !== 'undefined') {
      window.addEventListener('keydown', handleKeyDown);
    }
  };

  const cleanup = () => {
    if (typeof window !== 'undefined') {
      window.removeEventListener('keydown', handleKeyDown);
    }
  };

  return {
    handleKeyDown,
    register,
    cleanup
  };
}
