import { expect, test } from '@playwright/test';
import { login } from './helpers';

for (const status of ['expired', 'paused'] as const) {
  test(`received offer remains actionable when request is ${status}`, async ({ page }) => {
    await login(page, 'student');
    await page.evaluate(status => {
      const key = 'toprepet-mock-v5';
      const data = JSON.parse(localStorage.getItem(key)!);
      const request = data.requests.find((row: {id: string}) => row.id === 'r-1');
      if (status === 'expired') request.expiresAt = '2020-01-01T00:00:00Z';
      else request.status = status;
      localStorage.setItem(key, JSON.stringify(data));
    }, status);
    await page.goto('/me/requests/r-1');
    const offer = page.locator('.p-response-card').first();
    await expect(offer.getByRole('link', { name: 'Выбрать время' })).toHaveCount(0);
    await offer.getByRole('button', { name: 'Принять и написать' }).click();
    await expect(page).toHaveURL(/\/me\/chats\/[^/]+/);
  });
}
