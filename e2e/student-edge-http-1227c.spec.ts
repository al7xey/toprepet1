import {expect,test} from '@playwright/test';
import {login} from './helpers';

const api=process.env.E2E_API_URL;
test.skip(!api||!/^http:\/\/127\.0\.0\.1:\d+$/.test(api),'Isolated local Django only');
test('Возврат к открытой записи сверяет статус и не оставляет действия по старому снимку после сбоя',async({page})=>{
  await login(page,'student');
  let phase=0,reads=0,writes=0;
  await page.route(api+'/lessons/l-1',async route=>{
    if(route.request().method()!=='GET'){writes++;return route.abort()}
    reads++;
    if(phase===1)return route.fulfill({status:503,json:{message:'Временная ошибка чтения'}});
    const response=await route.fetch();
    const data=await response.json();
    if(phase===2)return route.fulfill({json:{...data,status:'cancelled',cancelReason:'Тестовая отмена'}});
    return route.fulfill({response});
  });
  await page.goto('/me/lessons/l-1');
  await expect(page.getByRole('button',{name:'Отменить урок'})).toBeVisible();
  phase=1;await page.evaluate(()=>document.dispatchEvent(new Event('visibilitychange')));
  await expect(page.getByText('Временная ошибка чтения')).toBeVisible();
  await expect(page.getByRole('button',{name:'Отменить урок'})).toHaveCount(0);
  phase=2;await page.getByRole('button',{name:'Повторить'}).click();
  await expect(page.getByText(/Урок отменён.*Тестовая отмена/)).toBeVisible();expect(reads).toBeGreaterThanOrEqual(3);expect(writes).toBe(0);
});
test('Утерянный ответ согласования времени сверяется по собственному уроку без второго POST',async({page})=>{
  await login(page,'student');let changed=false,writes=0;
  const start=new Date(Date.now()+5*86400000).toISOString();
  await page.route(api+'/lessons/l-1',async route=>{
    const response=await route.fetch(),data=await response.json();
    return route.fulfill({json:{...data,...(changed?{start,moveProposal:null}:{moveProposal:{start,by:'tutor'}})}});
  });
  await page.route(api+'/lessons/l-1/move/answer',route=>{writes++;changed=true;return route.abort('failed')});
  await page.goto('/me/lessons/l-1');
  const accept=page.getByRole('button',{name:'Принять',exact:true});await accept.click();
  await expect(page.locator('[data-lesson-start]')).toHaveAttribute('datetime',start);await expect(accept).toHaveCount(0);expect(writes).toBe(1);
});
test('Ранее зарегистрированный запрос управления данными подтверждается чтением после потери ответа',async({page})=>{
  await login(page,'student');let registered=false,writes=0,reads=0;
  await page.route(api+'/me/data/delete-request',route=>{
    if(route.request().method()==='POST'){writes++;registered=true;return route.abort('failed')}
    reads++;return route.fulfill({json:{request:registered?{requestId:'TEST-ONLY-RECEIPT',status:'pending'}:null}});
  });
  await page.goto('/me/account/settings?section=privacy');
  await page.getByLabel('Текущий пароль',{exact:true}).fill('synthetic-only');
  await page.getByRole('button',{name:'Запросить удаление аккаунта'}).click();
  await page.getByRole('dialog').getByRole('button',{name:'Отправить запрос'}).click();
  await expect(page.getByText('Запрос принят. Номер: TEST-ONLY-RECEIPT')).toBeVisible();
  expect(writes).toBe(1);expect(reads).toBeGreaterThanOrEqual(2);
});
