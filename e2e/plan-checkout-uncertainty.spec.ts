import {test, expect} from '@playwright/test';
import {login} from './helpers';

test('Неопределенное сохранение напоминания восстанавливается чтением без повторной записи',async({page,baseURL})=>{
  const api=process.env.E2E_API_URL;
  const loop=/^http:\/\/127\.0\.0\.1:\d+$/;
  test.skip(!api||!loop.test(api)||!loop.test(baseURL??''),'Изолированный локальный Django');
  // Simulate a server which accepted the setting but lost its reply; keep all real integrations untouched.
  let saved=false,writes=0,reads=0;
  await page.route(api+'/me/preview-period-notices/plus',async route=>{
    if(route.request().method()==='POST') {
      saved=route.request().postDataJSON().emailAllowed; writes++;
      return route.fulfill({status:503,json:{message:'Доставка ответа прервана'}});
    }
    reads++;return route.fulfill({json:{emailAllowed:saved}});
  });
  await login(page,'student');
  await page.goto('/checkout?product=plus');
  const box=page.getByRole('checkbox',{name:'Макет письма за три дня до окончания'});
  await expect(box).toBeEnabled();await expect(box).not.toBeChecked();
  await box.locator('..').click();
  const reconcile=page.getByRole('button',{name:'Проверить настройку',exact:true});
  await expect(reconcile).toBeVisible();await expect(box).toBeDisabled();
  const previous=reads;await reconcile.click();
  await expect(box).toBeChecked();await expect(box).toBeEnabled();
  expect(reads).toBeGreaterThan(previous);expect(writes).toBe(1);
});

test('После неясного ответа при создании заказа нельзя слепо повторить платежное действие',async({page,baseURL})=>{
  const api=process.env.E2E_API_URL;
  const loop=/^http:\/\/127\.0\.0\.1:\d+$/;
  test.skip(!api||!loop.test(api)||!loop.test(baseURL??''),'Изолированный локальный Django');
  let writes=0,reads=0;
  await page.route(api+'/me/preview-orders/plus',async route=>{
    if(route.request().method()==='POST'){writes++;return route.fulfill({status:503,json:{message:'Нет ответа на создание заказа'}});}
    reads++;return route.fulfill({status:200,json:null});
  });
  await login(page,'student');await page.goto('/checkout?product=plus');
  const buy=page.getByRole('button',{name:'Тестовая покупка · 199 ₽'});
  await expect(buy).toBeEnabled();await buy.click();
  const check=page.getByRole('button',{name:'Проверить статус заказа'});
  await expect(check).toBeVisible();await expect(buy).toBeDisabled();const prev=reads;
  await check.click();await expect(buy).toBeEnabled();
  expect(reads).toBeGreaterThan(prev);expect(writes).toBe(1);
});
