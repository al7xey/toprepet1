import { expect, test } from '@playwright/test';
import { expectNoHorizontalScroll, login } from './helpers';

if (process.env.E2E_NEW_BROWSER === 'webkit') test.use({ browserName: 'webkit' });

for (const viewport of [{ width: 320, height: 568 }, { width: 390, height: 844 }, { width: 1440, height: 900 }]) {
  test.describe(`Анкета без свободного времени · ${viewport.width}`, () => {
    test.use({ viewport, hasTouch: viewport.width < 761, isMobile: viewport.width < 761 });
    test('показывает период проверки и позволяет написать без выбора времени', async ({ page, baseURL }, info) => {
      test.skip(info.project.name !== 'desktop' || !!process.env.E2E_API_URL || !/^http:\/\/127\.0\.0\.1:\d+$/.test(baseURL ?? ''), 'Изолированное локальное демо');
      await login(page, 'student');
      await page.evaluate(() => {
        const key = 'toprepet-mock-v5';
        const state = JSON.parse(localStorage.getItem(key)!);
        state.weeks['anna-sokolova'] = { days: [] };
        state.exceptions['anna-sokolova'] = [];
        localStorage.setItem(key, JSON.stringify(state));
      });
      await page.goto('/teachers/anna-sokolova');
      const contact = page.getByRole('complementary', { name: 'Связь с преподавателем' });
      await expect(contact.getByRole('button', { name: 'Написать', exact: true })).toBeVisible();
      await expect(contact.getByRole('status')).toHaveText('Нет свободного времени на ближайшие 14 дней. Напишите преподавателю, чтобы договориться.');
      await expect(contact.getByRole('button', { name: 'Расписание', exact: true })).toHaveCount(0);
      await expect(contact.getByRole('link', { name: 'Записаться на урок', exact: true })).toHaveCount(0);
      await expectNoHorizontalScroll(page);
      if (process.env.UX_CAPTURE_PROFILE_AFTER) {
        await contact.scrollIntoViewIfNeeded();
        await page.screenshot({ path: process.env.UX_CAPTURE_PROFILE_AFTER + '/empty-profile-after-' + viewport.width + '.png' });
      }
      await contact.getByRole('button', { name: 'Написать', exact: true }).click();
      await expect(page).toHaveURL(/\/me\/chats\/(?:new|[^/?]+)/);
      await expect(page.getByRole('link',{name:'Анкета: Анна Соколова'})).toHaveAttribute('href','/teachers/anna-sokolova/');
      await expect(page.getByRole('log',{name:'Переписка: Анна Соколова'})).toBeVisible();
    });
  });
}

// This case is opt-in: only a disposable Django fixture with the named
// teacher's weekly schedule emptied by the test operator may run it.
test('ошибка сети не считается пустым расписанием; повтор получает реальное пустое расписание', async ({ page, baseURL }, info) => {
  const api = process.env.E2E_API_URL ?? '';
  const local = /^http:\/\/127\.0\.0\.1:\d+$/;
  test.skip(info.project.name !== 'desktop' || process.env.E2E_PROFILE_EMPTY_HTTP !== '1' || !local.test(api) || !local.test(baseURL ?? ''), 'Изолированный Django со специально подготовленным расписанием');
  await login(page, 'student');
  let outage = true;
  await page.route(url => url.origin === api && url.pathname === '/tutors/anna-sokolova/slots', async route => {
    if (!outage) return route.continue();
    return route.fulfill({ status: 503, headers: { 'Access-Control-Allow-Origin': baseURL!, 'Access-Control-Allow-Credentials': 'true' }, json: { message: 'Расписание временно недоступно.' } });
  });
  await page.goto('/teachers/anna-sokolova');
  const contact = page.getByRole('complementary', { name: 'Связь с преподавателем' });
  const note = contact.getByRole('status');
  await expect(contact.getByRole('button', { name: 'Написать', exact: true })).toBeVisible();
  await expect(contact.getByRole('alert')).toBeVisible();
  await expect(note).toHaveCount(0);
  outage = false;
  const [response] = await Promise.all([
    page.waitForResponse(r => r.url().startsWith(api + '/tutors/anna-sokolova/slots?') && r.status() === 200),
    contact.getByRole('button', { name: 'Повторить', exact: true }).click(),
  ]);
  expect(await response.json()).toEqual([]);
  await expect(note).toContainText('Нет свободного времени на ближайшие 14 дней.');
  await expect(contact.getByRole('alert')).toHaveCount(0);
  await expect(contact.getByRole('link', { name: 'Записаться на урок', exact: true })).toHaveCount(0);
  await contact.getByRole('button', { name: 'Написать', exact: true }).click();
  await expect(page).toHaveURL(/\/me\/chats\/(?:new|[^/?]+)/);
  await expect(page.getByRole('link',{name:'Анкета: Анна Соколова'})).toHaveAttribute('href','/teachers/anna-sokolova/');
  await expect(page.getByRole('log',{name:'Переписка: Анна Соколова'})).toBeVisible();
});

