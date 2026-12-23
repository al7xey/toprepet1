import { execFileSync } from 'node:child_process';
import path from 'node:path';
import { randomBytes, randomUUID } from 'node:crypto';
import { expect,test } from '@playwright/test';
import { SIGNUP_TERMS_VERSION } from '../frontend/src/new-design/lib/signup-terms';

test('a missed diagnostics question returns as a different practice example',async({page,baseURL})=>{
  const api=process.env.E2E_API_URL, dir=process.env.E2E_PRACTICE_TEST_DIR;
  const local=/^http:\/\/127\.0\.0\.1:\d+$/;
  test.skip(!local.test(api??'') || !local.test(baseURL??'') || !dir,'Disposable local time-shift fixture only');
  const email=randomUUID()+'@example.invalid', headers={Origin:baseURL!};
  expect((await page.request.post(api+'/auth/signup',{headers,data:{email,password:randomBytes(32).toString('base64url'),name:'Ученик',role:'student',termsVersion:SIGNUP_TERMS_VERSION}})).status()).toBe(201);
  expect((await page.request.post(api+'/me/onboarding',{headers,data:{forWhom:'Для себя',subjects:['Математика'],goal:'Экзамен'}})).ok()).toBe(true);
  await page.goto('/me/account');
  const region=page.getByRole('region',{name:'Персональная подготовка'});
  await region.getByRole('button',{name:/Попробовать Плюс бесплатно/}).click();
  await region.getByLabel('Что хотите освоить?').selectOption('math/percent');
  await expect(region.getByText('Сколько составляют 20% от 150?',{exact:true})).toBeVisible();
  await region.getByRole('button',{name:'Пропустить',exact:true}).click();
  await expect(region.getByText(/Пропуски 1/)).toBeVisible();
  // Move only this fresh synthetic student's one due reminder, never the clock for other users.
  const env={PATH:process.env.PATH,HOME:process.env.HOME,DEBUG:'1',TOPREPET_LOCAL_AI_PREVIEW:'1',DATABASE_URL:'sqlite:///toprepet-local-preview.sqlite3',FIXTURE_STUDENT:email};
  const command="import os; from django.conf import settings; from django.utils import timezone; from learning.models import PracticeAnswer; assert settings._LOCAL_AI_PREVIEW; qs=PracticeAnswer.objects.filter(plan__student__email=os.environ['FIXTURE_STUDENT'],outcome='skipped'); assert qs.count()==1; qs.update(repeat_at=timezone.now())";
  execFileSync(path.resolve('.venv/bin/python'),[path.resolve('backend/manage.py'),'shell','-c',command],{cwd:dir,env});
  await page.reload();
  await expect(region.getByText(/Новый пример по теме/)).toBeVisible();
  await expect(region.getByText('Сколько составляют 15% от 260?',{exact:true})).toBeVisible();
  await region.getByRole('button',{name:'39',exact:true}).click();
  await expect(region.locator('output')).toContainText('Верно');
  await expect(region.getByText(/Верно с первого раза 0 · Ошибки 0 · Пропуски 0/)).toBeVisible();
});
