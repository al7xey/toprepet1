import { expect, test } from '@playwright/test';
import { expectProfileScheduleOpen } from './helpers';

if (process.env.E2E_NEW_BROWSER === 'webkit') test.use({ browserName: 'webkit' });

test('TRD-120: итог каталога: число, сортировка и сброс без потери строки поиска', async ({ page }) => {
  await page.goto('/teachers?query=Екатерина&priceMax=1500&sort=price_asc');
  const summary = page.locator('.trh-catalog-summary');
  await expect(summary.locator('output')).toHaveText(/^1\sрепетитор\s+Сначала дешевле$/);
  await summary.getByRole('button', { name: 'Сбросить фильтры' }).click();
  await expect(page.getByRole('searchbox')).toHaveValue('Екатерина');
  await expect(summary.getByRole('button')).toHaveCount(0);
  expect(new URL(page.url()).searchParams.has('priceMax')).toBe(false);
  expect(new URL(page.url()).searchParams.get('sort')).toBe('price_asc');
  await expect(summary.locator('output')).toHaveText(/^1\sрепетитор\s+Сначала дешевле$/);
});

test('без доступа к буферу доступна чистая ссылка на анкету без параметров', async ({ page }) => {
  await page.addInitScript(() => {
    Object.defineProperty(navigator, 'share', { value: undefined });
    Object.defineProperty(navigator, 'clipboard', { value: undefined });
  });
  await page.goto('/teachers/ekaterina-morozova/?subject=Английский+язык');
  await page.getByRole('button', { name: 'Поделиться', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: 'Поделиться анкетой' });
  await expect(dialog.getByLabel('Скопируйте ссылку')).toHaveValue(page.url().split('?')[0]);
  await page.keyboard.press('Escape');
  await expect(dialog).toHaveCount(0);
  await expect(page.getByText('Ссылка скопирована')).toHaveCount(0);
});

test('свободное время: до подтверждения можно снять выбор сменой даты', async ({ page }) => {
  await page.goto('/teachers/ekaterina-morozova/');
  await expectProfileScheduleOpen(page);
  const calendar = page.getByRole('region', { name: 'Расписание занятий' });
  const hour = calendar.locator('.slot').first();
  await hour.click();
  const chosen = page.locator('.trh-pf-chosen');
  await expect(chosen).toContainText(await hour.innerText());
  await expect(chosen).toContainText('МСК');
  await calendar.getByRole('tab').nth(1).click();
  await expect(chosen).toHaveCount(0);
  await expect(calendar.getByRole('button',{pressed:true})).toHaveCount(0);
  const book=page.getByRole('link',{name:'Записаться на урок'});
  await expect(book).toBeVisible();
  expect(new URL((await book.getAttribute('href'))!,page.url()).searchParams.has('start')).toBe(false);
});

test('TRD-147: сломанный портрет сохраняет размер и положение соседней карточки', async ({ page }) => {
  await page.goto('/teachers/');
  const portrait = page.locator('.tutor-card-photo').first();
  const next = page.locator('.tutor-card').nth(1);
  await expect.poll(() => portrait.locator('img').evaluate((image: HTMLImageElement) => image.naturalWidth)).toBeGreaterThan(0);
  const photoUrl = await portrait.locator('img').evaluate((image: HTMLImageElement) => image.currentSrc);
  const box = await portrait.boundingBox();
  const neighbour = await next.boundingBox();
  expect(box).not.toBeNull();
  expect(neighbour).not.toBeNull();

  await page.route(photoUrl, (route) => route.abort());
  await page.reload();
  await expect(portrait.locator('img')).toHaveCount(0);
  await expect(portrait.locator('svg')).toBeVisible();
  expect(await portrait.boundingBox()).toEqual(box);
  expect(await next.boundingBox()).toEqual(neighbour);
});
