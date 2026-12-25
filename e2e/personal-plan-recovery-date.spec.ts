import {expect, test} from '@playwright/test';
import type { PersonalPractice } from '../frontend/src/new-design/api/types';
import {login} from './helpers';

const fixture: PersonalPractice = {
  preferred:'', requests:[], revision:4, topic:'math/fractions', active:true,
  topics:[{key:'math/fractions', subject:'Математика', title:'Дроби'}], trialEnd:null, paidEnd:null,
  schedule:{today:'2028-12-27', goal:'Повторить дроби', target:'2029-01-03', minutes:25, resumeOn:'2029-01-02', baseline:null, progress:[]},
  practice:{newCorrect:4,seen:5,total:8,errors:1,skips:0,nextRepeat:'2029-01-02T03:05:00Z'}
};
test.use({timezoneId:'America/Los_Angeles'});
for (const width of [390,1440]) {
  test(`Персональный план: ошибка, закрытый доступ и даты по профилю на ${width}px`,async({page,baseURL})=>{
    const api=process.env.E2E_API_URL;
    const local=/^http:\/\/127\.0\.0\.1:\d+$/;
    test.skip(!api||!local.test(api)||!local.test(baseURL??''),'Только изолированный Django-стенд');
    await page.setViewportSize({width,height:width===390?844:900});
    await login(page,'student');
    await page.route(api+'/auth/me', async route=>{
      const response=await route.fetch();
      const user=await response.json();
      await route.fulfill({response,json:{...user,timezone:'Asia/Tokyo'}});
    });
    let mode:'503'|'403'|'404'|'empty'|'ok'='503', writes=0, reads=0;
    let hold: Promise<void> | null = null;
    await page.route(api+'/me/practice',async route=>{
      if(route.request().method()!=='GET'){writes++;return route.abort();}
      reads++;
      if(hold)await hold;
      if(mode==='ok')return route.fulfill({json:fixture});
      if(mode==='empty')return route.fulfill({json:null});
      return route.fulfill({status:Number(mode),json:{message:'Служебное сообщение'}});
    });
    for(const url of ['/me/practice','/me/account']) {
      mode='503';
      let unlock!:()=>void;
      hold=new Promise<void>(resolve=>{unlock=resolve;});
      await page.goto(url);
      const card=page.getByRole('region',{name:'Персональная подготовка'});
      try {
        await expect(card.getByRole('region',{name:'Загрузка',exact:true})).toHaveAttribute('aria-busy','true');
      } finally { unlock(); hold=null; }
      const retry=card.getByRole('button',{name:'Загрузить план ещё раз'});
      await expect(card.getByRole('heading',{name:'Мой план подготовки'})).toBeVisible();
      await expect(card.getByRole('alert')).toHaveText('Не удалось загрузить план. Попробуйте ещё раз.');
      const before=reads;
      mode='ok';await retry.click();
      await expect(card.getByRole('heading',{name:'Продолжить подготовку'})).toBeVisible();
      expect(reads-before).toBe(1);
      await expect(card.locator('time[datetime="2029-01-02T03:05:00Z"]')).toHaveText(/2 янв.*12:05/);
      await expect(card.locator('time[datetime="2029-01-02"]')).toHaveText(/2 января 2029/);
      if(url==='/me/practice')await expect(card.locator('time[datetime="2029-01-03"]')).toHaveText(/3 января 2029/);
      for(const inaccessible of ['403','404'] as const){
        mode=inaccessible; await page.reload();
        await expect(card.getByText('План подготовки недоступен.',{exact:false})).toBeVisible();
        await expect(retry).toHaveCount(0);
        await expect(card.getByRole('link',{name:'Открыть тесты'})).toHaveAttribute('href','/learn');
        await expect(card).not.toContainText('Служебное сообщение');
        await expect(card).not.toContainText('Повторить дроби');
      }
      mode='empty';await page.reload();
      await expect(card.getByText('Персонального плана пока нет.',{exact:false})).toBeVisible();
    }
    expect(writes).toBe(0);
  });
}
