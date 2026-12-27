import {expect, test} from '@playwright/test';
import {login} from './helpers';

const local=/^http:\/\/127\.0\.0\.1:\d+$/;
const orderId='00000000-0000-4000-8000-000000000001';
for(const width of [390,1440]){
  test('Не запущенные условия подписки и временная ошибка различимы '+width,async({page,baseURL})=>{
    const api=process.env.E2E_API_URL;
    test.skip(!api||!local.test(api)||!local.test(baseURL??''),'Только временный локальный Django без платежного провайдера');
    await page.context().route('**/*',r=>[baseURL,api].includes(new URL(r.request().url()).origin)?r.continue():r.abort());
    await page.setViewportSize({width,height:width===390?844:900});
    await login(page,'student');
    let mode:'disabled'|'failure'|'ready'|'denied'='disabled',writes=0,reads=0;
    page.on('request',req=>{if(req.method()==='POST'&&/\/me\/(?:practice|preview-orders)/.test(req.url()))writes++});
    await page.route(api+'/me/practice',r=>{
      reads++;
      if(mode==='ready')return r.fulfill({json:{revision:1,active:false,topic:'',topics:[],requests:[],preferred:'',trialEnd:null,paidEnd:null,salesOpen:true}});
      if(mode==='disabled')return r.fulfill({status:404,json:{message:'Тестовый доступ отключен'}});
      return r.fulfill({status:mode==='denied'?403:503,json:{message:'Техническое сообщение не для интерфейса'}});
    });
    await page.route(api+'/me/preview-orders/plus/history?page=1',r=>r.fulfill({json:{items:[],hasNext:false}}));
    await page.goto('/account/subscription?product=plus');
    await expect.poll(()=>reads).toBeGreaterThan(0);
    await expect(page.getByRole('heading',{name:'Платный доступ пока не запущен',exact:true})).toBeVisible();
    if(process.env.SUB_STATES_CAPTURE)await page.screenshot({path:process.env.SUB_STATES_CAPTURE+'-disabled-'+width+'.png'});
    await expect(page.getByRole('link',{name:'Бесплатные возможности'})).toHaveAttribute('href','/pricing/#pricing-student');
    const cta=page.getByRole('link',{name:'Бесплатные возможности'});
    expect(await cta.evaluate(el=>{const r=document.createRange();r.selectNodeContents(el);return r.getClientRects().length})).toBe(1);
    await expect(page.getByRole('button',{name:'Загрузить условия ещё раз'})).toHaveCount(0);
    mode='failure';
    await page.reload();
    const retry=page.getByRole('button',{name:'Загрузить условия ещё раз'});
    await expect(retry).toBeVisible();
    if(process.env.SUB_STATES_CAPTURE)await page.screenshot({path:process.env.SUB_STATES_CAPTURE+'-error-'+width+'.png'});
    await expect(page.getByRole('heading',{name:'Не удалось загрузить условия',exact:true})).toBeVisible();
    await expect(page.getByRole('main')).not.toContainText('Техническое сообщение');
    const before=reads;mode='ready';await retry.click();
    await expect(page.getByRole('heading',{name:'Plus · 199 ₽ за 30 дней'})).toBeVisible();
    expect(reads-before).toBe(1);
    mode='denied';await page.reload();
    await expect(page.getByRole('heading',{name:'Доступ к подписке закрыт',exact:true})).toBeVisible();
    await expect(retry).toHaveCount(0);
    expect(writes).toBe(0);
  });
  test('Устаревшая страница истории и закрытый заказ имеют понятный выход '+width,async({page,baseURL})=>{
    const api=process.env.E2E_API_URL;
    test.skip(!api||!local.test(api)||!local.test(baseURL??''),'Только временный локальный Django, без покупок');
    await page.context().route('**/*',r=>[baseURL,api].includes(new URL(r.request().url()).origin)?r.continue():r.abort());
    await page.setViewportSize({width,height:width===390?844:900});
    await login(page,'student');
    let writes=0, denied=false;
    page.on('request',req=>{if(req.method()==='POST'&&/\/me\/(?:practice|preview-orders)/.test(req.url()))writes++});
    await page.route(api+'/me/practice',r=>r.fulfill({json:{revision:1,active:false,topic:'',topics:[],requests:[],preferred:'',trialEnd:null,paidEnd:null,salesOpen:true}}));
    await page.route(url=>url.origin===api&&url.pathname==='/me/preview-orders/plus/history',r=>{
      const isFirst=new URL(r.request().url()).searchParams.get('page')==='1';
      return r.fulfill({json:{items:isFirst?[{id:orderId,createdAt:'2026-01-03T10:00:00Z',amount:199,status:'cancelled'}]:[],hasNext:false}});
    });
    await page.route(url=>url.origin===api&&url.pathname==='/me/preview-orders/plus'&&url.searchParams.get('order')===orderId,r=>r.fulfill({status:denied?403:503,json:{message:'Служебное сообщение'}}));
    await page.goto('/account/subscription?product=plus&historyPage=999');
    const history=page.getByRole('region',{name:'История заказов'});
    await expect(history.getByRole('heading')).toBeVisible();
    await history.scrollIntoViewIfNeeded();
    await expect(history.getByText('На этой странице заказов нет.',{exact:true})).toBeVisible();
    if(process.env.SUB_STATES_CAPTURE)await page.screenshot({path:process.env.SUB_STATES_CAPTURE+'-history-'+width+'.png'});
    await history.getByRole('button',{name:'К началу истории',exact:true}).click();
    await expect(page).toHaveURL(url=>!url.searchParams.has('historyPage'));
    const link=history.getByRole('link',{name:/Отменён/});
    await expect(link).toBeVisible();await link.click();
    const retry=page.getByRole('button',{name:'Повторить загрузку заказа'});
    await expect(retry).toBeVisible();
    denied=true;await retry.click();
    await expect(page.getByText('Этот заказ недоступен.',{exact:false})).toBeVisible();
    if(process.env.SUB_STATES_CAPTURE)await page.screenshot({path:process.env.SUB_STATES_CAPTURE+'-order-'+width+'.png'});
    await expect(retry).toHaveCount(0);
    await expect(page.getByText('Служебное сообщение',{exact:false})).toHaveCount(0);
    await page.getByRole('link',{name:'Доступ и история заказов'}).click();
    await expect(history.getByRole('link',{name:/Отменён/})).toBeVisible();
    expect(writes).toBe(0);
  });
}

test('Обычный сервер без включённого Plus честно показывает бесплатный режим',async({page,baseURL})=>{
  const api=process.env.E2E_API_URL;
  test.skip(process.env.E2E_UNAVAILABLE_REAL!=='1'||!api||!local.test(api)||!local.test(baseURL??''),'Только временный локальный Django с выключенным preview');
  await page.context().route('**/*',r=>[baseURL,api].includes(new URL(r.request().url()).origin)?r.continue():r.abort());
  await login(page,'student');
  const response=page.waitForResponse(r=>r.url()===api+'/me/practice'&&r.request().method()==='GET');
  await page.goto('/account/subscription?product=plus');
  const result=await response;
  expect(result.status()).toBe(200);
  expect(result.headers()['content-length']).toBe('0');
  await expect(page.getByRole('heading',{name:'Платный доступ пока не запущен',exact:true})).toBeVisible();
  await expect(page.getByRole('link',{name:'Бесплатные возможности'})).toHaveAttribute('href','/pricing/#pricing-student');
});
