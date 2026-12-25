import {expect,test} from '@playwright/test';
import {login,expectNoHorizontalScroll} from './helpers';
const host=/^http:\/\/127\.0\.0\.1:\d+$/;
for(const width of [390,1440])test('Потерянное подтверждение добавления проверяется чтением без дубликата '+width,async({page,baseURL})=>{
  const api=process.env.E2E_API_URL??'';test.skip(!host.test(baseURL??'')||!host.test(api),'Temporary synthetic Django only');
  await page.setViewportSize({width,height:width===1440?900:844});await login(page,'tutor');await expect(page.getByRole('heading',{name:'Профиль',exact:true})).toBeVisible();await page.goto('/tutor/materials');
  const title='Проверочный материал повтор '+width,originalBody='Синтетическое упражнение',newBody='Более поздняя правка',listUrl=api+'/tutor/materials';let writes=0,reads=0,blocked=true,key='',createdId='';
  await page.route(listUrl,async r=>{if(r.request().method()!=='POST')return r.continue();writes++;key=r.request().headers()['idempotency-key']??'';expect(key).toMatch(/^[a-z0-9-]{36}$/i);const actual=await r.fetch();expect(actual.status()).toBe(201);createdId=(await actual.json()).id;return r.fulfill({status:503,json:{message:'Подтверждение публикации потеряно'}});});
  await page.route(url=>url.origin===api&&url.pathname==='/tutor/materials'&&url.searchParams.has('creationKey'),r=>{expect(r.request().method()).toBe('GET');expect(new URL(r.request().url()).searchParams.get('creationKey')).toBe(key);reads++;return blocked?r.fulfill({status:503,json:{message:'Временная ошибка проверки'}}):r.continue()});
  const titleField=page.getByRole('textbox',{name:'Название',exact:true}),body=page.getByRole('textbox',{name:'Текст материала',exact:true});await titleField.fill(title);await body.fill(originalBody);await page.getByRole('button',{name:'Добавить в анкету',exact:true}).click();
  const unknown=page.getByRole('alert').filter({hasText:'Не удалось подтвердить добавление'});await expect(unknown).toBeVisible();
  if(process.env.MATERIAL_CREATE_CAPTURE)await page.screenshot({path:process.env.MATERIAL_CREATE_CAPTURE+'-unknown-'+width+'.png'});
  const check=page.getByRole('button',{name:'Проверить добавление',exact:true});await expect(check).toBeVisible();await expect(page.getByRole('button',{name:'Добавить в анкету',exact:true})).toHaveCount(0);
  const before=reads;await check.click();await expect.poll(()=>reads).toBeGreaterThan(before);await expect(check).toBeEnabled();expect(writes).toBe(1);
  await body.fill(newBody);blocked=false;await check.click();await expect(page.getByRole('heading',{name:title,exact:true})).toHaveCount(1);await expect(body).toHaveValue(newBody);await expect(titleField).toHaveValue(title);expect(writes).toBe(1);
  const items=(await(await page.request.get(listUrl)).json()) as {id:string;title:string;body:string}[];const created=items.filter(m=>m.title===title);expect(created).toEqual([expect.objectContaining({id:createdId,body:originalBody})]);
  await page.getByRole('heading',{name:title,exact:true}).scrollIntoViewIfNeeded();if(process.env.MATERIAL_CREATE_CAPTURE)await page.screenshot({path:process.env.MATERIAL_CREATE_CAPTURE+'-single-'+width+'.png'});await expectNoHorizontalScroll(page);
});

