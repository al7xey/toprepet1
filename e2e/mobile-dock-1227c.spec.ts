import {expect,test} from '@playwright/test';
import {login,expectNoHorizontalScroll} from './helpers';
if(process.env.STUDENT_EDGE_WEBKIT==='1')test.use({browserName:'webkit'});
test.skip(Boolean(process.env.E2E_API_URL),'Local demo navigation only');

test('Пять и четыре равные иконки без видимых подписей, названия доступны',async({page})=>{
  test.skip((page.viewportSize()?.width??1440)>760,'Phone only');
  await page.emulateMedia({reducedMotion:'no-preference'});
  for(const role of ['student','tutor'] as const){
    if(role==='tutor')await page.evaluate(()=>{const key='toprepet-mock-v5',s=JSON.parse(localStorage.getItem(key)!);s.sessionUserId=null;localStorage.setItem(key,JSON.stringify(s));});
    await login(page,role);await page.goto(role==='student'?'/me/account':'/tutor/account');
    const dock=page.locator('.trk-tabbar');await expect(dock).toBeVisible();
    const links=dock.getByRole('link');await expect(links).toHaveCount(role==='student'?5:4);
    await expect(dock.locator('.fav-dock-caption')).toHaveCount(0);
    await expect(dock).toHaveClass(/telegram-dock/);
    await expect(dock).toHaveCSS('column-gap','4px');
    await expect(dock.locator('.tabpill')).toHaveCSS('background-image',/linear-gradient.*rgba/);
    await expect(dock).toHaveCSS('background-image',/linear-gradient.*rgba/);
    await expect(dock).not.toHaveCSS('backdrop-filter','none');
    await expect(dock.locator('#compact-dock-optics')).toHaveCount(1);
    await expect.poll(()=>dock.locator('.tabpill').evaluate(el=>getComputedStyle(el).getPropertyValue('--refraction').trim())).toContain('compact-dock-optics');
    for(const link of await links.all()){await expect(link).toHaveAttribute('aria-label',/\S/);await expect(link).toHaveAttribute('title',/\S/);}
    if(role==='student'){
      await expect(links.nth(2)).toHaveAttribute('href','/me/assistant');
      await expect(links.last().locator('.avatar.trk-avatar-letter')).toHaveCSS('background-color','rgba(36, 36, 40, 0.07)');
    }
    const geometry=await dock.evaluate(el=>{
      const rect=el.getBoundingClientRect(),pill=el.querySelector('.tabpill')!.getBoundingClientRect(),cells=[...el.querySelectorAll('a.tab')].map(a=>a.getBoundingClientRect());
      return {rail:rect.width,widths:cells.map(r=>r.width),heights:cells.map(r=>r.height),bottom:innerHeight-rect.bottom,top:pill.top-rect.top,base:rect.bottom-pill.bottom}
    });
    expect(geometry.rail).toBeLessThanOrEqual(344.1);
    expect(Math.max(...geometry.widths)-Math.min(...geometry.widths)).toBeLessThan(1);
    expect(Math.min(...geometry.heights)).toBeGreaterThanOrEqual(44);
    expect(geometry.bottom).toBeLessThanOrEqual(10);
    expect(Math.abs(geometry.top-geometry.base)).toBeLessThan(1);
    await expectNoHorizontalScroll(page);
  }
});

test('Линза действительно следует за касанием и открывает один раздел после отпускания',async({page,browserName})=>{
  test.skip((page.viewportSize()?.width??1440)>760,'Phone only');

  await page.emulateMedia({reducedMotion:'no-preference'});
  await login(page,'student');await page.goto('/me/chats');
  const dock=page.locator('.trk-tabbar'),links=dock.getByRole('link');
  const from=await links.nth(3).boundingBox(),to=await links.nth(0).boundingBox();
  if(!from||!to)throw new Error('dock cells absent');
  const x=from.x+from.width/2,y=from.y+from.height/2,goal=to.x+to.width/2;
  await page.evaluate(()=>{
    const state=window as unknown as {__dockPushes:number};state.__dockPushes=0;
    const push=history.pushState.bind(history);
    history.pushState=(...args:Parameters<History['pushState']>)=>{state.__dockPushes++;return push(...args)};
  });
  const cdp=browserName==='chromium'?await page.context().newCDPSession(page):null;
  if(cdp){
    await cdp.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[{x,y}]});
    for(let i=1;i<=12;i++)await cdp.send('Input.dispatchTouchEvent',{type:'touchMove',touchPoints:[{x:x+(goal-x)*i/12,y}]});
  }else{
    await page.mouse.move(x,y);await page.mouse.down();await page.mouse.move(goal,y,{steps:12});
  }
  await expect(page).toHaveURL(/\/me\/chats/);
  await expect(links.nth(0)).toHaveClass(/cur/);
  const lens=await dock.locator('.tabpill').boundingBox();
  expect(Math.abs(lens!.x-to.x)).toBeLessThan(3);
  await expect(dock).toHaveAttribute('data-dragging','');
  const material=await dock.locator('.tabpill').evaluate(el=>({filter:getComputedStyle(el).backdropFilter||getComputedStyle(el).getPropertyValue('-webkit-backdrop-filter'),radius:getComputedStyle(el).borderTopLeftRadius}));
  expect(material.filter).not.toBe('none');expect(parseFloat(material.radius)).toBeGreaterThan(20);
  if(cdp)await cdp.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});else await page.mouse.up();
  await expect(page).toHaveURL(/\/teachers\/?$/);
  await page.waitForTimeout(100);expect(await page.evaluate(()=> (window as unknown as {__dockPushes:number}).__dockPushes)).toBe(1);
  await dock.getByRole('link',{name:'Профиль',exact:true}).tap();await expect(page).toHaveURL(/\/me\/account/);
  await dock.getByRole('link',{name:'Избранное',exact:true}).press('Enter');await expect(page).toHaveURL(/\/me\/favorites/);
});


