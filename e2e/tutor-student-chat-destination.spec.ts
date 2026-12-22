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

test('namesakes never inherit another student’s conversation', async ({page}) => {
  test.setTimeout(180000);
  await login(page, 'tutor', 'demo', 60000);
  await page.evaluate(() => {
    const key='toprepet-mock-v5', s=JSON.parse(localStorage.getItem(key)!);
    const lesson=s.lessons.find((v:{id:string})=>v.id==='l-1');
    const chat=s.conversations.find((v:{id:string})=>v.id==='c-1');
    const user=s.users.find((v:{id:string})=>v.id===lesson.studentId);
    for(const n of [1,2]) {
      s.users.push({...user,id:'qa-student-'+n});
      s.lessons.push({...lesson,id:'qa-lesson-'+n,studentId:'qa-student-'+n,subject:'Тестовый предмет '+n});
    }
    s.conversations.push({...chat,id:'qa-dialog',studentId:'qa-student-1'});
    s.contactedChats=[...(s.contactedChats??[]),'qa-dialog'];
    localStorage.setItem(key,JSON.stringify(s));
  });
  await page.goto('/tutor/students');
  const cards=page.getByRole('article');
  const destination=(n:number)=>cards.filter({hasText:'Тестовый предмет '+n}).getByRole('link',{name:'Открыть переписку'});
  await expect(destination(1)).toHaveAttribute('href','/tutor/chats/qa-dialog',{timeout:45000});
  await expect(destination(2)).toHaveCount(0);
});
