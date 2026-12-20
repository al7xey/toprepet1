import { expect, test } from '@playwright/test';
import { desktopScale } from './helpers';

test('общие поля, поиск и фильтры сохраняют геометрию темы', async ({ page, isMobile }) => {
  test.skip(isMobile, 'Десктопные размеры контролов');
  await page.goto('/login');
  const fields = page.locator('.trk-input-box');
  await expect(fields).toHaveCount(2);
  for (const field of await fields.all()) {
    expect(Math.abs((await field.boundingBox())!.height - 56 * await desktopScale(page))).toBeLessThan(0.1);
    await expect(field).toHaveCSS('border-radius', '999px');
  }
  await page.goto('/teachers');
  const search = page.locator('.catalog-search-main');
  await search.locator('input').fill('Математика');
  await search.getByRole('button', { name: 'Найти', exact: true }).click();
  await expect(page).toHaveURL(/query=/);
  await page.getByRole('button', { name: 'Цена', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: 'Цена', exact: true });
  await expect(dialog).toBeVisible();
  expect(await dialog.evaluate(e => {
    const rect = e.getBoundingClientRect();
    return Math.abs(rect.x + rect.width / 2 - innerWidth / 2);
  })).toBeLessThan(10);
  await expect(dialog).toHaveCSS('border-radius', '32px');
  await page.keyboard.press('Escape');
  await expect(dialog).not.toBeVisible();
  await page.goto('/for-repetitor');
  await expect(page.locator('.trk-calc-wrap')).toHaveCount(0);
  await page.goto('/learn');
  await expect(page.locator('.trk-pagehead .trk-back')).toHaveCount(0);
});

test('переключатель прозрачен и не меняет выбор при наведении', async ({ page }) => {
  await page.goto('/signup');
  const tabs = page.locator('.p-auth-role-switch');
  const student = tabs.getByRole('tab', { name: 'Хочу учиться' });
  const tutor = tabs.getByRole('tab', { name: 'Хочу преподавать' });
  await expect(student).toHaveAttribute('aria-selected', 'true');
  await tutor.hover();
  await expect(student).toHaveAttribute('aria-selected', 'true');
  await expect(tutor).toHaveCSS('background-color', 'rgba(0, 0, 0, 0)');
  await tutor.click();
  await page.mouse.move(0, 0);
  await expect(tutor).toHaveAttribute('aria-selected', 'true');
  await expect(tutor).toHaveCSS('font-weight', '710');
  await expect(tabs.locator('.trk-seg-pill')).toHaveCSS('background-color', 'rgba(0, 0, 0, 0)');
});
