import {randomBytes,randomUUID} from 'node:crypto';
import {expect,test} from '@playwright/test';
import {SIGNUP_TERMS_VERSION} from '../frontend/src/new-design/lib/signup-terms';

for(const role of ['student','tutor'] as const) test(role+' · недоступный урок: выход к списку, временная ошибка повторяется',async({page,baseURL})=>{
  const api=process.env.E2E_API_URL;
  const local=/^http:\/\/127\.0\.0\.1:\d+$/;
  test.skip(!process.env.E2E_JOURNEY_TEST_DIR||!local.test(api??'')||!local.test(baseURL??''),'Изолированная база без реальных данных.');
  await page.setViewportSize({width:320,height:740});
  expect((await page.request.post(api+'/auth/signup',{headers:{Origin:baseURL!},data:{role,email:randomUUID()+'@example.invalid',password:randomBytes(32).toString('base64url'),name:'Учебный профиль',termsVersion:SIGNUP_TERMS_VERSION}})).status()).toBe(201);
  const list=role==='student'?'/me/lessons':'/tutor/lessons';
  const id='999999999',url=api+'/lessons/'+id;
  for(const end of role==='student'?['','/review','/problem']:['']){
    // Keep the initial mount unavailable (including StrictMode remounts); Retry contacts real Django.
    await page.route(url,r=>r.fulfill({status:503,headers:{'Access-Control-Allow-Origin':baseURL!,'Access-Control-Allow-Credentials':'true'},contentType:'application/json',body:JSON.stringify({detail:'Временная ошибка'})}));
    await page.goto(list+'/'+id+end);
    const retry=page.getByRole('button',{name:'Повторить',exact:true});
    await expect(retry).toBeVisible();
    await page.unroute(url);
    const response=page.waitForResponse(r=>r.url()===url&&r.request().method()==='GET');
    await retry.click();expect((await response).status()).toBe(404);
    await expect(page.getByRole('heading',{name:'Урок недоступен',exact:true})).toBeVisible();
    await expect(retry).toHaveCount(0);
    const back=page.getByRole('link',{name:'К моим урокам',exact:true});
    await expect(back).toHaveAttribute('href',list);await back.click();await expect(page).toHaveURL(new RegExp(list+'/?$'));
  }
});
