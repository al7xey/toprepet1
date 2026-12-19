import { expect, test } from '@playwright/test';

test('Мобильный поиск на главной: поле доступно по всей высоте строки', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/');
  const input = page.locator('.sky-search input');
  await expect(input).toBeVisible();
  const bounds = (await input.boundingBox())!;
  expect(bounds.height).toBeGreaterThanOrEqual(44);
  await input.click({ position: { x: 8, y: 4 } });
  await expect(input).toBeFocused();
  await input.fill('Математика');
  await input.press('Enter');
  await expect(page).toHaveURL(/\/teachers.*query=/);
});
