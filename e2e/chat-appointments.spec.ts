import {randomBytes,randomUUID} from 'node:crypto';
import {execFileSync} from 'node:child_process';
import path from 'node:path';
import {test,expect} from '@playwright/test';
import {SIGNUP_TERMS_VERSION} from '../frontend/src/new-design/lib/signup-terms';

if(process.env.E2E_NEW_BROWSER==='webkit')test.use({browserName:'webkit'});

test('Две стороны чата согласуют только последнее время с актуальной ценой, без платежа за урок',async({browser,page,baseURL})=>{
  const api=process.env.E2E_API_URL,dir=process.env.E2E_JOURNEY_TEST_DIR,loop=/^http:\/\/127\.0\.0\.1:\d+$/;
  test.skip(!dir||!loop.test(api??'')||!loop.test(baseURL??''),'Изолированный локальный стенд');
  const peer=await browser.newContext({baseURL,viewport:page.viewportSize()??undefined}),teacher=await peer.newPage();
  const heads={Origin:baseURL!};
  const signup=async(p:typeof page,role:'student'|'tutor',email:string)=>{
    const res=await p.request.post(api+'/auth/signup',{headers:heads,data:{email,password:randomBytes(32).toString('base64url'),role,name:'Участник стенда',termsVersion:SIGNUP_TERMS_VERSION}});
    expect(res.status()).toBe(201);return res.json();
  };
  const tutorMail=randomUUID()+'@example.invalid';
  await signup(page,'student',randomUUID()+'@example.invalid');const tutor=await signup(teacher,'tutor',tutorMail);
  const fixture=(price:number)=>execFileSync(process.env.E2E_JOURNEY_PYTHON??path.resolve('.venv/bin/python'),[path.resolve('backend/manage.py'),'shell','-c',
    "import os;from django.conf import settings;from tutors.models import Tutor;assert settings.PRO_SANDBOX and os.environ['FIXTURE_EMAIL'].endswith('@example.invalid');Tutor.objects.filter(user__email=os.environ['FIXTURE_EMAIL']).update(status='published',lesson_format='both',subjects=['Физика'],price=int(os.environ['TEST_PRICE']),durations=[45,90],week=[{'weekday':i,'intervals':[{'from':'09:00','to':'16:00'}]} for i in range(1,8)])"],
    {cwd:dir,env:{PATH:process.env.PATH,HOME:process.env.HOME,DEBUG:'1',TOPREPET_LOCAL_AI_PREVIEW:'1',DATABASE_URL:'sqlite:///toprepet-local-preview.sqlite3',FIXTURE_EMAIL:tutorMail,TEST_PRICE:String(price)}});
  fixture(1200);
  const opened=await page.request.post(api+'/conversations',{headers:heads,data:{tutorId:tutor.tutorId}});
  expect(opened.status()).toBe(200);const chat=(await opened.json()).id;
  await page.goto('/me/chats/'+chat);await page.getByRole('button',{name:'Предложить время',exact:true}).click();
  const box=page.getByRole('dialog'),other=teacher.getByRole('dialog');
  await expect(box.getByRole('tablist',{name:'День'})).toBeVisible();
  await expect(box.getByRole('button',{name:'Предыдущая неделя'})).toBeDisabled();
  await box.getByRole('button',{name:'Следующая неделя'}).click();
  await expect(box.getByText('Через 1 нед.',{exact:true})).toBeVisible();
  await box.locator('.trk-slots .slot').first().click();
  await box.getByRole('tablist',{name:'День'}).getByRole('tab').nth(1).click();
  await expect(box.getByRole('button',{name:'Отправить предложение'})).toBeDisabled();
  await box.getByRole('button',{name:'Предыдущая неделя'}).click();
  await expect(box.getByRole('button',{name:'Отправить предложение'})).toBeDisabled();
  await box.locator('.trk-slots .slot').first().click();
  await box.getByRole('button',{name:'Закрыть',exact:true}).click();
  expect((await(await page.request.get(api+'/conversations/'+chat+'/appointment')).json()).offer).toBeNull();
  expect(await(await page.request.get(api+'/me/lessons?scope=upcoming')).json()).toHaveLength(0);
  await page.getByRole('button',{name:'Предложить время',exact:true}).click();
  await box.getByLabel('Длительность').selectOption('90');await box.locator('.trk-slots .slot').first().click();
  await expect(box.getByText('Стоимость: 1800 ₽ за 90 минут.',{exact:false})).toBeVisible();
  if(process.env.E2E_APPOINTMENT_EVIDENCE){
    await page.screenshot({path:process.env.E2E_APPOINTMENT_EVIDENCE+'/appointment-after-'+page.viewportSize()?.width+'.png'});
    if((page.viewportSize()?.width??1440)<768){
      await box.getByRole('button',{name:'Отправить предложение'}).scrollIntoViewIfNeeded();
      await page.screenshot({path:process.env.E2E_APPOINTMENT_EVIDENCE+'/appointment-after-action-'+page.viewportSize()?.width+'.png'});
    }
  }
  await box.getByRole('button',{name:'Отправить предложение'}).click();
  await expect(box.getByText('Ждём ответа собеседника.',{exact:false})).toBeVisible();
  expect(await(await page.request.get(api+'/me/lessons?scope=upcoming')).json()).toHaveLength(0);
  await teacher.goto('/tutor/chats/'+chat);await teacher.getByRole('button',{name:'Предложение времени',exact:true}).click();
  await other.getByRole('button',{name:'Предложить другое время'}).click();
  await expect(other.getByLabel('Длительность')).toHaveValue('90');
  // Today may have only one remaining 90-minute slot, depending on when CI runs.
  // Choose the next full fixture day while still testing a different real slot.
  await other.getByRole('tablist',{name:'День'}).getByRole('tab').nth(1).click();
  await other.locator('.trk-slots .slot').nth(1).click();await other.getByRole('button',{name:'Отправить предложение'}).click();
  await expect(other.getByText('Ждём ответа собеседника.',{exact:false})).toBeVisible();
  await page.reload();await page.getByRole('button',{name:'Предложение времени',exact:true}).click();
  fixture(2000);
  await box.getByRole('button',{name:'Подтвердить время'}).click();
  await expect(box.getByText('Цена изменилась.',{exact:false})).toBeVisible();
  expect(await(await page.request.get(api+'/me/lessons?scope=upcoming')).json()).toHaveLength(0);
  await box.getByRole('button',{name:'Предложить другое время'}).click();
  await expect(box.getByLabel('Длительность')).toHaveValue('90');
  await box.getByRole('tablist',{name:'День'}).getByRole('tab').nth(1).click();
  await box.locator('.trk-slots .slot').nth(1).click();
  await expect(box.getByText('Стоимость: 3000 ₽ за 90 минут.',{exact:false})).toBeVisible();
  await box.getByRole('button',{name:'Отправить предложение'}).click();await expect(box.getByText('Ждём ответа собеседника.',{exact:false})).toBeVisible();
  await teacher.reload();await teacher.getByRole('button',{name:'Предложение времени',exact:true}).click();
  await other.getByRole('button',{name:'Подтвердить время'}).click();
  await other.getByRole('link',{name:'Открыть занятие'}).click();
  await expect(teacher).toHaveURL(/\/tutor\/lessons\/[^/]+/);
  await expect(teacher.getByText('Онлайн',{exact:true})).toBeVisible();
  const lessons=await(await page.request.get(api+'/me/lessons?scope=upcoming')).json();
  expect(lessons).toHaveLength(1);expect(lessons[0]).toMatchObject({status:'confirmed',price:3000,durationMin:90,agreedFormat:'online'});
  await peer.close();
});
