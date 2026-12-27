import {expect,test,type Page} from '@playwright/test';
import {expectNoHorizontalScroll,login} from './helpers';

if(process.env.STUDENT_EDGE_WEBKIT==='1')test.use({browserName:'webkit'});
test.skip(Boolean(process.env.E2E_API_URL),'Isolated local route/chunk checks');

const privateNav = (page:Page)=>page.locator((page.viewportSize()?.width??1440)<=760?'.trk-tabbar':'.trk-sidebar-nav');
async function rememberChrome(page:Page,selector:string){
  await page.evaluate(s=>{
    const state=window as unknown as {__navRoot:Element;__docMarker:number;__navSamples?:{missing:number;replaced:number;count:number}};
    const root=document.querySelector(s);
    if(!root)throw Error('Missing expected navigation');
    state.__navRoot=root;state.__docMarker=4961;
    const samples={missing:0,replaced:0,count:0};state.__navSamples=samples;
    const tick=()=>{const current=document.querySelector(s);samples.count++;
      if(!current||!current.getClientRects().length)samples.missing++;
      if(current!==root)samples.replaced++;
      requestAnimationFrame(tick);
    };requestAnimationFrame(tick);
  },selector);
}
async function sameChrome(page:Page,selector:string){
  return page.evaluate(s=>{
    const state=window as unknown as {__navRoot?:Element;__docMarker?:number};
    return state.__docMarker===4961&&state.__navRoot===document.querySelector(s)
      &&Boolean(state.__navRoot?.isConnected);
  },selector);
}
function selector(page:Page){return (page.viewportSize()?.width??1440)<=760?'.trk-tabbar':'.trk-sidebar-nav'}

for(const role of ['student','tutor'] as const){
  test(`persistent private frame while a real lazy chunk is delayed: ${role}`,async({page})=>{
    const start=role==='student'?'/me/account':'/tutor/account';
    const target=role==='student'?'/me/assistant':'/tutor/lessons';
    const label=role==='student'?'ИИ-помощник':'Занятия';
    const destination=role==='student'?/ИИ-помощник/:/Занятия|Уроки/;
    const asset=role==='student'?/\/assets\/assistant-overview-[^/]+\.js$/:/\/assets\/lessons-[^/]+\.js$/;
    let release!:()=>void,arrival!:()=>void;
    const gate=new Promise<void>(r=>{release=r}),requested=new Promise<void>(r=>{arrival=r});
    await page.route(asset,async r=>{arrival();await gate;await r.continue()});
    try{
      await login(page,role);await page.goto(start);
      const nav=privateNav(page);await expect(nav).toBeVisible();
      const entry=nav.getByRole('link',{name:label,exact:true});
      const s=selector(page);await rememberChrome(page,s);
      await entry.click();await requested;
      await expect(page).toHaveURL(url=>url.pathname===target);
      await expect(page.getByRole('main')).toHaveCount(1);
      await expect(page.getByLabel('Загрузка страницы',{exact:true})).toBeVisible();
      await page.waitForTimeout(600);
      await expect(nav).toBeVisible();
      expect(await sameChrome(page,s)).toBe(true);
      const samples=await page.evaluate(()=>(window as unknown as {__navSamples:{missing:number;replaced:number;count:number}}).__navSamples);
      expect(samples.count).toBeGreaterThan(10);expect(samples.missing).toBe(0);expect(samples.replaced).toBe(0);
      release();
      await expect(page.getByRole('main').getByRole('heading',{level:1,name:destination})).toBeVisible();
      expect(await sameChrome(page,s)).toBe(true);
      await page.goBack();await expect(page).toHaveURL(url=>url.pathname===start);
      expect(await sameChrome(page,s)).toBe(true);
      await page.goForward();await expect(page).toHaveURL(url=>url.pathname===target);
      expect(await sameChrome(page,s)).toBe(true);
      await expectNoHorizontalScroll(page);
    }finally{release()}
  });
}

