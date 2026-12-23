import {randomBytes, randomUUID} from 'node:crypto';
import {execFileSync} from 'node:child_process';
import path from 'node:path';
import {expect, test} from '@playwright/test';
import {SIGNUP_TERMS_VERSION} from '../frontend/src/new-design/lib/signup-terms';

test('Личное суточное напоминание открывает нужный диалог преподавателя', async ({page,baseURL})=>{
  const dir=process.env.E2E_REMINDER_TEST_DIR, api=process.env.E2E_API_URL;
  const local=/^http:\/\/127\.0\.0\.1:\d+$/;
  test.skip(!dir || !local.test(baseURL??'') || !local.test(api??''),'Private disposable fixture only');
  const email=randomUUID()+'@example.invalid';
  const entry=await page.request.post(api+'/auth/signup',{headers:{Origin:baseURL!},data:{email,password:randomBytes(32).toString('base64url'),name:'Проверочный преподаватель',role:'tutor',termsVersion:SIGNUP_TERMS_VERSION}});
  expect(entry.status()).toBe(201);
  // Only the brand-new teacher and their synthetic pupil can be inserted here.
  const command=[
    'import os; from uuid import uuid4; from datetime import timedelta; from django.utils import timezone',
    'from django.contrib.auth import get_user_model; from django.conf import settings; from chats.models import Conversation',
    'from chats.reminders import remind_unanswered; from tutors.models import Tutor',
    "assert settings._LOCAL_AI_PREVIEW and os.environ['FIXTURE_TUTOR'].endswith('@example.invalid')",
    "teacher=get_user_model().objects.get(email=os.environ['FIXTURE_TUTOR']); tutor=Tutor.objects.get(user=teacher)",
    "pupil=get_user_model().objects.create_user(str(uuid4())+'@example.invalid',name='Учебный ученик',role='student')",
    'now=timezone.now(); chat=Conversation.objects.create(tutor=tutor,student=pupil,first_sent_at=now-timedelta(hours=24))',
    "chat.messages.create(author=pupil,text='Реальное содержание не дублируется в уведомлениях'); assert remind_unanswered(now)==1; assert remind_unanswered(now)==0",
  ].join('; ');
  execFileSync(path.resolve('.venv/bin/python'),[path.resolve('backend/manage.py'),'shell','-c',command],{cwd:dir,env:{PATH:process.env.PATH,HOME:process.env.HOME,DEBUG:'1',TOPREPET_LOCAL_AI_PREVIEW:'1',DATABASE_URL:'sqlite:///toprepet-local-preview.sqlite3',FIXTURE_TUTOR:email}});
  await page.goto('/tutor/notifications');
  const row=page.getByRole('link',{name:/Ученик ждёт ответа/});
  await expect(row).toHaveCount(1);
  await expect(row).not.toContainText('Реальное содержание');
  await row.click();
  await expect(page).toHaveURL(/\/tutor\/chats\/[^/?]+/);
  await expect(page.locator('.tg-thread')).toContainText('Реальное содержание не дублируется в уведомлениях');
});
