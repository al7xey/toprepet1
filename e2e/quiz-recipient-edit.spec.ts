import {expect, test} from '@playwright/test';
import {login} from './helpers';

for (const width of [320,390]) test(`Результат теста: редактирование имени снимает предыдущий выбор · ${width}`, async ({page,baseURL,browserName}) => {
  const api=process.env.E2E_API_URL;
  const local=/^http:\/\/127\.0\.0\.1:\d+$/;
  test.skip(!process.env.E2E_JOURNEY_TEST_DIR || !local.test(api??'') || !local.test(baseURL??''),'Only isolated local Django');
  await page.setViewportSize({width,height:844});
  await login(page,'student');
  await page.route(api+'/me/study-attempts*',r=>r.fulfill({json:{items:[{id:'sample',title:'Проценты',subject:'Математика',score:9,total:10,wrongPositions:[1],checkedAt:'2026-01-01T10:00:00Z'}],hasNext:false}}));
  await page.goto('/me/account#study-results');
  await page.getByText('История попыток',{exact:true}).click();
  await page.getByRole('button',{name:'Поделиться результатом'}).click();
  const dialog=page.getByRole('dialog'), search=dialog.getByLabel('Или найти по имени');
  const find=dialog.getByRole('button',{name:'Найти',exact:true});
  const verify=dialog.getByRole('button',{name:'Проверить сообщение'});
  const selected=dialog.getByRole('button',{name:'Анна Соколова',exact:true});
  let sends=0;
  page.on('request',req=>{if(req.method()==='POST'&&/\/messages(?:\?|$)/.test(req.url()))sends++;});
  await search.fill('Ан');
  await find.click();
  await expect(selected).toBeVisible();
  await selected.click();
  await expect(verify).toBeEnabled();
  // Refresh and viewport updates alone are not new recipient intent.
  await find.click();
  await expect(selected).toHaveAttribute('aria-pressed','true');
  await page.setViewportSize({width:width===320?390:320,height:844});
  await expect(selected).toHaveAttribute('aria-pressed','true');
  await expect(verify).toBeEnabled();
  await page.setViewportSize({width,height:844});
  await search.fill('Дмитрий');
  const capture=process.env.QUIZ_EDIT_PROOF;
  if(capture){
    await page.evaluate(()=>document.fonts.ready);
    await page.screenshot({path:`${capture}/quiz-choice-edit-${width}-${browserName}.png`,animations:'disabled'});
  }
  await expect(verify).toBeDisabled();
  const formWidth=(await search.locator('xpath=ancestor::form').boundingBox())!.width;
  expect(Math.abs((await verify.boundingBox())!.width-formWidth)).toBeLessThan(3);
  await expect(dialog.getByText('Получатель: Анна Соколова',{exact:true})).toHaveCount(0);
  await find.click();
  const other=dialog.getByRole('button',{name:'Дмитрий Волков',exact:true});
  await expect(other).toBeVisible();
  await expect(verify).toBeDisabled();
  await other.click();
  await expect(other).toHaveAttribute('aria-pressed','true');
  await expect(verify).toBeEnabled();
  await verify.click();
  await expect(dialog.getByText('Дмитрий Волков',{exact:true})).toBeVisible();
  await dialog.getByRole('button',{name:'Изменить'}).click();
  await expect(other).toHaveAttribute('aria-pressed','true');
  await dialog.getByRole('button',{name:'Очистить'}).click();
  await expect(verify).toBeDisabled();
  // Choosing an existing conversation switches modes and clears catalog input.
  const chats=dialog.getByLabel('Из переписок');
  const options=await chats.locator('option').all();
  expect(options.length).toBeGreaterThan(1);
  await search.fill('Анна');
  await find.click();
  await expect(selected).toBeVisible();
  await selected.click();
  await chats.selectOption({index:1});
  await expect(search).toHaveValue('');
  await expect(selected).toHaveCount(0);
  await expect(verify).toBeEnabled();
  expect(sends).toBe(0);
});
