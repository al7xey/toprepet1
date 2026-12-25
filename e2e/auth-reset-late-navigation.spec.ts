import {expect, test} from '@playwright/test';

const loopback=/^http:\/\/127\.0\.0\.1:\d+$/;
const password='Synthetic-Reset-Only-Q39!';
const token='synthetic-recovery-token';
const next='/me/history';
for(const width of [390,1440]){
  test(`Запоздалый ответ сброса пароля не уводит с новой формы на ${width}px`,async({page,baseURL})=>{
    const api=process.env.E2E_API_URL;
    test.skip(!api||!loopback.test(api)||!loopback.test(baseURL??''),'Только локальный Django; POST перехватывается');
    await page.setViewportSize({width,height:width===390?844:900});
    let sent=0, release!:()=>void;
    const gate=new Promise<void>(resolve=>{release=resolve;});
    const endpoint=api+'/auth/password-reset/confirm';
    await page.route(endpoint,async route=>{
      expect(route.request().method()).toBe('POST');
      expect(route.request().postDataJSON()).toEqual({token,password});
      sent++;
      if(sent===1)await gate;
      await route.fulfill({status:200,json:{}});
    });
    const newLink='/reset-password?next='+encodeURIComponent(next);
    await page.goto(newLink+'&token='+token);
    await page.getByLabel('Новый пароль',{exact:true}).fill(password);
    await page.getByRole('button',{name:'Сохранить пароль',exact:true}).click();
    try{
      await expect.poll(()=>sent).toBe(1);
      const request=page.getByRole('link',{name:'Запросить новую ссылку',exact:true});
      await expect(request).toHaveAttribute('href',newLink);
      await request.click();
      await expect(page.getByRole('heading',{name:'Сброс пароля',exact:true})).toBeVisible();
      const email=page.getByLabel('Почта',{exact:true});
      await email.fill('local-recovery@example.invalid');
      const complete=page.waitForResponse(endpoint);
      release();
      const response=await complete;await response.finished();
      await page.evaluate(() => new Promise<void>(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve()))));
      // The completed request may arrive after the next recovery screen is already in use.
      await expect(page.getByRole('heading',{name:'Сброс пароля',exact:true})).toBeVisible();
      await expect(email).toHaveValue('local-recovery@example.invalid');
      await expect(page.getByRole('link',{name:'Вернуться ко входу',exact:true})).toHaveAttribute('href','/login?next='+encodeURIComponent(next));
      expect(sent).toBe(1);
    } finally {
      release();
      if(process.env.RESET_LATE_CAPTURE)await page.screenshot({path:process.env.RESET_LATE_CAPTURE+'-'+width+'.png'});
    }
    // A current confirmation still completes normally with the same continuation.
    await page.goto(newLink+'&token='+token);
    await page.getByLabel('Новый пароль',{exact:true}).fill(password);
    await page.getByRole('button',{name:'Сохранить пароль',exact:true}).click();
    await expect(page.getByRole('heading',{name:'Вход',exact:true})).toBeVisible();
    await expect(page.getByText('Пароль изменён. Войдите с новым паролем',{exact:true})).toBeVisible();
    expect(new URL(page.url()).searchParams.get('next')).toBe(next);
    expect(sent).toBe(2);
  });
}
