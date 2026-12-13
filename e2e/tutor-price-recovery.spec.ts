import { expect, test } from '@playwright/test';
import { expectNoHorizontalScroll, login } from './helpers';

test('анкета: после исправления цены и знакомства подсказки соответствуют сохранённым данным', async ({ page }) => {
  await login(page, 'tutor');
  await page.goto('/tutor/profile/edit?step=3');
  const next = page.getByRole('button', { name: 'Дальше', exact: true });
  const price = page.getByLabel('Цена за урок, ₽');
  const minutes = page.getByLabel('Длительность знакомства, минут');
  const toggle = page.getByRole('switch', { name: /Бесплатное знакомство/ });
  if (!(await toggle.isChecked())) await page.getByText('Бесплатное знакомство', { exact: true }).click();
  await price.fill('15001');
  await minutes.fill('61');
  await expect(page.getByText('Цена от 300 до 15 000 ₽ за урок')).toBeVisible();
  await expect(page.getByText(/Ученики увидят/)).toHaveCount(0);
  await next.click();
  await expect(price).toBeFocused();
  await price.fill('1725');
  await minutes.fill('17');
  await expect(page.getByText(/Ученики увидят 1\s?725\s₽\. Оплата напрямую вам/)).toBeVisible();
  await expect(price).toHaveJSProperty('validationMessage', '');
  await expect(minutes).toHaveJSProperty('validationMessage', '');
  await expectNoHorizontalScroll(page);
  await next.click();
  await expect(page).toHaveURL(/step=4/);
  await page.goto('/tutor/profile/edit?step=3');
  await expect(price).toHaveValue('1725');
  await expect(minutes).toHaveValue('17');
});
