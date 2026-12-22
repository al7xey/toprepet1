import { expect, test, type Page, type Route } from '@playwright/test';
import type { Notification, StudyRequest, User } from '../frontend/src/new-design/api/types';
import { expectNoHorizontalScroll } from './helpers';

const apiOrigin = process.env.E2E_API_URL;
if (process.env.E2E_NEW_BROWSER === 'webkit') test.use({ browserName: 'webkit' });
const notificationURL = '/me/notifications';
const at = new Date().toISOString();
const student: User = {
  id: 's-notice',
  role: 'student',
  name: 'Проверочный ученик',
  email: 'notices@example.invalid',
  emailVerified: true,
  timezone: 'Europe/Moscow',
  onboarded: true,
};
const systemNotice: Notification = {
  id: 'n-system',
  kind: 'system',
  title: 'Памятка перед занятиями',
  text: 'Убедитесь, что звук и камера работают.',
  at,
  read: false,
  link: null,
};
const requestNotice: Notification = {
  id: 'n-request',
  kind: 'request',
  title: 'Новый отклик на заявку',
  text: 'По математике появился отклик.',
  at,
  read: false,
  link: '/me/requests/r-test',
};
const requestItem: StudyRequest = {
  id: 'r-test',
  studentId: student.id,
  studentName: student.name,
  subject: 'Математика',
  goal: 'Экзамен',
  level: '9 класс',
  budgetMax: null,
  schedule: [],
  description: 'Готовлюсь к ОГЭ',
  status: 'closed',
  createdAt: at,
  expiresAt: at,
  responsesCount: 0,
};

type Respond = (data?: unknown, status?: number) => Promise<void>;
type Handler = (path: string, respond: Respond) => Promise<void>;

async function fakeBackend(page: Page, handle: Handler) {
  await page.route((url) => url.origin === new URL(apiOrigin!).origin, async (route: Route) => {
    const headers = {
      'access-control-allow-origin': route.request().headers().origin ?? 'https://toprepet.ru',
      'access-control-allow-credentials': 'true',
      'access-control-allow-headers': 'Content-Type',
      'access-control-allow-methods': 'POST, GET, OPTIONS',
    };
    const respond: Respond = (json, status = 200) =>
      json === undefined ? route.fulfill({ status, headers }) : route.fulfill({ json, status, headers });
    if (route.request().method() === 'OPTIONS') return respond(undefined, 204);
    const path = new URL(route.request().url()).pathname;
    if (path === '/auth/me') return respond(student);
    return handle(path, respond);
  });
}

test.describe('Восстановление уведомлений и заявок при HTTP-сбое', () => {
  test.skip(!apiOrigin || !/^http:\/\/(127\.0\.0\.1|localhost):\d+$/.test(apiOrigin), 'Требуется локальная HTTP-сборка с подменёнными ответами');

  test('информационное уведомление читается отдельно, после ошибки доступен повтор', async ({ page }) => {
    let attempts = 0;
    let read = false;
    await fakeBackend(page, async (path, respond) => {
      if (path === notificationURL) return respond([{ ...systemNotice, read }, requestNotice]);
      if (path === notificationURL + '/n-system/read') {
        if (++attempts === 1) return respond({ message: 'Не удалось сохранить отметку' }, 503);
        read = true;
        return respond(undefined, 204);
      }
      return respond([]);
    });
    await page.goto(notificationURL);
    const one = page.getByRole('button', { name: 'Прочитать: Памятка перед занятиями' });
    await one.press('Enter');
    await expect(page.getByRole('alert')).toHaveText('Не удалось сохранить отметку');
    await expect(one).toBeFocused();
    await expect(page.getByText('Непрочитанное', { exact: true })).toHaveCount(2);
    await one.press('Enter');
    await expect(one).toHaveCount(0);
    await expect(page.getByText('Непрочитанное', { exact: true })).toHaveCount(1);
    await expect(page.getByRole('heading', { name: 'Уведомления' })).toBeFocused();
    expect(attempts).toBe(2);
    await expectNoHorizontalScroll(page);
  });

  test('массовая отметка не скрывает новые непрочитанные уведомления до сверки', async ({ page }) => {
    let marked = false;
    let resolveRefresh!: () => void;
    const canRefresh = new Promise<void>((resolve) => { resolveRefresh = resolve; });
    await fakeBackend(page, async (path, respond) => {
      if (path === notificationURL) {
        if (!marked) return respond([requestNotice]);
        await canRefresh;
        return respond([{ ...requestNotice, read: true }, systemNotice]);
      }
      if (path === notificationURL + '/read') {
        marked = true;
        return respond(undefined, 204);
      }
      return respond([]);
    });
    await page.goto(notificationURL);
    const bulk = page.getByRole('button', { name: 'Прочитать все' });
    const refreshed = page.waitForRequest((req) => new URL(req.url()).pathname === notificationURL);
    try {
      await bulk.click();
      await refreshed;
      await expect(bulk).toBeDisabled();
      await expect(page.getByText('Непрочитанное', { exact: true })).toHaveCount(1);
    } finally { resolveRefresh(); }
    await expect(page.getByRole('button', { name: 'Прочитать: Памятка перед занятиями' })).toBeEnabled();
    await expect(bulk).toBeEnabled();
    await expect(page.getByText('Непрочитанное', { exact: true })).toHaveCount(1);
  });

  test('заявка из уведомлений возвращает в уведомления, даже если больше недоступна', async ({ page }) => {
    let removed = false;
    await fakeBackend(page, async (path, respond) => {
      if (path === notificationURL) return respond([requestNotice]);
      if (path === notificationURL + '/n-request/read') return respond(undefined, 204);
      if (path === '/requests/r-test') return removed
        ? respond({ message: 'Заявка не найдена' }, 404)
        : respond(requestItem);
      if (path === '/me/requests') return respond([requestItem]);
      return respond([]);
    });
    const main = page.getByRole('main');
    await page.goto(notificationURL + '/');
    await main.getByRole('link', { name: /Новый отклик/ }).click();
    await expect(main.getByText('Закрыта', { exact: true })).toBeVisible();
    const back = main.getByRole('link', { name: 'Уведомления' });
    await expect(back).toHaveAttribute('href', new RegExp(notificationURL + '/?$'));
    await back.press('Enter');
    await expect(page).toHaveURL(new RegExp(notificationURL + '/?$'));

    removed = true;
    await main.getByRole('link', { name: /Новый отклик/ }).click();
    const unavailable = main.getByRole('alert');
    await expect(unavailable.getByRole('heading', { name: 'Заявка недоступна', level: 1 })).toBeVisible();
    await expect(main.getByRole('heading', { level: 1 })).toHaveCount(1);
    await expect(main.getByRole('button', { name: 'Повторить' })).toHaveCount(0);
    await unavailable.getByRole('link', { name: 'К уведомлениям' }).press('Enter');
    await expect(page).toHaveURL(new RegExp(notificationURL + '/?$'));
    await expectNoHorizontalScroll(page);
  });
});
