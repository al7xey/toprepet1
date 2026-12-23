import {execFileSync} from 'node:child_process';
import {randomBytes,randomUUID} from 'node:crypto';
import path from 'node:path';
import {expect,test} from '@playwright/test';
import {SIGNUP_TERMS_VERSION} from '../frontend/src/new-design/lib/signup-terms';

test('Личные материалы Pro: бесплатная библиотека, пробный доступ, редактирование и чтение после окончания',async({page,baseURL},info)=>{
  const stage=process.env.E2E_JOURNEY_TEST_DIR, api=process.env.E2E_API_URL;
  const local=(url?:string)=>/^http:\/\/127\.0\.0\.1:\d+$/.test(url??'');
  test.skip(!stage||!local(api)||!local(baseURL),'Only an isolated local preview with synthetic accounts');
  const email=randomUUID()+'@example.invalid';
  const env={PATH:process.env.PATH,HOME:process.env.HOME,DEBUG:'1',TOPREPET_LOCAL_AI_PREVIEW:'1',DATABASE_URL:'sqlite:///toprepet-local-preview.sqlite3',TEST_TUTOR:email};
  const manage=(code:string)=>execFileSync(process.env.E2E_JOURNEY_PYTHON??path.resolve('.venv/bin/python'),[path.resolve('backend/manage.py'),'shell','-c',
    "import os;from django.conf import settings;from tutors.models import Tutor;from payments.models import ProAccess;from django.utils import timezone;from datetime import timedelta;assert settings._LOCAL_AI_PREVIEW and os.environ['TEST_TUTOR'].endswith('@example.invalid');t=Tutor.objects.get(user__email=os.environ['TEST_TUTOR']);"+code],{cwd:stage,env,encoding:'utf8'});
  const header={Origin:baseURL!};
  const signup=await page.request.post(api+'/auth/signup',{headers:header,data:{email,role:'tutor',name:'Учебный преподаватель',password:randomBytes(32).toString('base64url'),termsVersion:SIGNUP_TERMS_VERSION}});
  expect(signup.status()).toBe(201);
  manage("t.status='published';t.save(update_fields=['status'])");
  await page.addInitScript(()=>localStorage.setItem('toprepet-cookie-consent-v1',JSON.stringify({version:1,choice:'necessary',at:Date.now()})));
  const proof=process.env.E2E_PRO_SCREENSHOTS;
  const capture=async(tag:string)=>{if(proof) await page.screenshot({path:path.join(proof,`${info.project.name}-${tag}.png`)});};
  const before=process.env.E2E_PRO_BEFORE_URL;
  if(before && local(before)){
    await page.goto(before+'/tutor/materials');await expect(page.getByRole('heading',{name:'Бесплатные материалы'})).toBeVisible();
    await expect(page.getByRole('link',{name:'Конструктор материалов Pro'})).toHaveCount(0);await capture('materials-before');
    await page.goto(before+'/tutor/profile/stats');await expect(page.getByRole('region',{name:'Диалоги за 30 дней'})).toBeVisible();await capture('insights-before');
  }
  await page.goto('/tutor/materials');
  await page.getByRole('link',{name:'Конструктор материалов Pro'}).click();
  await expect(page.getByRole('button',{name:'Создать черновик'})).toHaveCount(0);
  await expect(page.getByRole('link',{name:'Перейти к Pro'})).toHaveAttribute('href','/account/subscription?product=pro');
  const trial=await page.request.post(api+'/tutor/pro',{headers:header,data:{action:'trial',revision:0}});
  expect(trial.status()).toBe(200);
  await page.reload();
  await page.getByLabel('Тема',{exact:true}).fill('Квадратные уравнения');
  await page.getByLabel('Уровень',{exact:true}).fill('8 класс');
  await page.getByLabel('Цель занятия',{exact:true}).fill('Проверять число корней');
  await capture('materials-after');
  await page.getByRole('button',{name:'Создать черновик'}).click();
  const draft=page.getByLabel('Черновик',{exact:true});
  await expect(draft).toHaveValue(/Квадратные уравнения/);
  await draft.fill('Составить уравнение и проверить подстановкой.');
  await page.getByRole('button',{name:'Сохранить',exact:true}).click();
  await page.reload();
  await expect(draft).toHaveValue('Составить уравнение и проверить подстановкой.');
  manage("ProAccess.objects.filter(tutor=t).update(trial_until=timezone.now()-timedelta(days=1))");
  await draft.fill('Локальные правки после окончания доступа.');
  await page.getByRole('button',{name:'Сохранить',exact:true}).click();
  await expect(page.getByRole('button',{name:'Сохранить',exact:true})).toHaveCount(0);
  await expect(draft).toHaveAttribute('readonly','');
  await page.reload();
  await expect(draft).toHaveValue('Составить уравнение и проверить подстановкой.');
  const publicMaterials=await page.request.get(api+'/tutors/'+manage('print(t.pk)').trim().split('\n').at(-1)+'/materials');
  expect(publicMaterials.status()).toBe(200);
  expect(await publicMaterials.text()).not.toContain('Квадратные уравнения');
});
