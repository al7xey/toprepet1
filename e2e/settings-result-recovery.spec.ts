import {expect,test,type Page} from '@playwright/test';
import {randomBytes,randomUUID} from 'node:crypto';
import {SIGNUP_TERMS_VERSION} from '../frontend/src/new-design/lib/signup-terms';

const host=/^http:\/\/127\.0\.0\.1:\d+$/;
async function isolatedAccount(page:Page,api:string,baseURL:string,role:'student'|'tutor'){
  const email='settings-'+randomUUID()+'@example.invalid',password=randomBytes(32).toString('base64url'),headers={Origin:baseURL};
  await page.context().route('**/*',route=>[baseURL,api].includes(new URL(route.request().url()).origin)?route.continue():route.abort());
  const signed=await page.request.post(api+'/auth/signup',{headers,data:{email,password,role,name:'Участник стенда',termsVersion:SIGNUP_TERMS_VERSION}});
  expect(signed.status()).toBe(201);
  if(!(await signed.json()).emailVerified){
    const proof=await page.request.get(api+'/_test/email-token',{params:{email,kind:'verify'}});expect(proof.status()).toBe(200);
    expect((await page.request.post(api+'/auth/verify',{headers,data:{token:(await proof.json()).token}})).status()).toBe(200);
  }
  return password;
}
const tile=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAEAAAABACAIAAAAlC+aJAAAAY0lEQVR4nO3PQQ3AIADAQMA8BlCA0ongcVnSU9DOfe74s6UDXjWgNaA1oDWgNaA1oDWgNaA1oDWgNaA1oDWgNaA1oDWgNaA1oDWgNaA1oDWgNaA1oDWgNaA1oDWgNaA1oDWgfSGLAj0RyNqpAAAAAElFTkSuQmCC','base64');
for(const {role,width,blocked} of [{role:'student',width:390,blocked:false},{role:'tutor',width:1440,blocked:true}] as const){
  const settings=role==='student'?'/me/account/settings':'/tutor/account/settings';
  test(`Настройки: потеря подтверждения личных данных ${width}px`,async({page,baseURL})=>{
    const api=process.env.E2E_API_URL??'';
    test.skip(!host.test(baseURL??'')||!host.test(api),'Только локальный Django с синтетическими аккаунтами');
    await page.setViewportSize({width,height:900});await isolatedAccount(page,api,baseURL!,role);await page.goto(settings+'?section=data');
    const main=page.getByRole('main'),name=main.getByRole('textbox',{name:'Имя',exact:true});
    const zone=main.getByLabel('Часовой пояс'),save=main.getByRole('button',{name:'Сохранить',exact:true});
    const check=main.getByRole('button',{name:'Проверить сохранение',exact:true});
    const submitted=`Локальное имя ${width}`,fresh=`Несохраненное имя ${width}`;
    await name.fill(submitted);await zone.selectOption('Europe/Samara');
    let writes=0,reads=0,failRead=blocked;
    await page.route(api+'/me',async route=>{
      if(route.request().method()!=='PATCH') return route.continue();
      writes++;
      if(writes>1) return route.continue();
      const response=await route.fetch();expect(response.status()).toBe(200);expect((await response.json()).name).toBe(submitted);
      await route.abort();
    });
    await page.route(api+'/auth/me',route=>{
      if(route.request().method()==='GET'){reads++;if(failRead)return route.fulfill({status:503,json:{message:'Временная ошибка проверки'}});}
      return route.continue();
    });
    await save.click();
    await expect.poll(async()=>await main.getByRole('alert').isVisible()||await main.getByRole('heading',{name:'Настройки',exact:true}).isVisible()).toBe(true);
    expect((await (await page.request.get(api+'/auth/me')).json()).name).toBe(submitted);
    if(!blocked&&await main.getByRole('heading',{name:'Настройки',exact:true}).isVisible()){
      await main.getByRole('button',{name:'Личные данные',exact:true}).click();await expect(name).toHaveValue(submitted);
    }
    if(process.env.SETTINGS_RECOVERY_CAPTURE)await page.screenshot({path:`${process.env.SETTINGS_RECOVERY_CAPTURE}-data-${width}.png`,animations:'disabled'});
    if(blocked){
      await expect(check).toBeVisible();await expect(save).toHaveCount(0);expect(writes).toBe(1);
      await name.fill(fresh);await check.click();await expect.poll(()=>reads).toBeGreaterThanOrEqual(2);await expect(check).toBeEnabled();expect(writes).toBe(1);
      failRead=false;await check.click();
      await expect(name).toHaveValue(fresh);await expect(save).toBeEnabled();
      await expect(page.getByText('Отправленная версия сохранена. Новые правки ещё не сохранены.')).toBeVisible();
      expect((await (await page.request.get(api+'/auth/me')).json()).name).toBe(submitted);
      expect(writes).toBe(1);await save.click();await expect(main.getByRole('heading',{name:'Настройки',exact:true})).toBeVisible();
      await main.getByRole('button',{name:'Личные данные',exact:true}).click();await expect(name).toHaveValue(fresh);
    }else{
      await expect(name).toHaveValue(submitted);await expect(main.getByRole('alert')).toHaveCount(0);
      // A stale local session would reset the form here, without any browser reload.
      await main.getByRole('button',{name:'Назад',exact:true}).click();
      await main.getByRole('button',{name:'Личные данные',exact:true}).click();
      await expect(name).toHaveValue(submitted);
    }
    await expect(zone).toHaveValue('Europe/Samara');expect(reads).toBeGreaterThanOrEqual(1);
  });

  test(`Настройки: потеря подтверждения фотографии ${width}px`,async({page,baseURL})=>{
    const api=process.env.E2E_API_URL??'';
    test.skip(!host.test(baseURL??'')||!host.test(api),'Только локальный Django с синтетическими аккаунтами');
    await page.setViewportSize({width,height:900});await isolatedAccount(page,api,baseURL!,role);await page.goto(settings+'?section=data');
    const main=page.getByRole('main'),pick=main.getByLabel('Изменить фото'),check=main.getByRole('button',{name:'Проверить фото',exact:true});
    const name=main.getByRole('textbox',{name:'Имя',exact:true});await name.fill('Несохраненное имя');
    let writes=0,reads=0,failRead=blocked,actualPhoto='';
    const mediaRequest=page.waitForRequest(request=>!!actualPhoto&&request.url()===actualPhoto&&request.resourceType()==='image');
    await page.route(api+'/me/photo',async route=>{
      // WebKit interception does not expose multipart File bytes consistently.
      // Forward exactly the known synthetic file through the same authenticated context;
      // the intercepted browser request is never sent as a second write.
      expect(route.request().method()).toBe('POST');
      expect(route.request().headers()['content-type']).toContain('multipart/form-data');
      writes++;
      const response=await page.request.post(api+'/me/photo',{headers:{Origin:baseURL!},multipart:{file:{name:'synthetic-tile.png',mimeType:'image/png',buffer:tile}}});
      expect(response.status()).toBe(200);actualPhoto=(await response.json()).photo;expect(actualPhoto).toContain('/photos/');await route.abort();
    });
    await page.route(api+'/auth/me',route=>{
      if(route.request().method()==='GET'){reads++;if(failRead)return route.fulfill({status:503,json:{message:'Временная ошибка проверки'}});}
      return route.continue();
    });
    await pick.setInputFiles({name:'synthetic-tile.png',mimeType:'image/png',buffer:tile});
    await expect.poll(async()=>await main.getByRole('alert').isVisible()||await page.getByText('Отображается актуальное фото',{exact:true}).isVisible()).toBe(true);
    if(blocked||await main.getByRole('alert').isVisible()){
      if(process.env.SETTINGS_RECOVERY_CAPTURE)await page.screenshot({path:`${process.env.SETTINGS_RECOVERY_CAPTURE}-photo-${width}.png`,animations:'disabled'});
    }
    if(blocked){
      await expect(check).toBeVisible();await expect(pick).toBeDisabled();expect(writes).toBe(1);
      await check.click();await expect.poll(()=>reads).toBeGreaterThanOrEqual(2);await expect(check).toBeEnabled();expect(writes).toBe(1);
      failRead=false;await check.click();
    }
    const portrait=main.locator('.trk-settings-who img');
    await expect(portrait).toHaveAttribute('src',actualPhoto);
    const imageResponse=await page.request.get(actualPhoto,{headers:{Origin:baseURL!}});
    expect(imageResponse.status()).toBe(200);
    expect(imageResponse.headers()['access-control-allow-origin']).toBe(baseURL);
    expect(imageResponse.headers()['cross-origin-resource-policy']).toBe('same-site');
    const imageHeaders=await (await mediaRequest).allHeaders();
    expect(imageHeaders.origin).toBe(baseURL);expect(imageHeaders.cookie).toBeUndefined();
    await expect(portrait).toHaveAttribute('crossorigin','anonymous');
    await expect.poll(()=>portrait.evaluate((img:HTMLImageElement)=>img.complete&&img.naturalWidth===64)).toBe(true);
    if(process.env.SETTINGS_RECOVERY_CAPTURE)await page.screenshot({path:`${process.env.SETTINGS_RECOVERY_CAPTURE}-photo-${blocked?'recovered-':''}${width}.png`,animations:'disabled'});
    await expect(pick).toBeEnabled();await expect(name).toHaveValue('Несохраненное имя');
    expect(writes).toBe(1);expect(reads).toBeGreaterThanOrEqual(1);
    expect((await (await page.request.get(api+'/auth/me')).json()).photo).toBe(actualPhoto);
  });

  test(`Настройки: потеря подтверждения пароля ${width}px`,async({page,baseURL})=>{
    const api=process.env.E2E_API_URL??'';
    test.skip(!host.test(baseURL??'')||!host.test(api),'Только локальный Django с синтетическими аккаунтами');
    await page.setViewportSize({width,height:900});const originalPassword=await isolatedAccount(page,api,baseURL!,role);await page.goto(settings+'?section=password');
    const main=page.getByRole('main'),current=main.getByLabel('Текущий пароль'),next=main.getByLabel('Новый пароль');
    let writes=0,unexpected=0;
    page.on('request',req=>{
      if(req.method()==='POST'&&[api+'/auth/login',api+'/auth/logout',api+'/auth/password-reset'].includes(req.url()))unexpected++;
    });
    await page.route(api+'/me/password',async route=>{
      writes++;const response=await route.fetch();expect(response.status()).toBe(200);expect((await response.json()).ok).toBe(true);await route.abort();
    });
    await current.fill(originalPassword);await next.fill('New-local-fixture-pass-42!');await main.getByRole('button',{name:'Сменить пароль',exact:true}).click();
    await expect(main.getByRole('alert')).toBeVisible();
    if(process.env.SETTINGS_RECOVERY_CAPTURE)await page.screenshot({path:`${process.env.SETTINGS_RECOVERY_CAPTURE}-password-${width}.png`,animations:'disabled'});
    await expect(main.getByText('Не удалось подтвердить смену пароля',{exact:true})).toBeVisible();
    await expect(current).toHaveCount(0);await expect(next).toHaveCount(0);
    await expect(main.getByRole('button',{name:'Сменить пароль',exact:true})).toHaveCount(0);
    expect(writes).toBe(1);expect(unexpected).toBe(0);
    if(blocked){
      await main.getByRole('link',{name:'Восстановить пароль',exact:true}).click();await expect(page).toHaveURL(/\/reset-password/);
    }else{
      await main.getByRole('button',{name:'К настройкам',exact:true}).click();await expect(main.getByRole('heading',{name:'Настройки',exact:true})).toBeVisible();
      await main.getByRole('button',{name:'Сменить пароль',exact:true}).click();
      await expect(main.getByText('Не удалось подтвердить смену пароля',{exact:true})).toBeVisible();
      await expect(main.getByLabel('Текущий пароль')).toHaveCount(0);
    }
    expect(writes).toBe(1);expect(unexpected).toBe(0);
  });
}