test('Последнее действие настроек видно над панелью при прокрутке',async({page})=>{
  test.skip((page.viewportSize()?.width??1440)>760,'Phone only');
  await login(page,'student');await page.goto('/me/account/settings');
  const last=page.getByRole('button',{name:'Выйти',exact:true});
  await last.scrollIntoViewIfNeeded();
  const action=await last.boundingBox(),dock=await page.locator('.trk-tabbar').boundingBox();
  expect(action!.y+action!.height).toBeLessThanOrEqual(dock!.y+1);
});
test('В чате точное число непрочитанных доступно, визуальное значение компактно',async({page})=>{
  test.skip((page.viewportSize()?.width??1440)>760,'Phone only');
  await login(page,'student');
  await page.evaluate(()=>{
    const key='toprepet-mock-v5',state=JSON.parse(localStorage.getItem(key)!);
    const own = new Set(state.conversations.filter((c:{studentId:string})=>c.studentId===state.sessionUserId).map((c:{id:string})=>c.id));
    const incoming = state.messages.filter((m:{conversationId:string;authorId:string|null})=>own.has(m.conversationId)&&m.authorId&&m.authorId!==state.sessionUserId);
    if(!incoming.length)throw Error('Local demo incoming fixture missing');
    for(const message of incoming)message.read=true;
    const template=incoming[0];
    for(let i=0;i<137;i++)state.messages.push({...template,id:'dock-unread-fixture-'+i,read:false});
    localStorage.setItem(key,JSON.stringify(state));
  });
  await page.goto('/me/account');
  const chat=page.locator('.trk-tabbar').getByRole('link',{name:'Чаты, непрочитанных: 137',exact:true});
  await expect(chat).toBeVisible();
  const badge=chat.locator('.dock-count');
  await expect(badge).toHaveText('99+');
  await expect(badge).toHaveCSS('background-color','rgb(48, 49, 57)');
  await expect(badge).toHaveCSS('color','rgb(255, 255, 255)');
  await expect(badge).toHaveCSS('display','grid');
  await expect(badge).toHaveCSS('align-items','center');
  await expect(badge).toHaveCSS('justify-items','center');
  const [cell,chip]=await Promise.all([chat.boundingBox(),badge.boundingBox()]);
  expect(chip!.x+chip!.width).toBeLessThanOrEqual(cell!.x+cell!.width);
  await expectNoHorizontalScroll(page);
});

test('Профиль показывает только реальные непрочитанные уведомления, нулевой счетчик скрыт',async({page})=>{
  test.skip((page.viewportSize()?.width??1440)>760,'Phone only');
  await login(page,'student');
  await page.evaluate(()=>{
    const key='toprepet-mock-v5',state=JSON.parse(localStorage.getItem(key)!);
    let first=true;
    for(const n of state.notifications.filter((n:{userId:string})=>n.userId===state.sessionUserId)){
      n.read=!first;first=false;
    }
    localStorage.setItem(key,JSON.stringify(state));
  });
  await page.goto('/me/account');
  const profile=page.locator('.trk-tabbar').getByRole('link',{name:'Профиль',exact:true});
  await expect(profile.locator('.dock-count')).toHaveText('1');
  await expect(profile).toHaveAccessibleDescription('Непрочитанных уведомлений: 1');
  await expect(profile.locator('.dock-count')).toHaveCSS('background-color','rgb(48, 49, 57)');
  await page.getByRole('main').getByRole('link',{name:'Уведомления',exact:true}).click();
  await expect(page.getByRole('main').getByRole('heading',{name:'Уведомления'})).toBeVisible();
  await page.getByRole('button',{name:'Прочитать все',exact:true}).click();
  await expect(profile.locator('.dock-count')).toHaveCount(0);
  await profile.click();
  await expect(page.getByRole('main').getByRole('heading',{name:'Профиль'})).toBeVisible();
  await expect(profile.locator('.dock-count')).toHaveCount(0);
  await page.evaluate(()=>{
    const key='toprepet-mock-v5',state=JSON.parse(localStorage.getItem(key)!);
    for(const n of state.notifications.filter((n:{userId:string})=>n.userId===state.sessionUserId)) n.read=true;
    const own=new Set(state.conversations.filter((c:{studentId:string})=>c.studentId===state.sessionUserId).map((c:{id:string})=>c.id));
    for(const m of state.messages)if(own.has(m.conversationId)&&m.authorId!==state.sessionUserId)m.read=true;
    localStorage.setItem(key,JSON.stringify(state));
  });
  await page.reload();
  await expect(profile).toBeVisible();
  await expect(page.locator('.trk-tabbar .dock-count')).toHaveCount(0);
  await expectNoHorizontalScroll(page);
});
