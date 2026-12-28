import { expect, test } from '@playwright/test';
import { ACCOUNTS } from './helpers';

for (const [role, destination] of [
  ['student', /^\/me\/account\/?$/],
  ['tutor', /^\/tutor\/account\/?$/],
  ['admin', /^\/admin\/disputes\/?$/],
] as const) {
  test(`Локальная учётная запись ${role} доступна через обычный вход без подсказки с реквизитами`, async ({ page, baseURL }) => {
    const local = /^http:\/\/127\.0\.0\.1:\d+$/;
    test.skip(!local.test(baseURL ?? '') || (!!process.env.E2E_API_URL && !local.test(process.env.E2E_API_URL)), 'Только изолированный стенд');
    await page.goto('/');
    await page.locator('header a[href="/login"]:visible').first().click();
    const card = page.locator('main .trk-auth-card');
    const email = card.getByLabel('Почта', { exact: true });
    const password = card.getByLabel('Пароль', { exact: true });
    await expect(email).toHaveValue('');
    await expect(password).toHaveValue('');
    await expect(card).not.toContainText(/@toprepet\.ru|olga@mail\.ru/i);
    const shortcuts = card.getByRole('group', { name: 'Быстрый демо-вход' });
    if (process.env.E2E_API_URL) {
      await expect(shortcuts).toHaveCount(0);
    } else {
      await expect(shortcuts.getByRole('button')).toHaveCount(3);
    }
    await email.fill(ACCOUNTS[role]);
    await password.fill('demo');
    await password.press('Enter');
    await expect(page).toHaveURL(url => destination.test(url.pathname));
  });
}
