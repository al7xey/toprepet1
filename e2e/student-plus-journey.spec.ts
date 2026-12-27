import {randomUUID, randomBytes} from 'node:crypto';
import {expect, test} from '@playwright/test';
import {login, expectNoHorizontalScroll} from './helpers';
import {SIGNUP_TERMS_VERSION} from '../frontend/src/new-design/lib/signup-terms';

if(process.env.E2E_NEW_BROWSER==='webkit')test.use({browserName:'webkit'});
const local=/^http:\/\/127\.0\.0\.1:\d+$/;
const proof=process.env.STUDENT_PLUS_EVIDENCE;
const api=process.env.E2E_API_URL;

test('Из профиля доступна подписка без рекламной цены; из недоступной подготовки можно продолжить бесплатно',async({page,baseURL},info)=>{
  test.skip(!!api || !local.test(baseURL??''),'Локальная демоверсия');
  await login(page,'student');
  await page.goto('/me/account');
  const access=page.getByRole('main').getByRole('link',{name:'Подписка',exact:true});
  await access.scrollIntoViewIfNeeded();
  await expect(access).not.toHaveAttribute('aria-describedby',/.+/);
  await expect(page.getByRole('main').getByText(/199 ₽/)).toHaveCount(0);
  await expectNoHorizontalScroll(page);
  if(proof) await page.screenshot({path:proof+'/account-'+info.project.name+'.png',animations:'disabled'});
  await access.click(); await expect(page).toHaveURL(/\/account\/subscription\?product=plus/);
  await page.goto('/me/practice');
  const free=page.getByRole('link',{name:'Открыть тесты',exact:true});
  const compare=page.getByRole('link',{name:'Сравнить тарифы',exact:true});
  await expect(free).toBeVisible(); await expect(compare).toBeVisible();
  for(const item of [free,compare]){
    const size=await item.boundingBox();expect(size!.height).toBeGreaterThanOrEqual(44);expect(size!.height).toBeLessThan(56);
  }
  await expectNoHorizontalScroll(page);
  if(proof) await page.screenshot({path:proof+'/practice-'+info.project.name+'.png',animations:'disabled'});
  await compare.click(); await expect(page).toHaveURL(/\/pricing\/?#pricing-student$/);
  await expect(page.getByRole('heading',{name:'Ученику',exact:true})).toBeVisible();
  await page.goBack(); await free.click(); await expect(page).toHaveURL(/\/learn\/?$/);
});

test('Ограничение Free оставляет черновик и два выхода без автоматической оплаты или повторной публикации',async({page,baseURL},info)=>{
  test.skip(!api || !local.test(api) || !local.test(baseURL??'') || process.env.E2E_LOCAL_ACCOUNT_PREVIEW!=='1','Изолированный Django с Plus');
  const headers={Origin:baseURL!};
  const u=await page.request.post(api+'/auth/signup',{headers,data:{role:'student',email:randomUUID()+'@example.invalid',name:'Ученик стенда',password:randomBytes(32).toString('base64url'),termsVersion:SIGNUP_TERMS_VERSION}});
  expect(u.status()).toBe(201);
  expect((await page.request.post(api+'/requests',{headers,data:{subject:'Математика',description:'Нужен репетитор для подготовки к занятиям',level:'9 класс'}})).status()).toBe(201);
  await page.goto('/me/requests/new');
  await page.getByRole('button',{name:'Информатика',exact:true}).click();
  await page.getByRole('button',{name:'5–9 класс',exact:true}).click();
  await page.locator('textarea').fill('Хочу подготовиться к школьной олимпиаде по информатике');
  let writes=0,orders=0;
  page.on('request',req=>{if(req.method()==='POST'&&req.url()===api+'/requests')writes++; if(req.method()==='POST'&&req.url().includes('preview-order'))orders++;});
  const denied=page.waitForResponse(r=>r.request().method()==='POST'&&r.url()===api+'/requests');
  await page.getByRole('button',{name:'Опубликовать',exact:true}).click();
  expect((await denied).status()).toBe(409);
  const links=page.getByRole('navigation',{name:'Варианты для заявки'});
  await expect(links.getByRole('link')).toHaveCount(2);
  if(proof) await page.screenshot({path:proof+'/capacity-'+info.project.name+'.png',animations:'disabled'});
  for(const [name,path] of [['Оформить Plus','/account/subscription'],['Мои заявки','/me/requests']]){
    await links.getByRole('link',{name,exact:true}).click();
    await expect.poll(()=>new URL(page.url()).pathname).toBe(path);
    await page.goBack();
    await expect(page.locator('textarea')).toHaveValue('Хочу подготовиться к школьной олимпиаде по информатике');
    if(name==='Оформить Plus')await page.getByRole('button',{name:'Опубликовать',exact:true}).click();
  }
  expect(writes).toBe(2); expect(orders).toBe(0);
  await expectNoHorizontalScroll(page);
});

test('Пробный Plus виден в подписке и в личном плане без повторной рекламы в профиле',async({page,baseURL})=>{
  test.skip(!api || !local.test(api) || !local.test(baseURL??'') || process.env.E2E_LOCAL_ACCOUNT_PREVIEW!=='1','Изолированный Django с Plus');
  const headers={Origin:baseURL!};
  const u=await page.request.post(api+'/auth/signup',{headers,data:{role:'student',email:randomUUID()+'@example.invalid',name:'Ученик стенда',password:randomBytes(32).toString('base64url'),termsVersion:SIGNUP_TERMS_VERSION}});
  expect(u.status()).toBe(201);
  await page.goto('/me/tutors');
  const empty=page.getByRole('main');
  await empty.getByRole('link',{name:'Избранное',exact:true}).click();
  await expect(page.getByRole('heading',{name:'Избранное',exact:true})).toBeVisible();
  expect((await page.request.post(api+'/me/practice',{headers,data:{action:'trial',revision:0}})).status()).toBe(200);
  const state=await(await page.request.get(api+'/me/practice')).json();
  await page.goto('/me/account');
  await expect(page.getByRole('region',{name:'Персональная подготовка'})).toHaveCount(0);
  await page.getByRole('main').getByRole('link',{name:'Подписка',exact:true}).click();
  await expect(page.getByText(/^Пробный доступ до/)).toBeVisible();
  {
    await page.goto('/me/practice');
    const plan=page.getByRole('region',{name:'Персональная подготовка'});
    const status=plan.getByText(/^Пробный Plus до /);
    await expect(status).toBeVisible(); await expect(status.locator('time')).toHaveAttribute('datetime', state.trialEnd);
    await expect(plan.getByRole('button',{name:'Попробовать Plus',exact:true})).toHaveCount(0);
    await plan.locator('summary').filter({hasText:'Условия Plus и настройки'}).click();
    await expect(plan.getByText('Тестовый стенд. Без списаний и автопродления.')).toBeVisible();
    await expect(plan.getByText('Загружаем тестовый заказ…')).toHaveCount(0);
    await expect(plan.getByRole('button',{name:/Тестовая покупка · 199 ₽/})).toHaveCount(0);
  }
});
