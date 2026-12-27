import { expect,test,type Locator,type Page } from '@playwright/test';

function geometry(nav:Locator){
  return nav.evaluate(el=>{
    const lens=el.querySelector<HTMLElement>('.trh-menu-lens')!;
    const row=el.querySelector<HTMLElement>('a[aria-current]')!;
    const l=lens.getBoundingClientRect(),r=row.getBoundingClientRect(),n=el.getBoundingClientRect();
    const text=document.createRange(); text.selectNodeContents(row); const t=text.getBoundingClientRect();
    return {lx:l.x+l.width/2,ly:l.y+l.height/2,rx:r.x+r.width/2,ry:r.y+r.height/2,ty:t.y+t.height/2,
      lensTop:l.top,lensBottom:l.bottom,navTop:n.top,navBottom:n.bottom,
      lensWidth:l.width,rowWidth:r.width,navScroll:el.scrollTop,navHeight:el.clientHeight,rowHeight:r.height,
      offsetTop:row.offsetTop,offsetParent:row.offsetParent?.className};
  });
}
async function twoFrames(page:Page){
  await page.evaluate(()=>new Promise<void>(resolve=>requestAnimationFrame(()=>requestAnimationFrame(()=>resolve()))));
}
async function open(page:Page,path:string){
  await page.goto(path);
  await page.getByRole('button',{name:'Открыть меню'}).click();
  const nav=page.getByRole('navigation',{name:'Меню',exact:true});
  await expect(nav.locator('.trh-menu-lens')).toBeVisible();
  await page.evaluate(()=>document.fonts.ready);
  await twoFrames(page);
  return nav;
}
test.beforeEach(async({page})=>{await page.emulateMedia({reducedMotion:'no-preference'});});
for(const size of [{width:320,height:568},{width:390,height:844},{width:844,height:390}]){
  test(`Меню ${size.width}: линза и подпись точно по центру сразу после открытия`,async({page,browserName})=>{
    await page.setViewportSize(size);
    const nav=await open(page,'/teachers/');
    const first=await geometry(nav); console.log(size.width,browserName,'initial',first);
    if(process.env.TOPREPET_MENU_PROOF) await page.screenshot({path:`${process.env.TOPREPET_MENU_PROOF}/menu-${size.width}-${browserName}.png`,animations:'disabled'});
    expect(Math.abs(first.lx-first.rx)).toBeLessThan(2);
    expect(Math.abs(first.ly-first.ry)).toBeLessThan(2);
    expect(Math.abs(first.ly-first.ty)).toBeLessThan(3);
    await expect(page.getByRole('dialog',{name:'Меню сайта'}).getByRole('button',{name:'К поиску',exact:true})).toHaveCount(0);
    await expect(nav.getByRole('link')).toHaveCount(4);
  });
}
test('Движение линзы плавно следует конкретным промежуточным координатам и не выбирает раньше отпускания',async({page,context,browserName})=>{
  await page.setViewportSize({width:390,height:844});
  const nav=await open(page,'/teachers/');
  const from=nav.getByRole('link',{name:'Репетиторы',exact:true}),to=nav.getByRole('link',{name:'Тесты',exact:true});
  const a=(await from.boundingBox())!,b=(await to.boundingBox())!;
  const x=a.x+a.width/2,y0=a.y+a.height/2,y1=b.y+b.height/2;
  const before=page.url();
  const touch=browserName==='chromium'?await context.newCDPSession(page):null;
  if(touch){
    await touch.send('Emulation.setTouchEmulationEnabled',{enabled:true,maxTouchPoints:1});
    await touch.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[{x,y:y0}]});
  }else{await page.mouse.move(x,y0);await page.mouse.down();}
  const readings:number[]=[];
  for(const fraction of [.10,.18,.27,.39,.51,.64,.77,.89,1]){
    const y=y0+(y1-y0)*fraction;
    if(touch)await touch.send('Input.dispatchTouchEvent',{type:'touchMove',touchPoints:[{x,y}]});
    else await page.mouse.move(x,y);
    await twoFrames(page);
    await expect(nav).toHaveAttribute('data-dragging','');
    expect(await nav.locator('.trh-menu-lens').evaluate(el=>getComputedStyle(el).backdropFilter)).not.toContain('url(');
    const g=await geometry(nav);
    readings.push(g.ly);
    expect(Math.abs(g.lx-x)).toBeLessThan(2);
    expect(Math.abs(g.ly-y)).toBeLessThan(3);
    await expect(page).toHaveURL(before);
  }
  expect(readings).toEqual([...readings].sort((a,b)=>a-b));
  if(touch){await touch.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});await touch.detach();}
  else await page.mouse.up();
  await expect(page).toHaveURL(/\/learn\/?$/);
  await expect(nav).toHaveCount(0);
});
test('В коротком меню последняя текущая строка и её линза сразу видны без прокрутки страницы',async({page})=>{
  await page.setViewportSize({width:844,height:390});
  const nav=await open(page,'/learn/');
  const g=await geometry(nav);
  console.log('short current',g);
  expect(g.lensTop).toBeGreaterThanOrEqual(g.navTop-1);
  expect(g.lensBottom).toBeLessThanOrEqual(g.navBottom+1);
  expect(Math.abs(g.ly-g.ry)).toBeLessThan(2);
  expect(await page.evaluate(()=>scrollY)).toBe(0);
});

