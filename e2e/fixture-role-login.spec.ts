import { expect, test } from '@playwright/test';
import { ACCOUNTS } from './helpers';

for (const [role, destination] of [
  ['student', /^\/me\/lessons\/?$/],
  ['tutor', /^\/tutor\/lessons\/?$/],
  ['admin', /^\/admin\/disputes\/?$/],
] as const) {
  test(`Локальная учётная запись ${role} доступна через обычный вход без публичной подсказки`, async ({ page, baseURL }) => {
    const local = /^http:\/\/127\.0\.0\.1:\d+$/;
    test.skip(!local.test(baseURL ?? '') || (!!process.env.E2E_API_URL && !local.test(process.env.E2E_API_URL)), 'Только изолированный стенд');
    await page.goto('/');
    await page.locator('header a[href="/login"]:visible').first().click();
    const card = page.locator('main .trk-auth-card');
    const email = card.getByLabel('Почта', { exact: true });
    const password = card.getByLabel('Пароль', { exact: true });
    await expect(email).toHaveValue('');
    await expect(password).toHaveValue('');
    await expect(card).not.toContainText(/demo|демо|@toprepet\.ru|olga@mail\.ru/i);
    await email.fill(ACCOUNTS[role]);
    await password.fill('demo');
    await password.press('Enter');
    await expect(page).toHaveURL(url => destination.test(url.pathname));
  });
}
