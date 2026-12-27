import {expect, test} from '@playwright/test';
import {expectNoHorizontalScroll} from './helpers';

test('Главная: компактный заголовок и прежняя палитра, поиск и прозрачные карточки', async ({page})=>{
  await page.goto('/');
  const heading=page.getByRole('heading',{name:'Найдите своего репетитора'});
  await expect(heading).toBeVisible();
  const width=page.viewportSize()!.width;
  const size=await heading.evaluate(el=>parseFloat(getComputedStyle(el).fontSize));
  expect(size).toBeGreaterThanOrEqual(width<=760?27:38);
  expect(size).toBeLessThanOrEqual(width<=760?32:48);
  const canvas=await page.locator('.wash.trh-page').evaluate(el=>[getComputedStyle(el.closest('.tr')!).backgroundImage,getComputedStyle(el).backgroundImage]);
  expect(canvas.join(' ')).toContain('gradient');
  const search=page.locator('.sky-search');
  await expect(search).toHaveCSS('background-image',/linear-gradient.*rgba/);
  const tutor=page.locator('.tutor-card').first();
  await expect(tutor).toBeVisible();
  await expect(tutor).toHaveCSS('background-image',/linear-gradient.*rgba/);
  await expectNoHorizontalScroll(page);
  const input=page.getByRole('searchbox');
  const field=await input.count()?input:page.locator('.sky-search input');
  await field.fill('Математика');
  await page.getByRole('button',{name:'Найти репетитора'}).click();
  await expect(page).toHaveURL(/teachers.*query=/);
});
