import { expect,test } from '@playwright/test';
import { login } from './helpers';

test('a recipient beyond the initial fifty can be selected without sharing anything', async({page},info) => {
  test.setTimeout(180000);
  await login(page,'student','demo',60000);
  await page.evaluate(()=>{
    const key='toprepet-mock-v5', s=JSON.parse(localStorage.getItem(key)!);
    const t=s.tutors.find((v:{status:string})=>v.status==='published');
    s.tutors=Array.from({length:51},(_,i)=>({...t,id:'qa-recipient-'+i,name:'Репетитор '+i}));
    s.learning ??= {records:[],shares:[],ready:{},materials:{}};
    s.learning.records.push({id:'demo-record',lessonId:'l-4',studentId:s.sessionUserId,tutorId:t.id,subject:'Математика',tutorName:'Демо',lessonStart:'2026-12-19T10:00:00Z',covered:'Уравнения',taskStatus:'none'});
    localStorage.setItem(key,JSON.stringify(s));
  });
  await page.goto('/me/history');
  await page.getByText('Выбрать для передачи',{exact:true}).first().click();
  await page.getByRole('button',{name:'Передать другому репетитору'}).click();
  const dialog=page.getByRole('dialog'), select=dialog.getByLabel('Репетитор',{exact:true});
  await expect(select.locator('option[value="qa-recipient-49"]')).toHaveCount(1);
  await expect(select.locator('option[value="qa-recipient-50"]')).toHaveCount(0);
  const phase=process.env.UX_PHASE;
  if(phase!=='before') {
    await dialog.getByRole('button',{name:'Следующие репетиторы'}).click();
    await select.selectOption('qa-recipient-50');
    await expect(dialog.getByRole('button',{name:'Передать',exact:true})).toBeEnabled();
  }
  if(process.env.UX_EVIDENCE) await page.screenshot({path:process.env.UX_EVIDENCE+'/share-directory-'+(phase||'after')+'-'+info.project.name+'.png'});
  await dialog.getByRole('button',{name:'Не передавать'}).click();
  expect(await page.evaluate(()=>JSON.parse(localStorage.getItem('toprepet-mock-v5')!).learning.shares.length)).toBe(0);
});
