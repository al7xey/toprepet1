import {expect,test} from '@playwright/test';
import {login,expectNoHorizontalScroll} from './helpers';
import type {AppointmentSnapshot} from '../frontend/src/new-design/api/types';
const local=/^http:\/\/127\.0\.0\.1:\d+$/;
for(const width of [390,1440])test.describe('Предложение времени · '+width,()=>{
  test.beforeEach(async({page,baseURL})=>{
    const api=process.env.E2E_API_URL;
    test.skip(!api||!local.test(api)||!local.test(baseURL??''),'Только временный локальный Django с синтетическими чатами');
    await page.context().route('**/*',r=>[baseURL,api].includes(new URL(r.request().url()).origin)?r.continue():r.abort());
    await page.setViewportSize({width,height:width===390?844:900});
    await login(page,'student');
    await expect(page.getByRole('heading',{name:'Профиль',exact:true})).toBeVisible();
  });
  test('сбой первого чтения не скрывает доступ к предложению',async({page})=>{
    const api=process.env.E2E_API_URL!,url=api+'/conversations/c-1/appointment';
    let failed=true,reads=0,writes=0;
    await page.route(url,r=>{
      if(r.request().method()==='POST'){writes++;return r.continue()}
      reads++;return failed?r.fulfill({status:503,json:{message:'Временная ошибка предложения'}}):r.continue();
    });
    await page.goto('/me/chats/c-1');await expect(page.getByRole('log')).toBeVisible();await expect.poll(()=>reads).toBeGreaterThan(0);
    const open=page.getByRole('button',{name:'Время занятия',exact:true});
    if(process.env.APPOINTMENT_NAV_CAPTURE)await page.screenshot({path:process.env.APPOINTMENT_NAV_CAPTURE+'-initial-'+width+'.png'});
    await expect(open).toBeVisible();await open.click();
    const modal=page.getByRole('dialog',{name:'Время занятия'});
    await expect(modal.getByText('Не удалось загрузить предложение времени.',{exact:true})).toBeVisible();
    await expect(modal.getByRole('button',{name:'Отправить предложение'})).toHaveCount(0);
    if(process.env.APPOINTMENT_NAV_CAPTURE)await page.screenshot({path:process.env.APPOINTMENT_NAV_CAPTURE+'-retry-'+width+'.png'});
    failed=false;await modal.getByRole('button',{name:'Обновить предложение'}).click();
    await expect(modal.getByRole('button',{name:'Отправить предложение'})).toBeVisible();
    await expect(modal.getByRole('tablist',{name:'День'})).toBeVisible();
    expect(writes).toBe(0);
    expect((await (await page.request.get(url)).json()).offer).toBeNull();
    await expectNoHorizontalScroll(page);
  });
  test('альтернативное время сохраняет согласованные предмет, длительность и формат',async({page})=>{
    const api=process.env.E2E_API_URL!,url=api+'/conversations/c-1/appointment';
    const options:NonNullable<AppointmentSnapshot['options']>={subjects:['Математика','Физика'],durations:[45,90],formats:['online','in_person'],rate:1200,timezone:'Europe/Moscow'};
    const offer:NonNullable<AppointmentSnapshot['offer']>={revision:1,mine:false,status:'pending',subject:'Физика',start:'2030-01-10T10:00:00Z',minutes:90,format:'in_person',price:1800,lesson:null};
    const today=new Date();today.setUTCDate(today.getUTCDate()+1);today.setUTCHours(13,0,0,0);
    let writes=0;
    await page.route(url+'**',r=>{
      if(r.request().method()==='POST'){writes++;return r.continue();}
      return r.fulfill({json:{options,offer,slots:[today.toISOString()]}});
    });
    await page.goto('/me/chats/c-1');
    await page.getByRole('button',{name:'Предложение времени',exact:true}).click();
    const modal=page.getByRole('dialog',{name:'Время занятия'});
    await modal.getByRole('button',{name:'Предложить другое время'}).click();
    await expect(modal.getByRole('tablist',{name:'День'})).toBeVisible();
    if(process.env.APPOINTMENT_NAV_CAPTURE)await page.screenshot({path:process.env.APPOINTMENT_NAV_CAPTURE+'-alternative-'+width+'.png'});
    await expect(modal.getByLabel('Предмет')).toHaveValue('Физика');
    await expect(modal.getByLabel('Длительность')).toHaveValue('90');
    await expect(modal.getByLabel('Формат')).toHaveValue('in_person');
    await expect(modal.getByRole('button',{name:'Отправить предложение'})).toBeDisabled();
    expect(writes).toBe(0);
    await expectNoHorizontalScroll(page);
  });
  test('новое сообщение не сбрасывает выбранное время в незавершенном предложении',async({page,baseURL})=>{
    const api=process.env.E2E_API_URL!,url=api+'/conversations/c-1/appointment';
    let reads=0,writes=0;
    await page.route(url,r=>{if(r.request().method()==='POST')writes++;else reads++;return r.continue()});
    await page.goto('/me/chats/c-1');
    await page.getByRole('button',{name:'Предложить время',exact:true}).click();
    const modal=page.getByRole('dialog',{name:'Время занятия'}),submit=modal.getByRole('button',{name:'Отправить предложение'});
    await modal.locator('.trk-slots .slot').first().click();
    await expect(submit).toBeEnabled();
    const prevReads=reads;
    const message='Синтетическое уточнение расписания '+width;
    const sent=await page.request.post(api+'/conversations/c-1/messages',{headers:{Origin:baseURL!},data:{text:message}});
    expect(sent.status()).toBe(201);
    await expect.poll(()=>reads,{timeout:15000}).toBeGreaterThan(prevReads);
    await expect(page.locator('.tg-thread').getByText(message,{exact:true})).toBeVisible();
    await expect(modal.getByRole('tablist',{name:'День'})).toBeVisible();
    if(process.env.APPOINTMENT_NAV_CAPTURE)await page.screenshot({path:process.env.APPOINTMENT_NAV_CAPTURE+'-message-'+width+'.png'});
    await expect(submit).toBeEnabled();
    expect(writes).toBe(0);
    expect((await (await page.request.get(url)).json()).offer).toBeNull();
    await expectNoHorizontalScroll(page);
  });
});
