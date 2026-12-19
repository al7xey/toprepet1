import { expect, test, type Page } from '@playwright/test';
import type { StudyRequest, User } from '../frontend/src/new-design/api/types';
import { expectNoHorizontalScroll } from './helpers';

if (process.env.E2E_NEW_BROWSER === 'webkit') test.use({ browserName: 'webkit' });
const api = process.env.E2E_API_URL;
const capture = process.env.TOPREPET_RESPONSE_SLOT_CAPTURE;
const time = '2030-07-14T15:00:00Z';
const user: User = { id: 't-slots-user', tutorId: 't-slots', role: 'tutor', name: 'Проверочный репетитор', email: 'response-slots@example.invalid', emailVerified: true, timezone: 'Europe/Moscow', onboarded: true };
const request: StudyRequest = { id: 'r-slots', studentId: 's-slots', studentName: 'Проверочный ученик', subject: 'Математика', subjects: ['Математика'], goal: 'Дроби', level: '6 класс', budgetMax: null, schedule: [], description: 'Проверочная заявка.', status: 'open', createdAt: time, expiresAt: time, responsesCount: 0 };

async function setup(page: Page, state: 'error' | 'empty') {
  let recover = false;
  let writes = 0;
  let profileReads = 0;
  await page.route((url) => url.origin === new URL(api!).origin, async (route) => {
    const headers = { 'access-control-allow-origin': route.request().headers().origin ?? 'https://toprepet.ru', 'access-control-allow-credentials': 'true', 'access-control-allow-headers': 'Content-Type', 'access-control-allow-methods': 'GET, POST, OPTIONS' };
    const path = new URL(route.request().url()).pathname;
    const method = route.request().method();
    if (method === 'OPTIONS') return route.fulfill({ status: 204, headers });
    if (method === 'POST') writes++;
    if (path === '/auth/me') return route.fulfill({ headers, json: user });
    if (path === '/tutor/profile') {
      profileReads++;
      return route.fulfill({ headers, json: { slug: user.tutorId, status: 'published', price: 1800 } });
    }
    if (path === '/tutor/placement') return route.fulfill({ headers, json: { visible: true } });
    if (path === '/requests') return route.fulfill({ headers, json: [request] });
    if (path === '/tutors/' + user.tutorId + '/slots') {
      if (state === 'error' && !recover) return route.fulfill({ headers, status: 503, json: { message: 'Расписание временно недоступно.' } });
      return route.fulfill({ headers, json: state === 'empty' ? [] : [{ start: time, available: true }] });
    }
    return route.fulfill({ headers, json: [] });
  });
  await page.goto('/tutor/requests/' + request.id);
  return { recover: () => { recover = true; }, writes: () => writes, profileReads: () => profileReads };
}

test('ошибка расписания отклика не заменяется пустым списком', async ({ page }) => {
  test.skip(!api, 'HTTP bundle with stubbed responses, no actual replies');
  const source = await setup(page, 'error');
  const dialog = page.getByRole('dialog', { name: 'Отклик на заявку' });
  await expect(dialog).toBeVisible();
  const message = dialog.getByRole('textbox', { name: 'Сообщение ученику' });
  await message.fill('Помогу разобраться с дробями.');
  await expect(dialog.getByText('Не удалось загрузить ваше расписание.', { exact: false })).toBeVisible();
  if (capture) await page.screenshot({ path: capture + '-retry.png' });
  const profileReadsBeforeRetry = source.profileReads();
  source.recover();
  await dialog.getByRole('button', { name: 'Повторить загрузку времени' }).press('Enter');
  const slot = dialog.getByRole('tabpanel').getByRole('button', { name: '18:00' });
  await expect(slot).toBeVisible();
  await expect(message).toHaveValue('Помогу разобраться с дробями.');
  await expect(dialog.getByText(/^Время, на которое можно записаться/)).toBeFocused();
  expect(source.profileReads()).toBe(profileReadsBeforeRetry);
  expect(source.writes()).toBe(0);
  await expectNoHorizontalScroll(page);
});

test('пустое расписание объясняет, что слоты для отклика необязательны', async ({ page }) => {
  test.skip(!api, 'HTTP bundle with stubbed responses, no actual replies');
  const source = await setup(page, 'empty');
  const dialog = page.getByRole('dialog', { name: 'Отклик на заявку' });
  await expect(dialog.getByText('Можно отправить отклик без времени.', { exact: false })).toBeVisible();
  if (capture) await page.screenshot({ path: capture + '-empty.png' });
  await expect(dialog.getByRole('button', { name: 'Повторить загрузку времени' })).toHaveCount(0);
  await expect(dialog.getByRole('button', { name: 'Отправить', exact: true })).toBeEnabled();
  expect(source.writes()).toBe(0);
});
