import { expect, test, type Page } from '@playwright/test';
import type { RequestResponse, StudyRequest, Tutor, User } from '../frontend/src/new-design/api/types';
import { expectNoHorizontalScroll } from './helpers';

if (process.env.E2E_NEW_BROWSER === 'webkit') test.use({ browserName: 'webkit' });
const api = process.env.E2E_API_URL;
const capture = process.env.TOPREPET_QUOTE_CAPTURE;
const time = '2030-07-14T15:00:00Z';
const student: User = { id: 's-quote', role: 'student', name: 'Проверочный ученик', email: 'quote@example.invalid', emailVerified: true, timezone: 'Europe/Moscow', onboarded: true };
const tutor: Tutor = { id: 't-quote', name: 'Проверочный репетитор', photo: '', headline: 'Преподаватель математики', subjects: ['Математика'], cardSubjects: 'Математика', helpTopics: [], experience: '', intro: '', approach: '', achievements: [], price: 1800, studentPrice: 1800, introMinutes: 0, rating: null, reviewsCount: 0, status: 'published', timezone: 'Europe/Moscow', durations: [60] };
const request: StudyRequest = { id: 'r-quote', studentId: student.id, studentName: student.name, subject: 'Математика', subjects: ['Математика'], goal: 'Дроби', level: '6 класс', budgetMax: null, schedule: [], description: 'Проверка записи из отклика.', status: 'open', createdAt: time, expiresAt: time, responsesCount: 1 };
const response: RequestResponse = { id: 'rr-quote', requestId: request.id, tutorId: tutor.id, tutorName: tutor.name, tutorPhoto: '', tutorRating: null, price: 2400, message: 'Проверочный отклик.', slots: [time], status: 'accepted', createdAt: time };

async function setup(page: Page, failure: number, failSlots = false) {
  let reads = 0;
  let recover = false;
  let writes = 0;
  let slotReads = 0;
  await page.route((url) => url.origin === new URL(api!).origin, async (route) => {
    const headers = { 'access-control-allow-origin': route.request().headers().origin ?? 'https://toprepet.ru', 'access-control-allow-credentials': 'true', 'access-control-allow-headers': 'Content-Type', 'access-control-allow-methods': 'GET, POST, OPTIONS' };
    const path = new URL(route.request().url()).pathname;
    const method = route.request().method();
    if (method === 'OPTIONS') return route.fulfill({ status: 204, headers });
    if (method === 'POST') writes++;
    if (path === '/auth/me') return route.fulfill({ headers, json: student });
    if (path === '/tutors/' + tutor.id) return route.fulfill({ headers, json: tutor });
    if (path === '/tutors/' + tutor.id + '/slots') {
      slotReads++;
      if (failSlots && slotReads === 1) return route.fulfill({ headers, status: 503, json: { message: 'Расписание временно недоступно.' } });
      return route.fulfill({ headers, json: [{ start: time, available: true }] });
    }
    if (path === '/requests/' + request.id) return route.fulfill({ headers, json: request });
    if (path === '/requests/' + request.id + '/responses') {
      reads++;
      if (failure && !recover) return route.fulfill({ headers, status: failure, json: { message: 'Отклик временно недоступен.' } });
      return route.fulfill({ headers, json: [response] });
    }
    return route.fulfill({ headers, json: [] });
  });
  await page.goto('/book/' + tutor.id + '?request=' + request.id);
  return { requestReads: () => reads, slotReads: () => slotReads, writes: () => writes, permitRecovery: () => { recover = true; } };
}

test('цена отклика скрыта до проверки, после сбоя можно повторить', async ({ page }) => {
  test.skip(!api, 'HTTP bundle with stubbed responses, no actual booking');
  const counters = await setup(page, 503);
  const total = page.locator('.trk-total');
  const submit = page.getByRole('button', { name: 'Записаться', exact: true });
  await expect(submit).toHaveCount(0);
  await expect(page.getByText('Не удалось проверить отклик.', { exact: false })).toBeVisible();
  await expect(total).toHaveCount(0);
  expect(counters.slotReads()).toBe(0);
  if (capture) await page.screenshot({ path: capture + '-retry.png', fullPage: true });
  const beforeRetry = counters.requestReads();
  counters.permitRecovery();
  await page.getByRole('button', { name: 'Повторить проверку отклика', exact: true }).press('Enter');
  await expect(total).toContainText(/2\s?400/);
  await expect(total).toBeFocused();
  await expect(submit).toBeEnabled();
  expect(counters.requestReads()).toBe(beforeRetry + 1);
  expect(counters.writes()).toBe(0);
  await expectNoHorizontalScroll(page);
});

test('недоступный отклик не выглядит другой ценой или отсутствием предмета', async ({ page }) => {
  test.skip(!api, 'HTTP bundle with stubbed responses, no actual booking');
  const counters = await setup(page, 404);
  const total = page.locator('.trk-total');
  await expect(page.getByText('Заявка недоступна', { exact: true })).toBeVisible();
  await expect(total).toHaveCount(0);
  await expect(page.getByRole('link', { name: 'К моим заявкам', exact: true })).toHaveAttribute('href', '/me/requests');
  expect(counters.slotReads()).toBe(0);
  await expect(page.getByRole('button', { name: 'Повторить проверку отклика' })).toHaveCount(0);
  if (capture) await page.screenshot({ path: capture + '-unavailable.png', fullPage: true });
  expect(counters.writes()).toBe(0);
});

test('сбой расписания: повтор загружает окна, но не отправляет запись', async ({ page }) => {
  test.skip(!api, 'Локальная HTTP-сборка с подставными ответами');
  const fromSlots = (url: string) => new URL(url).pathname === '/tutors/' + tutor.id + '/slots';
  const failed = page.waitForResponse(response => fromSlots(response.url()) && response.status() === 503);
  const counters = await setup(page, 0, true);
  await failed;
  const calendar = page.getByRole('region', {name:'Когда', exact:true});
  const submit = page.getByRole('button', {name:'Записаться', exact:true});
  await expect(calendar.getByText('Не удалось загрузить свободное время.')).toBeVisible();
  await expect(calendar.getByRole('tab', {selected:true})).toHaveCount(0);
  await expect(submit).toBeDisabled();
  const loaded = page.waitForResponse(response => fromSlots(response.url()) && response.status() === 200);
  await calendar.getByRole('button', {name:'Обновить расписание'}).click();
  await loaded;
  await expect(calendar.getByRole('tab', {selected:true})).toBeVisible();
  await expect(submit).toBeEnabled();
  expect(counters.slotReads()).toBe(2);
  expect(counters.writes()).toBe(0);
});
