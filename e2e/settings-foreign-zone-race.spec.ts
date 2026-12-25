import {expect, test} from '@playwright/test';
import type {User} from '../frontend/src/new-design/api/types';
import {login} from './helpers';

const local=/^http:\/\/127\.0\.0\.1:\d+$/;
for(const width of [390,1440]){
  test(`Несохранённый иностранный пояс остаётся видимым после ответа предыдущего сохранения на ${width}px`,async({page,baseURL})=>{
    const api=process.env.E2E_API_URL;
    test.skip(!api||!local.test(api)||!local.test(baseURL??''),'Изолированное локальное приложение');
    const role=width===390?'student':'tutor';
    await page.setViewportSize({width,height:width===390?844:900});
    await login(page,role);
    const response=await page.request.get(api+'/auth/me');
    expect(response.ok()).toBe(true);
    let account:User={...(await response.json()),timezone:'Europe/Paris'};
    let release!:()=>void;
    const pending=new Promise<void>(resolve=>{release=resolve;});
    const writes: string[]=[];
    await page.route(api+'/auth/me',route=>route.fulfill({json:account}));
    await page.route(api+'/me',async route=>{
      if(route.request().method()!=='PATCH')return route.continue();
      const input=route.request().postDataJSON() as {name:string;timezone:string};
      writes.push(input.timezone);
      if(writes.length===1)await pending;
      account={...account,...input};
      await route.fulfill({json:account});
    });
    const path=role==='student'?'/me/account/settings':'/tutor/account/settings';
    await page.goto(path+'?section=data');
    const zone=page.getByLabel('Часовой пояс',{exact:true});
    const save=page.getByRole('button',{name:'Сохранить',exact:true});
    await expect(zone).toHaveValue('Europe/Paris');
    await zone.selectOption('Europe/Moscow');
    await save.click();
    try{
      await expect.poll(()=>writes).toEqual(['Europe/Moscow']);
      await zone.selectOption('Europe/Paris');
      await expect(zone).toHaveValue('Europe/Paris');
    }finally{release();}
    await expect(page.getByText('Отправленная версия сохранена. Новые правки ещё не сохранены.')).toBeVisible();
    if(process.env.ZONE_RACE_CAPTURE)await page.screenshot({path:process.env.ZONE_RACE_CAPTURE+'-'+width+'.png'});
    await expect(zone).toHaveValue('Europe/Paris');
    await expect(zone.locator('option:checked')).toContainText('Europe/Paris');
    // Comparing the new server value with the original choice must not remove it.
    await zone.selectOption('Europe/Moscow');
    await zone.selectOption('Europe/Paris');
    await save.click();
    await expect(page.getByRole('heading',{name:'Настройки',exact:true})).toBeVisible();
    await page.getByRole('button',{name:'Личные данные',exact:true}).click();
    await expect(zone).toHaveValue('Europe/Paris');
    expect(writes).toEqual(['Europe/Moscow','Europe/Paris']);
  });
}
