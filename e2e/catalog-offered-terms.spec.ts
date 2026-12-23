import {execFileSync} from 'node:child_process';
import {randomUUID} from 'node:crypto';
import path from 'node:path';
import {expect,test} from '@playwright/test';

test('Сортировка сравнивает часовые ставки; из урока на 45 минут не появляется доступный час',async({page,baseURL})=>{
  const dir=process.env.E2E_JOURNEY_TEST_DIR,api=process.env.E2E_API_URL,loop=/^http:\/\/127\.0\.0\.1:\d+$/;
  test.skip(!dir||!loop.test(baseURL??'')||!loop.test(api??''),'Only a disposable local database');
  const label='Курс'+randomUUID().replaceAll('-','').slice(0,10);
  const input=`import os
from django.conf import settings
from accounts.models import User
from tutors.models import Tutor
assert settings._LOCAL_AI_PREVIEW
for duration,rate in [(45,1200),(60,1100)]:
 name='Урок '+str(duration)
 user=User.objects.create_user(os.environ['CODE']+str(duration)+'@example.invalid',role='tutor')
 Tutor.objects.create(user=user,status='published',name=name,subjects=['Математика'],headline=os.environ['CODE'],price=rate,durations=[duration],week=[{'weekday':i,'intervals':[{'from':'09:00','to':'18:00'}]} for i in range(1,8)])`;
  execFileSync(path.resolve('.venv/bin/python'),[path.resolve('backend/manage.py'),'shell','-c',input],{cwd:dir,env:{PATH:process.env.PATH,HOME:process.env.HOME,DEBUG:'1',TOPREPET_LOCAL_AI_PREVIEW:'1',DATABASE_URL:'sqlite:///toprepet-local-preview.sqlite3',CODE:label}});
  const query=new URLSearchParams({query:label,sort:'price_asc'});
  await page.goto('/teachers/?'+query);
  const cards=page.locator('a[data-tutor-id]');await expect(cards).toHaveCount(2);
  await expect(cards.first()).toContainText('Урок 60');
  await expect(cards.last()).toContainText(/900\s*₽\s*за 45\s*минут/);
  await expect(cards.last()).toContainText(/1\s*200\s*₽\/ч/);
  const id=await cards.last().getAttribute('data-tutor-id');
  const sent=page.waitForResponse(r=>r.url().includes('/tutors/'+id+'/slots') && r.status()===200);
  await cards.last().click();
  const slots=await sent;expect(new URL(slots.url()).searchParams.get('durationMin')).toBe('45');
  expect((await slots.json()).some((s:{available:boolean})=>s.available)).toBe(true);
  expect(await(await page.request.get(api+'/tutors/'+id+'/slots?durationMin=60')).json()).toEqual([]);
  await page.goBack();await expect(cards.first()).toContainText('Урок 60');
  expect(new URL(page.url()).searchParams.get('sort')).toBe('price_asc');
  expect(new URL(page.url()).searchParams.get('query')).toBe(label);
});
