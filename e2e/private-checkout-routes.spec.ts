import {randomBytes,randomUUID} from 'node:crypto';
import {execFileSync} from 'node:child_process';
import path from 'node:path';
import {test,expect} from '@playwright/test';
import {SIGNUP_TERMS_VERSION} from '../frontend/src/new-design/lib/signup-terms';

for(const [role,product,label,price] of [['student','plus','Plus',199],['tutor','pro','Pro',499]] as const){
  test(product+' · тарифы, вход, два разных заказа и восстановление именно выбранного',async({page,baseURL,request})=>{
    const dir=process.env.E2E_JOURNEY_TEST_DIR,api=process.env.E2E_API_URL,loop=/^http:\/\/127\.0\.0\.1:\d+$/;
    test.skip(!dir||!loop.test(api??'')||!loop.test(baseURL??''),'Изолированная Django с синтетическими аккаунтами');
    const email=randomUUID()+'@example.invalid',password=randomBytes(32).toString('base64url');
    expect((await request.post(api+'/auth/signup',{headers:{Origin:baseURL!},data:{role,email,password,name:'Проверка маршрутов',termsVersion:SIGNUP_TERMS_VERSION}})).status()).toBe(201);
    if(role==='tutor') execFileSync(path.resolve('.venv/bin/python'),[path.resolve('backend/manage.py'),'shell','-c',
      "import os;from django.conf import settings;from tutors.models import Tutor;assert settings.PRO_SANDBOX and os.environ['FIXTURE_EMAIL'].endswith('@example.invalid');Tutor.objects.filter(user__email=os.environ['FIXTURE_EMAIL']).update(status='published')"],
      {cwd:dir,env:{PATH:process.env.PATH,HOME:process.env.HOME,DEBUG:'1',TOPREPET_LOCAL_AI_PREVIEW:'1',DATABASE_URL:'sqlite:///toprepet-local-preview.sqlite3',FIXTURE_EMAIL:email}});
    await page.goto('/pricing');
    await expect(page.getByRole('region',{name:role==='student'?'Ученику':'Репетитору'}).getByRole('heading',{name:'Free · Бесплатно'})).toBeVisible();
    await page.getByRole('link',{name:'Условия '+label}).click();
    await expect(page).toHaveURL(/\/login\?next=/);
    await page.locator('input[type=email]').fill(email);await page.locator('input[type=password]').fill(password);await page.locator('form button[type=submit]').click();
    await expect(page).toHaveURL(new RegExp('/account/subscription\\?product='+product+'$'));
    await expect(page.getByText('Заказов пока нет.')).toBeVisible();
    const buy=page.getByRole('button',{name:'Тестовая покупка · '+price+' ₽',exact:true});
    await page.getByRole('link',{name:'Оформить тестовый доступ'}).click();await buy.click();
    await expect(page).toHaveURL(new RegExp('/checkout/[a-f0-9-]+\\?product='+product));
    const previous=page.url();
    await page.getByRole('button',{name:'Отменить заказ',exact:true}).click();await expect(page.getByText('Тестовый заказ отменён.',{exact:false})).toBeVisible();
    await page.getByRole('link',{name:'Доступ и история заказов'}).click();await page.getByRole('link',{name:'Оформить тестовый доступ'}).click();await buy.click();
    await expect.poll(()=>page.url()!==previous&&/\/checkout\/[a-f0-9-]+\?/.test(page.url())).toBeTruthy();
    const current=page.url();await page.reload();
    await page.getByRole('button',{name:'Подтвердить тестовую покупку'}).click();
    await expect(page.getByText('Тестовый заказ подтверждён',{exact:false})).toBeVisible();
    await page.getByRole('link',{name:'Доступ и история заказов'}).click();
    const history=page.getByRole('region',{name:'История заказов'});
    await expect(history.getByRole('link')).toHaveCount(2);
    await history.getByRole('link',{name:/Отменён/}).click();await expect(page).toHaveURL(previous);
    await expect(page.getByText('Тестовый заказ отменён.',{exact:false})).toBeVisible();
    await page.goto(current);await expect(page.getByText('Тестовый заказ подтверждён',{exact:false})).toBeVisible();
    await page.goto('/checkout/'+randomUUID()+'?product='+product);await expect(page.getByText('Этот заказ недоступен.',{exact:false})).toBeVisible();await expect(buy).toHaveCount(0);
    await page.goto('/checkout?product='+(product==='plus'?'pro':'plus'));await expect(page.getByText('доступен в режиме',{exact:false})).toBeVisible();await expect(buy).toHaveCount(0);
  });
}
