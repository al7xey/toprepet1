import {expect,test} from '@playwright/test';
import {login,logout} from './helpers';

test('a tutor sees the actual audience while writing, and the student can read an existing answer',async({page},info)=>{
  test.skip(Boolean(process.env.E2E_API_URL),'Isolated demo only; never submits a dispute or reply.');
  test.setTimeout(180000); await login(page,'tutor','demo',60000);
  await page.evaluate(()=>{
    const key='toprepet-mock-v5', s=JSON.parse(localStorage.getItem(key)!);
    const d={id:'qa-audience',lessonId:'l-1',reason:'Вопрос по занятию',text:'Пример обращения',status:'open',createdAt:'2026-12-19T10:00:00Z',tutorReply:null,resolution:null};
    s.disputes.push(d,{...d,id:'qa-answered',status:'tutor_replied',tutorReply:'Пример уже опубликованного ответа.'});
    localStorage.setItem(key,JSON.stringify(s));
  });
  await page.goto('/tutor/disputes/qa-audience'); const input=page.getByRole('textbox',{name:'Ваш ответ'});
  await input.fill('Неотправленный пример');
  if(process.env.UX_PHASE==='before') { await expect(input).toHaveAttribute('placeholder',/Ответ увидит поддержка/); }
  else {
    await expect(input).toHaveAccessibleDescription(/Ответ увидят ученик и поддержка/);
    await expect(page.getByText('Ответ увидят ученик и поддержка.',{exact:true})).toBeVisible();
  }
  if(process.env.UX_EVIDENCE) await page.screenshot({path:process.env.UX_EVIDENCE+'/dispute-audience-'+(process.env.UX_PHASE||'after')+'-'+info.project.name+'.png'});
  await logout(page); await login(page,'student','demo',60000);
  await page.goto('/me/disputes/qa-answered');
  await expect(page.getByText('Пример уже опубликованного ответа.',{exact:true})).toBeVisible({timeout:45000});
  expect(await page.evaluate(()=>JSON.parse(localStorage.getItem('toprepet-mock-v5')!).disputes.find((d:{id:string})=>d.id==='qa-audience').tutorReply)).toBeNull();
});
