import {expect, test} from '@playwright/test';
import {login, expectNoHorizontalScroll} from './helpers';

test.skip(Boolean(process.env.E2E_API_URL), 'Isolated browser demo');
test('Список заявок оставляет приостановленные в текущих, но не закрытых', async({page})=>{
  await login(page,'student');
  await page.evaluate(()=>{
    const key='toprepet-mock-v5',s=JSON.parse(localStorage.getItem(key)!);
    s.requests.find((r:{id:string})=>r.id==='r-1').status='paused';
    localStorage.setItem(key,JSON.stringify(s));
  });
  await page.goto('/me/requests');
  const current=page.getByRole('article').filter({hasText:'Приостановлена'});
  await expect(current).toBeVisible();
  await page.getByRole('tab',{name:'Закрытые'}).click();
  await expect(current).toHaveCount(0);
  await page.getByRole('tab',{name:'Текущие'}).click();
  await expect(current).toBeVisible();
  await expectNoHorizontalScroll(page);
});

test('Избранное сохраняет запрос при открытии и возврате из анкеты',async({page})=>{
  await login(page,'student');
  await page.evaluate(()=>{
    const key='toprepet-mock-v5',s=JSON.parse(localStorage.getItem(key)!);
    s.favoriteTutorIds={[s.sessionUserId]:s.tutors.slice(0,6).map((t:{id:string})=>t.id)};
    localStorage.setItem(key,JSON.stringify(s));
  });
  await page.goto('/me/favorites');
  const search=page.getByRole('searchbox',{name:'Поиск в избранном'});
  await search.fill('Физика');
  await expect(page.locator('.fav-card-wrap')).toHaveCount(1);
  const target=page.locator('.fav-card-wrap [data-tutor-id]').first();
  const id=await target.getAttribute('data-tutor-id');
  await target.click();
  await page.waitForURL(/\/teachers\//);
  await page.goBack();
  await expect(search).toHaveValue('Физика');
  await expect(page.locator(`[data-tutor-id="${id}"]`)).toBeVisible();
  await expectNoHorizontalScroll(page);
});

test('Навигация профиля нейтральная, в архиве виден год, урок открывается из строки',async({page})=>{
  await login(page,'student');
  await page.goto('/me/account');
  await expect(page.getByRole('main').getByRole('link',{name:'Доступ и чеки',exact:true})).not.toHaveClass(/plan-surface/);
  await expect(page.getByRole('link',{name:'Доступ и чеки'})).toHaveAttribute('href','/account/subscription?product=plus');
  await page.evaluate(()=>{
    const key='toprepet-mock-v5',s=JSON.parse(localStorage.getItem(key)!);
    s.lessons.find((l:{id:string})=>l.id==='l-4').start='2024-12-10T10:00:00Z';
    localStorage.setItem(key,JSON.stringify(s));
  });
  await page.goto('/me/lessons?scope=past');
  const card=page.locator('.trk-lesson').filter({has:page.locator('a[href="/me/lessons/l-4"]')});
  await expect(card).toContainText('2024');
  await card.locator('a').first().click();
  await expect(page).toHaveURL(/\/me\/lessons\/l-4/);
  await expectNoHorizontalScroll(page);
});

test('Бюджет показан перед ответами, а не только ниже всех карточек',async({page})=>{
  await login(page,'student');
  await page.goto('/me/requests/r-1');
  await expect(page.locator('.p-request-header-facts')).toContainText('1 800 ₽');
  await expect(page.locator('.p-replies-count')).toHaveText('Получено: 2');
  await expectNoHorizontalScroll(page);
});
