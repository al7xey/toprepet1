import {execFileSync} from 'node:child_process';
import {randomBytes,randomUUID} from 'node:crypto';
import path from 'node:path';
import {expect, test, type Page} from '@playwright/test';
import {SIGNUP_TERMS_VERSION} from '../frontend/src/new-design/lib/signup-terms';
import {expectNoHorizontalScroll} from './helpers';

type Mode='repeat'|'expiry'|'denied';
const local=/^http:\/\/127\.0\.0\.1:\d+$/;
async function fixture(page:Page, baseURL:string, mode:Mode){
  const api=process.env.E2E_API_URL!,dir=process.env.E2E_JOURNEY_TEST_DIR!;
  const email=randomUUID()+'@example.invalid',headers={Origin:baseURL};
  const signup=await page.request.post(api+'/auth/signup',{headers,data:{email,password:randomBytes(32).toString('base64url'),role:'student',name:'Ученик стенда',termsVersion:SIGNUP_TERMS_VERSION}});
  expect(signup.status()).toBe(201);
  const manage=(code:string)=>execFileSync(path.resolve('.venv/bin/python'),[path.resolve('backend/manage.py'),'shell','-c',[
    'import os,json',
    'from django.conf import settings',
    'from django.contrib.auth import get_user_model',
    'from django.utils import timezone',
    'from datetime import timedelta',
    'from learning.models import PracticePlan,PracticeAnswer',
    'from learning.practice import bank',
    'from learning.study_results import bundled_quiz_revision',
    "assert settings._LOCAL_AI_PREVIEW and os.environ['FIXTURE_STUDENT'].endswith('@example.invalid')",
    "student=get_user_model().objects.get(email=os.environ['FIXTURE_STUDENT'])",
    code,
  ].join('\n')],{cwd:dir,env:{PATH:process.env.PATH,HOME:process.env.HOME,DEBUG:'1',TOPREPET_LOCAL_AI_PREVIEW:'1',DATABASE_URL:'sqlite:///toprepet-local-preview.sqlite3',FIXTURE_STUDENT:email}}).toString();
  manage(`now=timezone.now()
plan,_=PracticePlan.objects.get_or_create(student=student)
plan.topic='math/percent'
plan.goal='Существующая цель'
plan.target_on=(now+timedelta(days=3)).date()
plan.daily_minutes=25
plan.paid_end=now+timedelta(seconds=${mode==='expiry'?90:86400})
plan.save()
${mode==='repeat'?`questions=bank()[plan.topic]['quiz']
version=bundled_quiz_revision(questions)
for i in range(len(questions)):
    PracticeAnswer.objects.create(plan=plan,topic=plan.topic,version=version,position=i,outcome='wrong' if i==0 else 'correct',repeat_at=now+timedelta(seconds=90) if i==0 else None)`:''}`);
  return manage;
}
for(const width of [320,390]) for(const mode of ['repeat','expiry','denied'] as Mode[]) test(`Открытая подготовка · ${mode} · ${width}`,async({page,baseURL,browserName})=>{
  test.skip(!process.env.E2E_JOURNEY_TEST_DIR||!local.test(baseURL??'')||!local.test(process.env.E2E_API_URL??''),'Only isolated synthetic local Django');
  await page.setViewportSize({width,height:844});
  const manage=await fixture(page,baseURL!,mode);
  await page.clock.install({time:new Date()});
  await page.goto('/me/practice');
  const panel=page.getByRole('region',{name:'Персональная подготовка'});
  const goal=panel.getByLabel('Моя цель');
  await expect(goal).toHaveValue('Существующая цель');
  await goal.fill('Несохранённая цель ученика');
  if(mode==='repeat')await expect(panel.getByText('Следующий повтор',{exact:false})).toBeVisible();
  else await expect(panel.getByRole('button',{name:'Пропустить',exact:true})).toBeVisible();
  let reads=0,writes=0;
  page.on('request',req=>{
    if(new URL(req.url()).pathname!=='/me/practice')return;
    if(req.method()==='GET')reads++;else if(req.method()==='POST')writes++;
  });
  const proof=process.env.PRACTICE_LIVE_PROOF;
  if(mode==='repeat'){
    manage("PracticeAnswer.objects.filter(plan__student=student,outcome='wrong').update(repeat_at=timezone.now()-timedelta(seconds=1))");
    await page.clock.fastForward(120000);
    if(process.env.PRACTICE_LIVE_PHASE==='before'&&proof)await page.screenshot({path:`${proof}/practice-repeat-${width}-${browserName}.png`,animations:'disabled'});
    await expect(panel.getByText(/Новый пример по теме/)).toBeVisible();
    await expect(goal).toHaveValue('Несохранённая цель ученика');
    expect(reads).toBe(1);expect(writes).toBe(0);
    await page.clock.fastForward(120000);
    await expect(panel.getByText(/Новый пример по теме/)).toBeVisible();
    expect(reads).toBe(1);expect(writes).toBe(0);
  } else {
    manage("PracticePlan.objects.filter(student=student).update(paid_end=timezone.now()-timedelta(seconds=1))");
    if(mode==='expiry')await page.clock.fastForward(120000);
    else {
      const denied=page.waitForResponse(r=>r.request().method()==='POST'&&new URL(r.url()).pathname==='/me/practice');
      await panel.getByRole('button',{name:'Пропустить',exact:true}).click();
      expect((await denied).status()).toBe(403);
    }
    if(process.env.PRACTICE_LIVE_PHASE==='before'&&proof)await page.screenshot({path:`${proof}/practice-${mode}-${width}-${browserName}.png`,animations:'disabled'});
    await expect(panel.getByRole('heading',{name:/Plus · 199 ₽/})).toBeVisible();
    await expect(panel.getByRole('button',{name:'Пропустить',exact:true})).toHaveCount(0);
    expect(reads).toBe(1);expect(writes).toBe(mode==='denied'?1:0);
    await page.clock.fastForward(120000);
    expect(reads).toBe(1);expect(writes).toBe(mode==='denied'?1:0);
  }
  await expectNoHorizontalScroll(page);
  if(proof&&process.env.PRACTICE_LIVE_PHASE!=='before')await page.screenshot({path:`${proof}/practice-${mode}-${width}-${browserName}.png`,animations:'disabled'});
});

