import {expect,test} from '@playwright/test';
import {login,expectNoHorizontalScroll} from './helpers';
import type { LessonRecord } from '../frontend/src/new-design/api/types';
const local=/^http:\/\/127\.0\.0\.1:\d+$/;
for(const width of [390,1440])test('Потерянный ответ задания сверяется без повторной отправки и не стирает новый черновик '+width,async({page,browser,baseURL})=>{
  const api=process.env.E2E_API_URL;
  test.skip(!api||!local.test(api)||!local.test(baseURL??''),'Только временный локальный Django с синтетическим заданием');
  const id=width===390?'l-4':'l-5',url=api+'/lessons/'+id+'/record',peer=await browser.newContext({baseURL});
  try {
    for(const context of [page.context(),peer])await context.route('**/*',r=>[baseURL,api].includes(new URL(r.request().url()).origin)?r.continue():r.abort());
    await page.setViewportSize({width,height:width===390?844:900});
    await login(page,'student');await expect(page.getByRole('heading',{name:'Профиль',exact:true})).toBeVisible();
    const teacher=await peer.newPage();await login(teacher,'tutor');
    const headers={Origin:baseURL!};
    // Clear only the synthetic assignment before creating the test fixture.
    expect((await teacher.request.put(url,{headers,data:{covered:'Тестовый итог',difficulties:'',nextTask:''}})).status()).toBe(200);
    expect((await teacher.request.put(url,{headers,data:{covered:'Тестовый итог',difficulties:'',nextTask:'Синтетическое упражнение'}})).status()).toBe(200);
    let blocked=false,reads=0,writes=0;
    await page.route(url,r=>{reads++;return blocked?r.fulfill({status:503,json:{message:'Временная ошибка проверки'}}):r.continue()});
    const old='Синтетический отправленный ответ '+width,next='Более поздний черновик '+width;
    await page.route(url+'/answer',async r=>{
      writes++;expect(r.request().postDataJSON().text).toBe(old);
      const result=await r.fetch();expect(result.status()).toBe(200);blocked=true;
      return r.fulfill({status:503,json:{message:'Подтверждение ответа потеряно'}});
    });
    await page.goto('/me/lessons/'+id);
    const field=page.getByRole('textbox',{name:'Ваш ответ на задание',exact:true});
    await field.fill(old);await page.getByRole('button',{name:'Отправить ответ',exact:true}).click();
    await expect(page.getByRole('alert').filter({hasText:/Не удалось подтвердить отправку|Подтверждение ответа потеряно/})).toBeVisible();
    if(process.env.TASK_DELIVERY_CAPTURE)await page.screenshot({path:process.env.TASK_DELIVERY_CAPTURE+'-'+width+'.png'});
    const verify=page.getByRole('button',{name:'Проверить отправку',exact:true});
    await expect(verify).toBeVisible();await expect(page.getByRole('button',{name:'Отправить ответ',exact:true})).toHaveCount(0);
    await field.fill(next);
    const prior=reads;await verify.click();await expect.poll(()=>reads).toBeGreaterThan(prior);await expect(verify).toBeEnabled();expect(writes).toBe(1);
    blocked=false;await verify.click();
    await expect(page.getByText('Ответ отправлен, ждёт проверки',{exact:true})).toBeVisible();
    await expect(field).toHaveValue(next);await expect(page.getByRole('button',{name:'Обновить ответ',exact:true})).toBeEnabled();
    expect(writes).toBe(1);
    const saved=await(await teacher.request.get(url)).json() as LessonRecord;
    expect(saved.studentAnswer).toBe(old);expect(saved.taskStatus).toBe('submitted');
    await expectNoHorizontalScroll(page);
  }finally{await peer.close()}
});