test('Перетаскивание использует снимок геометрии, а не измеряет все строки на каждом движении',async({page,context,browserName})=>{
  await page.setViewportSize({width:390,height:844});
  const nav=await open(page,'/teachers/');
  const from=nav.getByRole('link',{name:'Репетиторы',exact:true}),to=nav.getByRole('link',{name:'Тесты',exact:true});
  const a=(await from.boundingBox())!,b=(await to.boundingBox())!,x=a.x+a.width/2,y0=a.y+a.height/2,y1=b.y+b.height/2;
  await page.evaluate(()=>{
    const counts={offset:0,rect:0};
    const measured=(el:Element)=>el.matches('.trh-menu-list,a[data-menu-index]');
    const rect=Element.prototype.getBoundingClientRect;
    Element.prototype.getBoundingClientRect=function(){
      if(measured(this))counts.rect++;
      return rect.call(this);
    };
    const props=['offsetWidth','offsetHeight','offsetLeft','offsetTop'] as const;
    const originals=props.map(key=>[key,Object.getOwnPropertyDescriptor(HTMLElement.prototype,key)!] as const);
    for(const[key,descriptor]of originals)Object.defineProperty(HTMLElement.prototype,key,{
      ...descriptor,get:function(this:HTMLElement){if(measured(this))counts.offset++;return descriptor.get!.call(this);}
    });
    const target=window as typeof window & {menuProbe?:{counts:typeof counts;restore:()=>void}};
    target.menuProbe={counts,restore:()=>{
      Element.prototype.getBoundingClientRect=rect;
      for(const[key,descriptor]of originals)Object.defineProperty(HTMLElement.prototype,key,descriptor);
      delete target.menuProbe;
    }};
  });
  const touch=browserName==='chromium'?await context.newCDPSession(page):null;
  if(touch){
    await touch.send('Emulation.setTouchEmulationEnabled',{enabled:true,maxTouchPoints:1});
    await touch.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[{x,y:y0}]});
  }else{await page.mouse.move(x,y0);await page.mouse.down();}
  await page.evaluate(()=>{
    const probe=(window as typeof window & {menuProbe?:{counts:{offset:number;rect:number}}}).menuProbe!;
    probe.counts.offset=0;probe.counts.rect=0;
  });
  for(let i=1;i<=16;i++){
    const y=y0+(y1-y0)*i/16;
    if(touch)await touch.send('Input.dispatchTouchEvent',{type:'touchMove',touchPoints:[{x,y}]});
    else await page.mouse.move(x,y);
  }
  await twoFrames(page);
  const counts=await page.evaluate(()=>{
    const probe=(window as typeof window & {menuProbe?:{counts:{offset:number;rect:number};restore:()=>void}}).menuProbe!;
    const counts={...probe.counts};probe.restore();return counts;
  });
  console.log(browserName,'geometry reads during sixteen native moves',counts);
  if(touch){await touch.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});await touch.detach();}
  else await page.mouse.up();
  await expect(page).toHaveURL(/\/learn\/?$/);
  // One cached snapshot is taken before these moves. A limited incidental layout
  // measurement is tolerated, but not a full list traversal per event.
  expect(counts.offset+counts.rect).toBeLessThan(12);
});

test('Изменение размера во время перетаскивания отменяет выбор, возвращает линзу к маршруту',async({page})=>{
  await page.setViewportSize({width:390,height:844});
  const nav=await open(page,'/teachers/');
  const from=nav.getByRole('link',{name:'Репетиторы',exact:true}),to=nav.getByRole('link',{name:'Тесты',exact:true});
  const a=(await from.boundingBox())!,b=(await to.boundingBox())!,x=a.x+a.width/2;
  await page.mouse.move(x,a.y+a.height/2);await page.mouse.down();
  await page.mouse.move(x,(a.y+b.y)/2+a.height/2,{steps:5});
  await expect(nav).toHaveAttribute('data-dragging','');
  await page.setViewportSize({width:320,height:568});
  await expect(nav).not.toHaveAttribute('data-dragging','');
  await page.mouse.up();
  await expect(page).toHaveURL(/\/teachers\/?$/);
  await expect(nav).toBeVisible();
  await twoFrames(page);
  const g=await geometry(nav);
  expect(Math.abs(g.ly-g.ry)).toBeLessThan(2);
  expect(Math.abs(g.lx-g.rx)).toBeLessThan(2);
});

