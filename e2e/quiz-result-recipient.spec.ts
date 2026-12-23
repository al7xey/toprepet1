import {execFileSync} from 'node:child_process';
import {randomBytes,randomUUID} from 'node:crypto';
import path from 'node:path';
import {test,expect} from '@playwright/test';
import {SIGNUP_TERMS_VERSION} from '../frontend/src/new-design/lib/signup-terms';

test('Тест: без согласия никто ничего не получает; подтверждение раскрывает только выбранное одному адресату',async({browser,page,baseURL})=>{
  const api=process.env.E2E_API_URL,dir=process.env.E2E_JOURNEY_TEST_DIR,loop=/^http:\/\/127\.0\.0\.1:\d+$/;
  test.skip(!dir||!loop.test(api??'')||!loop.test(baseURL??''),'Isolated local data');
  const code=randomUUID(),user=code+'@example.invalid',headers={Origin:baseURL!};
  const res=await page.request.post(api+'/auth/signup',{headers,data:{email:user,password:randomBytes(32).toString('base64url'),role:'student',name:'Ученик стенда',termsVersion:SIGNUP_TERMS_VERSION}});
  expect(res.status()).toBe(201);
  const seed=`import os,json
from django.conf import settings
from django.utils import timezone
from accounts.models import User
from tutors.models import Tutor
from chats.models import Conversation
from learning.models import StudyAttemptRecord
assert settings.PRO_SANDBOX and os.environ['MAIL'].endswith('@example.invalid')
owner=User.objects.get(email=os.environ['MAIL'])
StudyAttemptRecord.objects.create(student=owner,subject_key='math',slug='percent',subject='Математика',title='Проценты',score=9,total=10,wrong_positions=[1],checked_at=timezone.now(),bundled=True)
out=[]
for i in ['Первый','Второй']:
 u=User.objects.create_user(i+os.environ['MAIL'],role='tutor')
 t=Tutor.objects.create(user=u,status='published',name=i)
 out.append(Conversation.objects.create(tutor=t,student=owner).pk)
print(json.dumps(out))`;
  const ids=JSON.parse(execFileSync(path.resolve('.venv/bin/python'),[path.resolve('backend/manage.py'),'shell','-c',seed],{cwd:dir,env:{HOME:process.env.HOME,PATH:process.env.PATH,DEBUG:'1',TOPREPET_LOCAL_AI_PREVIEW:'1',DATABASE_URL:'sqlite:///toprepet-local-preview.sqlite3',MAIL:user},encoding:'utf8'}).trim().split('\n').at(-1)!);
  const msgs=async(id:string)=>(await page.request.get(api+'/conversations/'+id+'/messages')).json();
  await page.goto('/me/account#study-results');await page.getByText('История попыток',{exact:true}).click();
  await page.getByRole('button',{name:'Поделиться результатом'}).click();
  const dlg=page.getByRole('dialog');
  await dlg.getByLabel('Из переписок').selectOption(ids[1]);
  await dlg.getByLabel('Оценка',{exact:true}).uncheck();await dlg.getByLabel('Номера вопросов с ошибками').check();
  await dlg.getByRole('button',{name:'Проверить сообщение'}).click();
  await expect(dlg).toContainText('Второй');await expect(dlg).toContainText('Ошибки в вопросах: 2.');await expect(dlg).not.toContainText('9 из 10');
  expect(await msgs(ids[0])).toHaveLength(0);expect(await msgs(ids[1])).toHaveLength(0);
  await dlg.getByRole('button',{name:'Изменить'}).click();await dlg.getByLabel('Из переписок').selectOption(ids[0]);
  await dlg.getByRole('button',{name:'Проверить сообщение'}).click();await expect(dlg).toContainText('Первый');
  await dlg.getByRole('button',{name:'Отправить преподавателю'}).click();
  await expect(dlg.getByRole('link',{name:'Открыть переписку'})).toBeVisible();
  expect((await msgs(ids[0])).map((m:{text:string})=>m.text)).toEqual(['Тест: Проценты (Математика).\nОшибки в вопросах: 2.']);
  expect(await msgs(ids[1])).toHaveLength(0);
  const guest=await browser.newContext();expect((await guest.request.get(api+'/me/study-attempts')).ok()).toBe(false);await guest.close();
});
