import {expect,test,type Page} from '@playwright/test';
import {login,expectNoHorizontalScroll} from './helpers';

const host=/^http:\/\/127\.0\.0\.1:\d+$/;
const phrase='Локальный проверочный конспект';
async function visibility(page:Page,value:'visible'|'hidden'){
  await page.evaluate(value=>{Object.defineProperty(document,'visibilityState',{configurable:true,value});document.dispatchEvent(new Event('visibilitychange'));},value);
}
for(const width of [390,1440])test('Открытая история репетитора теряет отозванный доступ после проверки '+width,async({page,browser,baseURL})=>{
  const api=process.env.E2E_API_URL??'';test.skip(!host.test(api)||!host.test(baseURL??''),'Temporary synthetic Django only');
  await page.setViewportSize({width,height:width===1440?900:844});
  const owner=await browser.newPage({baseURL}),author=await browser.newPage({baseURL});
  const headers={Origin:baseURL!}; const readUrl=api+'/tutor/shared-history';
  let share:string|undefined;
  try {
    await login(author,'tutor');
    const recordResponse=await author.request.put(api+'/lessons/l-4/record',{headers,data:{covered:phrase,difficulties:'',nextTask:'Синтетическое упражнение'}});expect(recordResponse.status()).toBe(200);
    const record=await recordResponse.json() as {id:string};
    await login(owner,'student');
    const grant=async()=>{
      const response=await owner.request.post(api+'/me/history-shares',{headers,data:{tutorId:'anna-sokolova',recordIds:[record.id]}});expect(response.status()).toBe(201);
      share=((await response.json()) as {id:string}).id;
      return share;
    };
    const revoke=async()=>{if(share){const response=await owner.request.delete(api+'/me/history-shares/'+share,{headers});expect(response.status()).toBe(204);share=undefined;}};
    await grant();
    await login(page,'anna@toprepet.ru');
    await page.clock.install({time:new Date()});
    // Linux WPE does not always deliver native visibility changes between
    // isolated browser contexts; dispatch the same document event explicitly.
    await visibility(page,'visible');
    let reads=0,mode:'normal'|'hold'|'fail'|'denied'='normal',release!:()=>void;
    await page.route(readUrl,async r=>{
      expect(r.request().method()).toBe('GET');reads++;
      if(mode==='hold') await new Promise<void>(resolve=>{release=resolve;});
      if(mode==='fail')return r.fulfill({status:503,json:{message:'Проверка временно недоступна'}});
      if(mode==='denied')return r.fulfill({status:403,json:{message:'Нет доступа'}});
      return r.continue();
    });
    await page.goto('/tutor/history');await visibility(page,'visible');
    const content=page.getByText(phrase,{exact:true});await expect(content).toBeVisible();
    expect((await(await page.request.get(readUrl)).json())[0].records[0].covered).toBe(phrase);
    const prior=reads;await revoke();expect(await(await page.request.get(readUrl)).json()).toEqual([]);
    // Wait the page's actual visible interval using the browser's clock, not a forced reload.
    await page.clock.runFor(31_000);
    await expect.poll(()=>reads).toBeGreaterThan(prior);
    await expect(content).toHaveCount(0);await expect(page.getByText('Пока никто не поделился',{exact:true})).toBeVisible();
    if(process.env.SHARED_HISTORY_CAPTURE)await page.screenshot({path:process.env.SHARED_HISTORY_CAPTURE+'-'+width+'.png'});
    await grant();await page.clock.runFor(31_000);await expect(content).toBeVisible();
    await visibility(page,'hidden');await expect(content).toHaveCount(0);
    const hiddenReads=reads;await page.clock.runFor(65_000);expect(reads).toBe(hiddenReads);
    mode='hold';await visibility(page,'visible');await expect.poll(()=>reads).toBeGreaterThan(hiddenReads);await expect(content).toHaveCount(0);
    mode='fail';release();await expect(page.getByRole('button',{name:'Повторить'})).toBeVisible();await expect(content).toHaveCount(0);
    mode='normal';await page.getByRole('button',{name:'Повторить'}).click();await expect(content).toBeVisible();
    mode='denied';await visibility(page,'hidden');await visibility(page,'visible');await expect(page.getByText('Нет доступа',{exact:true})).toBeVisible();await expect(content).toHaveCount(0);await expect(page.getByRole('button',{name:'Повторить'})).toHaveCount(0);
    await expectNoHorizontalScroll(page);
  } finally{
    if(share)await owner.request.delete(api+'/me/history-shares/'+share,{headers});
    await owner.close();await author.close();
  }
});
