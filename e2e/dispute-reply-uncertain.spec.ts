import {expect,test} from '@playwright/test';
import {login} from './helpers';
import type {Dispute} from '../frontend/src/new-design/api/types';
for(const width of [390,1440])test('Потерянный ответ отправки спора проверяется без второго POST '+width,async({page,baseURL})=>{
 const api=process.env.E2E_API_URL,local=/^http:\/\/127\.0\.0\.1:\d+$/;
 test.skip(!api||!local.test(api)||!local.test(baseURL??''),'Только временный локальный Django');
 await page.context().route('**/*',r=>[baseURL,api].includes(new URL(r.request().url()).origin)?r.continue():r.abort());await page.setViewportSize({width,height:width===390?844:900});await login(page,'tutor');await expect(page.getByRole('heading',{name:'Профиль',exact:true})).toBeVisible();
 const id='qa-dispute-reply-'+width, message='Ожидал подключения ученика. Готов согласовать время.';
 let dispute:Dispute={id,lessonId:'l-7',reason:'Вопрос по занятию',text:'Занятие не состоялось, прошу уточнить.',status:'open',createdAt:'2026-12-19T10:00:00Z',tutorReply:null,resolution:null};
 let reads=0,writes=0,readUnavailable=false;
 await page.route(api+'/disputes/'+id,r=>{reads++;return readUnavailable?r.fulfill({status:503,json:{message:'Временная ошибка проверки'}}):r.fulfill({json:dispute})});
 await page.route(api+'/disputes/'+id+'/reply',r=>{
   writes++;if(writes===1){readUnavailable=true;if(width===390)dispute={...dispute,status:'tutor_replied',tutorReply:message};return r.fulfill({status:503,json:{message:'Ответ сервера потерян'}})}
   dispute={...dispute,status:'tutor_replied',tutorReply:message};return r.fulfill({json:dispute});
 });
 await page.goto('/tutor/disputes/'+id);const field=page.getByRole('textbox',{name:'Ваш ответ'});await field.fill(message);
 await page.getByRole('button',{name:'Отправить ответ'}).click();await expect(page.getByRole('alert')).toBeVisible();
 if(process.env.DISPUTE_UNCERTAIN_CAPTURE)await page.screenshot({path:process.env.DISPUTE_UNCERTAIN_CAPTURE+'-'+width+'.png'});
 const verify=page.getByRole('button',{name:'Проверить отправку'});await expect(verify).toBeVisible();
 await expect(page.getByRole('button',{name:'Отправить ответ'})).toHaveCount(0);await expect(field).toHaveValue(message);await expect(field).not.toBeEditable();
 const before=reads;await verify.click();await expect.poll(()=>reads).toBeGreaterThan(before);await expect(verify).toBeEnabled();await expect(page.getByRole('alert')).toBeVisible();expect(writes).toBe(1);
 readUnavailable=false;await verify.click();
 if(width===1440){await expect(field).toBeEditable();await expect(field).toHaveValue(message);expect(writes).toBe(1);await page.getByRole('button',{name:'Отправить ответ'}).click();}
 await expect(page.getByRole('heading',{name:'Ответ репетитора',exact:true})).toBeVisible();await expect(page.getByText(message,{exact:true})).toBeVisible();await expect(field).toHaveCount(0);expect(writes).toBe(width===390?1:2);
});