test('Due repeat refresh is bounded; failed refresh preserves draft and only retries on explicit request',async({page,baseURL})=>{
  test.skip(!process.env.E2E_JOURNEY_TEST_DIR||!local.test(baseURL??'')||!local.test(process.env.E2E_API_URL??''),'Only isolated synthetic local Django');
  await page.setViewportSize({width:1440,height:900});
  const manage=await fixture(page,baseURL!,'repeat');
  await page.clock.install({time:new Date()});
  await page.goto('/me/practice');
  const panel=page.getByRole('region',{name:'Персональная подготовка'}),goal=panel.getByLabel('Моя цель');
  await expect(goal).toHaveValue('Существующая цель');
  await goal.fill('Черновик для восстановления');
  await expect(panel.getByText('Следующий повтор',{exact:false})).toBeVisible();
  let reads=0,writes=0,mode:'fail'|'ok'='fail';
  await page.route(process.env.E2E_API_URL+'/me/practice',async route=>{
    if(route.request().method()==='POST'){writes++;return route.continue();}
    reads++;
    if(mode==='fail')return route.fulfill({status:503,json:{message:'Временная ошибка'}});
    return route.continue();
  });
  // The participant's browser is ahead; the initial real server snapshot has not changed.
  await page.clock.fastForward(120000);
  await expect(panel.getByRole('alert')).toContainText('Не удалось обновить план');
  await expect(goal).toHaveValue('Черновик для восстановления');
  await expect(panel.getByRole('button',{name:'Сохранить план',exact:true})).toBeDisabled();
  await page.clock.fastForward(120000);
  expect(reads).toBe(1);expect(writes).toBe(0);
  mode='ok';
  await panel.getByRole('button',{name:'Загрузить план ещё раз'}).click();
  await expect(panel.getByRole('alert')).toHaveCount(0);
  await expect(panel.getByText('Следующий повтор',{exact:false})).toBeVisible();
  await page.clock.fastForward(120000);
  expect(reads).toBe(2);expect(writes).toBe(0);
  manage("PracticeAnswer.objects.filter(plan__student=student,outcome='wrong').update(repeat_at=timezone.now()-timedelta(seconds=1))");
  await panel.getByRole('button',{name:'Обновить задания'}).click();
  await expect(panel.getByText(/Новый пример по теме/)).toBeVisible();
  await expect(goal).toHaveValue('Черновик для восстановления');
  expect(reads).toBe(3);expect(writes).toBe(0);
});

test('After actual stale access 403, failed reread never exposes old training controls',async({page,baseURL})=>{
  test.skip(!process.env.E2E_JOURNEY_TEST_DIR||!local.test(baseURL??'')||!local.test(process.env.E2E_API_URL??''),'Only isolated synthetic local Django');
  await page.setViewportSize({width:390,height:844});
  const manage=await fixture(page,baseURL!,'denied');
  await page.goto('/me/practice');
  const panel=page.getByRole('region',{name:'Персональная подготовка'}),goal=panel.getByLabel('Моя цель');
  await expect(goal).toHaveValue('Существующая цель');
  await goal.fill('Не отправленная цель');
  const skip=panel.getByRole('button',{name:'Пропустить',exact:true});
  await expect(skip).toBeVisible();
  manage("PracticePlan.objects.filter(student=student).update(paid_end=timezone.now()-timedelta(seconds=1))");
  let reads=0,writes=0,mode:'fail'|'ok'='fail';
  await page.route(process.env.E2E_API_URL+'/me/practice', async route=>{
    if(route.request().method()==='POST'){writes++;return route.continue();}
    reads++;
    if(mode==='fail')return route.fulfill({status:503,json:{message:'Временная ошибка'}});
    return route.continue();
  });
  const denied=page.waitForResponse(r=>r.request().method()==='POST'&&new URL(r.url()).pathname==='/me/practice');
  await skip.click();
  expect((await denied).status()).toBe(403);
  await expect(panel.getByRole('alert')).toContainText('Не удалось проверить доступ');
  await expect(skip).toHaveCount(0);await expect(goal).toBeHidden();
  expect(writes).toBe(1);expect(reads).toBe(1);
  // A new server-confirmed active period permits training again, retaining the unsent draft.
  manage("PracticePlan.objects.filter(student=student).update(paid_end=timezone.now()+timedelta(days=1))");
  mode='ok';await panel.getByRole('button',{name:'Загрузить план ещё раз'}).click();
  await expect(skip).toBeVisible();await expect(goal).toHaveValue('Не отправленная цель');
  expect(writes).toBe(1);expect(reads).toBe(2);
});
