import {expect,test} from '@playwright/test';
import {login,expectNoHorizontalScroll} from './helpers';

if(process.env.E2E_NEW_BROWSER==='webkit')test.use({browserName:'webkit'});
test.skip(Boolean(process.env.E2E_API_URL),'Isolated browser demo only');
const before=process.env.PROFILE_BASELINE==='1',proof=process.env.PROFILE_H_PROOF;
const routes={student:[['Мои занятия','/me/lessons'],['Мои репетиторы','/me/tutors'],['Мои заявки','/me/requests'],['Моя подготовка','/me/practice'],['Тестирование','/learn'],['История обучения','/me/history'],['Подписка','/account/subscription?product=plus'],['Уведомления','/me/notifications']],tutor:[['Моя анкета','/tutor/profile'],['Ученики','/tutor/students'],['Расписание','/tutor/schedule'],['Материалы','/tutor/materials'],['Статистика анкеты','/tutor/profile/stats'],['Размещение','/tutor/finance'],['Отзывы','/tutor/reviews'],['Тестирование','/learn'],['Подписка','/account/subscription?product=pro'],['Документы','/tutor/documents'],['Уведомления','/tutor/notifications']]} as const;
for(const role of ['student','tutor'] as const){
  test(`${role}: профиль — независимые смысловые группы, фактические маршруты и стабильная оболочка`,async({page,browserName},info)=>{
    await login(page,role);
    const path=role==='student'?'/me/account':'/tutor/account';
    await page.goto(path);
    const main=page.getByRole('main'),nav=main.getByRole('navigation',{name:'Разделы кабинета',exact:true});
    await expect(nav).toBeVisible();
    const shell=page.locator((page.viewportSize()?.width??1440)<=760?'nav.trk-tabbar':'.trk-sidebar');
    await expect(shell).toBeVisible();
    if(role==='student') {
      const results=main.getByRole('region',{name:'Результаты тестов'});
      await expect.poll(()=>results.getByText('Загружаем результаты…',{exact:true}).count()).toBe(0);
    }
    if((page.viewportSize()?.width??1440)>760) await expect.poll(()=>main.locator('.trk-profile-stat > b').allTextContents()).not.toContain('—');
    if(proof) await page.screenshot({path:`${proof}/${browserName}-${info.project.name}-${role}-profile.png`,fullPage:true,animations:'disabled'});
    if(before)return;
    await expect(main.getByRole('region',{name:'Личные данные'})).toContainText(role==='student'?'Ученик':'Репетитор');
    const identity=await main.locator('.trk-profile-contact').evaluate(el=>Array.from(el.children).map(c=>{const r=c.getBoundingClientRect();return {x:r.x,y:r.y};}));
    expect(Math.max(...identity.map(r=>r.x))-Math.min(...identity.map(r=>r.x))).toBeLessThan(1);
    expect(identity[1].y).toBeGreaterThan(identity[0].y);expect(identity[2].y).toBeGreaterThan(identity[1].y);
    await expect(nav.getByRole('heading')).toHaveText(role==='student'?['Занятия','Учеба','Аккаунт']:['Работа','Анкета и обучение','Аккаунт']);
    await expect(nav.getByRole('link')).toHaveCount(routes[role].length);
    await expect(main.getByText('Доступ и чеки',{exact:true})).toHaveCount(0);
    await expect(main.getByText(/(?:199|499)\s*₽/)).toHaveCount(0);
    await expect(main.getByRole('region',{name:'Персональная подготовка'})).toHaveCount(0);
    if(role==='student') {
      await expect(main.getByRole('region',{name:'Результаты тестов'})).toHaveCount(0);
      await page.goto(path+'#study-results');
      await expect(main.getByRole('region',{name:'Результаты тестов'})).toBeVisible();
      await expect(main.getByRole('link',{name:'Выбрать тест',exact:true})).toBeVisible();
      await page.goto(path);await expect(nav).toBeVisible();
    }
    await expect(nav.getByRole('link',{name:'Подписка',exact:true})).not.toHaveAttribute('aria-describedby',/.+/);
    await expectNoHorizontalScroll(page);
    await shell.evaluate(el=>el.setAttribute('data-profile-shell-id','same'));
    for(const [label,destination] of routes[role]){
      const link=nav.getByRole('link',{name:label,exact:true});await expect(link).toHaveAttribute('href',destination);
      await link.click();
      await expect.poll(()=>new URL(page.url()).pathname.replace(/\/$/,'')+new URL(page.url()).search).toBe(destination);
      await expect(main.getByRole('heading',{level:1}).first()).toBeVisible();
      await expect(shell).toHaveAttribute('data-profile-shell-id','same');
      if(label==='Подписка') {
        await expect(main.getByRole('heading',{name:'Подписка',level:1})).toBeVisible();
        // Static preview intentionally has no order API, and must not invent receipts.
        await expect(main.getByRole('heading',{name:'Платный доступ пока не запущен'})).toBeVisible();
        await expect(main.getByRole('region',{name:'История заказов'})).toHaveCount(0);
        if(proof) await page.screenshot({path:`${proof}/${browserName}-${info.project.name}-${role}-subscription.png`,fullPage:true,animations:'disabled'});
      }
      await page.goBack();await expect(page).toHaveURL(path);await expect(nav).toBeVisible();
    }
    await main.getByRole('link',{name:'Настройки',exact:true}).click();
    await expect(page).toHaveURL(path+'/settings');await expect(main.getByRole('heading',{name:'Настройки',exact:true})).toBeVisible();
    await page.goBack();await expect(nav).toBeVisible();
    await main.getByRole('link',{name:/Редактировать профиль/}).click();await expect(page).toHaveURL(path+'/settings?section=data');
  });
}

