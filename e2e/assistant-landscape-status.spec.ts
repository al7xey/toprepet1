import {expect,test} from '@playwright/test';
import {login} from './helpers';
test('short landscape uses the assistant header for available actions only',async({page})=>{
  test.skip(Boolean(process.env.E2E_API_URL),'Isolated demo only.');
  test.setTimeout(180000); await page.setViewportSize({width:768,height:360}); await login(page,'student','demo',60000);
  await page.goto('/me/chats/assistant'); await expect(page.locator('.as-thread .tg-text')).toHaveCount(1,{timeout:45000});
  await expect(page.getByText('Фото недоступны.',{exact:true})).toHaveCount(0);
  await expect(page.getByRole('button',{name:'История разговоров с ИИ-помощником'})).toBeVisible();
  if(process.env.UX_EVIDENCE) await page.screenshot({path:process.env.UX_EVIDENCE+'/assistant-empty-after-landscape-768.png'});
});
