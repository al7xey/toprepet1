import { test, expect } from '@playwright/test';
import { expectNoHorizontalScroll } from './helpers';

test('Каталог: быстрый переход к поиску остаётся только в прежней компоновке', async ({ page }) => {
  await page.goto('/teachers/');
  const search = page.locator('main .trh-catalog-search input');
  const header = page.locator('.trh-public-nav > header');
  const jump = header.locator('.trh-catalog-jump');
  await expect(search).toBeEnabled();
  await expect(search).toBeInViewport({ ratio: 1 });
  const initial = await header.boundingBox();
  await expect(jump).toBeHidden();
  if ((page.viewportSize()?.width ?? 0) >= 961) {
    await expect(header.getByRole('navigation', { name: 'Разделы сайта' })).toBeVisible();
    await expect(search).toBeVisible();
    await expectNoHorizontalScroll(page);
    return;
  }
  await page.evaluate(() => window.scrollTo({ top: 550, behavior: 'instant' }));
  if ((page.viewportSize()?.width ?? 0) <= 760) {
    await page.getByRole('button', { name: 'Открыть меню' }).press('Enter');
    await page.getByRole('button', { name: 'К поиску' }).press('Enter');
  } else {
    await expect(jump).toBeVisible();
    expect(await header.boundingBox()).toEqual(initial);
    await jump.press('Enter');
  }
  await expect(search).toBeFocused();
  await expect(jump).toBeHidden();
  await expect(search).toBeInViewport({ ratio: 1 });
  await expectNoHorizontalScroll(page);
});