test('После not_found поздний commit и явный повтор используют один ключ',async({page,baseURL})=>{
  const api=process.env.E2E_API_URL??'';test.skip(!host.test(baseURL??'')||!host.test(api),'Temporary synthetic Django only');
  await login(page,'tutor');await expect(page.getByRole('heading',{name:'Профиль',exact:true})).toBeVisible();await page.goto('/tutor/materials');
  const input={title:'Проверочный поздний commit',body:'Оригинальная отправленная версия',subject:''},listUrl=api+'/tutor/materials';const keys:string[]=[];
  await page.route(listUrl,r=>{if(r.request().method()!=='POST')return r.continue();keys.push(r.request().headers()['idempotency-key']??'');return keys.length===1?r.fulfill({status:503,json:{message:'Временный сбой'}}):r.continue()});
  const title=page.getByRole('textbox',{name:'Название',exact:true}),body=page.getByRole('textbox',{name:'Текст материала',exact:true});await title.fill(input.title);await body.fill(input.body);await page.getByRole('button',{name:'Добавить в анкету',exact:true}).click();
  const retry=page.getByRole('button',{name:'Повторить добавление',exact:true});await expect(retry).toBeVisible();expect(keys).toHaveLength(1);expect(keys[0]).toMatch(/^[a-z0-9-]{36}$/i);
  const receipt=await page.request.get(listUrl,{params:{creationKey:keys[0]}});expect(await receipt.json()).toEqual({status:'not_found'});
  // The actual first request completes late, just after the read returned not_found.
  const late=await page.request.post(listUrl,{headers:{Origin:baseURL!,'Idempotency-Key':keys[0]},data:input});expect(late.status()).toBe(201);const lateId=(await late.json()).id;
  await body.fill('Новая редакция');await retry.click();await expect(page.getByRole('heading',{name:input.title,exact:true})).toHaveCount(1);await expect(body).toHaveValue('Новая редакция');expect(keys).toEqual([keys[0],keys[0]]);
  const actual=(await(await page.request.get(listUrl)).json()) as {id:string;title:string;body:string}[];expect(actual.filter(m=>m.title===input.title)).toEqual([expect.objectContaining({id:lateId,body:input.body})]);
});

test('Подтверждение удаленного материала не воскрешает публикацию',async({page,baseURL})=>{
  const api=process.env.E2E_API_URL??'';test.skip(!host.test(baseURL??'')||!host.test(api),'Temporary synthetic Django only');
  await login(page,'tutor');await expect(page.getByRole('heading',{name:'Профиль',exact:true})).toBeVisible();await page.goto('/tutor/materials');
  const input={title:'Материал снят до подтверждения',body:'Синтетическое упражнение',subject:''},listUrl=api+'/tutor/materials';let writes=0,id='',key='',blocked=true;
  await page.route(listUrl,async r=>{if(r.request().method()!=='POST')return r.continue();writes++;key=r.request().headers()['idempotency-key']??'';const actual=await r.fetch();expect(actual.status()).toBe(201);id=(await actual.json()).id;return r.fulfill({status:503,json:{message:'Подтверждение потеряно'}})});
  await page.route(url=>url.origin===api&&url.pathname==='/tutor/materials'&&url.searchParams.has('creationKey'),r=>blocked?r.fulfill({status:503,json:{message:'Проверка недоступна'}}):r.continue());
  const title=page.getByRole('textbox',{name:'Название',exact:true}),body=page.getByRole('textbox',{name:'Текст материала',exact:true});await title.fill(input.title);await body.fill(input.body);await page.getByRole('button',{name:'Добавить в анкету',exact:true}).click();const check=page.getByRole('button',{name:'Проверить добавление',exact:true});await expect(check).toBeVisible();
  expect((await page.request.delete(listUrl+'/'+id,{headers:{Origin:baseURL!}})).status()).toBe(204);blocked=false;await check.click();await expect(page.getByText('Материал уже удалён',{exact:true})).toBeVisible();await expect(title).toHaveValue('');await expect(body).toHaveValue('');expect(writes).toBe(1);
  const receipt=await page.request.get(listUrl,{params:{creationKey:key}});expect(await receipt.json()).toEqual({status:'removed'});await expect(page.getByRole('heading',{name:input.title,exact:true})).toHaveCount(0);
});
