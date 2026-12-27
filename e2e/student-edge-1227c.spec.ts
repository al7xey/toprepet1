import {expect,test} from '@playwright/test';
import {login,expectNoHorizontalScroll} from './helpers';

if(process.env.STUDENT_EDGE_WEBKIT==='1')test.use({browserName:'webkit'});
test.skip(Boolean(process.env.E2E_API_URL),'Isolated browser demo');
async function fixture(page:import('@playwright/test').Page){
  await login(page,'student');
  await page.evaluate(()=>{
    const key='toprepet-mock-v5',s=JSON.parse(localStorage.getItem(key)!);
    const now=Date.now(),day=86400000,t0=s.tutors[0],l0=s.lessons.find((l:{id:string})=>l.id==='l-4'),r=s.requests.find((r:{id:string})=>r.id==='r-1'),n0=s.notifications.find((n:{userId:string})=>n.userId===s.sessionUserId);
    for(let i=0;i<24;i++){
      const tutor={...structuredClone(t0),id:'synthetic-'+i,name:'Учебный репетитор '+i};
      s.tutors.push(tutor);
      s.lessons.push({...structuredClone(l0),id:'synthetic-lesson-'+i,tutorId:tutor.id,tutorName:tutor.name,status:['cancelled','completed','no_show_tutor'][i%3],start:new Date(now-(i+8)*day).toISOString()});
      s.requests.push({...structuredClone(r),id:'synthetic-request-'+i,subject:'Математика '+i,status:['expired','closed','booked'][i%3],createdAt:new Date(now-(i+9)*day).toISOString(),expiresAt:new Date(now-(i+2)*day).toISOString()});
      s.notifications.push({...structuredClone(n0),id:'synthetic-note-'+i,title:'Учебное уведомление '+i,read:i%2===0,at:new Date(now-(i+1)*3600000).toISOString()});
    }
    s.favoriteTutorIds={[s.sessionUserId]:s.tutors.map((t:{id:string})=>t.id)};
    r.status='paused';localStorage.setItem(key,JSON.stringify(s));
  });
}
test('Длинный список избранного раскрывается частями и сохраняет окно после возврата',async({page})=>{
  await fixture(page);await page.goto('/me/favorites');
  const cards=page.locator('.fav-card-wrap');
  await expect(cards).toHaveCount(12);
  await page.getByRole('button',{name:'Показать еще 12'}).click();await expect(cards).toHaveCount(24);
  await expect(page.getByText('Показано 24 из 34')).toBeVisible();
  const search=page.getByRole('searchbox',{name:'Поиск в избранном'});await search.fill('Учебный репетитор 17');await expect(cards).toHaveCount(1);
  await search.fill('');await expect(cards).toHaveCount(24);
  await page.reload();await expect(cards).toHaveCount(24);await expectNoHorizontalScroll(page);
});
test('В архиве можно отделить пропуски от отмен и вернуться в тот же фильтр',async({page})=>{
  await fixture(page);await page.goto('/me/lessons?scope=past');
  const cards=page.locator('.trk-lesson');await expect(cards).toHaveCount(12);
  await page.getByLabel('Показать занятия').selectOption('missed');await expect(cards).toHaveCount(8);
  await cards.locator('a').first().click();await expect(page.locator('main a[href="/me/lessons?scope=past&result=missed"]')).toBeVisible();
  await page.locator('main a[href="/me/lessons?scope=past&result=missed"]').click();await expect(cards).toHaveCount(8);
  await page.getByLabel('Показать занятия').selectOption('cancelled');await expect(cards.first()).toContainText('Отменён');await expectNoHorizontalScroll(page);
});
test('Приостановленная заявка возвращается в текущие, истекшая — в свой фильтр архива',async({page})=>{
  await fixture(page);await page.goto('/me/requests/r-1');const back=page.locator('main a.trk-back');await expect(back).toHaveAttribute('href','/me/requests');await back.click();
  await expect(page.getByRole('tab',{name:'Текущие'})).toHaveAttribute('aria-selected','true');
  await page.getByRole('tab',{name:'Закрытые'}).click();await expect(page.locator('.trk-request')).toHaveCount(12);
  await page.getByLabel('Показать заявки').selectOption('expired');await expect(page.locator('.trk-request')).toHaveCount(8);
  await page.locator('.trk-request a').first().click();await expect(back).toHaveAttribute('href','/me/requests?status=closed&result=expired');await back.click();await expect(page.getByLabel('Показать заявки')).toHaveValue('expired');await expectNoHorizontalScroll(page);
});
test('Свои репетиторы находятся по имени при длинном списке',async({page})=>{
  await fixture(page);await page.goto('/me/tutors');const cards=page.locator('.mr-member-card');await expect(cards).toHaveCount(12);
  const search=page.getByRole('searchbox',{name:'Поиск моих репетиторов'});await search.fill('Учебный репетитор 17');await expect(cards).toHaveCount(1);
  await page.reload();await expect(search).toHaveValue('Учебный репетитор 17');await expect(cards).toHaveCount(1);
  await search.fill('qzx-нет');await expect(page.getByText('Репетиторы не найдены')).toBeVisible();await page.getByRole('button',{name:'Сбросить поиск'}).click();await expect(cards).toHaveCount(12);
});
test('Непрочитанные отделены от старых, состояние фильтра сохраняется при перезагрузке',async({page})=>{
  await fixture(page);await page.goto('/me/notifications');const items=page.locator('.mr-notice-list > li');await expect(items).toHaveCount(12);
  await page.getByRole('tab',{name:'Непрочитанные'}).click();await expect(items.first().locator('.trk-note-dot')).toBeVisible();
  await expect.poll(async()=>await items.locator('.trk-note-dot').count()===await items.count()).toBe(true);
  await page.reload();await expect(page.getByRole('tab',{name:'Непрочитанные'})).toHaveAttribute('aria-selected','true');await expectNoHorizontalScroll(page);
});
test('Длинная причина отмены сохраняется, но не отправляется за пределами серверного лимита',async({page})=>{
  await login(page,'student');await page.goto('/me/lessons/l-1');
  await page.getByRole('button',{name:'Отменить урок'}).click();const modal=page.getByRole('dialog',{name:'Отменить урок?'});
  await modal.getByRole('button',{name:'Другое'}).click();const input=modal.getByLabel('Что случилось');const submit=modal.getByRole('button',{name:'Отменить урок'});
  await input.fill('Я'.repeat(1001));await expect(input).toHaveValue('Я'.repeat(1001));await expect(modal.getByText('Сократите причину до 1000 символов')).toBeVisible();await expect(submit).toBeDisabled();
  await input.fill('Я'.repeat(1000));await expect(submit).toBeEnabled();await modal.getByRole('button',{name:'Не отменять'}).click();await expect(modal).toBeHidden();
});


test('После удаления последней сохраненной анкеты старый фильтр не скрывает следующую',async({page})=>{
  await login(page,'student');
  await page.evaluate(()=>{
    const key='toprepet-mock-v5',s=JSON.parse(localStorage.getItem(key)!);
    s.favoriteTutorIds={[s.sessionUserId]:[s.tutors[0].id]};
    localStorage.setItem(key,JSON.stringify(s));sessionStorage.setItem('toprepet-favorites-query:'+s.sessionUserId,s.tutors[0].name);
  });
  await page.goto('/me/favorites');const heart=page.locator('.fav-heart').first();await expect(heart).toBeEnabled();
  await page.locator('.fav-heart').first().click();await expect(page.getByText('Пока никого не сохранили')).toBeVisible();
  await page.goto('/teachers');await page.locator('.fav-heart').nth(1).click();await expect(page.locator('.fav-heart').nth(1)).toHaveAttribute('aria-pressed','true');
  await page.goto('/me/favorites');await expect(page.locator('.fav-card-wrap')).toHaveCount(1);
});
