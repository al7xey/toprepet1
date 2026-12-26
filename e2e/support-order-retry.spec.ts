import { expect,test } from '@playwright/test';
import { expectNoHorizontalScroll,login } from './helpers';

test('Оператор повторно проверяет тот же номер после 404 без повторного ввода',async({page,baseURL},info)=>{
  const api=process.env.E2E_API_URL??'',local=/^http:\/\/127\.0\.0\.1:\d+$/;
  test.skip(!local.test(api)||!local.test(baseURL??''),'Изолированное локальное Django API и синтетический заказ');
  await login(page,'admin');
  const id='00000000-0000-4000-8000-000000000022';
  let reads=0;
  await page.route(url=>url.origin===api&&url.pathname.startsWith('/admin/preview-subscriptions'),async r=>{
    if(r.request().method()!=='GET') throw new Error('В этому сценарию нужны только чтения');
    const order=new URL(r.request().url()).pathname.endsWith(id);
    const status=order&&++reads===1?404:200;
    const json=order?(status===404?{detail:'Заказ не найден'}:{order:{id,product:'pro',amount:499,currency:'RUB',status:'confirmed',receiptStatus:'none',receipt:null,until:null},until:null,canEdit:false,audit:[],revision:1}):{canEdit:false};
    await r.fulfill({status,headers:{'Access-Control-Allow-Origin':baseURL!,'Access-Control-Allow-Credentials':'true'},json});
  });
  await page.goto('/admin/metrics');
  await page.getByRole('link',{name:'Поддержка подписок'}).click();
  const field=page.getByLabel('Номер тестового заказа');
  await field.fill(id);
  await page.getByRole('button',{name:'Найти заказ'}).click();
  await expect(page.getByText('Заказ не найден. Проверьте номер и попробуйте снова.')).toBeVisible();
  if(process.env.SUPPORT_RETRY_CAPTURE) await page.screenshot({path:info.outputPath('order-not-found.png'),fullPage:true,animations:'disabled'});
  await page.getByRole('button',{name:'Повторить загрузку'}).click();
  await expect(page.getByRole('heading',{name:'Pro · 499 ₽'})).toBeVisible();
  await expect(field).toHaveValue(id);
  expect(reads).toBe(2);
  await expectNoHorizontalScroll(page);
  if(process.env.SUPPORT_RETRY_CAPTURE) await page.screenshot({path:info.outputPath('order-recovered.png'),fullPage:true,animations:'disabled'});
});