test('Короткое знакомство доступно из анкеты, даже когда обычный урок не помещается',async({page,baseURL})=>{
  test.skip(Boolean(process.env.E2E_API_URL)||!/^http:\/\/127\.0\.0\.1:\d+$/.test(baseURL??''),'Изолированное локальное демо');
  const id='ekaterina-morozova';
  await login(page,'student');
  await page.evaluate(id=>{
    const key='toprepet-mock-v5',s=JSON.parse(localStorage.getItem(key)!);
    Object.assign(s.tutors.find((t:{id:string})=>t.id===id),{durations:[60],introMinutes:20});
    s.weeks[id]={days:[1,2,3,4,5,6,7].map(weekday=>({weekday,intervals:[{from:'18:00',to:'18:30'}]}))};s.exceptions[id]=[];
    localStorage.setItem(key,JSON.stringify(s));
  },id);
  await page.goto('/teachers/'+id+'/');
  const contact=page.getByRole('complementary',{name:'Связь с преподавателем'});
  const intro=contact.getByRole('link',{name:'Бесплатное знакомство',exact:true});
  await expect(intro).toBeVisible();
  await expect(contact.getByRole('status')).toContainText(/На урок длительностью 60.минут нет времени/);
  await expect(contact.getByRole('link',{name:'Записаться на урок'})).toHaveCount(0);
  await expect(contact.getByRole('button',{name:'Написать',exact:true})).toBeVisible();
  await intro.click();
  await expect(page.getByRole('heading',{name:'Запись на знакомство',exact:true})).toBeVisible();
  await expect(page).toHaveURL(url=>url.pathname==='/book/'+id && url.searchParams.get('kind')==='intro');
  const time=page.getByRole('button',{name:'18:00',exact:true});
  await time.click();
  await expect(time).toHaveAttribute('aria-pressed','true');
  await expect(page.getByRole('button',{name:'Записаться на знакомство',exact:true})).toBeVisible();
});

test('Сбой короткого расписания не прячет переписку и не выдает общее отсутствие времени',async({page,baseURL})=>{
  const api=process.env.E2E_API_URL;
  const local=/^http:\/\/127\.0\.0\.1:\d+$/;
  test.skip(!api||!local.test(api)||!local.test(baseURL??''),'Изолированное локальное HTTP-API');
  const id='ekaterina-morozova';
  let regular=0,short=0;
  await page.route(url=>url.origin===api&&url.pathname==='/tutors/'+id+'/slots',async route=>{
    const params=new URL(route.request().url()).searchParams;
    if(params.get('kind')!=='intro'){regular++;return route.fulfill({json:[]});}
    if(++short===1)return route.fulfill({status:503,json:{detail:'Временный сбой'}});
    return route.continue();
  });
  await page.goto('/teachers/'+id+'/');
  const contact=page.getByRole('complementary',{name:'Связь с преподавателем'});
  const error=contact.getByRole('alert');
  await expect(error).toContainText('Не удалось загрузить время для знакомства.');
  await expect(contact.getByRole('status')).not.toContainText('Нет свободного времени на ближайшие');
  await expect(contact.getByRole('button',{name:'Написать',exact:true})).toBeVisible();
  await error.getByRole('button',{name:'Повторить'}).click();
  await expect(contact.getByRole('link',{name:'Бесплатное знакомство',exact:true})).toBeVisible();
  expect(regular).toBe(1);expect(short).toBe(2);
});
