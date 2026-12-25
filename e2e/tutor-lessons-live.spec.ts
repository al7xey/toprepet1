import { randomBytes, randomUUID } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import path from 'node:path';
import { expect,test } from '@playwright/test';
import { SIGNUP_TERMS_VERSION } from '../frontend/src/new-design/lib/signup-terms';
import { expectNoHorizontalScroll } from './helpers';

test('список репетитора обновляется без потери решения и не предлагает устаревшие действия',async({page,request,baseURL},info)=>{
  const dir=process.env.E2E_JOURNEY_TEST_DIR,api=process.env.E2E_API_URL;
  const local=/^http:\/\/127\.0\.0\.1:\d+$/;
  test.skip(!dir||!local.test(api??'')||!local.test(baseURL??''),'Только отдельная локальная тестовая БД');
  const email=randomUUID()+'@example.invalid';
  const headers={Origin:baseURL!};
  const signup=await request.post(api+'/auth/signup',{headers,data:{email,role:'student',password:randomBytes(32).toString('base64url'),name:'Ученик стенда',termsVersion:SIGNUP_TERMS_VERSION}});
  expect(signup.status()).toBe(201);
  const fixture=execFileSync(path.resolve('.venv/bin/python'),[path.resolve('backend/manage.py'),'shell','-c',[
    'import os,json; from django.conf import settings; from django.utils import timezone; from datetime import timedelta',
    "assert settings._LOCAL_AI_PREVIEW and os.environ['FIXTURE_EMAIL'].endswith('@example.invalid')",
    "from accounts.models import User; from lessons.models import Lesson; from tutors.models import Tutor; u=User.objects.get(email=os.environ['FIXTURE_EMAIL']); t=Tutor.objects.get(pk='ekaterina-morozova')",
    "print(json.dumps([Lesson.objects.create(student=u,tutor=t,kind='regular',subject='Английский язык',start=timezone.now()+timedelta(days=d),duration_min=60,status='confirmed' if d < 0 else 'pending',price=0,payment='none').pk for d in (3,4,5,6,-2)]))",
  ].join('; ')],{cwd:dir,env:{PATH:process.env.PATH,HOME:process.env.HOME,DEBUG:'1',TOPREPET_LOCAL_AI_PREVIEW:'1',DATABASE_URL:'sqlite:///toprepet-local-preview.sqlite3',FIXTURE_EMAIL:email},encoding:'utf8'}).trim().split('\n').at(-1)!;
  const [first,second,third,fourth,finished]=JSON.parse(fixture) as string[];
  expect((await page.request.post(api+'/auth/login',{headers,data:{email:'ekaterina@toprepet.ru',password:'demo'}})).ok()).toBe(true);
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
  await page.goto('/tutor/lessons');
  const card=(id:string)=>page.locator('.trk-lesson').filter({has:page.locator('a[href="/tutor/lessons/'+id+'"]')});
  await expect(card(first)).toContainText('Нужно подтвердить');
  await expect(card(second)).toContainText('Нужно подтвердить');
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
    await expect(card(first).getByRole('button',{name:'Подтвердить запись'})).toBeDisabled();
  } finally {deliver();hold=undefined;}
  await expect(card(first)).toHaveCount(0);
  await expect(card(second)).toContainText('Нужно подтвердить');
  if(process.env.UX_EVIDENCE) await page.screenshot({path:process.env.UX_EVIDENCE+'/stale-'+info.project.name+'.png'});
  // Keep the teacher's actual text and selection while the student cancels
  // the booking elsewhere; a stale decline is rejected by Django, not sent
  // by a timer. Closing the decision immediately re-reads the server.
  const draft='Конкретная причина отказа';
  await card(second).getByRole('button',{name:'Отклонить',exact:true}).click();
  const modal=page.getByRole('dialog',{name:'Отклонить запись?'});
  await modal.getByRole('button',{name:'Другое',exact:true}).click();
  const text=modal.getByRole('textbox',{name:'Что написать ученику'});
  await text.fill(draft);
  const modalReads=reads;
  await visibility(true);
  await cancel(second);
  await page.clock.fastForward(120_000);
  await visibility(false);
  await page.clock.fastForward(60_000);
  expect(reads).toBe(modalReads);
  await expect(text).toHaveValue(draft);
  await expect(modal.getByRole('button',{name:'Другое'})).toHaveAttribute('aria-pressed','true');
  expect(writes).toEqual([]);
  let releaseDecline!:()=>void;
  const declineWait=new Promise<void>(resolve=>{releaseDecline=resolve;});
  await page.route(api+'/lessons/'+second+'/decline',async route=>{await declineWait;return route.continue();});
  try {
    await modal.getByRole('button',{name:'Отклонить',exact:true}).click();
    await expect.poll(()=>writes.length).toBe(1);
    await expect(text).toBeDisabled();
    await expect(modal.getByRole('button',{name:'Другое'})).toBeDisabled();
    await expect(modal.getByRole('button',{name:'Не отклонять'})).toBeDisabled();
    await page.clock.fastForward(60_000);
    expect(reads).toBe(modalReads);
  } finally {releaseDecline();}
  await expect(modal.getByRole('alert')).toContainText('Запись уже обработана');
  await expect(text).toHaveValue(draft);
  await modal.getByRole('button',{name:'Не отклонять'}).click();
  await expect(card(second)).toHaveCount(0);
  expect(reads).toBe(modalReads+1);

  // Visible refresh fails after another cancellation. Old pending action
  // buttons must not appear through the failure or its delayed retry.
  await cancel(third);
  failure=true;
  const beforePoll=reads;
  await page.clock.fastForward(60_000);
  await expect.poll(()=>reads).toBe(beforePoll+1);
  await expect(page.getByRole('alert')).toContainText('Временная ошибка загрузки уроков');
  await expect(card(third)).toHaveCount(0);
  await expect(card(fourth)).toHaveCount(0);
  const retry=page.getByRole('button',{name:'Повторить',exact:true});
  await visibility(false);
  await page.clock.fastForward(60_000);
  expect(reads).toBe(beforePoll+1);
  await expect(retry).toBeVisible();
  let releaseRetry!:()=>void;
  hold=new Promise<void>(resolve=>{releaseRetry=resolve;});
  try {
    await retry.click();
    await expect.poll(()=>reads).toBe(beforePoll+2);
    await expect(card(third)).toHaveCount(0);
    await expect(card(fourth)).toHaveCount(0);
  } finally {releaseRetry();hold=undefined;}
  await expect(card(third)).toHaveCount(0);
  const confirm=card(fourth).getByRole('button',{name:'Подтвердить запись'});
  await expect(confirm).toBeEnabled();
  const beforeConfirm=reads;
  let releaseConfirm!:()=>void;
  const confirmWait=new Promise<void>(resolve=>{releaseConfirm=resolve;});
  await page.route(api+'/lessons/'+fourth+'/confirm',async route=>{await confirmWait;return route.continue();});
  try {
    await confirm.click();
    await expect.poll(()=>writes.length).toBe(2);
    await expect(card(fourth).getByRole('button',{name:'Отклонить'})).toBeDisabled();
    await visibility(true);
    await visibility(false);
    await page.clock.fastForward(60_000);
    expect(reads).toBe(beforeConfirm);
    await expect(page.getByRole('main').getByRole('button',{name:'Подтвердить запись'}).first()).toBeDisabled();
  } finally {releaseConfirm();}
  await expect(card(fourth)).toContainText('Подтверждён');
  expect(reads).toBe(beforeConfirm+1);
  await expect(page.getByRole('tab',{name:'Предстоящие'})).toHaveAttribute('aria-selected','true');
  let pastReads=0;
  await page.route(api+'/me/lessons?scope=past',route=>{pastReads++;return route.continue();});
  await page.getByRole('tab',{name:'Прошедшие'}).click();
  await expect(card(first)).toContainText('Отменён');
  await expect(card(second)).toContainText('Отменён');
  await expect(card(third)).toContainText('Отменён');
  await expect(page).toHaveURL(url=>url.searchParams.get('scope')==='past');
  const happened=card(finished).getByRole('button',{name:'Урок состоялся'});
  await expect(happened).toBeEnabled();
  const beforeResult=pastReads;
  let releaseResult!:()=>void;
  const resultWait=new Promise<void>(resolve=>{releaseResult=resolve;});
  await page.route(api+'/lessons/'+finished+'/result',async route=>{await resultWait;return route.continue();});
  try {
    await happened.click();
    await expect.poll(()=>writes.length).toBe(3);
    await expect(card(finished).getByRole('button',{name:'Ученик не пришёл'})).toBeDisabled();
    await visibility(true);
    await visibility(false);
    await page.clock.fastForward(60_000);
    expect(pastReads).toBe(beforeResult);
    await visibility(true);
  } finally {releaseResult();}
  await expect(page.getByText('Урок отмечен как состоявшийся',{exact:true})).toBeAttached();
  await page.clock.fastForward(120_000);
  expect(pastReads).toBe(beforeResult);
  await expect(happened).toBeDisabled();
  await visibility(false);
  await expect(card(finished)).toContainText('Состоялся');
  expect(pastReads).toBe(beforeResult+1);
  await expect(page.getByRole('tab',{name:'Прошедшие'})).toHaveAttribute('aria-selected','true');
  await expectNoHorizontalScroll(page);
  expect(writes).toEqual([api+'/lessons/'+second+'/decline',api+'/lessons/'+fourth+'/confirm',api+'/lessons/'+finished+'/result']);
});
