import {test,expect} from '@playwright/test';
import {login} from './helpers';

const api=process.env.E2E_API_URL;
const loop=/^http:\/\/127\.0\.0\.1:\d+$/;
test.beforeEach(({baseURL})=>test.skip(!(api&&loop.test(api)&&loop.test(baseURL??'')),'Изолированное локальное HTTP приложение'));
test('Ответ включения Pro потерян: актуальный статус читается без повтора',async({page})=>{
 await login(page,'tutor');await page.goto('/tutor/finance');
 const trial=page.getByRole('button',{name:'Попробовать Pro',exact:true});await expect(trial).toBeVisible();
 let writes=0,reads=0;
 page.on('request',req=>{if(req.url()===api+'/tutor/placement'&&req.method()==='GET')reads++;});
 await page.route(api+'/tutor/pro',async route=>{
  if(route.request().method()!=='POST')return route.continue();
  writes++;const actual=await route.fetch();expect(actual.ok()).toBe(true);
  return route.fulfill({status:503,headers:{'Access-Control-Allow-Origin':new URL(page.url()).origin,'Access-Control-Allow-Credentials':'true'},json:{message:'Ответ потерян'}});
 });
 await trial.click();await expect(page.getByText(/^Пробный доступ до/)).toBeVisible();await expect(trial).toHaveCount(0);expect(writes).toBe(1);expect(reads).toBeGreaterThan(0);
 if(process.env.TUTOR_C_PROOF)await page.screenshot({path:process.env.TUTOR_C_PROOF+'/after-http-trial-recovered-'+page.viewportSize()?.width+'.png'});
});
test('Ответ изменения видимости потерян: показываем фактический статус, повтор не отправляется',async({page})=>{
 await login(page,'tutor');await page.goto('/tutor/profile');
 let writes=0;
 await page.route(api+'/tutor/profile/visibility',async route=>{
  if(route.request().method()!=='PUT')return route.continue();
  writes++;const actual=await route.fetch();expect(actual.ok()).toBe(true);
  return route.fulfill({status:503,headers:{'Access-Control-Allow-Origin':new URL(page.url()).origin,'Access-Control-Allow-Credentials':'true'},json:{message:'Ответ потерян'}});
 });
 await page.getByRole('button',{name:'Скрыть анкету',exact:true}).click();
 await page.getByRole('dialog').getByRole('button',{name:'Скрыть анкету',exact:true}).click();
 await expect(page.getByText('Показ приостановлен',{exact:true})).toBeVisible();
 await expect(page.getByRole('button',{name:'Возобновить показ',exact:true})).toBeVisible();
 expect(writes).toBe(1);
 if(process.env.TUTOR_C_PROOF)await page.screenshot({path:process.env.TUTOR_C_PROOF+'/after-http-profile-recovered-'+page.viewportSize()?.width+'.png'});
});
test('Недоставленный ответ загрузки: перечитывается список до повторного выбора файла',async({page,baseURL})=>{
 await login(page,'tutor');
 let writes=0,reads=0,added=false;
 await page.route(api+'/tutor/documents',route=>{
  const headers={'Access-Control-Allow-Origin':baseURL!,'Access-Control-Allow-Credentials':'true','Access-Control-Allow-Headers':'Content-Type','Access-Control-Allow-Methods':'GET,POST,OPTIONS'};
  if(route.request().method()==='OPTIONS')return route.fulfill({status:204,headers});
  if(route.request().method()==='POST'){writes++;added=true;return route.fulfill({status:503,headers,json:{message:'Ответ потерян'}});}
  reads++;return route.fulfill({headers,json:added?[{id:'one-synthetic-upload',title:'Учебный файл',status:'checking',revision:1,downloadUrl:null}]:[]});
 });
 await page.goto('/tutor/documents');const input=page.locator('input[type=file]');await expect(input).toBeEnabled();
 await input.setInputFiles({name:'Учебный файл.pdf',mimeType:'application/pdf',buffer:Buffer.from('%PDF-1.4 synthetic')});
 await expect(page.getByText('Учебный файл',{exact:true})).toBeVisible();await expect(page.getByText(/Не удалось подтвердить загрузку/)).toBeVisible();expect(writes).toBe(1);expect(reads).toBeGreaterThan(1);
 if(process.env.TUTOR_C_PROOF)await page.screenshot({path:process.env.TUTOR_C_PROOF+'/after-http-document-recovered-'+page.viewportSize()?.width+'.png'});
});

