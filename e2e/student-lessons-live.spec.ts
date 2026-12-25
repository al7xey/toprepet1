import { randomBytes, randomUUID } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import path from 'node:path';
import { expect,test } from '@playwright/test';
import { SIGNUP_TERMS_VERSION } from '../frontend/src/new-design/lib/signup-terms';
import { expectNoHorizontalScroll } from './helpers';

test('уроки обновляются при возврате и в открытой вкладке, сбой не оставляет ложный статус',async({page,request,baseURL},info)=>{
  const dir=process.env.E2E_JOURNEY_TEST_DIR,api=process.env.E2E_API_URL;
  const local=/^http:\/\/127\.0\.0\.1:\d+$/;
  test.skip(!dir||!local.test(api??'')||!local.test(baseURL??''),'Только отдельная локальная тестовая БД');
  const email=randomUUID()+'@example.invalid';
  const headers={Origin:baseURL!};
  const signup=await page.request.post(api+'/auth/signup',{headers,data:{email,role:'student',password:randomBytes(32).toString('base64url'),name:'Ученик стенда',termsVersion:SIGNUP_TERMS_VERSION}});
  expect(signup.status()).toBe(201);
  const fixture=execFileSync(path.resolve('.venv/bin/python'),[path.resolve('backend/manage.py'),'shell','-c',[
    'import os,json; from django.conf import settings; from django.utils import timezone; from datetime import timedelta',
    "assert settings._LOCAL_AI_PREVIEW and os.environ['FIXTURE_EMAIL'].endswith('@example.invalid')",
    "from accounts.models import User; from lessons.models import Lesson; from tutors.models import Tutor; u=User.objects.get(email=os.environ['FIXTURE_EMAIL']); t=Tutor.objects.get(pk='ekaterina-morozova')",
    "print(json.dumps([Lesson.objects.create(student=u,tutor=t,kind='regular',subject='Английский язык',start=timezone.now()+timedelta(days=d),duration_min=60,status='confirmed',price=0,payment='none').pk for d in (3,4)]))",
  ].join('; ')],{cwd:dir,env:{PATH:process.env.PATH,HOME:process.env.HOME,DEBUG:'1',TOPREPET_LOCAL_AI_PREVIEW:'1',DATABASE_URL:'sqlite:///toprepet-local-preview.sqlite3',FIXTURE_EMAIL:email},encoding:'utf8'}).trim().split('\n').at(-1)!;
  const [first,second]=JSON.parse(fixture) as string[];
  expect((await request.post(api+'/auth/login',{headers,data:{email:'ekaterina@toprepet.ru',password:'demo'}})).ok()).toBe(true);
  const cancel=async(id:string)=>expect((await request.post(api+'/lessons/'+id+'/cancel',{headers,data:{reason:'Синтетическая отмена занятия'}})).ok()).toBe(true);
  await page.clock.install({time:Date.now()});
  const upcomingApi=api+'/me/lessons?scope=upcoming';
  let reads=0;
  let hold:Promise<void>|undefined;
  let failure=false;
  await page.route(upcomingApi,async route=>{
    reads++;
    await hold;
    if(failure){ failure=false; return route.fulfill({status:503,json:{message:'Временная ошибка загрузки уроков'}}); }
    return route.continue();
  });
  const writes:string[]=[];
  page.on('request',r=>{if(r.method()!=='GET'&&new URL(r.url()).pathname.includes('/lessons'))writes.push(r.url());});
  await page.goto('/me/lessons');
  const card=(id:string)=>page.locator('.trk-lesson').filter({has:page.locator('a[href="/me/lessons/'+id+'"]')});
  await expect(card(first)).toContainText('Подтверждён');
  await expect(card(second)).toContainText('Подтверждён');
  const initialReads=reads;

  // Model a real document lifecycle without relying on headless tabs'
  // operating-system focus behavior. The application's fetch still hits Django.
  const visibility=async(hidden:boolean)=>page.evaluate(hidden=>{
    Object.defineProperty(document,'visibilityState',{configurable:true,value:hidden?'hidden':'visible'});
    document.dispatchEvent(new Event('visibilitychange'));
  },hidden);
  await visibility(true);
  await cancel(first);
  const serverList=await page.request.get(upcomingApi);
  expect(serverList.ok()).toBe(true);
  expect((await serverList.json()).map((l:{id:string})=>l.id)).not.toContain(first);
  await page.clock.fastForward(120_000);
  expect(reads).toBe(initialReads);
  let deliver!:()=>void;
  hold=new Promise<void>(resolve=>{deliver=resolve;});
  try {
    await visibility(false);
    await expect.poll(()=>reads).toBe(initialReads+1);
    // Duplicate foreground events/timer while the GET is already in flight
    // must not issue another concurrent request.
    await visibility(false);
    await page.clock.fastForward(60_000);
    expect(reads).toBe(initialReads+1);
  } finally {deliver();hold=undefined;}
  await expect(card(first)).toHaveCount(0);
  await expect(card(second)).toContainText('Подтверждён');
  if(process.env.UX_EVIDENCE) await page.screenshot({path:process.env.UX_EVIDENCE+'/stale-'+info.project.name+'.png'});
  // Visible scheduled refresh: fail after the second cancellation, remove
  // stale confirmed cards, then explicitly retry a real GET.
  await cancel(second);
  failure=true;
  const beforePoll=reads;
  await page.clock.fastForward(60_000);
  await expect.poll(()=>reads).toBe(beforePoll+1);
  await expect(page.getByRole('alert')).toContainText('Временная ошибка загрузки уроков');
  await expect(card(second)).toHaveCount(0);
  const retry=page.getByRole('button',{name:'Повторить',exact:true});
  let releaseRetry!:()=>void;
  hold=new Promise<void>(resolve=>{releaseRetry=resolve;});
  try {
    await retry.click();
    await expect.poll(()=>reads).toBe(beforePoll+2);
    await expect(card(second)).toHaveCount(0);
  } finally {releaseRetry();hold=undefined;}
  await expect(page.getByText('Пока нет уроков',{exact:true})).toBeVisible();
  await expect(page.getByRole('tab',{name:'Предстоящие'})).toHaveAttribute('aria-selected','true');
  await page.getByRole('tab',{name:'Прошедшие'}).click();
  await expect(card(first)).toContainText('Отменён');
  await expect(card(second)).toContainText('Отменён');
  await expect(page).toHaveURL(url=>url.searchParams.get('scope')==='past');
  await expectNoHorizontalScroll(page);
  expect(writes).toEqual([]);
});
