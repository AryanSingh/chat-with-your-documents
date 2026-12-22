import { expect, test as base, type Page } from '@playwright/test';

/** Every test fails on a script error or a blocked resource, so the CSP is exercised for real. */
export const test = base.extend<{ clean: void }>({
  clean: [
    async ({ page }, use) => {
      const problems: string[] = [];
      page.on('pageerror', (e) => problems.push(e.message));
      page.on('console', (m) => {
        if (/content security policy/i.test(m.text())) problems.push(m.text());
      });
      await use();
      expect(problems).toEqual([]);
    },
    { auto: true },
  ],
});

export { expect };

export const newEmail = (prefix = 'user') => `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 7)}@example.com`;
export const PASSWORD = 'correct horse battery';

export async function signUp(page: Page, email = newEmail()) {
  await page.goto('/signup');
  await page.getByLabel('Email').fill(email);
  await page.getByLabel('Password').fill(PASSWORD);
  await page.getByRole('button', { name: 'Sign up' }).click();
  await expect(page.getByRole('button', { name: 'Sign out' })).toBeVisible();
  return email;
}

export async function upload(page: Page, name: string, content: string | Buffer) {
  await page
    .locator('section[aria-labelledby="documents-title"] input[type=file][multiple]')
    .setInputFiles({ name, mimeType: 'application/octet-stream', buffer: Buffer.from(content) });
}

export const row = (page: Page, name: string) => page.getByRole('listitem', { name, exact: true });

export async function uploadReady(page: Page, name: string, content: string | Buffer) {
  await upload(page, name, content);
  await expect(row(page, name).getByRole('button', { name: 'What’s in this?' })).toBeVisible();
}

export async function ask(page: Page, question: string) {
  await page.getByLabel('Your question').fill(question);
  await page.getByLabel('Your question').press('Enter');
}

export const answers = (page: Page) => page.getByRole('article', { name: 'Answer' });
export const sourcePanel = (page: Page) => page.getByRole('complementary', { name: 'Source' });
