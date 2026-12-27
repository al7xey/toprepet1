import {mkdir} from 'node:fs/promises';
import {expect,test} from '@playwright/test';
import {expectNoHorizontalScroll,login} from './helpers';

if(process.env.E2E_NEW_BROWSER==='webkit')test.use({browserName:'webkit'});

const sample='Как найти процент от числа?';
const long=Array.from({length:8},(_,i)=>'Учебная строка '+(i+1)).join('\n');
for(const [kind,path] of [['ordinary','/me/chats/c-1'],['assistant','/me/chats/assistant'],['compact','/me/assistant'],['tutor','/tutor/chats'],['guest','/assistant/']] as const){
  test(`Единая капсула: ${kind}, ввод, отправка и доступные действия`,async({page,baseURL})=>{
    test.skip(Boolean(process.env.E2E_API_URL),'Изолированное локальное демо');
    await page.route('**/*',r=>new URL(r.request().url()).origin===new URL(baseURL!).origin?r.continue():r.abort());
    if(kind!=='guest')await login(page,kind==='tutor'?'tutor':'student');
    await page.goto(path);
    if(kind==='tutor')await page.getByRole('navigation',{name:'Список переписок'}).getByRole('link').first().click();
    const box=page.locator('.tr-chat-entry'),field=box.getByRole('textbox'),send=box.locator('.tg-send'),attach=box.locator('.tg-attach');
    await expect(field).toBeVisible({timeout:15000});
    if(kind==='compact'){
      const example=page.getByRole('button',{name:'Найти по математике'}),thread=page.locator('.as-compact-window .as-thread');
      await expect(example).toBeVisible();
      const bounds=await thread.boundingBox(),item=await example.boundingBox();
      expect(item!.y).toBeGreaterThanOrEqual(bounds!.y-1);
      expect(item!.y+item!.height).toBeLessThanOrEqual(bounds!.y+bounds!.height+1);
    }
    await expect(send).toBeDisabled();
    await expect(send).toBeHidden();
    await expect(box.getByRole('button',{name:/Отправить/})).toHaveCount(0);
    const emptyWidth=(await field.boundingBox())!.width;
    await field.fill('  \n ');
    await expect(send).toBeHidden();
    await field.press('Enter');
    await expect(field).toHaveValue('  \n ');
    await field.fill('');
    await expect(box).toHaveCSS('box-shadow','none');
    await expect(box).toHaveCSS('background-color','rgb(255, 255, 255)');
    await expect(box).toHaveCSS('background-image','none');
    await expect(box).toHaveCSS('backdrop-filter','none');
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
    await expect(send).toBeVisible();
    expect((await field.boundingBox())!.width).toBeCloseTo(emptyWidth,0);
    await field.dispatchEvent('keydown',{key:'Enter',keyCode:229,bubbles:true,cancelable:true});
    await expect(field).toHaveValue(sample);
    await expect(send).toHaveCSS('color','rgb(255, 255, 255)');
    const disk=await send.evaluate(e=>{const s=getComputedStyle(e,'::before');return [s.backgroundColor,s.width,s.height]});
    expect(disk[0]).toBe('rgb(36, 36, 40)');
    expect(parseFloat(disk[1])).toBeCloseTo(34,1);
    expect(parseFloat(disk[2])).toBeCloseTo(34,1);
    // A long Russian prompt wraps at 320px. Measure a true one-line composer
    // first; independently verify the lower row for multiline entry below.
    await field.fill('Ваш вопрос');
    const insets=await box.evaluate(el=>{
      const frame=el.getBoundingClientRect(),button=el.querySelector<HTMLElement>('.tg-send')!;
      const r=button.getBoundingClientRect(),px=parseFloat(getComputedStyle(button,'::before').width)*r.width/button.offsetWidth;
      const py=parseFloat(getComputedStyle(button,'::before').height)*r.height/button.offsetHeight;
      const result={top:r.top-frame.top+(r.height-py)/2,bottom:frame.bottom-r.bottom+(r.height-py)/2,edge:frame.right-r.right+(r.width-px)/2};
      const plus=el.querySelector('.tg-attach .i');if(!plus)return {result,plus:null};
      const p=plus.getBoundingClientRect();return {result,plus:{top:p.top-frame.top,bottom:frame.bottom-p.bottom,edge:p.left-frame.left}};
    });
    const values=Object.values(insets.result);expect(Math.max(...values)-Math.min(...values)).toBeLessThanOrEqual(1.25);
    if(insets.plus){const values=Object.values(insets.plus);expect(Math.max(...values)-Math.min(...values)).toBeLessThanOrEqual(1.25);}
    if(process.env.CHAT_INSET_PROOF) {
      await mkdir(process.env.CHAT_INSET_PROOF,{recursive:true});
      await box.screenshot({path:process.env.CHAT_INSET_PROOF+'/'+kind+'-'+page.viewportSize()?.width+'.png'});
      console.log('composer-insets',kind,page.viewportSize()?.width,JSON.stringify(insets));
    }

    await field.fill(sample);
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
    const multiline=await box.evaluate(el=>{
      const frame=el.getBoundingClientRect(),b=el.querySelector<HTMLElement>('.tg-send')!;
      const r=b.getBoundingClientRect(),pseudo=getComputedStyle(b,'::before');
      const bottom=frame.bottom-r.bottom+(r.height-parseFloat(pseudo.height)*r.height/b.offsetHeight)/2;
      const edge=frame.right-r.right+(r.width-parseFloat(pseudo.width)*r.width/b.offsetWidth)/2;
      const plus=el.querySelector('.tg-attach .i')?.getBoundingClientRect();
      return {difference:Math.abs(bottom-edge),plusDifference:plus?Math.abs(frame.bottom-plus.bottom-(plus.left-frame.left)):0};
    });
    expect(multiline.difference).toBeLessThanOrEqual(1.25);
    expect(multiline.plusDifference).toBeLessThanOrEqual(1.25);

    await send.click({trial:true});
    await field.fill(sample);
    if(kind==='ordinary'){
      const image=await page.evaluate(()=>{const c=document.createElement('canvas');c.width=c.height=64;const g=c.getContext('2d')!;g.fillStyle='#8493a4';g.fillRect(0,0,64,64);return c.toDataURL('image/png').split(',')[1]});
      await box.locator('input[type=file]').setInputFiles({name:'demo.png',mimeType:'image/png',buffer:Buffer.from(image,'base64')});
      await expect(page.getByAltText('Фото перед отправкой')).toBeVisible();
      await field.fill('');
      await expect(box.getByRole('button',{name:'Отправить фото',exact:true})).toBeEnabled();
      await box.locator('input[type=file]').setInputFiles({name:'wrong.txt',mimeType:'text/plain',buffer:Buffer.from('test')});
      await expect(page.getByText('Выберите фото в формате JPG, PNG или WebP.')).toBeVisible();
      await expect(page.getByAltText('Фото перед отправкой')).toBeVisible();
      await page.getByRole('button',{name:'Убрать фото'}).click();
      await expect(send).toBeHidden();
      await field.fill(sample);
      await expect(page.getByAltText('Фото перед отправкой')).toBeHidden();
      await expect(field).toHaveValue(sample);
    }
    await send.click();
    const log=page.getByRole('log');
    await expect(log.getByText(sample,{exact:false}).last()).toBeVisible();
    await expect(field).toHaveValue('');
    await expect(send).toBeHidden();
    await expectNoHorizontalScroll(page);
  });
}

