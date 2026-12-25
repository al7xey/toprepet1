import { randomBytes, randomUUID } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import path from 'node:path';
import { expect, test } from '@playwright/test';
import { SIGNUP_TERMS_VERSION } from '../frontend/src/new-design/lib/signup-terms';

for (const [product,role,route,price] of [['pro','tutor','/tutor/finance',499],['plus','student','/me/account',199]] as const) {
  test(product + ': ожидающий заказ, отмена, подтверждение и повтор тестового чека',async({page,baseURL})=>{
    const dir=process.env.E2E_JOURNEY_TEST_DIR, api=process.env.E2E_API_URL, loop=/^http:\/\/127\.0\.0\.1:\d+$/;
    test.skip(!dir||!loop.test(api??'')||!loop.test(baseURL??''),'Только отдельная пустая БД');
    const email=randomUUID()+'@example.invalid';
    const response=await page.request.post(api+'/auth/signup',{headers:{Origin:baseURL!},data:{email,role,
      password:randomBytes(32).toString('base64url'),name:'Пользователь стенда',termsVersion:SIGNUP_TERMS_VERSION}});
    expect(response.status()).toBe(201);
    if(role==='tutor') execFileSync(path.resolve('.venv/bin/python'),[path.resolve('backend/manage.py'),'shell','-c',
      "import os;from django.conf import settings;from tutors.models import Tutor;assert settings.PRO_SANDBOX and os.environ['FIXTURE_EMAIL'].endswith('@example.invalid');Tutor.objects.filter(user__email=os.environ['FIXTURE_EMAIL']).update(status='published')"],
      {cwd:dir,env:{PATH:process.env.PATH,HOME:process.env.HOME,DEBUG:'1',TOPREPET_LOCAL_AI_PREVIEW:'1',DATABASE_URL:'sqlite:///toprepet-local-preview.sqlite3',FIXTURE_EMAIL:email}});
    const forbiddenWrites:string[]=[];
    page.on('request',r=>{if(r.method()==='POST' && /\/(?:bookings|lessons|requests|cards|payout)(?:\/|$)/.test(new URL(r.url()).pathname))forbiddenWrites.push(r.url());});
    const openPanel=async()=>{await page.goto(route);if(product==='plus')await page.locator('summary').filter({hasText:/Тестовая покупка|Условия Plus/}).click();};
    const panel=page.getByRole('region',{name:'Заказ на тестовом стенде'});
    const button=(name:string)=>panel.getByRole('button',{name,exact:true});
    const buy='Тестовая покупка · '+price+' ₽';
    await openPanel();await button(buy).click();
    await expect(panel.getByRole('status')).toContainText('ожидает подтверждения');
    await openPanel();await button('Отменить заказ').click();
    await expect(panel.getByRole('status')).toContainText('отменён');
    await button(buy).click();await button('Подтвердить тестовую покупку').click();
    // Pro/Plus data reload after activation, so reopen the same private surface and verify persistence.
    await openPanel();await expect(panel).toContainText('заказ подтверждён');
    await button('Проверить сбой доставки').click();
    await expect(panel).toContainText('не доставлен');
    await button('Повторить доставку чека').click();
    await expect(panel).toContainText('Тестовый чек доставлен');
    await openPanel();await expect(panel).toContainText('Тестовый чек доставлен');
    await button('Проверить тестовый возврат').click();
    await button('Оставить доступ').click();
    await expect(panel).toContainText('заказ подтверждён');
    await button('Проверить тестовый возврат').click();
    await button('Подтвердить тестовый возврат').click();
    await openPanel();
    await expect(panel).toContainText('Тестовый возврат выполнен');
    await expect(panel).toContainText('Тестовый чек доставлен');
    const opt=panel.getByRole('checkbox',{name:'Макет письма за три дня до окончания'});
    await expect(opt).not.toBeChecked();
    const written=page.waitForResponse(r=>r.request().method()==='POST'&&new URL(r.url()).pathname==='/me/preview-period-notices/'+product);
    await panel.getByText('Макет письма за три дня до окончания',{exact:true}).click();
    await expect(opt).toBeChecked();
    expect((await written).status()).toBe(200);
    await openPanel();await expect(opt).toBeChecked();
    const cwd=dir,env={PATH:process.env.PATH,HOME:process.env.HOME,DEBUG:'1',TOPREPET_LOCAL_AI_PREVIEW:'1',
      DATABASE_URL:'sqlite:///toprepet-local-preview.sqlite3',FIXTURE_EMAIL:email};
    const manage=(...args:string[])=>execFileSync(path.resolve('.venv/bin/python'),[path.resolve('backend/manage.py'),...args],{cwd,env,encoding:'utf8'});
    const target = product==='pro' ? "from payments.models import ProAccess as M;r=M.objects.get(tutor__user__email=email);r.paid_until=end;r.trial_until=None" :
      "from learning.models import PracticePlan as M;r=M.objects.get(student__email=email);r.paid_end=end;r.trial_end=None";
    manage('shell','-c',"from django.conf import settings;from django.utils import timezone;from datetime import timedelta;import os;email=os.environ['FIXTURE_EMAIL'];assert settings.PRO_SANDBOX and email.endswith('@example.invalid');end=timezone.now()+timedelta(days=3);"+target+";r.save()");
    manage('process_preview_reminders');manage('process_preview_reminders');
    await page.goto(product==='pro'?'/tutor/notifications':'/me/notifications');
    const notice=page.getByRole('heading',{name:new RegExp('^'+(product==='pro'?'Pro':'Plus')+': через три дня закончится оплаченный период(?: Непрочитанное)?$')});
    await expect(notice).toHaveCount(1);await expect(notice).toBeVisible();
    expect(manage('shell','-c',"import os;from payments.models import PreviewPeriodNotice as N;print(N.objects.filter(owner__email=os.environ['FIXTURE_EMAIL'],channel='captured-email').count())").trim().split('\n').at(-1)).toBe('1');
    expect(forbiddenWrites).toEqual([]);
  });
}
