import {randomBytes,randomUUID} from 'node:crypto';
import {execFileSync} from 'node:child_process';
import path from 'node:path';
import {expect, test} from '@playwright/test';
import {SIGNUP_TERMS_VERSION} from '../frontend/src/new-design/lib/signup-terms';
import {expectNoHorizontalScroll} from './helpers';

for (const [role,product,profile] of [['student','plus','/me/account'],['tutor','pro','/tutor/account']] as const) {
  test(product+' · старый заказ возвращает на выбранную страницу истории обоими способами',async({page,baseURL,browser},info)=>{
    const dir=process.env.E2E_JOURNEY_TEST_DIR, api=process.env.E2E_API_URL;
    const loop=/^http:\/\/127\.0\.0\.1:\d+$/;
    test.skip(!dir||!loop.test(api??'')||!loop.test(baseURL??''),'Только локальная синтетическая база');
    const email=randomUUID()+'@example.invalid';
    expect((await page.request.post(api+'/auth/signup',{headers:{Origin:baseURL!},data:{role,email,password:randomBytes(32).toString('base64url'),name:'Проверка старых заказов',termsVersion:SIGNUP_TERMS_VERSION}})).status()).toBe(201);
    // Seed cancelled sandbox orders only. No card, receipt delivery, purchase or provider action.
    const oldest=execFileSync(process.env.E2E_JOURNEY_PYTHON??path.resolve('.venv/bin/python'),[path.resolve('backend/manage.py'),'shell','-c',
      "import os;from uuid import uuid4;from django.conf import settings;from django.contrib.auth import get_user_model;from payments.preview_orders import new_order;from payments.models import PreviewSubscriptionOrder;email=os.environ['FIXTURE_EMAIL'];sku=os.environ['FIXTURE_PRODUCT'];assert settings.PRO_SANDBOX and settings.PLUS_PREVIEW and email.endswith('@example.invalid');u=get_user_model().objects.get(email=email);[(lambda o:(setattr(o,'status','cancelled'),o.save(update_fields=['status'])))(new_order(u,sku,uuid4())) for _ in range(16)];print(PreviewSubscriptionOrder.objects.filter(owner=u,product=sku).order_by('created_at','pk').first().pk)"],
      {cwd:dir,env:{PATH:process.env.PATH,HOME:process.env.HOME,DEBUG:'1',TOPREPET_LOCAL_AI_PREVIEW:'1',DATABASE_URL:'sqlite:///toprepet-local-preview.sqlite3',FIXTURE_EMAIL:email,FIXTURE_PRODUCT:product},encoding:'utf8'}).trim().split('\n').at(-1)!;
    await page.goto(profile);
    await page.getByRole('link',{name:'Доступ и чеки',exact:true}).click();
    const history=page.getByRole('region',{name:'История заказов'});
    await expect(history.getByRole('link')).toHaveCount(15);
    await history.getByRole('button',{name:'Следующие заказы'}).click();
    await expect(history.getByRole('link')).toHaveCount(1);
    const chosen=history.getByRole('link');
    await expect(chosen).toHaveAttribute('href',new RegExp('/checkout/'+oldest+'\\?product='+product));
    await expect(page).toHaveURL(/historyPage=2/);
    await page.reload();
    await expect(chosen).toHaveCount(1);
    for(const exit of ['Доступ и чеки','Доступ и история заказов']){
      await chosen.click();
      await expect(page.getByText('Тестовый заказ отменён. Доступ не изменился.')).toBeVisible();
      await expect(page).toHaveURL(new RegExp('/checkout/'+oldest+'\\?product='+product));
      await page.getByRole('link',{name:exit,exact:true}).click();
      await expect(history.getByRole('button',{name:'Предыдущие заказы'})).toBeVisible();
      await expect(chosen).toHaveCount(1);
      await expect(chosen).toHaveAttribute('href',new RegExp('/checkout/'+oldest+'\\?product='+product));
      await expect(chosen).toBeInViewport();
      await expectNoHorizontalScroll(page);
      if(product==='plus'&&exit==='Доступ и чеки'&&info.project.name==='chromium'&&process.env.ORDER_RETURN_CAPTURE)await page.screenshot({path:process.env.ORDER_RETURN_CAPTURE,animations:'disabled'});
    }
    await history.getByRole('button',{name:'Предыдущие заказы'}).click();
    await expect(history.getByRole('link')).toHaveCount(15);
    expect(page.url()).not.toContain('historyPage=');
    // An ordinary new checkout link remains page-independent.
    const direct=await browser.newPage({baseURL,viewport:page.viewportSize()??undefined,storageState:await page.context().storageState()});
    try {
      await direct.goto('/checkout/'+oldest+'?product='+product);
      await expect(direct.getByText('Тестовый заказ отменён. Доступ не изменился.')).toBeVisible();
      await direct.getByRole('link',{name:'Доступ и чеки',exact:true}).click();
      await expect(direct.getByRole('region',{name:'История заказов'}).getByRole('link')).toHaveCount(15);
      expect(direct.url()).not.toContain('historyPage=');
    } finally {await direct.close()}
  });
}
