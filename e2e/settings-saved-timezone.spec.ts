import {expect, test} from '@playwright/test';
import {login} from './helpers';

test('В настройках выбран реально сохранённый пояс, в том числе вне короткого списка', async ({page})=>{
  test.skip(Boolean(process.env.E2E_API_URL), 'Синтетическое локальное демо');
  await login(page,'student');
  for(const zone of ['Asia/Kamchatka','Europe/Paris']){
    await page.evaluate(zone=>{
      const key='toprepet-mock-v5';
      const state=JSON.parse(localStorage.getItem(key)!);
      state.users.find((u:{id:string})=>u.id===state.sessionUserId).timezone=zone;
      localStorage.setItem(key,JSON.stringify(state));
    },zone);
    await page.goto('/me/account/settings?section=data');
    const field=page.getByLabel('Часовой пояс',{exact:true});
    await expect(field).toHaveValue(zone);
    await expect(field.locator('option:checked')).toContainText(zone==='Asia/Kamchatka'?'Камчатка (МСК+9)':'Europe/Paris');
    await field.selectOption('Europe/Moscow'); await field.selectOption(zone);
    await expect(field).toHaveValue(zone);
  }
});
