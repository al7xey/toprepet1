import { test, expect } from '@playwright/test';
import { login } from './helpers';

test('У владельца только доступное вложение показано как ожидающее проверки', async ({ page }) => {
  test.skip(Boolean(process.env.E2E_API_URL), 'Только синтетические данные демо');
  await login(page, 'tutor');
  await page.addInitScript(() => {
    const key = 'toprepet-mock-v5';
    const state = JSON.parse(localStorage.getItem(key)!);
    const tutorId = state.users.find((u: { id: string }) => u.id === state.sessionUserId).tutorId;
    state.documents[tutorId] = [
      { id: 'without', title: 'Нет вложения', revision: 1, status: 'checking' },
      { id: 'with', title: 'Есть вложение', revision: 1, status: 'checking', downloadUrl: '/synthetic/document.pdf' },
    ];
    localStorage.setItem(key, JSON.stringify(state));
  });
  await page.goto('/tutor/documents');
  const missing = page.locator('#replace-without');
  const ready = page.locator('#replace-with');
  await expect(missing.getByText('Файл недоступен', { exact: true })).toBeVisible({ timeout: 30000 });
  await expect(missing.getByRole('link', { name: 'Скачать документ' })).toHaveCount(0);
  await expect(ready.getByText('На проверке', { exact: true })).toBeVisible();
  await expect(ready.getByRole('link', { name: 'Скачать документ' })).toHaveAttribute('href', '/synthetic/document.pdf');
  await page.goto('/tutor/profile');
  const summary = page.locator('.p-owner-doclist li');
  await expect(summary.filter({ hasText: 'Нет вложения' }).getByText('Файл недоступен')).toBeVisible();
  await expect(summary.filter({ hasText: 'Есть вложение' }).getByText('На проверке')).toBeVisible();
});
