import {randomBytes,randomUUID} from 'node:crypto';
import {execFileSync} from 'node:child_process';
import path from 'node:path';
import {test,expect} from '@playwright/test';
import {SIGNUP_TERMS_VERSION} from '../frontend/src/new-design/lib/signup-terms';

if(process.env.SUPPORT_CHROMIUM) test.use({launchOptions:{executablePath:process.env.SUPPORT_CHROMIUM}});

test('Отдельное право поддержки: проверка, бонус и журнал; редактор не открывает заказ',async({page,baseURL,request,browser})=>{
  const dir=process.env.E2E_JOURNEY_TEST_DIR,api=process.env.E2E_API_URL,loop=/^http:\/\/127\.0\.0\.1:\d+$/;
  test.skip(!dir||!loop.test(api??'')||!loop.test(baseURL??''),'Только временная база');
  const email=randomUUID()+'@example.invalid',pass=()=>randomBytes(32).toString('base64url'),headers={Origin:baseURL!};
  expect((await request.post(api+'/auth/signup',{headers,data:{role:'student',email,password:pass(),name:'Ученик стенда',termsVersion:SIGNUP_TERMS_VERSION}})).status()).toBe(201);
  const endpoint=api+'/me/preview-orders/plus';
  const opened=await (await request.post(endpoint,{headers,data:{action:'open',amount:199,currency:'RUB',key:randomUUID()}})).json();
  expect((await request.post(endpoint,{headers,data:{action:'confirm',order:opened.id,amount:199,currency:'RUB'}})).status()).toBe(200);
  for(const editable of [true,false]){
    const login=randomUUID()+'@example.invalid',password=pass();
    execFileSync(process.env.E2E_JOURNEY_PYTHON ?? path.resolve('.venv/bin/python'),[path.resolve('backend/manage.py'),'shell','-c',
      "import os;from django.conf import settings;from django.contrib.auth import get_user_model;from django.contrib.auth.models import Permission;assert settings.PLUS_PREVIEW and os.environ['FIXTURE_EMAIL'].endswith('@example.invalid');user=get_user_model().objects.create_user(os.environ['FIXTURE_EMAIL'],os.environ['FIXTURE_PASS'],role='admin',is_staff=True,email_verified=True);codes=('view_previewsubscriptionorder','change_previewsubscriptionorder') if os.environ['FINANCIAL']=='1' else ();user.user_permissions.set(Permission.objects.filter(content_type__app_label='payments',codename__in=codes))"],
      {cwd:dir,env:{PATH:process.env.PATH,HOME:process.env.HOME,DEBUG:'1',TOPREPET_LOCAL_AI_PREVIEW:'1',DATABASE_URL:'sqlite:///toprepet-local-preview.sqlite3',FIXTURE_EMAIL:login,FIXTURE_PASS:password,FINANCIAL:editable?'1':'0'}});
    const ctx=await browser.newContext({baseURL,viewport:page.viewportSize()??undefined});
    const tab=await ctx.newPage();await tab.goto('/admin/subscriptions');
    await tab.locator('input[type=email]').fill(login);await tab.locator('input[type=password]').fill(password);await tab.locator('form button[type=submit]').click();
    if(!editable){
      await expect(tab.getByText('Управление подписками недоступно.')).toBeVisible();
      await expect(tab.getByText('У вашей учетной записи нет права поддержки подписок.')).toBeVisible();
      if(process.env.SUPPORT_CAPTURE) await tab.screenshot({path:process.env.SUPPORT_CAPTURE+'-denied-'+tab.viewportSize()!.width+'.png', fullPage:true});
      await expect(tab.getByLabel('Номер тестового заказа')).toHaveCount(0);
      expect((await ctx.request.get(api+'/admin/preview-subscriptions/'+opened.id)).status()).toBe(403);
    }else{
      await tab.getByLabel('Номер тестового заказа').fill('12345');
      if(process.env.SUPPORT_CAPTURE) await tab.screenshot({path:process.env.SUPPORT_CAPTURE+'-invalid-'+tab.viewportSize()!.width+'.png', fullPage:true});
      await expect(tab.getByText('Введите полный номер заказа в формате UUID.')).toBeVisible();
      await expect(tab.getByRole('button',{name:'Найти заказ'})).toBeDisabled();
      await tab.getByLabel('Номер тестового заказа').fill(randomUUID());
      await tab.getByRole('button',{name:'Найти заказ'}).click();
      await expect(tab.getByText('Заказ не найден. Проверьте номер и попробуйте снова.')).toBeVisible();
      await tab.getByLabel('Номер тестового заказа').fill(opened.id);await tab.getByRole('button',{name:'Найти заказ'}).click();
      await expect(tab.getByRole('heading',{name:'Plus · 199 ₽'})).toBeVisible();
      if(process.env.SUPPORT_CAPTURE) await tab.screenshot({path:process.env.SUPPORT_CAPTURE+'-form-'+tab.viewportSize()!.width+'.png', fullPage:true});
      expect(await tab.getByLabel('Действие').evaluate(el=>el.closest('.trk-input-box')!==null)).toBe(true);
      expect(await tab.getByLabel('Номер тестового заказа').evaluate(el=>el.closest('.trk-input-box')!==null)).toBe(true);
      expect(await tab.getByLabel('Причина изменения').evaluate(el=>el.closest('.trk-input-box')!==null)).toBe(true);
      expect(await tab.evaluate(()=>document.documentElement.scrollWidth <= innerWidth + 1)).toBe(true);
      await expect(tab.getByRole('button',{name:'Проверить изменение'})).toBeDisabled();
      await tab.getByLabel('Количество дней').fill('2');await tab.getByLabel('Причина изменения').fill('Проверка исправления на стенде');
      await tab.getByRole('button',{name:'Проверить изменение'}).click();
      const original=await(await ctx.request.get(api+'/admin/preview-subscriptions/'+opened.id)).json();
      expect(original.audit).toEqual([]);
      await tab.getByRole('button',{name:'Подтвердить изменение'}).click();
      await expect(tab.getByRole('listitem').filter({hasText:'Проверка исправления на стенде'})).toHaveCount(1);
      const updated=await(await ctx.request.get(api+'/admin/preview-subscriptions/'+opened.id)).json();
      expect(Date.parse(updated.until)-Date.parse(original.until)).toBe(2*86400000);
      expect(updated.order.receipt).toBe(original.order.receipt);
    }
    await ctx.close();
  }
});

