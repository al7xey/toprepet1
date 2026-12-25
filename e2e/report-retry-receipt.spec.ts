import {randomBytes,randomUUID} from 'node:crypto';
import {execFileSync} from 'node:child_process';
import path from 'node:path';
import {expect, test} from '@playwright/test';
import {SIGNUP_TERMS_VERSION} from '../frontend/src/new-design/lib/signup-terms';
import {expectNoHorizontalScroll} from './helpers';

const local=/^http:\/\/127\.0\.0\.1:\d+$/;
for(const width of [320,390,1440]) test(`Explicit retry of committed report receives same ticket · ${width}`,async({page,baseURL,browserName})=>{
  const api=process.env.E2E_API_URL!,dir=process.env.E2E_JOURNEY_TEST_DIR!;
  test.skip(process.env.E2E_JOURNEY_MODE!=='report-retry'||!dir||!local.test(baseURL??'')||!local.test(api??''),'Only dedicated isolated synthetic report fixture');
  await page.setViewportSize({width,height:width===1440?900:844});
  const email=randomUUID()+'@example.invalid',headers={Origin:baseURL!};
  const signup=await page.request.post(api+'/auth/signup',{headers,data:{email,password:randomBytes(32).toString('base64url'),role:'student',name:'Ученик стенда',termsVersion:SIGNUP_TERMS_VERSION}});
  expect(signup.status()).toBe(201);
  const started=await page.request.post(api+'/conversations',{headers,data:{tutorId:'ekaterina-morozova'}});
  expect(started.ok()).toBeTruthy();
  const id=(await started.json()).id as string;
  await page.goto('/me/chats/'+id);
  await page.getByRole('button',{name:'Пожаловаться на диалог',exact:true}).click();
  const dialog=page.getByRole('dialog',{name:'Пожаловаться на диалог'}),reason=dialog.getByLabel('Причина жалобы'),send=dialog.getByRole('button',{name:'Отправить жалобу'});
  await reason.fill('Синтетическое обращение для проверки восстановления ответа');
  if(width!==390)await dialog.getByText('Также заблокировать отправку сообщений',{exact:false}).click();
  let original='',calls=0;
  await page.route(api+'/conversations/'+id+'/report',async route=>{
    if(route.request().method()!=='POST')return route.continue();
    calls++;
    const response=await route.fetch();
    if(calls===1){
      expect(response.status()).toBe(201);
      original=(await response.json()).id;
      // The response becomes unavailable only after the actual transaction commits.
      return route.fulfill({response,status:503,json:{message:'Не удалось получить ответ сервера'}});
    }
    return route.fulfill({response});
  });
  const snapshot=()=>JSON.parse(execFileSync(process.env.E2E_JOURNEY_PYTHON||path.resolve('.venv/bin/python'),[path.resolve('backend/manage.py'),'shell','-c',[
    'import os,json',
    'from django.conf import settings',
    'from django.contrib.auth import get_user_model',
    'from chats.models import ConversationReport,Conversation',
    'from notifications.models import Notification',
    "assert settings._LOCAL_AI_PREVIEW and os.environ['FIXTURE_STUDENT'].endswith('@example.invalid')",
    "student=get_user_model().objects.get(email=os.environ['FIXTURE_STUDENT'])",
    "chat=Conversation.objects.get(student=student,pk=os.environ['FIXTURE_CHAT'])",
    "ids=list(ConversationReport.objects.filter(conversation=chat,reporter=student).values_list('pk',flat=True))",
    "print(json.dumps({'ids':ids,'notices':Notification.objects.filter(title='Жалоба на диалог',link__in=['/admin/chat-reports?id='+i for i in ids]).count(),'blocked':chat.blocked}))"
  ].join('\n')],{cwd:dir,env:{PATH:process.env.PATH,HOME:process.env.HOME,DEBUG:'1',TOPREPET_LOCAL_AI_PREVIEW:'1',DATABASE_URL:'sqlite:///toprepet-local-preview.sqlite3',FIXTURE_STUDENT:email,FIXTURE_CHAT:id}}).toString().trim().split('\n').at(-1)!);
  await send.click();
  await expect(dialog.getByRole('alert')).toBeVisible();
  expect(calls).toBe(1);expect(original).not.toBe('');
  await expect(reason).toHaveValue('Синтетическое обращение для проверки восстановления ответа');
  expect(snapshot()).toEqual({ids:[original],notices:1,blocked:width!==390});
  const proof=process.env.REPORT_RETRY_PROOF;
  if(proof) await page.screenshot({path:`${proof}/error-${width}-${browserName}.png`,animations:'disabled'});
  await send.click();
  const receipt=page.getByRole('dialog',{name:'Жалоба отправлена'});
  await expect(receipt).toBeVisible();
  if(proof) await page.screenshot({path:`${proof}/receipt-${width}-${browserName}.png`,animations:'disabled'});
  await expect(receipt.locator('.p-report-receipt > b')).toHaveText(original);
  expect(calls).toBe(2);expect(snapshot()).toEqual({ids:[original],notices:1,blocked:width!==390});
  await receipt.getByRole('button',{name:'Готово'}).click();
  await expectNoHorizontalScroll(page);
});
