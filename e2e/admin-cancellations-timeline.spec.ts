import { expect, test } from '@playwright/test';
import type { User } from '../frontend/src/new-design/api/types';
import { expectNoHorizontalScroll } from './helpers';

if (process.env.E2E_NEW_BROWSER === 'webkit') test.use({ browserName: 'webkit' });
const api = process.env.E2E_API_URL;
const capture = process.env.TOPREPET_CANCEL_AUDIT_CAPTURE;
const admin: User = { id: 'a-cancel-audit', role: 'admin', name: 'Проверочный администратор', email: 'cancel-audit@example.invalid', emailVerified: true, timezone: 'Europe/Moscow', onboarded: true };
const regular = { lessonId: 'l-cancel-audit', tutorName: 'Проверочный преподаватель', studentName: 'Проверочный ученик', at: '2030-07-14T15:00:00Z', reason: 'Не получается прийти', by: 'tutor', cancelledBy: 'tutor', cancelledAt: '2030-07-14T13:12:00Z', late: true };
const legacy = { ...regular, lessonId: 'l-cancel-legacy', studentName: 'Ученик из старой записи', tutorName: 'Преподаватель из старой записи', by: 'student', cancelledBy: null, cancelledAt: null, late: null, reason: '' };

test('в очереди отмен время урока не подменяет время отмены, неизвестный автор не приписывается ученику', async ({ page }) => {
  test.skip(!api, 'HTTP bundle with stubbed responses, no real account or writes');
  let update = false;
  const added = { ...regular, lessonId: 'l-cancel-new', studentName: 'Новая отмена', at: '2030-07-14T14:00:00Z', cancelledAt: '2030-07-14T13:40:00Z' };
  await page.route((url) => url.origin === new URL(api!).origin, (route) => {
    const headers = { 'access-control-allow-origin': route.request().headers().origin ?? 'https://toprepet.ru', 'access-control-allow-credentials': 'true', 'access-control-allow-headers': 'Content-Type', 'access-control-allow-methods': 'GET, OPTIONS' };
    const path = new URL(route.request().url()).pathname;
    if (route.request().method() === 'OPTIONS') return route.fulfill({ status: 204, headers });
    return route.fulfill({ headers, json: path === '/auth/me' ? admin : path === '/admin/cancellations' ? (update ? [regular, legacy, added] : [regular, legacy]) : [] });
  });
  await page.goto('/admin/cancellations');
  const current = page.locator('.trk-card').filter({ hasText: regular.studentName });
  const old = page.locator('.trk-card').filter({ hasText: legacy.studentName });
  await expect(current.getByText('Менее чем за 4 часа')).toBeVisible();

  await expect(current.getByText(/Урок.*18:00/)).toBeVisible();
  await expect(current.getByText(/Отмена.*16:12/)).toBeVisible();
  await expect(old.getByText('Кто отменил: неизвестно', { exact: true })).toBeVisible();
  await expect(old.getByText('Время отмены неизвестно', { exact: true })).toBeVisible();
  await expect(old.getByText(/отменил ученик/i)).toHaveCount(0);
  if (capture) await page.screenshot({ path: capture + '.png', fullPage: true });
  const refresh = page.getByRole('button', { name: 'Обновить', exact: true });
  await expect(page.getByText('Новая отмена', { exact: false })).toHaveCount(0);
  update = true;
  await refresh.press('Enter');
  await expect(page.getByText('Новая отмена', { exact: false })).toBeVisible();
  const activity = page.getByRole('article');
  await expect(activity.first()).toContainText('Новая отмена');
  await expect(activity.last()).toContainText('Время отмены неизвестно');
  await expect(refresh).toBeFocused();
  await expectNoHorizontalScroll(page);
});