test('Сбой проверки доступа объясняется и повторяется; отказ в праве не предлагает бесконечный повтор',async({page,baseURL})=>{
  const api=process.env.E2E_API_URL;
  const local=/^http:\/\/127\.0\.0\.1:\d+$/;
  test.skip(!api||!local.test(api)||!local.test(baseURL??''),'Только локальный стенд');
  const {login}=await import('./helpers');
  await login(page,'admin');
  let reads=0;
  await page.route(url=>url.origin===api&&url.pathname==='/admin/preview-subscriptions',route=>{
    const status=++reads===1?503:403;
    return route.fulfill({status,contentType:'application/json',body:JSON.stringify({detail:status===503?'Сервис недоступен':'Нет права'})});
  });
  await page.goto('/admin/subscriptions');
  const main=page.getByRole('main');
  const retry=main.getByRole('button',{name:'Повторить',exact:true});
  await expect(main.getByRole('alert')).toContainText('Не удалось проверить доступ к заказам.');
  await expect(main.getByLabel('Номер тестового заказа')).toHaveCount(0);
  await retry.click();
  await expect(main.getByText('У вашей учетной записи нет права поддержки подписок.')).toBeVisible();
  expect(reads).toBe(2);
  await expect(retry).toHaveCount(0);
  await expect(main.getByLabel('Номер тестового заказа')).toHaveCount(0);
  await main.getByRole('link',{name:'К метрикам',exact:true}).click();
  await expect(page).toHaveURL(/\/admin\/metrics\/?$/);
});