test('Фото без подписи отправляется один раз и раскрывается без потери черновика',async({page,browserName})=>{
  test.skip(Boolean(process.env.E2E_API_URL),'Только локальное демо');
  await login(page,'student');
  await page.goto('/me/chats/c-1');
  const box=page.locator('.tr-chat-entry'),field=box.getByRole('textbox');
  const art=await page.evaluate(()=>{
    const canvas=document.createElement('canvas');canvas.width=800;canvas.height=600;
    const g=canvas.getContext('2d')!;g.fillStyle='#f0eefb';g.fillRect(0,0,800,600);
    g.strokeStyle='#4b4d60';g.lineWidth=5;g.beginPath();g.moveTo(100,480);g.lineTo(360,120);g.lineTo(660,480);g.closePath();g.stroke();
    g.fillStyle='#323442';g.font='46px sans-serif';g.fillText('A',55,490);g.fillText('B',343,98);g.fillText('C',680,490);
    return canvas.toDataURL('image/png').split(',')[1];
  });
  const pics=page.getByRole('log').locator('img.tg-photo');
  const original=await pics.count();
  await box.locator('input[type=file]').setInputFiles({name:'triangle.png',mimeType:'image/png',buffer:Buffer.from(art,'base64')});
  await box.locator('.tg-send').click();
  await expect(pics).toHaveCount(original+1);
  await field.fill('Что дано в треугольнике?');
  const action=page.getByRole('button',{name:'Увеличить фото'}).last();
  if(process.env.CHAT_PHOTO_BEFORE){await pics.last().click();}
  else{
    await action.click();
    await expect(page.getByRole('dialog',{name:'Фото в сообщении'}).getByAltText('Увеличенное фото')).toBeVisible();
  }
  if(process.env.CHAT_PHOTO_PROOF){
    await mkdir(process.env.CHAT_PHOTO_PROOF,{recursive:true});
    await page.screenshot({path:process.env.CHAT_PHOTO_PROOF+'/'+browserName+'-'+page.viewportSize()?.width+'-photo-viewer.jpg',quality:85,animations:'disabled'});
  }
  if(!process.env.CHAT_PHOTO_BEFORE){
    await page.getByRole('dialog').getByRole('button',{name:'Закрыть'}).click();
    await expect(page.getByRole('dialog')).toHaveCount(0);await expect(field).toHaveValue('Что дано в треугольнике?');
    await expect(pics).toHaveCount(original+1);
  }
  await expectNoHorizontalScroll(page);
});

test('первый вопрос мини-чата нельзя продублировать быстрым повтором',async({page})=>{
  test.skip(Boolean(process.env.E2E_API_URL),'Только локальное демо');
  await login(page,'student');await page.goto('/me/assistant');
  const mini=page.getByRole('region',{name:'Компактный чат'}),field=mini.getByRole('textbox');
  await field.fill('Найди репетитора по математике');
  await mini.locator('form.as-compose').evaluate(form=>{
    (form as HTMLFormElement).requestSubmit();(form as HTMLFormElement).requestSubmit();
  });
  await expect(mini.locator('.as-thread .as-item.out')).toHaveCount(1);
  await expect(mini.locator('.as-thread .as-item.in')).toHaveCount(2);
  await expect(mini.locator('.as-thread .as-item.out')).toHaveCount(1);
});
