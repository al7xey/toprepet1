import {test, expect} from '@playwright/test';
import {randomBytes,randomUUID} from 'node:crypto';
import {execFileSync} from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

const enabled=process.env.E2E_JOURNEY_MODE==='pro-tools';
test.skip(!enabled,'Запускается только на отдельной локальной preview БД с синтетическими аккаунтами');

function manage(email:string,password:string,tutorId:string,name:string,action:string){
  const dir=process.env.E2E_JOURNEY_TEST_DIR??'', py=process.env.E2E_JOURNEY_PYTHON??'';
  const loopback=(value?:string)=>/^http:\/\/127\.0\.0\.1:\d+$/.test(value??'');
  if(!dir||!py||!path.basename(dir).startsWith('toprepet-private-journeys-')||
    !loopback(process.env.E2E_API_URL)||!loopback(process.env.E2E_BASE_URL)||
    (fs.statSync(dir).mode&0o077)!==0||fs.realpathSync(dir)!==path.resolve(dir))
    throw new Error('Isolated private fixture required');
  const db=path.join(dir,'toprepet-local-preview.sqlite3');
  if(!fs.statSync(db).isFile()||fs.realpathSync(db)!==db)throw new Error('Private fixture database required');
  return execFileSync(py,[path.resolve('backend/manage.py'),'shell','-c',[
    'import os',
    'from django.conf import settings',
    'from django.contrib.auth import get_user_model',
    'from django.utils import timezone',
    'from django.db.models import F',
    'from datetime import timedelta',
    'from tutors.models import Tutor,TutorListingVisit',
    'from payments.models import ProAccess',
    'from chats.models import ProductVisit',
    "assert settings._LOCAL_AI_PREVIEW and os.environ['TEST_TUTOR'].endswith('@example.invalid')",
    "email=os.environ['TEST_TUTOR']; tutor_id=os.environ['TEST_TUTOR_ID']; action=os.environ['TEST_ACTION']",
    "if action=='create':",
    "    user=get_user_model().objects.create_user(email=email,password=os.environ['TEST_PASSWORD'],role='tutor',name=os.environ['TEST_NAME'],email_verified=True,onboarded=True)",
    "    Tutor.objects.create(id=tutor_id,user=user,name=os.environ['TEST_NAME'],status='published',subjects=['Математика'],card_subjects='Математика',price=1500,durations=[60],intro='Учебная синтетическая анкета')",
    "t=Tutor.objects.get(pk=tutor_id,user__email=email)",
    "rows=TutorListingVisit.objects.filter(tutor=t)",
    "if action=='age':",
    "    visits=list(rows.values_list('visit_id',flat=True))",
    "    assert not TutorListingVisit.objects.filter(visit_id__in=visits).exclude(tutor=t).exists()",
    "    ProductVisit.objects.filter(pk__in=visits).update(started_at=F('started_at')-timedelta(days=2))",
    "    rows.update(impression_at=F('impression_at')-timedelta(days=2),profile_at=F('profile_at')-timedelta(days=2))",
    "if action=='expire': ProAccess.objects.filter(tutor=t).update(trial_until=timezone.now()-timedelta(days=1))",
    'print(rows.count())',
  ].join('\n')],{cwd:dir,env:{PATH:process.env.PATH,HOME:process.env.HOME,DEBUG:'1',
    TOPREPET_LOCAL_AI_PREVIEW:'1',DATABASE_URL:'sqlite:///toprepet-local-preview.sqlite3',
    ASSISTANT_DAILY_PROVIDER_CALLS:'0',GIGACHAT_AUTH_KEY:'',TEST_TUTOR:email,TEST_PASSWORD:password,
    TEST_TUTOR_ID:tutorId,TEST_NAME:name,TEST_ACTION:action},encoding:'utf8'}).trim().split('\n').at(-1);
}

