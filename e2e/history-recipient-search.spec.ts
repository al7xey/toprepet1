import {expect, test} from '@playwright/test';
import {login, expectNoHorizontalScroll} from './helpers';

for (const width of [320,390]) test(`История обучения: поиск репетитора за пределами первой страницы · ${width}`, async ({page,baseURL,browserName}) => {
  test.skip(!/^http:\/\/127\.0\.0\.1:\d+$/.test(baseURL??'') || !!process.env.E2E_API_URL,'Only local synthetic demo');
  await page.setViewportSize({width,height:844});
  await login(page,'student','demo');
  await page.evaluate(()=>{
    const key='toprepet-mock-v5', s=JSON.parse(localStorage.getItem(key)!);
    const t=s.tutors.find((v:{status:string})=>v.status==='published');
    s.tutors=Array.from({length:51},(_,i)=>({...t,id:'qa-recipient-'+i,name:'Репетитор '+i}));
    s.learning ??= {records:[],shares:[],ready:{},materials:{}};
    s.learning.records.push({id:'demo-record',lessonId:'l-4',studentId:s.sessionUserId,tutorId:t.id,subject:'Математика',tutorName:'Демо',lessonStart:'2026-12-19T10:00:00Z',covered:'Уравнения',taskStatus:'none'});
    localStorage.setItem(key,JSON.stringify(s));
  });
  await page.goto('/me/history');
  await page.getByText('Выбрать для передачи',{exact:true}).first().click();
  await page.getByRole('button',{name:'Передать другому репетитору'}).click();
  const dialog=page.getByRole('dialog',{name:'Передать записи репетитору'});
  const select=dialog.getByLabel('Репетитор',{exact:true});
  await expect(select.locator('option[value="qa-recipient-49"]')).toHaveCount(1);
  await expect(select.locator('option[value="qa-recipient-50"]')).toHaveCount(0);
  const proof=process.env.HISTORY_RECIPIENT_PROOF;
  if(process.env.HISTORY_RECIPIENT_PHASE==='before'&&proof){
    await page.evaluate(()=>document.fonts.ready);
    await page.screenshot({path:`${proof}/history-recipient-${width}-${browserName}.png`,animations:'disabled'});
  }
  const search=dialog.getByRole('searchbox',{name:'Найти репетитора'});
  await expect(search).toBeVisible();
  await search.fill('Репетитор 50');
  await dialog.getByRole('button',{name:'Найти',exact:true}).click();
  await expect(select.locator('option[value="qa-recipient-50"]')).toHaveCount(1);
  await expect(select.locator('option[value="qa-recipient-0"]')).toHaveCount(0);
  await expect(dialog.getByRole('button',{name:'Следующие репетиторы'})).toHaveCount(0);
  await expect(dialog.getByRole('button',{name:'Передать',exact:true})).toBeDisabled();
  await select.selectOption('qa-recipient-50');
  await expect(dialog.getByRole('button',{name:'Передать',exact:true})).toBeEnabled();
  await expectNoHorizontalScroll(page);
  const primary=(await dialog.getByRole('button',{name:'Передать',exact:true}).boundingBox())!;
  const cancel=(await dialog.getByRole('button',{name:'Не передавать'}).boundingBox())!;
  expect(primary.y).toBeLessThan(cancel.y);
  expect(primary.width).toBe(cancel.width);
  if(proof&&process.env.HISTORY_RECIPIENT_PHASE!=='before'){
    await page.evaluate(()=>document.fonts.ready);
    await page.screenshot({path:`${proof}/history-recipient-${width}-${browserName}.png`,animations:'disabled'});
  }
  await search.fill('Репетитор 49');
  await expect(dialog.getByRole('button',{name:'Передать',exact:true})).toBeDisabled();
  await search.press('Enter');
  await expect(select.locator('option[value="qa-recipient-49"]')).toHaveCount(1);
  await expect(select).toHaveValue('');
  await expect(dialog.getByRole('button',{name:'Передать',exact:true})).toBeDisabled();
  await select.selectOption('qa-recipient-49');
  await dialog.getByRole('button',{name:'Очистить'}).click();
  await expect(select.locator('option[value="qa-recipient-0"]')).toHaveCount(1);
  await expect(select).toHaveValue('');
  await expect(dialog.getByRole('button',{name:'Передать',exact:true})).toBeDisabled();
  await dialog.getByRole('button',{name:'Не передавать'}).click();
  expect(await page.evaluate(()=>JSON.parse(localStorage.getItem('toprepet-mock-v5')!).learning.shares.length)).toBe(0);
});
