import {expect,test} from '@playwright/test';
import {login} from './helpers';
test('a chat upload stays private until explicit send, and cannot follow into another chat',async({page},info)=>{
  test.skip(Boolean(process.env.E2E_API_URL),'Isolated demo only.');test.setTimeout(180000);await login(page,'student','demo',60000);
  await page.goto('/me/chats/c-1'); const box=page.getByRole('textbox',{name:'Сообщение',exact:true}); await box.fill('Подпись к фото');
  const data=await page.evaluate(()=>{const c=document.createElement('canvas');c.width=120;c.height=64;const ctx=c.getContext('2d')!;ctx.fillStyle='#bad6ef';ctx.fillRect(0,0,120,64);ctx.fillStyle='#25304a';ctx.fillText('x + 2 = 5',20,35);return c.toDataURL('image/png').split(',')[1]});
  const file={name:'Задача.png',mimeType:'image/png',buffer:Buffer.from(data,'base64')}; const input=page.locator('input[type=file]'); const preview=page.getByRole('img',{name:'Фото перед отправкой'}); const chat=page.getByRole('log'); const sent=chat.getByText('Подпись к фото',{exact:true});
  await input.setInputFiles(file);
  if(process.env.UX_PHASE==='before') { await expect(sent).toHaveCount(1,{timeout:45000}); } else {
    await expect(preview).toBeVisible(); await expect(sent).toHaveCount(0); await expect(box).toHaveValue('Подпись к фото');
  }
  if(process.env.UX_EVIDENCE) await page.screenshot({path:process.env.UX_EVIDENCE+'/chat-photo-'+(process.env.UX_PHASE||'after')+'-'+info.project.name+'.png'});
  if(process.env.UX_PHASE==='before')return;
  await page.getByRole('button',{name:'Убрать фото'}).click();await expect(preview).toHaveCount(0);await expect(box).toHaveValue('Подпись к фото');
  await input.setInputFiles(file);await page.getByRole('button',{name:'Отправить',exact:true}).click();await expect(sent).toHaveCount(1);await expect(preview).toHaveCount(0);
  await box.fill('https://example.invalid');await input.setInputFiles(file);await page.getByRole('button',{name:'Отправить',exact:true}).click();
  await expect(page.locator('.tg-compose [role=alert]')).toContainText('Если фото нет, выберите его заново.');await expect(preview).toHaveCount(0);
  await box.fill('Исправленная подпись');await input.setInputFiles(file);await page.getByRole('button',{name:'Отправить',exact:true}).click();
  await expect(chat.getByText('Исправленная подпись',{exact:true})).toHaveCount(1);await expect(chat.getByText('https://example.invalid',{exact:true})).toHaveCount(0);
  await input.setInputFiles(file);
  if(await page.locator('.tg-head .tg-back').isVisible()) await page.locator('.tg-head .tg-back').click();
  await page.locator('a[href="/me/chats/c-2"]').first().click();await expect(box).toBeVisible({timeout:45000});await expect(preview).toHaveCount(0);
});