test.describe('Нативные касания меню',()=>{
  test.use({hasTouch:true});
test('Текущий пункт Репетиторы: тап возвращает к запросу без сброса фильтров, drag не прокручивает страницу',async({page,context,browserName})=>{
  await page.setViewportSize({width:390,height:844});
  await page.goto('/teachers/?sort=price_desc');
  const search=page.getByRole('searchbox');
  await expect(search).toBeEnabled();
  await search.fill('Анна');
  const url=page.url();
  await page.evaluate(()=>window.scrollTo({top:500,behavior:'instant'}));
  await expect.poll(()=>page.evaluate(()=>scrollY)).toBeGreaterThan(100);
  const trigger=page.getByRole('button',{name:'Открыть меню'});
  await trigger.click();
  const nav=page.getByRole('navigation',{name:'Меню',exact:true});
  const current=nav.getByRole('link',{name:'Репетиторы',exact:true});
  await expect(current).toHaveAttribute('aria-current','page');
  await current.click();
  await expect(nav).toHaveCount(0);
  await expect(page).toHaveURL(url);
  await expect(search).toHaveValue('Анна');
  await expect(search).toBeFocused();
  await expect(search).toBeInViewport({ratio:1});

  await page.evaluate(()=>window.scrollTo({top:500,behavior:'instant'}));
  const before=await page.evaluate(()=>scrollY);
  await trigger.click();
  const a=(await current.boundingBox())!,x=a.x+a.width/2,y=a.y+a.height/2;
  const touch=browserName==='chromium'?await context.newCDPSession(page):null;
  if(touch){
    await touch.send('Emulation.setTouchEmulationEnabled',{enabled:true,maxTouchPoints:1});
    await touch.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[{x,y}]});
    await touch.send('Input.dispatchTouchEvent',{type:'touchMove',touchPoints:[{x,y:y+15}]});
    await twoFrames(page);
    await touch.send('Input.dispatchTouchEvent',{type:'touchMove',touchPoints:[{x,y}]});
    await touch.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});
    await touch.detach();
  }else{
    await page.mouse.move(x,y);await page.mouse.down();await page.mouse.move(x,y+15,{steps:3});
    await twoFrames(page);await page.mouse.move(x,y,{steps:3});await page.mouse.up();
  }
  await expect(nav).toHaveCount(0);
  await expect(page).toHaveURL(url);
  expect(Math.abs(await page.evaluate(()=>scrollY)-before)).toBeLessThan(2);
  await expect(search).toHaveValue('Анна');
  await expect(search).not.toBeFocused();
  // The next separate tap is not the tail click of the drag.
  const card=page.locator('a.tutor-card').filter({hasText:'Виктория Павлова'});
  await card.tap();
  await expect(page).toHaveURL(/\/teachers\/viktoria-pavlova\/?$/);
});

test('Свайп за край меню не открывает карточку под ним; клавиатура работает сразу после отмены',async({page,context,browserName})=>{
  test.skip(browserName!=='chromium','CDP issues native touchscreen input');
  await page.setViewportSize({width:390,height:844});
  await page.goto('/teachers/?sort=price_desc');
  await expect(page.locator('a.tutor-card').first()).toBeVisible();
  await page.evaluate(()=>window.scrollTo({top:500,behavior:'instant'}));
  await expect.poll(()=>page.evaluate(()=>scrollY)).toBeGreaterThan(100);
  await page.getByRole('button',{name:'Открыть меню'}).tap();
  const nav=page.getByRole('navigation',{name:'Меню',exact:true});
  const current=nav.getByRole('link',{name:'Репетиторы',exact:true});
  const a=(await current.boundingBox())!,x=a.x+a.width/2,y=a.y+a.height/2;
  const url=page.url();
  const touch=await context.newCDPSession(page);
  await touch.send('Emulation.setTouchEmulationEnabled',{enabled:true,maxTouchPoints:1});
  await touch.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[{x,y}]});
  await touch.send('Input.dispatchTouchEvent',{type:'touchMove',touchPoints:[{x,y:y+30}]});
  await expect(nav).toHaveAttribute('data-dragging','');
  await touch.send('Input.dispatchTouchEvent',{type:'touchMove',touchPoints:[{x:2,y:y+80}]});
  await touch.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});
  await touch.detach();
  await expect(page).toHaveURL(url);
  await expect(nav).toBeVisible();
  await expect(nav).not.toHaveAttribute('data-dragging','');
  const g=await geometry(nav);expect(Math.abs(g.ly-g.ry)).toBeLessThan(2);
  // A keyboard activation has detail=0, must never be swallowed.
  await current.focus();await page.keyboard.press('Enter');
  await expect(nav).toHaveCount(0);
  await expect(page).toHaveURL(url);
  await expect(page.getByRole('searchbox')).toBeFocused();
});

});
