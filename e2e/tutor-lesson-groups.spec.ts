import {expect, test} from '@playwright/test';
import {login, expectNoHorizontalScroll} from './helpers';

test('Ожидающие ответа и подтвержденные уроки не смешиваются; после ответа лишние заголовки исчезают', async({page})=>{
  test.skip(Boolean(process.env.E2E_API_URL), 'isolated demo lessons');
  await login(page,'tutor');
  await page.goto('/tutor/lessons');
  const main=page.getByRole('main');
  const pending=main.getByRole('region',{name:'Ждут подтверждения'});
  const schedule=main.getByRole('region',{name:'В расписании'});
  const confirm=pending.getByRole('button',{name:'Подтвердить запись'});
  await expect(confirm).toHaveCount(1);
  await expect(schedule).toContainText('Подтверждён');
  await expect(schedule.getByRole('button',{name:'Подтвердить запись'})).toHaveCount(0);
  await expect(main.locator('.trk-lesson')).toHaveCount(2);
  if(process.env.TUTOR_GROUP_PROOF)await page.screenshot({path:process.env.TUTOR_GROUP_PROOF,animations:'disabled'});
  await confirm.click();
  await expect(pending).toHaveCount(0);
  await expect(schedule).toHaveCount(0);
  await expect(main.locator('.trk-lesson')).toHaveCount(2);
  await expect(main.getByText('Подтверждён',{exact:true})).toHaveCount(2);
  await main.getByRole('tab',{name:'Прошедшие'}).click();
  await expect(main.getByRole('tab',{name:'Прошедшие'})).toHaveAttribute('aria-selected','true');
  await expect(main.locator('.trk-lesson').first()).toBeVisible();
  await expect(main.getByRole('heading',{name:'В расписании'})).toHaveCount(0);
  await expectNoHorizontalScroll(page);
});

test('Ошибка списка не теряет ожидающие уроки: одна загрузка, один повтор и обе группы',async({page,baseURL})=>{
  const api=process.env.E2E_API_URL;
  test.skip(!api||!/^http:\/\/127\.0\.0\.1:\d+$/.test(api)||!/^http:\/\/127\.0\.0\.1:\d+$/.test(baseURL??''),'disposable local Django only');
  // Sign-in lands on /tutor/account, which independently loads upcoming lessons.
  // Wait for that read so it cannot consume the list's one-shot 503.
  const accountRead=page.waitForResponse(response=>{
    const url=new URL(response.url());
    return url.origin===api&&url.pathname==='/me/lessons'&&url.searchParams.get('scope')==='upcoming'&&response.request().method()==='GET';
  });
  await login(page,'tutor');
  expect((await accountRead).ok()).toBe(true);
  const main=page.getByRole('main');
  let reads=0;
  await page.route(url=>url.origin===api&&url.pathname==='/me/lessons'&&url.searchParams.get('scope')==='upcoming',async route=>{
    if(route.request().method()!=='GET')return route.continue();
    if(++reads===1)return route.fulfill({status:503,contentType:'application/json',body:JSON.stringify({detail:'Временно недоступно'})});
    return route.continue();
  });
  await page.goto('/tutor/lessons');
  const retry=main.getByRole('button',{name:'Повторить',exact:true});
  await expect(retry).toBeVisible();
  expect(reads).toBe(1);
  await expect(main.getByRole('heading',{name:'Ждут подтверждения'})).toHaveCount(0);
  await retry.click();
  const awaiting=main.getByRole('region',{name:'Ждут подтверждения'});
  const confirmed=main.getByRole('region',{name:'В расписании'});
  await expect(awaiting.getByRole('button',{name:'Подтвердить запись'}).first()).toBeVisible();
  await expect(confirmed.getByText('Подтверждён',{exact:true}).first()).toBeVisible();
  expect(reads).toBe(2);
  await expect(retry).toHaveCount(0);
  await main.getByRole('tab',{name:'Прошедшие'}).click();
  await expect(main.locator('.trk-lesson').first()).toBeVisible();
  expect(reads).toBe(2);
});