test('failed route module shows inline error; intact cabinet permits another tab and Back without document reload',async({page})=>{
  await login(page,'student');await page.goto('/me/account');
  const nav=privateNav(page),s=selector(page);
  await expect(nav).toBeVisible();await rememberChrome(page,s);
  await page.route(/\/assets\/assistant-overview-[^/]+\.js$/,r=>r.abort('failed'));
  await nav.getByRole('link',{name:'ИИ-помощник',exact:true}).click();
  await expect(page.getByRole('main').getByRole('heading',{name:'Страница не загрузилась'})).toBeVisible();
  await expect(page.getByRole('main')).toHaveCount(1);
  await expect(nav).toBeVisible();expect(await sameChrome(page,s)).toBe(true);
  await nav.getByRole('link',{name:'Избранное',exact:true}).click();
  await expect(page.getByRole('main').getByRole('heading',{name:'Избранное'})).toBeVisible();
  expect(await sameChrome(page,s)).toBe(true);
  await page.goBack();
  await expect(page.getByRole('main').getByRole('heading',{name:'Страница не загрузилась'})).toBeVisible();
  expect(await sameChrome(page,s)).toBe(true);
  await page.goBack();
  await expect(page.getByRole('main').getByRole('heading',{name:'Профиль'})).toBeVisible();
  expect(await sameChrome(page,s)).toBe(true);
});

test('public navigation survives lazy Help and return with the same header and one main',async({page})=>{
  await page.goto('/');
  const s='.trh-public-nav > .hdr';
  await expect(page.locator(s)).toBeVisible();await rememberChrome(page,s);
  let release!:()=>void,arrival!:()=>void;
  const gate=new Promise<void>(r=>{release=r}),requested=new Promise<void>(r=>{arrival=r});
  await page.route(/\/assets\/help-[^/]+\.js$/,async r=>{arrival();await gate;await r.continue()});
  try{
    await page.locator('footer').getByRole('link',{name:'Помощь',exact:true}).click();
    await requested;
    await expect(page.getByLabel('Загрузка страницы',{exact:true})).toBeVisible();
    await expect(page.getByRole('main')).toHaveCount(1);
    expect(await sameChrome(page,s)).toBe(true);
    await page.waitForTimeout(550);await expect(page.locator(s)).toBeVisible();
    const samples=await page.evaluate(()=>(window as unknown as {__navSamples:{missing:number;replaced:number;count:number}}).__navSamples);
    expect(samples.count).toBeGreaterThan(10);expect(samples.missing).toBe(0);expect(samples.replaced).toBe(0);
    release();await expect(page.getByRole('main').getByRole('heading',{level:1})).toBeVisible();
    expect(await sameChrome(page,s)).toBe(true);
    await page.goBack();await expect(page).toHaveURL(url=>url.pathname==='/');expect(await sameChrome(page,s)).toBe(true);
  }finally{release();}
});

test('full conversation deliberately hides dock on phone, but the same mounted dock returns; explicit refresh restores authenticated routes',async({page})=>{
  await login(page,'student');await page.goto('/me/chats');
  const nav=privateNav(page),s=selector(page);await expect(nav).toBeVisible();
  await rememberChrome(page,s);
  const target=page.getByRole('navigation',{name:'Список переписок'}).getByRole('link').first();
  const href=await target.getAttribute('href');
  await target.click();await expect(page).toHaveURL(url=>url.pathname===href);
  if((page.viewportSize()?.width??1440)<=760)await expect(nav).toBeHidden();else await expect(nav).toBeVisible();
  expect(await sameChrome(page,s)).toBe(true);
  await page.goBack();await expect(page).toHaveURL(/\/me\/chats$/);
  await expect(nav).toBeVisible();expect(await sameChrome(page,s)).toBe(true);
  await page.reload();await expect(nav).toBeVisible();
  await expect(page.getByRole('main')).toHaveCount(1);
  await expect(page.locator('nav.trk-tabbar:visible, nav.trk-sidebar-nav:visible')).toHaveCount(1);
});
