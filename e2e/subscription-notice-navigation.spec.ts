import { randomBytes, randomUUID } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import path from 'node:path';
import { expect, test } from '@playwright/test';
import { SIGNUP_TERMS_VERSION } from '../frontend/src/new-design/lib/signup-terms';
import { expectNoHorizontalScroll } from './helpers';

for (const [product,role,prefix,entry,price] of [
  ['pro','tutor','/tutor','/tutor/finance',499],
  ['plus','student','/me','/me/account',199],
] as const) {
  test(product+' — уведомление об окончании ведёт к действующему доступу и истории', async ({page,baseURL},info) => {
    const dir=process.env.E2E_JOURNEY_TEST_DIR, api=process.env.E2E_API_URL;
    const local=/^http:\/\/127\.0\.0\.1:\d+$/;
    test.skip(!dir||!local.test(api??'')||!local.test(baseURL??''),'Только отдельная локальная тестовая БД');
    const email=randomUUID()+'@example.invalid';
    const headers={Origin:baseURL!};
    const signup=await page.request.post(api+'/auth/signup',{headers,data:{email,role,password:randomBytes(32).toString('base64url'),name:'Пользователь стенда',termsVersion:SIGNUP_TERMS_VERSION}});
    expect(signup.status()).toBe(201);
    const manage=(code:string)=>execFileSync(path.resolve('.venv/bin/python'),[path.resolve('backend/manage.py'),'shell','-c',[
      'import os; from django.conf import settings; from django.utils import timezone; from datetime import timedelta',
      "assert settings._LOCAL_AI_PREVIEW and os.environ['FIXTURE_EMAIL'].endswith('@example.invalid'); email=os.environ['FIXTURE_EMAIL']",
      code,
    ].join('; ')],{cwd:dir,env:{PATH:process.env.PATH,HOME:process.env.HOME,DEBUG:'1',TOPREPET_LOCAL_AI_PREVIEW:'1',DATABASE_URL:'sqlite:///toprepet-local-preview.sqlite3',FIXTURE_EMAIL:email}});
    if(product==='pro')manage("from tutors.models import Tutor; Tutor.objects.filter(user__email=email).update(status='published')");
    const orderApi=api+'/me/preview-orders/'+product;
    const order=await page.request.post(orderApi,{headers,data:{action:'open',key:randomUUID(),amount:price,currency:'RUB'}});
    expect(order.status()).toBe(201);
    const id=(await order.json()).id;
    const payload={order:id,amount:price,currency:'RUB'};
    expect((await page.request.post(orderApi,{headers,data:{...payload,action:'confirm'}})).ok()).toBe(true);
    expect((await page.request.post(orderApi,{headers,data:{...payload,action:'receipt-retry'}})).ok()).toBe(true);
    // Let the real reminder service evaluate the actual order's end date.
    // The test account alone becomes unpublished; paid access and receipt stay untouched.
    manage(product==='pro'?
      "from payments.models import ProAccess; from tutors.models import Tutor; from payments.period_notices import process_period_notices; t=Tutor.objects.get(user__email=email); t.status='draft'; t.save(update_fields=['status']); end=ProAccess.objects.get(tutor=t).paid_until; process_period_notices(end-timedelta(days=3))":
      "from learning.models import PracticePlan; from payments.period_notices import process_period_notices; end=PracticePlan.objects.get(student__email=email).paid_end; process_period_notices(end-timedelta(days=3))");
    await page.goto(prefix+'/notifications');
    const notice=page.getByRole('link',{name:new RegExp((product==='pro'?'Pro':'Plus')+': через три дня закончится оплаченный период')});
    await expect(notice).toBeVisible();
    await notice.click();
    await expect(page).toHaveURL(url=>url.pathname==='/account/subscription'&&url.searchParams.get('product')===product);
    await expect(page.getByRole('heading',{name:'Доступ и чеки',level:1})).toBeVisible();
    await expect(page.getByText(/^Оплаченный доступ до /)).toBeVisible();
    await expect(page.getByRole('link',{name:'К уведомлениям'})).toHaveAttribute('href',prefix+'/notifications');
    if(product==='pro'){
      await expect(page.getByText('Для нового заказа Pro нужна одобренная анкета.')).toBeVisible();
      await expect(page.getByRole('link',{name:'Оформить тестовый доступ'})).toHaveCount(0);
    }
    await expectNoHorizontalScroll(page);
    const history=page.getByRole('region',{name:'История заказов'});
    const savedOrder=history.getByRole('link',{name:new RegExp(price+' ₽.*Подтверждён')});
    await expect(savedOrder).toBeVisible();
    if(process.env.UX_EVIDENCE) await page.screenshot({path:process.env.UX_EVIDENCE+'/'+product+'-'+info.project.name+'.png',fullPage:true});
    await savedOrder.click();
    await expect(page.getByText(/^Тестовый чек доставлен/)).toBeVisible();
    // Ordinary legacy entry remains available, and for unpublished Pro exposes
    // access/history without enabling a new sale.
    await page.goto(entry);
    await expect(page.getByRole('heading',{name:product==='pro'?'Размещение':'Профиль',level:1})).toBeVisible();
    if(product==='pro'){
      await page.getByRole('link',{name:'Доступ и история заказов'}).click();
      await expect(page.getByText(/^Оплаченный доступ до /)).toBeVisible();
      await expect(page.getByRole('link',{name:'Оформить тестовый доступ'})).toHaveCount(0);
    }
  });
}
