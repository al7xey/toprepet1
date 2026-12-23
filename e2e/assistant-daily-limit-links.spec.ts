import { execFileSync } from 'node:child_process';
import { randomBytes, randomUUID } from 'node:crypto';
import path from 'node:path';
import { expect, test } from '@playwright/test';
import { SIGNUP_TERMS_VERSION } from '../frontend/src/new-design/lib/signup-terms';

test('После десятого ответа видны дата сброса, тесты и обычные переписки', async ({page, baseURL}) => {
  const api=process.env.E2E_API_URL, dir=process.env.E2E_JOURNEY_TEST_DIR, loop=/^http:\/\/127\.0\.0\.1:\d+$/;
  test.skip(!dir || !loop.test(baseURL??'') || !loop.test(api??''),'Только свежая локальная БД');
  const email=randomUUID()+'@example.invalid', headers={Origin:baseURL!};
  const signup=await page.request.post(api+'/auth/signup',{headers,data:{email,password:randomBytes(32).toString('base64url'),role:'student',termsVersion:SIGNUP_TERMS_VERSION,name:'Ученик теста'}});
  expect(signup.status()).toBe(201);
  const manage=(script:string)=>execFileSync(path.resolve('.venv/bin/python'),[path.resolve('backend/manage.py'),'shell','-c',script],{cwd:dir,env:{PATH:process.env.PATH,HOME:process.env.HOME,DEBUG:'1',TOPREPET_LOCAL_AI_PREVIEW:'1',DATABASE_URL:'sqlite:///toprepet-local-preview.sqlite3',MAIL:email},encoding:'utf8'}).trim().split('\n').at(-1)!;
  const reset=manage(`import os
from django.conf import settings
from django.utils import timezone
from accounts.models import User
from assistant.quota import successful_answers
from assistant.answer_window import next_answer_label
assert settings._LOCAL_AI_PREVIEW
u=User.objects.get(email=os.environ['MAIL'])
now=timezone.now()
for _ in range(10): successful_answers(u.pk, now, record=True)
print(next_answer_label(now,u.timezone))`);
  await page.goto('/me/chats/assistant');
  const field=page.getByRole('textbox',{name:'Сообщение ИИ-помощнику'});await field.fill('Как вычислить площадь треугольника?');
  await page.getByRole('button',{name:'Отправить',exact:true}).click();
  await expect(page.getByText('Сегодня получено 10 ответов.',{exact:false})).toContainText(reset);
  const choices=page.getByRole('navigation',{name:'Пока ответы ИИ недоступны'});
  await expect(choices.getByRole('link',{name:'К перепискам'})).toHaveAttribute('href','/me/chats');
  await choices.getByRole('link',{name:'К тестам'}).click();await expect(page).toHaveURL(/\/learn\/?$/);
  await page.goto('/me/chats');await expect(page.getByRole('main')).toBeVisible();await expect(page).toHaveURL(/\/me\/chats\/?$/);
  expect(manage("import os;from assistant.models import AssistantMessage;print(AssistantMessage.objects.filter(thread__user__email=os.environ['MAIL'],role='user').count())")).toBe('0');
});
