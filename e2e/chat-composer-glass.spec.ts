import {expect,test} from '@playwright/test';
import {expectNoHorizontalScroll,login} from './helpers';

const sample='Как найти процент от числа?';
const long=Array.from({length:8},(_,i)=>'Учебная строка '+(i+1)).join('\n');
for(const [kind,path] of [['ordinary','/me/chats/c-1'],['assistant','/me/chats/assistant'],['guest','/assistant/']] as const){
  test(`Единая капсула: ${kind}, ввод, отправка и доступные действия`,async({page,baseURL})=>{
    test.skip(Boolean(process.env.E2E_API_URL),'Изолированное локальное демо');
    await page.route('**/*',r=>new URL(r.request().url()).origin===new URL(baseURL!).origin?r.continue():r.abort());
    if(kind!=='guest')await login(page,'student');
    await page.goto(path);
    const box=page.locator('.tr-chat-entry'),field=box.getByRole('textbox'),send=box.locator('.tg-send'),attach=box.locator('.tg-attach');
    await expect(field).toBeVisible();
    await expect(send).toBeDisabled();
    await expect(box).toHaveCSS('box-shadow','none');
    const before=await box.boundingBox();
    expect(before!.height).toBeGreaterThanOrEqual(44);
    // Allow existing 112% desktop zoom, but not a second row of controls.
    expect(before!.height).toBeLessThanOrEqual(56);
    // CSS-zoom rounded DOMRects in WebKit are not viewport pointer pixels.
    // Offset dimensions verify 44px layout targets; trial click verifies actual hit testing.
    const target=await send.evaluate(e=>({width:(e as HTMLElement).offsetWidth,height:(e as HTMLElement).offsetHeight}));
    expect(target.width).toBeGreaterThanOrEqual(44);
    expect(target.height).toBeGreaterThanOrEqual(44);
    await expect(send).toHaveCSS('box-shadow','none');
    await expect(send).toHaveCSS('border-top-width','0px');
    if(await attach.count()){
      await expect(attach).toHaveCSS('background-image','none');
      await expect(attach).toHaveCSS('background-color','rgba(0, 0, 0, 0)');
      await expect(attach).toHaveCSS('border-top-width','0px');
      await expect(attach).toHaveCSS('box-shadow','none');
      expect(await attach.evaluate(e=>(e as HTMLElement).offsetWidth)).toBeGreaterThanOrEqual(44);
    }
    await field.click();
    await field.fill(sample);
    await expect(box).toHaveCSS('outline-style','none');
    await expect(send).toBeEnabled();
    await expect(send).toHaveCSS('color','rgb(255, 255, 255)');
    const disk=await send.evaluate(e=>{const s=getComputedStyle(e,'::before');return [s.backgroundColor,s.width,s.height]});
    expect(disk[0]).toBe('rgb(36, 36, 40)');
    expect(parseFloat(disk[1])).toBeCloseTo(34,1);
    expect(parseFloat(disk[2])).toBeCloseTo(34,1);
    await send.click({trial:true});
    await page.keyboard.press('Tab');
    await page.keyboard.press('Shift+Tab');
    await expect(field).toBeFocused();
    await expect(box).toHaveCSS('outline-style','solid');
    const outline=await box.evaluate(e=>parseFloat(getComputedStyle(e).outlineWidth)*(parseFloat(getComputedStyle(document.documentElement).zoom)||1));
    expect(outline).toBeGreaterThanOrEqual(1.95);
    await field.fill(long);
    await expect(field).toHaveValue(long);
    expect((await box.boundingBox())!.height).toBeGreaterThan(before!.height);
    expect(await field.evaluate(e=>e.scrollHeight>=e.clientHeight)).toBe(true);
    await send.click({trial:true});
    await field.fill(sample);
    if(kind==='ordinary'){
      const image=await page.evaluate(()=>{const c=document.createElement('canvas');c.width=c.height=64;const g=c.getContext('2d')!;g.fillStyle='#8493a4';g.fillRect(0,0,64,64);return c.toDataURL('image/png').split(',')[1]});
      await box.locator('input[type=file]').setInputFiles({name:'demo.png',mimeType:'image/png',buffer:Buffer.from(image,'base64')});
      await expect(page.getByAltText('Фото перед отправкой')).toBeVisible();
      await page.getByRole('button',{name:'Убрать фото'}).click();
      await expect(page.getByAltText('Фото перед отправкой')).toBeHidden();
      await expect(field).toHaveValue(sample);
    }
    await send.click();
    const log=kind==='assistant'?page.locator('.as-thread'):page.getByRole('log');
    await expect(log.getByText(sample,{exact:false}).last()).toBeVisible();
    await expect(field).toHaveValue('');
    await expectNoHorizontalScroll(page);
  });
}
