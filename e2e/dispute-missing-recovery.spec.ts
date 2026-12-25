import {test,expect} from '@playwright/test';
import {login} from './helpers';

for (const role of ['student','tutor'] as const) {
  test(`unavailable dispute returns ${role} to lessons without repeated retry`,async({page})=>{
    const base=role==='student'?'/me':'/tutor';
    await page.setViewportSize({width:320,height:740});
    await login(page,role);
    await page.goto(base+'/disputes/missing');
    await expect(page.getByRole('heading',{name:'Спор недоступен',exact:true})).toBeVisible();
    await expect(page.getByRole('button',{name:'Повторить',exact:true})).toHaveCount(0);
    await page.getByRole('link',{name:'К урокам',exact:true}).click();
    await expect(page).toHaveURL(new RegExp(base+'/lessons/?$'));
  });
}
test('temporary failed HTTP dispute remains retryable',async({page,baseURL})=>{
  const api=process.env.E2E_API_URL;
  const local=/^http:\/\/127\.0\.0\.1:\d+$/;
  test.skip(!api||!local.test(api)||!baseURL||!local.test(baseURL),'Private local Django server only');
  await login(page,'student');
  await page.route(api+'/disputes/missing',route=>route.fulfill({
    status:503,
    contentType:'application/json',
    headers:{'Access-Control-Allow-Origin':baseURL!,'Access-Control-Allow-Credentials':'true'},
    body:JSON.stringify({detail:'Временная ошибка'}),
  }),{times:1});
  await page.goto('/me/disputes/missing');
  const retry=page.getByRole('button',{name:'Повторить',exact:true});
  await expect(retry).toBeVisible();
  await expect(page.getByRole('heading',{name:'Спор недоступен',exact:true})).toHaveCount(0);
  await retry.click();
  await expect(page.getByRole('heading',{name:'Спор недоступен',exact:true})).toBeVisible();
});
test('foreign real dispute and missing dispute return the same private 404 UI',async({page,baseURL})=>{
  const api=process.env.E2E_API_URL,foreign=process.env.E2E_FOREIGN_DISPUTE_ID,outsider=process.env.E2E_OUTSIDER_EMAIL,pass=process.env.E2E_OUTSIDER_PASSWORD;
  const local=/^http:\/\/127\.0\.0\.1:\d+$/;
  test.skip(!api||!local.test(api)||!baseURL||!local.test(baseURL)||!foreign||!outsider||!pass,'Private disposable Django fixture only');
  await login(page,outsider!,pass);
  for(const id of [foreign!,'missing']){
    const response=await page.request.get(api+'/disputes/'+id);
    expect(response.status()).toBe(404);
    await page.goto('/me/disputes/'+id);
    await expect(page.getByRole('heading',{name:'Спор недоступен',exact:true})).toBeVisible();
    await expect(page.locator('main')).not.toContainText('Synthetic audit dispute');
  }
});
test('the real dispute still opens for its participant',async({page,baseURL})=>{
  const api=process.env.E2E_API_URL,id=process.env.E2E_FOREIGN_DISPUTE_ID;
  const local=/^http:\/\/127\.0\.0\.1:\d+$/;
  test.skip(!api||!local.test(api)||!baseURL||!local.test(baseURL)||!id,'Private disposable Django fixture only');
  await login(page,'student');
  await page.goto('/me/disputes/'+id);
  await expect(page.getByRole('heading',{name:'Synthetic audit dispute',exact:true})).toBeVisible();
  await expect(page.getByRole('heading',{name:'Спор недоступен',exact:true})).toHaveCount(0);
});
