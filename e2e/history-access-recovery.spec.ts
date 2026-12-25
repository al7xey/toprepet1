import { expect, test, type Page, type Route } from '@playwright/test';
import { expectNoHorizontalScroll } from './helpers';
import path from 'node:path';

type Share = {id:string;tutorId:string;recordIds:string[]};
const endpoint='/me/history-shares', recipient='anna-sokolova';
const local=/^http:\/\/127\.0\.0\.1:\d+$/;
async function setup(page:Page, baseURL:string|undefined){
  const api=process.env.E2E_API_URL;
  test.skip(!process.env.E2E_JOURNEY_TEST_DIR || !local.test(api??'') || !local.test(baseURL??''),'Only isolated synthetic Django');
  const headers={Origin:baseURL!};
  const teacher=await page.context().browser()!.newContext();
  try {
    expect((await teacher.request.post(api+'/auth/login',{headers,data:{email:'ekaterina@toprepet.ru',password:'demo'}})).ok()).toBe(true);
    for(const n of [4,5]) expect((await teacher.request.put(api+'/lessons/l-'+n+'/record',{headers,data:{covered:'Синтетическая запись '+n,difficulties:'',nextTask:''}})).status()).toBe(200);
  } finally {await teacher.close();}
  expect((await page.request.post(api+'/auth/login',{headers,data:{email:'olga@mail.ru',password:'demo'}})).ok()).toBe(true);
  const access=async()=>await (await page.request.get(api+endpoint)).json() as Share[];
  for(const share of await access()) expect((await page.request.delete(api+endpoint+'/'+share.id,{headers})).status()).toBe(204);
  const records=(await (await page.request.get(api+'/me/learning-history')).json()).items as {id:string;lessonId:string}[];
  const ids=[4,5].map(n=>records.find(row=>row.lessonId==='l-'+n)!.id);
  expect(ids.every(Boolean)).toBe(true);
  const grant=async(tutorId:string,recordIds:string[])=>{
    const response=await page.request.post(api+endpoint,{headers,data:{tutorId,recordIds}});
    expect(response.status()).toBe(201);
    return await response.json() as Share;
  };
  return {api:api!,access,ids,grant};
}
async function choose(page:Page,count:number){
  await page.goto('/me/history');
  await expect(page.getByRole('heading',{name:'История обучения',exact:true})).toBeVisible();
  for(const n of Array.from({length:count},(_,i)=>4+i)){
    await page.locator('.lh-record').filter({hasText:'Синтетическая запись '+n}).getByRole('checkbox').check();
  }
  await page.getByRole('button',{name:'Передать другому репетитору'}).click();
  const dialog=page.getByRole('dialog',{name:'Передать записи репетитору'});
  await dialog.getByLabel('Репетитор',{exact:true}).selectOption(recipient);
  return dialog;
}
async function lost(route:Route,forward:boolean,expected:number){
  if(forward){const response=await route.fetch();expect(response.status()).toBe(expected);await route.fulfill({response,status:503,json:{message:'Синтетическая потеря ответа'}});}
  else await route.fulfill({status:503,json:{message:'Синтетическая потеря ответа'}});
}
async function capture(page:Page,name:string){
  const dir=process.env.HISTORY_ACCESS_PROOF;
  if(dir)await page.screenshot({path:path.join(dir,name+'-'+test.info().project.name+'.png')});
}
const section=(page:Page)=>page.getByRole('region',{name:'Кто видит ваши записи'});
test.afterEach(async({page,baseURL})=>{
  const api=process.env.E2E_API_URL;
  if(!process.env.E2E_JOURNEY_TEST_DIR || !local.test(api??'') || !local.test(baseURL??''))return;
  const response=await page.request.get(api+endpoint);
  if(!response.ok())return;
  for(const grant of await response.json() as Share[])expect((await page.request.delete(api+endpoint+'/'+grant.id,{headers:{Origin:baseURL!}})).status()).toBe(204);
});
test('передача: потерян ответ успешной записи, точный получатель проверяется чтением',async({page,baseURL})=>{
  const {api,access,ids}=await setup(page,baseURL);
  await page.setViewportSize({width:390,height:844});
  const dialog=await choose(page,2);let posts=0,reads=0;
  await page.route(api+endpoint,async route=>{
    if(route.request().method()==='POST'){posts++;return lost(route,true,201);}
    reads++;return route.continue();
  });
  await dialog.getByRole('button',{name:'Передать',exact:true}).click();
  await expect.poll(async()=> (await access()).find(s=>s.tutorId===recipient)?.recordIds.sort()).toEqual([...ids].sort());
  // Settled UI is either the erroneous alert on baseline or the confirmed access list on the fixed app.
  await expect(dialog.getByRole('alert').or(section(page))).toBeVisible();
  if(await section(page).isVisible())await section(page).scrollIntoViewIfNeeded();
  await capture(page,'share-lost');
  await expect(dialog).toHaveCount(0);
  await expect(section(page)).toContainText('Анна Соколова');
  await expect(section(page)).toContainText('Открыт доступ к записям: 2');
  expect(posts).toBe(1);expect(reads).toBeGreaterThan(0);
  await expectNoHorizontalScroll(page);
});

