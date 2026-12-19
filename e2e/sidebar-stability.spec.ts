import { test, expect } from '@playwright/test';
import { login } from './helpers';

test('Кабинет сохраняет положение меню и ширину при открытии чата', async ({page}) => {
  await page.setViewportSize({width:1440,height:900});
  await login(page,'student');
  const menu = page.locator('.trk-sidebar');
  const sizes: number[][] = [];
  for (const name of ['Мои уроки','Найти репетитора','ИИ-помощник','История обучения','Сообщения','Профиль']) {
    await menu.getByText(name,{exact:true}).click();
    await expect(menu.locator('[aria-current=page]')).toHaveText(name);
    await page.evaluate(() => document.fonts.ready);
    if (name === 'ИИ-помощник') await expect(page.locator('.as-thread')).toBeVisible();
    const box = await menu.boundingBox();
    sizes.push([box!.x,box!.y,box!.width,box!.height,(await page.locator('.trk-app-content').boundingBox())!.width]);
    if (process.env.AUDIT_STAGE) await page.screenshot({path:'work/audit/'+process.env.AUDIT_STAGE+'-'+name+'.png'});
  }
  expect(sizes).toEqual(sizes.map(()=>sizes[0]));
});
