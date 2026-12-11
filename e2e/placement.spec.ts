import { expect, test } from '@playwright/test';
import { expectNoHorizontalScroll, login } from './helpers';

test('бесплатное размещение: из анкеты и по прямой ссылке, без таймера и оплаты', async ({ page }) => {
  await login(page, 'tutor');
  await page.goto('/tutor/profile');
  await page.locator('main').getByRole('link', { name: 'Размещение', exact: true }).click();
  await expect(page).toHaveURL(/\/tutor\/finance\/?$/);
  for (const direct of [false, true]) {
    if (direct) await page.goto('/tutor/finance');
    await expect(page.getByRole('heading', { name: 'Размещение', exact: true })).toBeVisible();
    await expect(page.getByText('Видна ученикам', { exact: true })).toBeVisible();
    await expect(page.getByText('Сейчас размещение бесплатно для всех.', { exact: false })).toBeVisible();
    await expect(page.getByText('Ученик платит вам напрямую.', { exact: false })).toBeVisible();
    await expect(page.getByRole('button', { name: /продлить|оплатить|платёж/i })).toHaveCount(0);
    await expect(page.getByText(/бесплатно до|срок размещения|подписка/i)).toHaveCount(0);
    await expectNoHorizontalScroll(page);
  }
});
