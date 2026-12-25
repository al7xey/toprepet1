import { test, expect } from '@playwright/test';
import { expectNoHorizontalScroll } from './helpers';

test('Каталог: переход к поиску нужен только после прокрутки', async ({ page }) => {
  await page.goto('/teachers/');
  const search = page.locator('main .trh-catalog-search input');
  const header = page.locator('.trh-public-nav > header');
  const jump = header.locator('.trh-catalog-jump');
  await expect(search).toBeEnabled();
  await expect(search).toBeInViewport({ ratio: 1 });
  const initial = await header.boundingBox();
  await expect(jump).toBeHidden();
  await page.evaluate(() => window.scrollTo({ top: 550, behavior: 'instant' }));
  if ((page.viewportSize()?.width ?? 0) <= 960) {
    await page.getByRole('button', { name: 'Открыть меню' }).press('Enter');
    const menu=page.getByRole('dialog',{name:'Меню сайта'});
    await expect(menu.getByRole('button',{name:'К поиску'})).toHaveCount(0);
    await menu.getByRole('link',{name:'Репетиторы',exact:true}).press('Enter');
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
