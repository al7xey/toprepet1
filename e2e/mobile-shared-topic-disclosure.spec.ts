import { test, expect } from '@playwright/test';

test('guest assistant uses the shared topic disclosure and field after direct navigation', async ({page}) => {
  await page.setViewportSize({width:320,height:740});
  await page.goto('/assistant/');
  const panel=page.locator('.p-guest-chat');
  await expect(panel).toBeVisible();
  await expect(panel).toHaveCSS('background-image',/linear-gradient/);
  await expect(panel).toHaveCSS('background-color','rgba(0, 0, 0, 0)');
  const disclosure=page.locator('.as-topics');
  const summary=disclosure.locator('summary');
  await expect(summary).toHaveCSS('list-style-type','none');
  await expect(summary.locator('svg')).toHaveCount(1);
  await summary.click();
  const field=disclosure.getByRole('textbox',{name:'Название темы'});
  await field.fill('Формула Виета');
  await disclosure.getByRole('button',{name:'Сохранить сложную тему'}).click();
  await expect(disclosure.getByRole('button',{name:'Формула Виета',exact:true})).toBeVisible();
  await disclosure.getByRole('button',{name:'Формула Виета',exact:true}).click();
  await expect(page.getByRole('textbox',{name:'Сообщение помощнику'})).toHaveValue('Формула Виета');
  await disclosure.getByRole('button',{name:'Удалить тему: Формула Виета'}).click();
  await expect(disclosure.getByRole('button',{name:'Формула Виета',exact:true})).toHaveCount(0);
  expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBeLessThanOrEqual(320);
});
