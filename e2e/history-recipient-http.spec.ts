import {expect, test} from '@playwright/test';
import {login, expectNoHorizontalScroll} from './helpers';

for (const width of [320,390]) test(`История обучения: поиск и повтор чтения без выдачи доступа · ${width}`, async ({page,baseURL}) => {
  const api=process.env.E2E_API_URL;
  const local=/^http:\/\/127\.0\.0\.1:\d+$/;
  test.skip(!process.env.E2E_JOURNEY_TEST_DIR || !local.test(api??'') || !local.test(baseURL??''),'Only isolated local Django');
  await page.setViewportSize({width,height:844});
  await login(page,'student');
  await page.route(url=>url.origin===api&&url.pathname.endsWith('/learning-history'),route=>route.fulfill({json:{subjects:['Математика'],items:[{
    id:'synthetic-fixture',lessonId:'synthetic-lesson',subject:'Математика',tutorName:'Пример',lessonStart:'2026-01-01T10:00:00Z',covered:'Уравнения',difficulties:'',nextTask:'',taskStatus:'none',
  }]}}));
  let attempts=0,writes=0;
  await page.route(url=>url.origin===api&&url.pathname==='/tutors'&&url.searchParams.get('query')==='Анна Соколова',route=>{
    if(++attempts===1)return route.abort('failed');
    return route.continue();
  });
  page.on('request',req=>{if(req.method()!=='GET'&&new URL(req.url()).pathname.endsWith('/history-shares'))writes++;});
  await page.goto('/me/history');
  await page.getByText('Выбрать для передачи',{exact:true}).first().click();
  await page.getByRole('button',{name:'Передать другому репетитору'}).click();
  const dialog=page.getByRole('dialog',{name:'Передать записи репетитору'});
  const select=dialog.getByLabel('Репетитор',{exact:true});
  await expect(select.locator('option[value="anna-sokolova"]')).toHaveCount(1);
  await select.selectOption('anna-sokolova');
  const search=dialog.getByRole('searchbox',{name:'Найти репетитора'});
  await search.fill('Анна Соколова');
  await expect(dialog.getByRole('button',{name:'Передать',exact:true})).toBeDisabled();
  await search.press('Enter');
  await expect(dialog.getByRole('alert')).toBeVisible();
  await expect(search).toHaveValue('Анна Соколова');
  await expect(dialog.getByRole('button',{name:'Передать',exact:true})).toBeDisabled();
  await dialog.getByRole('button',{name:'Повторить',exact:true}).click();
  await expect(select.locator('option[value="anna-sokolova"]')).toHaveCount(1);
  await expect(select.locator('option[value="dmitriy-volkov"]')).toHaveCount(0);
  await expect(select).toHaveValue('');
  await expect(dialog.getByRole('button',{name:'Передать',exact:true})).toBeDisabled();
  await select.selectOption('anna-sokolova');
  await expect(dialog.getByRole('button',{name:'Передать',exact:true})).toBeEnabled();
  await expectNoHorizontalScroll(page);
  await dialog.getByRole('button',{name:'Не передавать'}).click();
  expect(attempts).toBe(2);
  expect(writes).toBe(0);
});
