import { expect, test } from '@playwright/test';
import { login } from './helpers';

test('урок и знакомство сохраняют выбранный предмет и используют отдельные слоты', async ({ page }) => {
  await login(page, 'student');
  await page.goto('/teachers');
  await expect(page.locator('a.tc[href$="/english/"] .rt')).toHaveText('5,0');
  await page.locator('a.tc[href$="/english/"]').click();
  const booking = page.locator('.trh-pf-booking');
  const subject = booking.getByLabel('Предмет', { exact: true });
  const second = await subject.locator('option').nth(1).getAttribute('value');
  expect(second).toBeTruthy();
  await expect(subject.getByRole('option', { name: 'Бесплатное знакомство' })).toHaveCount(0);
  await subject.selectOption(second!);
  await expect(booking.getByRole('link', { name: /Бесплатное знакомство/ })).toBeVisible();
  expect(new URL(await booking.getByRole('link', { name: /Бесплатное знакомство/ }).getAttribute('href') ?? '', page.url()).searchParams.get('start')).toBeNull();

  await page.locator('.slot:not([disabled])').first().click();
  await booking.getByRole('link', { name: 'Записаться на урок', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Запись на урок' })).toBeVisible();
  await expect(page.getByLabel('Предмет', { exact: true })).toHaveValue(second!);
  await expect(page.locator('.slot[aria-pressed=true]')).toHaveCount(1);

  await page.getByRole('link', { name: 'К анкете' }).click();
  await expect(subject).toHaveValue(second!);
  await booking.getByRole('link', { name: /Бесплатное знакомство/ }).click();
  await expect(page.getByRole('heading', { name: 'Запись на знакомство' })).toBeVisible();
  await expect(page.getByLabel('Предмет', { exact: true })).toHaveValue(second!);
  await expect(page.locator('.slot:not([disabled])').first()).toBeVisible();
  await expect(page.locator('.slot[aria-pressed=true]')).toHaveCount(0);
  await expect(page.getByText('Способ оплаты', { exact: true })).toHaveCount(0);
});
