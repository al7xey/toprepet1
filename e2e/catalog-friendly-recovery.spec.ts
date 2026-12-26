import { expect, test } from '@playwright/test';
import { expectNoHorizontalScroll } from './helpers';

const loopback = /^http:\/\/127\.0\.0\.1:\d+$/;
test.skip(!loopback.test(process.env.E2E_API_URL ?? ''), 'Requires local HTTP test environment.');

test('Каталог: фильтры в общей форме и восстановление выдачи после сетевого сбоя', async ({page,baseURL}) => {
  test.skip(!loopback.test(baseURL??''), 'Requires local HTTP site.');
  let fail = true;
  const endpoint = (url: URL) => url.pathname === '/tutors';
  await page.route(endpoint, route => fail ? route.abort() : route.fulfill({json:{items:[],total:0,nextCursor:null}}));
  await page.goto('/teachers');
  await expect(page.getByRole('alert')).toContainText('Не удалось загрузить каталог.');
  await expect(page.getByRole('alert')).not.toContainText('Failed to fetch');
  await expect(page.locator('a.tc')).toHaveCount(0);
  fail = false;
  await page.getByRole('button',{name:'Повторить'}).click();
  await expect(page.getByText('Репетиторы не найдены',{exact:true})).toBeVisible();
  await page.getByRole('button',{name:'Фильтры',exact:true}).click();
  const format=page.getByRole('group',{name:'Формат занятий'});
  await format.getByRole('tab',{name:'Онлайн',exact:true}).click();
  await expect(format.getByRole('tab',{name:'Онлайн',exact:true})).toHaveAttribute('aria-selected','true');
  await expect(page.getByLabel('Длительность занятия')).toHaveCount(0);
  const [request] = await Promise.all([
    page.waitForRequest(req=>endpoint(new URL(req.url())) && new URL(req.url()).searchParams.get('lessonFormat') === 'online'),
    page.getByRole('button',{name:'Применить',exact:true}).click(),
  ]);
  expect(new URL(request.url()).searchParams.has('durationMin')).toBe(false);
  expect(new URL(request.url()).searchParams.has('lessonBudgetMax')).toBe(false);
  await expectNoHorizontalScroll(page);
});
