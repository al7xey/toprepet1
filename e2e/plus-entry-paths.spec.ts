import {randomUUID,randomBytes} from 'node:crypto';
import {expect,test} from '@playwright/test';
import {SIGNUP_TERMS_VERSION} from '../frontend/src/new-design/lib/signup-terms';

test('Обычный вход Плюса продолжает одну выбранную задачу; глубокие ссылки в тест и чаты не перехватываются',async({browser,baseURL,page})=>{
  const api=process.env.E2E_API_URL;
  test.skip(!process.env.E2E_JOURNEY_TEST_DIR||!/^http:\/\/127\.0\.0\.1:\d+$/.test(api??'')||!/^http:\/\/127\.0\.0\.1:\d+$/.test(baseURL??''),'Изолированная локальная БД');
  const email=randomUUID()+'@example.invalid',password=randomBytes(32).toString('base64url'),headers={Origin:baseURL!};
  expect((await page.request.post(api+'/auth/signup',{headers,data:{role:'student',email,password,name:'Ученик стенда',termsVersion:SIGNUP_TERMS_VERSION}})).status()).toBe(201);
  const plan=await (await page.request.get(api+'/me/practice')).json();
  const trial=await (await page.request.post(api+'/me/practice',{headers,data:{revision:plan.revision,action:'trial'}})).json();
  const chosen=await (await page.request.post(api+'/me/practice',{headers,data:{revision:trial.revision,action:'choose',topic:trial.topics[0].key}})).json();
  const q=chosen.practice.question;expect(q.prompt.length).toBeGreaterThan(4);
  for(const destination of [null,'/me/chats','/learn/math/percent?practice=library']){
    const ctx=await browser.newContext({baseURL,viewport:page.viewportSize()??undefined,hasTouch:(page.viewportSize()?.width??999)<500});
    const tab=await ctx.newPage();
    await tab.goto(destination?'/login?next='+encodeURIComponent(destination):'/login');
    await tab.locator('input[type=email]').fill(email);await tab.locator('input[type=password]').fill(password);
    await tab.locator('form button[type=submit]').click();
    if(!destination){
      await expect(tab).toHaveURL(/\/me\/account\/?$/);
      const box=tab.getByRole('region',{name:'Персональная подготовка'});
      await expect(box.getByText(q.prompt,{exact:true})).toBeVisible();
      await expect(box.getByRole('button',{name:'Пропустить',exact:true})).toHaveCount(1);
      for(const opt of q.options)await expect(box.getByRole('button',{name:opt,exact:true})).toHaveCount(1);
    }else{
      await expect.poll(()=>new URL(tab.url()).pathname.replace(/\/$/,'')+new URL(tab.url()).search).toBe(destination);
      await expect(tab.getByRole('region',{name:'Персональная подготовка'})).toHaveCount(0);
    }
    await ctx.close();
  }
  const current=await (await page.request.get(api+'/me/practice')).json();
  expect(current.practice.question).toEqual(q);expect(current.practice.seen).toBe(0);
});
