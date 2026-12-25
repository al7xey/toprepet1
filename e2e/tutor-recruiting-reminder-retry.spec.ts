import { expect, test } from '@playwright/test';
import { login } from './helpers';

for (const failure of [503, 409]) {
  test('Напоминание о наборе: безопасная отмена после HTTP ' + failure, async ({page, baseURL}) => {
    const api=process.env.E2E_API_URL;
    const local=/^http:\/\/127\.0\.0\.1:\d+$/;
    test.skip(!local.test(baseURL ?? '') || !local.test(api ?? ''), 'Только изолированный Django-стенд');
    await login(page,'tutor');
    let revision=4, day:string|null='2030-01-18', writes=0, reads=0;
    const pro=()=>({revision,tier:'free',visibility:'closed',returnOn:day,trialUntil:null,paidUntil:null,price:499,receipt:null});
    await page.route(api+'/tutor/placement', async route=>{
      reads++;
      await route.fulfill({json:{visible:false,published:true,pro:pro()}});
    });
    await page.route(api+'/tutor/pro',async route=>{
      expect(route.request().method()).toBe('POST');
      const body=route.request().postDataJSON();
      expect(body).toMatchObject({action:'returnDate',returnOn:null,revision});
      if (++writes===1) {
        if(failure===409){revision++;day='2030-01-24';}
        await route.fulfill({status:failure,json:{message:failure===409?'Условия изменились. Обновите страницу.':'Временная ошибка сохранения'}});
      } else {
        revision++;day=null;
        await route.fulfill({json:pro()});
      }
    });
    await page.goto('/tutor/profile');
    await page.getByRole('link',{name:'Размещение',exact:true}).click();
    const date=page.getByLabel('Напомнить о наборе (МСК)');
    const cancel=page.getByRole('button',{name:'Не напоминать',exact:true});
    await expect(date).toHaveValue('2030-01-18');
    const initialReads=reads;
    await cancel.click();
    await expect(page.getByRole('alert')).toBeVisible();
    if(process.env.REMINDER_CAPTURE && failure===503) await page.screenshot({path:process.env.REMINDER_CAPTURE});
    await expect(date).toHaveValue(failure===409?'2030-01-24':'2030-01-18');
    expect(writes).toBe(1);
    expect(reads - initialReads).toBe(failure===409?1:0);
    await cancel.click();
    await expect(cancel).toHaveCount(0);
    await expect(date).toHaveValue('');
    expect(writes).toBe(2);
  });
}
