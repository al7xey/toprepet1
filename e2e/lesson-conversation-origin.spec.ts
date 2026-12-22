import { expect,test } from '@playwright/test';
import { login } from './helpers';

for(const role of ['student','tutor'] as const) test(role+' can follow the conversation and return to the originating lesson', async({page},info)=>{
  test.setTimeout(180000); await login(page,role,'demo',60000);
  const base=role==='student'?'/me':'/tutor', lesson=base+'/lessons/l-1', chat=base+'/chats/c-1';
  await page.goto(lesson);
  const link=page.getByRole('link',{name:'Открыть переписку',exact:true});
  if(process.env.UX_PHASE==='before' && role==='tutor') {
    await expect(page.getByText('Детали занятия можно обсудить в чате.',{exact:false})).toBeVisible({timeout:45000});
    await expect(link).toHaveCount(0);
  } else {
    if(role==='student' && process.env.UX_PHASE!=='before') {
      const first=page.locator('.trk-actions').filter({has:link}).getByRole('link').first();
      await expect(first).toHaveText('Открыть переписку',{timeout:45000});
      if(process.env.UX_EVIDENCE) await page.screenshot({path:process.env.UX_EVIDENCE+'/lesson-cta-order-after-'+info.project.name+'.png'});
    }
    await link.click();
    await expect(page).toHaveURL(new RegExp(chat));
    const back=page.locator('.tg-head .tg-back');
    await expect(back).toHaveAttribute('href',process.env.UX_PHASE==='before'?base+'/chats':lesson);
    if(process.env.UX_PHASE!=='before') await expect(back).toHaveAccessibleName('К уроку');
    if(await back.isVisible()) await back.click(); else await page.goBack();
  }
  if(process.env.UX_EVIDENCE) await page.screenshot({path:process.env.UX_EVIDENCE+'/lesson-chat-origin-'+role+'-'+(process.env.UX_PHASE||'after')+'-'+info.project.name+'.png'});
  await page.goto(chat);
  await expect(page.locator('.tg-head .tg-back')).toHaveAttribute('href',base+'/chats',{timeout:45000});
  await expect(page.locator('.tg-head .tg-back')).toHaveAccessibleName('Назад к списку');
});
