import { randomBytes,randomUUID } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import path from 'node:path';
import { test,expect } from '@playwright/test';
import { SIGNUP_TERMS_VERSION } from '../frontend/src/new-design/lib/signup-terms';

test('Остановка новых продаж Плюса не скрывает уже выданную практику и не выключает заказы Pro',async({page,browser,baseURL})=>{
  const dir=process.env.E2E_JOURNEY_TEST_DIR,api=process.env.E2E_API_URL;
  test.skip(!dir||!/^http:\/\/127\.0\.0\.1:\d+$/.test(api??'')||!/^http:\/\/127\.0\.0\.1:\d+$/.test(baseURL??''),'Локальный отдельный стенд');
  for(const role of ['student','tutor'] as const){
    const ctx=await browser.newContext({baseURL,viewport:page.viewportSize()??undefined,hasTouch:(page.viewportSize()?.width??999)<500});
    const p=await ctx.newPage();const email=randomUUID()+'@example.invalid';
    expect((await p.request.post(api+'/auth/signup',{headers:{Origin:baseURL!},data:{email,role,password:randomBytes(32).toString('base64url'),name:'Учебный профиль',termsVersion:SIGNUP_TERMS_VERSION}})).status()).toBe(201);
    const seed=role==='student'?"from learning.models import PracticePlan;from datetime import timedelta;from django.utils import timezone;PracticePlan.objects.create(student=u,paid_end=timezone.now()+timedelta(days=4))":"from tutors.models import Tutor;Tutor.objects.filter(user=u).update(status='published')";
    execFileSync(path.resolve('.venv/bin/python'),[path.resolve('backend/manage.py'),'shell','-c',"import os;from django.conf import settings;from accounts.models import User;assert settings.PRO_SANDBOX and os.environ['FIXTURE_EMAIL'].endswith('@example.invalid');u=User.objects.get(email=os.environ['FIXTURE_EMAIL']);"+seed],
      {cwd:dir,env:{PATH:process.env.PATH,HOME:process.env.HOME,DEBUG:'1',TOPREPET_LOCAL_AI_PREVIEW:'1',DATABASE_URL:'sqlite:///toprepet-local-preview.sqlite3',FIXTURE_EMAIL:email}});
    if(role==='student'){
      await p.goto('/me/account');
      await expect(p.getByRole('heading',{name:'Продолжить подготовку'})).toBeVisible();
      await p.getByLabel('Что хотите освоить?').selectOption({index:1});
      await expect(p.getByText(/Новые задания/)).toBeVisible();
      await p.locator('summary').filter({hasText:'Условия Плюса и настройки'}).click();
      await expect(p.getByText('Новые покупки приостановлены. Выданный доступ сохраняется.')).toBeVisible();
      await expect(p.getByRole('button',{name:'Тестовая покупка · 199 ₽'})).toHaveCount(0);
    }else{
      await p.goto('/tutor/finance');
      await p.getByRole('button',{name:'Тестовая покупка · 490 ₽'}).click();
      await expect(p.getByText('Заказ ожидает подтверждения. Доступ пока не изменился.')).toBeVisible();
    }
    await ctx.close();
  }
});
