import {expect,test,type Page} from '@playwright/test';
import {randomBytes,randomUUID} from 'node:crypto';
import {execFileSync} from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import {expectNoHorizontalScroll} from './helpers';

const local=/^http:\/\/127\.0\.0\.1:\d+$/,endpoint='/tutor/profile/stats/pro';
async function setup(page:Page,baseURL:string|undefined){
 const dir=process.env.E2E_JOURNEY_TEST_DIR,api=process.env.E2E_API_URL;
 test.skip(!dir||!local.test(api??'')||!local.test(baseURL??''),'Only isolated synthetic Pro preview');
 const db=path.join(dir!,'toprepet-local-preview.sqlite3');
 if(!path.basename(dir!).startsWith('toprepet-private-journeys-') || fs.realpathSync(dir!)!==path.resolve(dir!) ||
   (fs.statSync(dir!).mode&0o077)!==0 || !fs.statSync(db).isFile() || fs.realpathSync(db)!==db) throw new Error('Private fixture database required');
 const email=randomUUID()+'@example.invalid',password=randomBytes(32).toString('base64url'),tutorId='t-proof-'+randomBytes(8).toString('hex');
 const fixture=(action:'create'|'expire')=>execFileSync(process.env.E2E_JOURNEY_PYTHON!,[path.resolve('backend/manage.py'),'shell','-v0','-c',[
  'import os',
  'from django.conf import settings',
  'from django.contrib.auth import get_user_model',
  'from django.utils import timezone',
  'from tutors.models import Tutor',
  'from payments.models import ProAccess',
  "assert settings._LOCAL_AI_PREVIEW and os.environ['FIXTURE_EMAIL'].endswith('@example.invalid')",
  "email=os.environ['FIXTURE_EMAIL']; tutor_id=os.environ['FIXTURE_TUTOR']; action=os.environ['FIXTURE_ACTION']",
  "if action=='create':",
  "    user=get_user_model().objects.create_user(email=email,password=os.environ['FIXTURE_PASSWORD'],role='tutor',name='Учебный преподаватель',email_verified=True,onboarded=True)",
  "    Tutor.objects.create(id=tutor_id,user=user,name='Учебный преподаватель',status='published',subjects=['Математика'],card_subjects='Математика',price=1500,durations=[60],intro='Учебная синтетическая анкета')",
  "else:",
  "    t=Tutor.objects.get(pk=tutor_id,user__email=email)",
  "    assert ProAccess.objects.filter(tutor=t).update(trial_until=timezone.now())==1",
 ].join('\n')],{cwd:dir,env:{PATH:process.env.PATH,HOME:process.env.HOME,DEBUG:'1',TOPREPET_LOCAL_AI_PREVIEW:'1',DATABASE_URL:'sqlite:///toprepet-local-preview.sqlite3',FIXTURE_EMAIL:email,FIXTURE_PASSWORD:password,FIXTURE_TUTOR:tutorId,FIXTURE_ACTION:action,ASSISTANT_DAILY_PROVIDER_CALLS:'0',GIGACHAT_AUTH_KEY:''}});
 fixture('create');
 const headers={Origin:baseURL!};
 expect((await page.request.post(api+'/auth/login',{headers,data:{email,password}})).ok()).toBe(true);
 const trial=async()=>{
  const placement=await page.request.get(api+'/tutor/placement');expect(placement.status()).toBe(200);
  expect((await page.request.post(api+'/tutor/pro',{headers,data:{action:'trial',revision:(await placement.json()).pro.revision}})).status()).toBe(200);
 };
 await page.context().route('**/*',route=>/^http:\/\/127\.0\.0\.1:\d+\//.test(route.request().url())?route.continue():route.abort());
 return {api:api!,trial,expire:()=>fixture('expire')};
}
const free=(page:Page)=>page.getByRole('heading',{name:'Подробная статистика в Pro',exact:true});
const pro=(page:Page)=>page.getByRole('region',{name:'Подробная статистика',exact:true});
const basic=(page:Page)=>page.getByRole('region',{name:'Диалоги за 30 дней',exact:true});
const visible=async(page:Page,show:boolean)=>page.evaluate(show=>{
 Object.defineProperty(document,'visibilityState',{configurable:true,value:show?'visible':'hidden'});
 document.dispatchEvent(new Event('visibilitychange'));
},show);
async function capture(page:Page,label:string){
 const dir=process.env.INSIGHTS_LIVE_PROOF;
 if(dir)await page.screenshot({path:path.join(dir,label+'-'+test.info().project.name+'.png')});
}
test('Pro expires while stats are open; free summary stays and detailed stats disappear on visible return',async({page,baseURL})=>{
 const {api,trial,expire}=await setup(page,baseURL);
 await page.setViewportSize({width:390,height:844});await trial();
 let reads=0,writes=0;
 page.on('request',req=>{if(req.url()===api+endpoint)reads++;if(req.method()==='POST'&&req.url()===api+'/tutor/pro')writes++;});
 await page.clock.install({time:Date.now()});
 await page.goto('/tutor/profile/stats');
 await expect(pro(page)).toBeVisible();await expect(basic(page)).toBeVisible();expect(reads).toBe(1);
 const daily=pro(page).getByText('Посмотреть по дням',{exact:true});await daily.click();
 await expect(pro(page).locator('tbody tr')).toHaveCount(28);
 await visible(page,false);expire();
 expect((await page.request.get(api+endpoint)).status()).toBe(403);
 await page.clock.fastForward(120_000);expect(reads).toBe(1);
 await visible(page,true);
 try {await expect(free(page)).toBeVisible();await free(page).scrollIntoViewIfNeeded();} finally { await capture(page,'expiry-390'); }
 await expect(pro(page)).toHaveCount(0);await expect(basic(page)).toBeVisible();
 expect(reads).toBe(2);expect(writes).toBe(0);
 await expectNoHorizontalScroll(page);
});

test('visible free stats see an activated trial; successful poll preserves the open day table',async({page,baseURL})=>{
 const {api,trial}=await setup(page,baseURL);
 await page.setViewportSize({width:320,height:844});
 let reads=0,writes=0;page.on('request',req=>{if(req.url()===api+endpoint)reads++;if(req.method()==='POST'&&req.url()===api+'/tutor/pro')writes++;});
 await page.clock.install({time:Date.now()});
 await page.goto('/tutor/profile/stats');
 await expect(free(page)).toBeVisible();await expect(basic(page)).toBeVisible();expect(reads).toBe(1);
 await visible(page,false);await trial();
 expect((await page.request.get(api+endpoint)).status()).toBe(200);
 await visible(page,true);
 await expect(pro(page)).toBeVisible();expect(reads).toBe(2);
 await pro(page).getByText('Посмотреть по дням',{exact:true}).click();
 await expect(pro(page).locator('details')).toHaveAttribute('open','');
 const refreshed=page.waitForResponse(response=>response.url()===api+endpoint&&response.status()===200);
 await page.clock.fastForward(60_000);await refreshed;
 await expect.poll(()=>reads).toBe(3);
 await expect(pro(page).locator('details')).toHaveAttribute('open','');
 await expect(basic(page)).toBeVisible();expect(writes).toBe(0);
 await expectNoHorizontalScroll(page);
});

test.describe('Desktop fine pointer',()=>{
 test.use({viewport:{width:1440,height:900},hasTouch:false,isMobile:false});
 test('transient read failure and retry cannot flash previously authorized Pro stats',async({page,baseURL})=>{
  const {api,trial,expire}=await setup(page,baseURL);await trial();
  expect(await page.evaluate(()=>matchMedia('(pointer:fine)').matches)).toBe(true);
  await page.clock.install({time:Date.now()});
  let reads=0,fault:number|undefined,hold:Promise<void>|undefined;
  await page.route(api+endpoint,async route=>{
   reads++;await hold;
   if(fault){const status=fault;fault=undefined;return route.fulfill({status,json:{message:'Синтетический ответ чтения'}});}
   return route.continue();
  });
  await page.goto('/tutor/profile/stats');
  await expect(pro(page)).toBeVisible();expect(reads).toBe(1);
  fault=503;await visible(page,false);await visible(page,true);
  await expect(page.getByRole('alert')).toContainText('Не удалось загрузить подробную статистику');
  await expect(pro(page)).toHaveCount(0);await expect(basic(page)).toBeVisible();
  expect(reads).toBe(2);
  await visible(page,false);await visible(page,true);await page.clock.fastForward(60_000);expect(reads).toBe(2);
  expire();let release!:()=>void;hold=new Promise<void>(resolve=>{release=resolve;});
  try{
   await page.getByRole('button',{name:'Повторить',exact:true}).click();
   await expect.poll(()=>reads).toBe(3);
   await expect(pro(page)).toHaveCount(0);await expect(basic(page)).toBeVisible();
  }finally{release();hold=undefined;}
  await expect(free(page)).toBeVisible();await expect(pro(page)).toHaveCount(0);await capture(page,'free-reconciled-desktop');
  // A later unavailable endpoint (404) must not resurrect the old Pro
  // snapshot during the in-flight check or keep polling a disabled feature.
  fault=404;let releaseMissing!:()=>void;hold=new Promise<void>(resolve=>{releaseMissing=resolve;});
  try {
   await page.clock.fastForward(60_000);
   await expect.poll(()=>reads).toBe(4);
   await expect(free(page)).toBeVisible();await expect(pro(page)).toHaveCount(0);
  } finally {releaseMissing();hold=undefined;}
  await expect(free(page)).toHaveCount(0);await expect(pro(page)).toHaveCount(0);await expect(basic(page)).toBeVisible();
  await visible(page,false);await visible(page,true);await page.clock.fastForward(60_000);expect(reads).toBe(4);
  await expectNoHorizontalScroll(page);
 });
});

test('fresh direct reload after expiry does not restore detailed statistics',async({page,baseURL})=>{
 const {api,trial,expire}=await setup(page,baseURL);
 await page.setViewportSize({width:390,height:844});await trial();
 await page.goto('/tutor/profile/stats');await expect(pro(page)).toBeVisible();
 expire();expect((await page.request.get(api+endpoint)).status()).toBe(403);
 await page.reload();
 await expect(free(page)).toBeVisible();await expect(pro(page)).toHaveCount(0);await expect(basic(page)).toBeVisible();
 await expectNoHorizontalScroll(page);
});

test('A generic permission denial does not advertise Pro or expose detailed stats', async({page,baseURL})=>{
 const {api}=await setup(page,baseURL);
 await page.route(api+endpoint,route=>route.fulfill({status:403,json:{code:'forbidden',message:'Нет доступа'}}));
 await page.goto('/tutor/profile/stats');
 await expect(page.getByRole('alert')).toContainText('Нет доступа к подробной статистике');
 await expect(free(page)).toHaveCount(0);await expect(pro(page)).toHaveCount(0);
 await expect(basic(page)).toBeVisible();
});
test('Free tutor compares response access on the feed, not in sent offers',async({page,baseURL})=>{
 await setup(page,baseURL);
 await page.goto('/tutor/requests');
 const offer=page.getByRole('complementary',{name:'Отклики с Pro'});
 await expect(offer).toContainText('предложить ученику свою цену');
 await expect(offer.getByRole('link')).toHaveAttribute('href','/account/subscription?product=pro&from=requests');
 await page.getByText('Мои отклики',{exact:false}).first().click();
 await expect(offer).toHaveCount(0);await expect(page.getByText('Откликов пока нет')).toBeVisible();
});
