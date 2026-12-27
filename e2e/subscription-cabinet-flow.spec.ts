import {randomBytes,randomUUID} from 'node:crypto';
import {execFileSync} from 'node:child_process';
import path from 'node:path';
import {SIGNUP_TERMS_VERSION} from '../frontend/src/new-design/lib/signup-terms';
import {test, expect} from '@playwright/test';
import {login, expectNoHorizontalScroll} from './helpers';

if(process.env.E2E_NEW_BROWSER==='webkit')test.use({browserName:'webkit'});
for(const [role,product,plan,price] of [['student','plus','Plus',199],['tutor','pro','Pro',499]] as const) {
  test('Кабинет подписки '+plan+': доступ и свой заказ',async({page,request,baseURL})=>{
    const api=process.env.E2E_API_URL, local=/^http:\/\/127\.0\.0\.1:\d+$/;
    test.skip(!api||!local.test(api)||!local.test(baseURL??'')||!process.env.E2E_JOURNEY_TEST_DIR,'Только локальный Django, временная тестовая БД');
    await page.context().route('**/*',r=>[baseURL,api].includes(new URL(r.request().url()).origin)?r.continue():r.abort());
    const email=randomUUID()+'@example.invalid',password=randomBytes(32).toString('base64url');
    expect((await request.post(api+'/auth/signup',{headers:{Origin:baseURL!},data:{role,email,password,name:'Тест подписки',termsVersion:SIGNUP_TERMS_VERSION}})).status()).toBe(201);
    if(role==='tutor')execFileSync(path.resolve('.venv/bin/python'),[path.resolve('backend/manage.py'),'shell','-c',
      "import os;from django.conf import settings;from tutors.models import Tutor;assert settings.PRO_SANDBOX and os.environ['FIXTURE_EMAIL'].endswith('@example.invalid');Tutor.objects.filter(user__email=os.environ['FIXTURE_EMAIL']).update(status='published')"],
      {cwd:process.env.E2E_JOURNEY_TEST_DIR,env:{PATH:process.env.PATH,HOME:process.env.HOME,DEBUG:'1',TOPREPET_LOCAL_AI_PREVIEW:'1',DATABASE_URL:'sqlite:///toprepet-local-preview.sqlite3',FIXTURE_EMAIL:email}});
    await login(page,email,password);
    await page.goto('/account/subscription?product='+(product==='plus'?'pro':'plus'));
    await page.getByRole('link',{name:'Мой тариф '+plan}).click();
    for(const width of [320,390,1440]){
      await page.setViewportSize({width,height:width===320?640:width===390?844:900});
      await expect(page.getByRole('heading',{name:plan+' · '+price+' ₽ за 30 дней'})).toBeVisible();
      await expectNoHorizontalScroll(page);
      for(const action of ['Попробовать 30 дней','Оформить '+plan]){
        const control=page.getByText(action,{exact:true});
        expect(await control.evaluate(el=>{const r=document.createRange();r.selectNodeContents(el);return r.getClientRects().length})).toBe(1);
      }
      const details=page.locator('details').filter({hasText:'Что входит в '+plan});
      await expect(details.getByRole('list').first()).toContainText(product==='plus'?'Личный план':'отклики на заявки');
      await details.locator('summary').click();
      await expect(details.getByRole('list').first()).toBeHidden();
      await details.locator('summary').click();
      if(process.env.SUBSCRIPTION_PROOF)await page.screenshot({path:process.env.SUBSCRIPTION_PROOF+'/'+product+'-'+width+'-'+process.env.SUBSCRIPTION_PHASE+'.png',fullPage:true});
    }
    await page.setViewportSize({width:320,height:640});
    const trial=page.getByRole('button',{name:'Попробовать 30 дней'});
    // A real local order is created exactly once; only the browser's copy of
    // the confirmation response is lost. The recovery button must not POST.
    await expect(trial).toBeVisible();
    await page.getByRole('link',{name:'Оформить '+plan}).click();
    await page.getByRole('button',{name:'Тестовая покупка · '+price+' ₽'}).click();
    let confirmations=0;
    await page.route(api+'/me/preview-orders/'+product,async route=>{
      const req=route.request();
      if(req.method()!=='POST'||req.postDataJSON()?.action!=='confirm')return route.continue();
      confirmations++;
      const real=await route.fetch();expect(real.status()).toBe(200);
      await route.abort('failed');
    });
    await page.getByRole('button',{name:'Подтвердить тестовую покупку'}).click();
    const verify=page.getByRole('button',{name:'Проверить статус заказа'});
    await expect(verify).toBeVisible();
    await verify.click();
    await expect(page.getByText('Тестовый заказ подтверждён',{exact:false})).toBeVisible();
    await expect(page.getByText('При оформлении срок был указан до',{exact:false})).toBeVisible();
    expect(confirmations).toBe(1);
    const orderUrl=page.url();
    await page.getByRole('link',{name:'Доступ и история заказов'}).click();
    await expect(trial).toHaveCount(0);
    await expect(page.getByRole('link',{name:'Продлить '+plan,exact:true})).toBeVisible();
    await expect(page.getByRole('link',{name:'Оформить '+plan,exact:true})).toHaveCount(0);
    const useAccess=page.getByRole('link',{name:product==='plus'?'Открыть план':'Открыть заявки',exact:true});
    await expect(useAccess).toHaveAttribute('href',product==='plus'?'/me/practice':'/tutor/requests');
    await expect(page.getByRole('region',{name:'История заказов'}).getByRole('link')).toHaveCount(1);
    if(process.env.SUBSCRIPTION_PROOF)await page.screenshot({path:process.env.SUBSCRIPTION_PROOF+'/'+product+'-active-'+process.env.SUBSCRIPTION_PHASE+'.png',fullPage:true});
    await useAccess.click();
    await expect(page).toHaveURL(new RegExp(product==='plus'?'/me/practice':'/tutor/requests'));

    // Independent trial is voluntary, has no card or order, and can be verified
    // without re-submission if the server activated it before a connection loss.
    await page.goto(orderUrl);
    await page.getByRole('button',{name:'Проверить тестовый возврат'}).click();
    await page.getByRole('button',{name:'Подтвердить тестовый возврат'}).click();
    await expect(page.getByText('Тестовый возврат выполнен.',{exact:false})).toBeVisible();
    await page.getByRole('link',{name:'Доступ и история заказов'}).click();
    let trialWrites=0;
    await page.route(api+(role==='student'?'/me/practice':'/tutor/pro'),async route=>{
      const req=route.request();
      if(req.method()!=='POST'||req.postDataJSON()?.action!=='trial')return route.continue();
      trialWrites++;
      const real=await route.fetch();expect(real.status()).toBe(200);
      await route.abort('failed');
    });
    await trial.click();
    await page.getByRole('button',{name:'Проверить статус',exact:true}).click();
    await expect(page.getByText('Пробный доступ до ',{exact:false})).toBeVisible();
    await expect(trial).toHaveCount(0);
    await expect(page.getByRole('region',{name:'История заказов'}).getByRole('link')).toHaveCount(1);
    expect(trialWrites).toBe(1);
  });
}
