import { expect, test } from '@playwright/test';
import { login } from './helpers';

test('Открытая лента и отклик принадлежат разделу заявок репетитора', async ({ page, baseURL }, info) => {
  test.skip(Boolean(process.env.E2E_API_URL) || !/^http:\/\/127\.0\.0\.1:\d+$/.test(baseURL ?? ''), 'Локальная демо-сборка');
  const origin = new URL(baseURL!).origin;
  await page.route(url => /^https?:$/.test(url.protocol) && url.origin !== origin, route => route.abort());
  await page.clock.setFixedTime(new Date('2029-01-15T10:00:00Z'));
  await login(page, 'tutor');
  const nav = page.locator(info.project.name === 'phone' ? '.trk-tabbar' : '.trk-sidebar-nav');
  const expectOwner = async () => {
    const current = nav.locator('a[aria-current="page"]');
    await expect(current).toHaveCount(1);
    await expect(current).toHaveAttribute('href', '/tutor/requests');
  };
  await page.goto('/requests');
  const link = page.getByRole('link', { name: 'Откликнуться', exact: true }).first();
  await link.waitFor();
  await nav.waitFor();
  const proof = process.env.TOPREPET_TUTOR_FEED_PROOF;
  if (proof) await page.screenshot({path: `${proof}-${info.project.name}.png`,animations:'disabled'});
  if (info.project.name === 'phone') await expect(nav.getByRole('link')).toHaveCount(5);
  await expectOwner();
  const request = await link.getAttribute('href');
  await link.click();
  const modal = page.getByRole('dialog', { name: 'Отклик на заявку' });
  await modal.waitFor();
  await expectOwner();
  await modal.getByRole('button', { name: 'Закрыть', exact: true }).click();
  await expectOwner();
  await page.goBack();
  await expect(page).toHaveURL(/\/requests\/?$/);
  await expectOwner();
  await page.goto(request!);
  await modal.waitFor();
  await expectOwner();
});

test('Общая лента остаётся доступна ученику, меню гостя не меняется', async ({ page, baseURL }, info) => {
  test.skip(Boolean(process.env.E2E_API_URL) || !/^http:\/\/127\.0\.0\.1:\d+$/.test(baseURL ?? ''), 'Локальная демо-сборка');
  await page.goto('/');
  const phone = info.project.name === 'phone';
  if (phone) await page.getByRole('button', { name: 'Открыть меню' }).click();
  const publicNav = page.getByRole('navigation', { name: phone ? 'Меню' : 'Разделы сайта', exact:true });
  await expect(publicNav.getByRole('link')).toHaveCount(4);
  await login(page, 'student');
  await page.goto('/requests');
  await page.getByRole('heading', { name: 'Заявки учеников' }).waitFor();
  await expect(page.locator('.p-request-feed').getByRole('article').first()).toBeVisible();
  await expect(page.getByRole('link', { name: 'Откликнуться', exact: true })).toHaveCount(0);
});
