import { test, expect, type Page } from '@playwright/test';

const flashcard = (page: Page) => page.locator('[aria-roledescription="flashcard"]').first();
const gradeButtons = (page: Page) => page.getByRole('button', { name: /EASY/ });

/** Presses Space and expects the card to show its back (grade buttons), then flips it back. */
async function expectSpaceFlips(page: Page, focusCard: boolean) {
  if (focusCard) await flashcard(page).focus();
  else await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
  await page.keyboard.press('Space');
  await expect(gradeButtons(page)).toBeVisible();
  await page.keyboard.press('Space');
  await expect(gradeButtons(page)).toBeHidden();
}

test('Space flips the card when the app opens directly on Study', async ({ page }) => {
  await page.goto('./#study');
  await expect(flashcard(page)).toBeVisible();
  await expectSpaceFlips(page, false);
  await expectSpaceFlips(page, true);
});

test('Space flips the card after switching tabs', async ({ page }) => {
  await page.goto('./#study');
  await expect(flashcard(page)).toBeVisible();
  await page.getByRole('tab', { name: /Dashboard/ }).click();
  await expect(page.getByText('Activity & Analytics')).toBeVisible();
  await page.getByRole('tab', { name: /Study/ }).click();
  await expect(flashcard(page)).toBeVisible();
  await expectSpaceFlips(page, true);
  await expectSpaceFlips(page, false);
});

test('Space presses a button reached with the keyboard instead of flipping the card', async ({
  page
}) => {
  await page.goto('./#study');
  await expect(flashcard(page)).toBeVisible();
  const studyAll = page.getByRole('button', { name: 'Study all' });
  await flashcard(page).focus();
  for (let i = 0; i < 10; i++) {
    if (await studyAll.evaluate((el) => el === document.activeElement)) break;
    await page.keyboard.press('Shift+Tab');
  }
  await expect(studyAll).toBeFocused();
  await page.keyboard.press('Space');
  await expect(page.getByText('All cards')).toBeVisible();
  await expect(gradeButtons(page)).toBeHidden();
});

test('Space still flips the card after clicking a button with the mouse', async ({ page }) => {
  await page.goto('./#study');
  await expect(flashcard(page)).toBeVisible();
  await page.getByRole('button', { name: /Shuffle/ }).click();
  await page.keyboard.press('Space');
  await expect(gradeButtons(page)).toBeVisible();
});

test('number keys do not grade the card behind the AI settings', async ({ page }) => {
  await page.goto('./#study');
  await flashcard(page).focus();
  await page.keyboard.press('Space');
  await page.locator('.card-face-back').getByTitle('AI Settings').click();
  const dialog = page.getByRole('dialog');
  await dialog.getByRole('button', { name: 'Save' }).focus();
  await page.keyboard.press('3');
  await page.keyboard.press('Escape');
  await expect(dialog).toBeHidden();
  await expect(page.getByText('1 of 10')).toBeVisible();
  await expect(gradeButtons(page)).toBeVisible();
});
