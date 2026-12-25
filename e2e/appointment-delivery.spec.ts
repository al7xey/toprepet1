import {expect,test,type Page} from '@playwright/test';
import {randomBytes,randomUUID} from 'node:crypto';
import {SIGNUP_TERMS_VERSION} from '../frontend/src/new-design/lib/signup-terms';
import {login,expectNoHorizontalScroll} from './helpers';
import type {AppointmentSnapshot,Conversation,Lesson} from '../frontend/src/new-design/api/types';
const local=/^http:\/\/127\.0\.0\.1:\d+$/;
async function failFirst(page:Page,url:string,actual:boolean,verb:'propose'|'accept'){
  let blocked=false,writes=0,reads=0;
  await page.route(url,async r=>{
    if(r.request().method()==='GET'){reads++;return blocked?r.fulfill({status:503,json:{message:'Временная ошибка проверки'}}):r.continue()}
    if(r.request().method()!=='POST'||r.request().postDataJSON().action!==verb)return r.continue();
    writes++;
    if(writes===1){
      if(actual){const saved=await r.fetch();expect(saved.status()).toBe(200)}
      blocked=true;
      return r.fulfill({status:503,json:{message:'Подтверждение потеряно'}});
    }
    return r.continue();
  });
  return {writes:()=>writes,reads:()=>reads,recover:()=>{blocked=false}};
}
for(const width of [390,1440])test('Потерянный результат предложения и подтверждения сверяется без повторной записи '+width,async({page,browser,baseURL})=>{
  const api=process.env.E2E_API_URL;
  test.skip(!api||!local.test(api)||!local.test(baseURL??''),'Только временный локальный Django с синтетическими занятиями');
  const tutorId='ekaterina-morozova';
  const peer=await browser.newContext({baseURL,viewport:{width,height:width===390?844:900}});
  try {
    for(const context of [page.context(),peer])await context.route('**/*',r=>[baseURL,api].includes(new URL(r.request().url()).origin)?r.continue():r.abort());
    await page.setViewportSize({width,height:width===390?844:900});
    // Each scenario creates its own verified synthetic student and conversation.
    // It must not depend on or mutate the preseeded c-1/c-2 used by other audits.
    const headers={Origin:baseURL!},email=randomUUID()+'@example.invalid';
    const signed=await page.request.post(api+'/auth/signup',{headers,data:{email,password:randomBytes(32).toString('base64url'),role:'student',name:'Участник стенда',termsVersion:SIGNUP_TERMS_VERSION}});
    expect(signed.status()).toBe(201);
    if(!(await signed.json()).emailVerified){
      const proof=await page.request.get(api+'/_test/email-token',{params:{email,kind:'verify'}});
      expect(proof.status()).toBe(200);
      expect((await page.request.post(api+'/auth/verify',{headers,data:{token:(await proof.json()).token}})).ok()).toBe(true);
    }
    const opened=await page.request.post(api+'/conversations',{headers,data:{tutorId}});
    expect(opened.status()).toBe(200);
    const chat=await opened.json() as Conversation,chatId=chat.id,url=api+'/conversations/'+chatId+'/appointment';
    const beforeLessons=await (await page.request.get(api+'/me/lessons?scope=upcoming')).json() as Lesson[];
    const get=async(p:Page)=>await (await p.request.get(url)).json() as AppointmentSnapshot;
    expect((await get(page)).offer).toBeNull();
    const sender=await failFirst(page,url,width===390,'propose');
    await page.goto('/me/chats/'+chatId);await page.getByRole('button',{name:'Предложить время',exact:true}).click();
    const box=page.getByRole('dialog',{name:'Время занятия'});
    if(width===1440)await box.getByRole('tablist',{name:'День'}).getByRole('tab').nth(1).click();
    await box.locator('.trk-slots .slot').first().click();
    const send=box.getByRole('button',{name:'Отправить предложение'});await expect(send).toBeEnabled();
    await send.click();
    await expect(box.getByRole('alert').filter({hasText:/Подтверждение потеряно|Не удалось подтвердить отправку/})).toBeVisible();
    if(process.env.APPOINTMENT_DELIVERY_CAPTURE)await page.screenshot({path:process.env.APPOINTMENT_DELIVERY_CAPTURE+'-propose-'+width+'.png'});
    const verify=box.getByRole('button',{name:'Проверить отправку',exact:true});
    await expect(verify).toBeVisible();await expect(send).toHaveCount(0);expect(sender.writes()).toBe(1);
    const reads=sender.reads();await verify.click();await expect.poll(sender.reads).toBeGreaterThan(reads);await expect(verify).toBeEnabled();expect(sender.writes()).toBe(1);
    sender.recover();await verify.click();
    if(width===1440){await expect(send).toBeEnabled();expect(sender.writes()).toBe(1);await send.click()}
    await expect(box.getByText('Ждём ответа собеседника.',{exact:false})).toBeVisible();
    expect(sender.writes()).toBe(width===390?1:2);
    const proposal=(await get(page)).offer!;expect(proposal.revision).toBe(1);expect(proposal.status).toBe('pending');
    expect((await (await page.request.get(api+'/me/lessons?scope=upcoming')).json() as Lesson[])).toHaveLength(beforeLessons.length);
    // Teacher reads the actual offer made by this student, not a fake local response.
    const teacher=await peer.newPage();await login(teacher,chat.tutorId==='ekaterina-morozova'?'tutor':chat.tutorId.split('-')[0]+'@toprepet.ru');
    await expect(teacher.getByRole('heading',{name:'Профиль',exact:true})).toBeVisible();
    const recipient=await failFirst(teacher,url,width===390,'accept');
    await teacher.goto('/tutor/chats/'+chatId);
    await teacher.getByRole('button',{name:'Предложение времени',exact:true}).click();
    const other=teacher.getByRole('dialog',{name:'Время занятия'}),confirm=other.getByRole('button',{name:'Подтвердить время',exact:true});
    await confirm.click();
    await expect(other.getByRole('alert').filter({hasText:/Подтверждение потеряно|Не удалось подтвердить ответ/})).toBeVisible();
    if(process.env.APPOINTMENT_DELIVERY_CAPTURE)await teacher.screenshot({path:process.env.APPOINTMENT_DELIVERY_CAPTURE+'-accept-'+width+'.png'});
    const check=other.getByRole('button',{name:'Проверить ответ',exact:true});
    await expect(check).toBeVisible();await expect(confirm).toHaveCount(0);
    const prior=recipient.reads();await check.click();await expect.poll(recipient.reads).toBeGreaterThan(prior);await expect(check).toBeEnabled();expect(recipient.writes()).toBe(1);
    recipient.recover();await check.click();
    if(width===1440){await expect(confirm).toBeEnabled();expect(recipient.writes()).toBe(1);await confirm.click();}
    await expect(other.getByRole('link',{name:'Открыть занятие',exact:true})).toBeVisible();
    expect(recipient.writes()).toBe(width===390?1:2);
    const accepted=(await get(page)).offer!;expect(accepted.status).toBe('accepted');expect(accepted.lesson).toBeTruthy();expect(accepted.revision).toBe(1);
    const lessons=await (await page.request.get(api+'/me/lessons?scope=upcoming')).json() as Lesson[];
    expect(lessons.length).toBe(beforeLessons.length+1);expect(lessons.filter(l=>l.id===accepted.lesson)).toHaveLength(1);
    await expectNoHorizontalScroll(teacher);
  }finally{await peer.close()}
});
