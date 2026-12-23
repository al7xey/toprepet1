import { randomBytes, randomUUID } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import path from 'node:path';
import { expect, test } from '@playwright/test';
import { SIGNUP_TERMS_VERSION } from '../frontend/src/new-design/lib/signup-terms';

for (const [product,role,route,price] of [['pro','tutor','/tutor/finance',490],['plus','student','/me/account',199]] as const) {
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
    const openPanel=async()=>{await page.goto(route);if(product==='plus')await page.locator('summary').filter({hasText:/Тестовая покупка|Условия Плюса/}).click();};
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
    expect(forbiddenWrites).toEqual([]);
  });
}
