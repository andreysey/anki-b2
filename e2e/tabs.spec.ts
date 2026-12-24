import { test, expect, type Page } from '@playwright/test';
import { readSrs } from './helpers';

const openStudy = async (page: Page) => {
  await page.goto('./#study');
  await expect(page.locator('[aria-roledescription="flashcard"]').first()).toBeVisible();
};

const gradeGood = async (page: Page, times: number) => {
  for (let i = 0; i < times; i++) {
    await page.locator('[aria-roledescription="flashcard"]').first().focus();
    await page.keyboard.press('Space');
    await page.getByRole('button', { name: /GOOD/ }).click();
  }
};

test('an old tab does not overwrite progress made in a newer one', async ({ context }) => {
  const oldTab = await context.newPage();
  await openStudy(oldTab);
  const newTab = await context.newPage();
  await openStudy(newTab);
  await expect(oldTab.getByText('1 of 10')).toBeVisible();

  await gradeGood(newTab, 4);
  await expect.poll(async () => Object.keys(await readSrs(newTab)).length).toBe(4);
  // The old tab drops the four cards already studied and doesn't offer four extra new ones
  await expect(oldTab.getByText('1 of 6')).toBeVisible();

  await newTab.close();
  await gradeGood(oldTab, 1);
  await oldTab.reload(); // used to save the old tab's copy over everything
  expect(Object.keys(await readSrs(oldTab))).toHaveLength(5);
  await expect(oldTab.getByText('1 of 5')).toBeVisible();
});
