import {randomBytes,randomUUID} from 'node:crypto';
import {expect,test} from '@playwright/test';
import {execFileSync} from 'node:child_process';
import path from 'node:path';
import {SIGNUP_TERMS_VERSION} from '../frontend/src/new-design/lib/signup-terms';

for(const published of [false,true]) test('Pro: '+(published?'одобренная анкета':'анкета до одобрения')+' при открытых и приостановленных продажах',async({page,baseURL})=>{
  const dir=process.env.E2E_JOURNEY_TEST_DIR, api=process.env.E2E_API_URL;
  const local=/^http:\/\/127\.0\.0\.1:\d+$/;
  test.skip(!dir||!local.test(api??'')||!local.test(baseURL??''),'Только отдельная локальная база.');
  const email=randomUUID()+'@example.invalid', paused=process.env.E2E_JOURNEY_MODE==='pro-sales-paused';
  expect((await page.request.post(api+'/auth/signup',{headers:{Origin:baseURL!},data:{role:'tutor',email,password:randomBytes(32).toString('base64url'),name:'Учебный профиль',termsVersion:SIGNUP_TERMS_VERSION}})).status()).toBe(201);
  if(published) execFileSync(path.resolve('.venv/bin/python'),[path.resolve('backend/manage.py'),'shell','-c',
    "import os;from django.conf import settings;from tutors.models import Tutor;assert settings._LOCAL_AI_PREVIEW and os.environ['FIXTURE_EMAIL'].endswith('@example.invalid');Tutor.objects.filter(user__email=os.environ['FIXTURE_EMAIL']).update(status='published')"],
    {cwd:dir,env:{PATH:process.env.PATH,HOME:process.env.HOME,DEBUG:'1',TOPREPET_LOCAL_AI_PREVIEW:'1',DATABASE_URL:'sqlite:///toprepet-local-preview.sqlite3',FIXTURE_EMAIL:email}});
  await page.goto('/checkout?product=pro&from=requests&view=mine&digest=latest');
  const checkout=page.getByRole('region',{name:'Заказ на тестовом стенде'});
  await expect(checkout).toBeVisible();
  const buy=checkout.getByRole('button',{name:'Тестовая покупка · 499 ₽'});
  if(!published||paused) await expect(buy).toHaveCount(0); else await expect(buy).toBeVisible();
  const pausedNotice=checkout.getByText('Новые покупки приостановлены. Выданный доступ сохраняется.');
  if(paused) await expect(pausedNotice).toBeVisible(); else await expect(pausedNotice).toHaveCount(0);
  const profile=page.getByRole('link',{name:'Моя анкета',exact:true});
  if(!published) await expect(profile).toHaveAttribute('href','/tutor/profile');
  await page.getByRole('link',{name:'Доступ и история заказов'}).click();
  await expect(page.getByRole('region',{name:'История заказов'}).getByText('Заказов пока нет.')).toBeVisible();
  const back=page.getByRole('link',{name:'К заявкам',exact:true});
  await expect(back).toHaveAttribute('href','/tutor/requests?view=mine&digest=latest');
  if(!published){
    await expect(profile).toBeVisible(); await profile.click();await expect(page).toHaveURL(/\/tutor\/profile\/?$/);
  } else {
    await back.click();await expect(page).toHaveURL(/\/tutor\/requests\?view=mine&digest=latest$/);
  }
});
