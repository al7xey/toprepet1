import { expect, test } from '@playwright/test';
import { login } from './helpers';

test('Скрытую анкету можно восстановить с учётом причины, но нельзя повторно скрыть', async ({ page }) => {
  test.skip(!!process.env.E2E_API_URL, 'Только синтетические данные демо');
  await login(page, 'admin');
  await page.addInitScript(() => {
    const key = 'toprepet-mock-v5';
    const state = JSON.parse(localStorage.getItem(key)!);
    const id = Object.keys(state.profiles)[0];
    state.tutors.find((t: { id: string }) => t.id === id).status = 'hidden';
    Object.assign(state.profiles[id], { status: 'hidden', moderationNote: 'Добавьте сведения об образовании.' });
    localStorage.setItem(key, JSON.stringify(state));
  });
  await page.goto('/admin/profiles?status=hidden');
  await page.locator('.trk-admin-row').first().click();
  const dialog = page.getByRole('dialog');
  await expect(dialog.getByText('Причина скрытия:', { exact: true })).toBeVisible();
  await expect(dialog.getByText('Добавьте сведения об образовании.', { exact: false })).toBeVisible();
  await expect(dialog.getByRole('button', { name: 'Скрыть', exact: true })).toHaveCount(0);
  await dialog.getByRole('button', { name: 'Восстановить' }).click();
  await expect(dialog).toHaveCount(0);
  await expect(page.locator('.trk-admin-row')).toHaveCount(0);
  await page.getByRole('button', { name: 'Показать все анкеты' }).click();
  await page.locator('.trk-admin-row').first().click();
  await expect(page.getByRole('dialog').getByRole('button', { name: 'Скрыть', exact: true })).toBeVisible();
});
