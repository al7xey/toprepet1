import { expect,test } from '@playwright/test';
import { expectNoHorizontalScroll,login } from './helpers';

test('метрики занятий показывают действительные даты расчёта по Москве', async ({page,baseURL}, info) => {
  test.skip(Boolean(process.env.E2E_API_URL) || !/^http:\/\/127\.0\.0\.1:\d+$/.test(baseURL ?? ''),'Изолированное локальное демо');
  const origin = new URL(baseURL!).origin;
  await page.route(url => /^https?:$/.test(url.protocol) && url.origin !== origin, route => route.abort());
  await page.clock.setFixedTime(new Date('2029-01-15T10:00:00Z'));
  await login(page,'admin');
  await page.goto('/admin/metrics');
  const lessons=page.getByRole('region',{name:/^Занятия/});
  await expect(lessons.getByText('завершено',{exact:true})).toBeVisible();
  await expect(lessons.getByText('подтверждено',{exact:true})).toBeVisible();
  await expectNoHorizontalScroll(page);
  if(process.env.TOPREPET_METRICS_PERIOD_PROOF) await lessons.screenshot({path:`${process.env.TOPREPET_METRICS_PERIOD_PROOF}-${info.project.name}.png`,animations:'disabled'});
  await expect(lessons.getByRole('heading',{name:'Занятия',exact:true})).toBeVisible();
  const bounds=lessons.locator('time');
  await expect(bounds).toHaveCount(2);
  await expect(bounds.nth(0)).toHaveAttribute('datetime','2028-12-16T10:00:00.000Z');
  await expect(bounds.nth(1)).toHaveAttribute('datetime','2029-02-14T10:00:00.000Z');
  await expect(bounds.nth(0)).toHaveText(/16 дек.*2028.*13:00/);
  await expect(bounds.nth(1)).toHaveText(/14 февр.*2029.*13:00/);
  await expect(lessons.getByText(/Период:.*МСК/)).toBeVisible();
});

test('Django: период в кабинете совпадает с границами ответа сервера', async ({page,baseURL}) => {
  const api=process.env.E2E_API_URL;
  const loopback=/^http:\/\/127\.0\.0\.1:\d+$/;
  test.skip(!loopback.test(api ?? '') || !loopback.test(baseURL ?? ''),'Только локальный Django с тестовой БД');
  const appOrigin=new URL(baseURL!).origin, apiOrigin=new URL(api!).origin;
  await page.route(url => /^https?:$/.test(url.protocol) && ![appOrigin,apiOrigin].includes(url.origin), route => route.abort());
  await login(page,'admin');
  const response=page.waitForResponse(item => item.url() === apiOrigin + '/admin/metrics' && item.request().method() === 'GET');
  await page.goto('/admin/metrics');
  const result=await response;
  expect(result.ok()).toBe(true);
  const {lessonWindow}=await result.json();
  expect(Date.parse(lessonWindow.to)-Date.parse(lessonWindow.from)).toBe(60*24*60*60*1000);
  const bounds=page.getByRole('region',{name:'Занятия',exact:true}).locator('time');
  await expect(bounds).toHaveCount(2);
  await expect(bounds.nth(0)).toHaveAttribute('datetime',lessonWindow.from);
  await expect(bounds.nth(1)).toHaveAttribute('datetime',lessonWindow.to);
  await expectNoHorizontalScroll(page);
});
