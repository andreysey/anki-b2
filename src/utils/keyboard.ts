// Did the user move the focus with Tab or with the mouse? `:focus-visible` can't tell: after a
// click, the next key press turns it on too.
let movedWithTab = false;
if (typeof window !== 'undefined') {
  window.addEventListener('keydown', (e) => e.key === 'Tab' && (movedWithTab = true), true);
  window.addEventListener('pointerdown', () => (movedWithTab = false), true);
}

/**
 * True when the user went to a button or link with Tab and now presses a key on it: then Space
 * and Enter belong to that control. A button clicked with the mouse keeps the focus as well, but
 * Space should still flip the card.
 */
export const isKeyboardFocusedControl = (target: EventTarget | null): boolean =>
  movedWithTab &&
  target instanceof Element &&
  target.matches('button, a[href], summary, [role="button"]');

/** True while typing or clicking in a dialog, or while a modal one covers the page. */
export const isInDialog = (target: EventTarget | null): boolean =>
  (target instanceof Element && !!target.closest('[role="dialog"]')) ||
  !!document.querySelector('[role="dialog"][aria-modal="true"]');