test('Кружок непрочитанного: 0 скрыт, 1/10/99+ одинаковы, реальные уведомления и чат отдельно',async({page,browserName},info)=>{
  test.skip((page.viewportSize()?.width??1440)>760,'Mobile dock only');
  await login(page,'student');
  const sizes:number[][]=[];
  for(const count of [1,10,137,0]){
    await page.evaluate(count=>{
      const key='toprepet-mock-v5',s=JSON.parse(localStorage.getItem(key)!);
      const own=new Set(s.conversations.filter((c:{studentId:string})=>c.studentId===s.sessionUserId).map((c:{id:string})=>c.id));
      s.messages=s.messages.filter((m:{id:string})=>!m.id.startsWith('h-unread-'));
      const incoming=s.messages.filter((m:{conversationId:string;authorId:string|null})=>own.has(m.conversationId)&&m.authorId&&m.authorId!==s.sessionUserId);
      for(const m of incoming)m.read=true;
      for(let i=0;i<count;i++)s.messages.push({...incoming[0],id:'h-unread-'+i,read:false});
      s.notifications=s.notifications.filter((n:{id:string})=>!n.id.startsWith('h-notice-'));
      const notices=s.notifications.filter((n:{userId:string})=>n.userId===s.sessionUserId);
      for(const n of notices)n.read=true;
      for(let i=0;i<count;i++)s.notifications.push({...notices[0],id:'h-notice-'+i,read:false});
      localStorage.setItem(key,JSON.stringify(s));
    },count);
    await page.goto('/me/account');
    const dock=page.locator('.trk-tabbar'),chat=dock.getByRole('link',{name:/^Чаты/}),profile=dock.getByRole('link',{name:'Профиль',exact:true});
    await expect(dock).toBeVisible();
    if(count===0){await expect(dock.locator('.dock-count')).toHaveCount(0);continue;}
    for(const el of [chat,profile]){
      const badge=el.locator('.dock-count');await expect(badge).toHaveText(count>99?'99+':String(count));
      const geom=await badge.evaluate(el=>{const r=el.getBoundingClientRect(),c=getComputedStyle(el),t=document.createRange();t.selectNodeContents(el);const b=t.getBoundingClientRect();return {w:r.width,h:r.height,dx:(b.left+b.right-r.left-r.right)/2,dy:(b.top+b.bottom-r.top-r.bottom)/2,display:c.display,radius:c.borderRadius,bg:c.backgroundColor,pad:c.padding}});
      sizes.push([geom.w,geom.h]);
      if(!before){expect(geom.w).toBeCloseTo(24,1);expect(geom.h).toBeCloseTo(24,1);expect(Math.abs(geom.dx)).toBeLessThan(1.5);expect(Math.abs(geom.dy)).toBeLessThan(1.5);expect(geom.radius).toBe('50%');expect(geom.bg).toBe('rgb(48, 49, 57)');expect(geom.pad).toBe('0px');}
    }
    await expect(chat).toHaveAccessibleName('Чаты, непрочитанных: '+count);
    await expect(profile).toHaveAccessibleDescription(new RegExp(String(count)));
    if(proof)await dock.screenshot({path:`${proof}/${browserName}-${info.project.name}-badge-${count}.png`,animations:'disabled'});
  }
  if(!before)expect(new Set(sizes.map(s=>s.join('x'))).size).toBe(1);
  console.log('badge geometry:',sizes);
});
