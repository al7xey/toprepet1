import {execFileSync} from 'node:child_process';
import {randomBytes,randomUUID} from 'node:crypto';
import path from 'node:path';
import {expect,test} from '@playwright/test';

test('Гость пишет преподавателю, проходит настоящую локальную проверку почты; без решения сообщение не отправится',async({page,baseURL})=>{
 const api=process.env.E2E_API_URL,dir=process.env.E2E_JOURNEY_TEST_DIR,loop=/^http:\/\/127\.0\.0\.1:\d+$/;
 test.skip(!dir||!loop.test(baseURL??'')||!loop.test(api??''),'Только синтетические локальные аккаунты');
 const mail=randomUUID()+'@example.invalid',password=randomBytes(32).toString('base64url');
 const env={PATH:process.env.PATH,HOME:process.env.HOME,DEBUG:'1',TOPREPET_LOCAL_AI_PREVIEW:'1',DATABASE_URL:'sqlite:///toprepet-local-preview.sqlite3',MAIL:mail};
 const manage=(script:string)=>execFileSync(path.resolve('.venv/bin/python'),[path.resolve('backend/manage.py'),'shell','-c',script],{cwd:dir,env,encoding:'utf8'}).trim().split('\n').at(-1)!;
 const id=manage(`import os
from django.conf import settings
from accounts.models import User
from tutors.models import Tutor
assert settings._LOCAL_AI_PREVIEW
u=User.objects.create_user('t'+os.environ['MAIL'],role='tutor');print(Tutor.objects.create(user=u,name='Преподаватель черновика',subjects=['Физика'],status='published',durations=[60],price=800).pk)`);
 const counts=()=>manage("import os;from chats.models import Conversation,Message;print(Conversation.objects.filter(student__email=os.environ['MAIL']).count(),Message.objects.filter(conversation__student__email=os.environ['MAIL']).count())");
 await page.goto('/teachers/'+id+'/');await page.getByRole('button',{name:'Написать',exact:true}).click();
 const draft='Хочу обсудить законы Ньютона перед контрольной.';
 await page.getByLabel('Ваше сообщение').fill(draft);expect(counts()).toBe('0 0');
 await page.getByRole('button',{name:'Войти и продолжить'}).click();
 await page.getByRole('link',{name:'Зарегистрироваться',exact:true}).click();
 await page.getByLabel('Имя',{exact:true}).fill('Ученик примера');
 await page.getByLabel('Почта',{exact:true}).fill(mail);
 await page.getByLabel('Пароль',{exact:true}).fill(password);await page.getByLabel('Повторите пароль',{exact:true}).fill(password);
 await page.getByText('Принимаю правила регистрации').click();
 await page.getByRole('button',{name:'Создать аккаунт',exact:true}).click();
 await expect(page.getByRole('heading',{name:'Проверьте почту'})).toBeVisible();
 expect(decodeURIComponent(page.url())).not.toContain(draft);expect(counts()).toBe('0 0');
 await page.reload();
 // This endpoint exists only on the loopback-only disposable contract server with an in-memory outbox.
 const captured=await page.request.get(api+'/_test/email-token?'+new URLSearchParams({email:mail,kind:'verify'}));
 expect(captured.status()).toBe(200);
 await page.getByLabel('Код из письма').fill((await captured.json()).token);
 await page.getByRole('button',{name:'Подтвердить почту'}).click();
 await expect(page.getByRole('heading',{name:'Преподаватель черновика'})).toBeVisible();
 await expect(page.getByLabel('Ваше сообщение')).toHaveValue(draft);expect(counts()).toBe('0 0');
 const revised=draft+' Удобны выходные.';await page.getByLabel('Ваше сообщение').fill(revised);
 await page.reload();await expect(page.getByLabel('Ваше сообщение')).toHaveValue(revised);expect(counts()).toBe('0 0');
 await page.getByRole('button',{name:'Отправить сообщение'}).click();await expect(page).toHaveURL(/\/me\/chats\/(?!new)[^/?]+/);
 await expect(page.getByText(revised,{exact:true}).last()).toBeVisible();await page.reload();
 await expect(page.getByText(revised,{exact:true}).last()).toBeVisible();expect(counts()).toBe('1 1');
});
