import {randomBytes, randomUUID} from 'node:crypto';
import {execFileSync} from 'node:child_process';
import path from 'node:path';
import {expect,test} from '@playwright/test';
import {SIGNUP_TERMS_VERSION} from '../frontend/src/new-design/lib/signup-terms';

test('Бесплатный поиск: два условия, одно совпадение и одна добровольная сводка',async({page,baseURL})=>{
  const dir=process.env.E2E_DIGEST_TEST_DIR,api=process.env.E2E_API_URL;
  const local=/^http:\/\/127\.0\.0\.1:\d+$/;
  test.skip(!dir || !local.test(baseURL??'') || !local.test(api??''),'Private disposable fixture only');
  const email=randomUUID()+'@example.invalid';
  expect((await page.request.post(api+'/auth/signup',{headers:{Origin:baseURL!},data:{email,password:randomBytes(32).toString('base64url'),role:'tutor',name:'Учебный преподаватель',termsVersion:SIGNUP_TERMS_VERSION}})).status()).toBe(201);
  const setup=(code:string)=>execFileSync(path.resolve('.venv/bin/python'),[path.resolve('backend/manage.py'),'shell','-c',[
    'import os; from uuid import uuid4; from datetime import timedelta; from django.conf import settings; from django.utils import timezone; from django.contrib.auth import get_user_model',
    'from tutors.models import Tutor; from payments.models import ProAccess; from requests_board.models import StudyRequest; from requests_board.saved_search import process_digests',
    "assert settings._LOCAL_AI_PREVIEW and os.environ['FIXTURE_TUTOR'].endswith('@example.invalid'); t=Tutor.objects.get(user__email=os.environ['FIXTURE_TUTOR'])",
    code,
  ].join('; ')],{cwd:dir,env:{PATH:process.env.PATH,HOME:process.env.HOME,DEBUG:'1',TOPREPET_LOCAL_AI_PREVIEW:'1',DATABASE_URL:'sqlite:///toprepet-local-preview.sqlite3',FIXTURE_TUTOR:email}});
  // Give each test a different subject so that two isolated teachers cannot receive the same synthetic demand.
  const subject='Пробный предмет '+email.slice(0,8);
  setup("t.subjects=['Пробный предмет '+os.environ['FIXTURE_TUTOR'][:8]]; t.save(update_fields=['subjects'])");
  await page.goto('/tutor/requests');
  await page.getByText('Сохранённые поиски',{exact:true}).click();
  const panel=page.locator('details').filter({has:page.getByText('Сохранённые поиски',{exact:true})});
  const daily=panel.getByLabel('Ежедневная сводка в уведомлениях');
  await expect(daily).not.toBeChecked();
  await expect(daily.locator('..')).toHaveClass(/trk-check/);
  for(const field of ['Предмет поиска','Длительность занятия']) await expect(panel.getByLabel(field).locator('..')).toHaveClass(/trk-select/);
  await expect(panel.getByLabel('Бюджет ученика от, ₽').locator('..')).toHaveClass(/trk-input-box/);
  await panel.getByLabel('Предмет поиска').selectOption(subject);
  await panel.getByRole('button',{name:'Сохранить поиск',exact:true}).click();
  await expect(panel.getByRole('button',{name:/Удалить поиск:/})).toHaveCount(1);
  await panel.getByLabel('Бюджет ученика от, ₽').fill('800');
  await panel.getByLabel('Длительность занятия').selectOption('60');
  await panel.getByRole('button',{name:'Сохранить поиск',exact:true}).click();
  await expect(panel.getByRole('button',{name:/Удалить поиск:/})).toHaveCount(2);
  const [consent] = await Promise.all([page.waitForResponse(r=>r.request().method()==='POST' && r.url()===api+'/tutor/saved-searches'),daily.locator("..").click()]);
  expect((await consent.json()).digestEnabled).toBe(true);
  await expect(daily).toBeChecked();
  setup("assert not ProAccess.objects.filter(tutor=t).exists(); now=timezone.now(); student=get_user_model().objects.create_user(str(uuid4())+'@example.invalid',role='student'); study=StudyRequest.objects.create(student=student,subject=t.subjects[0],goal='Занятие',budget_max=1000,budget_duration_min=60,expires_at=now+timedelta(days=3)); when=now if now.hour>=7 and now.hour<21 else (now+timedelta(hours=12)); assert process_digests(when)==1; assert process_digests(when)==0");
  await page.goto('/tutor/notifications');
  await page.getByRole('link',{name:/Новые заявки по вашим поискам/}).click();
  await expect(page.getByRole('heading',{name:'Последняя сводка: 1'})).toBeVisible();
  await expect(page.locator('details').getByRole('link',{name:subject,exact:true})).toHaveCount(1);
  const [withdrawn] = await Promise.all([page.waitForResponse(r=>r.request().method()==='POST' && r.url()===api+'/tutor/saved-searches'),page.getByLabel('Ежедневная сводка в уведомлениях').locator('..').click()]);
  expect((await withdrawn.json()).digestEnabled).toBe(false);
  await expect(page.getByLabel('Ежедневная сводка в уведомлениях')).not.toBeChecked();
});
