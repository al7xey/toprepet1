import {randomUUID,randomBytes} from 'node:crypto';
import {execFileSync} from 'node:child_process';
import path from 'node:path';
import {test,expect} from '@playwright/test';
import {SIGNUP_TERMS_VERSION} from '../frontend/src/new-design/lib/signup-terms';
import {correctChoices,fillQuiz,percentages,quizSubmit} from './study-answers';

test('Репетитор рекомендует гостю тест, но не становится автором и не видит ответы',async({page,browser,baseURL,isMobile})=>{
  const dir=process.env.E2E_JOURNEY_TEST_DIR,api=process.env.E2E_API_URL,loop=/^http:\/\/127\.0\.0\.1:\d+$/;
  test.skip(!dir||!loop.test(api??'')||!loop.test(baseURL??''),'Только отдельная локальная БД');
  const email=randomUUID()+'@example.invalid';
  expect((await page.request.post(api+'/auth/signup',{headers:{Origin:baseURL!},data:{role:'tutor',email,password:randomBytes(32).toString('base64url'),name:'Учебный репетитор',termsVersion:SIGNUP_TERMS_VERSION}})).status()).toBe(201);
  const manage=(source:string)=>execFileSync(path.resolve('.venv/bin/python'),[path.resolve('backend/manage.py'),'shell','-c',
    "from django.conf import settings;import os;from tutors.models import Tutor;assert settings.PRO_SANDBOX and os.environ['FIXTURE_EMAIL'].endswith('@example.invalid');t=Tutor.objects.get(user__email=os.environ['FIXTURE_EMAIL']);"+source],
    {cwd:dir,env:{PATH:process.env.PATH,HOME:process.env.HOME,DEBUG:'1',TOPREPET_LOCAL_AI_PREVIEW:'1',DATABASE_URL:'sqlite:///toprepet-local-preview.sqlite3',FIXTURE_EMAIL:email},encoding:'utf8'});
  const name='Учебный рекомендатель '+email.slice(0,4);
  const id=manage("t.status='published';t.name='Учебный рекомендатель '+os.environ['FIXTURE_EMAIL'][:4];t.save();print(t.pk)").trim().split('\n').at(-1);
  await page.goto('/learn/math/percent?practice=library');
  await page.getByRole('button',{name:'Рекомендовать тест'}).click();
  const link=page.getByRole('textbox',{name:'Ссылка для ученика'});await expect(link).toBeVisible();const url=await link.inputValue();
  expect(new URL(url).origin).toBe(baseURL);expect(new URL(url).searchParams.get('recommendation')).toMatch(/^qr-[a-f0-9]{32}$/);
  const visitor=await browser.newContext({baseURL,viewport:page.viewportSize()??undefined,isMobile,hasTouch:isMobile}),guest=await visitor.newPage();
  const results:string[]=[];guest.on('request',r=>{if(r.method()==='POST'&&r.url().includes('/study-results'))results.push(r.url());});
  await guest.goto(url);await expect(guest.getByText('Рекомендовал преподаватель:',{exact:false})).toHaveCount(0);
  await fillQuiz(guest,percentages.quiz,correctChoices(percentages.quiz));await quizSubmit(guest).click();
  await expect(guest.getByRole('heading',{name:'Результат теста'})).toBeVisible();
  await expect(guest.getByText('Рекомендовал преподаватель: '+name,{exact:true})).toBeVisible();
  await expect(guest.getByRole('link',{name:'Анкета преподавателя',exact:true})).toHaveAttribute('href','/teachers/'+id);
  await expect(guest.getByRole('link',{name:'Все репетиторы',exact:true}).first()).toHaveAttribute('href','/teachers');
  await expect(guest.getByText('Автор: '+name,{exact:true})).toHaveCount(0);
  expect(results).toEqual([]);expect((await page.request.get(api+'/me/study-results')).status()).toBe(403);
  manage("t.owner_paused=True;t.save(update_fields=['owner_paused'])");
  await guest.reload();await expect(guest.getByRole('heading',{name:'Результат теста'})).toBeVisible();
  await expect(guest.getByRole('link',{name:'Анкета преподавателя',exact:true})).toHaveCount(0);
  await expect(guest.getByRole('link',{name:'Все репетиторы',exact:true}).first()).toBeVisible();await visitor.close();
});