test('передача: частичный или другой получатель не означает успех, после сбоя чтения только ручная проверка',async({page,baseURL})=>{
  const {api,access,ids,grant}=await setup(page,baseURL);
  await page.setViewportSize({width:320,height:844});
  await grant(recipient,[ids[0]]);
  await grant('dmitry-volkov',ids);
  const dialog=await choose(page,2);let posts=0,reads=0;
  await page.route(api+endpoint,async route=>{
    if(route.request().method()==='POST'){posts++;return lost(route,false,201);}
    if(++reads===1)return route.fulfill({status:503,json:{message:'Сбой проверки'}});
    return route.continue();
  });
  await dialog.getByRole('button',{name:'Передать',exact:true}).click();
  const retry=dialog.getByRole('button',{name:'Проверить доступ',exact:true});
  await expect(retry).toBeVisible();
  await expect(dialog.getByRole('button',{name:'Передать',exact:true})).toBeDisabled();
  await expect(dialog.getByLabel('Репетитор',{exact:true})).toBeDisabled();
  await capture(page,'partial-unknown');
  await retry.click();
  await expect(dialog.getByRole('alert')).toContainText('Не все выбранные записи');
  await expect(dialog.getByRole('button',{name:'Передать',exact:true})).toBeEnabled();
  await expect(dialog.getByLabel('Репетитор',{exact:true})).toHaveValue(recipient);
  expect(posts).toBe(1);
  expect((await access()).find(s=>s.tutorId===recipient)?.recordIds).toEqual([ids[0]]);
  await expectNoHorizontalScroll(page);
  await dialog.getByRole('button',{name:'Не передавать'}).click();
  await expect(dialog).toHaveCount(0);
});

test('отзыв: потерян успешный DELETE; до подтвержденного чтения доступ неизвестен и повтор блокируется',async({page,baseURL})=>{
  const {api,access,ids,grant}=await setup(page,baseURL);
  await page.setViewportSize({width:390,height:844});
  const share=await grant(recipient,ids);
  await page.goto('/me/history');
  const region=section(page);
  await expect(region).toContainText('Анна Соколова');let deletes=0,reads=0;
  await page.route(api+endpoint+'/'+share.id,async route=>{deletes++;return lost(route,true,204);});
  await page.route(api+endpoint,async route=>{
    if(++reads===1)return route.fulfill({status:503,json:{message:'Сбой проверки'}});
    return route.continue();
  });
  await region.getByRole('button',{name:'Отозвать доступ'}).click();
  await expect.poll(async()=>await access()).toEqual([]);
  await expect(region.getByRole('alert')).toBeVisible();
  await capture(page,'revoke-unknown');
  await expect(region.getByRole('button',{name:'Отозвать доступ'})).toHaveCount(0);
  await region.getByRole('button',{name:'Проверить доступ',exact:true}).click();
  await expect(region).toHaveCount(0);
  expect(deletes).toBe(1);expect(reads).toBe(2);
  await expectNoHorizontalScroll(page);
});

test('права остаются прежними: чужие записи и отзыв недоступны, 403 не превращается в успех',async({page,baseURL})=>{
  const {api,access,ids,grant}=await setup(page,baseURL);
  await page.setViewportSize({width:390,height:844});
  const share=await grant(recipient,ids);
  const other=await page.context().browser()!.newContext();
  const headers={Origin:baseURL!};
  try{
    expect((await other.request.post(api+'/auth/login',{headers,data:{email:'irina.demo@mail.ru',password:'demo'}})).ok()).toBe(true);
    expect(await (await other.request.get(api+endpoint)).json()).toEqual([]);
    expect((await other.request.delete(api+endpoint+'/'+share.id,{headers})).status()).toBe(404);
    expect((await other.request.post(api+endpoint,{headers,data:{tutorId:recipient,recordIds:ids}})).status()).toBe(400);
  }finally{await other.close();}
  const dialog=await choose(page,2);let posts=0,reads=0;
  await page.route(api+endpoint,async route=>{
    if(route.request().method()==='POST'){posts++;return route.fulfill({status:403,json:{message:'Доступ запрещён'}});}
    reads++;return route.continue();
  });
  await dialog.getByRole('button',{name:'Передать',exact:true}).click();
  await expect(dialog.getByRole('alert')).toContainText('Доступ запрещён');
  await expect(dialog).toBeVisible();
  expect(posts).toBe(1);expect(reads).toBe(0);
  expect((await access()).find(s=>s.id===share.id)?.recordIds.sort()).toEqual([...ids].sort());
  await expectNoHorizontalScroll(page);
  await dialog.getByRole('button',{name:'Не передавать'}).click();
});

test.describe('Desktop 1440: реальная передача и отзыв доступа',()=>{
  test.use({viewport:{width:1440,height:900},hasTouch:false,isMobile:false});
  test('успешная запись и отзыв после потерянного ответа без повторной операции',async({page,baseURL})=>{
    const {api,access,ids}=await setup(page,baseURL);
    expect(await page.evaluate(()=>matchMedia('(pointer:fine)').matches)).toBe(true);
    const dialog=await choose(page,2);let posts=0,deletes=0;
    await page.route(api+endpoint,async route=>{
      if(route.request().method()==='POST'){posts++;return lost(route,true,201);}
      return route.continue();
    });
    await dialog.getByRole('button',{name:'Передать',exact:true}).click();
    await expect(dialog).toHaveCount(0);
    const region=section(page);
    await expect(region).toContainText('Открыт доступ к записям: 2');
    const share=(await access()).find(row=>row.tutorId===recipient)!;
    expect(share.recordIds.sort()).toEqual([...ids].sort());
    await region.scrollIntoViewIfNeeded();
    await capture(page,'share-confirmed-desktop');
    await page.route(api+endpoint+'/'+share.id,async route=>{deletes++;return lost(route,true,204);});
    await region.getByRole('button',{name:'Отозвать доступ'}).click();
    await expect(region).toHaveCount(0);
    expect(await access()).toEqual([]);
    expect(posts).toBe(1);expect(deletes).toBe(1);
    await expectNoHorizontalScroll(page);
  });
});
