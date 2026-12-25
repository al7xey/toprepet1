import {expect,test} from '@playwright/test';
import {login} from './helpers';

const host=/^http:\/\/127\.0\.0\.1:\d+$/;
for(const {role,width,target,failRead} of [
  {role:'student',width:390,target:'tutor',failRead:false},
  {role:'tutor',width:1440,target:'student',failRead:true},
] as const){
  test(`Режим кабинета: потерянный ответ ${role} → ${target} на ${width}px`,async({page,baseURL})=>{
    const api=process.env.E2E_API_URL??'';
    test.skip(process.env.E2E_ROLE_SWITCH_PREVIEW!=='1'||!host.test(baseURL??'')||!host.test(api),'Только локальный sandbox с синтетическими аккаунтами');
    const origin=role==='student'?'/me/account':'/tutor/account',dest=target==='student'?'/me/account':'/tutor/account';
    await page.setViewportSize({width,height:900});await login(page,role);await page.goto(origin);
    const switcher=page.getByRole('button',{name:role==='student'?'Перейти в режим преподавателя':'Перейти в режим ученика',exact:true});
    await expect(switcher).toBeVisible();
    let posts=0,reads=0,readUnavailable=failRead;
    await page.route(api+'/auth/role',async route=>{
      expect(route.request().method()).toBe('POST'); posts++;
      expect(route.request().postDataJSON().role).toBe(target);
      const response=await route.fetch();expect(response.status()).toBe(200);
      expect((await response.json()).role).toBe(target);
      await route.abort(); // Server's existing session was updated, confirmation lost.
    });
    await page.route(api+'/auth/me',async route=>{
      if(route.request().method()==='GET'){
        reads++;
        if(readUnavailable){await route.fulfill({status:503,json:{message:'Временная ошибка проверки входа'}});return;}
      }
      await route.continue();
    });
    await switcher.click();
    // Capture the real original error and the revised route/blocked recovery state.
    await expect.poll(async()=>page.url().includes(dest)||await page.getByRole('alert').isVisible()||await page.getByRole('heading',{name:'Вход в кабинет'}).isVisible()).toBe(true);
    const real=(await page.request.get(api+'/auth/me')).json();
    expect((await real).role).toBe(target);
    expect(posts).toBe(1);
    if(!failRead&&page.url().includes(dest)) await expect(page.getByRole('region',{name:'Личные данные'})).toContainText('Репетитор');
    if(process.env.ROLE_CONFIRM_CAPTURE) await page.screenshot({path:`${process.env.ROLE_CONFIRM_CAPTURE}-${width}.png`,animations:'disabled'});
    if(failRead){
      await expect(page.getByRole('heading',{name:'Вход в кабинет',exact:true})).toBeVisible();
      await expect(switcher).toHaveCount(0);
      await expect(page.getByRole('region',{name:'Личные данные'})).toHaveCount(0);
      expect(posts).toBe(1);
      const retry=page.getByRole('button',{name:'Повторить',exact:true});await expect(retry).toBeVisible();
      readUnavailable=false;await retry.click();
    }
    await expect(page).toHaveURL(new RegExp(dest+'$'));
    await expect(page.getByRole('region',{name:'Личные данные'})).toContainText(target==='student'?'Ученик':'Репетитор');
    await expect(page.getByRole('button',{name:target==='student'?'Перейти в режим преподавателя':'Перейти в режим ученика',exact:true})).toBeVisible();
    expect(posts).toBe(1); expect(reads).toBeGreaterThanOrEqual(failRead?2:1);
    if(failRead&&process.env.ROLE_CONFIRM_CAPTURE) await page.screenshot({path:`${process.env.ROLE_CONFIRM_CAPTURE}-recovered-${width}.png`,animations:'disabled'});
    // A real role-gated route is now reachable, rather than 403 in the old workspace.
    const gated=target==='student'?'/me/requests':'/tutor/profile';
    const read=page.waitForResponse(response=>response.url()===api+gated&&response.request().method()==='GET');
    await page.goto(gated);
    expect((await read).status()).toBe(200);
    await expect(page.getByRole('heading',{name:target==='student'?'Мои заявки':'Моя анкета',exact:true})).toBeVisible();
    await expect(page.getByText('Временная ошибка проверки входа',{exact:true})).toHaveCount(0);
  });
}

test('Режим кабинета: отказ POST не создает ложную смену режима',async({page,baseURL})=>{
  const api=process.env.E2E_API_URL??'';
  test.skip(process.env.E2E_ROLE_SWITCH_PREVIEW!=='1'||!host.test(baseURL??'')||!host.test(api),'Только локальный sandbox с синтетическими аккаунтами');
  await login(page,'student');await page.goto('/me/account');
  const switcher=page.getByRole('button',{name:'Перейти в режим преподавателя',exact:true});await expect(switcher).toBeVisible();
  let posts=0,reads=0;
  await page.route(api+'/auth/role',route=>{posts++;return route.fulfill({status:403,json:{message:'Режим недоступен'}});});
  await page.route(api+'/auth/me',route=>{reads++;return route.continue();});
  await switcher.click();await expect(page.getByRole('alert')).toHaveText('Режим недоступен');
  await expect(page).toHaveURL(/\/me\/account$/);await expect(switcher).toBeEnabled();
  await expect(page.getByRole('region',{name:'Личные данные'})).toContainText('Ученик');
  expect(posts).toBe(1);expect(reads).toBeGreaterThanOrEqual(1);
});
