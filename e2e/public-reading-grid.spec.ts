import { expect, test } from '@playwright/test';

test('Ось библиотеки, помощь и документы остаются читаемыми и управляемыми', async ({ page }) => {
  await page.goto('/help');
  const help = page.getByRole('main');
  const h1 = help.getByRole('heading', { level: 1 });
  const origin = (await h1.boundingBox())!.x;
  const question = help.locator('summary').first();
  await question.focus();
  await question.press('Enter');
  await expect(help.locator('details[open]')).toHaveCount(1);
  await page.goto('/learn');
  const libraryTitle = page.getByRole('heading', { name: 'Разобраться с заданием' });
  await expect(libraryTitle).toBeVisible();
  expect(Math.abs((await libraryTitle.boundingBox())!.x - origin)).toBeLessThan(2);
  await expect(page.getByRole('heading', { name: 'Математика', level: 3 })).toBeVisible();
  for (const art of await page.locator('.p-study-overview img').all()) {
    await art.scrollIntoViewIfNeeded();
    await expect.poll(() => art.evaluate((e: HTMLImageElement) => e.naturalWidth)).toBeGreaterThan(0);
  }
  await page.goto('/legal/terms/');
  const toc = page.getByRole('navigation', { name: 'Содержание документа' });
  const first = toc.getByRole('link').first();
  await expect(first).toBeVisible();
  expect((await first.boundingBox())!.height).toBeGreaterThanOrEqual(44);
  await first.press('Enter');
  await expect(page.locator('.trk-legal section:target')).toHaveCount(1);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual((await page.viewportSize())!.width + 1);
});

test('Юридическое меню остаётся непрозрачным при системном высоком контрасте', async ({ page }) => {
  await page.emulateMedia({ forcedColors: 'active' });
  await page.goto('/legal/terms/');
  const toc = page.getByRole('navigation', { name: 'Содержание документа' });
  await expect(toc).toHaveCSS('backdrop-filter', 'none');
  await toc.getByRole('link').first().focus();
  await expect(toc.getByRole('link').first()).toBeFocused();
});

test('Действия каталога и анкеты используют кнопки и сохраняют назначение', async ({ page }) => {
  await page.goto('/teachers/?subject=' + encodeURIComponent('Математика'));
  const reset = page.getByRole('button', { name: 'Сбросить фильтры' });
  await expect(reset).toBeVisible();
  expect(await reset.evaluate(el => parseFloat(getComputedStyle(el).borderTopLeftRadius))).toBeGreaterThanOrEqual(20);
  await reset.click();
  await expect(reset).toHaveCount(0);
  await page.goto('/teachers/anna-sokolova/');
  const schedule = page.getByRole('button', { name: 'Расписание', exact: true });
  if ((await page.viewportSize())!.width < 1081) {
    await expect(schedule).toBeVisible();
    await expect(schedule).toHaveAttribute('aria-controls', 'schedule');
    await schedule.click();
    await expect(page.locator('#schedule')).toBeInViewport();
  } else {
    await expect(schedule).toBeHidden();
  }
});
