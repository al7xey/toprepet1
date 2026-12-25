import {expect,test} from '@playwright/test';
import {login} from './helpers';

for(const timezoneId of ['America/Los_Angeles','Asia/Tokyo']) test.describe(timezoneId,()=>{
  test.use({timezoneId});
  test('Оператор читает срок и журнал поддержки в МСК независимо от часового пояса устройства',async({page,baseURL})=>{
    const api=process.env.E2E_API_URL??'',local=/^http:\/\/127\.0\.0\.1:\d+$/;
    test.skip(!local.test(api)||!local.test(baseURL??''),'Изолированный HTTP-клиент, синтетический заказ только для просмотра');
    const id='00000000-0000-4000-8000-000000000001',at='2028-12-31T21:15:00Z',until='2029-01-01T22:45:00Z';
    await login(page,'admin');
    await page.route(url=>url.origin===api&&url.pathname.startsWith('/admin/preview-subscriptions'),async r=>{
      expect(r.request().method()).toBe('GET');
      const json=new URL(r.request().url()).pathname.endsWith(id)?{
        order:{id,product:'pro',amount:499,currency:'RUB',status:'confirmed',receiptStatus:'none',receipt:null,until},
        canEdit:false,revision:1,until,audit:[{action:'bonus',days:1,reason:'Проверка срока',at,before:null,after:until}]
      }:{canEdit:false};
      await r.fulfill({status:200,headers:{'Access-Control-Allow-Origin':baseURL!,'Access-Control-Allow-Credentials':'true'},json});
    });
    await page.goto('/admin/metrics');await page.getByRole('link',{name:'Поддержка подписок'}).click();
    await page.getByLabel('Номер тестового заказа').fill(id);
    await page.getByRole('button',{name:'Найти заказ'}).click();
    const card=page.getByRole('main');
    await expect(page.getByText('Только просмотр',{exact:true})).toBeVisible();
    if(process.env.UX_SUPPORT_TIME&&timezoneId==='America/Los_Angeles')await page.screenshot({path:process.env.UX_SUPPORT_TIME,animations:'disabled'});
    const period=page.getByText(/^Текущий срок:/);
    await expect(period).toContainText(/2 янв.*2029.*01:45 МСК/);
    const log=card.getByRole('listitem');await expect(log).toContainText(/1 янв.*2029.*00:15 МСК/);
    await expect(log).toContainText(/Нет срока.*2 янв.*2029.*01:45 МСК/);
  });
});
