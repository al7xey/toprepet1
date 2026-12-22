import { expect,test } from '@playwright/test';
import {login} from './helpers';

test('tutor opens an existing student conversation and returns to the roster',async({page},info)=>{
  test.setTimeout(180000); await login(page,'tutor','demo',60000);await page.goto('/tutor/students');
  const card=page.locator('article').filter({hasText:'Ольга'}).first();await card.waitFor();
  const link=card.getByRole('link',{name:'Открыть переписку'});
  await expect(link).toHaveAttribute('href','/tutor/chats/c-1');
  if(process.env.UX_EVIDENCE) await page.screenshot({path:process.env.UX_EVIDENCE+'/tutor-student-chat-after-'+info.project.name+'.png'});
  await link.click();await expect(page).toHaveURL(/\/tutor\/chats\/c-1\/?$/);
  const back=page.locator('.tg-head .tg-back');await expect(back).toHaveAttribute('href','/tutor/students');
  if(await back.isVisible()) await back.click(); else await page.goBack();
  await expect(page.getByRole('heading',{name:'Мои ученики'}).or(page.getByRole('heading',{name:'Ученики',exact:true}))).toBeVisible();
});
