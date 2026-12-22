import {expect,test} from '@playwright/test';
import {login} from './helpers';

test('when the tutor no longer teaches the requested subject the booking points back to the request',async({page},info)=>{
  test.setTimeout(180000); await login(page,'student','demo',60000);
  await page.evaluate(()=>{
    const key='toprepet-mock-v5', s=JSON.parse(localStorage.getItem(key)!);
    const base=s.requests.find((r:{studentId:string})=>r.studentId===s.sessionUserId) || s.requests[0];
    const tutor=s.tutors.find((t:{id:string})=>t.id==='anna-sokolova');
    s.requests.push({...base,id:'qa-chem',studentId:s.sessionUserId,subject:'Химия',subjects:['Химия'],customSubject:null,status:'open',expiresAt:'2035-01-01T00:00:00Z'});
    s.responses.push({...s.responses[0],id:'qa-reply',tutorId:tutor.id,tutorName:tutor.name,requestId:'qa-chem',status:'accepted',price:1400,slots:[]});
    localStorage.setItem(key,JSON.stringify(s));
  });
  await page.goto('/book/anna-sokolova?request=qa-chem');
  await expect(page.getByText('Подходящих предметов в анкете нет.',{exact:false})).toBeVisible({timeout:45000});
  if(process.env.UX_PHASE==='before') { await expect(page.getByRole('heading',{name:'Когда',exact:true})).toBeVisible(); }
  else {
    await expect(page.getByRole('heading',{name:'Когда',exact:true})).toHaveCount(0);
    await expect(page.getByRole('button',{name:'Записаться',exact:true})).toHaveCount(0);
    await expect(page.getByRole('link',{name:'К заявке',exact:true})).toHaveAttribute('href','/me/requests/qa-chem');
  }
  if(process.env.UX_EVIDENCE) await page.screenshot({path:process.env.UX_EVIDENCE+'/booking-subject-'+(process.env.UX_PHASE||'after')+'-'+info.project.name+'.png'});
});
