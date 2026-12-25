import {expect, test} from '@playwright/test';
import {login, expectNoHorizontalScroll} from './helpers';

for (const width of [320,390]) test('История попыток: повтор поиска получателя с прежним именем · '+width, async({page,baseURL},info)=>{
  const api=process.env.E2E_API_URL;
  const local=/^http:\/\/127\.0\.0\.1:\d+$/;
  test.skip(!process.env.E2E_JOURNEY_TEST_DIR||!local.test(api??'')||!local.test(baseURL??''),'Только изолированный Django с синтетическим каталогом.');
  await page.setViewportSize({width,height:844});
  await login(page,'student');
  await page.route(api+'/me/study-attempts*',r=>r.fulfill({json:{items:[{id:'sample',title:'Проценты',subject:'Математика',score:9,total:10,wrongPositions:[1],checkedAt:'2026-01-01T10:00:00Z'}],hasNext:false}}));
  await page.goto('/me/account#study-results');await page.getByText('История попыток',{exact:true}).click();
  await page.getByRole('button',{name:'Поделиться результатом'}).click();
  const dlg=page.getByRole('dialog'), search=dlg.getByLabel('Или найти по имени'), submit=dlg.getByRole('button',{name:'Найти',exact:true});
  await search.fill('Анна');
  let lookup=0;
  await page.route(api+'/tutors?**', r=>{lookup++;return lookup===1?r.abort('failed'):r.continue();});
  await submit.click(); await expect(dlg.getByText(/Не удалось загрузить данные/)).toBeVisible();
  if (process.env.QUIZ_SHARE_CAPTURE&&width===390&&info.project.name==='chromium') await page.screenshot({path:process.env.QUIZ_SHARE_CAPTURE,animations:'disabled'});
  await submit.click(); await expect.poll(()=>lookup).toBe(2);
  const tutor=dlg.getByRole('button',{name:'Анна Соколова',exact:true}); await expect(tutor).toBeVisible(); await tutor.click();
  await expect(dlg.getByRole('button',{name:'Проверить сообщение'})).toBeEnabled(); await expectNoHorizontalScroll(page);
});
