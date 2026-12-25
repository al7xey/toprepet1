import {expect,test} from '@playwright/test';
import {login} from './helpers';
for(const width of [390,1440])test('Потерянный результат отклика проверяется по уже отправленным предложениям '+width,async({page,baseURL})=>{
 const api=process.env.E2E_API_URL,local=/^http:\/\/127\.0\.0\.1:\d+$/;
 test.skip(!api||!local.test(api)||!local.test(baseURL??''),'Только временный локальный Django с синтетическими заявками');
 await page.context().route('**/*',r=>[baseURL,api].includes(new URL(r.request().url()).origin)?r.continue():r.abort());await page.setViewportSize({width,height:width===390?844:900});await login(page,'tutor');await expect(page.getByRole('heading',{name:'Профиль',exact:true})).toBeVisible();
 const id=width===390?'r-2':'r-3',message='Предлагаю обсудить программу занятий и выбрать подходящий темп.';
 let writes=0,reads=0,readUnavailable=false;
 await page.route(api+'/me/responses',r=>{reads++;return readUnavailable?r.fulfill({status:503,json:{message:'Временная ошибка проверки'}}):r.continue()});
 await page.route(api+'/requests/'+id+'/responses',async r=>{
   if(r.request().method()!=='POST')return r.continue();writes++;
   if(writes===1){readUnavailable=true;if(width===390){const saved=await r.fetch();expect(saved.status()).toBe(201);}return r.fulfill({status:503,json:{message:'Ответ сервера потерян'}})}return r.continue();
 });
 await page.goto('/tutor/requests/'+id);const dialog=page.getByRole('dialog',{name:'Отклик на заявку'}),field=dialog.getByRole('textbox',{name:'Сообщение ученику'});
 await field.fill(message);await dialog.getByRole('button',{name:'Отправить',exact:true}).click();await expect(dialog.getByRole('alert')).toBeVisible();
 if(process.env.OFFER_DELIVERY_CAPTURE)await page.screenshot({path:process.env.OFFER_DELIVERY_CAPTURE+'-'+width+'.png'});
 const verify=dialog.getByRole('button',{name:'Проверить отправку'});await expect(verify).toBeVisible();await expect(dialog.getByRole('button',{name:/Повторить отправку|^Отправить$/})).toHaveCount(0);await expect(field).toHaveValue(message);await expect(field).not.toBeEditable();
 const before=reads;await verify.click();await expect.poll(()=>reads).toBeGreaterThan(before);await expect(verify).toBeEnabled();expect(writes).toBe(1);
 readUnavailable=false;await verify.click();
 if(width===1440){await expect(field).toBeEditable();await expect(field).toHaveValue(message);expect(writes).toBe(1);await dialog.getByRole('button',{name:'Отправить',exact:true}).click();}
 await expect(dialog).toHaveCount(0);await expect(page.getByText(width===390?'Отклик уже отправлен':'Отклик отправлен',{exact:true})).toBeVisible();
 expect(writes).toBe(width===390?1:2);
 const response=await page.request.get(api+'/me/responses');expect(response.status()).toBe(200);const list=await response.json();expect(list.filter((r:{requestId:string})=>r.requestId===id)).toHaveLength(1);expect(list.find((r:{requestId:string})=>r.requestId===id).message).toBe(message);
});