test('Django: consented catalog and profile visits; Pro statistics preserve free summary',async ({page,browser},testInfo)=>{
  const email=randomUUID()+'@example.invalid', password=randomBytes(32).toString('base64url');
  const suffix=randomBytes(6).toString('hex'), tutorId='t-proof-'+suffix, name='Учебный преподаватель '+suffix;
  const catalog='/teachers?query='+encodeURIComponent(name);
  const fixture=(action:string)=>manage(email,password,tutorId,name,action);
  fixture('create');
  const observed:string[]=[];
  await page.context().route('**/*',route=>/^http:\/\/127\.0\.0\.1:\d+\//.test(route.request().url())?route.continue():route.abort());
  page.on('request',req=>{if(req.url().endsWith('/tutor-stats/observe'))observed.push(req.postData()??'');});
  await page.goto('/legal/cookies/');
  await page.getByRole('button',{name:'Отключить аналитику',exact:true}).click();
  await page.goto(catalog);
  const card=page.locator('a[data-tutor-id="'+tutorId+'"]').first();
  await expect(card).toBeVisible();
  await card.scrollIntoViewIfNeeded();
  await card.click();
  await expect(page.getByRole('heading',{name})).toBeVisible();
  expect(observed).toEqual([]);
  expect(fixture('count')).toBe('0');
  await page.goto('/legal/cookies/');
  await page.getByRole('button',{name:'Включить аналитику',exact:true}).click();
  const impression=page.waitForResponse(res=>res.url().endsWith('/tutor-stats/observe')&&res.request().postDataJSON().event==='impression');
  await page.goto(catalog);
  await expect(card).toBeVisible();
  await card.scrollIntoViewIfNeeded();
  expect((await impression).status()).toBe(204);
  const profile=page.waitForResponse(res=>res.url().endsWith('/tutor-stats/observe')&&res.request().postDataJSON().event==='profile');
  await card.click();
  expect((await profile).status()).toBe(204);
  await expect(page.getByRole('heading',{name})).toBeVisible();
  expect(fixture('count')).toBe('1');
  fixture('age'); // only shift the real browser-recorded synthetic visit to a completed day
  const context=await browser.newContext({baseURL:process.env.E2E_BASE_URL,viewport:page.viewportSize()??undefined,isMobile:testInfo.project.name==="phone",hasTouch:testInfo.project.name==="phone"});
  await context.route('**/*',route=>/^http:\/\/127\.0\.0\.1:\d+\//.test(route.request().url())?route.continue():route.abort());
  const owner=await context.newPage();
  await owner.goto('/login');
  await owner.getByLabel('Почта',{exact:true}).fill(email);
  await owner.getByLabel('Пароль',{exact:true}).fill(password);
  await owner.getByRole('button',{name:'Войти',exact:true}).click();
  await expect(owner).not.toHaveURL(/\/login/);
  const proof=process.env.E2E_PRO_SCREENSHOTS;
  const screenshot=(tag:string)=>owner.screenshot({path:proof?path.join(proof,'insights-'+tag+'-'+testInfo.project.name+'.png'):testInfo.outputPath('insights-'+tag+'.png'),fullPage:true});
  await owner.goto('/tutor/profile');
  await owner.getByRole('link',{name:'Результаты размещения'}).click();
  await expect(owner.getByRole('heading',{name:'Подробная статистика в Pro'})).toBeVisible();
  await expect(owner.getByRole('heading',{name:/Новая анкета: диалогов пока нет|Новые диалоги за 30 дней: 0/})).toBeVisible();
  await screenshot('free');
  const placement=await owner.request.get(process.env.E2E_API_URL+'/tutor/placement');
  expect(placement.status()).toBe(200);
  const revision=(await placement.json()).pro.revision;
  const trial=await owner.request.post(process.env.E2E_API_URL+'/tutor/pro',{headers:{Origin:process.env.E2E_BASE_URL??''},data:{action:'trial',revision}});
  expect(trial.status()).toBe(200);
  await owner.reload();
  await expect(owner.getByRole('heading',{name:'Как находят вашу анкету'})).toBeVisible();
  await expect(owner.locator('.pro-stat-grid')).toContainText('Показы в каталоге');
  const rows=owner.locator('.pro-stat-grid dd');
  await expect(rows).toHaveText(['1','1','0']);
  await expect(owner.getByRole('heading',{name:'Сравнение за 14 дней'})).toBeVisible();
  await expect(owner.getByText('Пока нет источников с достаточным числом визитов.')).toBeVisible();
  await screenshot('pro');
  await owner.getByText('Посмотреть по дням',{exact:true}).click();
  await expect(owner.locator('.pro-insights tbody tr')).toHaveCount(28);
  await expect(owner.locator('.pro-insights tbody tr').filter({hasText:'—'}).first()).toBeVisible();
  await screenshot('daily');
  fixture('expire');
  await owner.reload();
  await expect(owner.getByRole('heading',{name:'Подробная статистика в Pro'})).toBeVisible();
  await context.close();
});
