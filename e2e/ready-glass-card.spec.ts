import { expect, test } from '@playwright/test';
import { expectNoHorizontalScroll, login, logout } from './helpers';

test('Готовы помочь: фотография, цена и время внутри одной стеклянной карточки', async ({ page }) => {
  await login(page, 'tutor');
  await page.goto('/tutor/lessons');
  await page.getByRole('button', { name: '30 минут', exact: true }).click();
  await expect(page.getByText(/Включено до/)).toBeVisible();
  await logout(page);
  await page.goto('/ready');
  const list = page.getByRole('list', { name: 'Репетиторы онлайн' });
  const entry = list.getByRole('listitem').filter({ hasText: 'Екатерина Морозова' });
  await expect(entry.getByText(/₽/)).toBeVisible();
  await expect(entry.locator('time[datetime]')).toBeVisible();
  const contact = entry.getByRole('link', { name: 'Написать в чат', exact: true });
  await expect(contact).toBeVisible();
  expect((await contact.boundingBox())!.height).toBeGreaterThanOrEqual(44);
  const radius = await entry.evaluate((el) => getComputedStyle(el).getPropertyValue('--r-card').trim());
  expect(Number.parseFloat(radius)).toBeGreaterThanOrEqual(24);
  await expect(entry).toHaveCSS('border-radius', radius);
  await expectNoHorizontalScroll(page);
});