test('Настройки: подтвержденное чтение отличает несохраненные имя и фото от сохраненных',async({page,baseURL})=>{
  const api=process.env.E2E_API_URL??'';
  test.skip(!host.test(baseURL??'')||!host.test(api),'Только локальный Django с синтетическими аккаунтами');
  await isolatedAccount(page,api,baseURL!,'tutor');await page.goto('/tutor/account/settings?section=data');
  const main=page.getByRole('main'),name=main.getByRole('textbox',{name:'Имя',exact:true});
  const initial=await name.inputValue();const changed='Подготовленное имя';let dataWrites=0,photoWrites=0;
  await page.route(api+'/me',route=>{
    if(route.request().method()==='PATCH'&&++dataWrites===1)return route.abort();
    return route.continue();
  });
  await name.fill(changed);await main.getByRole('button',{name:'Сохранить',exact:true}).click();
  await expect(main.getByRole('alert')).toHaveText('Изменение не подтверждено. Проверьте данные перед сохранением.');
  await expect(name).toHaveValue(changed);expect(dataWrites).toBe(1);
  expect((await (await page.request.get(api+'/auth/me')).json()).name).toBe(initial);
  await main.getByRole('button',{name:'Сохранить',exact:true}).click();
  await expect(main.getByRole('heading',{name:'Настройки',exact:true})).toBeVisible();expect(dataWrites).toBe(2);
  await main.getByRole('button',{name:'Личные данные',exact:true}).click();await expect(name).toHaveValue(changed);
  const initialPhoto=(await (await page.request.get(api+'/auth/me')).json()).photo;
  await page.route(api+'/me/photo',route=>{photoWrites++;return route.abort();});
  const pick=main.getByLabel('Изменить фото');
  await pick.setInputFiles({name:'synthetic-tile.png',mimeType:'image/png',buffer:tile});
  await expect(main.getByRole('alert')).toHaveText('Загрузка не подтверждена.');
  await expect(pick).toBeEnabled();expect(photoWrites).toBe(1);
  expect((await (await page.request.get(api+'/auth/me')).json()).photo).toBe(initialPhoto);
});
