import { expect, test } from '@playwright/test';
import { login } from './helpers';

test('урок и знакомство сохраняют выбранный предмет и используют отдельные слоты', async ({ page, isMobile }) => {
  await login(page, 'student');
  await page.goto('/teachers');
  await expect(page.locator('a.tc[href$="/english/"] .rt')).toHaveText('5,0');
  await page.locator('a.tc[href$="/english/"]').click();
  if (isMobile) {
    const sheet = page.locator('.trh-pf-sheet');
    const portrait = page.locator('.trh-pf-photo');
    await expect(sheet).toBeVisible();
    await sheet.evaluate((el) => window.scrollBy(0, el.getBoundingClientRect().top + 8));
    await expect.poll(async () => (await sheet.boundingBox())!.y).toBeLessThanOrEqual(0);
    await expect.poll(async () => Math.abs((await portrait.boundingBox())!.y)).toBeLessThanOrEqual(1);
  }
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
  const introHeading = page.getByRole('heading', { name: 'Запись на знакомство' });
  await expect(introHeading).toBeVisible();
  expect(await introHeading.evaluate((el) => parseFloat(getComputedStyle(el).fontSize))).toBeLessThanOrEqual(26);
  await expect(page.getByRole('button', { name: 'Записаться на знакомство', exact: true })).toHaveCSS('min-height', '48px');
  await expect(page.getByLabel('Предмет', { exact: true })).toHaveValue(second!);
  await expect(page.locator('.slot:not([disabled])').first()).toBeVisible();
  await expect(page.locator('.slot[aria-pressed=true]')).toHaveCount(0);
  await expect(page.getByText('Способ оплаты', { exact: true })).toHaveCount(0);
});
