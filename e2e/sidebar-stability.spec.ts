import { test, expect } from '@playwright/test';
import { login } from './helpers';

test('Кабинет сохраняет положение меню и ширину при открытии чата', async ({page}) => {
  await page.setViewportSize({width:1440,height:900});
  await login(page,'student');
  const menu = page.locator('.trk-sidebar');
  const sizes: number[][] = [];
  for (const [name, path] of [['Занятия', '/me/lessons'], ['Поиск', '/teachers'], ['ИИ-помощник', '/me/assistant'], ['Заявки', '/me/requests'], ['Сообщения', '/me/chats'], ['Профиль', '/me/account']]) {
    await menu.locator(`a[href="${path}"]`).click();
    await expect(menu.locator('[aria-current=page]')).toHaveAttribute('href', path);
    await page.evaluate(() => document.fonts.ready);
    if (name === 'ИИ-помощник') {
      await expect(page.getByRole('link', {name:'Развернуть чат',exact:true})).toBeVisible();
      const overviewBox = await menu.boundingBox();
      sizes.push([overviewBox!.x,overviewBox!.y,overviewBox!.width,overviewBox!.height,(await page.locator('.trk-app-content').boundingBox())!.width]);
      await page.getByRole('link',{name:'Развернуть чат',exact:true}).click();
      await expect(page).toHaveURL('/me/chats/assistant');
      await expect(page.locator('.as-thread')).toBeVisible();
      await expect(menu.locator('[aria-current=page]')).toHaveAttribute('href',path);
    }
    const box = await menu.boundingBox();
    sizes.push([box!.x,box!.y,box!.width,box!.height,(await page.locator('.trk-app-content').boundingBox())!.width]);
    if (process.env.AUDIT_STAGE) await page.screenshot({path:'work/audit/'+process.env.AUDIT_STAGE+'-'+name+'.png'});
  }
  expect(sizes).toEqual(sizes.map(()=>sizes[0]));
});
