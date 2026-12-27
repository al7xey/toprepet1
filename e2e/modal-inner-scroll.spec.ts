import {expect,test} from '@playwright/test';
import {login} from './helpers';

test('Прокрутка внутри отклика не закрывает лист, жест сверху сохраняет подтверждение черновика',async({page,browserName},info)=>{
 test.skip(browserName!=='chromium'||!info.project.name.startsWith('phone')||!!process.env.E2E_API_URL,'Реальный touch CDP, только синтетический сценарий');
 test.skip((page.viewportSize()?.width??1440)!==390,'Проверка фактического мобильного экрана 390');
 // On the compact form the normal 844px viewport may no longer need to scroll.
 // Keep this test at the keyboard-sized real mobile viewport to exercise the guard.
 await page.setViewportSize({width:390,height:600});
 await page.emulateMedia({reducedMotion:'no-preference'});
 await login(page,'tutor');await page.goto('/tutor/requests');
 const responses=()=>page.evaluate(()=>JSON.parse(localStorage.getItem('toprepet-mock-v5')!).responses.length);
 const old=await responses();
 const opener=page.getByRole('button',{name:'Откликнуться',exact:true}).first();await opener.tap();
 const modal=page.getByRole('dialog',{name:'Отклик на заявку'});
 await modal.getByRole('tablist',{name:'День'}).waitFor();
 const input=modal.getByLabel('Сообщение ученику');await input.fill('Синтетический черновик');
 const close=modal.getByRole('button',{name:'Закрыть',exact:true});await close.focus();
 const body=modal.locator('.trk-modal-body');
 await body.evaluate(el=>el.scrollTop=100);
 await expect.poll(()=>body.evaluate(el=>el.scrollTop)).toBeGreaterThan(60);
 const start=await body.evaluate(el=>el.scrollTop);
 const cdp=await page.context().newCDPSession(page);
 const swipe=async(x:number,y:number)=>{
  await cdp.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[{x,y}]});
  for(let i=1;i<=8;i++){await cdp.send('Input.dispatchTouchEvent',{type:'touchMove',touchPoints:[{x,y:y+i*20}]});await page.waitForTimeout(32);}
  await cdp.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});
 };
 try{
  const paragraph=modal.getByText('Учебный отклик: только в этом браузере.',{exact:true});
  const rect=await paragraph.boundingBox();expect(rect).not.toBeNull();
  const confirm=page.getByRole('dialog',{name:'Закрыть отклик?'});
  await swipe(rect!.x+15,rect!.y+10);
  await expect.poll(()=>body.evaluate(el=>el.scrollTop)).toBeLessThan(start-25);
  await expect(confirm).toHaveCount(0);await expect(modal).toBeVisible();await expect(input).toHaveValue('Синтетический черновик');
  await body.evaluate(el=>el.scrollTop=0);await expect.poll(()=>body.evaluate(el=>el.scrollTop)).toBe(0);
  const title=await modal.getByRole('heading',{name:'Отклик на заявку'}).boundingBox();expect(title).not.toBeNull();
  await swipe(title!.x+15,title!.y+8);
  await expect(confirm).toBeVisible();
  await confirm.getByRole('button',{name:'Не сейчас',exact:true}).click();
  await expect(confirm).toHaveCount(0);await expect(input).toHaveValue('Синтетический черновик');
  await close.tap();await confirm.getByRole('button',{name:'Закрыть без сохранения',exact:true}).click();
  await expect(modal).toHaveCount(0);expect(await responses()).toBe(old);
 } finally{await cdp.detach()}
});
