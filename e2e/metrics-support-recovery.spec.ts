import {expect,test} from '@playwright/test';
import {login} from './helpers';

test('Оператор может восстановить вход в поддержку, не теряя метрики',async({page,baseURL})=>{
  const api=process.env.E2E_API_URL??'',local=/^http:\/\/127\.0\.0\.1:\d+$/;
  test.skip(!local.test(api)||!local.test(baseURL??''),'Изолированное локальное Django API');
  await login(page,'admin');
  let unavailable=true,reads=0;
  await page.route(url=>url.origin===api&&url.pathname==='/admin/preview-subscriptions',async r=>{
    expect(r.request().method()).toBe('GET');reads++;
    await r.fulfill({status:unavailable?503:200,headers:{'Access-Control-Allow-Origin':baseURL!,'Access-Control-Allow-Credentials':'true'},json:unavailable?{message:'Временная ошибка'}:{canEdit:false}});
  });
  const denied=page.waitForResponse(r=>r.url()===api+'/admin/preview-subscriptions'&&r.status()===503);
  await page.goto('/admin/metrics');await denied;
  await expect(page.getByRole('heading',{name:'Занятия'})).toBeVisible();
  await expect(page.getByRole('link',{name:'Поддержка подписок'})).toHaveCount(0);
  if(process.env.UX_METRICS_BEFORE)await page.screenshot({path:process.env.UX_METRICS_BEFORE,animations:'disabled'});
  const notice=page.getByRole('alert').filter({hasText:'Не удалось проверить доступ к поддержке подписок.'});
  await expect(notice).toBeVisible();
  if(process.env.UX_METRICS_AFTER)await page.screenshot({path:process.env.UX_METRICS_AFTER,animations:'disabled'});
  const previous=reads;unavailable=false;
  await notice.getByRole('button',{name:'Повторить'}).click();
  await expect(page.getByRole('link',{name:'Поддержка подписок'})).toBeVisible();expect(reads-previous).toBe(1);
  await page.getByRole('link',{name:'Поддержка подписок'}).click();await expect(page.getByLabel('Номер тестового заказа')).toBeVisible();
});

for(const status of [403,404])test('Постоянный статус '+status+' не раскрывает раздел поддержки и не отнимает метрики',async({page,baseURL})=>{
  const api=process.env.E2E_API_URL??'',local=/^http:\/\/127\.0\.0\.1:\d+$/;
  test.skip(!local.test(api)||!local.test(baseURL??''),'Изолированное локальное Django API');
  await login(page,'admin');
  await page.route(url=>url.origin===api&&url.pathname==='/admin/preview-subscriptions',r=>r.fulfill({status,headers:{'Access-Control-Allow-Origin':baseURL!,'Access-Control-Allow-Credentials':'true'},json:{message:'Раздел недоступен'}}));
  const result=page.waitForResponse(r=>r.url()===api+'/admin/preview-subscriptions'&&r.status()===status);
  await page.goto('/admin/metrics');await result;
  await expect(page.getByRole('heading',{name:'Занятия'})).toBeVisible();
  await expect(page.getByRole('link',{name:'Поддержка подписок'})).toHaveCount(0);
  await expect(page.getByRole('alert').filter({hasText:'поддержке подписок'})).toHaveCount(0);
});
