import {expect, test} from '@playwright/test';
import {login} from './helpers';

test('chat list search describes the indexed preview and distinguishes it from earlier messages',async({page},info)=>{
  test.setTimeout(180000); await login(page,'student','demo',60000);await page.goto('/me/chats');
  const field=page.getByRole('searchbox').or(page.getByRole('textbox',{name:'Поиск диалогов по имени или последнему сообщению'})).first();
  await field.waitFor();await expect(field).toHaveAttribute('placeholder','Поиск диалогов'); await expect(field).toHaveAccessibleName('Поиск диалогов по имени или последнему сообщению');
  if(process.env.UX_EVIDENCE) await page.screenshot({path:process.env.UX_EVIDENCE+'/chat-preview-after-'+info.project.name+'.png'});
  await field.fill('до четверга'); await expect(page.locator('.tg-rows .tg-row')).toHaveCount(1); await expect(page.locator('.tg-rows .tg-row')).toContainText('Екатерина');
  await field.fill('повторения времён'); await expect(page.getByText('Ищем по имени собеседника и последнему сообщению.')).toBeVisible();
  await page.getByRole('button',{name:'Показать все диалоги'}).click();await expect(field).toHaveValue('');
});
