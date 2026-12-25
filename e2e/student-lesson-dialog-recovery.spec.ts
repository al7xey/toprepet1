import {expect,test,type Page} from '@playwright/test';
import {login,expectNoHorizontalScroll} from './helpers';
import type { Lesson, Slot, Tutor } from '../frontend/src/new-design/api/types';
const local=/^http:\/\/127\.0\.0\.1:\d+$/;
async function fixture(page:Page,baseURL:string,api:string){
  const tutorId='anna-sokolova';
  const teacher=await (await page.request.get(api+'/tutors/'+tutorId)).json() as Tutor;
  const from=new Date(Date.now()+6*3600000).toISOString();
  const slots=await (await page.request.get(api+'/tutors/'+tutorId+'/slots?'+new URLSearchParams({from,days:'14',durationMin:'60'}))).json() as Slot[];
  const start=slots.find(s=>s.available)?.start;expect(start).toBeTruthy();
  const booked=await page.request.post(api+'/bookings',{headers:{Origin:baseURL},data:{tutorId,kind:'regular',subject:teacher.subjects[0],start,durationMin:60,expectedPrice:teacher.studentPrice,allowOverlap:true}});
  expect(booked.status()).toBe(201);
  return await booked.json() as Lesson;
}
for(const width of [390,1440])test.describe('Диалоги занятия ученика '+width,()=>{
  test.beforeEach(async({page,baseURL})=>{
    const api=process.env.E2E_API_URL;
    test.skip(!api||!local.test(api)||!local.test(baseURL??''),'Только временный локальный Django с синтетическими занятиями');
    await page.context().route('**/*',r=>[baseURL,api].includes(new URL(r.request().url()).origin)?r.continue():r.abort());
    await page.setViewportSize({width,height:width===390?844:900});
    await login(page,'student');await expect(page.getByRole('heading',{name:'Профиль',exact:true})).toBeVisible();
  });
  test('Перенос отличает сбой расписания от отсутствия времени, занятый слот снимается',async({page,baseURL})=>{
    const api=process.env.E2E_API_URL!,lesson=await fixture(page,baseURL!,api);
    let fail=true,conflictStart='',writes=0,release!:()=>void;
    const gate=new Promise<void>(r=>{release=r});
    await page.route(api+'/tutors/'+lesson.tutorId+'/slots**',async r=>{
      if(!new URL(r.request().url()).searchParams.has('lessonId'))return r.continue();
      if(fail)return r.fulfill({status:503,json:{message:'Временная ошибка расписания'}});
      const result=await r.fetch();expect(result.status()).toBe(200);
      const items=await result.json() as Slot[];
      return r.fulfill({response:result,json:items.map(s=>s.start===conflictStart?{...s,available:false}:s)});
    });
    let selected:string|undefined;
    await page.route(api+'/lessons/'+lesson.id+'/move',async r=>{
      if(r.request().method()!=='POST')return r.continue();
      writes++;selected=r.request().postDataJSON().start;
      if(writes===1){await gate;conflictStart=selected!;return r.fulfill({status:409,json:{code:'slot_taken',message:'Это время недоступно. Выберите другое.'}})}
      const result=await r.fetch();expect(result.status()).toBe(200);
      return r.fulfill({status:503,json:{message:'Ответ переноса потерян'}});
    });
    await page.goto('/me/lessons/'+lesson.id);await page.getByRole('button',{name:'Перенести',exact:true}).click();
    const modal=page.getByRole('dialog',{name:'Перенести урок'}),submit=modal.getByRole('button',{name:'Предложить это время'});
    await expect(modal.getByText('Не удалось загрузить свободное время.',{exact:false}).or(modal.getByText(/Свободного времени на ближайшие дни нет/))).toBeVisible();
    if(process.env.STUDENT_DIALOG_CAPTURE)await page.screenshot({path:process.env.STUDENT_DIALOG_CAPTURE+'-move-error-'+width+'.png'});
    await expect(modal.getByText('Не удалось загрузить свободное время.',{exact:false})).toBeVisible();
    await expect(submit).toBeDisabled();expect(writes).toBe(0);
    fail=false;await modal.getByRole('button',{name:'Повторить',exact:true}).click();
    const slot=modal.locator('.slot:enabled').first();await slot.click();
    const overlap=modal.getByRole('checkbox',{name:'Подтверждаю совпадающее время'});
    if(await overlap.isVisible())await overlap.check();
    await expect(submit).toBeEnabled();
    await submit.click();
    try {await expect.poll(()=>writes).toBe(1);await expect(modal.locator('.slot').first()).toBeDisabled()}
    finally{release();}
    await expect(modal.getByRole('alert')).toHaveText('Это время недоступно. Выберите другое.');
    await expect(submit).toBeDisabled();await expect(modal.locator('.slot[aria-pressed=true]')).toHaveCount(0);
    if(process.env.STUDENT_DIALOG_CAPTURE)await page.screenshot({path:process.env.STUDENT_DIALOG_CAPTURE+'-move-conflict-'+width+'.png'});
    await modal.locator('.slot:enabled').first().click();if(await overlap.isVisible())await overlap.check();await submit.click();
    await expect(modal).toHaveCount(0);await expect(page.getByText(/Вы предложили перенести урок на/)).toBeVisible();
    expect(writes).toBe(2);expect(selected).not.toBe(conflictStart);
    const current=await(await page.request.get(api+'/lessons/'+lesson.id)).json() as Lesson;
    expect(current.moveProposal?.by).toBe('student');expect(Date.parse(current.moveProposal!.start)).toBe(Date.parse(selected!));
    expect(current.start).toBe(lesson.start);
    await expectNoHorizontalScroll(page);
  });
  test('Отмена: пока запрос выполняется, причина не меняется; потерянное подтверждение сверяется с уроком',async({page,baseURL})=>{
    const api=process.env.E2E_API_URL!,lesson=await fixture(page,baseURL!,api);
    let writes=0,release!:()=>void;const gate=new Promise<void>(r=>{release=r});
    await page.route(api+'/lessons/'+lesson.id+'/cancel',async r=>{
      if(r.request().method()!=='POST')return r.continue();
      writes++;expect(r.request().postDataJSON().reason).toBe('Синтетическое изменение планов');
      const result=await r.fetch();expect(result.status()).toBe(200);await gate;
      return r.fulfill({status:503,json:{message:'Ответ отмены потерян'}});
    });
    await page.goto('/me/lessons/'+lesson.id);await page.getByRole('button',{name:'Отменить урок',exact:true}).click();
    const modal=page.getByRole('dialog',{name:'Отменить урок?'}),confirm=modal.getByRole('button',{name:'Отменить урок',exact:true});
    const cause=modal.getByRole('button',{name:'Другое',exact:true}),text=modal.getByRole('textbox',{name:'Что случилось'});
    await cause.click();await text.fill('Синтетическое изменение планов');
    const cancellation=modal.getByRole('button',{name:'Не отменять',exact:true});
    const a=await confirm.boundingBox(),b=await cancellation.boundingBox();
    expect(a&&b).toBeTruthy();
    if(width===390){expect(a!.y+a!.height).toBeLessThanOrEqual(b!.y+1);expect(Math.abs(a!.width-b!.width)).toBeLessThan(2);}
    else {expect(b!.x+b!.width).toBeLessThanOrEqual(a!.x+1);expect(Math.abs(a!.y-b!.y)).toBeLessThan(2);}
    await confirm.click();
    try {await expect.poll(()=>writes).toBe(1);
      if(process.env.STUDENT_DIALOG_CAPTURE)await page.screenshot({path:process.env.STUDENT_DIALOG_CAPTURE+'-cancel-pending-'+width+'.png'});
      await expect(cause).toBeDisabled();await expect(text).not.toBeEditable();
    } finally {release()}
    await expect(modal).toHaveCount(0);await expect(page.getByText('Урок отменён: Синтетическое изменение планов.',{exact:true})).toBeVisible();
    expect(writes).toBe(1);const current=await(await page.request.get(api+'/lessons/'+lesson.id)).json() as Lesson;
    expect(current.status).toBe('cancelled');expect(current.cancelReason).toBe('Синтетическое изменение планов');
    if(process.env.STUDENT_DIALOG_CAPTURE)await page.screenshot({path:process.env.STUDENT_DIALOG_CAPTURE+'-cancel-done-'+width+'.png'});
    await expectNoHorizontalScroll(page);
  });
});
