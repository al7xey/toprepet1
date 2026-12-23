import {execFileSync} from 'node:child_process';
import {randomBytes,randomUUID} from 'node:crypto';
import path from 'node:path';
import {expect,test} from '@playwright/test';
import {SIGNUP_TERMS_VERSION} from '../frontend/src/new-design/lib/signup-terms';

test('Бесплатная анкета: первый разговор без покупки, источник виден только в агрегате владельца',async({page,browser,baseURL})=>{
  const dir=process.env.E2E_JOURNEY_TEST_DIR,api=process.env.E2E_API_URL,loop=/^http:\/\/127\.0\.0\.1:\d+$/;
  test.skip(!dir||!loop.test(baseURL??'')||!loop.test(api??''),'Only an isolated preview database');
  const email=randomUUID()+'@example.invalid';
  const env={PATH:process.env.PATH,HOME:process.env.HOME,DEBUG:'1',TOPREPET_LOCAL_AI_PREVIEW:'1',DATABASE_URL:'sqlite:///toprepet-local-preview.sqlite3',TUTOR_EMAIL:email};
  const manage=(...args:string[])=>execFileSync(path.resolve('.venv/bin/python'),[path.resolve('backend/manage.py'),...args],{cwd:dir,env,encoding:'utf8'});
  const make=(role:string,address:string)=>({role,email:address,password:randomBytes(32).toString('base64url'),name:'Учебный профиль',termsVersion:SIGNUP_TERMS_VERSION});
  expect((await page.request.post(api+'/auth/signup',{headers:{Origin:baseURL!},data:make('tutor',email)})).status()).toBe(201);
  const id=manage('shell','-c',"import os;from django.conf import settings;from tutors.models import Tutor;assert settings._LOCAL_AI_PREVIEW and os.environ['TUTOR_EMAIL'].endswith('@example.invalid');t=Tutor.objects.get(user__email=os.environ['TUTOR_EMAIL']);t.name='Учебная анкета';t.status='published';t.subjects=['Физика'];t.save();print(t.pk)").trim().split('\n').at(-1);
  const baseline=JSON.parse(manage('catalog_outcomes','--start-or-reconcile'));
  await page.goto('/tutor/finance');
  const privateStats=page.getByRole('region',{name:'Диалоги за 30 дней'});
  await expect(privateStats.getByRole('heading')).toHaveText('Новая анкета: диалогов пока нет');
  await expect(privateStats).toContainText('Полных 30 дней истории ещё нет.');
  // A failed query must never be rendered as actual zero demand.
  let unavailable=true;
  await page.route(api+'/tutor/placement', route=>unavailable ? route.fulfill({status:503,json:{message:'Статистика временно недоступна'}}) : route.continue());
  await page.reload();
  await expect(page.getByRole('alert')).toContainText('Статистика временно недоступна');
  await expect(privateStats).toHaveCount(0);
  unavailable=false;
  await page.getByRole('button',{name:'Повторить'}).click();
  await expect(privateStats.getByRole('heading')).toHaveText('Новая анкета: диалогов пока нет');
  manage('shell','-c',"import os;from datetime import timedelta;from django.utils import timezone;from tutors.models import Tutor;Tutor.objects.filter(user__email=os.environ['TUTOR_EMAIL']).update(created_at=timezone.now()-timedelta(days=31))");
  await page.reload();
  await expect(privateStats.getByRole('heading')).toHaveText('Новые диалоги за 30 дней: 0');
  await expect(privateStats).not.toContainText('Полных 30 дней истории ещё нет.');
  const student=await browser.newContext({baseURL});const s=await student.newPage();
  await s.addInitScript(()=>localStorage.setItem('toprepet-cookie-consent-v1',JSON.stringify({version:1,choice:'all',at:Date.now()})));
  expect((await s.request.post(api+'/auth/signup',{headers:{Origin:baseURL!},data:make('student',randomUUID()+'@example.invalid')})).status()).toBe(201);
  await s.goto('/teachers/'+id);await s.getByRole('button',{name:'Написать',exact:true}).click();
  for(const message of ['Открыт ли набор?','Интересует физика.']){
    await s.getByRole('textbox',{name:'Сообщение'}).fill(message);await s.getByRole('button',{name:'Отправить',exact:true}).click();
    await expect(s.getByText(message,{exact:true})).toBeVisible();
  }
  await student.close();
  await page.reload();await expect(privateStats.getByRole('heading')).toHaveText('Новые диалоги за 30 дней: 1');
  await expect(privateStats).toContainText('Пока нет диалогов, по которым прошли полные сутки.');
  const status=await (await page.request.get(api+'/tutor/placement')).json();
  expect(status.pro.tier).toBe('free');expect(status.pro.receipt).toBeNull();
  expect(status.pro.conversations30d).toEqual({newDialogs:1,observedForDay:0,answeredInDay:0});
  await page.getByRole('button',{name:'Набор закрыт',exact:true}).click();
  await expect(page.getByRole('button',{name:'Набор закрыт',exact:true})).toHaveAttribute('aria-pressed','true');
  const report=JSON.parse(manage('catalog_outcomes'));
  expect(report.status).toBe('partial_window');expect(report.all_30_days).toBeNull();
  expect(report.any_time.available_tutors).toBe(baseline.any_time.available_tutors);
  expect(report.any_time.confirmed_profile_contact).toBe(baseline.any_time.confirmed_profile_contact+1);
  expect(JSON.stringify(report)).not.toContain(email);
});
