import {expect,test} from '@playwright/test';
import {login} from './helpers';

test('Список учеников сохраняется при сбое переписок; повтор возвращает ссылку именно этого ученика',async({page,baseURL})=>{
  const api=process.env.E2E_API_URL??'',local=/^http:\/\/127\.0\.0\.1:\d+$/;
  test.skip(!local.test(api)||!local.test(baseURL??''),'Изолированное локальное Django API');
  await login(page,'tutor');
  let outage=true,requests=0;
  await page.route(url=>url.origin===api&&url.pathname==='/me/conversations',async route=>{
    if(route.request().method()!=='GET')return route.continue();
    requests+=1;
    if(outage)return route.fulfill({status:503,headers:{'Access-Control-Allow-Origin':baseURL!,'Access-Control-Allow-Credentials':'true'},json:{message:'Временная ошибка'}});
    return route.continue();
  });
  const failure=page.waitForResponse(r=>r.url()===api+'/me/conversations'&&r.status()===503);
  await page.goto('/tutor/students');await failure;
  const card=page.getByRole('article').filter({hasText:'Ольга'});
  await expect(card).toBeVisible();
  await expect(card.getByRole('link',{name:'Открыть переписку'})).toHaveCount(0);
  if(process.env.UX_ROSTER_BEFORE)await page.screenshot({path:process.env.UX_ROSTER_BEFORE,animations:'disabled'});
  const notice=page.getByRole('alert').filter({hasText:'Не удалось загрузить переписки'});
  await expect(notice).toBeVisible();
  if(process.env.UX_ROSTER_RECOVERY)await page.screenshot({path:process.env.UX_ROSTER_RECOVERY,animations:'disabled'});
  const before=requests;outage=false;
  await notice.getByRole('button',{name:'Повторить'}).click();
  const link=card.getByRole('link',{name:'Открыть переписку'});
  await expect(link).toBeVisible();
  expect(requests-before).toBe(1);
  await expect(notice).toHaveCount(0);
  if(process.env.UX_ROSTER_AFTER)await page.screenshot({path:process.env.UX_ROSTER_AFTER,animations:'disabled'});
  await link.click();
  await expect(page.getByRole('log',{name:'Переписка: Ольга'})).toBeVisible();
  await page.getByRole('link',{name:'К ученикам',exact:true}).click();
  await expect(card).toBeVisible();
});

test('Отказ в доступе не превращается в пустой список и не предлагает бессмысленный повтор',async({page,baseURL})=>{
  const api=process.env.E2E_API_URL??'',local=/^http:\/\/127\.0\.0\.1:\d+$/;
  test.skip(!local.test(api)||!local.test(baseURL??''),'Изолированное локальное Django API');
  await login(page,'tutor');
  await page.route(url=>url.origin===api&&url.pathname==='/me/conversations',r=>r.fulfill({status:403,headers:{'Access-Control-Allow-Origin':baseURL!,'Access-Control-Allow-Credentials':'true'},json:{message:'Доступ запрещен'}}));
  await page.goto('/tutor/students');
  const section=page.getByRole('alert').filter({hasText:'Нет доступа к перепискам.'});
  await expect(section).toBeVisible();
  await expect(section.getByRole('button')).toHaveCount(0);
  const card=page.getByRole('article').filter({hasText:'Ольга'});
  await expect(card).toBeVisible();
  await expect(card.getByRole('link',{name:'Открыть переписку'})).toHaveCount(0);
});
