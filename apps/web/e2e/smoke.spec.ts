// Safe to run against the real stack: only behaviour any correct API must show.
import { answers, ask, expect, signUp, sourcePanel, test, uploadReady } from './helpers';

test('sign up, upload, ask, open the source, sign out', async ({ page }) => {
  await signUp(page);
  await expect(page.getByRole('heading', { name: 'Start with a document' })).toBeVisible();
  await uploadReady(
    page,
    'lease.txt',
    'The monthly rent is 1,200 EUR, payable on the first day of each month.\nEither party may end this lease with 60 days written notice.\n',
  );
  await ask(page, 'What is the monthly rent?');
  await answers(page).getByRole('button', { name: /^Source 1: lease\.txt/ }).first().click();
  await expect(sourcePanel(page).locator('blockquote')).toContainText('rent');
  await sourcePanel(page).getByRole('button', { name: 'Close' }).click();
  await page.getByRole('button', { name: 'Sign out' }).click();
  await expect(page.getByRole('heading', { name: 'Log in' })).toBeVisible();
});
