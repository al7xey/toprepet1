import {expect,test} from '@playwright/test';
import {login,expectNoHorizontalScroll} from './helpers';

if(process.env.E2E_NEW_BROWSER==='webkit')test.use({browserName:'webkit'});
const local=/^http:\/\/127\.0\.0\.1:\d+$/;
const desktop={
 student:[['Поиск','/teachers','Репетиторы'],['Избранное','/me/favorites','Избранное'],['Заявки','/me/requests','Мои заявки'],['ИИ-помощник','/me/assistant','ИИ-помощник'],['Тестирование','/learn','Тестирование'],['Сообщения','/me/chats','Сообщения'],['Занятия','/me/lessons','Мои уроки'],['Профиль','/me/account','Профиль']],
 tutor:[['Заявки','/tutor/requests','Заявки'],['Тестирование','/learn','Тестирование'],['Сообщения','/tutor/chats','Сообщения'],['Занятия','/tutor/lessons','Уроки'],['Моя анкета','/tutor/profile','Моя анкета'],['Профиль','/tutor/account','Профиль']],
} as const;
const mobile={
 student:[['Поиск','/teachers','Репетиторы'],['Избранное','/me/favorites','Избранное'],['ИИ-помощник','/me/assistant','ИИ-помощник'],['Чаты','/me/chats','Сообщения'],['Профиль','/me/account','Профиль']],
 tutor:[['Заявки','/tutor/requests','Заявки'],['Занятия','/tutor/lessons','Уроки'],['Чаты','/tutor/chats','Сообщения'],['Профиль','/tutor/account','Профиль']],
} as const;
for(const role of ['student','tutor'] as const){
 test(`${role}: все первичные разделы открывают настоящие маршруты и подсвечивают только себя`,async({page,baseURL})=>{
   test.skip(!local.test(baseURL??'')||Boolean(process.env.E2E_API_URL),'Только статическая локальная демоверсия');
   await login(page,role);
   const compact=(page.viewportSize()?.width??1440)<=760;
   const nav=compact?page.locator('nav.trk-tabbar'):page.getByRole('complementary',{name:'Кабинет'});
   const entries=(compact?mobile:desktop)[role];
   const links=compact?nav.getByRole('link'):nav.locator('.trk-sidebar-nav a, .trk-sidebar-footer a');
   await expect(links).toHaveCount(entries.length);
   for(const [label,path,heading] of entries){
     const item=nav.getByRole('link',{name:new RegExp('^'+label+'(?:,|$)')});
     await item.click();
     await expect.poll(()=>new URL(page.url()).pathname.replace(/\/$/,'')).toBe(path);
     await expect(page.getByRole('heading',{name:heading,level:1,exact:true})).toBeVisible();
     await expect(nav).toBeVisible();
     await expect(nav.locator('a[aria-current="page"]')).toHaveAttribute('href',path);
     await expect(nav.locator('a[aria-current="page"]')).toHaveCount(1);
     await expectNoHorizontalScroll(page);
     if(path === '/me/assistant'){
       await expect(page.getByRole('region',{name:'Рабочее пространство ИИ-помощника'})).toHaveCount(0);
       await page.getByRole('link',{name:'Развернуть чат',exact:true}).click();
       await expect(page).toHaveURL('/me/chats/assistant');
       await expect(page.getByRole('region',{name:'Рабочее пространство ИИ-помощника'})).toBeVisible();
       if(compact) await expect(nav).toBeHidden();
       await page.getByRole('link',{name:'Назад',exact:true}).click();
       await expect(page).toHaveURL('/me/assistant');
       await expect(nav).toBeVisible();
       await expect(nav.locator('a[aria-current="page"]')).toHaveAttribute('href',path);
     }
   }
 });
 test(`${role}: доступ, оплата и возврат остаются в разделе профиля`,async({page,baseURL})=>{
   test.skip(!local.test(baseURL??'')||Boolean(process.env.E2E_API_URL),'Только статическая локальная демоверсия');
   await login(page,role);
   const prefix=role==='student'?'/me':'/tutor',product=role==='student'?'plus':'pro';
   const compact=(page.viewportSize()?.width??1440)<=760;
   const profile=compact
     ? page.locator('nav.trk-tabbar').getByRole('link',{name:'Профиль',exact:true})
     : page.getByRole('complementary',{name:'Кабинет'}).getByRole('link',{name:/^Профиль,/});
   const access=page.getByRole('main').getByRole('link',{name:'Доступ и чеки',exact:true});
   await access.click();
   await expect(page).toHaveURL(/\/account\/subscription/);
   await expect(profile).toHaveAttribute('aria-current','page');
   if(process.env.UX_EVIDENCE) await page.screenshot({path:process.env.UX_EVIDENCE+'/'+role+'-access-'+test.info().project.name+'.png'});
   await page.getByRole('link',{name:'Назад в профиль'}).click();
   await expect(page).toHaveURL(prefix+'/account');
   await page.goto('/checkout?product='+product);
   await expect(page.getByRole('heading',{name:'Оформление доступа',exact:true})).toBeVisible();
   await expect(profile).toHaveAttribute('aria-current','page');
   const back=page.getByRole('link',{name:'Доступ и чеки',exact:true});
   await expect(back).toBeVisible();
   await back.click();
   await expect(page).toHaveURL('/account/subscription?product='+product);
   await expect(profile).toHaveAttribute('aria-current','page');
   if(role==='tutor'){
     await page.goto('/tutor/pro-materials');
     await expect(page.getByRole('heading',{name:'Помощник преподавателя',exact:true})).toBeVisible();
     await expect(profile).toHaveAttribute('aria-current','page');
     await page.getByRole('link',{name:'В материалы',exact:true}).click();
     await expect(page).toHaveURL(/\/tutor\/materials/);
   }
   await expectNoHorizontalScroll(page);
 });
}
test('Администратор возвращается из поддержки подписок к метрикам без доступа к чужому кабинету',async({page,baseURL})=>{
  test.skip(!local.test(baseURL??'')||Boolean(process.env.E2E_API_URL),'Только статическая локальная демоверсия');
  await login(page,'admin');
  await page.goto('/admin/subscriptions');
  await expect(page.getByRole('heading',{name:'Поддержка подписок',exact:true})).toBeVisible();
  const compact=(page.viewportSize()?.width??1440)<=760;
  if(!compact) await expect(page.getByRole('complementary',{name:'Кабинет'}).getByRole('link',{name:'Метрики',exact:true})).toHaveAttribute('aria-current','page');
  await page.getByRole('link',{name:'К метрикам',exact:true}).click();
  await expect(page).toHaveURL(/\/admin\/metrics/);
  await page.goto('/me/account');
  await expect(page).toHaveURL(/\/admin\/disputes/);
  await expectNoHorizontalScroll(page);
});

