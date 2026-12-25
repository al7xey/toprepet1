import {randomBytes,randomUUID} from 'node:crypto';
import {execFileSync} from 'node:child_process';
import path from 'node:path';
import {expect, test} from '@playwright/test';
import type {StudyRequest,PersonalPractice} from '../frontend/src/new-design/api/types';
import {SIGNUP_TERMS_VERSION} from '../frontend/src/new-design/lib/signup-terms';
import {expectNoHorizontalScroll} from './helpers';

const local=/^http:\/\/127\.0\.0\.1:\d+$/;
for(const width of [320,390]) test(`Открытые заявки: новый отклик и окончание Plus · ${width}`,async({page,request,baseURL,browserName})=>{
  const api=process.env.E2E_API_URL!,dir=process.env.E2E_JOURNEY_TEST_DIR!;
  test.skip(!dir||!local.test(api??'')||!local.test(baseURL??''),'Only isolated synthetic local Django');
  await page.setViewportSize({width,height:844});
  const headers={Origin:baseURL!}, studentEmail=randomUUID()+'@example.invalid', tutorEmail=randomUUID()+'@example.invalid';
  const student=page.request,tutor=request;
  const signup=async (actor:typeof student,email:string,role:'student'|'tutor')=>{
    expect((await actor.post(api+'/auth/signup',{headers,data:{email,role,password:randomBytes(32).toString('base64url'),name:role==='student'?'Ученик стенда':'Репетитор стенда',termsVersion:SIGNUP_TERMS_VERSION}})).status()).toBe(201);
  };
  await signup(student,studentEmail,'student');await signup(tutor,tutorEmail,'tutor');
  const manage=(code:string)=>execFileSync(process.env.E2E_JOURNEY_PYTHON||path.resolve('.venv/bin/python'),[path.resolve('backend/manage.py'),'shell','-c',[
    'import os',
    'from uuid import uuid4',
    'from django.conf import settings',
    'from django.utils import timezone',
    'from datetime import timedelta',
    'from tutors.models import Tutor,PreviewContactProof',
    'from tutors.contact_preview import email_recipient,digest',
    'from learning.models import PracticePlan',
    "assert settings._LOCAL_AI_PREVIEW and settings.PRO_SANDBOX and settings.PLUS_PREVIEW",
    "assert all(os.environ[k].endswith('@example.invalid') for k in ('FIXTURE_STUDENT','FIXTURE_TUTOR'))",
    code,
  ].join('\n')],{cwd:dir,env:{PATH:process.env.PATH,HOME:process.env.HOME,DEBUG:'1',TOPREPET_LOCAL_AI_PREVIEW:'1',DATABASE_URL:'sqlite:///toprepet-local-preview.sqlite3',FIXTURE_STUDENT:studentEmail,FIXTURE_TUTOR:tutorEmail}}).toString();
  manage(`t=Tutor.objects.get(user__email=os.environ['FIXTURE_TUTOR'])
t.status='published'
t.subjects=['Английский язык']
t.durations=[60]
t.price=1200
t.save()
for channel,recipient in [('email',email_recipient(t)),('phone',digest('phone','synthetic-fixture-only'))]:
    PreviewContactProof.objects.create(tutor=t,channel=channel,recipient=recipient,challenge=uuid4(),issued_at=timezone.now(),verified=True)`);
  expect((await tutor.post(api+'/tutor/pro',{headers,data:{action:'trial',revision:0}})).status()).toBe(200);
  expect((await student.post(api+'/me/practice',{headers,data:{action:'trial',revision:0}})).status()).toBe(200);
  const post=async(subject:string,description:string)=>{
    const response=await student.post(api+'/requests',{headers,data:{subject,description,goal:'Экзамен',level:'9 класс'}});expect(response.status()).toBe(201);return (await response.json()).id as string;
  };
  const first=await post('Английский язык','Подготовка к экзамену, синтетическая задача по английскому');
  const second=await post('Математика','Подготовка к экзамену, синтетическая задача по математике');
  expect((await student.post(api+'/me/practice',{headers,data:{action:'prefer',revision:1,request:first}})).ok()).toBeTruthy();
  const prior:PersonalPractice=await(await student.get(api+'/me/practice')).json();
  await page.clock.install({time:new Date()});
  await page.goto('/me/requests');
  const paid=page.getByLabel('Какую заявку оставить после окончания Plus?');
  const card=page.getByRole('article').filter({has:page.getByRole('heading',{name:'Английский язык',exact:true})});
  const math=page.getByRole('article').filter({has:page.getByRole('heading',{name:'Математика',exact:true})});
  await expect(paid).toHaveValue(first);
  await expect(card).toContainText('0 откликов');
  await expect(card.getByRole('link',{name:'Открыть заявку'})).toBeVisible();
  await expect(math).toBeVisible();
  let requests=0,plans=0,writes=0;
  let hold:Promise<void>|null=null;
  page.on('request',req=>{
    const route=new URL(req.url()).pathname;
    if(req.method()==='POST'&&['/me/practice','/requests'].includes(route))writes++;
    if(req.method()==='GET'&&route==='/me/requests')requests++;
    if(req.method()==='GET'&&route==='/me/practice')plans++;
  });
  for(const endpoint of ['/me/requests','/me/practice'])await page.route(api+endpoint,async route=>{
    if(route.request().method()==='GET'&&hold)await hold;
    await route.continue();
  });
  const visibility=async(state:'hidden'|'visible')=>page.evaluate(value=>{
    Object.defineProperty(document,'visibilityState',{configurable:true,value});
    document.dispatchEvent(new Event('visibilitychange'));
  },state);
  await visibility('hidden');await page.clock.fastForward(120000);
  expect(requests).toBe(0);expect(plans).toBe(0);
  expect((await tutor.post(api+'/requests/'+first+'/responses',{headers,data:{price:1200,durationMin:60,message:'Готов помочь подготовиться к экзамену.',slots:[]}})).status()).toBe(201);
  const readActual=async()=>await(await student.get(api+'/me/requests')).json() as StudyRequest[];
  expect((await readActual()).find(row=>row.id===first)?.responsesCount).toBe(1);
  let release!:()=>void;
  hold=new Promise<void>(resolve=>{release=resolve;});
  try {
    await visibility('visible');
    await expect.poll(()=>[requests,plans]).toEqual([1,1]);
    await page.clock.fastForward(60000);
    expect(requests).toBe(1);expect(plans).toBe(1);expect(writes).toBe(0);
  } finally {release();hold=null;}
  await expect(card).toContainText('1 отклик');
  await expect(card.getByRole('link',{name:'Отклики'})).toBeVisible();
  await expect(paid).toHaveValue(first);
  if(process.env.REQUEST_LIVE_PROOF)await page.screenshot({path:`${process.env.REQUEST_LIVE_PROOF}/request-offer-${width}-${browserName}.png`,animations:'disabled'});
  // A focused native selector is a user editing context, not a time to replace
  // its options or trigger a write.
  await paid.focus();
  await page.clock.fastForward(60000);
  expect(requests).toBe(1);expect(plans).toBe(1);expect(writes).toBe(0);
  await expect(paid).toHaveValue(first);
  await paid.blur();
  // The actual paid access expires; server reclassifies the existing requests.
  manage("PracticePlan.objects.filter(student__email=os.environ['FIXTURE_STUDENT']).update(trial_end=timezone.now()-timedelta(seconds=1))");
  const actual=await readActual();
  expect(actual.find(row=>row.id===first)?.status).toBe('open');expect(actual.find(row=>row.id===second)?.status).toBe('paused');
  await page.clock.fastForward(60000);
  const free=page.getByLabel('Активная заявка',{exact:true});
  await expect(free).toHaveValue(first);
  await expect(math).toHaveCount(0);await expect(card.getByRole('link',{name:'Отклики'})).toBeVisible();
  if(process.env.REQUEST_LIVE_PROOF)await page.screenshot({path:`${process.env.REQUEST_LIVE_PROOF}/request-cutoff-${width}-${browserName}.png`,animations:'disabled'});
  await page.getByRole('tab',{name:'Закрытые'}).click();
  await expect(math.getByText('Приостановлена',{exact:true})).toBeVisible();
  if(process.env.REQUEST_LIVE_PROOF)await page.screenshot({path:`${process.env.REQUEST_LIVE_PROOF}/request-paused-${width}-${browserName}.png`,animations:'disabled'});
  await page.getByRole('tab',{name:'Активные'}).click();
  const after:PersonalPractice=await(await student.get(api+'/me/practice')).json();
  expect(after.preferred).toBe(first);expect(after.revision).toBe(prior.revision);expect(writes).toBe(0);
  expect(requests).toBe(2);expect(plans).toBe(2);
  // Only an explicit user choice changes the selected request. If the tab is
  // hidden while that real mutation completes, defer reads until visible.
  let finishWrite!:()=>void;
  const waitingWrite=new Promise<void>(resolve=>{finishWrite=resolve;});
  await page.route(api+'/me/practice',async route=>{
    if(route.request().method()==='POST'){await waitingWrite;await route.continue();}
    else await route.fallback();
  });
  const result=page.waitForResponse(r=>r.request().method()==='POST'&&new URL(r.url()).pathname==='/me/practice');
  await free.selectOption(second);
  await expect(free).toBeDisabled();
  try{
    await visibility('hidden');await page.clock.fastForward(60000);
    expect(writes).toBe(1);expect(requests).toBe(2);expect(plans).toBe(2);
  } finally {finishWrite();}
  expect((await result).ok()).toBeTruthy();
  await expect(free).toHaveValue(second);
  await page.clock.fastForward(120000);
  expect(requests).toBe(2);expect(plans).toBe(2);expect(writes).toBe(1);
  await visibility('visible');await expect(math).toBeVisible();
  await expect(card).toHaveCount(0);
  await page.getByRole('tab',{name:'Закрытые'}).click();
  await expect(card.getByText('Приостановлена',{exact:true})).toBeVisible();
  await expect(card).toContainText('1 отклик');
  await expect(card.getByRole('link',{name:'Отклики'})).toBeVisible();
  expect(requests).toBe(3);expect(plans).toBe(3);expect(writes).toBe(1);
  const selected:PersonalPractice=await(await student.get(api+'/me/practice')).json();
  expect(selected.preferred).toBe(second);expect(selected.revision).toBe(prior.revision+1);
  await expectNoHorizontalScroll(page);
});
