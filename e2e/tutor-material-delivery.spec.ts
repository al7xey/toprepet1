import {expect,test} from '@playwright/test';
import {login,expectNoHorizontalScroll} from './helpers';
const host=/^http:\/\/127\.0\.0\.1:\d+$/;
for(const width of [390,1440]) test('Удаленный материал сверяется без повторного DELETE '+width,async({page,baseURL})=>{
  const api=process.env.E2E_API_URL??'';
  test.skip(!host.test(baseURL??'')||!host.test(api),'Только временный локальный Django с синтетическим материалом');
  await page.setViewportSize({width,height:width===390?844:900});await login(page,'tutor');
  const material={title:'Проверочный материал '+width,subject:'Английский язык',body:'Синтетический текст упражнения.'};
  const created=await page.request.post(api+'/tutor/materials',{headers:{Origin:baseURL!},data:material});expect(created.status()).toBe(201);
  const original=await created.json() as {id:string};
  let reads=0,writes=0,blocked=false;
  await page.route(api+'/tutor/materials',r=>{if(r.request().method()==='GET'){reads++;if(blocked)return r.fulfill({status:503,json:{message:'Временная ошибка проверки'}})}return r.continue()});
  await page.route(api+'/tutor/materials/'+original.id,async r=>{expect(r.request().method()).toBe('DELETE');writes++;const result=await r.fetch();expect(result.status()).toBe(204);blocked=true;return r.fulfill({status:503,json:{message:'Подтверждение удаления потеряно'}})});
  await page.goto('/tutor/materials');await page.getByRole('button',{name:`Удалить материал «${material.title}»`}).click();
  const dialog=page.getByRole('dialog');await dialog.getByRole('button',{name:'Удалить',exact:true}).click();
  await expect(dialog.getByRole('alert')).toBeVisible();
  if(process.env.MATERIAL_DELIVERY_CAPTURE)await page.screenshot({path:process.env.MATERIAL_DELIVERY_CAPTURE+'-'+width+'.png'});
  const verify=dialog.getByRole('button',{name:'Проверить удаление',exact:true});await expect(verify).toBeVisible();await expect(dialog.getByRole('button',{name:'Удалить',exact:true})).toHaveCount(0);
  // Dismissing a failed dialog must not forget the pending confirmation or re-enable DELETE.
  await dialog.getByRole('button',{name:'Не сейчас',exact:true}).click();
  await expect(dialog).toHaveCount(0);
  await page.getByRole('button',{name:`Проверить удаление материала «${material.title}»`}).click();
  await expect(verify).toBeVisible();
  const prior=reads;await verify.click();await expect.poll(()=>reads).toBeGreaterThan(prior);await expect(verify).toBeEnabled();expect(writes).toBe(1);
  blocked=false;await verify.click();await expect(dialog).toHaveCount(0);await expect(page.getByRole('button',{name:`Удалить материал «${material.title}»`})).toHaveCount(0);expect(writes).toBe(1);
  const list=await(await page.request.get(api+'/tutor/materials')).json() as {id:string}[];expect(list.some(m=>m.id===original.id)).toBe(false);await expectNoHorizontalScroll(page);
});


test('Неизвестный список не разрешает добавление и явно восстанавливается после чтения',async({page,baseURL})=>{
  const api=process.env.E2E_API_URL??'';
  test.skip(!host.test(baseURL??'')||!host.test(api),'Только временный локальный Django');
  await page.setViewportSize({width:390,height:844});await login(page,'tutor');
  let blocked=true,posts=0;
  await page.route(api+'/tutor/materials',r=>{
    if(r.request().method()==='POST')posts++;
    if(blocked&&r.request().method()==='GET')return r.fulfill({status:503,json:{message:'Временная ошибка загрузки'}});
    return r.continue();
  });
  await page.goto('/tutor/materials');await expect(page.getByText('Временная ошибка загрузки',{exact:true})).toBeVisible();
  await expect(page.getByRole('textbox',{name:'Название',exact:true})).toHaveCount(0);
  blocked=false;await page.getByRole('button',{name:'Повторить',exact:true}).click();
  await expect(page.getByRole('textbox',{name:'Название',exact:true})).toBeVisible();
  await page.getByRole('textbox',{name:'Название',exact:true}).fill('Тест после чтения');
  await page.getByRole('textbox',{name:'Текст материала',exact:true}).fill('Синтетическое упражнение');
  await expect(page.getByRole('button',{name:'Добавить в анкету',exact:true})).toBeEnabled();expect(posts).toBe(0);await expectNoHorizontalScroll(page);
});
