import {randomBytes, randomUUID} from 'node:crypto';
import {execFileSync} from 'node:child_process';
import path from 'node:path';
import {expect,test} from '@playwright/test';
import {SIGNUP_TERMS_VERSION} from '../frontend/src/new-design/lib/signup-terms';

test('Преподаватель выбирает дату, проверяет спрос, а набор и покупка остаются выключены',async({page,baseURL})=>{
  const dir=process.env.E2E_RETURN_TEST_DIR,api=process.env.E2E_API_URL;
  const local=/^http:\/\/127\.0\.0\.1:\d+$/;
  test.skip(!dir || !local.test(baseURL??'') || !local.test(api??''),'Private disposable fixture only');
  const email=randomUUID()+'@example.invalid';
  expect((await page.request.post(api+'/auth/signup',{headers:{Origin:baseURL!},data:{email,password:randomBytes(32).toString('base64url'),role:'tutor',name:'Учебная анкета',termsVersion:SIGNUP_TERMS_VERSION}})).status()).toBe(201);
  const setup=(code:string)=>execFileSync(path.resolve('.venv/bin/python'),[path.resolve('backend/manage.py'),'shell','-c',[
    'import os; from django.conf import settings; from django.utils import timezone; from datetime import timedelta',
    'from tutors.models import Tutor; from payments.models import ProAccess,ProReceipt; from tutors.return_reminders import process_return_reminders',
    "assert settings._LOCAL_AI_PREVIEW and os.environ['FIXTURE_TUTOR'].endswith('@example.invalid'); t=Tutor.objects.get(user__email=os.environ['FIXTURE_TUTOR'])",
    code,
  ].join('; ')],{cwd:dir,env:{PATH:process.env.PATH,HOME:process.env.HOME,DEBUG:'1',TOPREPET_LOCAL_AI_PREVIEW:'1',DATABASE_URL:'sqlite:///toprepet-local-preview.sqlite3',FIXTURE_TUTOR:email}});
  setup("t.status='published'; t.subjects=['Физика']; t.save(update_fields=['status','subjects'])");
  await page.goto('/tutor/finance');
  await page.getByRole('button',{name:'Набор закрыт'}).click();
  const date=page.getByLabel('Напомнить о наборе (МСК)');
  await expect(date).toBeVisible();
  await date.fill('2000-01-01');
  await expect(page.getByText('Выберите будущую дату по Москве.')).toBeVisible();
  await expect(page.getByRole('button',{name:'Сохранить дату'})).toBeDisabled();
  const future=new Date(Date.now()+7*86400_000).toISOString().slice(0,10);
  await date.fill(future);
  await page.getByRole('button',{name:'Сохранить дату'}).click();
  await expect(page.getByRole('button',{name:'Не напоминать'})).toBeVisible();
  await page.reload();
  await expect(date).toHaveValue(future);
  await page.getByRole('button',{name:'Не напоминать'}).click();
  await expect(page.getByRole('button',{name:'Не напоминать'})).toHaveCount(0);
  await date.fill(future);
  await page.getByRole('button',{name:'Сохранить дату'}).click();
  await expect(page.getByRole('button',{name:'Не напоминать'})).toBeVisible();
  setup("assert ProAccess.objects.filter(tutor=t,return_on__isnull=False).update(return_on=timezone.now().date()-timedelta(days=1))==1; assert process_return_reminders(timezone.now())==1 and not ProReceipt.objects.filter(access__tutor=t).exists()");
  await page.goto('/tutor/notifications');
  await page.getByRole('link',{name:/Проверить набор учеников/}).click();
  await expect(page.getByRole('region',{name:'Возврат к набору'})).toContainText('Заявок в вашей ленте: 0. Осталось дней Pro: 0.');
  await expect(page.getByRole('button',{name:'Набор закрыт'})).toHaveAttribute('aria-pressed','true');
});
