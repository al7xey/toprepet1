import { expect,test } from '@playwright/test';

const helpAsset=/\/assets\/help-[^/?]+\.js(?:\?|$)/;
const healthy=(page:import('@playwright/test').Page)=>page.getByRole('heading',{name:'Помощь',exact:true});
test.beforeEach(({baseURL})=>{test.skip(!/^http:\/\/127\.0\.0\.1:\d+$/.test(baseURL ?? ''),'Только локальная собранная версия');});
test('Ошибка чанка: сохраняет шапку и фон, действие на всех ширинах и восстановление по тому же адресу',async({page})=>{
  let deny=true, failures=0, documents=0;
  page.on('request',req=>{if(req.isNavigationRequest() && req.resourceType()==='document') documents++;});
  await page.route(helpAsset,async r=>{if(deny){failures++;await r.abort('failed');} else await r.continue();});
  await page.goto('/help/?source=retry');
  const label=page.getByRole('heading',{name:/Не удалось загрузить страницу|Страница не загрузилась/});
  await expect(label).toBeVisible();
  expect(failures).toBeGreaterThan(0);
  const header=page.locator('.trh-public-nav > .hdr');
  await expect(header).toBeVisible();
  await page.evaluate(()=>{(window as unknown as {__retryHeader:Element|null}).__retryHeader=document.querySelector('.trh-public-nav > .hdr')});
  for(const [w,h] of [[320,615],[390,844],[768,900],[1440,900],[667,320]]) {
    await page.setViewportSize({width:w,height:h});
    await expect(label).toBeVisible();
    if(process.env.ROUTE_FAILURE_CAPTURE && [320,390,1440].includes(w)) await page.screenshot({path:process.env.ROUTE_FAILURE_CAPTURE+'-'+w+'.png'});
  }
  for(const [w,h] of [[320,615],[390,844],[768,900],[1440,900],[667,320]]) {
    await page.setViewportSize({width:w,height:h});
    const box=await label.boundingBox();expect(box!.x).toBeGreaterThanOrEqual(16);
    const main=page.getByRole('main');
    await expect(main).toHaveCount(1);
    await expect(main.getByRole('heading',{name:/Не удалось загрузить страницу|Страница не загрузилась/})).toBeVisible();
    // The persistent header/footer and the failed content are siblings.
    // The viewport-filling entity is now the page, not the inner main.
    const shell=page.locator('.wash.trh-page');
    expect((await shell.boundingBox())!.height).toBeGreaterThanOrEqual(h-2);
    await expect(header).toBeVisible();
    expect(await page.evaluate(()=>(window as unknown as {__retryHeader:Element|null}).__retryHeader===document.querySelector('.trh-public-nav > .hdr'))).toBe(true);
    expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBeLessThanOrEqual(w);
    const retry=page.getByRole('button',{name:/Обновить|Повторить/});
    await expect(retry).toBeInViewport({ratio:1});
  }
  expect(documents).toBe(1); // No automatic full-document reload on a failed lazy route.
  deny=false; await page.getByRole('button',{name:/Обновить|Повторить/}).click();
  await expect(healthy(page)).toBeVisible();
  await expect(page).toHaveURL(/\/help\/\?source=retry$/);
});
test('Сбой компонента не блокирует браузерную кнопку Назад и не выводит технические подробности',async({page})=>{
  await page.route(helpAsset,r=>r.fulfill({contentType:'text/javascript',body:'export default function Help(){throw Error("LOCAL_SAMPLE_ERROR_NOT_FOR_THE_VIEW");}'}));
  await page.goto('/');
  await page.getByRole('link',{name:'Помощь',exact:true}).last().click();
  const fatal=page.getByRole('heading',{name:/Не удалось загрузить страницу|Страница не загрузилась/});
  await expect(fatal).toBeVisible();
  await expect(page.getByText('LOCAL_SAMPLE_ERROR_NOT_FOR_THE_VIEW',{exact:true})).toHaveCount(0);
  await page.goBack();
  await expect(page.getByRole('heading',{name:'Найдите своего репетитора'})).toBeVisible();
  await expect(fatal).toHaveCount(0);
});
test('Без сети нет лишней перезагрузки; после возврата связи доступны повтор и выход на главную',async({page,context})=>{
  let documents=0;
  await page.goto('/');
  const help=page.getByRole('link',{name:'Помощь',exact:true}).last();
  await expect(help).toBeVisible();
  page.on('request',req=>{if(req.isNavigationRequest() && req.resourceType()==='document') documents++;});
  await context.setOffline(true);
  try{
    await help.click();
    await expect(page.getByRole('heading',{name:'Нет подключения'})).toBeVisible();
    await expect(page.getByRole('button',{name:'Повторить'})).toBeDisabled();
    expect(documents).toBe(0);
  } finally {await context.setOffline(false);}
  await page.waitForFunction(()=>navigator.onLine);
  await expect(page.getByRole('button',{name:'Повторить'})).toBeEnabled();
  await page.goBack();
  await expect(page.getByRole('heading',{name:'Найдите своего репетитора'})).toBeVisible();
  expect(documents).toBe(0);
});
test('Пока загружается модуль маршрута, статус доступен и не превращается в 404',async({page})=>{
  let release!:()=>void;
  const gate=new Promise<void>(res=>{release=res});
  await page.route(/\/assets\/legal-[^/?]+\.js(?:\?|$)/,async r=>{await gate;await r.continue();});
  // A deep link without prerendered HTML exercises the actual route fallback, not an already usable prerender.
  await page.goto('/legal/unknown-local-document/',{waitUntil:'domcontentloaded'});
  try{await expect(page.getByRole('status',{name:'Загрузка страницы'})).toBeVisible();}finally{release();}
  await expect(page.getByRole('heading',{name:'Документ не найден'})).toBeVisible();
  await expect(page.getByRole('status',{name:'Загрузка страницы'})).toHaveCount(0);
});
