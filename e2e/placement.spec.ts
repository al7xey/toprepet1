import { expect, test } from '@playwright/test';
import { expectNoHorizontalScroll, login } from './helpers';

test('репетитор видит статус и отдельно условия оплаты уроков', async ({ page }) => {
  await login(page, 'tutor');
  await page.goto('/tutor/profile');
  await page.getByRole('link', { name: 'Срок размещения' }).click();
  await expect(page.getByText('Видна ученикам', { exact: true })).toBeVisible();
  await expect(page.getByText('Ученик платит вам напрямую.', { exact: false })).toBeVisible();
  await expectNoHorizontalScroll(page);

  if (process.env.E2E_PLACEMENT_MOCK !== '1') return;
  await page.getByRole('button', { name: 'Продлить на месяц' }).click();
  await page.getByRole('button', { name: 'Отменить' }).click();
  await expect(page.getByText('Тестовый платёж отменён.')).toBeVisible();
  await page.getByRole('button', { name: 'Продлить на месяц' }).click();
  await page.getByRole('button', { name: 'Подтвердить тестовый платёж' }).click();
  await expect(page.getByText('Тестовый платёж подтверждён.')).toBeVisible();
  await page.reload();
  await expect(page.getByText('Размещение продлено до', { exact: false })).toBeVisible();
  await expectNoHorizontalScroll(page);
});
