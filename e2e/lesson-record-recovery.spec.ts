import {expect,test} from '@playwright/test';
import {login,expectNoHorizontalScroll} from './helpers';
import type { LessonRecord } from '../frontend/src/new-design/api/types';
const local=/^http:\/\/127\.0\.0\.1:\d+$/;
for(const width of [390,1440])test.describe('Учебные материалы занятия '+width,()=>{
  test.beforeEach(async({page,baseURL})=>{
    const api=process.env.E2E_API_URL;
    test.skip(!api||!local.test(api)||!local.test(baseURL??''),'Только временный локальный Django с синтетическими занятиями');
    await page.context().route('**/*',r=>[baseURL,api].includes(new URL(r.request().url()).origin)?r.continue():r.abort());
    await page.setViewportSize({width,height:width===390?844:900});
    await login(page,'tutor');await expect(page.getByRole('heading',{name:'Профиль',exact:true})).toBeVisible();
  });
  test('Не загруженный итог нельзя перезаписать, новые правки не теряются при предыдущем сохранении',async({page,baseURL})=>{
    const api=process.env.E2E_API_URL!,id=width===390?'l-4':'l-5',url=api+'/lessons/'+id+'/record',headers={Origin:baseURL!};
    const original={covered:'Синтетический итог '+width,difficulties:'Пример трудности',nextTask:'Пример задания'};
    expect((await page.request.put(url,{headers,data:original})).status()).toBe(200);
    let unavailable=true,reads=0,writes=0,release!:()=>void;
    const gate=new Promise<void>(r=>{release=r});
    await page.route(url,async r=>{
      if(r.request().method()==='GET'){reads++;return unavailable?r.fulfill({status:503,json:{message:'Временная ошибка записи'}}):r.continue();}
      if(r.request().method()!=='PUT')return r.continue();
      writes++;const result=await r.fetch();expect(result.status()).toBe(200);
      await gate;return r.fulfill({response:result});
    });
    await page.goto('/tutor/lessons/'+id);
    await expect.poll(()=>reads).toBeGreaterThan(0);
    await expect(page.getByRole('alert').filter({hasText:/Не удалось загрузить данные занятия|Временная ошибка записи/})).toBeVisible();
    if(process.env.RECORD_CAPTURE)await page.screenshot({path:process.env.RECORD_CAPTURE+'-unavailable-'+width+'.png'});
    const covered=page.getByRole('textbox',{name:'Что разобрали',exact:true});
    await expect(covered).toHaveCount(0);
    await expect(page.getByRole('button',{name:'Сохранить итог',exact:true})).toHaveCount(0);expect(writes).toBe(0);
    unavailable=false;await page.getByRole('button',{name:'Повторить',exact:true}).click();
    await expect(covered).toHaveValue(original.covered);
    const first='Первая сохраненная версия '+width,second='Более поздняя правка '+width;
    await covered.fill(first);await page.getByRole('button',{name:'Обновить итог',exact:true}).click();
    try {await expect.poll(()=>writes).toBe(1);await covered.fill(second);}
    finally{release();}
    await expect(page.getByRole('button',{name:'Обновить итог',exact:true})).toBeEnabled();
    await expect(covered).toHaveValue(second);
    if(process.env.RECORD_CAPTURE)await page.screenshot({path:process.env.RECORD_CAPTURE+'-draft-'+width+'.png'});
    const saved=await(await page.request.get(url)).json() as LessonRecord;
    expect(saved.covered).toBe(first);expect(writes).toBe(1);
    expect(saved.nextTask).toBe(original.nextTask);await expectNoHorizontalScroll(page);
  });
  test('Потерянный результат изменения видимости плана не выдаёт старую приватность за подтвержденную',async({page,browser,baseURL})=>{
    const api=process.env.E2E_API_URL!,id=width===390?'l-1':'l-7',path=api+'/lessons/'+id,headers={Origin:baseURL!};
    const plan='Синтетический план '+width,initialShare=width===1440,desired=!initialShare;
    expect((await page.request.put(path+'/plan',{headers,data:{text:plan,share:initialShare}})).status()).toBe(200);
    const peer=await browser.newContext({baseURL}); await peer.route('**/*',r=>[baseURL,api].includes(new URL(r.request().url()).origin)?r.continue():r.abort());
    try{
      const student=await peer.newPage();await login(student,'student');
      const readStudent=async()=>await (await student.request.get(path+'/record')).json() as LessonRecord|null;
      expect((await readStudent())?.plan??'').toBe(initialShare?plan:'');
      let blocked=false,writes=0,reads=0;
      await page.route(path+'/record',r=>{if(r.request().method()==='GET'){reads++;return blocked?r.fulfill({status:503,json:{message:'Временная ошибка проверки'}}):r.continue()}return r.continue()});
      await page.route(path+'/plan',async r=>{
        if(r.request().method()!=='PUT')return r.continue();
        writes++;expect(r.request().postDataJSON()).toEqual({text:plan,share:desired});
        const result=await r.fetch();expect(result.status()).toBe(200);blocked=true;
        return r.fulfill({status:503,json:{message:'Подтверждение видимости потеряно'}});
      });
      await page.goto('/tutor/lessons/'+id);
      await expect(page.getByRole('textbox',{name:'План занятия',exact:true})).toHaveValue(plan);
      await page.getByRole('button',{name:desired?'Сохранить и показать ученику':'Сохранить для себя',exact:true}).click();
      await expect(page.getByRole('alert').filter({hasText:/Не удалось подтвердить видимость|Подтверждение видимости потеряно/})).toBeVisible();
      if(process.env.RECORD_CAPTURE)await page.screenshot({path:process.env.RECORD_CAPTURE+'-visibility-'+width+'.png'});
      const verify=page.getByRole('button',{name:'Проверить видимость',exact:true});
      await expect(verify).toBeVisible();
      await expect(page.getByText('План виден только вам.',{exact:true})).toHaveCount(0);
      await expect(page.getByText('Ученик видит этот план.',{exact:true})).toHaveCount(0);
      await expect(page.getByRole('button',{name:'Сохранить и показать ученику',exact:true})).toHaveCount(0);
      await expect(page.getByRole('button',{name:'Сохранить для себя',exact:true})).toHaveCount(0);
      const prior=reads;await verify.click();await expect.poll(()=>reads).toBeGreaterThan(prior);await expect(verify).toBeEnabled();expect(writes).toBe(1);
      expect((await readStudent())?.plan??'').toBe(desired?plan:'');
      blocked=false;await verify.click();
      await expect(page.getByText(desired?'Ученик видит этот план.':'План виден только вам.',{exact:true})).toBeVisible();
      await expect(verify).toHaveCount(0);expect(writes).toBe(1);
      expect((await readStudent())?.plan??'').toBe(desired?plan:'');
      await expectNoHorizontalScroll(page);
    }finally{await peer.close()}
  });
});
