import { expect,test } from '@playwright/test';
import {login} from './helpers';

test('Телефон: скрытая статистика не загружает историю уроков и репетиторов; широкий экран загружает',async({page,baseURL})=>{
  const api=process.env.E2E_API_URL;
  test.skip(!/^http:\/\/127\.0\.0\.1:\d+$/.test(api??'')||!/^http:\/\/127\.0\.0\.1:\d+$/.test(baseURL??''),'Изолированное локальное приложение');
  await page.setViewportSize({width:390,height:844});
  await login(page,'student');
  await page.goto('/me/account/settings');
  await expect(page.getByRole('heading',{name:'Настройки',exact:true})).toBeVisible();
  const reads:string[]=[];
  page.on('request',r=>{if(r.method()==='GET'&&(r.url().startsWith(api+'/me/lessons?')||r.url()===api+'/me/tutors'))reads.push(r.url().replace(api!,''));});
  await page.getByRole('navigation',{name:'Разделы',exact:true}).getByRole('link',{name:'Профиль',exact:true}).click();
  await expect(page.getByRole('navigation',{name:'Разделы кабинета'})).toBeVisible();
  await expect(page.getByRole('region',{name:'Статистика'})).toHaveCount(0);
  expect(reads).toEqual([]);
  await page.setViewportSize({width:1440,height:900});
  const summary=page.getByRole('region',{name:'Статистика'});
  await expect(summary).toBeVisible();
  await expect.poll(()=>summary.locator('b').allTextContents()).not.toContain('—');
  expect(reads.length).toBe(3);
  await page.setViewportSize({width:390,height:844});
  await expect(summary).toHaveCount(0);
});

test('Управление данными: при ошибке проверки нельзя подать повторный запрос; копия остается доступна',async({page,baseURL})=>{
  const api=process.env.E2E_API_URL;
  test.skip(!/^http:\/\/127\.0\.0\.1:\d+$/.test(api??'')||!/^http:\/\/127\.0\.0\.1:\d+$/.test(baseURL??''),'Изолированное локальное приложение');
  await login(page,'student');
  const endpoint=api+'/me/data/delete-request';
  let reads=0,writes=0;
  await page.route(endpoint,r=>{
    if(r.request().method()!=='GET'){writes++;return r.abort();}
    if(++reads===1)return r.fulfill({status:503,json:{message:'Временная ошибка проверки'}});
    return r.continue();
  });
  await page.goto('/me/account/settings?section=privacy');
  const remove=page.getByRole('button',{name:'Запросить удаление аккаунта'});
  const retry=page.getByRole('button',{name:'Проверить ещё раз'});
  await expect(retry).toBeVisible();
  await page.getByLabel('Текущий пароль',{exact:true}).fill('demo');
  await expect(remove).toBeDisabled();
  await expect(page.getByRole('button',{name:'Скачать основные данные'})).toBeEnabled();
  if(process.env.STUDENT_DETAIL_PROOF)await page.screenshot({path:process.env.STUDENT_DETAIL_PROOF+'/privacy-retry.png',fullPage:true});
  await retry.click();await expect(remove).toBeEnabled();
  expect(reads).toBe(2);expect(writes).toBe(0);
});
