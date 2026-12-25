import {expect, test} from '@playwright/test';
import {login,expectNoHorizontalScroll} from './helpers';

const scenarios=[
  {role:'student',path:'/me/chats/new?tutor=previous-demo-listing',title:'Переписка недоступна',action:'К каталогу',to:'/teachers',name:'chat'},
  {role:'student',path:'/me/lessons/removed-demo-lesson',title:'Урок недоступен',action:'К моим урокам',to:'/me/lessons',name:'student-lesson'},
  {role:'tutor',path:'/tutor/disputes/missing',title:'Спор недоступен',action:'К урокам',to:'/tutor/lessons',name:'tutor-dispute'},
  {role:'student',path:'/book/ekaterina-morozova/done?lesson=removed-demo-lesson',title:'Запись не найдена',action:'К моим урокам',to:'/me/lessons',name:'booking'}
] as const;
for(const item of scenarios) for(const [w,h] of [[320,568],[390,844],[768,1024],[1440,900],[844,390]]) test(item.title+' · '+w+'px',async({page,baseURL})=>{
  test.skip(Boolean(process.env.E2E_API_URL)||!/^http:\/\/127\.0\.0\.1:\d+$/.test(baseURL??''),'Только локальное демо');
  await page.context().route('**/*',r=>new URL(r.request().url()).origin===baseURL?r.continue():r.abort());
  await page.setViewportSize({width:w,height:h});
  await login(page,item.role);
  await page.goto(item.path);
  const alert=page.getByRole('main').getByRole('alert').filter({has:page.getByRole('heading',{name:item.title,exact:true})});
  await expect(alert).toBeVisible();
  if (process.env.PRIVATE_MISSING_CAPTURE && [390,1440].includes(w)) await page.screenshot({path:process.env.PRIVATE_MISSING_CAPTURE+'-'+item.name+'-'+w+'.png'});
  const card=alert.locator('.tr-route-card');
  await expect(card).toBeVisible();
  const heading=card.getByRole('heading',{name:item.title,exact:true}), link=card.getByRole('link',{name:item.action,exact:true});
  await expect(heading).toBeInViewport({ratio:1});
  await expect(link).toBeInViewport({ratio:1});
  const box=await card.boundingBox(), title=await heading.boundingBox(), button=await link.boundingBox();
  expect(title!.x-box!.x).toBeGreaterThanOrEqual(16);
  expect(button!.x-box!.x).toBeGreaterThanOrEqual(16);
  await expect(alert.getByRole('button',{name:'Повторить'})).toHaveCount(0);
  await expectNoHorizontalScroll(page);
  await link.click();
  await expect.poll(()=>new URL(page.url()).pathname.replace(/\/$/,'')).toBe(item.to);
  await expect(page.getByRole('heading',{name:item.to==='/teachers'?'Репетиторы':item.role==='tutor'?'Уроки':'Мои уроки',exact:true,level:1})).toBeVisible();
});
