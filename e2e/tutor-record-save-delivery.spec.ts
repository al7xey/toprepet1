import {expect,test} from '@playwright/test';
import {login,expectNoHorizontalScroll} from './helpers';
import type { LessonRecord } from '../frontend/src/new-design/api/types';
const local=/^http:\/\/127\.0\.0\.1:\d+$/;
for(const width of [390,1440])test('Потерянное подтверждение итога сверяется без повторного уведомления и сохраняет позднюю правку '+width,async({page,baseURL})=>{
  const api=process.env.E2E_API_URL;
  test.skip(!api||!local.test(api)||!local.test(baseURL??''),'Только временный локальный Django с синтетическим итогом');
  const id=width===390?'l-4':'l-5',url=api+'/lessons/'+id+'/record',headers={Origin:baseURL!};
  await page.context().route('**/*',r=>[baseURL,api].includes(new URL(r.request().url()).origin)?r.continue():r.abort());
  await page.setViewportSize({width,height:width===390?844:900});
  await login(page,'tutor');await expect(page.getByRole('heading',{name:'Профиль',exact:true})).toBeVisible();
  expect((await page.request.put(url,{headers,data:{covered:'Тестовый исходный итог',difficulties:'',nextTask:''}})).status()).toBe(200);
  let blocked=false,reads=0,writes=0;
  const old='Синтетический сохраненный итог '+width,next='Более поздний черновик итога '+width;
  await page.route(url,async r=>{
    if(r.request().method()==='GET'){reads++;return blocked?r.fulfill({status:503,json:{message:'Временная ошибка проверки'}}):r.continue()}
    if(r.request().method()!=='PUT')return r.continue();
    writes++;expect(r.request().postDataJSON().covered).toBe(old);
    const result=await r.fetch();expect(result.status()).toBe(200);blocked=true;
    return r.fulfill({status:503,json:{message:'Подтверждение итога потеряно'}});
  });
  await page.goto('/tutor/lessons/'+id);const field=page.getByRole('textbox',{name:'Что разобрали',exact:true});
  await field.fill(old);await page.getByRole('button',{name:'Обновить итог',exact:true}).click();
  await expect(page.getByRole('alert').filter({hasText:/Не удалось подтвердить сохранение|Подтверждение итога потеряно/})).toBeVisible();
  if(process.env.TUTOR_RECORD_CAPTURE)await page.screenshot({path:process.env.TUTOR_RECORD_CAPTURE+'-'+width+'.png'});
  const verify=page.getByRole('button',{name:'Проверить сохранение',exact:true});
  await expect(verify).toBeVisible();await expect(page.getByRole('button',{name:'Обновить итог',exact:true})).toHaveCount(0);
  await field.fill(next);
  const prior=reads;await verify.click();await expect.poll(()=>reads).toBeGreaterThan(prior);await expect(verify).toBeEnabled();expect(writes).toBe(1);
  blocked=false;await verify.click();
  await expect(field).toHaveValue(next);await expect(page.getByRole('button',{name:'Обновить итог',exact:true})).toBeEnabled();
  expect(writes).toBe(1);
  const saved=await(await page.request.get(url)).json() as LessonRecord;
  expect(saved.covered).toBe(old);
  await expectNoHorizontalScroll(page);
});
