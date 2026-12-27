import {randomBytes,randomUUID} from 'node:crypto';
import {execFileSync} from 'node:child_process';
import path from 'node:path';
import {expect, test, type Route} from '@playwright/test';
import {SIGNUP_TERMS_VERSION} from '../frontend/src/new-design/lib/signup-terms';
import {expectNoHorizontalScroll} from './helpers';

test('Активная заявка после окончания Plus выбирается в разделе заявок', async ({page,baseURL},info)=>{
  const stage=process.env.E2E_JOURNEY_TEST_DIR, api=process.env.E2E_API_URL;
  const local=/^http:\/\/127\.0\.0\.1:\d+$/;
  test.skip(!stage||!local.test(baseURL??'')||!local.test(api??''),'Только отдельная синтетическая БД, без оплаты');
  const email=randomUUID()+'@example.invalid',headers={Origin:baseURL!};
  const signup=await page.request.post(api+'/auth/signup',{headers,data:{role:'student',email,password:randomBytes(32).toString('base64url'),name:'Ученик стенда',termsVersion:SIGNUP_TERMS_VERSION}});
  expect(signup.status()).toBe(201);
  expect((await page.request.post(api+'/me/practice',{headers,data:{action:'trial',revision:0}})).status()).toBe(200);
  const post=async(subject:string,description:string)=>{
    const r=await page.request.post(api+'/requests',{headers,data:{subject,description,goal:'Экзамен',level:'9 класс'}});expect(r.status()).toBe(201);return (await r.json()).id as string;
  };
  const first=await post('Математика','Подготовка по математике, первый синтетический пример');
  const second=await post('Английский язык','Подготовка по английскому языку, второй синтетический пример');
  expect((await page.request.post(api+'/me/practice',{headers,data:{action:'prefer',revision:1,request:first}})).ok()).toBe(true);
  await page.goto('/me/account');await page.getByRole('link',{name:'Мои заявки',exact:true}).click();
  const paidSelector=page.getByLabel('Какую заявку оставить после окончания Plus?');
  await expect(paidSelector).toHaveValue(first);
  execFileSync(process.env.E2E_JOURNEY_PYTHON??path.resolve('.venv/bin/python'),[path.resolve('backend/manage.py'),'shell','-v0','-c',"import os;from django.conf import settings;from django.utils import timezone;from learning.models import PracticePlan;assert settings._LOCAL_AI_PREVIEW and os.environ['FIXTURE_EMAIL'].endswith('@example.invalid');assert PracticePlan.objects.filter(student__email=os.environ['FIXTURE_EMAIL']).update(trial_end=timezone.now())==1"],{cwd:stage,env:{PATH:process.env.PATH,HOME:process.env.HOME,DEBUG:'1',TOPREPET_LOCAL_AI_PREVIEW:'1',DATABASE_URL:'sqlite:///toprepet-local-preview.sqlite3',FIXTURE_EMAIL:email}});
  await page.reload();
  const paused=page.getByRole('article').filter({has:page.getByRole('heading',{name:'Английский язык'})});
  await expect(paused.getByText('Приостановлена',{exact:true})).toBeVisible();
  await paused.getByRole('link',{name:'Открыть заявку'}).click();
  await page.getByRole('link',{name:'Выбрать заявку'}).click();
  const field=page.getByLabel('Активная заявка',{exact:true});
  await expect(page).toHaveURL(/\/me\/requests(?:[?#]|$)/);
  await expect(field).toHaveValue(first);
  await expect(field).toBeInViewport();
  await expect(page.getByRole('tab',{name:'Текущие'})).toHaveAttribute('aria-selected','true');
  await expect(page.getByRole('article').filter({has:page.getByRole('heading',{name:'Математика'})})).toBeVisible();
  if(info.project.name==='chromium'&&process.env.REQUEST_CHOICE_CAPTURE){
    await expect.poll(async()=>page.getByRole('tablist').evaluate(host=>{
      const pill=host.querySelector('.trk-seg-pill'), selected=host.querySelector('[aria-selected=true]');
      if(!pill||!selected)return Infinity;
      return Math.abs(pill.getBoundingClientRect().left-selected.getBoundingClientRect().left);
    })).toBeLessThan(6);
    await page.screenshot({path:process.env.REQUEST_CHOICE_CAPTURE,animations:'disabled'});
  }
  // A transient failure must leave the active request unchanged, and retry
  // is a read of the server state, not a second write.
  let attempts=0, wirePosts=0;
  page.on('request',req=>{if(req.method()==='POST'&&req.url()===api+'/me/practice')wirePosts++;});
  const intercept = (route: Route) => {
    if(route.request().method()==='POST'&&++attempts===1)return route.abort('failed');
    return route.continue();
  };
  await page.route(api+'/me/practice',intercept);
  await field.selectOption(second);
  const retry=page.getByRole('button',{name:'Обновить выбор'});
  await expect(retry).toBeVisible();
  expect((await (await page.request.get(api+'/requests/'+first)).json()).status).toBe('open');
  await retry.click();
  await expect(field).toHaveValue(first);
  expect(attempts).toBe(1);
  await field.selectOption(second);
  await expect(field).toHaveValue(second);
  await expect.poll(async()=> (await (await page.request.get(api+'/requests/'+second)).json()).status).toBe('open');
  await expect.poll(async()=> (await (await page.request.get(api+'/requests/'+first)).json()).status).toBe('paused');
  await expect(page.getByRole('article').filter({has:page.getByRole('heading',{name:'Английский язык'})})).toBeVisible();
  await expect(page.getByRole('article').filter({has:page.getByRole('heading',{name:'Математика'})}).getByText('Приостановлена',{exact:true})).toBeVisible();
  await page.getByRole('tab',{name:'Закрытые'}).click();
  await expect(page.getByLabel('Активная заявка',{exact:true})).toHaveCount(0);
  await page.getByRole('tab',{name:'Текущие'}).click();
  await expect(page.getByRole('article').filter({has:page.getByRole('heading',{name:'Английский язык'})})).toBeVisible();
  expect(attempts).toBe(2);
  // The write and its retry have been verified. Remove the fault injector so
  // the document reload runs without synthetic request interception.
  await page.unroute(api+'/me/practice',intercept);
  await page.reload();await expect(field).toHaveValue(second);
  await expectNoHorizontalScroll(page);
  // Current preparation still works; it no longer duplicates the control.
  await page.getByRole('navigation',{name:'Разделы',exact:true}).getByRole('link',{name:'Профиль',exact:true}).click();
  await expect(page.getByRole('heading',{name:'Профиль',exact:true})).toBeVisible();
  await expect(page.getByLabel('Активная заявка',{exact:true})).toHaveCount(0);
  expect((await (await page.request.get(api+'/me/practice')).json()).preferred).toBe(second);
  expect(wirePosts).toBe(2);
});
